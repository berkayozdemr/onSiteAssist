/**
 * GET /api/eval/summary: the numbers of the accuracy page. They are not computed here: `node eval/summarize.ts`
 * writes summary.json from the committed test reports, and it is bundled with the server. Admins only (index.ts).
 */
import { EvalSummarySchema, type EvalSummary } from "@onsite/shared";
import type { Context } from "hono";
import summaryJson from "./summary.json";

/** Checked once at start, so a hand-edited file that no longer fits fails loudly in the tests and not on the page. */
export const evalSummary: EvalSummary = EvalSummarySchema.parse(summaryJson);

export const evalSummaryRoute = (c: Context) => c.json(evalSummary);
