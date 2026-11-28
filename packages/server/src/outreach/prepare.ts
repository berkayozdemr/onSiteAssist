/**
 * Writes the homeowner messages ahead of time. After a full run, every item or photo slot that is still
 * missing gets a draft, so "Ask the homeowner" opens with the text already there and Send goes out at once.
 *
 * All messages of a visit are written in one Gemini call on the fast model. Items that already have a request
 * (a draft, or one that was sent) are left alone, so a second run only writes for what is newly missing.
 * Nothing is sent here: a draft goes out only on the consultant's tap.
 */
import { answerKey, type Answer } from "@onsite/shared";
import { log } from "../log";
import { OutreachBatchReplySchema, outreachBatchPrompt, outreachBatchSystem } from "../prompts/outreach-sms";
import { findItem, type ItemTarget } from "./checklistLookup";
import { houseStyle, styleOf } from "../prompts/house-style";
import { fallbackMessage, kindOf, newDraft, usableMessage } from "./index";
import type { Deps } from "./textFacts";

/** The most drafts written after one run. A visit with more open items than this gets the rest on demand. */
export const MAX_PREPARED_DRAFTS = 30;

export async function prepareDrafts(deps: Deps, visitId: string, answers: Answer[]): Promise<number> {
  const { store, gemini } = deps.partners;
  const visit = await store.getVisit(visitId);
  // Without a number nothing can be sent, so nothing is written ahead. The sheet still drafts on demand.
  if (!visit?.homeownerPhone) return 0;

  const taken = new Set((await store.listOutreach(visitId)).filter((request) => request.status !== "failed" && request.status !== "expired").map((request) => answerKey({ itemId: request.itemId, partId: request.partId ?? undefined })));
  const open: { itemId: string; partId: string | null; target: ItemTarget }[] = [];
  for (const answer of answers) {
    if (answer.status !== "missing" || answer.type === "Signature" || taken.has(answerKey(answer))) continue;
    const partId = answer.type === "Image" ? answer.partId : null;
    const target = findItem(visit.checklistJson, answer.itemId, partId);
    if (!target || (answer.type === "Image" && !target.slot)) continue;
    open.push({ itemId: answer.itemId, partId, target });
    if (open.length >= MAX_PREPARED_DRAFTS) break;
  }
  if (open.length === 0) return 0;

  const written = new Map<number, string>();
  try {
    const { data } = await gemini.generateJson({
      tier: "fast",
      system: outreachBatchSystem + houseStyle(styleOf(deps.config)),
      prompt: outreachBatchPrompt(
        open.map(({ target }) => ({
          kind: kindOf(target),
          itemTitle: target.title,
          itemDescription: target.description,
          slotTitle: target.slot?.title ?? null,
          slotDescription: target.slot?.description ?? null,
          options: target.options,
        })),
      ),
      schema: OutreachBatchReplySchema,
      visitId,
      step: "outreach",
      thinkingBudget: 0,
    });
    for (const entry of data.messages) {
      const message = usableMessage(entry.message);
      if (message) written.set(entry.number - 1, message);
    }
  } catch (error) {
    console.warn(`Homeowner messages of visit ${visitId} were prepared with the fixed text: ${error instanceof Error ? error.message : error}`);
  }

  const drafts = open.map(({ itemId, partId, target }, index) => newDraft(deps, { visitId, itemId, partId }, written.get(index) ?? fallbackMessage(target, deps.config.company.name)));
  await store.insert("outreach", drafts);
  log.info(`Prepared ${drafts.length} homeowner messages`, { event: "outreach_prepared", visitId, drafts: drafts.length, written: written.size });
  return drafts.length;
}
