/**
 * Inputs and outputs of the pipeline steps. Things that leave the server (facts, answers, flags, output,
 * progress events) are defined in @onsite/shared. This file only holds what passes between steps.
 */
import type {
  Answer,
  CheckboxValue,
  Fact,
  FlatChecklist,
  FreetextValue,
  PhotoRecord,
  PipelineStep,
  ProgressEvent,
  RadioValue,
  RunScope,
  TranscriptSegment,
} from "@onsite/shared";
import type { Config } from "../config";
import type { Partners } from "../partners";

/** A progress event before the run adds visitId, runId, seq and at. */
export type ProgressInput = ProgressEvent extends infer E ? (E extends ProgressEvent ? Omit<E, "visitId" | "runId" | "seq" | "at"> : never) : never;

/** Handed to every step that calls a partner or reports progress. */
export type RunContext = {
  visitId: string;
  runId: string;
  scope: RunScope;
  config: Config;
  partners: Partners;
  /** Stores a progress row. The live stream reads those rows, so any server copy can serve it. */
  emit(event: ProgressInput): Promise<void>;
  /**
   * True for the demo visit, which a jury tries out at a desk: its photos may be taken off a screen that shows
   * the real photo, and step 2 judges what the screen shows. Everywhere else a photo of a screen proves nothing.
   */
  screenPhotosAllowed?: boolean;
};

// --- step 2
export type PhotoAnalysis = {
  /** The record with category, caption, quality and readable text filled in. */
  photo: PhotoRecord;
  /** Facts with source type "photo". Keys come from the fixed vocabulary only. */
  facts: Fact[];
};

// --- step 3
export type SlotAssignment = {
  /** "<itemId>:<partId>" */
  slotId: string;
  itemId: string;
  partId: string;
  /**
   * Best photo first: usable photos by quality score, then the poor ones. Never more than the slot's
   * maxAttachments. One photo may sit in several slots. A poor photo is still listed, see `reshootPhotoIds`.
   */
  photoIds: string[];
  /** Why Gemini put the photos here. Shown in the evidence view. */
  reason: string | null;
  /** The photos in `photoIds` that are not usable as evidence (blur, glare, dark, finger, partly hidden). */
  reshootPhotoIds?: string[];
  /** True when the slot has no usable photo at all, so it should be retaken. Step 6 turns this into needs_human. */
  needsReshoot?: boolean;
  /** One sentence for the consultant when `needsReshoot` is true, for example "Retake: flash glare hides the meter display." */
  note?: string | null;
};
export type SlotMatching = {
  /** One entry per slot that got at least one photo, including slots whose only photos are poor. */
  assignments: SlotAssignment[];
  /** Slots with no photo at all. They become missing. */
  emptySlotIds: string[];
  /** Photos that fit no slot. */
  unsortedPhotoIds: string[];
};

// --- step 4
export type TranscriptUnderstanding = {
  /** The same segments with speakerRole filled in. */
  segments: TranscriptSegment[];
  /** Facts with source type "transcript". Every quote has been checked against its segment. */
  facts: Fact[];
};

// --- step 5
/** What Gemini proposes for one item, before code decides the status. Image and Signature items have no draft. */
export type DraftAnswer = {
  itemId: string;
  evidenceFactIds: string[];
  confidence: number;
} & (
  | { type: "Radio"; value: RadioValue | null; alternatives?: DraftAlternative<RadioValue>[] }
  | { type: "Checkbox"; value: CheckboxValue | null; alternatives?: DraftAlternative<CheckboxValue>[] }
  | { type: "Freetext"; value: FreetextValue | null; alternatives?: DraftAlternative<FreetextValue>[] }
);

/** A second value the facts also support. Step 6 uses it to show the other side of a conflict. */
export type DraftAlternative<V> = { value: V; evidenceFactIds: string[] };

// --- step 6
export type CrossCheckResult = {
  /** One answer per visible answerable item and per photo slot, with the final status. Hidden items have status hidden. */
  answers: Answer[];
};

// --- run.ts
/** What to run. See architecture section 4, "What gets re-run after a fix". */
export type RunRequest =
  | { scope: "full"; visitId: string }
  | { scope: "partial"; visitId: string; trigger: { type: "new_photo"; photoId: string; itemId: string; partId: string } }
  | { scope: "partial"; visitId: string; trigger: { type: "human_edit"; itemId: string } }
  | { scope: "partial"; visitId: string; trigger: { type: "new_text"; segmentIndexes: number[] } }
  /** Facts that were stored outside a run, for example measurements. Step 5 runs for the segments they touch. */
  | { scope: "partial"; visitId: string; trigger: { type: "new_facts"; factIds: string[] } };

export type { Answer, Fact, FlatChecklist, PhotoRecord, PipelineStep, TranscriptSegment };
