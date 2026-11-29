/**
 * Gradium: speech to text for spoken fixes, text to speech for camera hints.
 * Owner: partners thread. Audio goes phone to server to Gradium, so the key stays on the server.
 * Gradium never touches the meeting transcript, which arrives ready-made from Reonic.
 *
 * Uses Gradium's REST endpoints (https://docs.gradium.ai/api-reference) with plain fetch:
 *   speech to text   POST {base}/post/speech/asr   raw audio as the body, reply is one JSON object per line
 *   text to speech   POST {base}/post/speech/tts   JSON body, with only_audio the reply is the audio file
 * The key goes in the x-api-key header.
 */
import type { Config } from "../config";

export type Audio = { mimeType: string; data: Uint8Array };

export interface GradiumClient {
  /** A consultant voice note in, plain text out. The audio must be WAV, Ogg Opus or raw PCM (see speechInputType). */
  speechToText(audio: Audio, options?: { language?: string }): Promise<{ text: string }>;
  /** A short camera hint in, speech out as a WAV file. */
  textToSpeech(text: string, options?: { voiceId?: string }): Promise<Audio>;
}

export class GradiumError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GradiumError";
  }
}

/**
 * The content type Gradium accepts for an upload, or null when it cannot read the format. Phones differ:
 * Chrome records WebM and Safari records MP4, and Gradium reads neither. The web app therefore records WAV
 * (packages/web/src/voice/recordWav.ts).
 */
export function speechInputType(mimeType: string): "audio/wav" | "audio/ogg" | "audio/pcm" | null {
  const type = mimeType.toLowerCase().split(";")[0]?.trim() ?? "";
  if (["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"].includes(type)) return "audio/wav";
  if (["audio/ogg", "audio/opus", "application/ogg"].includes(type)) return "audio/ogg";
  if (type === "audio/pcm" || type === "audio/l16") return "audio/pcm";
  return null;
}

/** The most text one transcription may return. A spoken note is far shorter. */
export const MAX_TRANSCRIPT_CHARS = 4000;
/** The most bytes read from a speech to text reply. The text above, with the JSON around every piece, fits many times. */
export const MAX_REPLY_BYTES = 512 * 1024;

/**
 * The lines of a reply, read from the stream. Reading stops, and the connection is given up, once `maxBytes`
 * were read: what came until then is used, the rest is never loaded.
 */
async function* limitedLines(response: Response, maxBytes: number): AsyncGenerator<string> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let read = 0;
  try {
    while (read < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, maxBytes - read);
      read += value.length;
      pending += decoder.decode(chunk, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      yield* lines;
    }
    if (read < maxBytes && pending) yield pending;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

type SpeechMessage = { type?: string; text?: string; message?: string };

export function createGradiumClient(config: Config["gradium"], fetchFn: typeof fetch = fetch): GradiumClient {
  const key = () => {
    if (!config.apiKey) throw new GradiumError("Gradium is not configured. Set GRADIUM_API_KEY.");
    return config.apiKey;
  };
  const fail = async (what: string, response: Response) =>
    new GradiumError(`Gradium ${what} failed with HTTP ${response.status}: ${(await response.text().catch(() => "")).slice(0, 200)}`);

  return {
    speechToText: async (audio, options) => {
      const contentType = speechInputType(audio.mimeType);
      if (!contentType) throw new GradiumError(`Gradium cannot read ${audio.mimeType}. Send WAV, Ogg Opus or raw PCM.`);
      const url = new URL(`${config.baseUrl}/post/speech/asr`);
      url.searchParams.set("json_config", JSON.stringify({ language: options?.language ?? config.language }));
      const response = await fetchFn(url, {
        method: "POST",
        headers: { "x-api-key": key(), "content-type": contentType },
        body: Buffer.from(audio.data),
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw await fail("speech to text", response);

      // One JSON object per line: "text" pieces in order, "end_text" markers between them, "error" on failure.
      // The reply is read piece by piece and never past a fixed size, and the text stops growing at a fixed
      // length. A reply larger than any real transcription cannot fill the memory or reach a prompt.
      const pieces: string[] = [];
      let chars = 0;
      for await (const line of limitedLines(response, MAX_REPLY_BYTES)) {
        if (!line.trim()) continue;
        let message: SpeechMessage;
        try {
          message = JSON.parse(line) as SpeechMessage;
        } catch {
          continue;
        }
        if (message.type === "error") throw new GradiumError(`Gradium speech to text failed: ${message.message ?? "unknown error"}`);
        if (message.type === "text" && message.text) {
          const piece = message.text.trim().slice(0, MAX_TRANSCRIPT_CHARS - chars);
          pieces.push(piece);
          chars += piece.length + 1;
          if (chars >= MAX_TRANSCRIPT_CHARS) break;
        }
      }
      return { text: pieces.join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_TRANSCRIPT_CHARS) };
    },

    textToSpeech: async (text, options) => {
      const response = await fetchFn(`${config.baseUrl}/post/speech/tts`, {
        method: "POST",
        headers: { "x-api-key": key(), "content-type": "application/json" },
        body: JSON.stringify({ text, voice_id: options?.voiceId ?? config.voiceId, output_format: "wav", only_audio: true }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw await fail("text to speech", response);
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.length === 0) throw new GradiumError("Gradium text to speech returned no audio.");
      return { mimeType: "audio/wav", data };
    },
  };
}
