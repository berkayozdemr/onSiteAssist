import { useEffect, useRef, useState } from "react";
import { enqueue, isOffline, storeFile } from "../offline/outbox";
import { sendVoiceNote, startWavRecording, type WavRecording } from "../voice/recordWav";
import { Icon, Spinner } from "./Icon";

/**
 * Speak a fix for one item: tap to record, tap again to send. The server turns the audio into text
 * (Gradium), sets it as this item's answer when the words clearly give one, stores it as a consultant
 * statement and re-runs the items it touches. `onSent` gets the words and the answer that was set, or null.
 *
 * Without a connection the recording is kept on the phone and sent later. `onError` then gets a line saying so.
 */
export function VoiceNoteButton({ visitId, itemId, label = "Say it", onSent, onError }: { visitId: string; itemId: string; label?: string; onSent: (heard: string, answer: string | null) => void; onError: (message: string) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "sending">("idle");
  const [seconds, setSeconds] = useState(0);
  const recording = useRef<WavRecording | null>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [state]);
  useEffect(() => () => recording.current?.cancel(), []);

  const toggle = async () => {
    if (state === "idle") {
      try {
        recording.current = await startWavRecording();
        setSeconds(0);
        setState("recording");
      } catch {
        onError("The microphone is not available. Allow it in the browser and try again.");
      }
      return;
    }
    if (state !== "recording" || !recording.current) return;
    setState("sending");
    let wav: Blob | null = null;
    try {
      wav = await recording.current.stop();
      recording.current = null;
      // Turning speech into text takes a while, so this call gets more time than the default.
      const reply = await sendVoiceNote(visitId, wav, itemId, AbortSignal.timeout(60_000));
      onSent(reply.text, reply.applied?.answer ?? null);
    } catch (error) {
      if (wav && isOffline(error)) {
        await enqueue({ kind: "voiceNote", visitId, itemId, file: await storeFile(wav, "voice-note.wav") })
          .then(() => onError("The voice note is saved on this phone. It is sent and understood when you are back online."))
          .catch(() => onError("The voice note could not be sent or saved."));
      } else onError(error instanceof Error ? error.message : "The voice note could not be sent.");
    }
    setState("idle");
  };

  return (
    <button
      type="button"
      disabled={state === "sending"}
      onClick={() => void toggle()}
      aria-pressed={state === "recording"}
      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition disabled:opacity-60 ${state === "recording" ? "bg-rose-600 text-white" : "bg-white text-zinc-800 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50"}`}
    >
      {state === "sending" ? <Spinner /> : <Icon name={state === "recording" ? "stop" : "mic"} />}
      {state === "recording" ? `Stop, 0:${String(seconds).padStart(2, "0")}` : state === "sending" ? "Listening" : label}
    </button>
  );
}
