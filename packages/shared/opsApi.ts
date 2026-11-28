/**
 * Reply of GET /api/ops/summary: what the ops page shows. Built from the stored progress events and the
 * llm_calls rows. It holds ids, counts, times and costs only: no visit name, no phone number, no text.
 */
import { z } from "zod";

const usage = { calls: z.number().int(), inputTokens: z.number(), outputTokens: z.number(), /** Null when a model in the sum has no price set. */ costUsd: z.number().nullable() };

export const OpsRunSchema = z.object({
  runId: z.string(),
  visitId: z.string(),
  scope: z.enum(["full", "partial"]),
  /** "stalled" is a run without a new progress event for ten minutes, for example after the server copy was stopped. */
  status: z.enum(["running", "completed", "failed", "stalled"]),
  startedAt: z.string(),
  durationMs: z.number().nullable(),
  failedStep: z.string().nullable(),
  error: z.string().nullable(),
  ...usage,
});
export type OpsRun = z.infer<typeof OpsRunSchema>;

export const OpsSummarySchema = z.object({
  generatedAt: z.string(),
  windowHours: z.number(),
  /** False when the server runs on the in-memory store and the numbers only cover this server copy. */
  fromClickHouse: z.boolean(),
  health: z.object({ clickhouseReachable: z.boolean(), partners: z.record(z.string(), z.boolean()), revision: z.string().nullable() }),
  totals: z.object({
    runs: z.number().int(),
    completed: z.number().int(),
    failed: z.number().int(),
    stalled: z.number().int(),
    running: z.number().int(),
    /** Failed and stalled runs as a share of the runs that ended, 0 to 1. Null without ended runs. */
    failureRate: z.number().nullable(),
    fullRunP50Ms: z.number().nullable(),
    fullRunP95Ms: z.number().nullable(),
    visits: z.number().int(),
    /** Average over the visits that had at least one Gemini call. */
    costPerVisitUsd: z.number().nullable(),
    tokensPerVisit: z.number().nullable(),
    ...usage,
  }),
  steps: z.array(z.object({ step: z.string(), runs: z.number().int(), failures: z.number().int(), p50Ms: z.number().nullable(), p95Ms: z.number().nullable(), maxMs: z.number().nullable(), ...usage })),
  models: z.array(z.object({ model: z.string(), /** USD per million tokens, when set. */ price: z.object({ input: z.number(), output: z.number() }).nullable(), ...usage })),
  visits: z.array(z.object({ visitId: z.string(), runs: z.number().int(), failedRuns: z.number().int(), lastActivityAt: z.string().nullable(), ...usage })),
  recentRuns: z.array(OpsRunSchema),
});
export type OpsSummary = z.infer<typeof OpsSummarySchema>;
