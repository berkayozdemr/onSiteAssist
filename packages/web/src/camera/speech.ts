/**
 * Spoken hints. This is the hook for Gradium text to speech.
 *
 * When the server sends `audioDataUrl` with a hint (Gradium, added by the partners module), that audio is played.
 * Hints without audio, which includes the on-phone "too dark" and "hold still", are read by the browser's own
 * voice. To replace the whole behaviour, call `setHintSpeaker` with another speaker.
 */
import type { CameraHint } from "@onsite/shared";

export interface HintSpeaker {
  speak(hint: CameraHint): void;
  stop(): void;
}

function createDefaultSpeaker(): HintSpeaker {
  let audio: HTMLAudioElement | null = null;
  const stop = () => {
    audio?.pause();
    audio = null;
    if ("speechSynthesis" in globalThis) globalThis.speechSynthesis.cancel();
  };
  return {
    speak(hint) {
      stop();
      if (hint.audioDataUrl) {
        audio = new Audio(hint.audioDataUrl);
        void audio.play().catch(() => undefined);
        return;
      }
      if (!("speechSynthesis" in globalThis)) return;
      const utterance = new SpeechSynthesisUtterance(hint.message);
      utterance.lang = "en-US";
      utterance.rate = 1.05;
      globalThis.speechSynthesis.speak(utterance);
    },
    stop,
  };
}

let speaker: HintSpeaker | null = null;

export function getHintSpeaker(): HintSpeaker {
  speaker ??= createDefaultSpeaker();
  return speaker;
}

export function setHintSpeaker(next: HintSpeaker): void {
  speaker?.stop();
  speaker = next;
}

/** Reads each new hint once. The same hint twice in a row stays silent. */
export function createHintAnnouncer() {
  let last: string | null = null;
  return {
    announce(hint: CameraHint) {
      if (hint.hint === last) return;
      last = hint.hint;
      getHintSpeaker().speak(hint);
    },
    /** The last hint read aloud. Sent to the server so it does not make audio for it again. */
    lastSpoken: () => last,
    reset() {
      last = null;
      getHintSpeaker().stop();
    },
  };
}
