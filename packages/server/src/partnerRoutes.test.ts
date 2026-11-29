import { HomeownerRequestViewSchema, NameplateCheckSchema, OutreachReplySchema, VoiceNoteReplySchema, type Fact } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { demoMessages, createPartnerRoutes } from "./partnerRoutes";
import { houseStyle, styleOf } from "./prompts/house-style";
import { startRun } from "./pipeline/run";
import { fakeDeps, jsonResponse, seedVisit, VISIT_ID, wavOfSeconds, type FetchCall } from "./testing/fakes";
import { clearSpeechCache } from "./voice/speech";
import { clearRuleSourceMemory } from "./weblookup/ruleSources";

// The pipeline has its own tests. Here it is enough to see which fix run each piece of evidence asks for.
vi.mock("./pipeline/run", () => ({ startRun: vi.fn((_deps: unknown, request: { visitId: string }) => ({ visitId: request.visitId, runId: "r_test" })) }));
const runRequests = () => vi.mocked(startRun).mock.calls.map(([, request]) => request);

type Options = Parameters<typeof fakeDeps>[0];

/** The partner routes on a bare app, wired like index.ts. */
function setup(options: Options = {}) {
  const deps = fakeDeps(options);
  const routes = createPartnerRoutes(deps);
  const app = new Hono();
  app.post("/api/visits/:id/outreach", routes.outreach);
  app.get("/api/h/:token", routes.homeownerView);
  app.post("/api/h/:token/photo", routes.homeownerPhoto);
  app.post("/api/h/:token/answer", routes.homeownerAnswer);
  app.on(["GET", "POST"], "/webhooks/vonage/inbound", routes.vonageInbound);
  app.on(["GET", "POST"], "/webhooks/vonage/status", routes.vonageStatus);
  app.post("/api/visits/:id/voice-notes", routes.voiceNote);
  app.get("/api/camera/speech", routes.cameraSpeech);
  app.get("/api/rule-sources", routes.ruleSources);
  app.post("/api/visits/:id/nameplate-check", routes.nameplateCheck);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ...deps, app, post };
}

const vonageAccepts = (call: FetchCall) =>
  call.url.includes("rest.nexmo.com") ? jsonResponse({ messages: [{ status: "0", "message-id": "vonage_1" }] }) : new Response("unexpected", { status: 500 });

const smsText = (calls: FetchCall[]) => (calls.find((call) => call.url.includes("rest.nexmo.com"))?.init.body as URLSearchParams).get("text") ?? "";

beforeEach(() => {
  vi.mocked(startRun).mockClear();
  clearSpeechCache();
  clearRuleSourceMemory();
});

describe("homeowner loop", () => {
  it("drafts without sending, then sends the edited text on an explicit send", async () => {
    const t = setup({ fetch: vonageAccepts, gemini: () => ({ message: "Could you tell us the date of birth of the contract holder? You can simply reply to this SMS." }) });
    const { freetextItem } = await seedVisit(t.store);

    const drafted = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id })).json());
    expect(drafted.request.status).toBe("draft");
    expect(drafted.request.message).toContain("date of birth");
    expect(drafted.uploadUrl).toBe(`https://copilot.example/h/${drafted.request.token}`);
    expect(t.calls).toHaveLength(0);
    // A draft's link does not work yet.
    expect((await t.app.request(`/api/h/${drafted.request.token}`)).status).toBe(410);

    const sent = OutreachReplySchema.parse(
      await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true, message: "When was the contract holder born?" })).json(),
    );
    expect(sent.request).toMatchObject({ status: "sent", vonageMessageId: "vonage_1", homeownerPhone: "491701234567" });
    // A question carries no link: it is answered by replying. Only a photo request gets the camera link.
    expect(smsText(t.calls)).toBe("When was the contract holder born?");

    // A second tap does not text the homeowner again.
    expect((await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true })).status).toBe(409);
    expect(t.calls).toHaveLength(1);
  });

  it("sends one request to another number than the visit's, and replies from it belong to the request", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { imageItem, slot } = await seedVisit(t.store);
    const drafted = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: imageItem.id, partId: slot.id })).json());

    expect((await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true, phone: "not a number" })).status).toBe(400);
    expect(t.calls).toHaveLength(0);

    const sent = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true, phone: "+49 151 0000000" })).json());
    expect(sent.request).toMatchObject({ status: "sent", homeownerPhone: "491510000000" });
    expect((t.calls.find((call) => call.url.includes("rest.nexmo.com"))?.init.body as URLSearchParams).get("to")).toBe("491510000000");
    expect(smsText(t.calls)).toContain(`https://copilot.example/h/${drafted.request.token}`);
  });

  it("opens the link without sending a message, and the request can still be sent afterwards", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { imageItem, slot } = await seedVisit(t.store);
    const drafted = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: imageItem.id, partId: slot.id })).json());
    expect((await t.app.request(`/api/h/${drafted.request.token}`)).status).toBe(410);

    const opened = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, open: true })).json());
    expect(opened.request).toMatchObject({ status: "sent", channel: null });
    expect(t.calls).toHaveLength(0);
    expect((await t.app.request(`/api/h/${drafted.request.token}`)).status).toBe(200);
    // Opening twice changes nothing.
    expect((await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, open: true })).status).toBe(200);

    const sent = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true })).json());
    expect(sent.request).toMatchObject({ status: "sent", channel: "sms", vonageMessageId: "vonage_1" });
    // Once it went out as a message, a second send is refused as before.
    expect((await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true })).status).toBe(409);
  });

  it("caps the messages of a day in demo mode, and never counts outside it", async () => {
    demoMessages.reset();
    const at = () => Date.parse("2026-11-29T10:00:00Z");
    const demo = { demoMode: true, demoMessagesPerDay: 2 };
    demoMessages.count(demo, at);
    demoMessages.count(demo, at);
    expect(() => demoMessages.count(demo, at)).toThrow(/for today/);
    // A new day starts a new count.
    expect(() => demoMessages.count(demo, () => Date.parse("2026-11-30T00:00:01Z"))).not.toThrow();
    demoMessages.reset();
    for (let i = 0; i < 5; i += 1) demoMessages.count({ demoMode: false, demoMessagesPerDay: 2 }, at);
  });

  it("falls back to a fixed text when Gemini is not available", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { imageItem, slot } = await seedVisit(t.store);
    const drafted = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: imageItem.id, partId: slot.id })).json());
    expect(drafted.request.message).toContain(slot.title);
  });

  it("uses the company name, the tone and the house rule from the settings", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { imageItem, slot } = await seedVisit(t.store);
    Object.assign(t.config.company, { name: "Sonnendach GmbH" });
    Object.assign(t.config.outreach, { tone: "formal", note: "Always say Sie." });
    const drafted = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: imageItem.id, partId: slot.id })).json());
    expect(drafted.request.message).toContain("this is Sonnendach GmbH");
    expect(houseStyle(styleOf(t.config))).toContain('"Sonnendach GmbH"');
    expect(houseStyle(styleOf(t.config))).toContain("Always say Sie.");
    // With nothing set, the prompts are exactly as they were tested.
    expect(houseStyle({ company: null, tone: "friendly", note: null })).toBe("");

    const sent = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true })).json());
    const view = HomeownerRequestViewSchema.parse(await (await t.app.request(`/api/h/${sent.request.token}`)).json());
    expect(view.company).toBe("Sonnendach GmbH");
  });

  it("sends nothing by SMS when the settings say WhatsApp only", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { freetextItem } = await seedVisit(t.store);
    t.config.outreach.channel = "whatsapp";
    const drafted = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id })).json());
    const refused = await t.post(`/api/visits/${VISIT_ID}/outreach`, { requestId: drafted.request.requestId, send: true });
    expect(refused.status).toBe(502);
    expect(t.calls).toHaveLength(0);
  });

  it("turns an SMS reply into a transcript segment and a homeowner fact, and closes the request", async () => {
    const t = setup({
      fetch: vonageAccepts,
      gemini: (request) =>
        request.step === "outreach" && request.prompt.includes("Message from the homeowner")
          ? {
              facts: [
                { key: "customer_date_of_birth", value: "1962-03-15", quote: "15 March 1962", certainty: "measured", confidence: 0.95 },
                { key: "not_a_key", value: "x", quote: "15 March 1962", certainty: "stated", confidence: 1 },
                { key: "heating_fuel", value: "gas", quote: "we heat with gas", certainty: "stated", confidence: 1 },
              ],
            }
          : { message: "When was the contract holder born? Simply reply to this SMS." },
    });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id, send: true })).json());

    const inbound = await t.app.request("/webhooks/vonage/inbound", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ msisdn: "491701234567", to: "4915700000000", messageId: "in_1", text: "It's 15 March 1962", type: "text" }),
    });
    expect(inbound.status).toBe(200);

    expect(await t.store.listSegments(VISIT_ID)).toEqual([
      { visitId: VISIT_ID, segmentIndex: 0, speaker: "Homeowner", speakerRole: "homeowner", text: "It's 15 March 1962", timeSeconds: null, origin: "sms" },
    ]);
    // Unknown keys and quotes that are not in the reply are dropped. A homeowner never counts as "measured".
    const facts = await t.store.listFacts(VISIT_ID);
    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({
      key: "customer_date_of_birth",
      value: "1962-03-15",
      source: { type: "transcript", segmentIndex: 0, quote: "15 March 1962", speakerRole: "homeowner", certainty: "stated", origin: "sms" },
    });
    expect((await t.store.findOutreach({ requestId: request.requestId }))[0]?.status).toBe("answered");
    // One-time: the link is dead and a second SMS matches nothing.
    expect((await t.app.request(`/api/h/${request.token}`)).status).toBe(410);
    await t.app.request("/webhooks/vonage/inbound?msisdn=491701234567&messageId=in_2&text=again");
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(1);
  });

  it("keeps the reply as a segment even when no facts can be taken", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { freetextItem } = await seedVisit(t.store);
    await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id, send: true });
    // Vonage may also call with GET and a query string.
    const inbound = await t.app.request("/webhooks/vonage/inbound?msisdn=491701234567&to=49157&messageId=in_1&text=1962");
    expect(inbound.status).toBe(200);
    expect((await t.store.listSegments(VISIT_ID))[0]?.text).toBe("1962");
    expect(await t.store.listFacts(VISIT_ID)).toEqual([]);
  });

  describe("a reply about an item", () => {
    const radioItem = () => {
      const item = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items).find((candidate) => candidate.type === "Radio" && candidate.parts.length >= 2);
      if (item?.type !== "Radio") throw new Error("The example checklist has no Radio item.");
      return item;
    };
    const isAnswerPrompt = (request: { prompt: string }) => request.prompt.includes("Heard:");
    const answerOf = async (t: ReturnType<typeof setup>, itemId: string) => (await t.store.latestAnswers(VISIT_ID)).find((answer) => answer.itemId === itemId);
    /** A sent request for the item, with a model that picks the second option and finds no fact. */
    const asked = async (item: ReturnType<typeof radioItem>, answer: unknown = { answered: true, options: [2], text: "" }) => {
      const t = setup({
        fetch: vonageAccepts,
        gemini: (request) => (isAnswerPrompt(request) ? answer : request.prompt.includes("Message from the homeowner") ? { facts: [] } : { message: "Which one is it? Simply reply to this SMS." }),
      });
      await seedVisit(t.store);
      const { request } = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: item.id, send: true })).json());
      vi.mocked(startRun).mockClear();
      return { t, request };
    };
    const sms = (t: ReturnType<typeof setup>, text: string) => t.post("/webhooks/vonage/inbound", { msisdn: "491701234567", to: "4915700000000", messageId: "in_1", text, type: "text" });

    it("selects the option an SMS reply names, even when the reply gives no fact", async () => {
      const item = radioItem();
      const second = item.parts[1]!;
      const { t, request } = await asked(item);
      expect((await sms(t, "the second one")).status).toBe(200);

      expect(await answerOf(t, item.id)).toMatchObject({
        type: "Radio",
        value: { partId: second.id, text: second.text },
        status: "filled",
        source: "human",
        note: 'Answered by the homeowner by SMS: "the second one"',
      });
      // The model was told the words are the homeowner's, and saw the numbered options.
      const prompt = t.gemini.requests.find(isAnswerPrompt)?.prompt ?? "";
      expect(prompt).toContain("The homeowner wrote them");
      expect(prompt).toContain(`2. ${second.text}`);
      expect((await t.store.findOutreach({ requestId: request.requestId }))[0]?.status).toBe("answered");
      expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "human_edit", itemId: item.id } }]);
    });

    it("selects the option for an answer typed on the upload page", async () => {
      const item = radioItem();
      const second = item.parts[1]!;
      const { t, request } = await asked(item);
      expect((await t.post(`/api/h/${request.token}/answer`, { text: "the second one" })).status).toBe(200);
      expect(await answerOf(t, item.id)).toMatchObject({
        value: { partId: second.id, text: second.text },
        source: "human",
        note: 'Answered by the homeowner by the upload page: "the second one"',
      });
    });

    it("never replaces an answer the consultant set in the meantime", async () => {
      const item = radioItem();
      const first = item.parts[0]!;
      const { t } = await asked(item);
      await t.store.insert("answers", [
        { visitId: VISIT_ID, itemId: item.id, version: 2, type: "Radio", value: { partId: first.id, text: first.text }, status: "filled", confidence: 1, evidenceFactIds: [], source: "human", note: null, runId: null, createdAt: "2026-11-28T16:00:00.000Z" },
      ]);
      await sms(t, "the second one");
      expect(await answerOf(t, item.id)).toMatchObject({ version: 2, value: { partId: first.id } });
      // The reply is still kept as evidence, and the run reads it.
      expect(await t.store.listSegments(VISIT_ID)).toHaveLength(1);
      expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_text", segmentIndexes: [0] } }]);
    });

    it("changes nothing when the reply does not answer the question", async () => {
      const item = radioItem();
      const { t } = await asked(item, { answered: false, options: [], text: "" });
      await sms(t, "I will check tonight");
      expect(await answerOf(t, item.id)).toBeUndefined();
      expect(await t.store.listSegments(VISIT_ID)).toHaveLength(1);
    });
  });

  it("serves the upload page its question and stores the homeowner's photo for the slot", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { imageItem, slot } = await seedVisit(t.store);
    const { request } = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: imageItem.id, partId: slot.id, send: true })).json());

    const view = HomeownerRequestViewSchema.parse(await (await t.app.request(`/api/h/${request.token}`)).json());
    expect(view).toMatchObject({ kind: "photo", slotTitle: slot.title, question: request.message });

    const text = new FormData();
    text.set("photo", new File(["not a photo"], "note.txt", { type: "text/plain" }));
    expect((await t.app.request(`/api/h/${request.token}/photo`, { method: "POST", body: text })).status).toBe(415);

    const form = new FormData();
    form.set("photo", new File([new Uint8Array([255, 216, 255, 224])], "box.jpg", { type: "image/jpeg" }));
    expect((await t.app.request(`/api/h/${request.token}/photo`, { method: "POST", body: form })).status).toBe(200);

    const [photo] = await t.store.listPhotos(VISIT_ID);
    expect(photo).toMatchObject({ origin: "homeowner", mimeType: "image/jpeg", fileName: "box.jpg", category: null });
    expect((await t.partners.storage.get(photo!.filePath)).data).toEqual(new Uint8Array([255, 216, 255, 224]));
    expect(runRequests()).toEqual([
      { scope: "partial", visitId: VISIT_ID, trigger: { type: "new_photo", photoId: photo!.photoId, itemId: imageItem.id, partId: slot.id } },
    ]);
    expect((await t.store.findOutreach({ requestId: request.requestId }))[0]?.status).toBe("answered");
    expect((await t.app.request(`/api/h/${request.token}/photo`, { method: "POST", body: form })).status).toBe(410);
  });

  it("follows the delivery receipt and never reopens an answered request", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { freetextItem } = await seedVisit(t.store);
    const { request } = OutreachReplySchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id, send: true })).json());
    const status = (value: string) =>
      t.app.request("/webhooks/vonage/status", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ msisdn: "491701234567", messageId: "vonage_1", status: value, "err-code": "0" }),
      });
    const current = async () => (await t.store.findOutreach({ requestId: request.requestId }))[0]?.status;

    expect((await status("delivered")).status).toBe(200);
    expect(await current()).toBe("delivered");
    await t.post(`/api/h/${request.token}/answer`, { text: "1962" });
    expect(await current()).toBe("answered");
    await status("failed");
    expect(await current()).toBe("answered");
  });

  it("records a failed send, reports why, and rejects expired links and unknown visits", async () => {
    const t = setup({ fetch: () => jsonResponse({ messages: [{ status: "29", "error-text": "Non White-listed Destination" }] }) });
    const { freetextItem } = await seedVisit(t.store);
    const failed = await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id, send: true });
    expect(failed.status).toBe(502);
    expect(((await failed.json()) as { message: string }).message).toContain("Non White-listed Destination");
    const [request] = await t.store.listOutreach(VISIT_ID);
    expect(request?.status).toBe("failed");

    await t.store.insert("outreach", [{ ...request!, status: "sent", expiresAt: "2026-01-01T00:00:00.000Z" }]);
    expect((await t.app.request(`/api/h/${request!.token}`)).status).toBe(410);
    expect((await t.post("/api/visits/v_missing/outreach", { itemId: freetextItem.id })).status).toBe(404);
    expect((await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: "nope" })).status).toBe(404);
  });

  it("does not send when the visit has no phone number", async () => {
    const t = setup({ fetch: vonageAccepts });
    const { freetextItem } = await seedVisit(t.store, null);
    expect((await t.post(`/api/visits/${VISIT_ID}/outreach`, { itemId: freetextItem.id, send: true })).status).toBe(400);
    expect(t.calls).toHaveLength(0);
  });

  it("rejects webhooks with a wrong signature when a secret is set", async () => {
    const t = setup({ env: { VONAGE_SIGNATURE_SECRET: "s3cret" } });
    const inbound = await t.app.request("/webhooks/vonage/inbound?msisdn=491701234567&messageId=in_1&text=hi&sig=00000000000000000000000000000000");
    expect(inbound.status).toBe(401);
  });
});

describe("voice", () => {
  const speech = (text: string) => (call: FetchCall) =>
    call.url.includes("/post/speech/asr") ? new Response(JSON.stringify({ type: "text", text }) + "\n") : new Response(new Uint8Array([1, 2, 3, 4]));
  const note = (type = "audio/wav", itemId?: string) => {
    const form = new FormData();
    form.set("audio", new File([wavOfSeconds(1)], "note.wav", { type }));
    if (itemId) form.set("itemId", itemId);
    return { method: "POST", body: form };
  };

  it("turns a voice note into a consultant fact with the measured value", async () => {
    const t = setup({
      fetch: speech("Door is 71 wide, beam at 1.85."),
      gemini: () => ({
        facts: [
          { key: "narrowest_passage_width_cm", value: "71", quote: "Door is 71 wide", certainty: "measured", confidence: 0.9 },
          { key: "lowest_passage_height_cm", value: "one eighty five", quote: "beam at 1.85", certainty: "measured", confidence: 0.9 },
        ],
      }),
    });
    const { freetextItem } = await seedVisit(t.store);
    const response = await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/wav", freetextItem.id));
    const reply = VoiceNoteReplySchema.parse(await response.json());

    expect(reply.text).toBe("Door is 71 wide, beam at 1.85.");
    // The badly written number is dropped. The fix run is asked to read the new segment.
    expect(reply.facts.map((fact: Fact) => `${fact.key}=${fact.value}`)).toEqual(["narrowest_passage_width_cm=71"]);
    expect(reply.facts[0]?.source).toMatchObject({ type: "transcript", speakerRole: "consultant", certainty: "measured", origin: "voice_note" });
    expect(reply.runStarted).toBe(true);
    expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_text", segmentIndexes: [0] } }]);
    expect((await t.store.listSegments(VISIT_ID))[0]).toMatchObject({ speakerRole: "consultant", origin: "voice_note" });
    expect(t.gemini.requests[0]?.prompt).toContain(freetextItem.title);
  });

  it("lets a voice note replace what was said in the meeting, but never a photo fact", async () => {
    const t = setup({
      fetch: speech("I measured it, the door is 71 wide."),
      gemini: () => ({ facts: [{ key: "narrowest_passage_width_cm", value: "71", quote: "the door is 71 wide", certainty: "measured", confidence: 0.9 }] }),
    });
    await seedVisit(t.store);
    const earlier = { visitId: VISIT_ID, key: "narrowest_passage_width_cm", confidence: 0.6, supersedes: null, createdAt: "2026-11-28T16:00:00.000Z" } as const;
    await t.store.insert("transcript_segments", [{ visitId: VISIT_ID, segmentIndex: 0, speaker: "Speaker 2", speakerRole: "homeowner", text: "About 80 I think.", timeSeconds: 12, origin: "meeting" }]);
    await t.store.insert("facts", [
      { ...earlier, factId: "f_said", value: "80", source: { type: "transcript", segmentIndex: 0, quote: "About 80", speakerRole: "homeowner", certainty: "guessed", origin: "meeting" } },
      { ...earlier, factId: "f_photo", value: "75", source: { type: "photo", photoId: "p_1" } },
    ]);
    const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note())).json());
    expect(reply.segmentIndex).toBe(1);
    expect(reply.facts[0]).toMatchObject({ value: "71", supersedes: "f_said" });
  });

  describe("spoken on an item", () => {
    const radioItem = () => {
      const item = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items).find((candidate) => candidate.type === "Radio" && candidate.parts.length >= 2);
      if (item?.type !== "Radio") throw new Error("The example checklist has no Radio item.");
      return item;
    };
    const isAnswerPrompt = (request: { prompt: string }) => request.prompt.includes("Heard:");
    const answerOf = async (t: ReturnType<typeof setup>, itemId: string) => (await t.store.latestAnswers(VISIT_ID)).find((answer) => answer.itemId === itemId);

    it("selects the radio option the consultant said, even when the note gives no fact", async () => {
      const item = radioItem();
      const second = item.parts[1]!;
      const t = setup({
        fetch: speech("uh the second one I think"),
        // No fact key fits this item, which is exactly the case that used to change nothing.
        gemini: (request) => (isAnswerPrompt(request) ? { answered: true, options: [2], text: "" } : { facts: [] }),
      });
      await seedVisit(t.store);
      const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/wav", item.id))).json());

      expect(reply.applied).toEqual({ itemId: item.id, answer: second.text });
      expect(await answerOf(t, item.id)).toMatchObject({
        type: "Radio",
        value: { partId: second.id, text: second.text },
        status: "filled",
        source: "human",
        version: 1,
        note: 'Spoken by the consultant: "uh the second one I think"',
      });
      // The model saw the item and its numbered options.
      const prompt = t.gemini.requests.find(isAnswerPrompt)?.prompt ?? "";
      expect(prompt).toContain(item.title);
      expect(prompt).toContain(`2. ${second.text}`);
      // No new facts, so the run only refreshes flags and visibility for the spoken answer.
      expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "human_edit", itemId: item.id } }]);
    });

    it("selects the option by its own wording when Gemini is not available", async () => {
      const item = radioItem();
      const first = item.parts[0]!;
      const t = setup({ fetch: speech(`it is ${first.text.toLowerCase()}`) });
      await seedVisit(t.store);
      const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/wav", item.id))).json());
      expect(reply.applied).toEqual({ itemId: item.id, answer: first.text });
      expect((await answerOf(t, item.id))?.value).toEqual({ partId: first.id, text: first.text });
    });

    it("writes a new version over an earlier answer and keeps the note's facts as evidence", async () => {
      const item = radioItem();
      const t = setup({
        fetch: speech("door is 71 wide so the first option"),
        gemini: (request) =>
          isAnswerPrompt(request)
            ? { answered: true, options: [1], text: "" }
            : { facts: [{ key: "narrowest_passage_width_cm", value: "71", quote: "door is 71 wide", certainty: "measured", confidence: 0.9 }] },
      });
      await seedVisit(t.store);
      await t.store.insert("answers", [
        { visitId: VISIT_ID, itemId: item.id, version: 3, type: "Radio", value: null, status: "missing", confidence: 0, evidenceFactIds: [], source: "ai", note: null, runId: "r_1", createdAt: "2026-11-28T16:00:00.000Z" },
      ]);
      const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/wav", item.id))).json());
      expect(await answerOf(t, item.id)).toMatchObject({ version: 4, source: "human", status: "filled", evidenceFactIds: [reply.facts[0]!.factId] });
      // With new facts the run reads the new segment, so other items the facts touch are filled too.
      expect(runRequests()).toEqual([{ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_text", segmentIndexes: [0] } }]);
    });

    it("changes nothing when the words do not answer the item, or name an option that does not exist", async () => {
      const item = radioItem();
      for (const answer of [{ answered: false, options: [], text: "" }, { answered: true, options: [99], text: "" }, { answered: true, options: [1, 2], text: "" }]) {
        const t = setup({ fetch: speech("hang on let me check"), gemini: (request) => (isAnswerPrompt(request) ? answer : { facts: [] }) });
        await seedVisit(t.store);
        const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/wav", item.id))).json());
        expect(reply.applied).toBeNull();
        expect(await answerOf(t, item.id)).toBeUndefined();
        expect(await t.store.listSegments(VISIT_ID)).toHaveLength(1);
      }
    });

    it("sets the text of a freetext item, cleaned up by the model", async () => {
      const t = setup({
        fetch: speech("born fifteenth of march nineteen sixty two"),
        gemini: (request) => (isAnswerPrompt(request) ? { answered: true, options: [], text: "15 March 1962" } : { facts: [] }),
      });
      const { freetextItem } = await seedVisit(t.store);
      const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/wav", freetextItem.id))).json());
      expect(reply.applied).toEqual({ itemId: freetextItem.id, answer: "15 March 1962" });
      expect(await answerOf(t, freetextItem.id)).toMatchObject({ type: "Freetext", value: { text: "15 March 1962" }, source: "human" });
    });
  });

  it("refuses formats Gradium cannot read and recordings without speech", async () => {
    const t = setup({ fetch: speech("") });
    await seedVisit(t.store);
    expect((await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note("audio/webm"))).status).toBe(415);
    expect((await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note())).status).toBe(422);
    expect(await t.store.listSegments(VISIT_ID)).toEqual([]);
    expect(runRequests()).toEqual([]);
  });

  it("keeps the note when a run for the visit is already going", async () => {
    vi.mocked(startRun).mockImplementationOnce(() => {
      throw new Error("A run for this visit is in progress.");
    });
    const t = setup({ fetch: speech("Door is 71 wide.") });
    await seedVisit(t.store);
    const reply = VoiceNoteReplySchema.parse(await (await t.app.request(`/api/visits/${VISIT_ID}/voice-notes`, note())).json());
    expect(reply.runStarted).toBe(false);
    expect(await t.store.listSegments(VISIT_ID)).toHaveLength(1);
  });

  it("speaks a camera hint as WAV and asks Gradium only once per sentence", async () => {
    const t = setup({ fetch: speech("") });
    const first = await t.app.request("/api/camera/speech?hint=open_cover");
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("audio/wav");
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    await t.app.request("/api/camera/speech?text=Open%20the%20cover.");
    expect(t.calls).toHaveLength(1);
    expect(JSON.parse(String(t.calls[0]?.init.body)).text).toBe("Open the cover.");
    expect((await t.app.request("/api/camera/speech?hint=nonsense")).status).toBe(400);
  });

  it("answers 503 when Gradium has no key, so the camera stays silent", async () => {
    const t = setup({ env: { GRADIUM_API_KEY: "" } });
    expect((await t.app.request("/api/camera/speech?hint=ok")).status).toBe(503);
  });
});

describe("web lookups", () => {
  const fact = (key: Fact["key"], value: string, source: Fact["source"], factId: string): Fact => ({
    factId,
    visitId: VISIT_ID,
    key,
    value,
    confidence: 0.9,
    source,
    supersedes: null,
    createdAt: "2026-11-28T16:00:00.000Z",
  });
  const nameplate = [
    fact("heating_brand", "Viessmann", { type: "photo", photoId: "p_1" }, "f_1"),
    fact("heating_model", "Vitola 200", { type: "photo", photoId: "p_1" }, "f_2"),
  ];
  const said = (value: string) =>
    fact("heating_fuel", value, { type: "transcript", segmentIndex: 3, quote: "we heat with it", speakerRole: "homeowner", certainty: "stated", origin: "meeting" }, "f_3");
  const oilResults = () =>
    jsonResponse({
      results: [
        { title: "Viessmann Vitola 200 Öl-Heizkessel Datenblatt", url: "https://example.com/vitola-200.pdf", content: "Niedertemperatur Ölkessel", score: 0.9 },
        { title: "Vitola 200", url: "https://example.com/shop", content: "Der Vitola 200 ist ein Heizöl Kessel mit 18 bis 63 kW.", score: 0.8 },
        { title: "Gasbrennwert Therme anderer Hersteller", url: "https://example.com/other", content: "Gastherme", score: 0.5 },
      ],
    });
  const check = async (t: ReturnType<typeof setup>) => NameplateCheckSchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/nameplate-check`, {})).json());

  it("stores a web fact that contradicts what the homeowner said, and searches only once", async () => {
    const t = setup({ fetch: oilResults });
    await seedVisit(t.store);
    await t.store.insert("facts", [...nameplate, said("gas")]);

    const result = await check(t);
    expect(result).toMatchObject({ verdict: "contradicts", brand: "Viessmann", model: "Vitola 200", webFuel: "oil", sourceUrl: "https://example.com/vitola-200.pdf" });
    expect(result.fact).toMatchObject({ key: "heating_fuel", value: "oil", source: { type: "web", url: "https://example.com/vitola-200.pdf", fromPhotoId: "p_1" } });

    const again = await check(t);
    expect(again.fact?.factId).toBe(result.fact?.factId);
    expect((await t.store.listFacts(VISIT_ID)).filter((f) => f.source.type === "web")).toHaveLength(1);
    expect(t.calls).toHaveLength(1);
  });

  it("confirms when the web agrees", async () => {
    const t = setup({ fetch: oilResults });
    await seedVisit(t.store);
    await t.store.insert("facts", [...nameplate, said("oil")]);
    expect((await check(t)).verdict).toBe("confirms");
  });

  it("stores nothing when the web is the only source: a web fact never fills alone", async () => {
    const t = setup({ fetch: oilResults });
    await seedVisit(t.store);
    await t.store.insert("facts", nameplate);
    expect(await check(t)).toMatchObject({ verdict: "no_other_evidence", webFuel: "oil", fact: null });
    expect(await t.store.listFacts(VISIT_ID)).toHaveLength(2);
  });

  it("reports no nameplate, unclear results and a missing key without failing", async () => {
    const unclear = setup({ fetch: () => jsonResponse({ results: [{ title: "Vitola 200", url: "https://example.com/a", content: "Ölkessel", score: 1 }] }) });
    await seedVisit(unclear.store);
    expect((await check(unclear)).verdict).toBe("no_nameplate");
    await unclear.store.insert("facts", [...nameplate, said("gas")]);
    expect((await check(unclear)).verdict).toBe("inconclusive");

    const noKey = setup({ env: { TAVILY_API_KEY: "" } });
    await seedVisit(noKey.store);
    await noKey.store.insert("facts", [...nameplate, said("gas")]);
    expect((await check(noKey)).verdict).toBe("unavailable");
  });

  it("looks up one link per rule once, saves it, and reads it from the table afterwards", async () => {
    const t = setup({ fetch: (call) => jsonResponse({ results: [{ title: "Guidance", url: `https://guidance.example/${encodeURIComponent(JSON.parse(String(call.init.body)).query).slice(0, 12)}`, content: "", score: 1 }] }) });
    const first = (await (await t.app.request("/api/rule-sources")).json()) as { sources: { topic: string; url: string }[] };
    expect(first.sources).toHaveLength(10);
    expect(first.sources.map((source) => source.topic)).toContain("possible_asbestos");
    expect(t.calls).toHaveLength(10);
    expect((await t.store.getWebLookup("rule:possible_asbestos"))?.resultsJson).toContain("guidance.example");

    // A fresh server copy has no memory but finds the saved rows.
    clearRuleSourceMemory();
    await t.app.request("/api/rule-sources");
    expect(t.calls).toHaveLength(10);
  });

  it("without Tavily only offers the one link that is known to be right", async () => {
    const t = setup({ env: { TAVILY_API_KEY: "" } });
    const reply = (await (await t.app.request("/api/rule-sources")).json()) as { sources: { topic: string; url: string }[] };
    expect(reply.sources).toEqual([{ topic: "grid_fee_14a", url: "https://www.gesetze-im-internet.de/enwg_2005/__14a.html", title: "§ 14a EnWG, Gesetze im Internet" }]);
  });
});
