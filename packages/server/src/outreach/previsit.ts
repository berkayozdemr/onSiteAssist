/**
 * Pre-visit prep: before the visit, the bot asks the homeowner for what they can give alone (a photo of the
 * meter cabinet, the meter, the heating's nameplate, a few facts about the house), so the visit starts with
 * part of the checklist filled and nothing has to be fetched in a second trip.
 *
 * It is the same bot and the same requests as "Ask the homeowner" (index.ts, chat.ts), only several in a row:
 *
 *   startPrevisit   picks the questions from the visit's checklist (one Gemini call, a fixed list of topics when
 *                   Gemini is not available), stores them as drafts that carry their place in the row (`prep`),
 *                   and sends the first one with a greeting. Called from the consultant's tap, or for an
 *                   appointment from the CRM when its integration has that switched on (integrations/routes.ts).
 *                   `language` is the customer's language when the CRM knows it; the greeting goes out in it.
 *   continuePrep    called whenever a prep question was closed (answered, a photo accepted, skipped). Sends the
 *                   next draft, with the thank-you for the last one in the same message, or says goodbye
 *                   after the last. Only one prep question is open at a time.
 *   stopPrep        the homeowner wants no more messages: the questions not yet asked are closed.
 *
 * The answers need nothing new. A photo is checked and stored by judgeHomeownerPhoto and an answer by
 * recordReply, and both start the fix loop, which fills the checklist.
 */
import { inLanguage } from "./language";
import { flattenChecklist } from "../pipeline/01-flatten";
import { isItemVisible } from "../pipeline/visibility";
import { addressStreetLine, type Checklist, type OutreachRequest } from "@onsite/shared";
import { HttpError } from "../errors";
import { log } from "../log";
import { PrevisitPrepReplySchema, previsitPrepPrompt, previsitPrepSystem } from "../prompts/previsit-prep";
import { houseStyle, senderName, styleOf } from "../prompts/house-style";
import { findItem, type ItemTarget } from "./checklistLookup";
import type { VisitRow } from "../partners/clickhouse";
import { homeownerKey, oneAtATime } from "./serial";
import { fallbackMessage, kindOf, newDraft, OPEN_STATUSES, sendOutreach, usableMessage } from "./index";
import type { Deps } from "./textFacts";

/**
 * The most questions asked before a visit, as shipped. More than a handful and people stop answering. The
 * number in use, and how long the questions stay open, are config.previsit, which an admin can change.
 */
export const MAX_PREP_QUESTIONS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

type Candidate = { itemId: string; partId: string | null; target: ItemTarget };
type PrepRequest = OutreachRequest & { prep: NonNullable<OutreachRequest["prep"]> };

/** The prep questions of a visit, in the order they are asked. */
export const prepRequests = (requests: OutreachRequest[]): PrepRequest[] =>
  requests.filter((request): request is PrepRequest => Boolean(request.prep)).sort((a, b) => a.prep.position - b.prep.position);

/**
 * Everything on the checklist that could be asked at all: each photo slot and each question that is shown
 * while nothing is filled in yet. Entries with the same wording (the checklist repeats some blocks) count once.
 */
export function prepCandidates(checklistJson: string): Candidate[] {
  let flat;
  try {
    flat = flattenChecklist(JSON.parse(checklistJson) as Checklist);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  const add = (itemId: string, partId: string | null) => {
    const target = findItem(checklistJson, itemId, partId);
    if (!target || (partId && !target.slot)) return;
    const wording = `${kindOf(target)}|${target.title}|${target.slot?.title ?? ""}`.toLowerCase();
    if (seen.has(wording)) return;
    seen.add(wording);
    candidates.push({ itemId, partId, target });
  };
  for (const item of flat.items) {
    if (!isItemVisible(item, () => false)) continue;
    if (item.type === "Image") for (const slot of flat.slots.filter((slot) => slot.itemId === item.itemId)) add(item.itemId, slot.partId);
    else if (item.type === "Radio" || item.type === "Checkbox" || item.type === "Freetext") add(item.itemId, null);
  }
  return candidates;
}

/** What is asked when Gemini cannot pick: topics a homeowner can always give alone, the most useful first. */
const FALLBACK_TOPICS: { kind: "photo" | "text"; wording: RegExp }[] = [
  { kind: "photo", wording: /meter cabinet/i },
  { kind: "photo", wording: /meter 1\.8\.0/i },
  { kind: "photo", wording: /nameplate/i },
  { kind: "photo", wording: /current heating system$/i },
  { kind: "text", wording: /property type/i },
  { kind: "text", wording: /existing pv/i },
  { kind: "text", wording: /hot water supplied/i },
  { kind: "text", wording: /^ownership/i },
];

function fallbackPicks(candidates: Candidate[], max: number): { candidate: Candidate; message: string }[] {
  const picks: { candidate: Candidate; message: string }[] = [];
  for (const topic of FALLBACK_TOPICS) {
    const candidate = candidates.find((entry) => kindOf(entry.target) === topic.kind && topic.wording.test(entry.target.slot?.title ?? entry.target.title) && !picks.some((pick) => pick.candidate === entry));
    if (candidate) picks.push({ candidate, message: prepFallbackMessage(candidate.target) });
  }
  return picks.slice(0, max);
}

/** fallbackMessage greets and thanks for itself. In the prep the greeting comes once, in front of the first question. */
function prepFallbackMessage(target: ItemTarget): string {
  if (target.slot) return `Could you send a photo of this: ${target.slot.title}?`;
  return target.options.length ? `${target.title} (${target.options.join(", ")})` : `${target.title}${/[?.]$/.test(target.title) ? "" : "?"}`;
}

/** Picks the questions and writes their messages: one Gemini call on the fast model. */
async function pickQuestions(deps: Deps, visitId: string, candidates: Candidate[]): Promise<{ candidate: Candidate; message: string }[]> {
  const max = deps.config.previsit.maxQuestions;
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: previsitPrepSystem(max) + houseStyle(styleOf(deps.config)),
      prompt: previsitPrepPrompt(
        candidates.map(({ target }) => ({
          kind: kindOf(target),
          itemTitle: target.title,
          itemDescription: target.description,
          slotTitle: target.slot?.title ?? null,
          slotDescription: target.slot?.description ?? null,
          options: target.options,
        })),
      ),
      schema: PrevisitPrepReplySchema,
      visitId,
      step: "outreach",
      // Picking from a list needs no long thought, and the consultant is waiting for the first message.
      thinkingBudget: 0,
    });
    const picks: { candidate: Candidate; message: string }[] = [];
    for (const pick of data.picks) {
      // A number that is not on the list, or one named twice, is dropped. The model picks, it does not invent.
      const candidate = candidates[pick.number - 1];
      if (!candidate || picks.some((taken) => taken.candidate === candidate)) continue;
      picks.push({ candidate, message: usableMessage(pick.message) ?? prepFallbackMessage(candidate.target) });
    }
    if (picks.length > 0) return picks.slice(0, max);
  } catch (error) {
    console.warn(`Pre-visit questions of visit ${visitId} come from the fixed list: ${error instanceof Error ? error.message : error}`);
  }
  return fallbackPicks(candidates, max);
}

const longDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** The greeting in front of the first question. */
export function prepGreeting(total: number, visitDate?: string, place?: string, company: string | null = null): string {
  // The address tells the homeowner which appointment this is about, and that the message is not spam.
  const visit = `${visitDate ? `the visit on ${longDate(visitDate)}` : "the upcoming visit"}${place ? ` at ${place}` : ""}`;
  const count = total === 1 ? "one short question" : `${total} short questions`;
  return `Hello, this is the assistant of ${senderName(company)}. So that ${visit} is quick and nothing has to be asked twice, I have ${count} for you beforehand. You can answer by text, voice message or photo, whenever it suits you. If you are not sure about one, just write "skip".\n\n${total === 1 ? "Here it is:" : `Question 1 of ${total}:`}`;
}

/**
 * Starts the prep for a visit: picks the questions, stores them, sends the first. Calling it again while the
 * prep is running changes nothing; calling it again after the first message failed sends that message again.
 */
export async function startPrevisit(deps: Deps, visitId: string, input: { visitDate?: string; language?: string | null } = {}): Promise<{ requests: OutreachRequest[]; started: boolean }> {
  const visit = await deps.partners.store.getVisit(visitId);
  if (!visit) throw new HttpError(404, "Visit not found.");
  if (!visit.homeownerPhone) throw new HttpError(400, "This visit has no homeowner phone number.");
  // Alone for this homeowner (serial.ts): a second start at the same instant finds the prep already running.
  return oneAtATime(deps, homeownerKey({ homeownerPhone: visit.homeownerPhone, visitId }), () => startPrevisitAlone(deps, visit, input));
}

async function startPrevisitAlone(deps: Deps, visit: VisitRow, input: { visitDate?: string; language?: string | null }): Promise<{ requests: OutreachRequest[]; started: boolean }> {
  const { store } = deps.partners;
  const { visitId } = visit;
  const visitEnd = input.visitDate ? Date.parse(`${input.visitDate}T23:59:59Z`) : null;
  if (visitEnd !== null && visitEnd < Date.now()) throw new HttpError(400, "The visit date is in the past.");

  let queue = prepRequests(await store.listOutreach(visitId));
  if (queue.some((request) => request.status !== "draft" && request.status !== "failed")) return { requests: queue, started: false };

  if (queue.length === 0) {
    const picks = await pickQuestions(deps, visitId, prepCandidates(visit.checklistJson));
    if (picks.length === 0) throw new HttpError(422, "This checklist has nothing the homeowner could prepare alone.");
    const now = Date.now();
    // Open until the evening after the visit, and never shorter than an ordinary request.
    const expiresAt = new Date(Math.max(now + deps.config.outreach.ttlDays * DAY_MS, visitEnd !== null ? visitEnd + DAY_MS : now + deps.config.previsit.openDays * DAY_MS)).toISOString();
    queue = picks.map(({ candidate, message }, index) => ({
      ...newDraft(deps, { visitId, itemId: candidate.itemId, partId: candidate.partId }, message),
      // One millisecond apart, so the requests of one prep always sort in the order they are asked.
      createdAt: new Date(now + index).toISOString(),
      expiresAt,
      prep: { position: index + 1, total: picks.length, ...(input.visitDate ? { visitDate: input.visitDate } : {}) },
    }));
    await store.insert("outreach", queue);
    log.info(`Pre-visit prep with ${queue.length} questions`, { event: "previsit_prepared", visitId, questions: queue.length });
  }

  const first = queue[0]!;
  const sent = await sendOutreach(deps, first, undefined, prepGreeting(first.prep.total, input.visitDate ?? first.prep.visitDate, visit.address ? `${addressStreetLine(visit.address)}, ${visit.address.city}` : undefined, deps.config.company.name), input.language ?? null);
  return { requests: [sent, ...queue.slice(1)], started: true };
}

/** A message in the chat that is not a question. Only on WhatsApp: an SMS that asks for nothing is not worth sending. */
async function sayInChat(deps: Deps, request: OutreachRequest, text: string): Promise<void> {
  if (request.channel !== "whatsapp" || !request.homeownerPhone) return;
  await deps.partners.whatsapp
    .sendText({ to: request.homeownerPhone, text })
    .catch((error) => log.warn("A WhatsApp reply was not sent", { event: "chat_send_failed", visitId: request.visitId, reason: error instanceof Error ? error.message : String(error) }));
}

/**
 * Goes on after a prep question was closed. `thanks` is what the bot says about the answer it just got; the
 * next question follows in the same message. A request that is not part of a prep, or that is still open
 * (a photo request that only got words), changes nothing.
 */
export async function continuePrep(deps: Deps, closed: OutreachRequest, thanks: string, language: string | null = closed.chat?.language ?? null): Promise<"next" | "finished" | "waiting" | "not_prep"> {
  if (!closed.prep) return "not_prep";
  const t = (text: string) => inLanguage(deps, closed.visitId, text, language);
  const queue = prepRequests(await deps.partners.store.listOutreach(closed.visitId));
  const request = queue.find((candidate) => candidate.requestId === closed.requestId) ?? closed;
  if (OPEN_STATUSES.includes(request.status)) return "waiting";
  // Only one prep question is open at a time. If another one already is, the next was sent before.
  if (queue.some((candidate) => OPEN_STATUSES.includes(candidate.status))) {
    await sayInChat(deps, request, await t(thanks));
    return "waiting";
  }

  const next = queue.find((candidate) => candidate.status === "draft" && Date.parse(candidate.expiresAt) > Date.now());
  if (!next) {
    await sayInChat(deps, request, await t(`${thanks}\n\nThat was everything. Thank you for your help! Your consultant has it all ready for the visit.`));
    log.info("Pre-visit prep finished", { event: "previsit_finished", visitId: request.visitId, answered: queue.filter((candidate) => candidate.status === "answered").length, questions: queue.length });
    return "finished";
  }
  try {
    await sendOutreach(deps, next, undefined, `${thanks}\n\nQuestion ${next.prep.position} of ${next.prep.total}:`, language);
    return "next";
  } catch (error) {
    // sendOutreach has stored the request as failed. The consultant sees it and can send it again.
    log.warn("The next pre-visit question was not sent", { event: "previsit_send_failed", visitId: request.visitId, reason: error instanceof Error ? error.message : String(error) });
    return "waiting";
  }
}

/** Closes a prep question nobody answered: the homeowner skipped it, so the consultant looks at it during the visit. */
export async function skipPrepQuestion(deps: Deps, request: OutreachRequest): Promise<void> {
  const [latest] = await deps.partners.store.findOutreach({ requestId: request.requestId });
  await deps.partners.store.insert("outreach", [{ ...(latest ?? request), status: "expired" }]);
}

/** The homeowner wants no more messages: every prep question that was not asked yet is closed. */
export async function stopPrep(deps: Deps, visitId: string): Promise<number> {
  const { store } = deps.partners;
  const waiting = prepRequests(await store.listOutreach(visitId)).filter((request) => request.status === "draft");
  if (waiting.length > 0) await store.insert("outreach", waiting.map((request) => ({ ...request, status: "expired" as const })));
  return waiting.length;
}

/** "skip", "next", "no idea": said to a prep question, these need no model to understand. */
export const isSkip = (text: string) => /^\s*(skip|next|pass|no idea|weiter|überspringen|keine ahnung)\s*[.!]?\s*$/i.test(text);
