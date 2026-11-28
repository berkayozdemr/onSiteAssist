/**
 * Prompt for the measuring tool: find an object of known length in one photo, and the distance to measure.
 * Strong model, one call, only when the consultant opens the tool. The reply is a proposal: the consultant
 * sees both lines on the photo and moves them before anything is saved.
 */
import { MEASURE_TARGETS, PHOTO_MEASURE_KEYS, REFERENCE_OBJECTS, type MeasureKey, type MeasureTarget, type ReferenceKind } from "@onsite/shared";
import { z } from "zod";

const KNOWN_KINDS = (Object.keys(REFERENCE_OBJECTS) as ReferenceKind[]).filter((kind) => kind !== "custom");

/** Gemini's own convention for points: [y, x], each from 0 to 1000, origin at the top left. */
const Point = z.array(z.number()).length(2);

export const MeasureReplySchema = z.object({
  /** The reference object, or "none" when the photo shows no object from the list clearly and fully. */
  referenceKind: z.enum(["none", ...KNOWN_KINDS] as [string, ...string[]]),
  referenceStart: Point.nullable(),
  referenceEnd: Point.nullable(),
  /** What the photo is best used to measure, or "none". */
  target: z.enum(["none", ...PHOTO_MEASURE_KEYS] as [string, ...string[]]),
  targetStart: Point.nullable(),
  targetEnd: Point.nullable(),
  /** One short sentence for the consultant. */
  note: z.string(),
});
export type MeasureReply = z.infer<typeof MeasureReplySchema>;

export const measureSystem = [
  "You help an installer measure a distance in one photo from a site visit to a German home.",
  "The method: the photo must show an object of known length. The installer marks that object and the distance, and the distance follows from the ratio. You propose both lines.",
  "",
  "Reference objects you may use, and what to mark on each:",
  ...KNOWN_KINDS.map((kind) => `- ${kind}: ${REFERENCE_OBJECTS[kind].label} (${REFERENCE_OBJECTS[kind].lengthCm} cm). Mark ${REFERENCE_OBJECTS[kind].mark}.`),
  "Use a reference only when both of its ends are visible and you are sure what it is. A yellow or white folding rule (Zollstock) with all segments unfolded is folding_rule. Use door_leaf only for a normal interior room door seen fully from bottom to top, never for a cellar hatch, a house door or a low passage. When nothing fits, answer \"none\" and null points. Never invent a reference.",
  "",
  "What can be measured, and what to mark:",
  ...PHOTO_MEASURE_KEYS.map((key) => `- ${key}: ${MEASURE_TARGETS[key].label}. ${(MEASURE_TARGETS[key] as MeasureTarget).hint ?? ""}`),
  "",
  "Points are [y, x], each from 0 to 1000, with [0, 0] at the top left of the photo.",
  "Place the two ends of the distance as exactly as you can. The distance should lie in the same plane as the reference, at about the same depth from the camera.",
  "note: one short sentence in English. When there is no reference, say what to lay where, for example \"Lay an open folding rule across the doorway and retake the photo.\" When the reference is far in front of or behind the distance, warn about it. Otherwise say what you marked.",
].join("\n");

export function measurePrompt(key: MeasureKey | undefined): string {
  return key ? `The installer wants to measure: ${key} (${MEASURE_TARGETS[key].label}). Use this as the target. Reply with JSON.` : "Pick the target that fits this photo best. Reply with JSON.";
}
