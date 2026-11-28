/**
 * The accuracy page of the app (/eval, admins only): what the test runs in eval/ scored.
 *
 * The numbers are not computed on the server. `node eval/summarize.ts` reads the committed reports in
 * eval/reports and writes server/src/eval/summary.json, which GET /api/eval/summary serves as it is. After a
 * new test run: point eval/reports/dashboard.config.json at it, run the script, commit and deploy.
 */
import { z } from "zod";

const ScoreSchema = z.object({ correct: z.number().int().min(0), total: z.number().int().min(0) });
export type EvalScore = z.infer<typeof ScoreSchema>;

/** One row inside a suite: a visit, a kind of check, a photo case or a group of conversations. */
const EvalRowSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** A second line, for example the title of a test visit. */
  detail: z.string().optional(),
  after: ScoreSchema,
  /** Missing when the earlier run did not measure this row. */
  before: ScoreSchema.optional(),
});
export type EvalRow = z.infer<typeof EvalRowSchema>;

const EvalSuiteSchema = z.object({
  id: z.enum(["visits_original", "visits_hard", "photos", "chat"]),
  title: z.string(),
  /** What one point of the score is: "checks", "photos", "conversations". */
  unit: z.string(),
  /** One sentence on what is tested. */
  about: z.string(),
  after: ScoreSchema,
  before: ScoreSchema.optional(),
  /** Why before and after are not a like-for-like comparison, when they are not. */
  beforeNote: z.string().optional(),
  /** Sections of rows, for example "By kind of check" and "By visit". */
  groups: z.array(z.object({ title: z.string(), rows: z.array(EvalRowSchema) })),
});
export type EvalSuite = z.infer<typeof EvalSuiteSchema>;

const EvalFailureSchema = z.object({
  suite: EvalSuiteSchema.shape.id,
  /** What goes wrong, in plain words. */
  text: z.string(),
  /** How many points it costs. */
  count: z.number().int().min(1),
  /** Where it happens: visits, photo cases or conversations. */
  where: z.array(z.string()),
});
export type EvalFailure = z.infer<typeof EvalFailureSchema>;

export const EvalSummarySchema = z.object({
  /** When summary.json was written. */
  generatedAt: z.string(),
  /** The day of the latest run, as YYYY-MM-DD. */
  runDate: z.string(),
  /** The commit of the app the latest run tested. */
  version: z.string(),
  models: z.array(z.string()),
  suites: z.array(EvalSuiteSchema),
  /** What still fails in the latest run, most costly first. */
  failures: z.array(EvalFailureSchema),
  /** Things a reader must know to read the numbers fairly. */
  notes: z.array(z.string()),
});
export type EvalSummary = z.infer<typeof EvalSummarySchema>;
