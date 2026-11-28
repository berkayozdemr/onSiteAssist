/**
 * Records the talk of a visit and hands it over in pieces, for the live coach.
 *
 * A piece is cut at a pause once it is long enough, or at the latest after MAX_SECONDS, so words are rarely
 * cut in half. A piece with almost no speech in it is thrown away, so a quiet room costs nothing.
 * Each piece is a WAV file for the same reason voice notes are (see recordWav.ts).
 */
import { encodeWav } from "./recordWav";

const SAMPLE_RATE = 16000;
const BUFFER = 4096;
const MIN_SECONDS = 12;
const MAX_SECONDS = 25;
/** Loudness (root mean square, 0 to 1) above which a buffer counts as speech. A quiet room is around 0.002. */
const SPEECH_LEVEL = 0.008;
/** A pause is this many quiet buffers in a row, about half a second. */
const PAUSE_BUFFERS = 2;
/** A piece needs this many buffers with speech, about one second, to be worth sending. */
const MIN_SPEECH_BUFFERS = 4;

export type LivePiece = { wav: Blob; offsetSeconds: number };

export type LiveRecording = {
  /** Stops the microphone. What was recorded since the last piece is handed over first when it holds speech. */
  stop(): Promise<void>;
};

/** Decides where the pieces end. Kept apart from the microphone so it can be tested with plain numbers. */
export function createPieceCutter(options: { sampleRate: number; onPiece: (chunks: Float32Array[], offsetSeconds: number) => void }) {
  let chunks: Float32Array[] = [];
  let samples = 0;
  let speech = 0;
  let quiet = 0;
  let pieceStart = 0;
  let total = 0;

  const cut = () => {
    if (speech >= MIN_SPEECH_BUFFERS) options.onPiece(chunks, Math.round(pieceStart / options.sampleRate));
    chunks = [];
    samples = 0;
    speech = 0;
    quiet = 0;
    pieceStart = total;
  };

  return {
    push(chunk: Float32Array) {
      let sum = 0;
      for (const sample of chunk) sum += sample * sample;
      const loud = Math.sqrt(sum / Math.max(1, chunk.length)) >= SPEECH_LEVEL;
      // Silence before the first word of a piece is not kept, so a piece starts when someone speaks.
      if (!loud && speech === 0) {
        total += chunk.length;
        pieceStart = total;
        return;
      }
      chunks.push(chunk);
      samples += chunk.length;
      total += chunk.length;
      speech += loud ? 1 : 0;
      quiet = loud ? 0 : quiet + 1;
      const seconds = samples / options.sampleRate;
      if (seconds >= MAX_SECONDS || (seconds >= MIN_SECONDS && quiet >= PAUSE_BUFFERS)) cut();
    },
    flush: cut,
  };
}

/** Asks for the microphone and starts recording. Rejects when the person says no or there is no microphone. */
export async function startLiveRecording(handlers: { onPiece: (piece: LivePiece) => void; onLost: () => void }): Promise<LiveRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessorNode is old but works in every mobile browser without loading a separate worklet file.
  const processor = context.createScriptProcessor(BUFFER, 1, 1);
  const cutter = createPieceCutter({ sampleRate: context.sampleRate, onPiece: (chunks, offsetSeconds) => handlers.onPiece({ wav: encodeWav(chunks, context.sampleRate), offsetSeconds }) });
  processor.onaudioprocess = (event) => cutter.push(new Float32Array(event.inputBuffer.getChannelData(0)));
  source.connect(processor);
  processor.connect(context.destination);

  let stopped = false;
  // A phone call or another app can take the microphone away.
  for (const track of stream.getAudioTracks()) track.addEventListener("ended", () => !stopped && handlers.onLost());

  return {
    stop: async () => {
      if (stopped) return;
      stopped = true;
      processor.disconnect();
      source.disconnect();
      for (const track of stream.getTracks()) track.stop();
      cutter.flush();
      await context.close().catch(() => undefined);
    },
  };
}
