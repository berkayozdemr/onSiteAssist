/**
 * The WhatsApp conversation with the homeowner about one open request.
 *
 * The consultant's tap sends the first message (sendOutreach in index.ts). From then on every message the
 * homeowner writes in the chat lands here:
 *
 *   a photo      fetched from Vonage and checked against the photo slot with Gemini. Good: stored, the request
 *                is closed, the fix loop runs, the bot says thank you. Not good: the bot says exactly what to
 *                do differently and offers the guided camera link again. After MAX_PHOTO_ATTEMPTS the next
 *                photo is passed on as it is and the consultant takes over.
 *   a text       one Gemini call decides what it is. A question is asked and answered right in the chat, with
 *                no link: the answer is read from the homeowner's words and stored exactly like an SMS reply,
 *                and the bot says back what it noted. When the question has fixed options and the words name
 *                none of them, the bot lists the options and asks once more. A question about the request gets help. "Later" and "I can't" are accepted.
 *                "Stop" closes the request. Anything else gets a short friendly reply that leads back to the
 *                one thing that is still needed.
 *   a voice      fetched from Vonage and turned into text by Gradium (the same speech to text as the
 *   message      consultant's voice notes), then handled exactly like a typed text. When it cannot be
 *                understood, the bot asks for it once more or in writing.
 *   other        (video, sticker, location): the bot says what it can read.
 *
 * A request of the pre-visit prep (previsit.ts) is one of several questions in a row. The conversation is the
 * same; only the end differs: instead of "that is all we needed" the bot thanks and asks the next question in
 * the same message, "skip" or "I do not know" moves on to the next, and "stop" also closes the ones not asked yet.
 *
 * The bot answers in the homeowner's language (language.ts): the language of each message is read with the
 * message, remembered, and every sentence the bot sends from then on is in it.
 *
 * A message that comes after a written answer was noted is looked at once more: when it corrects that answer
 * ("sorry, I meant in half a year"), the new answer is stored over the old one and the bot says what it changed.
 *
 * The bot never talks about anything but the open request, never sends more than MAX_BOT_TURNS messages per
 * request, and only ever writes to a number a consultant has written to first. What it has to remember
 * (photo attempts, messages sent, the last photo problem) is on the request row, so any server copy can go on.
 * Phone numbers and message texts are never logged.
 */
import type { OutreachChat, OutreachRequest } from "@onsite/shared";
import { log } from "../log";
import { GradiumError, speechInputType } from "../partners/gradium";
import type { InboundWhatsApp } from "../partners/vonageMessages";
import { homeownerChatPrompt, HomeownerChatReplySchema, homeownerChatSystem, type HomeownerChatIntent } from "../prompts/homeowner-chat";
import type { ItemTarget } from "./checklistLookup";
import { firstDelivery, homeownerKey, oneAtATime } from "./serial";
import { contactLine, judgeHomeownerPhoto, kindOf, loadTarget, notedAnswer, OPEN_STATUSES, recordReply, uploadUrl } from "./index";
import { inLanguage, knownLanguage, languageCode } from "./language";
import { continuePrep, isSkip, skipPrepQuestion, stopPrep } from "./previsit";
import { recordTextEvidence, type Deps } from "./textFacts";
import { houseStyle, styleOf } from "../prompts/house-style";
import { homeownerContact } from "../settings";

/** The most messages the bot sends for one request after the first. Then it stays quiet and the link still works. */
export const MAX_BOT_TURNS = 12;
/** How often the bot asks again when an answer names none of the question's options. Then the words are passed on as they are. */
export const MAX_CLARIFICATIONS = 2;

export type ChatAction =
  | "duplicate"
  | "unknown_sender"
  | "nothing_open"
  | "photo_accepted"
  | "photo_passed_on"
  | "photo_guidance"
  | "photo_unreadable"
  | "photo_not_wanted"
  | "answer_recorded"
  | "answer_unclear"
  | "unsupported_type"
  | "voice_unreadable"
  | HomeownerChatIntent;

// --- small memories that only save work. Losing them (a restart, another server copy) changes nothing important.

/** "Nothing is open" is said at most once in ten minutes per sender. */
const lastNothingOpen = new Map<string, number>();

/** For tests. */
export function clearChatMemory(): void {
  lastNothingOpen.clear();
}

const linkLine = (link: string) => `Guided camera: ${link}\nOr send the photo here in this chat.`;

const openUntil = (request: OutreachRequest) => new Date(request.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/Berlin" });

function what(target: ItemTarget): string {
  return target.slot ? `a photo of: ${target.slot.title}` : `a short answer to: ${target.title}`;
}

/** Used when Gemini is not available or writes something unusable. */
function fallbackReply(intent: HomeownerChatIntent, request: OutreachRequest, target: ItemTarget): string {
  switch (intent) {
    case "later":
      return `No problem, take your time. The request stays open until ${openUntil(request)}.`;
    case "cannot":
      return "That is no problem at all. I have let your consultant know, and they will get in touch with you.";
    case "stop":
      return "Understood. You will not get any more messages about this. Thank you for your time.";
    case "answer":
      return "Thank you, that is all we needed. I have passed it on to your consultant.";
    case "help":
    case "off_topic":
      return `Thank you for your message. I am an automatic assistant and can only help with the one thing your consultant still needs: ${what(target)}. For anything else, your consultant will be glad to help.`;
  }
}

/** One Gemini call: what is this message, and what does the bot answer. */
async function understand(
  deps: Deps,
  request: OutreachRequest,
  target: ItemTarget,
  message: string,
  alreadyNoted: string | null = null,
): Promise<{ intent: HomeownerChatIntent; reply: string | null; language: string | null } | null> {
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: homeownerChatSystem + houseStyle(styleOf(deps.config)),
      prompt: homeownerChatPrompt({
        kind: kindOf(target),
        question: request.message,
        itemTitle: target.title,
        itemDescription: target.description,
        slotTitle: target.slot?.title ?? null,
        slotDescription: target.slot?.description ?? null,
        options: target.options,
        openUntil: openUntil(request),
        lastPhotoProblem: request.chat?.lastProblem,
        prep: Boolean(request.prep),
        alreadyNoted,
        message,
      }),
      schema: HomeownerChatReplySchema,
      visitId: request.visitId,
      step: "outreach",
      thinkingBudget: 0,
    });
    const reply = data.reply.replace(/[ \t]+/g, " ").trim();
    // The bot's words go to a real person. A reply with a link of its own, or one far too long, is not used.
    const usable = reply.length >= 2 && reply.length <= 600 && !/https?:\/\/|www\./i.test(reply);
    // A photo request is never answered by words, whatever the model says.
    const intent = data.intent === "answer" && target.slot ? "off_topic" : data.intent;
    return { intent, reply: usable && intent === data.intent ? reply : null, language: languageCode(data.language) };
  } catch (error) {
    console.warn(`The homeowner's WhatsApp message of visit ${request.visitId} was not understood: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

export async function handleInboundWhatsApp(deps: Deps, message: InboundWhatsApp): Promise<{ matched: boolean; action: ChatAction }> {
  // Vonage sends a webhook again when the first answer was slow, and a recorded one could be sent again by
  // somebody else. The same message is handled once, on whichever server copy it arrives (serial.ts).
  if (!(await firstDelivery(deps, "whatsapp", message.messageId))) return { matched: false, action: "duplicate" };
  // One message at a time per homeowner, so each one sees what the one before it changed.
  return oneAtATime(deps, homeownerKey({ homeownerPhone: message.from, visitId: "" }), () => handleInboundWhatsAppAlone(deps, message), 120_000);
}

async function handleInboundWhatsAppAlone(deps: Deps, message: InboundWhatsApp): Promise<{ matched: boolean; action: ChatAction }> {
  const { store, whatsapp } = deps.partners;

  const requests = await store.findOutreach({ homeownerPhone: message.from });
  const open = requests.find((candidate) => OPEN_STATUSES.includes(candidate.status) && Date.parse(candidate.expiresAt) >= Date.now());
  // Only a number a consultant has written to gets an answer.
  if (!open && requests.length === 0) return { matched: false, action: "unknown_sender" };
  // With nothing open, words may still correct the answer the homeowner gave last.
  const latest = [...requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const answered = !open && !message.imageUrl && latest && latest.status === "answered" && !latest.partId && latest.channel === "whatsapp" && Date.parse(latest.expiresAt) >= Date.now() ? latest : null;
  let language = languageCode((open ?? answered)?.chat?.language) ?? knownLanguage(requests);

  /** "Nothing is open", at most once in ten minutes per sender. */
  const nothingOpen = async () => {
    const now = Date.now();
    if (now - (lastNothingOpen.get(message.from) ?? 0) > 10 * 60_000) {
      lastNothingOpen.set(message.from, now);
      if (lastNothingOpen.size > 500) lastNothingOpen.delete(lastNothingOpen.keys().next().value as string);
      const text = "Thank you for your message. Nothing is open at the moment, your consultant has everything they need. If something comes up, they will get in touch.";
      await whatsapp.sendText({ to: message.from, text: await inLanguage(deps, (latest ?? requests[0]!).visitId, text, language) }).catch(() => undefined);
    }
    return { matched: false, action: "nothing_open" as const };
  };
  const found = open ?? answered;
  if (!found) return nothingOpen();

  const { target } = await loadTarget(deps, found.visitId, found.itemId, found.partId);
  let request = found;
  const link = uploadUrl(deps, request);
  /** A fixed sentence in the homeowner's language. */
  const t = (text: string) => inLanguage(deps, request.visitId, text, language);

  /** Sends one bot message and counts it. Reads the request again first, because a step before may have changed it. */
  const say = async (text: string) => {
    const [latest] = await store.findOutreach({ requestId: request.requestId });
    request = latest ?? request;
    const chat: OutreachChat = request.chat ?? { photoAttempts: 0, botTurns: 0, lastProblem: null };
    if (chat.botTurns >= MAX_BOT_TURNS) return;
    try {
      await whatsapp.sendText({ to: message.from, text });
      await store.insert("outreach", [{ ...request, chat: { ...chat, botTurns: chat.botTurns + 1, language: language ?? chat.language ?? null } }]);
    } catch (error) {
      log.warn("A WhatsApp reply was not sent", { event: "chat_send_failed", visitId: request.visitId, reason: error instanceof Error ? error.message : String(error) });
    }
  };
  const done = (action: ChatAction) => {
    log.info("WhatsApp message handled", { event: "chat_turn", action, visitId: request.visitId });
    return { matched: true, action };
  };

  // --- a photo
  if (message.imageUrl) {
    if (!target.slot) {
      await say(await t(`Thank you for the photo. For this one I only need a short written answer, though: ${request.message}`));
      return done("photo_not_wanted");
    }
    let image: { mimeType: string; data: Uint8Array };
    try {
      image = await whatsapp.downloadMedia(message.imageUrl);
    } catch (error) {
      log.warn("A WhatsApp photo could not be fetched", { event: "chat_media_failed", visitId: request.visitId, reason: error instanceof Error ? error.message : String(error) });
      await say(await t(`I am sorry, I could not open that photo. Could you send it once more, or take it with the guided camera?\n\n${linkLine(link)}`));
      return done("photo_unreadable");
    }
    const outcome = await judgeHomeownerPhoto(deps, request, target, { ...image, fileName: "whatsapp.jpg" });
    if (!outcome.accepted) {
      await say(await t(`Thank you, I have looked at your photo. ${outcome.guidance}\n\nThe guided camera makes it easy: it shows an outline and takes the photo by itself when everything fits.\n${linkLine(link)}`));
      return done("photo_guidance");
    }
    if (request.prep) {
      await continuePrep(deps, request, outcome.stillImperfect ? "Thank you for trying again. I have passed this photo on to your consultant." : `Thank you, that is exactly what we needed: ${target.slot.title}.`, language);
      return done(outcome.stillImperfect ? "photo_passed_on" : "photo_accepted");
    }
    if (outcome.stillImperfect) {
      await say(await t("Thank you for trying again. I have passed this photo on to your consultant, who will take it from here and get in touch if anything is missing."));
      return done("photo_passed_on");
    }
    await say(await t(`Thank you, that is exactly what we needed: ${target.slot.title}. I have passed the photo on to your consultant. You do not need to do anything else.`));
    return done("photo_accepted");
  }

  // --- a voice message: speech to text, then on as if it had been typed
  let text = message.text.slice(0, 2000);
  if (message.audioUrl) {
    try {
      const audio = await whatsapp.downloadMedia(message.audioUrl, "audio");
      if (!speechInputType(audio.mimeType)) throw new GradiumError("This audio format cannot be read.");
      text = (await deps.partners.gradium.speechToText(audio)).text.trim().slice(0, 2000);
    } catch (error) {
      log.warn("A WhatsApp voice message could not be turned into text", { event: "chat_voice_failed", visitId: request.visitId, reason: error instanceof Error ? error.message : String(error) });
      text = "";
    }
    if (!text) {
      if (answered) return nothingOpen();
      await say(await t("I am sorry, I could not understand that voice message. Could you say it once more, a little closer to the phone, or simply type your answer?"));
      return done("voice_unreadable");
    }
    log.info("WhatsApp voice message turned into text", { event: "chat_voice", visitId: request.visitId, characters: text.length });
  }

  // --- something the bot cannot read
  if (!text) {
    if (answered) return nothingOpen();
    await say(await t(`I am sorry, I can only read text messages, voice messages and photos. What your consultant still needs is ${what(target)}.${target.slot ? `\n\n${linkLine(link)}` : " Simply reply here, typed or spoken."}`));
    return done("unsupported_type");
  }

  // --- a text
  // A prep question that is skipped: closed without an answer, and on to the next one.
  const skip = async () => {
    await skipPrepQuestion(deps, request);
    await continuePrep(deps, request, "No problem, your consultant will look at that during the visit.", language);
    return done("cannot");
  };
  if (!answered && request.prep && isSkip(text)) return skip();

  const understood = await understand(deps, request, target, text, answered ? ((await notedAnswer(deps, request)) ?? "an answer") : null);
  // The homeowner's own sentence decides the language from here on. A date or an "ok" changes nothing.
  language = understood?.language ?? language;

  // --- words after the answer was noted: a correction replaces it, anything else gets "nothing is open".
  if (answered) {
    if (understood?.intent !== "answer") return nothingOpen();
    const result = await recordReply(deps, request, text, "WhatsApp");
    await say(await t(result.applied ? `Thank you, I have changed it to: ${result.applied.slice(0, 300)}. I have passed it on to your consultant.` : "Thank you, I have passed your correction on to your consultant."));
    return done("answer_recorded");
  }
  // Without Gemini a written question keeps its old behaviour: the reply is stored as the answer.
  const intent: HomeownerChatIntent = understood?.intent ?? (target.slot ? "off_topic" : "answer");
  const reply = understood?.reply ?? (await t(fallbackReply(intent, request, target)));

  if (intent === "answer") {
    // The answer is read from the homeowner's own words. When the question has fixed options and the words
    // name none of them, the bot asks once more instead of guessing, at most MAX_CLARIFICATIONS times.
    const tries = request.chat?.photoAttempts ?? 0;
    const result = await recordReply(deps, request, text, "WhatsApp", { keepOpenIfUnclear: tries < MAX_CLARIFICATIONS });
    if (result.unclear && tries < MAX_CLARIFICATIONS) {
      const chat: OutreachChat = request.chat ?? { photoAttempts: 0, botTurns: 0, lastProblem: null };
      await store.insert("outreach", [{ ...request, chat: { ...chat, photoAttempts: tries + 1 } }]);
      await say(await t(`Thank you. To be sure I note it correctly, which of these fits best?\n${target.options.map((option) => `- ${option}`).join("\n")}`));
      return done("answer_unclear");
    }
    if (request.prep) {
      await continuePrep(deps, request, result.applied ? `Thank you, I have noted: ${result.applied.slice(0, 300)}.` : "Thank you, I have passed your answer on to your consultant.", language);
      return done("answer_recorded");
    }
    await say(await t(result.applied ? `Thank you, I have noted: ${result.applied.slice(0, 300)}. That is all we needed, and I have passed it on to your consultant.` : fallbackReply("answer", request, target)));
    return done("answer_recorded");
  }
  const contact = await homeownerContact(deps);
  const withContact = async (message: string) => (contact ? `${message}\n\n${await t(contactLine(contact))}` : message);
  if (intent === "stop") {
    await say(await withContact(reply));
    const [latest] = await store.findOutreach({ requestId: request.requestId });
    await store.insert("outreach", [{ ...(latest ?? request), status: "expired" }]);
    if (request.prep) await stopPrep(deps, request.visitId);
    return done("stop");
  }
  if (intent === "cannot" && request.prep) {
    // What the homeowner said about it ("the cabinet is locked, the landlord has the key") is kept for the consultant.
    await recordTextEvidence(deps, { visitId: request.visitId, text, origin: "sms", context: { question: request.message, itemTitle: target.title, itemDescription: target.description, options: target.options } });
    return skip();
  }
  if (intent === "cannot") {
    // The consultant should see this. It is kept as the homeowner's words; a photo request stays open.
    await recordReply(deps, request, text, "WhatsApp");
    await say(await withContact(reply));
    return done("cannot");
  }
  // help, later, off_topic: answer, and for a photo offer the camera again.
  await say(target.slot && intent !== "later" ? `${reply}\n\n${await t(linkLine(link))}` : reply);
  return done(intent);
}
