/**
 * Live camera hint: one small frame plus the target slot in, "ok" or one hint out.
 * Owner: guided camera thread. Fast Gemini model, one request at a time per camera session.
 * The reply is a CameraHint from @onsite/shared. When speech is on, the message is also read by Gradium.
 */
import type { CameraHint, PhotoSlot } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";

export type HintRequest = {
  frame: { mimeType: string; data: Uint8Array };
  slot: Pick<PhotoSlot, "itemId" | "partId" | "title" | "description">;
  /** What was wrong with the earlier photo, if any. */
  previousProblem?: string;
  /** The last hint spoken, so the same hint is not read aloud twice. */
  lastHint?: CameraHint["hint"];
  speak: boolean;
};

export async function cameraHint(_partners: Pick<Partners, "gemini" | "gradium">, _request: HintRequest): Promise<CameraHint> {
  throw new NotImplementedError("camera/hint");
}
