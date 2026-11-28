import { PHOTO_STRICTNESS, type PhotoStrictness } from "@onsite/shared";
/**
 * The guided camera for one photo slot: outline overlay, on-phone brightness and blur checks, torch, Gemini
 * hints, shutter, upload. Owner: guided camera thread.
 *
 * It is used twice: by the consultant (pages/Camera.tsx, which reads the target from the address) and by the
 * homeowner (pages/HomeownerUpload.tsx, where the link token is the key). The two differ only in where a hint
 * frame and the photo are sent, so those come in as functions.
 *
 * With `autoCapture` the photo is taken by itself once everything has been fine for a moment: bright, sharp,
 * and the target sits in the outline. The homeowner never has to find the right moment.
 */
import { CAMERA_HINT_MESSAGES, type CameraHint, type OverlayShape } from "@onsite/shared";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createFrameReader } from "./capture";
import { createLocalChecker, measureFrame, thresholdsFor, type CheckThresholds, type LocalCheck } from "./checks";
import { createHintGate, DEFAULT_HINT_POLICY, type HintPolicy } from "./hintClient";
import { CameraOverlay, overlayLabel } from "./overlay";
import { createHintAnnouncer } from "./speech";
import { setTorch, torchSupported } from "./torch";
import { useCameraStream, type CameraProblem } from "./useCameraStream";

const TICK_MS = 200;
const LONG_PRESS_MS = 600;
const HINT_TIMEOUT_MS = 8000;
/** How long everything must stay fine before the photo is taken by itself. Long enough to stop moving. */
const AUTO_CAPTURE_MS = 1200;
const SPEAK_KEY = "camera.speak";

/** waiting: no reply yet. unavailable: Gemini cannot be reached, so the on-phone checks decide alone. */
type Remote = { status: "waiting" } | { status: "unavailable" } | { status: "replied"; hint: CameraHint };

type Shot =
  | { phase: "uploading"; url: string; blob: Blob }
  | { phase: "failed"; url: string; blob: Blob; message: string }
  | { phase: "rejected"; url: string; guidance: string }
  | { phase: "saved"; url: string; message: string };

/**
 * What the server made of the photo. saved: it is stored, `message` is shown for `closeAfterMs` and then
 * `done` runs. rejected: the photo does not show what is needed; `guidance` says what to do differently.
 */
export type SaveResult = { status: "saved"; message: string; closeAfterMs: number; done: () => void } | { status: "rejected"; guidance: string };

export type GuidedCameraProps = {
  title: string;
  /** Shown under the title: what was wrong before. Left out, the outline's own instruction is shown. */
  problem?: string;
  shape: OverlayShape;
  thresholds?: Partial<CheckThresholds>;
  /** The photo quality setting of the Admin page. Scales the thresholds that are not given. */
  strictness?: PhotoStrictness;
  debug?: boolean;
  /** Takes the photo by itself once everything fits. The shutter still works. */
  autoCapture?: boolean;
  hintPolicy?: HintPolicy;
  /** Sends one small frame for a hint. Rejects when no hint can be had; the on-phone checks then decide alone. */
  requestHint: (frame: Blob, options: { speak: boolean; lastHint: CameraHint["hint"] | null; signal: AbortSignal }) => Promise<CameraHint>;
  /** Sends the photo. Rejects when it could not be sent at all. */
  save: (photo: Blob) => Promise<SaveResult>;
  onClose: () => void;
};

const CAMERA_PROBLEMS: Record<CameraProblem, string> = {
  denied: "The camera is blocked. Allow camera access for this site in the browser settings, or use the phone's own camera below.",
  no_camera: "No camera was found on this device. You can pick a photo instead.",
  insecure: "The camera only works over a secure (https) address. You can pick a photo instead.",
  failed: "The camera could not be started. Close other apps that use it, or use the phone's own camera below.",
};

function readSpeakSetting(): boolean {
  try {
    return localStorage.getItem(SPEAK_KEY) === "1";
  } catch {
    return false;
  }
}

/** The one line the consultant sees. On-phone problems come first, because they are instant and certain. */
function currentHint(local: LocalCheck | null, remote: Remote, torch: { supported: boolean; on: boolean }): { hint: CameraHint | null; ready: boolean } {
  if (!local) return { hint: null, ready: false };
  if (local.dark) {
    const message = torch.on
      ? "Still too dark. Move closer or add light."
      : torch.supported
        ? "Too dark. Tap the flash."
        : "Too dark. Find more light, the flash can't be switched on from this browser.";
    return { hint: { hint: "too_dark", message }, ready: false };
  }
  if (local.moving || local.blurry) return { hint: { hint: "hold_still", message: CAMERA_HINT_MESSAGES.hold_still }, ready: false };
  if (remote.status === "replied") return { hint: remote.hint, ready: remote.hint.hint === "ok" };
  if (remote.status === "unavailable") return { hint: { hint: "ok", message: "Sharp and bright. Take the photo." }, ready: true };
  return { hint: null, ready: false };
}

export function GuidedCamera({ title, problem = "", shape, thresholds: overrides, strictness = "normal", debug = false, autoCapture = false, hintPolicy = DEFAULT_HINT_POLICY, requestHint, save, onClose }: GuidedCameraProps) {
  const { minBrightness, minSharpness, maxMotion } = overrides ?? {};
  const thresholds = useMemo(() => {
    const given: Partial<CheckThresholds> = {};
    if (minBrightness !== undefined) given.minBrightness = minBrightness;
    if (minSharpness !== undefined) given.minSharpness = minSharpness;
    if (maxMotion !== undefined) given.maxMotion = maxMotion;
    return thresholdsFor(shape, given, PHOTO_STRICTNESS[strictness].factor);
  }, [shape, minBrightness, minSharpness, maxMotion, strictness]);
  // The two senders are read through refs, so a parent that passes new functions on every render does not restart the camera loop.
  const requestHintRef = useRef(requestHint);
  requestHintRef.current = requestHint;
  const saveRef = useRef(save);
  saveRef.current = save;

  const [shot, setShot] = useState<Shot | null>(null);
  const live = shot === null;
  const { videoRef, track, ready: cameraReady, problem: cameraProblem } = useCameraStream(live);

  const [local, setLocal] = useState<LocalCheck | null>(null);
  const [remote, setRemote] = useState<Remote>({ status: "waiting" });
  const [hintsSent, setHintsSent] = useState(0);
  const [torchOn, setTorchOn] = useState(false);
  const [speak, setSpeak] = useState(readSpeakSetting);
  const [nudge, setNudge] = useState(false);
  const [holding, setHolding] = useState(false);

  const canTorch = torchSupported(track);
  const { hint, ready } = currentHint(live ? local : null, remote, { supported: canTorch, on: torchOn });

  // --- spoken hints
  const announcer = useMemo(() => createHintAnnouncer(), []);
  const speakRef = useRef(speak);
  speakRef.current = speak;
  useEffect(() => {
    if (speak && hint && live) announcer.announce(hint);
  }, [announcer, speak, hint?.hint, hint?.message, live]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => announcer.reset(), [announcer]);

  // --- the check loop: on-phone checks five times a second, and a Gemini frame when the gate allows it
  useEffect(() => {
    const video = videoRef.current;
    if (!cameraReady || !video) return;
    const reader = createFrameReader(video);
    const checker = createLocalChecker(thresholds);
    const gate = createHintGate(hintPolicy);
    const abort = new AbortController();
    let lastKey = "";
    setLocal(null);
    setRemote({ status: "waiting" });

    const tick = () => {
      if (document.hidden) return;
      const gray = reader.gray();
      if (!gray) return;
      const measure = measureFrame(gray);
      const check = checker.add(measure);
      const key = debug
        ? `${check.brightness.toFixed(0)}|${check.sharpness.toFixed(0)}|${check.motion.toFixed(1)}`
        : `${check.dark}|${check.blurry}|${check.moving}`;
      if (key !== lastKey) {
        lastKey = key;
        setLocal(check);
      }

      const now = performance.now();
      if (!gate.shouldSend({ now, localOk: check.ok, signature: measure.signature })) {
        if (gate.exhausted()) setRemote((r) => (r.status === "unavailable" ? r : { status: "unavailable" }));
        return;
      }
      gate.started(now, measure.signature);
      setHintsSent(gate.sentCount());
      const timeout = AbortSignal.timeout(HINT_TIMEOUT_MS);
      reader
        .jpeg(512, 0.6)
        .then((frame) =>
          requestHintRef.current(frame, {
            speak: speakRef.current,
            lastHint: announcer.lastSpoken() as CameraHint["hint"] | null,
            signal: AbortSignal.any([abort.signal, timeout]),
          }),
        )
        .then((reply) => {
          if (abort.signal.aborted) return;
          gate.succeeded();
          setRemote({ status: "replied", hint: reply });
        })
        .catch(() => {
          if (abort.signal.aborted) return;
          gate.failed(performance.now());
          setRemote({ status: "unavailable" });
        });
    };
    const timer = setInterval(tick, TICK_MS);
    return () => {
      clearInterval(timer);
      abort.abort();
    };
  }, [cameraReady, videoRef, thresholds, hintPolicy, debug, announcer]);

  // --- torch
  useEffect(() => {
    if (!track) setTorchOn(false);
  }, [track]);
  const toggleTorch = async () => {
    if (track) setTorchOn(await setTorch(track, !torchOn));
  };
  const toggleSpeak = () => {
    const next = !speak;
    setSpeak(next);
    if (!next) announcer.reset();
    try {
      localStorage.setItem(SPEAK_KEY, next ? "1" : "0");
    } catch {
      // The setting just does not survive a reload.
    }
  };

  // --- capture and upload
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (closeTimer.current && clearTimeout(closeTimer.current)), []);
  const upload = useCallback(async (blob: Blob, url: string) => {
    setShot({ phase: "uploading", url, blob });
    try {
      const result = await saveRef.current(blob);
      if (result.status === "rejected") return setShot({ phase: "rejected", url, guidance: result.guidance });
      setShot({ phase: "saved", url, message: result.message });
      closeTimer.current = setTimeout(result.done, result.closeAfterMs);
    } catch (error) {
      const reason = error instanceof Error && error.message ? error.message : "No connection.";
      setShot({ phase: "failed", url, blob, message: `The photo was not saved. ${reason}` });
    }
  }, []);

  const capture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !live) return;
    try {
      const blob = await createFrameReader(video).jpeg("full", 0.92);
      navigator.vibrate?.(30);
      announcer.reset();
      await upload(blob, URL.createObjectURL(blob));
    } catch {
      setNudge(true);
    }
  }, [announcer, live, upload, videoRef]);

  const retake = () => {
    if (shot) URL.revokeObjectURL(shot.url);
    setShot(null);
  };
  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void upload(file, URL.createObjectURL(file));
  };

  // --- shutter: a tap when ready, a long press at any time
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const forced = useRef(false);
  const pressStart = () => {
    forced.current = false;
    setHolding(true);
    pressTimer.current = setTimeout(() => {
      forced.current = true;
      setHolding(false);
      void capture();
    }, LONG_PRESS_MS);
  };
  const pressEnd = (cancelled: boolean) => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
    setHolding(false);
    if (cancelled || forced.current) return;
    if (ready) void capture();
    else {
      setNudge(true);
      setTimeout(() => setNudge(false), 2500);
    }
  };
  useEffect(() => () => void (pressTimer.current && clearTimeout(pressTimer.current)), []);

  // --- auto-capture: everything fine for a moment, and the photo takes itself
  // Only on a real "ok" for the target. When no hint can be had, sharp and bright alone would photograph anything,
  // so the shutter is left to the person.
  const autoArmed = autoCapture && live && ready && !holding && remote.status === "replied";
  useEffect(() => {
    if (!autoArmed) return;
    const timer = setTimeout(() => void capture(), AUTO_CAPTURE_MS);
    return () => clearTimeout(timer);
  }, [autoArmed, capture]);

  const close = onClose;
  const hintTone = !hint ? "bg-black/60" : ready ? "bg-emerald-500 text-emerald-950" : "bg-amber-400 text-amber-950";
  const hintText = hint?.message ?? (cameraReady ? "Checking the picture…" : "Starting the camera…");

  return (
    <div className="fixed inset-0 z-50 flex touch-none flex-col overflow-hidden bg-black text-white select-none" data-testid="camera-page">
      <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" playsInline muted autoPlay />
      {live && !cameraProblem && <CameraOverlay shape={shape} ok={ready} />}
      {shot && <img src={shot.url} alt="The photo just taken" className="absolute inset-0 h-full w-full bg-black object-contain" />}

      {/* top bar */}
      <div className="relative flex items-start gap-3 bg-gradient-to-b from-black/75 to-transparent px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-6">
        <button type="button" onClick={close} aria-label="Close the camera" className="grid size-11 shrink-0 place-items-center rounded-full bg-black/50 text-2xl leading-none">
          ×
        </button>
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="truncate text-base font-semibold">{title}</h1>
          <p className="line-clamp-2 text-sm text-white/80">{problem || overlayLabel(shape)}</p>
        </div>
        {live && !cameraProblem && (
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={toggleSpeak}
              aria-pressed={speak}
              aria-label={speak ? "Turn spoken hints off" : "Turn spoken hints on"}
              className={`grid size-11 place-items-center rounded-full ${speak ? "bg-white text-black" : "bg-black/50"}`}
            >
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 9v6h4l5 4V5L8 9H4z" />
                {speak ? <path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /> : <path d="M17 9.5l5 5M22 9.5l-5 5" />}
              </svg>
            </button>
            {canTorch && (
              <button
                type="button"
                onClick={toggleTorch}
                aria-pressed={torchOn}
                aria-label={torchOn ? "Turn the flash off" : "Turn the flash on"}
                className={`grid size-11 place-items-center rounded-full ${torchOn ? "bg-amber-300 text-black" : local?.dark ? "animate-pulse bg-amber-300 text-black" : "bg-black/50"}`}
              >
                <svg viewBox="0 0 24 24" className="size-6" fill="currentColor">
                  <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z" />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>

      {/* the hint */}
      {live && !cameraProblem && (
        <div className="relative flex justify-center px-4">
          <p role="status" aria-live="polite" data-testid="camera-hint" data-hint={hint?.hint ?? "none"} className={`max-w-full rounded-2xl px-4 py-2 text-center text-lg font-semibold shadow-lg ${hintTone}`}>
            {hintText}
          </p>
        </div>
      )}

      {cameraProblem && live && (
        <div className="relative m-auto flex max-w-sm flex-col items-center gap-4 px-6 text-center">
          <p className="text-lg">{CAMERA_PROBLEMS[cameraProblem]}</p>
          <label className="cursor-pointer rounded-full bg-white px-6 py-3 text-base font-semibold text-black">
            Take or pick a photo
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={pickFile} />
          </label>
        </div>
      )}

      <div className="flex-1" />

      {debug && live && local && (
        <pre data-testid="camera-debug" className="relative mx-auto mb-2 rounded bg-black/70 px-2 py-1 text-xs">
          {`bright ${local.brightness.toFixed(0)}/${thresholds.minBrightness}  sharp ${local.sharpness.toFixed(0)}/${thresholds.minSharpness}  motion ${local.motion.toFixed(1)}/${thresholds.maxMotion}\ngemini ${remote.status === "replied" ? remote.hint.hint : remote.status}  sent ${hintsSent}`}
        </pre>
      )}

      {/* bottom bar */}
      <div className="relative flex flex-col items-center gap-3 bg-gradient-to-t from-black/80 to-transparent px-4 pt-8 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        {live && !cameraProblem && (
          <>
            <p className={`text-sm ${nudge ? "font-semibold text-amber-300" : "text-white/75"}`} data-testid="camera-shutter-help">
              {autoArmed ? "Hold still, taking the photo…" : ready ? "Tap to take the photo" : autoCapture ? "Fit it in the outline. The photo takes itself." : "Hold the button to take it anyway"}
            </p>
            <button
              type="button"
              data-testid="camera-shutter"
              data-ready={ready}
              aria-label={ready ? "Take the photo" : "Take the photo anyway (hold)"}
              disabled={!cameraReady}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                pressStart();
              }}
              onPointerUp={() => pressEnd(false)}
              onPointerCancel={() => pressEnd(true)}
              onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => {
                if ((event.key === "Enter" || event.key === " ") && !event.repeat) pressStart();
              }}
              onKeyUp={(event) => {
                if (event.key === "Enter" || event.key === " ") pressEnd(false);
              }}
              className={`relative grid size-20 place-items-center rounded-full border-4 transition-colors disabled:opacity-40 ${ready ? "border-emerald-400" : "border-white/60"}`}
            >
              {autoArmed && (
                <svg viewBox="0 0 80 80" className="pointer-events-none absolute -inset-1 size-[5.5rem] -rotate-90" data-testid="camera-auto-ring" aria-hidden="true">
                  <circle cx="40" cy="40" r="37" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" pathLength="100" strokeDasharray="100" strokeDashoffset="100">
                    <animate attributeName="stroke-dashoffset" from="100" to="0" dur={`${AUTO_CAPTURE_MS}ms`} fill="freeze" />
                  </circle>
                </svg>
              )}
              <span
                className={`block size-16 rounded-full ${ready ? "bg-emerald-400" : "bg-white/35"}`}
                style={{ transform: holding ? "scale(0.55)" : "scale(1)", transition: holding ? `transform ${LONG_PRESS_MS}ms linear` : "transform 120ms" }}
              />
            </button>
          </>
        )}

        {shot?.phase === "uploading" && (
          <p role="status" className="rounded-2xl bg-black/70 px-4 py-2 text-lg font-semibold" data-testid="camera-upload-status">
            Saving the photo…
          </p>
        )}
        {shot?.phase === "saved" && (
          <p role="status" className="rounded-2xl bg-emerald-500 px-4 py-2 text-center text-lg font-semibold text-emerald-950" data-testid="camera-upload-status">
            {shot.message}
          </p>
        )}
        {shot?.phase === "rejected" && (
          <>
            <p role="alert" className="rounded-2xl bg-amber-400 px-4 py-3 text-center text-base font-semibold text-amber-950" data-testid="camera-upload-status">
              {shot.guidance}
            </p>
            <button type="button" onClick={retake} className="rounded-full bg-white px-6 py-3 text-base font-semibold text-black">
              Try again
            </button>
          </>
        )}
        {shot?.phase === "failed" && (
          <>
            <p role="alert" className="rounded-2xl bg-red-600 px-4 py-2 text-center text-base font-semibold" data-testid="camera-upload-status">
              {shot.message}
            </p>
            <div className="flex gap-3">
              <button type="button" onClick={retake} className="rounded-full bg-white/20 px-6 py-3 text-base font-semibold">
                Retake
              </button>
              <button type="button" onClick={() => shot.phase === "failed" && void upload(shot.blob, shot.url)} className="rounded-full bg-white px-6 py-3 text-base font-semibold text-black">
                Try again
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
