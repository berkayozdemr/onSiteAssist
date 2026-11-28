import { useEffect, useRef, useState, type RefObject } from "react";

export type CameraProblem = "denied" | "no_camera" | "insecure" | "failed";

export type CameraStream = {
  videoRef: RefObject<HTMLVideoElement | null>;
  /** The video track, once the camera is running. Needed for the torch. */
  track: MediaStreamTrack | null;
  ready: boolean;
  problem: CameraProblem | null;
};

function problemOf(error: unknown): CameraProblem {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "no_camera";
  return "failed";
}

/** Opens the back camera into a video element and closes it again when the page is left. */
export function useCameraStream(active: boolean): CameraStream {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [track, setTrack] = useState<MediaStreamTrack | null>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<CameraProblem | null>(null);

  useEffect(() => {
    if (!active) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setProblem(globalThis.isSecureContext ? "no_camera" : "insecure");
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    setProblem(null);
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } })
      .then(async (opened) => {
        if (cancelled) {
          opened.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = opened;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = opened;
        await video.play().catch(() => undefined);
        if (cancelled) return;
        setTrack(opened.getVideoTracks()[0] ?? null);
        setReady(true);
      })
      .catch((error: unknown) => {
        if (!cancelled) setProblem(problemOf(error));
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      setTrack(null);
      setReady(false);
    };
  }, [active]);

  return { videoRef, track, ready, problem };
}
