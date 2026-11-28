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
import type { AnswerableItemType, AnswerSource, ItemStatus } from "@onsite/shared";
import { NotImplementedError } from "../errors";

export type StatusInput = {
  type: AnswerableItemType;
  hidden: boolean;
  source: AnswerSource;
  hasValue: boolean;
  confidence: number;
  evidenceCount: number;
  /** Sources disagree, as found by step 6. */
  sourcesDisagree: boolean;
  /** For photo slots, and for items whose only evidence is one photo: that photo is not usable. */
  onlyPhotoIsPoor: boolean;
};

export function decideStatus(_input: StatusInput, _confidenceThreshold: number): ItemStatus {
  throw new NotImplementedError("pipeline/status.decideStatus");
}
