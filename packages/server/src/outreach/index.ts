/**
 * Homeowner loop: draft an SMS for an open item, send it on a human tap, and feed the reply into the fix loop.
 * Owner: partners thread. See architecture section 5.
 *
 *   draftOutreach     writes the question and stores a draft with a one-time token. Sends nothing.
 *   sendOutreach      sends the draft through Vonage: the question plus the link to /h/<token>.
 *   findByToken       the open request behind a link. Null once answered or expired.
 *   homeownerView     what the upload page shows.
 *   receivePhoto      a photo from the upload page: stored like any photo, then the fix loop for that slot.
 *   receiveText       a written answer from the page: same path as an SMS reply.
 *   handleInboundSms  an SMS reply: matched to the sender's latest open request, stored as a transcript
 *                     segment with origin "sms", turned into facts (see textFacts.ts), and written as the
 *                     answer of the item it was asked about (see voice/spokenAnswer.ts).
 *   handleSmsStatus   Vonage's delivery receipt: sent becomes delivered or failed.
 *
 * Every status change is a new row in the outreach table. Nothing is kept in server memory, so the webhooks
 * work on any server copy.
 */
import { createHash, randomBytes } from "node:crypto";
import { newId, type HomeownerRequestView, type OutreachRequest, type PhotoRecord } from "@onsite/shared";
import { HttpError } from "../errors";
import { normalizePhone, VonageError, type InboundSms, type SmsStatus } from "../partners/vonage";
import { outreachSmsPrompt, outreachSmsSystem, OutreachSmsReplySchema } from "../prompts/outreach-sms";
import { findItem, type ItemTarget } from "./checklistLookup";
import { isSpeakable, resolveSpokenAnswer, writeSpokenAnswer } from "../voice/spokenAnswer";
import { recordTextEvidence, startPartialRun, type Deps } from "./textFacts";

const OPEN_STATUSES: OutreachRequest["status"][] = ["sent", "delivered"];
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const uploadUrl = (deps: Deps, request: OutreachRequest) => `${deps.config.publicBaseUrl.replace(/\/$/, "")}/h/${request.token}`;

const kindOf = (target: ItemTarget): "photo" | "text" => (target.slot ? "photo" : "text");

/** Used when Gemini is not available or writes something unusable. */
function fallbackMessage(target: ItemTarget): string {
  if (target.slot) {
    return `Hello, this is your energy consultant. We still need one photo for your project: ${target.slot.title}. Please take it with the link below. Thank you!`;
  }
  return `Hello, this is your energy consultant. One question is still open for your project: ${target.title}. Please reply to this SMS or use the link below. Thank you!`;
}

async function loadTarget(deps: Deps, visitId: string, itemId: string, partId: string | null) {
  const visit = await deps.partners.store.getVisit(visitId);
  if (!visit) throw new HttpError(404, "Visit not found.");
  const target = findItem(visit.checklistJson, itemId, partId);
  if (!target) throw new HttpError(404, "Item not found in this visit's checklist.");
  if (partId && !target.slot) throw new HttpError(404, "Photo slot not found on this item.");
  if (target.item.type === "Image" && !target.slot) throw new HttpError(400, "A photo item needs the partId of the photo slot.");
  return { visit, target };
}

/** Writes the SMS text with Gemini and stores a draft request with a one-time token. Sends nothing. */
export async function draftOutreach(deps: Deps, input: { visitId: string; itemId: string; partId: string | null }): Promise<OutreachRequest> {
  const { target } = await loadTarget(deps, input.visitId, input.itemId, input.partId);

  let message = fallbackMessage(target);
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: outreachSmsSystem,
      prompt: outreachSmsPrompt({
        kind: kindOf(target),
        itemTitle: target.title,
        itemDescription: target.description,
        slotTitle: target.slot?.title ?? null,
        slotDescription: target.slot?.description ?? null,
        options: target.options,
      }),
      schema: OutreachSmsReplySchema,
      visitId: input.visitId,
      step: "outreach",
    });
    const written = data.message.replace(/\s+/g, " ").trim();
    // The link is ours to add. A text with its own link, or one that is too long for an SMS, is not used.
    if (written.length >= 10 && written.length <= 300 && !/https?:\/\//i.test(written)) message = written;
  } catch (error) {
    console.warn(`SMS text for item ${input.itemId} uses the fallback: ${error instanceof Error ? error.message : error}`);
  }

  const now = Date.now();
  const request: OutreachRequest = {
    requestId: newId("o"),
    visitId: input.visitId,
    itemId: input.itemId,
    partId: input.partId,
    token: randomBytes(18).toString("base64url"),
    message,
    status: "draft",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + deps.config.outreach.ttlDays * 24 * 60 * 60 * 1000).toISOString(),
    homeownerPhone: null,
    vonageMessageId: null,
  };
  await deps.partners.store.insert("outreach", [request]);
  return request;
}

export async function getRequest(deps: Deps, visitId: string, requestId: string): Promise<OutreachRequest> {
  const [request] = await deps.partners.store.findOutreach({ requestId });
  if (!request || request.visitId !== visitId) throw new HttpError(404, "Request not found.");
  return request;
}

/** Saves the consultant's edit of a draft. */
export async function editDraft(deps: Deps, request: OutreachRequest, message: string): Promise<OutreachRequest> {
  if (request.status !== "draft") throw new HttpError(409, "Only a draft can be edited.");
  const edited = { ...request, message: message.trim() };
  await deps.partners.store.insert("outreach", [edited]);
  return edited;
}

/** Sends a drafted request through Vonage. Only ever called from a human tap. */
export async function sendOutreach(deps: Deps, request: OutreachRequest, message?: string): Promise<OutreachRequest> {
  const { store, vonage } = deps.partners;
  // A failed send may be tried again. Anything already on its way may not, so the homeowner never gets it twice.
  if (request.status !== "draft" && request.status !== "failed") throw new HttpError(409, `This request is already ${request.status}.`);
  const visit = await store.getVisit(request.visitId);
  if (!visit?.homeownerPhone) throw new HttpError(400, "This visit has no homeowner phone number.");

  const text = (message ?? request.message).trim();
  const phone = normalizePhone(visit.homeownerPhone);
  const base = { ...request, message: text, homeownerPhone: phone };
  try {
    const { messageId } = await vonage.sendSms({
      to: phone,
      text: `${text}\n${uploadUrl(deps, request)}`,
      statusCallbackUrl: `${deps.config.publicBaseUrl.replace(/\/$/, "")}/webhooks/vonage/status`,
    });
    const sent: OutreachRequest = { ...base, status: "sent", vonageMessageId: messageId };
    await store.insert("outreach", [sent]);
    return sent;
  } catch (error) {
    await store.insert("outreach", [{ ...base, status: "failed" }]);
    if (error instanceof VonageError) throw new HttpError(502, error.message);
    throw error;
  }
}

/** Looks up the open request for a token. Null when unknown, not sent, answered or expired. */
export async function findByToken(deps: Deps, token: string): Promise<OutreachRequest | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [request] = await deps.partners.store.findOutreach({ token });
  if (!request || !OPEN_STATUSES.includes(request.status)) return null;
  if (Date.parse(request.expiresAt) < Date.now()) return null;
  return request;
}

async function openRequest(deps: Deps, token: string) {
  const request = await findByToken(deps, token);
  if (!request) throw new HttpError(410, "This link has already been used or has expired.");
  const { target } = await loadTarget(deps, request.visitId, request.itemId, request.partId);
  return { request, target };
}

/** What the homeowner page shows. Only the one question, never other data of the visit. */
export async function homeownerView(deps: Deps, token: string): Promise<HomeownerRequestView> {
  const { request, target } = await openRequest(deps, token);
  return {
    kind: kindOf(target),
    question: request.message,
    itemTitle: target.title,
    itemDescription: target.description,
    slotTitle: target.slot?.title ?? null,
    slotDescription: target.slot?.description ?? null,
    options: target.options,
    expiresAt: request.expiresAt,
  };
}

const markAnswered = (deps: Deps, request: OutreachRequest) => deps.partners.store.insert("outreach", [{ ...request, status: "answered" }]);

/** A photo from the upload page. It is stored like any photo and the fix loop runs for its slot. */
export async function receivePhoto(deps: Deps, token: string, file: { mimeType: string; data: Uint8Array; fileName?: string }): Promise<PhotoRecord> {
  const { request, target } = await openRequest(deps, token);
  if (!target.slot || !request.partId) throw new HttpError(400, "This request asks for a written answer, not a photo.");
  if (!file.mimeType.startsWith("image/")) throw new HttpError(415, "Please upload a photo.");
  if (file.data.length === 0) throw new HttpError(400, "The photo is empty.");
  if (file.data.length > MAX_PHOTO_BYTES) throw new HttpError(413, "The photo is too large. The limit is 15 MB.");

  const { store, storage } = deps.partners;
  const photoId = newId("p");
  const photo: PhotoRecord = {
    photoId,
    visitId: request.visitId,
    filePath: await storage.put({ visitId: request.visitId, photoId, mimeType: file.mimeType, data: file.data }),
    fileHash: createHash("sha256").update(file.data).digest("hex"),
    mimeType: file.mimeType,
    origin: "homeowner",
    uploadedAt: new Date().toISOString(),
    ...(file.fileName ? { fileName: file.fileName } : {}),
    category: null,
    caption: null,
    quality: null,
    readableText: [],
    duplicateOfPhotoId: null,
    model: null,
    analyzedAt: null,
  };
  await store.insert("photos", [photo]);
  await markAnswered(deps, request);
  startPartialRun(deps, { scope: "partial", visitId: request.visitId, trigger: { type: "new_photo", photoId, itemId: request.itemId, partId: request.partId } });
  return photo;
}

async function recordReply(deps: Deps, request: OutreachRequest, text: string, channel: "SMS" | "the upload page") {
  const visit = await deps.partners.store.getVisit(request.visitId);
  const target = visit ? findItem(visit.checklistJson, request.itemId, request.partId) : null;
  // A photo request is not answered by words. Any other request is about one item, so the reply is both
  // evidence (a segment and facts) and, when it clearly answers the question, that item's answer. Facts alone
  // cannot fill every item, because many items have no fact key of their own.
  const item = request.partId ? undefined : target?.item;
  const [evidence, edit] = await Promise.all([
    recordTextEvidence(deps, {
      visitId: request.visitId,
      text,
      origin: "sms",
      context: { question: request.message, itemTitle: target?.title, itemDescription: target?.description, options: target?.options },
      startRun: false,
    }),
    isSpeakable(item) ? resolveSpokenAnswer(deps, { visitId: request.visitId, item, heard: text, by: "homeowner" }) : null,
  ]);

  // The consultant asked the homeowner on purpose, so the reply is stored like a tapped answer. It says who
  // gave it, and it never replaces an answer the consultant set in the meantime.
  const answer =
    edit && isSpeakable(item)
      ? await writeSpokenAnswer(deps, {
          visitId: request.visitId,
          item,
          edit,
          note: `Answered by the homeowner by ${channel}: "${text}"`,
          factIds: evidence.facts.map((fact) => fact.factId),
          keepHuman: true,
        })
      : null;

  // A photo request stays open after a text reply ("I'll do it tonight"), so the link keeps working.
  if (!request.partId) await markAnswered(deps, request);

  // The run starts only now, so it sees the answer and never fills over it.
  const runStarted = startPartialRun(
    deps,
    evidence.facts.length > 0 || !answer
      ? { scope: "partial", visitId: request.visitId, trigger: { type: "new_text", segmentIndexes: [evidence.segmentIndex] } }
      : { scope: "partial", visitId: request.visitId, trigger: { type: "human_edit", itemId: answer.itemId } },
  );
  return { ...evidence, runStarted };
}

/** A written answer typed into the upload page. Treated exactly like an SMS reply. */
export async function receiveText(deps: Deps, token: string, text: string) {
  const { request } = await openRequest(deps, token);
  if (!text.trim()) throw new HttpError(400, "The answer is empty.");
  return recordReply(deps, request, text.slice(0, 2000), "the upload page");
}

/** Matches an SMS reply to the latest open request of that phone number and stores it as a transcript segment. */
export async function handleInboundSms(deps: Deps, sms: InboundSms): Promise<{ matched: boolean }> {
  if (!sms.text.trim()) return { matched: false };
  const requests = await deps.partners.store.findOutreach({ homeownerPhone: normalizePhone(sms.from) });
  const request = requests.find((candidate) => OPEN_STATUSES.includes(candidate.status) && Date.parse(candidate.expiresAt) >= Date.now());
  if (!request) {
    console.warn(`Inbound SMS ${sms.messageId} matches no open homeowner request and was not stored.`);
    return { matched: false };
  }
  await recordReply(deps, request, sms.text.slice(0, 2000), "SMS");
  return { matched: true };
}

/** Vonage's delivery receipt. Only moves a request forward: sent to delivered, or sent to failed. */
export async function handleSmsStatus(deps: Deps, status: SmsStatus): Promise<{ matched: boolean }> {
  const [request] = await deps.partners.store.findOutreach({ vonageMessageId: status.messageId });
  if (!request) return { matched: false };
  const next: OutreachRequest["status"] | null =
    status.status === "delivered" ? "delivered" : ["failed", "expired", "rejected"].includes(status.status) ? "failed" : null;
  if (next && request.status === "sent") await deps.partners.store.insert("outreach", [{ ...request, status: next }]);
  return { matched: true };
}
