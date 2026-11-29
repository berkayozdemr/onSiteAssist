import { useAppSettings } from "../lib/appSettings";
/**
 * The consultant's guided camera for one photo slot. Reads the target from the address, sends hint frames
 * and the photo with the signed-in API, and goes back to the checklist when the photo is saved.
 * How to link here is described in ../camera/README.md.
 */
import { useCallback, useEffect, useMemo } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { uploadSlotPhoto } from "../camera/capture";
import { GuidedCamera, type GuidedCameraProps } from "../camera/GuidedCamera";
import { requestHint } from "../camera/hintClient";
import type { CameraResult } from "../camera/link";
import { overlayShapeFrom } from "../camera/shape";
import { cameraOpenedFromChecklist } from "../lib/checklistView";
import { enqueue, isOffline, storeFile } from "../offline/outbox";

function numberParam(params: URLSearchParams, name: string): number | undefined {
  const raw = params.get(name);
  const value = raw === null || raw === "" ? NaN : Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

export function Camera() {
  const { visitId = "", itemId = "", partId = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const title = params.get("title") || "Photo";
  const description = params.get("description") ?? "";
  const problem = params.get("problem") ?? "";
  const shape = overlayShapeFrom(params.get("shape"), title, description);
  const minBrightness = numberParam(params, "minBrightness");
  const minSharpness = numberParam(params, "minSharpness");
  const maxMotion = numberParam(params, "maxMotion");
  const { photoStrictness: strictness } = useAppSettings();
  const thresholds = useMemo(() => ({ minBrightness, minSharpness, maxMotion }), [minBrightness, minSharpness, maxMotion]);
  const target = useMemo(() => ({ visitId, itemId, partId, title, description, problem }), [visitId, itemId, partId, title, description, problem]);
  const toLeaveCheck = params.get("back") === "leave";
  // The checklist goes back to its filter and scroll position when the camera closes.
  useEffect(() => {
    if (!toLeaveCheck) cameraOpenedFromChecklist(visitId);
  }, [toLeaveCheck, visitId]);
  const back = `/visits/${encodeURIComponent(visitId)}${toLeaveCheck ? "/leave" : ""}`;

  const hint = useCallback<GuidedCameraProps["requestHint"]>((frame, options) => requestHint(target, frame, options), [target]);
  const save = useCallback<GuidedCameraProps["save"]>(
    async (photo) => {
      let result: Awaited<ReturnType<typeof uploadSlotPhoto>>;
      try {
        result = await uploadSlotPhoto(target, photo, AbortSignal.timeout(45_000));
      } catch (error) {
        if (!isOffline(error)) throw error;
        // No connection (a basement, usually). The photo stays on the phone and is uploaded and checked later.
        await enqueue({ kind: "slotPhoto", visitId: target.visitId, itemId: target.itemId, partId: target.partId, file: await storeFile(photo, `camera-${Date.now()}.jpg`) });
        const state: CameraResult = { camera: { itemId: target.itemId, partId: target.partId, photoId: "", runId: null } };
        return { status: "saved", message: "Saved on this phone. It uploads when you are back online.", closeAfterMs: 1600, done: () => navigate(back, { state }) };
      }
      const state: CameraResult = { camera: { itemId: target.itemId, partId: target.partId, photoId: result.photo.photoId, runId: result.runId } };
      return {
        status: "saved",
        message: result.runId ? "Saved. Checking the item again…" : "Saved. The item will be checked again on the next run.",
        closeAfterMs: result.runId ? 900 : 2200,
        done: () => navigate(back, { state }),
      };
    },
    [back, navigate, target],
  );

  return (
    <GuidedCamera
      title={title}
      problem={problem}
      shape={shape}
      thresholds={thresholds}
      strictness={strictness}
      debug={params.get("debug") === "1"}
      autoCapture={params.get("auto") === "1"}
      requestHint={hint}
      save={save}
      onClose={() => navigate(back)}
    />
  );
}
