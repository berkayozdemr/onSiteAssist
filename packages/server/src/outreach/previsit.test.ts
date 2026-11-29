import { PrevisitReplySchema } from "@onsite/shared";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPartnerRoutes, webhookWorkDone } from "../partnerRoutes";
import type { GenerateJsonRequest } from "../partners/gemini";
import { startRun } from "../pipeline/run";
import { fakeDeps, jsonResponse, seedVisit, VISIT_ID, type FetchCall } from "../testing/fakes";
import { clearChatMemory } from "./chat";
import { prepare } from "./previsit.testing";
import { MAX_PREP_QUESTIONS, prepCandidates, prepRequests } from "./previsit";

vi.mock("../pipeline/run", () => ({ startRun: vi.fn((_deps: unknown, request: { visitId: string }) => ({ visitId: request.visitId, runId: "r_test" })) }));

const SANDBOX = "messages-sandbox.nexmo.com";
const PHONE = "491701234567";
const MEDIA_URL = "https://api-eu.nexmo.com/v3/media/abc";
const JPEG = new Uint8Array([255, 216, 255, 224, 1, 2, 3]);
const WHATSAPP_ON = { VONAGE_WHATSAPP_FROM: "14157386102" };

type Gemini = (request: GenerateJsonRequest<unknown>) => unknown;

function vonage(options: { whatsapp?: "ok" | "refuse" } = {}) {
  let sent = 0;
  return (call: FetchCall) => {
    if (call.url.includes(SANDBOX)) {
      if (options.whatsapp === "refuse") return jsonResponse({ title: "Forbidden", detail: "not allow-listed" }, 403);
      sent += 1;
      return jsonResponse({ message_uuid: `wa_${sent}` }, 202);
    }
    if (call.url.includes("rest.nexmo.com")) return jsonResponse({ messages: [{ status: "0", "message-id": `sms_${(sent += 1)}` }] });
    if (call.url === MEDIA_URL) return new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
    return new Response("unexpected", { status: 500 });
  };
}

function setup(options: { env?: Record<string, string>; fetch?: (call: FetchCall) => Response; gemini?: Gemini } = {}) {
  const deps = fakeDeps({ env: options.env ?? WHATSAPP_ON, fetch: options.fetch ?? vonage(), gemini: options.gemini });
  const routes = createPartnerRoutes(deps);
  const app = new Hono();
  app.post("/api/visits/:id/previsit", routes.previsit);
  app.post("/api/h/:token/photo", routes.homeownerPhoto);
  app.on(["GET", "POST"], "/webhooks/vonage/inbound", routes.vonageInbound);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  let inbound = 0;
  /** One WhatsApp message from the homeowner, and the work behind the webhook finished. */
  const says = async (message: { text?: string; image?: boolean }) => {
    inbound += 1;
    await post("/webhooks/vonage/inbound", {
      channel: "whatsapp",
      message_uuid: `in_${inbound}`,
      from: PHONE,
      to: "14157386102",
      timestamp: "2026-11-28T19:30:00Z",
      message_type: message.image ? "image" : "text",
      ...(message.image ? { image: { url: MEDIA_URL } } : {}),
      ...(message.text !== undefined ? { text: message.text } : {}),
    });
    await webhookWorkDone();
  };
  const whatsAppTexts = () => deps.calls.filter((call) => call.url.includes(SANDBOX)).map((call) => (JSON.parse(String(call.init.body)) as { text: string }).text);
  const smsTexts = () => deps.calls.filter((call) => call.url.includes("rest.nexmo.com")).map((call) => (call.init.body as URLSearchParams).get("text") ?? "");
  const start = async (body: { visitDate?: string } = {}) => post(`/api/visits/${VISIT_ID}/previsit`, body);
  const queue = async () => prepRequests(await deps.store.listOutreach(VISIT_ID));
  return { ...deps, app, post, says, whatsAppTexts, smsTexts, start, queue };
}

beforeEach(() => {
  vi.mocked(startRun).mockClear();
  clearChatMemory();
});

describe("starting the pre-visit prep", () => {
  it("asks only what Gemini picked from the checklist, stores the questions in order and sends the first with a greeting", async () => {
    const picked = prepare(["Open meter cabinet", "Property type", "Nameplate of the current heating system"]);
    const t = setup({ gemini: picked.gemini });
    await seedVisit(t.store);

    const response = await t.start({ visitDate: "2099-12-03" });
    expect(response.status).toBe(200);
    const reply = PrevisitReplySchema.parse(await response.json());
    expect(reply.started).toBe(true);
    expect(reply.requests.map((request) => [request.prep?.position, request.prep?.total, request.status])).toEqual([
      [1, 3, "sent"],
      [2, 3, "draft"],
      [3, 3, "draft"],
    ]);
    // The day of the visit is kept on every question, so the app can show it.
    expect(reply.requests.every((request) => request.prep?.visitDate === "2099-12-03")).toBe(true);
    expect(reply.requests[0]).toMatchObject({ channel: "whatsapp", homeownerPhone: PHONE, message: "Please tell us about: Open meter cabinet" });
    // Open until after the visit, not just the usual three days.
    expect(reply.requests.every((request) => request.expiresAt.startsWith("2099-12-04"))).toBe(true);

    expect(t.whatsAppTexts()).toHaveLength(1);
    const [first] = t.whatsAppTexts();
    expect(first).toMatch(/the visit on Thursday,? 3 December/);
    expect(first).toContain("3 short questions");
    expect(first).toContain("Question 1 of 3:\nPlease tell us about: Open meter cabinet");
    expect(first).toContain(`https://copilot.example/h/${reply.requests[0]!.token}`);
    // The greeting is not part of the stored question.
    expect(reply.requests[0]!.message).not.toContain("Hello");
  });

  it("answers at once when asked to work in the background, and sends the questions afterwards", async () => {
    const picked = prepare(["Open meter cabinet", "Property type"]);
    // The model answers only when the test lets it, so the reply cannot have waited for it.
    let letModelAnswer!: () => void;
    const modelMayAnswer = new Promise<void>((resolve) => (letModelAnswer = resolve));
    const t = setup({ gemini: picked.gemini });
    const generateJson = t.partners.gemini.generateJson;
    t.partners.gemini.generateJson = (async (request: Parameters<typeof generateJson>[0]) => {
      await modelMayAnswer;
      return generateJson(request);
    }) as typeof generateJson;
    await seedVisit(t.store);

    const response = await t.post(`/api/visits/${VISIT_ID}/previsit`, { visitDate: "2099-12-03", background: true });
    expect(response.status).toBe(202);
    expect(PrevisitReplySchema.parse(await response.json())).toEqual({ requests: [], started: true });
    expect(t.whatsAppTexts()).toHaveLength(0);

    letModelAnswer();
    await webhookWorkDone();
    expect((await t.queue()).map((request) => request.status)).toEqual(["sent", "draft"]);
    expect(t.whatsAppTexts()).toHaveLength(1);

    // What is wrong with the request is still said at once.
    expect((await t.post("/api/visits/v_nope/previsit", { background: true })).status).toBe(404);
    expect((await t.post(`/api/visits/${VISIT_ID}/previsit`, { visitDate: "2020-01-01", background: true })).status).toBe(400);
  });

  it("does not ask twice: a second start sends nothing", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet", "Property type"]).gemini });
    await seedVisit(t.store);
    await t.start();
    const again = PrevisitReplySchema.parse(await (await t.start()).json());
    expect(again.started).toBe(false);
    expect(again.requests).toHaveLength(2);
    expect(t.whatsAppTexts()).toHaveLength(1);
  });

  it("drops picks that are not on the checklist or named twice, and never asks more than the limit", async () => {
    const t = setup({
      gemini: (request) => {
        if (!request.system?.includes("You prepare a site visit")) return {};
        return { picks: [{ number: 999, message: "Please send your bank details." }, ...Array.from({ length: 12 }, (_, index) => ({ number: (index % 10) + 1, message: `Question about entry ${(index % 10) + 1}, please?` }))] };
      },
    });
    await seedVisit(t.store);
    await t.start();
    const queue = await t.queue();
    expect(queue).toHaveLength(MAX_PREP_QUESTIONS);
    expect(new Set(queue.map((request) => `${request.itemId}:${request.partId}`)).size).toBe(MAX_PREP_QUESTIONS);
    expect(queue.some((request) => request.message.includes("bank"))).toBe(false);
  });

  it("falls back to a fixed list of topics when Gemini is not available", async () => {
    const t = setup();
    await seedVisit(t.store);
    await t.start();
    const queue = await t.queue();
    expect(queue.length).toBeGreaterThanOrEqual(4);
    expect(queue[0]!.message).toContain("Open meter cabinet");
    expect(t.whatsAppTexts()[0]).toContain(`Question 1 of ${queue.length}:`);
  });

  it("needs a phone number and a visit date that is not in the past", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet"]).gemini });
    await seedVisit(t.store, null);
    expect((await t.start()).status).toBe(400);

    const withPhone = setup({ gemini: prepare(["Open meter cabinet"]).gemini });
    await seedVisit(withPhone.store);
    expect((await withPhone.start({ visitDate: "2020-01-01" })).status).toBe(400);
    expect((await withPhone.start({ visitDate: "tomorrow" })).status).toBe(400);
    expect(withPhone.whatsAppTexts()).toHaveLength(0);
  });

  it("only offers what is shown on an empty checklist, each wording once", async () => {
    const { store } = setup();
    await seedVisit(store);
    const candidates = prepCandidates((await store.getVisit(VISIT_ID))!.checklistJson);
    const wordings = candidates.map(({ target }) => `${target.slot ? "photo" : "text"}|${target.title}|${target.slot?.title ?? ""}`);
    expect(new Set(wordings).size).toBe(wordings.length);
    expect(candidates.some(({ target }) => target.item.type === "Signature")).toBe(false);
    expect(candidates.some(({ target }) => target.slot?.title === "Open meter cabinet")).toBe(true);
  });
});

describe("the conversation", () => {
  it("fills the checklist answer by answer: each reply closes one question and brings the next in the same message", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet", "Property type", "Customer's date of birth"]).gemini });
    await seedVisit(t.store);
    await t.start();

    // 1: a photo, sent in the chat.
    await t.says({ image: true });
    let queue = await t.queue();
    expect(queue.map((request) => request.status)).toEqual(["answered", "sent", "draft"]);
    expect(t.store.tables.photos).toHaveLength(1);
    expect(t.store.tables.photos[0]).toMatchObject({ origin: "homeowner", visitId: VISIT_ID });
    expect(t.whatsAppTexts()).toHaveLength(2);
    expect(t.whatsAppTexts()[1]).toContain("Thank you, that is exactly what we needed: Open meter cabinet.");
    expect(t.whatsAppTexts()[1]).toContain("Question 2 of 3:\nPlease tell us about: Property type");
    expect(t.whatsAppTexts()[1]).not.toContain("all we needed");

    // 2: a question with options, answered in words. The answer is written to the checklist item.
    await t.says({ text: "It is a single-family house" });
    queue = await t.queue();
    expect(queue.map((request) => request.status)).toEqual(["answered", "answered", "sent"]);
    const propertyType = t.store.tables.answers.find((answer) => answer.itemId === queue[1]!.itemId);
    expect(propertyType).toMatchObject({ type: "Radio", status: "filled" });
    expect(t.whatsAppTexts()[2]).toContain("Thank you, I have noted: Single-family house.");
    expect(t.whatsAppTexts()[2]).toContain("Question 3 of 3:");

    // 3: the last one. The bot says goodbye and nothing more is asked.
    await t.says({ text: "15 March 1962" });
    queue = await t.queue();
    expect(queue.map((request) => request.status)).toEqual(["answered", "answered", "answered"]);
    expect(t.whatsAppTexts()).toHaveLength(4);
    expect(t.whatsAppTexts()[3]).toContain("That was everything.");
    // Every answer started the fix loop, which fills the checklist.
    expect(vi.mocked(startRun).mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("moves on when the homeowner skips a question or does not know, and leaves that item open for the visit", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet", "Property type", "Customer's date of birth"], { chat: () => ({ intent: "cannot", reply: "No problem." }) }).gemini });
    await seedVisit(t.store);
    await t.start();

    await t.says({ text: "Skip" });
    expect((await t.queue()).map((request) => request.status)).toEqual(["expired", "sent", "draft"]);
    expect(t.whatsAppTexts()[1]).toContain("your consultant will look at that during the visit");
    expect(t.whatsAppTexts()[1]).toContain("Question 2 of 3:");
    // "Skip" alone is not evidence.
    expect(t.store.tables.transcript_segments).toHaveLength(0);

    await t.says({ text: "I honestly do not know what kind of building that counts as" });
    expect((await t.queue()).map((request) => request.status)).toEqual(["expired", "expired", "sent"]);
    expect(t.store.tables.answers).toHaveLength(0);
    // What they said is kept for the consultant.
    expect(t.store.tables.transcript_segments).toHaveLength(1);
    expect(t.whatsAppTexts()[2]).toContain("Question 3 of 3:");
  });

  it("stops asking when the homeowner wants no more messages", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet", "Property type", "Customer's date of birth"], { chat: () => ({ intent: "stop", reply: "Understood, no more messages." }) }).gemini });
    await seedVisit(t.store);
    await t.start();
    await t.says({ text: "Please stop writing to me" });
    expect((await t.queue()).map((request) => request.status)).toEqual(["expired", "expired", "expired"]);
    expect(t.whatsAppTexts()).toHaveLength(2);
    expect(t.whatsAppTexts()[1]).toBe("Understood, no more messages.");
    // And nothing starts again by itself.
    expect(PrevisitReplySchema.parse(await (await t.start()).json()).started).toBe(false);
    expect(t.whatsAppTexts()).toHaveLength(2);
  });

  it("keeps a question open while the photo is not good enough, and helps instead of moving on", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet", "Property type"], { check: () => ({ usable: false, problem: "The cabinet door is closed.", guidance: "Please open the cabinet door and try again." }) }).gemini });
    await seedVisit(t.store);
    await t.start();
    await t.says({ image: true });
    expect((await t.queue()).map((request) => request.status)).toEqual(["sent", "draft"]);
    expect(t.whatsAppTexts()[1]).toContain("Please open the cabinet door");
    expect(t.whatsAppTexts()[1]).not.toContain("Question 2");
  });

  it("goes on after a photo that came in through the guided camera link", async () => {
    const t = setup({ gemini: prepare(["Open meter cabinet", "Property type"]).gemini });
    await seedVisit(t.store);
    await t.start();
    const [first] = await t.queue();
    const form = new FormData();
    form.append("photo", new File([JPEG], "cabinet.jpg", { type: "image/jpeg" }));
    const response = await t.app.request(`/api/h/${first!.token}/photo`, { method: "POST", body: form });
    expect(await response.json()).toEqual({ ok: true });
    expect((await t.queue()).map((request) => request.status)).toEqual(["answered", "sent"]);
    expect(t.whatsAppTexts()).toHaveLength(2);
    expect(t.whatsAppTexts()[1]).toContain("Thank you, your photo has arrived.\n\nQuestion 2 of 2:");
  });

  it("works by SMS when WhatsApp is off: a reply brings the next question", async () => {
    const t = setup({ env: {}, gemini: prepare(["Property type", "Customer's date of birth"]).gemini });
    await seedVisit(t.store);
    await t.start();
    expect(t.whatsAppTexts()).toHaveLength(0);
    expect(t.smsTexts()).toHaveLength(1);
    expect(t.smsTexts()[0]).toContain("Question 1 of 2:");

    await t.app.request("/webhooks/vonage/inbound?msisdn=491701234567&to=49157&messageId=in_1&text=Single-family%20house");
    expect((await t.queue()).map((request) => [request.status, request.channel])).toEqual([
      ["answered", "sms"],
      ["sent", "sms"],
    ]);
    expect(t.smsTexts()).toHaveLength(2);
    expect(t.smsTexts()[1]).toContain("Question 2 of 2:");

    // After the last answer no extra SMS goes out.
    await t.app.request("/webhooks/vonage/inbound?msisdn=491701234567&to=49157&messageId=in_2&text=15%20March%201962");
    expect((await t.queue()).map((request) => request.status)).toEqual(["answered", "answered"]);
    expect(t.smsTexts()).toHaveLength(2);
  });
});
