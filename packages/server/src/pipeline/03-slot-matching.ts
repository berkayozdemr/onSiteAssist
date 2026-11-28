/**
 * Step 3: match photos to slots. One Gemini text call plus code rules.
 * Gemini sees the slot titles and descriptions plus each photo's category and caption, and proposes
 * assignments with a reason. Code then enforces maxAttachments, ranks by quality, lets one photo sit in
 * several slots (meter 1.8.0 appears in two blocks) and lists the leftovers as unsorted.
 * The model never sees the images again here.
 */
import type { PhotoRecord, PhotoSlot } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { RunContext, SlotMatching } from "./types";

export async function matchPhotosToSlots(_ctx: RunContext, _input: { slots: PhotoSlot[]; photos: PhotoRecord[] }): Promise<SlotMatching> {
  throw new NotImplementedError("pipeline/03-slot-matching");
}
