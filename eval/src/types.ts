/**
 * Types for the eval harness. Two worlds meet here:
 *   - Expected*: what we decided in advance, stored in eval/visits/<visit>/expected.json
 *   - Actual*:   what the pipeline produced, in the Output format of packages/shared/schemas.ts
 * The harness has no dependencies, so the few Output fields it reads are re-declared loosely below.
 */

export const STATUSES = ["filled", "missing", "conflict", "needs_human", "hidden"] as const;
export type Status = (typeof STATUSES)[number];
/** One status, or a list when more than one outcome is right. */
export type StatusSpec = Status | Status[];

// --- checklist (subset of packages/shared/checklist.types.ts)

export type ConditionalAction = {
  action: "show" | "hide";
  condition: { type: "partFilled"; filled: boolean; itemId: string; partId: string };
};
export type ChecklistPart = { id: string; text?: string; title?: string };
export type ChecklistItem = {
  id: string;
  type: string;
  title?: string;
  parts?: ChecklistPart[];
  conditionalAction?: ConditionalAction;
};
export type ChecklistSegment = { name: string; conditionalAction?: ConditionalAction; items: ChecklistItem[] };
export type ChecklistBlock = { name: string; conditionalAction?: ConditionalAction; segments: ChecklistSegment[] };
export type Checklist = { name?: string; type: string; blocks: ChecklistBlock[] };

// --- expected.json

export type ExpectedEvidence = { photos?: string[]; segments?: number[]; quotes?: string[] };

export type ExpectedPart = {
  title: string;
  /** Left out when the slot has no single right status. */
  status?: StatusSpec;
  /** File names that must be in this slot. */
  photos: string[];
  /** File names that may be in this slot without counting as misplaced. */
  alsoOk: string[];
  /** At least one of these files must be in this slot. For duplicates, where either copy is right. */
  anyOf?: string[];
};

export type ExpectedItem = {
  type: "Radio" | "Checkbox" | "Freetext" | "Image" | "Signature";
  title: string;
  status?: StatusSpec;
  /** Radio: {partId, text}. Checkbox: {partIds, texts}. For a conflict this is the pre-selected side. */
  value?: { partId?: string; text?: string; partIds?: string[]; texts?: string[] };
  /** Radio: other options that also count as right. */
  acceptPartIds?: string[];
  /** Checkbox: options that must be ticked / must not be ticked, when the exact set is not fixed. */
  mustInclude?: { partId: string; text: string }[];
  mustExclude?: { partId: string; text: string }[];
  /** Freetext: every inner list is one fact, written as alternatives. All facts must appear. */
  keyFacts?: string[][];
  /** Image: one entry per photo slot, keyed by part id. */
  parts?: Record<string, ExpectedPart>;
  evidence?: ExpectedEvidence;
  /** Id of the planted case this item belongs to, see visit.json plantedCases. */
  case?: string;
  note?: string;
};

export type ExpectedFlag = { ruleId: string; level: string; evidence?: ExpectedEvidence; case?: string };

/** Sources disagree on a key fact that no checklist item asks for (heating fuel, roof material, main fuse). */
export type ExpectedKeyConflict = {
  key: string;
  /** The value that should be pre-selected, written as alternatives. Left out when either side is fine. */
  preferred?: string[];
  evidence?: ExpectedEvidence;
  case?: string;
};

export type Expected = {
  visitId: string;
  checklist: string;
  items: Record<string, ExpectedItem>;
  /** required must fire, optional may fire, forbidden must not fire. Anything else is a false alarm. */
  flags: { required: ExpectedFlag[]; optional: string[]; forbidden?: { ruleId: string; case?: string }[] };
  /** Key facts on which the sources must be reported as disagreeing, and keys where no conflict may be reported. */
  keyConflicts?: { required: ExpectedKeyConflict[]; forbidden?: { key: string; case?: string }[] };
  /** Photos that must not be sorted anywhere: their slots are hidden, or they show nothing a slot asks for. */
  unsortedPhotos: string[];
  unsortedCase?: string | null;
  /** Photos planted as unusable. */
  badPhotos: { file: string; problem: string; case?: string }[];
  notScored: { itemId: string; title: string }[];
};

export type VisitMeta = {
  visitId: string;
  title: string;
  profile: string;
  checklist: string;
  photosDir: string;
  transcript: string;
  speakerRoles: Record<string, string>;
  plantedCases: { id: string; description: string }[];
  /** True for a visit where nearly nothing can be filled, so an empty output is close to right on purpose. */
  emptyIsNearlyRight?: boolean;
  photos: { file: string; origin: string; shows: string; quality: string }[];
};

export type Transcript = { meetingName?: string; segments: { timeSeconds: number; speaker: string; text: string }[] };

/** Everything the harness knows about one test visit. */
export type TestVisit = {
  dir: string;
  meta: VisitMeta;
  expected: Expected;
  checklist: Checklist;
  checklistPath: string;
  transcript: Transcript;
  transcriptPath: string;
  photosDir: string;
};

// --- pipeline output (loose view of OutputSchema)

export type ActualEvidence = { type?: string; photoId?: string; segment?: number; quote?: string };
export type ActualPart = { status?: string; photoIds?: string[] };
export type ActualItem = {
  type?: string;
  status?: string;
  value?: { partId?: string; partIds?: string[]; text?: string } | null;
  evidence?: ActualEvidence[];
  alternatives?: { evidence?: ActualEvidence[] }[];
  parts?: Record<string, ActualPart>;
};
export type ActualFlag = { ruleId?: string; level?: string; text?: string; evidence?: ActualEvidence[] };
export type ActualPhoto = { photoId: string; fileName: string; usable?: boolean; quality?: { usable?: boolean } | null };
export type ActualKeyConflict = { key?: string; preferredValue?: string; evidence?: ActualEvidence[] };
export type ActualOutput = {
  keyFactConflicts?: ActualKeyConflict[];
  visitId?: string;
  runId?: string | null;
  items?: Record<string, ActualItem>;
  flags?: ActualFlag[];
  unsortedPhotoIds?: string[];
  photos?: ActualPhoto[];
};

// --- results

/** Same vocabulary as the `metric` column of eval_item_results, plus photo_quality. */
export type Metric = "value" | "status" | "slot" | "flag" | "evidence" | "photo_quality";

export type Check = {
  visitId: string;
  itemId: string;
  partId: string;
  itemType: string;
  title: string;
  metric: Metric;
  expected: string;
  actual: string;
  correct: boolean;
  /** Short machine-readable reason when wrong, null when right. */
  errorType: string | null;
  /** Planted case this check belongs to, if any. */
  caseId: string | null;
};

export type VisitResult = {
  visitId: string;
  title: string;
  pipelineVisitId: string | null;
  startedAt: string;
  finishedAt: string;
  error: string | null;
  checks: Check[];
};
