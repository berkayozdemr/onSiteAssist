/**
 * The live coach's recording, kept above the pages so it goes on while the consultant opens the guided
 * camera and comes back. One visit can be recorded at a time.
 *
 * Each piece of the talk goes to POST /api/visits/:id/live-audio, one after the other. The reply names the
 * run that writes the piece into the checklist; the checklist page follows that run and reloads. A piece that
 * arrived while a run was busy comes back as "pending" and is sent along with the next call, or on its own a
 * few seconds later when nobody is speaking.
 */
import { LiveAudioReplySchema, type LiveAudioReply } from "@onsite/shared";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ApiError, api } from "../api";
import { startLiveRecording, type LivePiece, type LiveRecording } from "../voice/liveRecorder";

export type LiveCoachState = {
  /** The visit being recorded, or null. */
  visitId: string | null;
  status: "idle" | "starting" | "recording";
  /** When the recording started, as a time in milliseconds. */
  startedAt: number | null;
  /** The last piece that was understood, for "we heard you" feedback. */
  lastHeard: string;
  /** The newest run a piece started, with the visit it belongs to. */
  run: { visitId: string; runId: string } | null;
  /** Pieces that are on their way to the server or not in the checklist yet. */
  busy: boolean;
  error: string | null;
  start(visitId: string): Promise<void>;
  stop(): Promise<void>;
};

const LiveCoachContext = createContext<LiveCoachState | null>(null);

export function useLiveCoach(): LiveCoachState {
  const value = useContext(LiveCoachContext);
  if (!value) throw new Error("useLiveCoach needs a LiveCoachProvider above it.");
  return value;
}

function sendPiece(visitId: string, piece: LivePiece | null, pending: number[]): Promise<LiveAudioReply> {
  const form = new FormData();
  if (piece) {
    form.set("audio", piece.wav, "piece.wav");
    form.set("offsetSeconds", String(piece.offsetSeconds));
  }
  form.set("pending", pending.join(","));
  return api(`/api/visits/${encodeURIComponent(visitId)}/live-audio`, LiveAudioReplySchema, { method: "POST", body: form });
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
/** How often waiting pieces are offered again while nobody speaks. A partial run takes about this long. */
const PENDING_RETRY_MS = 6000;

export function LiveCoachProvider({ children }: { children: ReactNode }) {
  const [visitId, setVisitId] = useState<string | null>(null);
  const [status, setStatus] = useState<LiveCoachState["status"]>("idle");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [lastHeard, setLastHeard] = useState("");
  const [run, setRun] = useState<LiveCoachState["run"]>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recording = useRef<LiveRecording | null>(null);
  /** Calls to the server run one after the other, so segment numbers and the pending list stay in order. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const queued = useRef(0);
  const pending = useRef<{ visitId: string; segments: number[] }>({ visitId: "", segments: [] });
  const stopRef = useRef<() => Promise<void>>(async () => undefined);

  const enqueue = useCallback((forVisit: string, piece: LivePiece | null) => {
    queued.current += 1;
    setBusy(true);
    queue.current = queue.current.then(async () => {
      try {
        const waiting = pending.current.visitId === forVisit ? pending.current.segments : [];
        if (!piece && waiting.length === 0) return;
        let reply: LiveAudioReply | null = null;
        for (let attempt = 0; attempt < 3 && !reply; attempt++) {
          try {
            reply = await sendPiece(forVisit, piece, waiting);
          } catch (failure) {
            // No signal for a moment is normal in a basement. Anything else will not get better by trying again.
            if (!(failure instanceof ApiError) || failure.status !== 0 || attempt === 2) throw failure;
            await wait(3000);
          }
        }
        if (!reply) return;
        pending.current = { visitId: forVisit, segments: reply.pending };
        if (reply.text) setLastHeard(reply.text);
        if (reply.runId) setRun({ visitId: forVisit, runId: reply.runId });
        setError(null);
      } catch (failure) {
        const status = failure instanceof ApiError ? failure.status : -1;
        if (status === 0) setError("No connection. A part of the talk could not be sent.");
        else if (status === 429) setError("Too many requests for a moment. A part of the talk was skipped.");
        else {
          // The speech service is off or refuses the audio: every further piece would fail the same way.
          setError(failure instanceof Error ? failure.message : "The recording could not be sent.");
          void stopRef.current();
        }
      } finally {
        queued.current -= 1;
        setBusy(queued.current > 0 || pending.current.segments.length > 0);
      }
    });
  }, []);

  const stop = useCallback(async () => {
    const current = recording.current;
    recording.current = null;
    setStatus("idle");
    setStartedAt(null);
    // The last words are handed over while the microphone closes.
    await current?.stop();
  }, []);
  stopRef.current = stop;

  const start = useCallback(
    async (forVisit: string) => {
      if (recording.current) await stop();
      setError(null);
      setLastHeard("");
      setVisitId(forVisit);
      setStatus("starting");
      try {
        recording.current = await startLiveRecording({
          onPiece: (piece) => enqueue(forVisit, piece),
          onLost: () => {
            setError("The microphone was taken by another app. Start the live coach again.");
            void stopRef.current();
          },
        });
        setStartedAt(Date.now());
        setStatus("recording");
      } catch {
        setStatus("idle");
        setError("The microphone is not available. Allow it in the browser and try again.");
      }
    },
    [enqueue, stop],
  );

  // Pieces that waited for a busy run are offered again, also after the recording was stopped.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (queued.current === 0 && pending.current.segments.length > 0) enqueue(pending.current.visitId, null);
    }, PENDING_RETRY_MS);
    return () => window.clearInterval(timer);
  }, [enqueue]);

  // Keep the screen on while recording: a phone that locks stops the microphone.
  useEffect(() => {
    if (status !== "recording" || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let released = false;
    const acquire = () =>
      void navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (released) void sentinel.release();
          else lock = sentinel;
        })
        .catch(() => undefined);
    const onVisible = () => document.visibilityState === "visible" && acquire();
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      released = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [status]);

  useEffect(() => () => void recording.current?.stop(), []);

  const value = useMemo<LiveCoachState>(() => ({ visitId, status, startedAt, lastHeard, run, busy, error, start, stop }), [visitId, status, startedAt, lastHeard, run, busy, error, start, stop]);
  return <LiveCoachContext.Provider value={value}>{children}</LiveCoachContext.Provider>;
}
