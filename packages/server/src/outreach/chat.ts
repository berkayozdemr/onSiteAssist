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
import { contactLine, judgeHomeownerPhoto, kindOf, loadTarget, OPEN_STATUSES, recordReply, uploadUrl } from "./index";
import { continuePrep, isSkip, skipPrepQuestion, stopPrep } from "./previsit";
import { recordTextEvidence, type Deps } from "./textFacts";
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

/** Vonage sends a webhook again when the first answer was slow. The same message is handled once. */
const seenMessages = new Set<string>();
function firstTime(messageId: string): boolean {
  if (seenMessages.has(messageId)) return false;
  seenMessages.add(messageId);
  if (seenMessages.size > 2000) seenMessages.delete(seenMessages.values().next().value as string);
  return true;
}

/** "Nothing is open" is said at most once in ten minutes per sender. */
const lastNothingOpen = new Map<string, number>();

/** For tests. */
export function clearChatMemory(): void {
  seenMessages.clear();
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
async function understand(deps: Deps, request: OutreachRequest, target: ItemTarget, message: string): Promise<{ intent: HomeownerChatIntent; reply: string | null } | null> {
  try {
    const { data } = await deps.partners.gemini.generateJson({
      tier: "fast",
      system: homeownerChatSystem,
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
    return { intent, reply: usable && intent === data.intent ? reply : null };
  } catch (error) {
    console.warn(`The homeowner's WhatsApp message of visit ${request.visitId} was not understood: ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

export async function handleInboundWhatsApp(deps: Deps, message: InboundWhatsApp): Promise<{ matched: boolean; action: ChatAction }> {
  const { store, whatsapp } = deps.partners;
  if (!firstTime(message.messageId)) return { matched: false, action: "duplicate" };

  const requests = await store.findOutreach({ homeownerPhone: message.from });
  const found = requests.find((candidate) => OPEN_STATUSES.includes(candidate.status) && Date.parse(candidate.expiresAt) >= Date.now());
  if (!found) {
    // Only a number a consultant has written to gets an answer, and not for every message.
    if (requests.length === 0) return { matched: false, action: "unknown_sender" };
    const now = Date.now();
    if (now - (lastNothingOpen.get(message.from) ?? 0) > 10 * 60_000) {
      lastNothingOpen.set(message.from, now);
      if (lastNothingOpen.size > 500) lastNothingOpen.delete(lastNothingOpen.keys().next().value as string);
      await whatsapp
        .sendText({ to: message.from, text: "Thank you for your message. Nothing is open at the moment, your consultant has everything they need. If something comes up, they will get in touch." })
        .catch(() => undefined);
    }
    return { matched: false, action: "nothing_open" };
  }

  const { target } = await loadTarget(deps, found.visitId, found.itemId, found.partId);
  let request = found;
  const link = uploadUrl(deps, request);

  /** Sends one bot message and counts it. Reads the request again first, because a step before may have changed it. */
  const say = async (text: string) => {
    const [latest] = await store.findOutreach({ requestId: request.requestId });
    request = latest ?? request;
    const chat: OutreachChat = request.chat ?? { photoAttempts: 0, botTurns: 0, lastProblem: null };
    if (chat.botTurns >= MAX_BOT_TURNS) return;
    try {
      await whatsapp.sendText({ to: message.from, text });
      await store.insert("outreach", [{ ...request, chat: { ...chat, botTurns: chat.botTurns + 1 } }]);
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
      await say(`Thank you for the photo. For this one I only need a short written answer, though: ${request.message}`);
      return done("photo_not_wanted");
    }
    let image: { mimeType: string; data: Uint8Array };
    try {
      image = await whatsapp.downloadMedia(message.imageUrl);
    } catch (error) {
      log.warn("A WhatsApp photo could not be fetched", { event: "chat_media_failed", visitId: request.visitId, reason: error instanceof Error ? error.message : String(error) });
      await say(`I am sorry, I could not open that photo. Could you send it once more, or take it with the guided camera?\n\n${linkLine(link)}`);
      return done("photo_unreadable");
    }
    const outcome = await judgeHomeownerPhoto(deps, request, target, { ...image, fileName: "whatsapp.jpg" });
    if (!outcome.accepted) {
      await say(`Thank you, I have looked at your photo. ${outcome.guidance}\n\nThe guided camera makes it easy: it shows an outline and takes the photo by itself when everything fits.\n${linkLine(link)}`);
      return done("photo_guidance");
    }
    if (request.prep) {
      await continuePrep(deps, request, outcome.stillImperfect ? "Thank you for trying again. I have passed this photo on to your consultant." : `Thank you, that is exactly what we needed: ${target.slot.title}.`);
      return done(outcome.stillImperfect ? "photo_passed_on" : "photo_accepted");
    }
    if (outcome.stillImperfect) {
      await say("Thank you for trying again. I have passed this photo on to your consultant, who will take it from here and get in touch if anything is missing.");
      return done("photo_passed_on");
    }
    await say(`Thank you, that is exactly what we needed: ${target.slot.title}. I have passed the photo on to your consultant. You do not need to do anything else.`);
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
      await say("I am sorry, I could not understand that voice message. Could you say it once more, a little closer to the phone, or simply type your answer?");
      return done("voice_unreadable");
    }
    log.info("WhatsApp voice message turned into text", { event: "chat_voice", visitId: request.visitId, characters: text.length });
  }

  // --- something the bot cannot read
  if (!text) {
    await say(`I am sorry, I can only read text messages, voice messages and photos. What your consultant still needs is ${what(target)}.${target.slot ? `\n\n${linkLine(link)}` : " Simply reply here, typed or spoken."}`);
    return done("unsupported_type");
  }

  // --- a text
  // A prep question that is skipped: closed without an answer, and on to the next one.
  const skip = async () => {
    await skipPrepQuestion(deps, request);
    await continuePrep(deps, request, "No problem, your consultant will look at that during the visit.");
    return done("cannot");
  };
  if (request.prep && isSkip(text)) return skip();

  const understood = await understand(deps, request, target, text);
  // Without Gemini a written question keeps its old behaviour: the reply is stored as the answer.
  const intent: HomeownerChatIntent = understood?.intent ?? (target.slot ? "off_topic" : "answer");
  const reply = understood?.reply ?? fallbackReply(intent, request, target);

  if (intent === "answer") {
    // The answer is read from the homeowner's own words. When the question has fixed options and the words
    // name none of them, the bot asks once more instead of guessing, at most MAX_CLARIFICATIONS times.
    const tries = request.chat?.photoAttempts ?? 0;
    const result = await recordReply(deps, request, text, "WhatsApp", { keepOpenIfUnclear: tries < MAX_CLARIFICATIONS });
    if (result.unclear && tries < MAX_CLARIFICATIONS) {
      const chat: OutreachChat = request.chat ?? { photoAttempts: 0, botTurns: 0, lastProblem: null };
      await store.insert("outreach", [{ ...request, chat: { ...chat, photoAttempts: tries + 1 } }]);
      await say(`Thank you. To be sure I note it correctly, which of these fits best?\n${target.options.map((option) => `- ${option}`).join("\n")}`);
      return done("answer_unclear");
    }
    if (request.prep) {
      await continuePrep(deps, request, result.applied ? `Thank you, I have noted: ${result.applied.slice(0, 300)}.` : "Thank you, I have passed your answer on to your consultant.");
      return done("answer_recorded");
    }
    await say(
      result.applied
        ? `Thank you, I have noted: ${result.applied.slice(0, 300)}. That is all we needed, and I have passed it on to your consultant.`
        : fallbackReply("answer", request, target),
    );
    return done("answer_recorded");
  }
  const contact = await homeownerContact(deps);
  const withContact = (message: string) => (contact ? `${message}\n\n${contactLine(contact)}` : message);
  if (intent === "stop") {
    await say(withContact(reply));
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
    await say(withContact(reply));
    return done("cannot");
  }
  // help, later, off_topic: answer, and for a photo offer the camera again.
  await say(target.slot && intent !== "later" ? `${reply}\n\n${linkLine(link)}` : reply);
  return done(intent);
}
