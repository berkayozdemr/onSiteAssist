/**
 * Small contracts for the guided camera that both the phone and the server need.
 * The hint codes and the CameraHint shape are in schemas.ts.
 */
import { z } from "zod";
import { PhotoRecordSchema, RunIdSchema, type CameraHintCode } from "./schemas";

/** The sentence shown and read aloud for a hint when the model gives none. Also used for the on-phone checks. */
export const CAMERA_HINT_MESSAGES: Record<CameraHintCode, string> = {
  ok: "Looks good. Take the photo.",
  move_left: "Move left.",
  move_right: "Move right.",
  move_up: "Move up.",
  move_down: "Move down.",
  move_closer: "Move closer.",
  move_back: "Step back.",
  open_cover: "Open the cover.",
  too_dark: "Too dark. Turn on the flash.",
  reduce_glare: "Tilt the phone to avoid glare.",
  hold_still: "Hold still.",
  remove_obstruction: "Something is in the way.",
  wrong_target: "This is not the right object.",
};

/** Reply of POST /api/visits/:id/items/:itemId/parts/:partId/photos. */
export const SlotPhotoUploadResultSchema = z.object({
  /** The stored photo, not analysed yet. Step 2 fills it in during the partial run. */
  photo: PhotoRecordSchema,
  /** The partial run that re-checks the item. Null when the photo was saved but the run could not start. */
  runId: RunIdSchema.nullable(),
});
export type SlotPhotoUploadResult = z.infer<typeof SlotPhotoUploadResultSchema>;
