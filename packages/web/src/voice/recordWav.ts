/**
 * Records the microphone as a WAV file for a consultant voice note.
 * Owner: partners thread.
 *
 * Why not MediaRecorder: Chrome records WebM and Safari records MP4, and Gradium's speech to text reads
 * neither. WAV works on every phone and Gradium reads it directly. A voice note is a few seconds long, so the
 * larger file does not matter (16 kHz mono is about 2 MB per minute).
 *
 * Usage:
 *   const recording = await startWavRecording();
 *   ...the consultant speaks...
 *   const reply = await sendVoiceNote(visitId, await recording.stop(), itemId);
 */
import { VoiceNoteReplySchema, type VoiceNoteReply } from "@onsite/shared";
import { api } from "../api";

const SAMPLE_RATE = 16000;

export type WavRecording = {
  /** Stops the microphone and returns the WAV file. */
  stop(): Promise<Blob>;
  /** Stops the microphone and throws the audio away. */
  cancel(): void;
};

/** Asks for the microphone and starts recording. Rejects when the person says no or there is no microphone. */
export async function startWavRecording(): Promise<WavRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessorNode is old but works in every mobile browser without loading a separate worklet file.
  const processor = context.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  processor.onaudioprocess = (event) => chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
  source.connect(processor);
  processor.connect(context.destination);

  const release = async () => {
    processor.disconnect();
    source.disconnect();
    for (const track of stream.getTracks()) track.stop();
    await context.close();
  };

  return {
    stop: async () => {
      const sampleRate = context.sampleRate;
      await release();
      return encodeWav(chunks, sampleRate);
    },
    cancel: () => void release(),
  };
}

/** 16-bit mono PCM in a WAV container. */
export function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const sampleCount = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const view = new DataView(new ArrayBuffer(44 + sampleCount * 2));
  const ascii = (offset: number, text: string) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + sampleCount * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true); // size of the format block
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes per second
  view.setUint16(32, 2, true); // bytes per sample
  view.setUint16(34, 16, true); // bits per sample
  ascii(36, "data");
  view.setUint32(40, sampleCount * 2, true);
  let offset = 44;
  for (const chunk of chunks) {
    for (const sample of chunk) {
      const clamped = Math.max(-1, Math.min(1, sample));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([view], { type: "audio/wav" });
}

/** Uploads a voice note. With an itemId the note is read as a fix for that checklist item. */
export function sendVoiceNote(visitId: string, wav: Blob, itemId?: string, signal?: AbortSignal): Promise<VoiceNoteReply> {
  const form = new FormData();
  form.set("audio", wav, "voice-note.wav");
  if (itemId) form.set("itemId", itemId);
  return api(`/api/visits/${encodeURIComponent(visitId)}/voice-notes`, VoiceNoteReplySchema, { method: "POST", body: form, signal });
}

/** The address of a spoken camera hint, playable with `new Audio(hintSpeechUrl("open_cover")).play()`. */
export function hintSpeechUrl(hint: string): string {
  return `/api/camera/speech?hint=${encodeURIComponent(hint)}`;
}
