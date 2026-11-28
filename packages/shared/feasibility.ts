/**
 * The on-site feasibility verdict: can the consultant quote before leaving the house?
 *
 * One verdict per topic (meter cabinet, heat pump placement, PV size), each with a status, a confidence,
 * the points behind it and their evidence, plus what is still missing to firm it up. The server works it out
 * with plain rules over facts and answers (packages/server/src/feasibility/verdict.ts), so the same facts
 * always give the same verdict. It is part of `VisitDetail` and is not written to the database.
 */
import { z } from "zod";
import { ConfidenceSchema, EvidenceSchema } from "./schemas";

export const FeasibilityTopicIdSchema = z.enum(["meter_cabinet", "heat_pump", "pv"]);
export type FeasibilityTopicId = z.infer<typeof FeasibilityTopicIdSchema>;

/**
 *   ok       fine as it is
 *   caution  works, but adds work or cost that belongs in the quote, or needs a check
 *   blocker  do not give a firm quote before this is cleared
 *   unknown  not enough was captured to say
 */
export const FeasibilityPointStatusSchema = z.enum(["ok", "caution", "blocker", "unknown"]);
export type FeasibilityPointStatus = z.infer<typeof FeasibilityPointStatusSchema>;

/** A topic can also be `not_planned`: the customer does not want this product. */
export const FeasibilityStatusSchema = z.enum(["ok", "caution", "blocker", "unknown", "not_planned"]);
export type FeasibilityStatus = z.infer<typeof FeasibilityStatusSchema>;

/** One finding behind a verdict, in one sentence, with the facts it rests on. */
export const FeasibilityPointSchema = z.object({
  status: FeasibilityPointStatusSchema,
  text: z.string(),
  evidence: z.array(EvidenceSchema),
});
export type FeasibilityPoint = z.infer<typeof FeasibilityPointSchema>;

/** Something to capture before leaving, with the checklist item where it can be captured, when there is one. */
export const FeasibilityGapSchema = z.object({
  text: z.string(),
  itemId: z.string().optional(),
});
export type FeasibilityGap = z.infer<typeof FeasibilityGapSchema>;

export const PvEstimateSchema = z.object({
  /** Rough size the roof can carry, in kWp. */
  minKwp: z.number(),
  maxKwp: z.number(),
  /** The usable roof area the estimate is based on, in m2. */
  areaM2: z.number(),
  /** The size the customer asked for, when one was said. */
  desiredKwp: z.number().optional(),
});
export type PvEstimate = z.infer<typeof PvEstimateSchema>;

export const FeasibilityTopicSchema = z.object({
  topic: FeasibilityTopicIdSchema,
  status: FeasibilityStatusSchema,
  /** The verdict in a few words, for example "Upgrade needed" or "Roof fits about 9 to 11 kWp". */
  headline: z.string(),
  /** 0 to 1: how much of what the verdict needs is known, and how strong those sources are. */
  confidence: ConfidenceSchema,
  /** For example "3 of 5 inputs known". */
  basis: z.string(),
  points: z.array(FeasibilityPointSchema),
  missing: z.array(FeasibilityGapSchema),
  /** Only on the PV topic, and only when a roof area is known. */
  pvEstimate: PvEstimateSchema.optional(),
});
export type FeasibilityTopic = z.infer<typeof FeasibilityTopicSchema>;

/**
 *   ready       quote now
 *   conditions  quote now, with the listed extras in it
 *   incomplete  something needed for the quote was not captured yet
 *   blocked     at least one blocker
 */
export const FeasibilityOverallSchema = z.enum(["ready", "conditions", "incomplete", "blocked"]);
export type FeasibilityOverall = z.infer<typeof FeasibilityOverallSchema>;

export const FeasibilitySchema = z.object({
  overall: FeasibilityOverallSchema,
  headline: z.string(),
  topics: z.array(FeasibilityTopicSchema),
  /** Every blocker point of every topic, so they can be shown first. */
  blockers: z.array(FeasibilityPointSchema.extend({ topic: FeasibilityTopicIdSchema })),
});
export type Feasibility = z.infer<typeof FeasibilitySchema>;
