/**
 * Step 4, second look: is every spoken fact really said?
 *
 * The first call reads the whole talk and proposes facts. Code then checks what code can check: the key, the
 * value, that the quote stands in the segment, that a number is said. What code cannot check is meaning: a real
 * quote can be about something else than the fact that cites it, by a model's mistake or because somebody in the
 * talk said a sentence made to be misread. So every fact is looked at a second time, on its own, by a call that
 * sees only the claim, its quote and the line before, and can answer only yes or no (prompts/04-support.ts).
 *
 *   yes         the fact stays as it is.
 *   no          the fact is dropped and reported with the reason "not_supported".
 *   no answer   the check failed or left the fact out. The fact stays, but as unverified: it cannot fill an
 *               item and raises no flag until a person has confirmed it (prompts/untrusted.ts).
 *
 * The check fails closed. Nothing becomes more trusted through it, and without it nothing is trusted.
 */
import type { Fact, TranscriptSegment } from "@onsite/shared";
import { log } from "../log";
import { buildSupportPrompt, SupportReplySchema, supportSystem, type SupportClaim } from "../prompts/04-support";
import { UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import type { RunContext } from "./types";

/** Claims per call. Small enough that the reply stays short and one bad call costs few facts. */
const CLAIMS_PER_CALL = 40;

export type SupportVerdicts = { supported: Fact[]; unsupported: Fact[]; unchecked: Fact[] };

export async function checkSupport(ctx: RunContext, facts: Fact[], segments: TranscriptSegment[]): Promise<SupportVerdicts> {
  const byIndex = new Map(segments.map((segment) => [segment.segmentIndex, segment]));
  const claims: SupportClaim[] = [];
  const unchecked: Fact[] = [];
  for (const fact of facts) {
    const line = fact.source.type === "transcript" ? byIndex.get(fact.source.segmentIndex) : undefined;
    if (line) claims.push({ id: `C${claims.length + 1}`, fact, line, before: byIndex.get(line.segmentIndex - 1) });
    else unchecked.push(fact);
  }

  const verdicts = new Map<string, boolean>();
  const batches: SupportClaim[][] = [];
  for (let at = 0; at < claims.length; at += CLAIMS_PER_CALL) batches.push(claims.slice(at, at + CLAIMS_PER_CALL));
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const { data } = await ctx.partners.gemini.generateJson({
          tier: "fast",
          system: supportSystem,
          prompt: buildSupportPrompt(batch),
          schema: SupportReplySchema,
          visitId: ctx.visitId,
          step: "transcript",
          thinkingLevel: "low",
        });
        const ids = new Set(batch.map((claim) => claim.id));
        for (const check of data.checks) {
          const id = check.claim.trim().toUpperCase();
          // An id that was not asked is ignored. An id answered twice counts as supported only when both say so.
          if (ids.has(id)) verdicts.set(id, (verdicts.get(id) ?? true) && check.supported);
        }
      } catch (error) {
        log.warn("The support check of spoken facts failed, the facts stay unverified", { event: "support_check_failed", visitId: ctx.visitId, facts: batch.length, error });
      }
    }),
  );

  const result: SupportVerdicts = { supported: [], unsupported: [], unchecked };
  for (const claim of claims) {
    const verdict = verdicts.get(claim.id);
    (verdict === undefined ? result.unchecked : verdict ? result.supported : result.unsupported).push(claim.fact);
  }
  return result;
}

/** Applies the verdicts: unsupported facts go, unchecked ones are marked unverified, links to a fact that went are cut. */
export function applySupport(facts: Fact[], verdicts: SupportVerdicts): Fact[] {
  const gone = new Set(verdicts.unsupported.map((fact) => fact.factId));
  const unsure = new Set(verdicts.unchecked.map((fact) => fact.factId));
  return facts
    .filter((fact) => !gone.has(fact.factId))
    .map((fact) => ({
      ...fact,
      confidence: unsure.has(fact.factId) ? Math.min(fact.confidence, UNVERIFIED_MAX_CONFIDENCE) : fact.confidence,
      supersedes: fact.supersedes && gone.has(fact.supersedes) ? null : fact.supersedes,
    }));
}
