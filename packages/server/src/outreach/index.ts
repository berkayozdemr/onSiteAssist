/**
 * Homeowner loop: draft a message for an open item, send it on a human tap, and feed the reply into the fix loop.
 * Owner: partners thread. See architecture section 5.
 *
 *   draftOutreach     writes the question and stores a draft with a one-time token. Sends nothing.
 *   sendOutreach      sends the draft through Vonage: by WhatsApp when that is set up, and by SMS when WhatsApp
 *                     is off or does not take the message. Both carry the link to /h/<token>.
 *   findByToken       the open request behind a link. Null once answered or expired.
 *   homeownerView     what the homeowner's page shows.
 *   homeownerHint     the live camera hint for the homeowner's guided camera.
 *   receivePhoto      a photo from the page: checked against the slot, then stored and the fix loop for that slot.
 *   receiveText       a written answer from the page: same path as an SMS reply.
 *   handleWhatsAppStatus  a WhatsApp message that could not be delivered goes out again by SMS.
 *
 * Several requests in a row, asked before the visit, are the pre-visit prep: see previsit.ts.
 *
 * The WhatsApp conversation itself (what the bot answers to a message or a photo) is in chat.ts.
 *   handleInboundSms  an SMS reply: matched to the sender's latest open request, stored as a transcript
 *                     segment with origin "sms", turned into facts (see textFacts.ts), and written as the
 *                     answer of the item it was asked about (see voice/spokenAnswer.ts).
 *   handleSmsStatus   Vonage's delivery receipt: sent becomes delivered or failed.
 *
 * Every status change is a new row in the outreach table. Nothing is kept in server memory, so the webhooks
 * work on any server copy. Everything that reads a request and then changes it runs alone for that homeowner
 * (serial.ts), so a link is used once and a message is sent once, also when two requests arrive together.
 */
import { BOT_LANGUAGE, inLanguage } from "./language";
import { createHash, randomBytes } from "node:crypto";
import { answerKey, newId, type CameraHint, type HomeownerRequestView, type OutreachRequest, type PhotoRecord } from "@onsite/shared";
import { cameraHint } from "../camera/hint";
import { HttpError } from "../errors";
import { log } from "../log";
import { normalizePhone, VonageError, type InboundSms, type SmsStatus } from "../partners/vonage";
import type { WhatsAppStatus } from "../partners/vonageMessages";
import { outreachSmsPrompt, outreachSmsSystem, OutreachSmsReplySchema } from "../prompts/outreach-sms";
import { findItem, type ItemTarget } from "./checklistLookup";
import { acceptsPhotos } from "../pipeline/slotTypes";
import { answerText, isSpeakable, resolveSpokenAnswer, writeSpokenAnswer } from "../voice/spokenAnswer";
import { checkHomeownerPhoto } from "./photoCheck";
import { continuePrep } from "./previsit";
import { preparing } from "./preparing";
import { firstDelivery, homeownerKey, oneAtATime } from "./serial";
import { recordTextEvidence, startPartialRun, type Deps } from "./textFacts";
import { PHOTO_STRICTNESS } from "@onsite/shared";
import { houseStyle, senderName, styleOf } from "../prompts/house-style";
import { homeownerContact } from "../settings";

export const OPEN_STATUSES: OutreachRequest["status"][] = ["sent", "delivered"];
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

export const uploadUrl = (deps: Deps, request: OutreachRequest) => `${deps.config.publicBaseUrl.replace(/\/$/, "")}/h/${request.token}`;

export const kindOf = (target: ItemTarget): "photo" | "text" => (target.slot ? "photo" : "text");

/** Used when Gemini is not available or writes something unusable. */
export function fallbackMessage(target: ItemTarget, company: string | null = null): string {
  if (target.slot) {
    return `Hello, this is ${senderName(company)}. We still need one photo for your project: ${target.slot.title}. Please take it with the link below. Thank you!`;
  }
  return `Hello, this is ${senderName(company)}. One question is still open for your project: ${target.title}. Please simply reply to this message. Thank you!`;
}

export async function loadTarget(deps: Deps, visitId: string, itemId: string, partId: string | null) {
  const visit = await deps.partners.store.getVisit(visitId);
  if (!visit) throw new HttpError(404, "Visit not found.");
  const target = findItem(visit.checklistJson, itemId, partId);
  if (!target) throw new HttpError(404, "Item not found in this visit's checklist.");
  if (partId && !target.slot) throw new HttpError(404, "Photo slot not found on this item.");
  if (target.item.type === "Image" && !target.slot) throw new HttpError(400, "A photo item needs the partId of the photo slot.");
  return { visit, target };
}

/** Keeps a model-written message only when it can be sent as it is. The link is ours to add, and it must fit an SMS. */
export function usableMessage(written: string): string | null {
  const text = written.replace(/\s+/g, " ").trim();
  return text.length >= 10 && text.length <= 300 && !/https?:\/\//i.test(text) ? text : null;
}

/** A stored draft with a one-time token. Sends nothing. */
export function newDraft(deps: Deps, input: { visitId: string; itemId: string; partId: string | null }, message: string): OutreachRequest {
  const now = Date.now();
  return {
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
}

/**
 * The draft for an open item. One that was written ahead (prepare.ts) is handed out as it
 * is, so the consultant does not wait. Otherwise the message is written with Gemini now. Sends nothing.
 */
export async function draftOutreach(deps: Deps, input: { visitId: string; itemId: string; partId: string | null }): Promise<OutreachRequest> {
  const { target } = await loadTarget(deps, input.visitId, input.itemId, input.partId);

  // Messages that are being written ahead right now are waited for, so the same item is not written twice.
  await preparing.get(input.visitId)?.catch(() => undefined);
  const waiting = (await deps.partners.store.listOutreach(input.visitId)).find(
    (request) => request.itemId === input.itemId && (request.partId ?? null) === input.partId && request.status === "draft" && Date.parse(request.expiresAt) > Date.now(),
  );
  if (waiting) return waiting;

  let message = fallbackMessage(target, deps.config.company.name);
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: outreachSmsSystem + houseStyle(styleOf(deps.config)),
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
    message = usableMessage(data.message) ?? message;
  } catch (error) {
    console.warn(`Message text for item ${input.itemId} uses the fallback: ${error instanceof Error ? error.message : error}`);
  }

  const request = newDraft(deps, input, message);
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

/**
 * The first WhatsApp message. A question is asked and answered in the chat itself, so it goes out as it is.
 * Only a photo request carries a link: the one to the guided camera.
 */
export function whatsAppOpening(text: string, kind: "photo" | "text", link: string, contact: string | null = null): string {
  const body =
    kind === "photo"
      ? `${text}\n\nTap this link to open a guided camera. It shows an outline and takes the photo by itself as soon as everything fits:\n${link}\n\nOr simply send the photo here in this chat.`
      : text;
  return contact ? `${body}\n\n${contactLine(contact)}` : body;
}

/** One sentence that tells the homeowner how to reach the company. The contact comes from the admin's settings, or from HOMEOWNER_CONTACT (settings.ts). */
export const contactLine = (contact: string) => `Would you rather talk to us directly? You can reach us at ${contact}.`;

/** The SMS fallback follows the same rule: the camera link for a photo, no link for a question. */
const smsText = (text: string, kind: "photo" | "text", link: string, contact: string | null) =>
  `${kind === "photo" ? `${text}\n${link}` : text}${contact ? `\nContact: ${contact}` : ""}`;
/** Where Vonage reports delivery. The token in the address is the proof that a call comes from Vonage (partners/vonage.ts). */
const statusCallback = (deps: Deps) => {
  const token = deps.config.vonage.webhookToken;
  return `${deps.config.publicBaseUrl.replace(/\/$/, "")}/webhooks/vonage/status${token ? `?token=${token}` : ""}`;
};

/**
 * Sends a drafted request through Vonage. Only ever called from a human tap.
 * WhatsApp is tried first. When it is not set up, or Vonage does not take the message, the same text goes out
 * by SMS. A WhatsApp message that Vonage takes but cannot deliver is caught later by handleWhatsAppStatus.
 * `lead` is put in front of what goes out and is not stored: the pre-visit prep greets and thanks with it.
 * `language` is the homeowner's language when the chat already knows it: the message goes out in it. Without
 * one it goes out in the default language of the settings.
 * The channel setting can limit this to WhatsApp only or SMS only.
 */
export async function sendOutreach(deps: Deps, request: OutreachRequest, message?: string, lead?: string, knownLanguage: string | null = null, toPhone?: string): Promise<OutreachRequest> {
  const { store, vonage, whatsapp } = deps.partners;
  const { channel } = deps.config.outreach;
  const language = knownLanguage ?? (deps.config.outreach.language === BOT_LANGUAGE ? null : deps.config.outreach.language);
  // The status is read again here, inside the caller's lock (serial.ts), so a second tap that arrives while the
  // first one is still sending finds the request sent. A failed send may be tried again. Anything already on its
  // way may not, so the homeowner never gets it twice.
  const [stored] = await store.findOutreach({ requestId: request.requestId });
  const status = stored?.status ?? request.status;
  // A request whose link was only opened (openLink, no channel) has not gone to anybody yet and may still be sent.
  const onlyOpened = status === "sent" && !stored?.channel && !stored?.vonageMessageId;
  if (status !== "draft" && status !== "failed" && !onlyOpened) throw new HttpError(409, `This request is already ${status}.`);
  const { visit, target } = await loadTarget(deps, request.visitId, request.itemId, request.partId);
  const recipient = toPhone ?? visit.homeownerPhone;
  if (!recipient) throw new HttpError(400, "This visit has no homeowner phone number.");

  const text = (message ?? request.message).trim();
  const phone = normalizePhone(recipient);
  if (!/^\d{8,15}$/.test(phone)) throw new HttpError(400, "That does not look like a phone number. Write it with the country code, for example +49 170 1234567.");
  const base = { ...request, message: text, homeownerPhone: phone };
  const link = uploadUrl(deps, request);
  const led = (body: string) => (lead ? `${lead}\n${body}` : body);
  // In the pre-visit prep the contact line comes once, with the first question.
  const contact = request.prep && request.prep.position > 1 ? null : await homeownerContact(deps);

  if (channel === "whatsapp" && !whatsapp.enabled) throw new HttpError(502, "WhatsApp is not set up on the server, and the settings allow no SMS.");
  if (whatsapp.enabled && channel !== "sms") {
    try {
      const opening = await inLanguage(deps, request.visitId, led(whatsAppOpening(text, kindOf(target), link, contact)), language);
      const { messageId } = await whatsapp.sendText({ to: phone, text: opening });
      const sent: OutreachRequest = { ...base, status: "sent", vonageMessageId: messageId, channel: "whatsapp", chat: { photoAttempts: 0, botTurns: 0, lastProblem: null, language } };
      await store.insert("outreach", [sent]);
      log.info("Homeowner request sent by WhatsApp", { event: "outreach_sent", channel: "whatsapp", visitId: request.visitId });
      return sent;
    } catch (error) {
      if (!(error instanceof VonageError)) throw error;
      if (channel === "whatsapp") {
        await store.insert("outreach", [{ ...base, status: "failed" }]);
        throw new HttpError(502, error.message);
      }
      log.warn("WhatsApp did not take the message, falling back to SMS", { event: "outreach_fallback", reason: error.message, visitId: request.visitId });
    }
  }

  try {
    const sms = await inLanguage(deps, request.visitId, led(smsText(text, kindOf(target), link, contact)), language);
    const { messageId } = await vonage.sendSms({ to: phone, text: sms, statusCallbackUrl: statusCallback(deps) });
    const sent: OutreachRequest = { ...base, status: "sent", vonageMessageId: messageId, channel: "sms", chat: null };
    await store.insert("outreach", [sent]);
    log.info("Homeowner request sent by SMS", { event: "outreach_sent", channel: "sms", visitId: request.visitId });
    return sent;
  } catch (error) {
    await store.insert("outreach", [{ ...base, status: "failed" }]);
    if (error instanceof VonageError) throw new HttpError(502, error.message);
    throw error;
  }
}

/**
 * Opens a request's link without sending a message: the consultant shows the link, copies it or lets somebody
 * scan it. The request counts as sent from then on, so the link works, and it can still go out as a message.
 */
export async function openLink(deps: Deps, request: OutreachRequest, message?: string): Promise<OutreachRequest> {
  const [stored] = await deps.partners.store.findOutreach({ requestId: request.requestId });
  const current = stored ?? request;
  if (OPEN_STATUSES.includes(current.status)) return current;
  if (current.status !== "draft" && current.status !== "failed") throw new HttpError(409, `This request is already ${current.status}.`);
  const opened: OutreachRequest = { ...current, message: (message ?? current.message).trim(), status: "sent", channel: null, chat: null };
  await deps.partners.store.insert("outreach", [opened]);
  log.info("Homeowner link opened without a message", { event: "outreach_link_opened", visitId: request.visitId });
  return opened;
}

/** Looks up the open request for a token. Null when unknown, not sent, answered or expired. */
export async function findByToken(deps: Deps, token: string): Promise<OutreachRequest | null> {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return null;
  const [request] = await deps.partners.store.findOutreach({ token });
  if (!request || !OPEN_STATUSES.includes(request.status)) return null;
  if (Date.parse(request.expiresAt) < Date.now()) return null;
  return request;
}

export async function openRequest(deps: Deps, token: string) {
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
    problem: request.chat?.lastProblem ?? null,
    contact: await homeownerContact(deps),
    company: deps.config.company.name,
    photoStrictness: deps.config.photos.strictness,
  };
}

/** One live camera frame from the homeowner's guided camera in, "ok" or one hint out. The slot comes from the link. */
export async function homeownerHint(deps: Deps, token: string, frame: { mimeType: string; data: Uint8Array }): Promise<CameraHint> {
  const { request, target } = await openRequest(deps, token);
  if (!target.slot || !request.partId) throw new HttpError(400, "This request asks for a written answer, not a photo.");
  return cameraHint(deps.partners, {
    frame,
    slot: { itemId: request.itemId, partId: request.partId, title: target.slot.title, description: target.slot.description ?? "" },
    visitId: request.visitId,
    previousProblem: request.chat?.lastProblem ?? undefined,
    speak: false,
  });
}

/** The answer currently stored for a written request's item, in words. Null when there is none. */
export async function notedAnswer(deps: Deps, request: OutreachRequest): Promise<string | null> {
  const answer = (await deps.partners.store.latestAnswers(request.visitId)).find((candidate) => answerKey(candidate) === request.itemId);
  return answer && answer.status === "filled" ? answerText(answer) : null;
}

export const markAnswered = (deps: Deps, request: OutreachRequest) => deps.partners.store.insert("outreach", [{ ...request, status: "answered" }]);

/** Stores a homeowner's photo like any other photo, closes the request and starts the fix loop for its slot. */
export async function acceptHomeownerPhoto(deps: Deps, request: OutreachRequest, file: { mimeType: string; data: Uint8Array; fileName?: string }): Promise<PhotoRecord> {
  if (!request.partId) throw new HttpError(400, "This request asks for a written answer, not a photo.");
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

export type PhotoOutcome = { accepted: true; photo: PhotoRecord; stillImperfect: boolean } | { accepted: false; guidance: string };

/**
 * Checks a homeowner's photo against its slot. A good photo is accepted. One that is not good enough is turned
 * down with advice and counted; after a few attempts (more with a stricter photo quality setting) the next one is passed on as it is, so the homeowner
 * is never sent round in circles. The consultant then sees the pipeline's own verdict on it.
 */
export async function judgeHomeownerPhoto(
  deps: Deps,
  request: OutreachRequest,
  target: ItemTarget,
  file: { mimeType: string; data: Uint8Array; fileName?: string },
): Promise<PhotoOutcome> {
  if (!target.slot || !request.partId) throw new HttpError(400, "This request asks for a written answer, not a photo.");
  if (!acceptsPhotos(target.slot)) throw new HttpError(422, "This part of the checklist does not take photos.");
  if (!file.mimeType.startsWith("image/")) throw new HttpError(415, "Please upload a photo.");
  if (file.data.length === 0) throw new HttpError(400, "The photo is empty.");
  if (file.data.length > MAX_PHOTO_BYTES) throw new HttpError(413, "The photo is too large. The limit is 15 MB.");

  const chat = request.chat ?? { photoAttempts: 0, botTurns: 0, lastProblem: null };
  const verdict = await checkHomeownerPhoto(deps, { visitId: request.visitId, itemTitle: target.title, slot: target.slot, image: file, lastProblem: chat.lastProblem });
  const lastChance = chat.photoAttempts + 1 >= PHOTO_STRICTNESS[deps.config.photos.strictness].attempts;
  if (verdict.usable || lastChance) {
    return { accepted: true, photo: await acceptHomeownerPhoto(deps, request, file), stillImperfect: !verdict.usable };
  }
  await deps.partners.store.insert("outreach", [{ ...request, chat: { ...chat, photoAttempts: chat.photoAttempts + 1, lastProblem: verdict.problem } }]);
  return { accepted: false, guidance: verdict.guidance };
}

/** A photo from the homeowner's page. A photo that is not good enough comes back with advice and the link stays open. */
export async function receivePhoto(deps: Deps, token: string, file: { mimeType: string; data: Uint8Array; fileName?: string }): Promise<PhotoOutcome> {
  const seen = await openRequest(deps, token);
  // One upload at a time per homeowner. The second of two uploads through the same link finds it used (410).
  return oneAtATime(deps, homeownerKey(seen.request), () => receivePhotoAlone(deps, token, file));
}

async function receivePhotoAlone(deps: Deps, token: string, file: { mimeType: string; data: Uint8Array; fileName?: string }): Promise<PhotoOutcome> {
  const { request, target } = await openRequest(deps, token);
  const outcome = await judgeHomeownerPhoto(deps, request, target, file);
  // In the pre-visit prep the thank-you comes with the next question.
  if (outcome.accepted && request.prep) {
    await continuePrep(deps, request, "Thank you, your photo has arrived.");
    return outcome;
  }
  // The chat hears about a photo that came in through the link, so the conversation does not end in silence.
  if (outcome.accepted && request.channel === "whatsapp" && request.homeownerPhone) {
    await deps.partners.whatsapp
      .sendText({ to: request.homeownerPhone, text: await inLanguage(deps, request.visitId, "Thank you, your photo has arrived. That is all we needed. Your consultant will take it from here.", request.chat?.language) })
      .catch((error) => log.warn("The WhatsApp thank-you was not sent", { event: "chat_send_failed", reason: error instanceof Error ? error.message : String(error) }));
  }
  return outcome;
}

/**
 * Stores a written reply as evidence and, when it clearly answers the question, as the item's answer.
 * `applied` is that answer in words. `unclear` is true when the item has fixed options and the reply named
 * none of them. With `keepOpenIfUnclear` such a request stays open, so the chat can ask once more.
 */
export async function recordReply(
  deps: Deps,
  request: OutreachRequest,
  text: string,
  channel: "SMS" | "WhatsApp" | "the upload page",
  options: { keepOpenIfUnclear?: boolean } = {},
) {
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

  const unclear = !edit && isSpeakable(item) && item.type !== "Freetext";
  // A photo request stays open after a text reply ("I'll do it tonight"), so the link keeps working.
  if (!request.partId && !(unclear && options.keepOpenIfUnclear)) await markAnswered(deps, request);

  // The run starts only now, so it sees the answer and never fills over it.
  const runStarted = startPartialRun(
    deps,
    evidence.facts.length > 0 || !answer
      ? { scope: "partial", visitId: request.visitId, trigger: { type: "new_text", segmentIndexes: [evidence.segmentIndex] } }
      : { scope: "partial", visitId: request.visitId, trigger: { type: "human_edit", itemId: answer.itemId } },
  );
  return { ...evidence, runStarted, applied: answer ? answerText(answer) : null, unclear };
}

/** A written answer typed into the upload page. Treated exactly like an SMS reply. */
export async function receiveText(deps: Deps, token: string, text: string) {
  const seen = await openRequest(deps, token);
  if (!text.trim()) throw new HttpError(400, "The answer is empty.");
  return oneAtATime(deps, homeownerKey(seen.request), () => receiveTextAlone(deps, token, text));
}

async function receiveTextAlone(deps: Deps, token: string, text: string) {
  const { request } = await openRequest(deps, token);
  const result = await recordReply(deps, request, text.slice(0, 2000), "the upload page");
  await continuePrep(deps, request, "Thank you, your answer has arrived.");
  return result;
}

/** Matches an SMS reply to the latest open request of that phone number and stores it as a transcript segment. */
export async function handleInboundSms(deps: Deps, sms: InboundSms): Promise<{ matched: boolean }> {
  if (!sms.text.trim()) return { matched: false };
  // The same SMS delivered twice, by Vonage or by somebody who recorded it, is stored once.
  if (!(await firstDelivery(deps, "sms", sms.messageId))) {
    log.info("An inbound SMS that was already handled was left out", { event: "webhook_duplicate", webhook: "vonage_inbound" });
    return { matched: false };
  }
  return oneAtATime(deps, homeownerKey({ homeownerPhone: sms.from, visitId: "" }), () => handleInboundSmsAlone(deps, sms), 120_000);
}

async function handleInboundSmsAlone(deps: Deps, sms: InboundSms): Promise<{ matched: boolean }> {
  const requests = await deps.partners.store.findOutreach({ homeownerPhone: normalizePhone(sms.from) });
  const request = requests.find((candidate) => OPEN_STATUSES.includes(candidate.status) && Date.parse(candidate.expiresAt) >= Date.now());
  if (!request) {
    console.warn(`Inbound SMS ${sms.messageId} matches no open homeowner request and was not stored.`);
    return { matched: false };
  }
  await recordReply(deps, request, sms.text.slice(0, 2000), "SMS");
  // In the pre-visit prep the next question follows. Any other request ends here.
  await continuePrep(deps, request, "Thank you.");
  return { matched: true };
}

/**
 * The request a delivery report is about, as it stands now. A request is stored again on every change, so the id
 * of a message can also be found on an older state of it. A report only counts for the attempt that is still
 * the current one: the newest state of the request must carry this very message id and this channel. A report
 * for a WhatsApp message that was already replaced by an SMS therefore changes nothing and sends nothing.
 */
async function currentAttempt(deps: Deps, messageId: string, channel: "sms" | "whatsapp"): Promise<OutreachRequest | null> {
  const { store } = deps.partners;
  const [seen] = await store.findOutreach({ vonageMessageId: messageId });
  if (!seen) return null;
  const [latest] = await store.findOutreach({ requestId: seen.requestId });
  if (!latest || latest.vonageMessageId !== messageId || latest.channel !== channel) return null;
  return latest;
}

/** Vonage's delivery receipt. Only moves a request forward: sent to delivered, or sent to failed. */
export async function handleSmsStatus(deps: Deps, status: SmsStatus): Promise<{ matched: boolean }> {
  const [seen] = await deps.partners.store.findOutreach({ vonageMessageId: status.messageId });
  if (!seen) return { matched: false };
  return oneAtATime(deps, homeownerKey(seen), () => handleSmsStatusAlone(deps, status), 120_000);
}

async function handleSmsStatusAlone(deps: Deps, status: SmsStatus): Promise<{ matched: boolean }> {
  const request = await currentAttempt(deps, status.messageId, "sms");
  if (!request) return { matched: false };
  const next: OutreachRequest["status"] | null =
    status.status === "delivered" ? "delivered" : ["failed", "expired", "rejected"].includes(status.status) ? "failed" : null;
  if (next && request.status === "sent") await deps.partners.store.insert("outreach", [{ ...request, status: next }]);
  return { matched: true };
}

/**
 * The status of a WhatsApp message. Delivered moves the request forward. A first message that WhatsApp could
 * not deliver (the number has no WhatsApp, or has not joined the sandbox) goes out again by SMS.
 */
export async function handleWhatsAppStatus(deps: Deps, status: WhatsAppStatus): Promise<{ matched: boolean; fellBack?: boolean }> {
  const [seen] = await deps.partners.store.findOutreach({ vonageMessageId: status.messageId });
  if (!seen) return { matched: false };
  // Alone, so the same "could not deliver" arriving twice sends the SMS fallback once.
  return oneAtATime(deps, homeownerKey(seen), () => handleWhatsAppStatusAlone(deps, status), 120_000);
}

async function handleWhatsAppStatusAlone(deps: Deps, status: WhatsAppStatus): Promise<{ matched: boolean; fellBack?: boolean }> {
  const { store, vonage } = deps.partners;
  // The bot's later messages have ids of their own and match nothing. Only the first message is followed.
  const request = await currentAttempt(deps, status.messageId, "whatsapp");
  if (!request) return { matched: false };
  if (request.status !== "sent") return { matched: true };
  if (status.status === "delivered") {
    await store.insert("outreach", [{ ...request, status: "delivered" }]);
    return { matched: true };
  }
  if (status.status !== "failed") return { matched: true };
  if (!request.homeownerPhone || deps.config.outreach.channel === "whatsapp") {
    await store.insert("outreach", [{ ...request, status: "failed" }]);
    return { matched: true };
  }
  // One SMS fallback per WhatsApp message, for good and on every server copy. The claim is taken before the SMS
  // goes out, so a second "could not deliver" for the same message, now or replayed later, sends nothing.
  if (!(await deps.partners.locks.claim(`whatsapp-fallback/${status.messageId}`))) return { matched: true, fellBack: false };
  try {
    const { messageId } = await vonage.sendSms({ to: request.homeownerPhone, text: smsText(request.message, request.partId ? "photo" : "text", uploadUrl(deps, request), await homeownerContact(deps)), statusCallbackUrl: statusCallback(deps) });
    await store.insert("outreach", [{ ...request, status: "sent", vonageMessageId: messageId, channel: "sms", chat: null }]);
    log.warn("WhatsApp could not deliver the message, sent by SMS instead", { event: "outreach_fallback", reason: "undeliverable", visitId: request.visitId });
    return { matched: true, fellBack: true };
  } catch (error) {
    await store.insert("outreach", [{ ...request, status: "failed" }]);
    log.error("WhatsApp could not deliver the message and the SMS failed too", { event: "outreach_failed", visitId: request.visitId, error });
    return { matched: true, fellBack: false };
  }
}
