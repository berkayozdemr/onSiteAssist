/**
 * Writes the homeowner messages ahead of time. Every item or photo slot that is missing, unsure or in conflict
 * gets a draft as soon as that is known, so "Ask the homeowner" opens with the text already there and Send
 * goes out at once. It runs after every run (full or partial: a photo, a voice note, the live coach, an edit)
 * and when a visit is opened that still has open items without a draft, with or without a phone number.
 *
 * The messages of a visit are written in one Gemini call on the fast model per MAX_PREPARED_DRAFTS items.
 * Items that already have a request (a draft, or one that was sent) are left alone, so a later pass only
 * writes for what is newly open. Nothing is sent here: a draft goes out only on the consultant's tap.
 */
import { answerKey, type Answer, type OutreachRequest } from "@onsite/shared";
import { log } from "../log";
import { OutreachBatchReplySchema, outreachBatchPrompt, outreachBatchSystem } from "../prompts/outreach-sms";
import { findItem, type ItemTarget } from "./checklistLookup";
import { houseStyle, styleOf } from "../prompts/house-style";
import { fallbackMessage, kindOf, newDraft, usableMessage } from "./index";
import { preparing } from "./preparing";
import type { Deps } from "./textFacts";

/** The most messages written in one model call. */
export const MAX_PREPARED_DRAFTS = 30;
/** The most model calls of one pass. A checklist with more open items than this gets the rest on the next pass. */
const MAX_BATCHES = 3;
/** After a pass that failed, the visit is left alone this long, so opening it again and again does not hammer the store. */
const RETRY_AFTER_MS = 60_000;
const failedAt = new Map<string, number>();

/** The statuses a consultant may want to ask the homeowner about. */
const OPEN = new Set<Answer["status"]>(["missing", "needs_human", "conflict"]);

type OpenItem = { itemId: string; partId: string | null; target: ItemTarget };

/** The open items and photo slots that have no request yet (an expired or failed one does not count). */
export function openWithoutDraft(checklistJson: string, answers: Answer[], requests: OutreachRequest[]): OpenItem[] {
  const now = Date.now();
  const taken = new Set(
    requests
      .filter((request) => request.status !== "failed" && request.status !== "expired" && !(request.status === "draft" && Date.parse(request.expiresAt) <= now))
      .map((request) => answerKey({ itemId: request.itemId, partId: request.partId ?? undefined })),
  );
  const open: OpenItem[] = [];
  for (const answer of answers) {
    if (!OPEN.has(answer.status) || answer.type === "Signature" || taken.has(answerKey(answer))) continue;
    const partId = answer.type === "Image" ? answer.partId : null;
    const target = findItem(checklistJson, answer.itemId, partId);
    if (!target || (answer.type === "Image" && !target.slot)) continue;
    taken.add(answerKey(answer));
    open.push({ itemId: answer.itemId, partId, target });
  }
  return open;
}

/** One pass at a time per visit: a second caller gets the pass that is already running. */
export function prepareDrafts(deps: Deps, visitId: string, answers: Answer[]): Promise<number> {
  const running = preparing.get(visitId);
  if (running) return running;
  const pass = writeDrafts(deps, visitId, answers)
    .then((count) => {
      failedAt.delete(visitId);
      return count;
    })
    .catch((error) => {
      failedAt.set(visitId, Date.now());
      throw error;
    })
    .finally(() => preparing.delete(visitId));
  preparing.set(visitId, pass);
  return pass;
}

/** Starts a pass on the side when a visit that is being looked at still has open items without a draft. */
export function prepareDraftsSoon(deps: Deps, visit: { visitId: string; checklistJson: string }, answers: Answer[], requests: OutreachRequest[]): void {
  if (preparing.has(visit.visitId) || Date.now() - (failedAt.get(visit.visitId) ?? 0) < RETRY_AFTER_MS) return;
  if (openWithoutDraft(visit.checklistJson, answers, requests).length === 0) return;
  prepareDrafts(deps, visit.visitId, answers).catch((error) => log.warn("Homeowner messages could not be prepared", { event: "outreach_prepare_failed", error }));
}

async function writeDrafts(deps: Deps, visitId: string, answers: Answer[]): Promise<number> {
  const { store, gemini } = deps.partners;
  const visit = await store.getVisit(visitId);
  if (!visit) return 0;
  const open = openWithoutDraft(visit.checklistJson, answers, await store.listOutreach(visitId)).slice(0, MAX_PREPARED_DRAFTS * MAX_BATCHES);
  if (open.length === 0) return 0;

<<<<<<< HEAD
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
=======
  let fromModel = 0;
  for (let from = 0; from < open.length; from += MAX_PREPARED_DRAFTS) {
    const batch = open.slice(from, from + MAX_PREPARED_DRAFTS);
    const written = new Map<number, string>();
    try {
      const { data } = await gemini.generateJson({
        tier: "fast",
        system: outreachBatchSystem,
        prompt: outreachBatchPrompt(
          batch.map(({ target }) => ({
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
>>>>>>> origin/main
    }
    // Each batch is stored as soon as it is written, so the first messages are ready while the rest are still on their way.
    await store.insert("outreach", batch.map(({ itemId, partId, target }, index) => newDraft(deps, { visitId, itemId, partId }, written.get(index) ?? fallbackMessage(target))));
    fromModel += written.size;
  }
<<<<<<< HEAD

  const drafts = open.map(({ itemId, partId, target }, index) => newDraft(deps, { visitId, itemId, partId }, written.get(index) ?? fallbackMessage(target, deps.config.company.name)));
  await store.insert("outreach", drafts);
  log.info(`Prepared ${drafts.length} homeowner messages`, { event: "outreach_prepared", visitId, drafts: drafts.length, written: written.size });
  return drafts.length;
=======
  log.info(`Prepared ${open.length} homeowner messages`, { event: "outreach_prepared", visitId, drafts: open.length, written: fromModel });
  return open.length;
}

/** Forgets what is running and what failed. For tests. */
export function clearPreparing(): void {
  preparing.clear();
  failedAt.clear();
>>>>>>> origin/main
}
