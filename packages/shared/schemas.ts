/**
 * The contracts every module builds against. Each schema is a Zod schema plus the TypeScript type inferred
 * from it, so the same definition checks Gemini replies, API bodies and ClickHouse rows.
 *
 * Reading order: ids and enums, PhotoRecord, Fact, Answer, Flag, Output, progress events, then the small
 * contracts for the camera and the homeowner loop.
 *
 * Rules that hold everywhere:
 *   - Items and parts are identified by their Reonic ids, never by title. Titles repeat in the checklist.
 *   - A fact has exactly one source. Answers and flags point at facts by id. That is the evidence chain.
 *   - Status is set by code (server pipeline/status.ts), never by the model.
 *   - Rows are append-only. A changed answer is a new row with a higher `version`.
 *   - Field names are camelCase here and snake_case in ClickHouse (visitId is visit_id). See db/schema.sql.
 */
import { z } from "zod";
import { FACT_KEY_LIST } from "./factKeys";

// ---------------------------------------------------------------------------------------------------------
// Ids, enums and shared pieces
// ---------------------------------------------------------------------------------------------------------

/**
 * Id formats. All are opaque strings; the prefixes only make logs readable.
 *   visitId  "v_" + random     photoId  "p_" + random     factId  "f_" + random     runId  "r_" + random
 * Use `newId` from ids.ts to create them.
 */
export const VisitIdSchema = z.string().min(1);
export const PhotoIdSchema = z.string().min(1);
export const FactIdSchema = z.string().min(1);
export const RunIdSchema = z.string().min(1);

/** A number from 0 (no idea) to 1 (certain). */
export const ConfidenceSchema = z.number().min(0).max(1);

/** ISO 8601 time in UTC, for example "2026-11-28T16:30:00.000Z". */
export const TimestampSchema = z.iso.datetime();

/** Below this confidence an answer becomes needs_human. The server reads the live value from its config. */
export const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;

/**
 * The status of an item or photo slot. See architecture section 3, "How a status is decided".
 *   filled       has a value, has evidence, confidence at or above the threshold, sources agree
 *   needs_human  has a value but low confidence, or the only photo is poor, or the item is a Signature
 *   missing      visible, and no fact supports any value, or a photo slot has no photo
 *   conflict     photo and transcript support different values
 *   hidden       hidden by a conditionalAction rule. Never reported as missing.
 */
export const ItemStatusSchema = z.enum(["filled", "needs_human", "missing", "conflict", "hidden"]);
export type ItemStatus = z.infer<typeof ItemStatusSchema>;

/** Item types that get an answer. Title, Description and the layout items are display-only. */
export const AnswerableItemTypeSchema = z.enum(["Radio", "Checkbox", "Freetext", "Image", "Signature"]);
export type AnswerableItemType = z.infer<typeof AnswerableItemTypeSchema>;

/** Who set an answer. A human answer always wins and is never overwritten by a pipeline re-run. */
export const AnswerSourceSchema = z.enum(["ai", "human"]);
export type AnswerSource = z.infer<typeof AnswerSourceSchema>;

// ---------------------------------------------------------------------------------------------------------
// Transcript, in Reonic's format
// ---------------------------------------------------------------------------------------------------------

export const TranscriptSchema = z.object({
  meetingName: z.string().optional(),
  segments: z.array(
    z.object({
      timeSeconds: z.number(),
      /** Only "Speaker 1", "Speaker 2" and so on. Step 4 works out who is the consultant. */
      speaker: z.string(),
      text: z.string(),
    }),
  ),
});
export type Transcript = z.infer<typeof TranscriptSchema>;

export const SpeakerRoleSchema = z.enum(["consultant", "homeowner", "other", "unknown"]);
export type SpeakerRole = z.infer<typeof SpeakerRoleSchema>;

/** Where a piece of spoken or written text came from. */
export const TextOriginSchema = z.enum(["meeting", "voice_note", "sms"]);
export type TextOrigin = z.infer<typeof TextOriginSchema>;

/**
 * One stored transcript segment. `segmentIndex` is the position in the visit's segment list, starting at 0.
 * Voice notes and SMS replies are appended as new segments after the meeting, so an index never changes.
 */
export const TranscriptSegmentSchema = z.object({
  visitId: VisitIdSchema,
  segmentIndex: z.number().int().min(0),
  speaker: z.string(),
  speakerRole: SpeakerRoleSchema,
  text: z.string(),
  timeSeconds: z.number().nullable(),
  origin: TextOriginSchema,
});
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

// ---------------------------------------------------------------------------------------------------------
// PhotoRecord: what step 2 knows about one photo
// ---------------------------------------------------------------------------------------------------------

/** What the photo mainly shows. Step 3 uses this, with the caption, to match photos to slots. */
export const PhotoCategorySchema = z.enum([
  "meter_cabinet",
  "meter",
  "service_connection_box",
  "fuse_box",
  "roof_surface",
  "roof_tile",
  "house_exterior",
  "scaffolding_area",
  "heating_system",
  "heating_nameplate",
  "hot_water_tank",
  "solar_thermal",
  "existing_pv",
  "inverter",
  "wallbox",
  "hp_indoor_location",
  "hp_outdoor_location",
  "wall_penetration_inside",
  "wall_penetration_outside",
  "passage",
  "document",
  "other",
]);
export type PhotoCategory = z.infer<typeof PhotoCategorySchema>;

export const PhotoOriginSchema = z.enum(["upload", "guided_camera", "homeowner"]);
export type PhotoOrigin = z.infer<typeof PhotoOriginSchema>;

/** The single problems step 2 can name on a photo. "finger" and "partly_hidden" both also set `obstruction`. */
export const PhotoIssueSchema = z.enum(["blur", "dark", "glare", "finger", "partly_hidden"]);
export type PhotoIssue = z.infer<typeof PhotoIssueSchema>;

export const PhotoQualitySchema = z.object({
  blur: z.boolean(),
  glare: z.boolean(),
  dark: z.boolean(),
  /** A finger, a shadow or an object covers part of the target. */
  obstruction: z.boolean(),
  /** The problems found, most serious first. Tells a finger apart from a target that is cut off or covered. */
  issues: z.array(PhotoIssueSchema).optional(),
  /** False when the photo cannot be used as evidence for its slot. A poor only-photo makes the item needs_human. */
  usable: z.boolean(),
  /** Overall quality from 0 to 1. Used to rank photos inside a slot. */
  score: ConfidenceSchema,
  /** One short sentence for the consultant, for example "Flash glare hides the meter number." */
  note: z.string().optional(),
});
export type PhotoQuality = z.infer<typeof PhotoQualitySchema>;

/** Text read off the photo. The same text usually also becomes a fact (meter_number, main_fuse_rating_a). */
export const ReadableTextSchema = z.object({
  kind: z.enum(["meter_number", "meter_reading", "fuse_rating", "nameplate", "label", "other"]),
  text: z.string(),
});
export type ReadableText = z.infer<typeof ReadableTextSchema>;

export const PhotoRecordSchema = z.object({
  photoId: PhotoIdSchema,
  visitId: VisitIdSchema,
  /** Storage path: "gs://bucket/visits/<visitId>/<photoId>.jpg" when deployed, a local path in development. */
  filePath: z.string(),
  /** SHA-256 of the file bytes, hex. Step 2 results are cached by this hash. */
  fileHash: z.string(),
  mimeType: z.string(),
  origin: PhotoOriginSchema,
  uploadedAt: TimestampSchema,
  /** Original file name. Carries no meaning, kept for the consultant only. */
  fileName: z.string().optional(),

  // --- filled in by step 2. Null until the photo has been analysed.
  category: PhotoCategorySchema.nullable(),
  /** One sentence describing the photo. */
  caption: z.string().nullable(),
  quality: PhotoQualitySchema.nullable(),
  readableText: z.array(ReadableTextSchema),
  /** Set when a local check found this photo to be a near-duplicate. It is then not analysed again. */
  duplicateOfPhotoId: PhotoIdSchema.nullable(),
  /** Gemini model that produced the analysis. */
  model: z.string().nullable(),
  analyzedAt: TimestampSchema.nullable(),
});
export type PhotoRecord = z.infer<typeof PhotoRecordSchema>;

// ---------------------------------------------------------------------------------------------------------
// Fact: one small claim with exactly one source
// ---------------------------------------------------------------------------------------------------------

export const FactKeySchema = z.enum(FACT_KEY_LIST);

/** How sure a spoken statement is. A consultant's measurement beats a homeowner's guess in step 6. */
export const CertaintySchema = z.enum(["measured", "stated", "guessed"]);
export type Certainty = z.infer<typeof CertaintySchema>;

export const PhotoFactSourceSchema = z.object({
  type: z.literal("photo"),
  photoId: PhotoIdSchema,
});

export const TranscriptFactSourceSchema = z.object({
  type: z.literal("transcript"),
  segmentIndex: z.number().int().min(0),
  /** Exact words from the segment. Code checks the quote really appears there and drops the fact if not. */
  quote: z.string().min(1),
  speakerRole: SpeakerRoleSchema,
  certainty: CertaintySchema,
  origin: TextOriginSchema,
});

/** A web source from Tavily. It can confirm or contradict, but never fills an item on its own. */
export const WebFactSourceSchema = z.object({
  type: z.literal("web"),
  url: z.url(),
  title: z.string().optional(),
  /** The photo whose nameplate text triggered the lookup. */
  fromPhotoId: PhotoIdSchema.optional(),
});

/** A point in a photo. x and y run from 0 (left, top) to 1 (right, bottom) of the upright photo. */
export const PhotoPointSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type PhotoPoint = z.infer<typeof PhotoPointSchema>;
export const PhotoLineSchema = z.object({ a: PhotoPointSchema, b: PhotoPointSchema });
export type PhotoLine = z.infer<typeof PhotoLineSchema>;

/**
 * How a measurement was taken.
 *   photo_reference  two points in a photo, scaled by an object of known size in the same photo
 *   roof_data        roof geometry from aerial data (Google Solar API) for the building at the visit's location
 *   manual           the consultant typed the value in on site
 */
export const MeasurementMethodSchema = z.enum(["photo_reference", "roof_data", "manual"]);
export type MeasurementMethod = z.infer<typeof MeasurementMethodSchema>;

/**
 * A measurement taken with the measuring tool. Everything needed to show and check it again travels with
 * the fact: the photo, the two lines and the reference object. See measure.ts.
 */
export const MeasurementFactSourceSchema = z.object({
  type: z.literal("measurement"),
  method: MeasurementMethodSchema,
  /** How far off the value may be, as a share of the value (0.08 is plus or minus 8 percent). Null for manual values. */
  tolerance: z.number().min(0).max(1).nullable(),
  /** photo_reference: the photo that was measured in. */
  photoId: PhotoIdSchema.optional(),
  /** photo_reference: the object of known size, for example "Folding rule, fully open", its length and where it is. */
  reference: z.object({ kind: z.string(), label: z.string(), lengthCm: z.number().positive(), line: PhotoLineSchema }).optional(),
  /** photo_reference: the measured distance. */
  line: PhotoLineSchema.optional(),
  /** photo_reference: who placed the points last. The consultant always confirms before a value is saved. */
  placedBy: z.enum(["ai", "human"]).optional(),
  /** roof_data: where the data comes from, to open and check. */
  url: z.url().optional(),
  /** One short sentence, for example "Aerial imagery from 2023, quality HIGH, 4 roof faces." */
  note: z.string().optional(),
});
export type MeasurementFactSource = z.infer<typeof MeasurementFactSourceSchema>;

export const FactSourceSchema = z.discriminatedUnion("type", [
  PhotoFactSourceSchema,
  TranscriptFactSourceSchema,
  WebFactSourceSchema,
  MeasurementFactSourceSchema,
]);
export type FactSource = z.infer<typeof FactSourceSchema>;

export const FactSchema = z.object({
  factId: FactIdSchema,
  visitId: VisitIdSchema,
  /** One of the keys in factKeys.ts. */
  key: FactKeySchema,
  /** Always a string. How to write it depends on the key's kind, see the header of factKeys.ts. */
  value: z.string().min(1),
  confidence: ConfidenceSchema,
  source: FactSourceSchema,
  /**
   * When a statement changes during the talk, the later fact names the earlier one here. A fact that is
   * named by another fact's `supersedes` is outdated: steps 5 to 7 skip it, the evidence view may show it.
   */
  supersedes: FactIdSchema.nullable(),
  createdAt: TimestampSchema,
});
export type Fact = z.infer<typeof FactSchema>;

// ---------------------------------------------------------------------------------------------------------
// Answer: one versioned answer row per item (per photo slot for Image items)
// ---------------------------------------------------------------------------------------------------------

/** One selected option of a Radio item. `text` is the part's label, copied so the JSON reads on its own. */
export const RadioValueSchema = z.object({ partId: z.string(), text: z.string() });
/** The ticked options of a Checkbox item. `texts` is in the same order as `partIds`. */
export const CheckboxValueSchema = z.object({ partIds: z.array(z.string()), texts: z.array(z.string()) });
/** The text of a Freetext item, as Markdown. */
export const FreetextValueSchema = z.object({ text: z.string() });
/** The photos sorted into one photo slot, best first. */
export const ImageValueSchema = z.object({ photoIds: z.array(PhotoIdSchema) });

export type RadioValue = z.infer<typeof RadioValueSchema>;
export type CheckboxValue = z.infer<typeof CheckboxValueSchema>;
export type FreetextValue = z.infer<typeof FreetextValueSchema>;
export type ImageValue = z.infer<typeof ImageValueSchema>;

const answerBase = {
  visitId: VisitIdSchema,
  itemId: z.string(),
  /** Starts at 1. The app reads the highest version per item (and part). Older rows are the audit trail. */
  version: z.number().int().min(1),
  status: ItemStatusSchema,
  confidence: ConfidenceSchema,
  /** The facts this answer rests on. Empty for missing, hidden and human answers. */
  evidenceFactIds: z.array(FactIdSchema),
  source: AnswerSourceSchema,
  /** One sentence for the consultant: why it is a conflict, what is missing, what to retake. */
  note: z.string().nullable(),
  /** The pipeline run that wrote this row. Null for human edits. */
  runId: RunIdSchema.nullable(),
  createdAt: TimestampSchema,
};

/**
 * The other side of a conflict. The answer's own `value` is the pre-selected side (the photo's value unless
 * the photo is poor or the spoken value was measured), and `alternatives` lists what the other source says.
 */
const alternativesOf = <V extends z.ZodType>(value: V) =>
  z.array(z.object({ value, evidenceFactIds: z.array(FactIdSchema) })).optional();

export const RadioAnswerSchema = z.object({
  ...answerBase,
  type: z.literal("Radio"),
  value: RadioValueSchema.nullable(),
  alternatives: alternativesOf(RadioValueSchema),
});
export const CheckboxAnswerSchema = z.object({
  ...answerBase,
  type: z.literal("Checkbox"),
  value: CheckboxValueSchema.nullable(),
  alternatives: alternativesOf(CheckboxValueSchema),
});
export const FreetextAnswerSchema = z.object({
  ...answerBase,
  type: z.literal("Freetext"),
  value: FreetextValueSchema.nullable(),
  alternatives: alternativesOf(FreetextValueSchema),
});
/** One row per photo slot. `partId` is the Image part the photos belong to. */
export const ImageAnswerSchema = z.object({
  ...answerBase,
  type: z.literal("Image"),
  partId: z.string(),
  value: ImageValueSchema,
});
/** Signatures are never filled by the pipeline. Status is always needs_human, or hidden. */
export const SignatureAnswerSchema = z.object({
  ...answerBase,
  type: z.literal("Signature"),
  value: z.null(),
});

export const AnswerSchema = z.discriminatedUnion("type", [
  RadioAnswerSchema,
  CheckboxAnswerSchema,
  FreetextAnswerSchema,
  ImageAnswerSchema,
  SignatureAnswerSchema,
]);
export type Answer = z.infer<typeof AnswerSchema>;
export type RadioAnswer = z.infer<typeof RadioAnswerSchema>;
export type CheckboxAnswer = z.infer<typeof CheckboxAnswerSchema>;
export type FreetextAnswer = z.infer<typeof FreetextAnswerSchema>;
export type ImageAnswer = z.infer<typeof ImageAnswerSchema>;
export type SignatureAnswer = z.infer<typeof SignatureAnswerSchema>;

/** The key that identifies "the same answer" across versions: the item, plus the part for photo slots. */
export function answerKey(answer: { itemId: string; partId?: string }): string {
  return answer.partId ? `${answer.itemId}:${answer.partId}` : answer.itemId;
}

/** Body of `PATCH /api/visits/:id/items/:itemId`: a human correction, or confirming one side of a conflict. */
export const HumanEditSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("Radio"), partId: z.string().nullable() }),
  z.object({ type: z.literal("Checkbox"), partIds: z.array(z.string()) }),
  z.object({ type: z.literal("Freetext"), text: z.string() }),
]);
export type HumanEdit = z.infer<typeof HumanEditSchema>;

// ---------------------------------------------------------------------------------------------------------
// Evidence and Flag
// ---------------------------------------------------------------------------------------------------------

/**
 * Evidence as shown to people: in the output JSON, in the evidence drawer and on flags. It is a fact, turned
 * into something readable. `fact` is the label from `factLabel`, for example "tile_type = beaver_tail".
 */
export const EvidenceSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("photo"),
    photoId: PhotoIdSchema,
    factId: FactIdSchema.optional(),
    fact: z.string().optional(),
  }),
  z.object({
    type: z.literal("transcript"),
    /** The segment index. */
    segment: z.number().int().min(0),
    quote: z.string(),
    speakerRole: SpeakerRoleSchema.optional(),
    factId: FactIdSchema.optional(),
    fact: z.string().optional(),
  }),
  z.object({
    type: z.literal("web"),
    url: z.url(),
    title: z.string().optional(),
    factId: FactIdSchema.optional(),
    fact: z.string().optional(),
  }),
  z.object({
    type: z.literal("measurement"),
    method: MeasurementMethodSchema,
    /** One sentence that says how it was measured, for example "Measured in a photo against a folding rule (200 cm), plus or minus 6 percent." */
    how: z.string(),
    photoId: PhotoIdSchema.optional(),
    reference: PhotoLineSchema.optional(),
    line: PhotoLineSchema.optional(),
    url: z.url().optional(),
    factId: FactIdSchema.optional(),
    fact: z.string().optional(),
  }),
]);
export type Evidence = z.infer<typeof EvidenceSchema>;

/** The risk rules of step 7. Plain code, no AI. See architecture section 3, "Risk flag rules". */
export const FlagRuleIdSchema = z.enum([
  "possible_asbestos",
  "old_meter_cabinet",
  "weak_main_fuse",
  "no_hot_water_tank",
  "heat_pump_near_neighbours",
  "existing_pv_or_solar_thermal",
  "existing_wallbox",
  "tight_access",
  "possible_listed_building",
]);
export type FlagRuleId = z.infer<typeof FlagRuleIdSchema>;

export const FlagLevelSchema = z.enum(["high", "medium", "info"]);
export type FlagLevel = z.infer<typeof FlagLevelSchema>;

export const FlagSchema = z.object({
  ruleId: FlagRuleIdSchema,
  level: FlagLevelSchema,
  /** One sentence for the planner. */
  text: z.string(),
  evidence: z.array(EvidenceSchema),
  evidenceFactIds: z.array(FactIdSchema),
  /** Guidance link found by Tavily, looked up once per rule and cached. */
  sourceUrl: z.url().optional(),
});
export type Flag = z.infer<typeof FlagSchema>;

// ---------------------------------------------------------------------------------------------------------
// Output: the filled checklist plus flags (step 8, `GET /api/visits/:id/export`)
// ---------------------------------------------------------------------------------------------------------

const outputItemBase = {
  title: z.string(),
  status: ItemStatusSchema,
  confidence: ConfidenceSchema,
  source: AnswerSourceSchema,
  evidence: z.array(EvidenceSchema),
  note: z.string().optional(),
};

const outputAlternativesOf = <V extends z.ZodType>(value: V) =>
  z.array(z.object({ value, evidence: z.array(EvidenceSchema) })).optional();

export const OutputRadioItemSchema = z.object({
  ...outputItemBase,
  type: z.literal("Radio"),
  value: RadioValueSchema.nullable(),
  alternatives: outputAlternativesOf(RadioValueSchema),
});
export const OutputCheckboxItemSchema = z.object({
  ...outputItemBase,
  type: z.literal("Checkbox"),
  value: CheckboxValueSchema.nullable(),
  alternatives: outputAlternativesOf(CheckboxValueSchema),
});
export const OutputFreetextItemSchema = z.object({
  ...outputItemBase,
  type: z.literal("Freetext"),
  value: FreetextValueSchema.nullable(),
  alternatives: outputAlternativesOf(FreetextValueSchema),
});

/** One photo slot of an Image item. */
export const OutputImagePartSchema = z.object({
  title: z.string(),
  status: ItemStatusSchema,
  photoIds: z.array(PhotoIdSchema),
  source: AnswerSourceSchema,
  note: z.string().optional(),
});
export type OutputImagePart = z.infer<typeof OutputImagePartSchema>;

/** An Image item has no status of its own. Each slot in `parts`, keyed by part id, has one. */
export const OutputImageItemSchema = z.object({
  type: z.literal("Image"),
  title: z.string(),
  parts: z.record(z.string(), OutputImagePartSchema),
});

export const OutputSignatureItemSchema = z.object({
  type: z.literal("Signature"),
  title: z.string(),
  /** needs_human, or hidden. */
  status: ItemStatusSchema,
  note: z.string().optional(),
});

export const OutputItemSchema = z.discriminatedUnion("type", [
  OutputRadioItemSchema,
  OutputCheckboxItemSchema,
  OutputFreetextItemSchema,
  OutputImageItemSchema,
  OutputSignatureItemSchema,
]);
export type OutputItem = z.infer<typeof OutputItemSchema>;

/**
 * A disagreement between sources on one of the CROSS_CHECK_KEYS (heating fuel, roof material, main fuse
 * rating, hot water supply). Step 6 compares these even when no checklist item asks for them.
 */
export const KeyFactConflictSchema = z.object({
  key: FactKeySchema,
  /** The value step 6 would pre-select: the photo's, unless the photo is poor or the spoken value was measured. */
  preferredValue: z.string(),
  /** One sentence for the planner that names both sides. */
  note: z.string(),
  evidence: z.array(EvidenceSchema),
  evidenceFactIds: z.array(FactIdSchema),
});
export type KeyFactConflict = z.infer<typeof KeyFactConflictSchema>;

export const OutputSchema = z.object({
  visitId: VisitIdSchema,
  /** The run that produced the latest AI answers. */
  runId: RunIdSchema.nullable(),
  generatedAt: TimestampSchema,
  /**
   * Every answerable item of the checklist, keyed by item id: Radio, Checkbox, Freetext, Image and
   * Signature. Display-only items (Title, Description) are left out. Hidden items are included with
   * status hidden so the planner can see they were skipped on purpose.
   */
  items: z.record(z.string(), OutputItemSchema),
  flags: z.array(FlagSchema),
  /** Key facts on which the sources disagree, whether or not an item asks for them. Absent when there are none. */
  keyFactConflicts: z.array(KeyFactConflictSchema).optional(),
  /** Photos that fit no slot. */
  unsortedPhotoIds: z.array(PhotoIdSchema),
  /** Every photo of the visit, so a photo id can be mapped back to the uploaded file name. */
  photos: z.array(
    z.object({
      photoId: PhotoIdSchema,
      fileName: z.string(),
      /** Copy of PhotoRecord.quality.usable. Absent while the photo has not been analysed. */
      usable: z.boolean().optional(),
    }),
  ),
});
export type Output = z.infer<typeof OutputSchema>;

// ---------------------------------------------------------------------------------------------------------
// Progress events: stored as rows, streamed by `GET /api/visits/:id/events` (Server-Sent Events)
// ---------------------------------------------------------------------------------------------------------

/** The eight pipeline steps, in order. The file for step N is packages/server/src/pipeline/0N-*.ts. */
export const PIPELINE_STEPS = [
  "flatten",
  "photo_vision",
  "slot_matching",
  "transcript",
  "fill_items",
  "cross_check",
  "risk_flags",
  "output",
] as const;
export const PipelineStepSchema = z.enum(PIPELINE_STEPS);
export type PipelineStep = z.infer<typeof PipelineStepSchema>;

/** full: all steps for the whole visit. partial: a fix re-run for some items, see architecture section 4. */
export const RunScopeSchema = z.enum(["full", "partial"]);
export type RunScope = z.infer<typeof RunScopeSchema>;

const progressBase = {
  visitId: VisitIdSchema,
  runId: RunIdSchema,
  /** Counts up from 1 within a run. The stream resumes after the last `seq` the app has seen. */
  seq: z.number().int().min(1),
  at: TimestampSchema,
};

export const ProgressEventSchema = z.discriminatedUnion("type", [
  z.object({ ...progressBase, type: z.literal("run_started"), scope: RunScopeSchema }),
  z.object({ ...progressBase, type: z.literal("step_started"), step: PipelineStepSchema, total: z.number().int().optional() }),
  /** For steps with many parts, for example "photo 12 of 48". */
  z.object({
    ...progressBase,
    type: z.literal("step_progress"),
    step: PipelineStepSchema,
    done: z.number().int(),
    total: z.number().int(),
    message: z.string().optional(),
  }),
  z.object({ ...progressBase, type: z.literal("step_completed"), step: PipelineStepSchema, durationMs: z.number() }),
  /** An item or photo slot got a new answer version. The app re-reads that item. */
  z.object({
    ...progressBase,
    type: z.literal("item_updated"),
    itemId: z.string(),
    partId: z.string().optional(),
    status: ItemStatusSchema,
  }),
  z.object({ ...progressBase, type: z.literal("run_completed"), durationMs: z.number() }),
  z.object({
    ...progressBase,
    type: z.literal("run_failed"),
    step: PipelineStepSchema.optional(),
    error: z.string(),
  }),
]);
export type ProgressEvent = z.infer<typeof ProgressEventSchema>;
export type ProgressEventType = ProgressEvent["type"];

// ---------------------------------------------------------------------------------------------------------
// Guided camera: `POST /api/camera/hint`
// ---------------------------------------------------------------------------------------------------------

/** The fixed list of hints. "ok" means the target is visible and complete. */
export const CameraHintCodeSchema = z.enum([
  "ok",
  "move_left",
  "move_right",
  "move_up",
  "move_down",
  "move_closer",
  "move_back",
  "open_cover",
  "too_dark",
  "reduce_glare",
  "hold_still",
  "remove_obstruction",
  "wrong_target",
]);
export type CameraHintCode = z.infer<typeof CameraHintCodeSchema>;

export const CameraHintSchema = z.object({
  hint: CameraHintCodeSchema,
  /** A short sentence to show and to read aloud, for example "Open the cover." */
  message: z.string(),
  /** Gradium speech for `message`, as a data URL. Absent when speech is off or the hint was already spoken. */
  audioDataUrl: z.string().optional(),
});
export type CameraHint = z.infer<typeof CameraHintSchema>;

/** The outline drawn over the live video. Unknown slots get "frame". */
export const OverlayShapeSchema = z.enum(["cabinet", "meter_display", "service_box", "nameplate", "roof_tile", "wall_area", "frame"]);
export type OverlayShape = z.infer<typeof OverlayShapeSchema>;

// ---------------------------------------------------------------------------------------------------------
// Homeowner loop: one SMS request for one item
// ---------------------------------------------------------------------------------------------------------

export const OutreachStatusSchema = z.enum(["draft", "sent", "delivered", "answered", "expired", "failed"]);
export type OutreachStatus = z.infer<typeof OutreachStatusSchema>;

export const OutreachChannelSchema = z.enum(["whatsapp", "sms"]);
export type OutreachChannel = z.infer<typeof OutreachChannelSchema>;

/** The little the chatbot has to remember between two messages. Kept on the request, so any server copy can go on. */
export const OutreachChatSchema = z.object({
  /**
   * Tries that were not good enough: photos that did not show the slot, or answers that named none of the
   * question's options. After a few the photo or the words are passed on as they are.
   */
  photoAttempts: z.number().int().min(0),
  /** Messages the bot has sent after the first one. A hard cap, so no conversation runs forever. */
  botTurns: z.number().int().min(0),
  /** What was wrong with the last photo, so the next check looks at it first. */
  lastProblem: z.string().nullable().optional(),
  /** The language the homeowner writes in, as a two-letter code ("de"). The bot answers in it. Not set until they have written a sentence. */
  language: z.string().nullable().optional(),
});
export type OutreachChat = z.infer<typeof OutreachChatSchema>;

/**
 * Set on a request that belongs to the pre-visit prep: the questions the bot asks the homeowner before the
 * visit, one after the other. `position` starts at 1. Only one of them is open at a time; the others wait as drafts.
 */
export const OutreachPrepSchema = z.object({
  position: z.number().int().min(1),
  total: z.number().int().min(1),
  /** The day of the visit (YYYY-MM-DD), when one was given at the start. Kept so it can be shown and named again. */
  visitDate: z.iso.date().optional(),
});
export type OutreachPrep = z.infer<typeof OutreachPrepSchema>;

export const OutreachRequestSchema = z.object({
  requestId: z.string(),
  visitId: VisitIdSchema,
  itemId: z.string(),
  /** Set when the request asks for a photo for one slot. */
  partId: z.string().nullable(),
  /** Random one-time token. It only allows answering this one request. */
  token: z.string(),
  /** The SMS text. Written by Gemini, editable by the consultant before sending. */
  message: z.string(),
  status: OutreachStatusSchema,
  createdAt: TimestampSchema,
  expiresAt: TimestampSchema,
  /** The number the SMS went to, digits only with country code (491701234567). Set once the request is sent. */
  homeownerPhone: z.string().nullable().optional(),
  /** Vonage's id of the sent message (SMS id or WhatsApp message uuid). The delivery status webhook is matched to the request through it. */
  vonageMessageId: z.string().nullable().optional(),
  /** How the request went out. WhatsApp is tried first; SMS is the fallback. Not set on a draft. */
  channel: OutreachChannelSchema.nullable().optional(),
  /** Where the WhatsApp conversation stands. Not set for SMS. */
  chat: OutreachChatSchema.nullable().optional(),
  /** Set when the request is one of the pre-visit prep questions. See server/src/outreach/previsit.ts. */
  prep: OutreachPrepSchema.nullable().optional(),
});
export type OutreachRequest = z.infer<typeof OutreachRequestSchema>;
