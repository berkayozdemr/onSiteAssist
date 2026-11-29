/**
 * Status rules. Code only, so the status is predictable. See architecture section 3, "How a status is decided".
 *
 *   hidden       a show/hide rule hides the item
 *   conflict     photo and transcript support different values
 *   missing      visible, and no fact supports any value, or a photo slot has no photo
 *   needs_human  has a value but confidence is below the threshold, or the only photo is poor, or it is a Signature
 *   filled       has a value, has evidence, confidence at or above the threshold, and sources agree
 *
 * A human answer always wins: its status is filled and a re-run does not overwrite it.
 */
import { UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import type { AnswerableItemType, AnswerSource, ItemStatus } from "@onsite/shared";

export type StatusInput = {
  type: AnswerableItemType;
  hidden: boolean;
  source: AnswerSource;
  hasValue: boolean;
  confidence: number;
  /** Facts behind the value. For a photo slot: the number of photos in it. */
  evidenceCount: number;
  /** Sources disagree, as found by step 6. */
  sourcesDisagree: boolean;
  /** For photo slots, and for items whose only evidence is one photo: that photo is not usable. */
  onlyPhotoIsPoor: boolean;
};

/** The rules are checked from top to bottom and the first one that applies wins. */
export function decideStatus(input: StatusInput, confidenceThreshold: number): ItemStatus {
  if (input.hidden) return "hidden";
  // Only a person can sign, whatever else is known.
  if (input.type === "Signature") return "needs_human";
  if (!input.hasValue) return "missing";
  // A person chose this value, so there is nothing left to doubt.
  if (input.source === "human") return "filled";
  if (input.sourcesDisagree) return "conflict";
  if (input.onlyPhotoIsPoor) return "needs_human";
  if (input.evidenceCount === 0) return "needs_human";
  // An answer that code marked as unverified (prompts/untrusted.ts) is never filled, whatever the threshold in
  // the settings is. Lowering the threshold cannot make an unchecked homeowner message or an unsupported quote count.
  if (input.confidence <= UNVERIFIED_MAX_CONFIDENCE) return "needs_human";
  if (input.confidence < confidenceThreshold) return "needs_human";
  return "filled";
}
