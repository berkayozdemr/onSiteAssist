/**
 * Gradium: speech to text for spoken fixes, text to speech for camera hints.
 * Owner: partners thread. Audio goes phone to server to Gradium, so the key stays on the server.
 * Gradium never touches the meeting transcript, which arrives ready-made from Reonic.
 */
import type { Config } from "../config";
import { NotImplementedError } from "../errors";

export type Audio = { mimeType: string; data: Uint8Array };

export interface GradiumClient {
  /** A consultant voice note in, plain text out. */
  speechToText(audio: Audio, options?: { language?: string }): Promise<{ text: string }>;
  /** A short camera hint in, speech out. */
  textToSpeech(text: string, options?: { voiceId?: string }): Promise<Audio>;
}

export function createGradiumClient(_config: Config["gradium"]): GradiumClient {
  return {
    speechToText: async () => {
      throw new NotImplementedError("partners/gradium.speechToText");
    },
    textToSpeech: async () => {
      throw new NotImplementedError("partners/gradium.textToSpeech");
    },
  };
}
