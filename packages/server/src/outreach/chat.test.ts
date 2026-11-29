import { HomeownerRequestViewSchema, OutreachReplySchema, type Answer } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPartnerRoutes, webhookWorkDone } from "../partnerRoutes";
import { isVonageMediaUrl, signWebhookJwt } from "../partners/vonageMessages";
import type { GenerateJsonRequest } from "../partners/gemini";
import { startRun } from "../pipeline/run";
import { fakeDeps, jsonResponse, seedVisit, VISIT_ID, type FetchCall } from "../testing/fakes";
import { clearChatMemory, MAX_BOT_TURNS } from "./chat";
import { clearTranslations } from "./language";
import { clearPreparing, prepareDrafts, prepareDraftsSoon } from "./prepare";

vi.mock("../pipeline/run", () => ({ startRun: vi.fn((_deps: unknown, request: { visitId: string }) => ({ visitId: request.visitId, runId: "r_test" })) }));
const runRequests = () => vi.mocked(startRun).mock.calls.map(([, request]) => request);

const SANDBOX = "messages-sandbox.nexmo.com";
const PHONE = "491701234567";
const MEDIA_URL = "https://api-eu.nexmo.com/v3/media/abc";
const JPEG = new Uint8Array([255, 216, 255, 224, 1, 2, 3]);
const WHATSAPP_ON = { VONAGE_WHATSAPP_FROM: "14157386102" };

type Gemini = (request: GenerateJsonRequest<unknown>) => unknown;

/** Vonage as the tests need it: WhatsApp and SMS sends are accepted and counted, the media link serves a JPEG. */
const VOICE_URL = "https://api-eu.nexmo.com/v3/media/voice";
const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, 0, 0]);

function vonage(options: { whatsapp?: "ok" | "refuse"; heard?: string } = {}) {
  let sent = 0;
  return (call: FetchCall) => {
    if (call.url.includes(SANDBOX)) {
      if (options.whatsapp === "refuse") return jsonResponse({ title: "Forbidden", detail: "not allow-listed" }, 403);
      sent += 1;
      return jsonResponse({ message_uuid: `wa_${sent}` }, 202);
    }
    if (call.url.includes("rest.nexmo.com")) return jsonResponse({ messages: [{ status: "0", "message-id": "sms_1" }] });
    if (call.url === MEDIA_URL) return new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
    if (call.url === VOICE_URL) return new Response(OGG, { headers: { "content-type": "audio/ogg; codecs=opus" } });
    // Gradium's speech to text: one JSON object per line.
    if (call.url.includes("/post/speech/asr")) return new Response(options.heard === undefined ? "" : `${JSON.stringify({ type: "text", text: options.heard })}\n`);
    return new Response("unexpected", { status: 500 });
  };
}

function setup(options: { env?: Record<string, string>; fetch?: (call: FetchCall) => Response; gemini?: Gemini } = {}) {
  const deps = fakeDeps({ env: { ...WHATSAPP_ON, ...options.env }, fetch: options.fetch ?? vonage(), gemini: options.gemini });
  const routes = createPartnerRoutes(deps);
  const app = new Hono();
  app.post("/api/visits/:id/outreach", routes.outreach);
  app.get("/api/h/:token", routes.homeownerView);
  app.post("/api/h/:token/photo", routes.homeownerPhoto);
  app.post("/api/h/:token/hint", routes.homeownerHint);
  app.on(["GET", "POST"], "/webhooks/vonage/inbound", routes.vonageInbound);
  app.on(["GET", "POST"], "/webhooks/vonage/status", routes.vonageStatus);
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  let inbound = 0;
  /** One WhatsApp message from the homeowner, and the work behind the webhook finished. */
  const says = async (message: { text?: string; image?: boolean; voice?: boolean; type?: string; from?: string }) => {
    inbound += 1;
    const body = {
      channel: "whatsapp",
      message_uuid: `in_${inbound}`,
      from: message.from ?? PHONE,
      to: "14157386102",
      timestamp: "2026-11-28T19:30:00Z",
      message_type: message.type ?? (message.image ? "image" : message.voice ? "audio" : "text"),
      ...(message.voice ? { audio: { url: VOICE_URL } } : {}),
      ...(message.image ? { image: { url: MEDIA_URL } } : {}),
      ...(message.text !== undefined ? { text: message.text } : {}),
    };
    const response = await post("/webhooks/vonage/inbound", body);
    await webhookWorkDone();
    return response;
  };
  const whatsAppTexts = () => deps.calls.filter((call) => call.url.includes(SANDBOX)).map((call) => (JSON.parse(String(call.init.body)) as { text: string }).text);
  const smsCalls = () => deps.calls.filter((call) => call.url.includes("rest.nexmo.com"));
  const send = async (body: { itemId: string; partId?: string }) => OutreachReplySchema.parse(await (await post(`/api/visits/${VISIT_ID}/outreach`, { ...body, send: true })).json());
  const current = async (requestId: string) => (await deps.store.findOutreach({ requestId }))[0]!;
  return { ...deps, app, post, says, whatsAppTexts, smsCalls, send, current };
}

/** Gemini that answers by which prompt it was given. */
const gemini =
  (replies: { check?: () => unknown; chat?: () => unknown }): Gemini =>
  (request) => {
    if (request.images?.length) return (replies.check ?? (() => ({ usable: true, problem: "", guidance: "" })))();
    if (request.system?.includes("WhatsApp assistant")) return (replies.chat ?? (() => ({ intent: "off_topic", reply: "Happy to help with the photo." })))();
    if (request.system?.includes("You write one short message")) return { message: "Could you send us one photo of the open meter cabinet, please?" };
    // The text facts and the spoken answer prompts of an answered question.
    return { facts: [], answer: null, optionIds: [], text: null, optionId: null };
  };

beforeEach(() => {
  vi.mocked(startRun).mockClear();
  clearChatMemory();
  clearPreparing();
  clearTranslations();
});

describe("sending", () => {
  it("sends the request by WhatsApp with the guided camera link, and not by SMS", async () => {
    const t = setup({ gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });

    expect(request).toMatchObject({ status: "sent", channel: "whatsapp", vonageMessageId: "wa_1", chat: { photoAttempts: 0, botTurns: 0 } });
    const call = t.calls.find((c) => c.url.includes(SANDBOX))!;
    expect(JSON.parse(String(call.init.body))).toMatchObject({ channel: "whatsapp", message_type: "text", from: "14157386102", to: PHONE });
    expect(t.whatsAppTexts()[0]).toContain(`https://copilot.example/h/${request.token}`);
    expect(t.whatsAppTexts()[0]).toContain("guided camera");
    expect(t.smsCalls()).toHaveLength(0);
  });

  it("falls back to SMS when Vonage does not take the WhatsApp message", async () => {
    const t = setup({ fetch: vonage({ whatsapp: "refuse" }), gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    expect(request).toMatchObject({ status: "sent", channel: "sms", vonageMessageId: "sms_1" });
    expect((t.smsCalls()[0]!.init.body as URLSearchParams).get("text")).toContain(`/h/${request.token}`);
  });

  it("tells the homeowner how to reach the company, by WhatsApp, by SMS and on the page", async () => {
    const CONTACT = "+49 30 1234567 or service@example.com";
    const t = setup({ env: { HOMEOWNER_CONTACT: `"${CONTACT}"` }, gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    expect(t.whatsAppTexts()[0]).toContain(`You can reach us at ${CONTACT}.`);
    const view = HomeownerRequestViewSchema.parse(await (await t.app.request(`/api/h/${request.token}`)).json());
    expect(view.contact).toBe(CONTACT);

    const sms = setup({ env: { HOMEOWNER_CONTACT: CONTACT, VONAGE_WHATSAPP_FROM: "" }, gemini: gemini({}) });
    const seeded = await seedVisit(sms.store);
    await sms.send({ itemId: seeded.freetextItem.id });
    expect((sms.smsCalls()[0]!.init.body as URLSearchParams).get("text")).toContain(`Contact: ${CONTACT}`);
  });

  it("leaves the contact line out when no contact is set", async () => {
    const t = setup({ gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    await t.send({ itemId: freetextItem.id });
    expect(t.whatsAppTexts()[0]).not.toContain("reach us");
  });

  it("sends by SMS as before when WhatsApp is not set up", async () => {
    const t = setup({ env: { VONAGE_WHATSAPP_FROM: "" }, gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: freetextItem.id });
    expect(request.channel).toBe("sms");
    expect(t.whatsAppTexts()).toHaveLength(0);
  });

  it("sends the SMS when WhatsApp reports that the message could not be delivered", async () => {
    const t = setup({ gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });

    await t.post("/webhooks/vonage/status", { message_uuid: "wa_1", status: "undeliverable", channel: "whatsapp", to: PHONE });
    await webhookWorkDone();
    expect(await t.current(request.requestId)).toMatchObject({ status: "sent", channel: "sms", vonageMessageId: "sms_1" });
    expect(t.smsCalls()).toHaveLength(1);
    // The link still works after the switch.
    expect((await t.app.request(`/api/h/${request.token}`)).status).toBe(200);
  });

  it("sends one SMS when the same \"could not deliver\" arrives again, at once or later", async () => {
    const t = setup({ gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    const failed = () => t.post("/webhooks/vonage/status", { message_uuid: "wa_1", status: "undeliverable", channel: "whatsapp", to: PHONE });

    await Promise.all([failed(), failed(), failed()]);
    await webhookWorkDone();
    // Later the request is an SMS request. A report for the old WhatsApp message no longer belongs to it.
    await failed();
    await webhookWorkDone();
    expect(t.smsCalls()).toHaveLength(1);
    expect(await t.current(request.requestId)).toMatchObject({ status: "sent", channel: "sms", vonageMessageId: "sms_1" });
  });

  it("marks a delivered WhatsApp message as delivered", async () => {
    const t = setup({ gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: freetextItem.id });
    await t.post("/webhooks/vonage/status", { message_uuid: "wa_1", status: "delivered", channel: "whatsapp" });
    await webhookWorkDone();
    expect((await t.current(request.requestId)).status).toBe("delivered");
    expect(t.smsCalls()).toHaveLength(0);
  });
});

describe("the conversation about a photo", () => {
  it("answers an off-topic message politely and leads back to the photo with the link", async () => {
    const t = setup({ gemini: gemini({ chat: () => ({ intent: "off_topic", reply: "Your consultant will be glad to answer questions about the price. What I still need from you is one photo of the open meter cabinet." }) }) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });

    expect((await t.says({ text: "How much will the heat pump cost?" })).status).toBe(200);
    const reply = t.whatsAppTexts()[1]!;
    expect(reply).toContain("one photo of the open meter cabinet");
    expect(reply).toContain(`https://copilot.example/h/${request.token}`);
    expect(await t.current(request.requestId)).toMatchObject({ status: "sent", chat: { botTurns: 1, photoAttempts: 0 } });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(0);
    // Small talk is not evidence.
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(0);
  });

  it("never lets words answer a photo request, and drops a reply that carries its own link", async () => {
    const t = setup({ gemini: gemini({ chat: () => ({ intent: "answer", reply: "Thanks! See https://evil.example" }) }) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.says({ text: "It is a grey box" });
    expect(t.whatsAppTexts()[1]).not.toContain("evil.example");
    expect(t.whatsAppTexts()[1]).toContain(slot.title);
    expect((await t.current(request.requestId)).status).toBe("sent");
  });

  it("turns down a photo that does not show the slot, says what to do, and keeps the request open", async () => {
    const t = setup({ gemini: gemini({ check: () => ({ usable: false, problem: "Cabinet door is closed", guidance: "The cabinet door is still closed. Please open it so the meters inside can be seen." }) }) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });

    await t.says({ image: true });
    const reply = t.whatsAppTexts()[1]!;
    expect(reply).toContain("Please open it so the meters inside can be seen.");
    expect(reply).toContain(`/h/${request.token}`);
    expect(await t.current(request.requestId)).toMatchObject({ status: "sent", chat: { photoAttempts: 1, lastProblem: "Cabinet door is closed", botTurns: 1 } });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(0);
    expect(runRequests()).toHaveLength(0);

    // The page's camera is told what went wrong before, and the next check looks at it first.
    const view = HomeownerRequestViewSchema.parse(await (await t.app.request(`/api/h/${request.token}`)).json());
    expect(view.problem).toBe("Cabinet door is closed");
    await t.says({ image: true });
    expect(t.gemini.requests.at(-1)!.prompt).toContain("Cabinet door is closed");
  });

  it("stores a good photo for the slot, closes the request, starts the fix run and says thank you", async () => {
    const t = setup({ gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });

    await t.says({ image: true });
    const [photo] = await t.store.listPhotos(VISIT_ID);
    expect(photo).toMatchObject({ origin: "homeowner", mimeType: "image/jpeg" });
    expect((await t.partners.storage.get(photo!.filePath)).data).toEqual(JPEG);
    expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_photo", photoId: photo!.photoId, itemId: imageItem.id, partId: slot.id } }]);
    expect((await t.current(request.requestId)).status).toBe("answered");
    expect(t.whatsAppTexts()[1]).toContain("exactly what we needed");

    // Afterwards nothing is open: one short note, and no second one right away.
    await t.says({ text: "Anything else?" });
    await t.says({ text: "Hello?" });
    expect(t.whatsAppTexts()).toHaveLength(3);
    expect(t.whatsAppTexts()[2]).toContain("Nothing is open");
  });

  it("passes the third photo on as it is, so the homeowner is never sent round in circles", async () => {
    const t = setup({ gemini: gemini({ check: () => ({ usable: false, problem: "Too dark", guidance: "The photo is too dark. Please switch on the light." }) }) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.says({ image: true });
    await t.says({ image: true });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(0);
    await t.says({ image: true });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(1);
    expect((await t.current(request.requestId)).status).toBe("answered");
    expect(t.whatsAppTexts().at(-1)).toContain("passed this photo on to your consultant");
  });

  it("accepts the photo when Gemini is not available", async () => {
    const t = setup();
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.says({ image: true });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(1);
    expect((await t.current(request.requestId)).status).toBe("answered");
  });

  it("handles a resent webhook once, and says what it can read when a sticker comes", async () => {
    const t = setup({ gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    await t.send({ itemId: imageItem.id, partId: slot.id });
    const body = { channel: "whatsapp", message_uuid: "same", from: PHONE, message_type: "sticker", sticker: { url: MEDIA_URL } };
    await t.post("/webhooks/vonage/inbound", body);
    await t.post("/webhooks/vonage/inbound", body);
    await webhookWorkDone();
    expect(t.whatsAppTexts()).toHaveLength(2);
    expect(t.whatsAppTexts()[1]).toContain("only read text messages, voice messages and photos");
  });

  it("stops writing when the homeowner asks, and after the cap of bot messages", async () => {
    const t = setup({ gemini: gemini({ chat: () => ({ intent: "stop", reply: "Understood, no more messages about this." }) }) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.says({ text: "Please stop writing to me" });
    expect(t.whatsAppTexts()[1]).toBe("Understood, no more messages about this.");
    expect((await t.current(request.requestId)).status).toBe("expired");
    expect((await t.app.request(`/api/h/${request.token}`)).status).toBe(410);

    const chatty = setup({ gemini: gemini({}) });
    const seeded = await seedVisit(chatty.store);
    await chatty.send({ itemId: seeded.imageItem.id, partId: seeded.slot.id });
    for (let i = 0; i < MAX_BOT_TURNS + 3; i++) await chatty.says({ text: `hello ${i}` });
    expect(chatty.whatsAppTexts()).toHaveLength(1 + MAX_BOT_TURNS);
  });

  it("does not answer a number no consultant has written to", async () => {
    const t = setup({ gemini: gemini({}) });
    await seedVisit(t.store);
    expect((await t.says({ text: "hi", from: "4915112345678" })).status).toBe(200);
    expect(t.calls).toHaveLength(0);
  });
});

describe("the conversation about a written question", () => {
  it("stores an answer like an SMS reply, closes the request and says thank you", async () => {
    const t = setup({ gemini: gemini({ chat: () => ({ intent: "answer", reply: "Thank you!" }) }) });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: freetextItem.id });
    // A question goes out as it is, with no link. Only a photo request carries the camera link.
    expect(t.whatsAppTexts()[0]).not.toContain("http");

    await t.says({ text: "12 March 1962" });
    const segments = await t.store.listSegments(VISIT_ID);
    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ text: "12 March 1962", origin: "sms" });
    expect((await t.current(request.requestId)).status).toBe("answered");
    expect(t.whatsAppTexts()[1]).toContain("passed it on to your consultant");
  });

  it("reads the option from the homeowner's words, says back what it noted, and asks again when no option fits", async () => {
    const radio = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items).find((item) => item.type === "Radio" && item.parts.length >= 2);
    if (radio?.type !== "Radio") throw new Error("The example checklist has no Radio item.");
    let picked: number[] = [];
    const t = setup({
      gemini: (request) =>
        request.prompt.includes("Heard:") ? { answered: picked.length > 0, options: picked, text: "" } : gemini({ chat: () => ({ intent: "answer", reply: "Thanks" }) })(request),
    });
    await seedVisit(t.store);
    const { request } = await t.send({ itemId: radio.id });

    await t.says({ text: "hmm, the usual one I think" });
    expect(t.whatsAppTexts()[1]).toContain("which of these fits best");
    for (const part of radio.parts) expect(t.whatsAppTexts()[1]).toContain(`- ${part.text}`);
    expect(await t.current(request.requestId)).toMatchObject({ status: "sent", chat: { photoAttempts: 1 } });

    picked = [2];
    await t.says({ text: "the second one" });
    expect(t.whatsAppTexts()[2]).toContain(`I have noted: ${radio.parts[1]!.text}`);
    expect((await t.current(request.requestId)).status).toBe("answered");
    const answer = (await t.store.latestAnswers(VISIT_ID)).find((candidate) => candidate.itemId === radio.id);
    expect(answer).toMatchObject({ type: "Radio", value: { partId: radio.parts[1]!.id }, source: "human", note: 'Answered by the homeowner by WhatsApp: "the second one"' });
  });

  it("turns a voice message into text and stores it as the answer", async () => {
    const t = setup({ fetch: vonage({ heard: "She was born on the twelfth of March 1962." }), gemini: gemini({ chat: () => ({ intent: "answer", reply: "Thanks" }) }) });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: freetextItem.id });

    await t.says({ voice: true });
    const asr = t.calls.find((call) => call.url.includes("/post/speech/asr"))!;
    expect((asr.init.headers as Record<string, string>)["content-type"]).toBe("audio/ogg");
    // The chatbot was given the spoken words, and they are kept as the homeowner's statement.
    expect(t.gemini.requests.find((r) => r.system?.includes("WhatsApp assistant"))!.prompt).toContain("twelfth of March 1962");
    expect((await t.store.listSegments(VISIT_ID))[0]).toMatchObject({ text: "She was born on the twelfth of March 1962." });
    expect((await t.current(request.requestId)).status).toBe("answered");
  });

  it("asks again when a voice message cannot be understood", async () => {
    const t = setup({ fetch: vonage({}), gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: freetextItem.id });
    await t.says({ voice: true });
    expect(t.whatsAppTexts()[1]).toContain("could not understand that voice message");
    expect((await t.current(request.requestId)).status).toBe("sent");
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(0);
  });

  it("stops asking after two unclear answers and passes the words on", async () => {
    const radio = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items).find((item) => item.type === "Radio" && item.parts.length >= 2);
    if (radio?.type !== "Radio") throw new Error("The example checklist has no Radio item.");
    const t = setup({ gemini: (request) => (request.prompt.includes("Heard:") ? { answered: false, options: [], text: "" } : gemini({ chat: () => ({ intent: "answer", reply: "Thanks" }) })(request)) });
    await seedVisit(t.store);
    const { request } = await t.send({ itemId: radio.id });
    await t.says({ text: "not sure" });
    await t.says({ text: "really not sure" });
    expect((await t.current(request.requestId)).status).toBe("sent");
    await t.says({ text: "something in between" });
    expect((await t.current(request.requestId)).status).toBe("answered");
    expect(t.whatsAppTexts().at(-1)).toContain("passed it on to your consultant");
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(3);
  });

  it("asks for words when a photo comes, and keeps the question open after small talk", async () => {
    const t = setup({ gemini: gemini({ chat: () => ({ intent: "off_topic", reply: "Hello! I only need one short answer from you." }) }) });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: freetextItem.id });
    await t.says({ image: true });
    expect(t.whatsAppTexts()[1]).toContain("only need a short written answer");
    await t.says({ text: "Hi there" });
    expect(t.whatsAppTexts()[2]).toBe("Hello! I only need one short answer from you.");
    expect((await t.current(request.requestId)).status).toBe("sent");
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(0);
  });
});

describe("the homeowner's language", () => {
  /** Gemini that also translates: every translated message comes back marked with the language, links untouched. */
  const translating =
    (chat: () => unknown, translate: (text: string, language: string) => string = (text, language) => `[${language}] ${text}`): Gemini =>
    (request) => {
      if (request.system?.includes("You translate one WhatsApp message")) {
        const language = /code\): (\w+)/.exec(request.prompt)![1]!;
        const text = /"""([\s\S]*)"""/.exec(request.prompt)![1]!;
        return { translation: translate(text, language) };
      }
      return gemini({ chat })(request);
    };

  it("answers a German message in German, fixed sentences included, and remembers the language for a photo", async () => {
    const t = setup({ gemini: translating(() => ({ intent: "answer", reply: "Danke!", language: "de" })) });
    const { freetextItem, imageItem, slot } = await seedVisit(t.store);
    const first = await t.send({ itemId: freetextItem.id });

    await t.says({ text: "Ich bin am 7. März 1964 geboren" });
    expect(t.whatsAppTexts()[1]).toMatch(/^\[de\] Thank you/);
    expect((await t.current(first.request.requestId)).chat).toMatchObject({ language: "de" });

    // The next request is a photo. A photo has no language, so the one the homeowner wrote in before is kept.
    const second = await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.says({ image: true });
    expect(t.whatsAppTexts().at(-1)).toMatch(/^\[de\] Thank you, that is exactly what we needed/);
    expect((await t.current(second.request.requestId)).chat).toMatchObject({ language: "de" });
  });

  it("keeps the language when a message has none of its own, and sends English untranslated", async () => {
    const t = setup({ gemini: translating(() => ({ intent: "answer", reply: "Thanks", language: "unknown" })) });
    const { freetextItem } = await seedVisit(t.store);
    await t.send({ itemId: freetextItem.id });
    await t.says({ text: "12.05.1980" });
    expect(t.whatsAppTexts()[1]).toMatch(/^Thank you/);
  });

  it("sends the English sentence when the translation changed the link or failed", async () => {
    const t = setup({
      gemini: translating(
        () => ({ intent: "help", reply: "Der Zählerschrank ist meist im Keller.", language: "de" }),
        (text) => text.replace(/https:\/\/\S+/, "https://evil.example/x"),
      ),
    });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.says({ text: "Wo finde ich den?" });
    expect(t.whatsAppTexts()[1]).toContain("Der Zählerschrank ist meist im Keller.");
    expect(t.whatsAppTexts()[1]).toContain(`Guided camera: https://copilot.example/h/${request.token}`);
    expect(t.whatsAppTexts()[1]).not.toContain("evil.example");
  });
});

describe("a correction after the answer", () => {
  const radioItem = () => {
    const radio = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items).find((item) => item.type === "Radio" && item.parts.length >= 2);
    if (radio?.type !== "Radio") throw new Error("The example checklist has no Radio item.");
    return radio;
  };

  it("replaces the homeowner's own answer and says what it changed", async () => {
    const radio = radioItem();
    let picked = [1];
    let chat: unknown = { intent: "answer", reply: "Thanks" };
    const t = setup({ gemini: (request) => (request.prompt.includes("Heard:") ? { answered: true, options: picked, text: "" } : gemini({ chat: () => chat })(request)) });
    await seedVisit(t.store);
    const { request } = await t.send({ itemId: radio.id });
    await t.says({ text: "the first one" });
    expect((await t.current(request.requestId)).status).toBe("answered");

    picked = [2];
    await t.says({ text: "Sorry, I meant the second one" });
    expect(t.gemini.requests.some((sent) => sent.prompt.includes(`this was noted: ${radio.parts[0]!.text}`))).toBe(true);
    expect(t.whatsAppTexts().at(-1)).toContain(`I have changed it to: ${radio.parts[1]!.text}`);
    const answer = (await t.store.latestAnswers(VISIT_ID)).find((candidate) => candidate.itemId === radio.id);
    expect(answer).toMatchObject({ value: { partId: radio.parts[1]!.id }, note: 'Answered by the homeowner by WhatsApp: "Sorry, I meant the second one"' });

    // Thanks after that is not a correction: nothing is stored, and the bot says nothing is open.
    chat = { intent: "off_topic", reply: "You are welcome." };
    const segments = (await t.store.listSegments(VISIT_ID)).length;
    await t.says({ text: "thanks a lot" });
    expect(t.whatsAppTexts().at(-1)).toContain("Nothing is open");
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(segments);
  });

  it("never replaces an answer the consultant set in the app", async () => {
    const radio = radioItem();
    const t = setup({ gemini: (request) => (request.prompt.includes("Heard:") ? { answered: true, options: [2], text: "" } : gemini({ chat: () => ({ intent: "answer", reply: "Thanks" }) })(request)) });
    await seedVisit(t.store);
    await t.send({ itemId: radio.id });
    await t.says({ text: "the second one" });
    const mine = (await t.store.latestAnswers(VISIT_ID)).find((candidate) => candidate.itemId === radio.id)!;
    await t.store.insert("answers", [{ ...mine, value: { partId: radio.parts[0]!.id }, note: null, version: mine.version + 1 } as Answer]);

    await t.says({ text: "Sorry, I meant the second one" });
    const answer = (await t.store.latestAnswers(VISIT_ID)).find((candidate) => candidate.itemId === radio.id);
    expect(answer).toMatchObject({ value: { partId: radio.parts[0]!.id } });
    expect(t.whatsAppTexts().at(-1)).toContain("passed your correction on");
  });
});

describe("the homeowner's page", () => {
  it("gives the guided camera a hint for the slot behind the link, and nothing for a written question", async () => {
    const t = setup({ gemini: (request) => (request.step === "camera_hint" ? { hint: "move_back", message: "Step back a little." } : gemini({})(request)) });
    const { imageItem, slot, freetextItem } = await seedVisit(t.store);
    const photo = await t.send({ itemId: imageItem.id, partId: slot.id });
    const frame = () => {
      const form = new FormData();
      form.set("frame", new File([JPEG], "frame.jpg", { type: "image/jpeg" }));
      return form;
    };
    const reply = await t.app.request(`/api/h/${photo.request.token}/hint`, { method: "POST", body: frame() });
    expect(await reply.json()).toEqual({ hint: "move_back", message: "Step back a little." });
    expect(t.gemini.requests.at(-1)!.prompt).toContain(slot.title);

    const written = await t.send({ itemId: freetextItem.id });
    expect((await t.app.request(`/api/h/${written.request.token}/hint`, { method: "POST", body: frame() })).status).toBe(400);
    expect((await t.app.request("/api/h/aaaaaaaaaaaaaaaaaaaaaaaa/hint", { method: "POST", body: frame() })).status).toBe(410);
  });

  it("sends a photo from the page back with advice when it is not good, and tells the chat when it is", async () => {
    let usable = false;
    const t = setup({ gemini: gemini({ check: () => (usable ? { usable: true, problem: "", guidance: "" } : { usable: false, problem: "Cut off", guidance: "The top of the cabinet is cut off. Please step back." }) }) });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = await t.send({ itemId: imageItem.id, partId: slot.id });
    const upload = () => {
      const form = new FormData();
      form.set("photo", new File([JPEG], "camera.jpg", { type: "image/jpeg" }));
      return t.app.request(`/api/h/${request.token}/photo`, { method: "POST", body: form });
    };
    expect(await (await upload()).json()).toEqual({ ok: false, guidance: "The top of the cabinet is cut off. Please step back." });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(0);

    usable = true;
    expect(await (await upload()).json()).toEqual({ ok: true });
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(1);
    expect(t.whatsAppTexts().at(-1)).toContain("your photo has arrived");
  });
});

describe("webhook safety", () => {
  it("requires Vonage's signed token when a signature secret is set", async () => {
    const t = setup({ env: { VONAGE_SIGNATURE_SECRET: "s3cret" }, gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    await t.send({ itemId: imageItem.id, partId: slot.id });
    const body = JSON.stringify({ channel: "whatsapp", message_uuid: "signed_1", from: PHONE, message_type: "text", text: "hi" });
    const call = (authorization?: string, sent = body) =>
      t.app.request("/webhooks/vonage/inbound", { method: "POST", headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) }, body: sent });

    expect((await call()).status).toBe(401);
    expect((await call(`Bearer ${signWebhookJwt("wrong", body)}`)).status).toBe(401);
    // A valid token for another body does not pass either.
    expect((await call(`Bearer ${signWebhookJwt("s3cret", body)}`, body.replace("hi", "ho"))).status).toBe(401);
    expect(t.whatsAppTexts()).toHaveLength(1);
    expect((await call(`Bearer ${signWebhookJwt("s3cret", body)}`)).status).toBe(200);
    await webhookWorkDone();
    expect(t.whatsAppTexts()).toHaveLength(2);
  });

  it("only fetches photos from Vonage", async () => {
    expect(isVonageMediaUrl("https://api-eu.nexmo.com/v3/media/abc")).toBe(true);
    expect(isVonageMediaUrl("https://api.vonage.com/v3/media/abc")).toBe(true);
    expect(isVonageMediaUrl("http://api.nexmo.com/v3/media/abc")).toBe(false);
    expect(isVonageMediaUrl("https://nexmo.com.evil.example/x")).toBe(false);
    expect(isVonageMediaUrl("https://169.254.169.254/latest")).toBe(false);

    const t = setup({ gemini: gemini({}) });
    const { imageItem, slot } = await seedVisit(t.store);
    await t.send({ itemId: imageItem.id, partId: slot.id });
    await t.post("/webhooks/vonage/inbound", { channel: "whatsapp", message_uuid: "bad_media", from: PHONE, message_type: "image", image: { url: "https://evil.example/x.jpg" } });
    await webhookWorkDone();
    expect(t.calls.some((call) => call.url.includes("evil.example"))).toBe(false);
    expect(t.whatsAppTexts()[1]).toContain("could not open that photo");
    expect(await t.store.listPhotos(VISIT_ID)).toHaveLength(0);
  });
});

describe("messages written ahead", () => {
  const missing = (item: { id: string; type: string }, partId?: string) =>
    ({ visitId: VISIT_ID, itemId: item.id, ...(partId ? { partId } : {}), type: item.type, status: "missing", value: null, version: 1, confidence: 0, evidenceFactIds: [], source: "ai", note: null, runId: "r_1", createdAt: "2026-11-28T16:00:00.000Z" }) as unknown as Answer;

  it("writes one draft per missing item in a single model call, and the sheet gets it without a second call", async () => {
    const t = setup({ gemini: (request) => (request.prompt.startsWith("Item 1") ? { messages: [{ number: 1, message: "When was the contract holder born? Simply reply to this message." }, { number: 2, message: "see https://x.example" }] } : gemini({})(request)) });
    const { imageItem, slot, freetextItem } = await seedVisit(t.store);

    expect(await prepareDrafts(t, VISIT_ID, [missing(freetextItem), missing(imageItem, slot.id), { ...missing(freetextItem), itemId: "filled", status: "filled" } as Answer])).toBe(2);
    expect(t.gemini.requests).toHaveLength(1);
    const drafts = await t.store.listOutreach(VISIT_ID);
    expect(drafts.every((draft) => draft.status === "draft")).toBe(true);
    expect(drafts.find((draft) => draft.itemId === freetextItem.id)!.message).toContain("When was the contract holder born?");
    // A message with its own link is replaced by the fixed text.
    expect(drafts.find((draft) => draft.partId === slot.id)!.message).toContain(slot.title);
    expect(t.calls).toHaveLength(0);

    // Opening the sheet hands out the prepared draft, and sending it needs no model.
    const opened = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id })).json());
    expect(opened.request.requestId).toBe(drafts.find((draft) => draft.itemId === freetextItem.id)!.requestId);
    expect(t.gemini.requests).toHaveLength(1);
    const sent = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: opened.request.requestId, send: true })).json());
    expect(sent.request).toMatchObject({ status: "sent", channel: "whatsapp" });

    // A second run writes nothing for items that already have a request.
    expect(await prepareDrafts(t, VISIT_ID, [missing(freetextItem), missing(imageItem, slot.id)])).toBe(0);
    expect(t.gemini.requests).toHaveLength(1);
  });

  it("writes ahead for unsure and conflicting items too, and without a phone number", async () => {
    const t = setup({ gemini: gemini({}) });
    const { freetextItem, imageItem, slot } = await seedVisit(t.store, null);
    expect(await prepareDrafts(t, VISIT_ID, [{ ...missing(freetextItem), status: "needs_human" } as Answer, { ...missing(imageItem, slot.id), status: "conflict" } as Answer])).toBe(2);
    expect(await t.store.listOutreach(VISIT_ID)).toHaveLength(2);
  });

  it("uses the fixed text without Gemini", async () => {
    const t = setup();
    const { freetextItem } = await seedVisit(t.store);
    expect(await prepareDrafts(t, VISIT_ID, [missing(freetextItem)])).toBe(1);
    expect((await t.store.listOutreach(VISIT_ID))[0]!.message).toContain(freetextItem.title);
  });

  it("writes one message per item when two passes and the sheet come at the same time", async () => {
    const t = setup({ gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    const [first, second, opened] = await Promise.all([
      prepareDrafts(t, VISIT_ID, [missing(freetextItem)]),
      prepareDrafts(t, VISIT_ID, [missing(freetextItem)]),
      (async () => OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id })).json()))(),
    ]);
    expect([first, second]).toEqual([1, 1]);
    const drafts = await t.store.listOutreach(VISIT_ID);
    expect(drafts).toHaveLength(1);
    expect(opened.request.requestId).toBe(drafts[0]!.requestId);
  });

  it("writes a new message when the earlier draft has expired", async () => {
    const t = setup({ gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    await prepareDrafts(t, VISIT_ID, [missing(freetextItem)]);
    const [old] = await t.store.listOutreach(VISIT_ID);
    await t.store.insert("outreach", [{ ...old!, expiresAt: new Date(Date.now() - 1000).toISOString() }]);
    expect(await prepareDrafts(t, VISIT_ID, [missing(freetextItem)])).toBe(1);
  });

  it("prepares the messages on the side when a visit with open items is opened", async () => {
    const t = setup({ gemini: gemini({}) });
    const { freetextItem } = await seedVisit(t.store);
    const visit = (await t.store.getVisit(VISIT_ID))!;
    prepareDraftsSoon(t, visit, [missing(freetextItem)], []);
    prepareDraftsSoon(t, visit, [missing(freetextItem)], []);
    await vi.waitFor(async () => expect(await t.store.listOutreach(VISIT_ID)).toHaveLength(1));
    // Nothing is started once every open item has its message.
    prepareDraftsSoon(t, visit, [missing(freetextItem)], await t.store.listOutreach(VISIT_ID));
    expect(t.gemini.requests.filter((request) => request.system === undefined || !request.system.includes("WhatsApp assistant"))).toHaveLength(1);
  });
});
