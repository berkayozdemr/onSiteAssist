import type { OverlayShape } from "@onsite/shared";

export type CameraTarget = {
  visitId: string;
  itemId: string;
  partId: string;
  /** The slot title, for example "Open meter cabinet". Shown on screen and sent to Gemini as the target. */
  title: string;
  description?: string;
  /** What was wrong before, for example the quality note of the old photo or "No photo yet". */
  problem?: string;
  /** Forces an outline. Left out, the outline is guessed from the title. */
  shape?: OverlayShape;
  /** Where the camera goes when it closes: the checklist (default) or the final check before leaving. */
  back?: "leave";
};

/** The address of the guided camera for one photo slot. The checklist links here from a flagged item. */
export function cameraLink(target: CameraTarget): string {
  const query = new URLSearchParams({ title: target.title });
  if (target.description) query.set("description", target.description);
  if (target.problem) query.set("problem", target.problem);
  if (target.shape) query.set("shape", target.shape);
  if (target.back) query.set("back", target.back);
  return `/visits/${encodeURIComponent(target.visitId)}/camera/${encodeURIComponent(target.itemId)}/${encodeURIComponent(target.partId)}?${query}`;
}

/**
 * After a photo is saved the camera goes back to `/visits/:visitId` and passes this as router state
 * (`useLocation().state`), so the checklist can scroll to the item and follow the run.
 */
export type CameraResult = { camera: { itemId: string; partId: string; photoId: string; runId: string | null } };
