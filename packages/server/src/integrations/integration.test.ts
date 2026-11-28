import { createHmac } from "node:crypto";
import { IntegrationCreatedSchema, IntegrationsReplySchema, IntegrationVisitBodySchema, IntegrationVisitSchema, OutputSchema, VisitSummarySchema, WebhookDeliverySchema, WebhookEnvelopeSchema, type Answer } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AddressSearch } from "../address/search";
import { fakeDeps, jsonResponse, type FetchCall } from "../testing/fakes";
import { activeRunCount } from "../pipeline/run";
import { createUserDirectory } from "../users";
import { createLeaveRoutes } from "../visits/leave";
import { createVisitRoutes } from "../visits/routes";
import { createIntegrationAdminRoutes } from "./adminRoutes";
import { cleanWebhookUrl, createIntegrationDirectory, hashKey } from "./directory";
import { setVisitEventHandler } from "./events";
import { EXAMPLE_VISIT, integrationDocsPage, openApiDocument } from "./openapi";
import { createAutoPrep, prepTiming } from "./prep";
import { createIntegrationRoutes, crmVisitId } from "./routes";
import { createWebhooks, isPrivateAddress, signWebhook } from "./webhooks";

const ADMIN = "4915200000001";
const INSTALLER = "4915123456780";
const HOOK = "https://crm.example/hooks/site-visit";
const BASE = "/api/integration/v1/visits";
/** A Friday at noon in Germany, well before the appointment of VISIT. */
const NOON = Date.parse("2030-11-22T12:00:00+01:00");

const VISIT = {
  customer: { name: "Familie Schneider", phone: "+49 170 1234567", email: "schneider@example.com", language: "de" },
  address: { street: "Lindenweg", houseNumber: "4", postalCode: "21244", city: "Buchholz in der Nordheide", countryCode: "DE", latitude: 53.3264, longitude: 9.8722 },
  appointmentAt: "2030-12-03T09:00:00+01:00",
  installer: { phone: "+49 151 23456780" },
};

type Hook = { url: string; headers: Record<string, string>; body: string };

function setup(options: { now?: () => number; env?: Record<string, string>; hook?: (call: Hook, count: number) => Response; resolve?: (host: string) => Promise<string[]>; search?: AddressSearch["search"] } = {}) {
  const hooks: Hook[] = [];
  const deps = fakeDeps({
    env: options.env,
    fetch: (call: FetchCall) => {
      if (call.url.includes("rest.nexmo.com")) return jsonResponse({ messages: [{ status: "0", "message-id": "sms_1" }] });
      const hook = { url: call.url, headers: call.init.headers as Record<string, string>, body: String(call.init.body) };
      hooks.push(hook);
      return options.hook?.(hook, hooks.length) ?? new Response(null, { status: 204 });
    },
  });
  const users = createUserDirectory({ store: deps.store, adminPhones: [ADMIN], installerPhones: [INSTALLER] });
  const directory = createIntegrationDirectory({ store: deps.store });
  const webhooks = createWebhooks({
    directory,
    publicOnly: true,
    // The fake fetch of fakeDeps is not handed out, so the webhooks go through a fetch of the same shape.
    fetchFn: (async (input: string | URL | Request, init: RequestInit = {}) => {
      const hook = { url: String(input), headers: init.headers as Record<string, string>, body: String(init.body) };
      hooks.push(hook);
      return options.hook?.(hook, hooks.length) ?? new Response(null, { status: 204 });
    }) as typeof fetch,
    resolve: options.resolve ?? (async () => ["203.0.113.10"]),
    delaysMs: [0, 0, 0],
    collectMs: 60_000,
  });
  setVisitEventHandler(webhooks.onVisitEvent);

  const identify = async () => ({ role: "admin" as const, subject: ADMIN, name: null });
  const prep = createAutoPrep({ ...deps, directory, now: options.now ?? (() => NOON) });
  const api = createIntegrationRoutes({ ...deps, directory, users, prep, addressSearch: { configured: true, search: options.search ?? (async () => []) } });
  const admin = createIntegrationAdminRoutes({ ...deps, directory, webhooks, identify });
  const visits = createVisitRoutes({ ...deps, identify: async () => ({ role: "installer" as const, subject: INSTALLER, name: null }) });
  const leave = createLeaveRoutes(deps);
  const app = new Hono();
  app.get("/api/integration/v1/openapi.json", api.openApi);
  app.get("/api/integration/v1/docs", api.docs);
  app.use("/api/integration/v1/visits/*", api.requireKey);
  app.put("/api/integration/v1/visits/:externalId", api.upsert);
  app.get("/api/integration/v1/visits/:externalId", api.get);
  app.get("/api/integration/v1/visits/:externalId/export", api.exportChecklist);
  app.get("/api/admin/integrations", admin.list);
  app.post("/api/admin/integrations", admin.create);
  app.put("/api/admin/integrations/:id", admin.save);
  app.post("/api/admin/integrations/:id/rotate-key", admin.rotateKey);
  app.delete("/api/admin/integrations/:id", admin.remove);
  app.post("/api/admin/integrations/:id/test-webhook", admin.testWebhook);
  app.get("/api/visits", visits.list);
  app.patch("/api/visits/:id/items/:itemId", visits.editItem);
  app.post("/api/visits/:id/finish", leave.finish);
  app.post("/api/visits/:id/reopen", leave.reopen);

  const send = (method: string, path: string, body?: unknown, key?: string) =>
    app.request(path, { method, headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  /** Makes an integration on the admin routes and hands back its key. */
  const integration = async (settings: Record<string, unknown> = {}) => {
    const reply = await send("POST", "/api/admin/integrations", { name: "Reonic CRM", ...settings });
    expect(reply.status).toBe(201);
    const created = IntegrationCreatedSchema.parse(await reply.json());
    return { key: created.apiKey, id: created.integrationId, secret: created.integrations.find((entry) => entry.integrationId === created.integrationId)!.webhookSecret! };
  };
  const put = async (key: string, externalId: string, body: unknown = VISIT) => {
    const reply = await send("PUT", `${BASE}/${externalId}`, body, key);
    return { status: reply.status, visit: reply.ok ? IntegrationVisitSchema.parse(await reply.clone().json()) : null, json: (await reply.json()) as Record<string, unknown> };
  };
  return { ...deps, app, users, directory, webhooks, prep, hooks, send, integration, put };
}

afterEach(() => setVisitEventHandler(null));

describe("API keys", () => {
  it("lets a CRM in with its key only, and stores a hash instead of the key", async () => {
    const t = setup();
    const { key, id } = await t.integration();
    expect(key).toMatch(/^osa_[A-Za-z0-9_-]{32}$/);
    expect(t.store.tables.integrations).toHaveLength(1);
    expect(JSON.stringify(t.store.tables.integrations)).not.toContain(key);
    expect(t.store.tables.integrations[0]!.keyHash).toBe(hashKey(key));

    expect((await t.send("GET", `${BASE}/a1`)).status).toBe(401);
    expect((await t.send("GET", `${BASE}/a1`, undefined, "osa_wrongwrongwrongwrongwrongwrongwrong")).status).toBe(401);
    expect((await t.send("GET", `${BASE}/a1`, undefined, key)).status).toBe(404);
    expect((await t.app.request(`${BASE}/a1`, { headers: { "x-api-key": key } })).status).toBe(404);

    // The admin list shows the start of the key, never the key or its hash.
    const list = IntegrationsReplySchema.parse(await (await t.send("GET", "/api/admin/integrations")).json());
    expect(list.integrations).toMatchObject([{ integrationId: id, name: "Reonic CRM", keyPrefix: key.slice(0, 8) }]);
    expect(JSON.stringify(list)).not.toContain(hashKey(key));
  });

  it("stops the old key when it is replaced, and every key when the integration is removed", async () => {
    const t = setup();
    const { key, id } = await t.integration();
    const rotated = IntegrationCreatedSchema.parse(await (await t.send("POST", `/api/admin/integrations/${id}/rotate-key`)).json());
    expect(rotated.apiKey).not.toBe(key);
    expect((await t.put(key, "a1")).status).toBe(401);
    expect((await t.put(rotated.apiKey, "a1")).status).toBe(201);

    expect((await t.send("DELETE", `/api/admin/integrations/${id}`)).status).toBe(200);
    expect((await t.put(rotated.apiKey, "a1")).status).toBe(401);
    expect((await t.send("PUT", `/api/admin/integrations/${id}`, { name: "x" })).status).toBe(404);
  });

  it("only takes a full https address for webhooks", async () => {
    const t = setup();
    expect((await t.send("POST", "/api/admin/integrations", { name: "CRM", webhookUrl: "crm.example/hook" })).status).toBe(400);
    expect(cleanWebhookUrl("http://crm.example/hook", false)).toBeNull();
    expect(cleanWebhookUrl("https://user:pw@crm.example/hook", false)).toBeNull();
    expect(cleanWebhookUrl(" https://crm.example/hook#x ", false)).toBe("https://crm.example/hook");
    expect(cleanWebhookUrl("http://localhost:9000/hook", true)).toBe("http://localhost:9000/hook");
  });
});

describe("pushing a visit in", () => {
  it("creates the visit with customer, address, appointment and installer, and shows it to that installer", async () => {
    const t = setup();
    const { key } = await t.integration();
    const { status, visit } = await t.put(key, "appointment-4711");
    expect(status).toBe(201);
    expect(visit).toMatchObject({
      externalId: "appointment-4711",
      status: "scheduled",
      title: "Familie Schneider",
      url: `https://copilot.example/visits/${visit!.visitId}`,
      customer: { name: "Familie Schneider", phone: "+49 170 1234567", email: "schneider@example.com", language: "de" },
      address: { street: "Lindenweg", houseNumber: "4", city: "Buchholz in der Nordheide", latitude: 53.3264 },
      appointmentAt: "2030-12-03T08:00:00.000Z",
      installer: { phone: `+${INSTALLER}`, role: "installer" },
      warnings: [],
      previsitPrep: "off",
    });

    const list = VisitSummarySchema.array().parse(await (await t.send("GET", "/api/visits")).json());
    expect(list).toMatchObject([{ visitId: visit!.visitId, name: "Familie Schneider", appointmentAt: "2030-12-03T08:00:00.000Z", assignedToMe: true, fromCrm: true }]);
  });

  it("is safe to repeat: the same external id is always the same visit", async () => {
    const t = setup();
    const { key } = await t.integration();
    const [first, second] = await Promise.all([t.put(key, "a1"), t.put(key, "a1")]);
    expect(first.visit!.visitId).toBe(second.visit!.visitId);
    const again = await t.put(key, "a1");
    expect(again.status).toBe(200);
    expect(again.visit!.visitId).toBe(first.visit!.visitId);
    // A repeat that changes nothing writes nothing.
    const rows = t.store.tables.visits.length;
    await t.put(key, "a1");
    expect(t.store.tables.visits).toHaveLength(rows);
    expect(await t.store.listVisits()).toHaveLength(1);

    const moved = await t.put(key, "a1", { ...VISIT, appointmentAt: "2030-12-04T14:30:00+01:00", customer: { name: "Familie Schneider" } });
    expect(moved.status).toBe(200);
    expect(moved.visit).toMatchObject({ appointmentAt: "2030-12-04T13:30:00.000Z", customer: { phone: null, email: null }, createdAt: again.visit!.createdAt });
    expect(await t.store.listVisits()).toHaveLength(1);
    expect(IntegrationVisitSchema.parse(await (await t.send("GET", `${BASE}/a1`, undefined, key)).json()).appointmentAt).toBe("2030-12-04T13:30:00.000Z");
  });

  it("keeps the visits of two integrations apart", async () => {
    const t = setup();
    const one = await t.integration();
    const two = await t.integration({ name: "Other CRM" });
    const first = await t.put(one.key, "a1");
    expect((await t.send("GET", `${BASE}/a1`, undefined, two.key)).status).toBe(404);
    const second = await t.put(two.key, "a1");
    expect(second.status).toBe(201);
    expect(second.visit!.visitId).not.toBe(first.visit!.visitId);
    expect(first.visit!.visitId).toBe(crmVisitId(one.id, "a1"));
  });

  it("says what is wrong with a body, field by field", async () => {
    const t = setup();
    const { key } = await t.integration();
    const reply = await t.put(key, "a1", { customer: { name: "" }, appointmentAt: "tomorrow", address: { street: "Lindenweg", city: "Buchholz", countryCode: "FR" } });
    expect(reply.status).toBe(422);
    expect((reply.json.details as { field: string }[]).map((detail) => detail.field).sort()).toEqual(["address.countryCode", "appointmentAt", "customer.name"]);
    expect((await t.send("PUT", `${BASE}/bad%20id`, VISIT, key)).status).toBe(400);
    expect(t.store.tables.visits).toHaveLength(0);
  });

  it("finds the installer by phone or email, adds an unknown one only when allowed, and never as an admin", async () => {
    const t = setup();
    const strict = await t.integration();
    const unknown = { ...VISIT, installer: { phone: "+49 160 5550001", email: "mia@installer.example", name: "Mia Kurz", role: "consultant" } };
    const refused = await t.put(strict.key, "a1", unknown);
    expect(refused.visit).toMatchObject({ installer: null, warnings: ["installer_not_found"] });
    expect(t.store.tables.users).toHaveLength(0);

    const open = await t.integration({ name: "Open CRM", createUsers: true });
    const added = await t.put(open.key, "a1", unknown);
    expect(added.visit).toMatchObject({ installer: { phone: "+491605550001", name: "Mia Kurz", role: "consultant" }, warnings: [] });
    expect(await t.users.find("+49 160 5550001")).toMatchObject({ role: "consultant", email: "mia@installer.example" });

    // From now on the CRM may name her by email alone, in any case.
    const byEmail = await t.put(open.key, "a2", { ...VISIT, installer: { email: "MIA@installer.example" } });
    expect(byEmail.visit!.installer).toMatchObject({ phone: "+491605550001", name: "Mia Kurz" });
    // "admin" is not a role a CRM can hand out.
    expect((await t.put(open.key, "a3", { ...VISIT, installer: { phone: "+49 160 5550002", role: "admin" } })).status).toBe(422);
    // An email nobody has, and no phone to sign in with: nobody is added.
    expect((await t.put(open.key, "a4", { ...VISIT, installer: { email: "nobody@installer.example" } })).visit).toMatchObject({ installer: null, warnings: ["installer_not_found"] });
  });

  it("looks up the position of an address that comes without one", async () => {
    const hit = { street: "Lindenweg", houseNumber: "4", postalCode: "21244", city: "Buchholz in der Nordheide", countryCode: "DE" as const, latitude: 53.33, longitude: 9.87, district: null };
    const search = vi.fn(async () => [{ ...hit, postalCode: "99999", latitude: 1, longitude: 1 }, hit]);
    const t = setup({ search });
    const { key } = await t.integration();
    const { latitude: _lat, longitude: _lon, ...plain } = VISIT.address;
    const located = await t.put(key, "a1", { ...VISIT, address: plain });
    expect(located.visit).toMatchObject({ address: { street: "Lindenweg", latitude: 53.33, longitude: 9.87 }, warnings: [] });
    expect(search).toHaveBeenCalledWith("Lindenweg 4 21244 Buchholz in der Nordheide");
    // The same address again is not looked up again.
    await t.put(key, "a1", { ...VISIT, address: plain, appointmentAt: "2030-12-05T09:00:00+01:00" });
    expect(search).toHaveBeenCalledTimes(1);

    search.mockResolvedValue([]);
    const lost = await t.put(key, "a2", { ...VISIT, address: { ...plain, street: "Nirgendwoweg" } });
    expect(lost.status).toBe(201);
    expect(lost.visit).toMatchObject({ address: null, warnings: ["address_not_located"], title: "Familie Schneider, Nirgendwoweg 4, Buchholz in der Nordheide" });
  });

  it("takes a checklist template, and refuses to swap it once the visit has answers", async () => {
    const t = setup();
    const { key } = await t.integration();
    const small = { ...exampleChecklist, blocks: exampleChecklist.blocks.slice(0, 1) };
    const created = await t.put(key, "a1", { ...VISIT, checklist: small });
    expect(JSON.parse((await t.store.getVisit(created.visit!.visitId))!.checklistJson).blocks).toHaveLength(1);
    expect((await t.put(key, "a1", { ...VISIT, checklist: { title: "no blocks" } })).status).toBe(422);
    // Nothing was done yet, so the template may still change. Leaving it out keeps it.
    expect((await t.put(key, "a1", { ...VISIT, checklist: exampleChecklist })).status).toBe(200);
    expect((await t.put(key, "a1")).status).toBe(200);
    expect(JSON.parse((await t.store.getVisit(created.visit!.visitId))!.checklistJson).blocks).toHaveLength(exampleChecklist.blocks.length);

    await t.store.insert("answers", [freetextAnswer(created.visit!.visitId)]);
    const locked = await t.put(key, "a1", { ...VISIT, checklist: small });
    expect(locked.status).toBe(409);
    expect(locked.json.error).toBe("checklist_locked");
    expect((await t.put(key, "a1", { ...VISIT, checklist: exampleChecklist })).status).toBe(200);
  });

  const smsCount = (t: ReturnType<typeof setup>) => t.calls.filter((call) => call.url.includes("rest.nexmo.com")).length;

  it("starts the pre-visit questions once when the integration has that switched on", async () => {
    const t = setup();
    const { key } = await t.integration({ autoPrep: true });
    const created = await t.put(key, "a1");
    expect(created.visit!.previsitPrep).toBe("started");
    await vi.waitFor(() => expect(t.store.tables.outreach.some((request) => request.status === "sent")).toBe(true));
    expect(smsCount(t)).toBe(1);
    // The homeowner is told which appointment this is about.
    expect(String(t.calls.find((call) => call.url.includes("rest.nexmo.com"))!.init.body)).toContain("the+visit+on+Tuesday+3+December+at+Lindenweg+4");

    // A changed time does not ask the homeowner again, and neither does the regular look for due visits.
    expect((await t.put(key, "a1", { ...VISIT, appointmentAt: "2030-12-05T09:00:00+01:00" })).visit!.previsitPrep).toBe("off");
    expect(await t.prep.sweep()).toBe(0);
    // Without a number there is nobody to ask, and the CRM is told.
    expect((await t.put(key, "a2", { ...VISIT, customer: { name: "Herr Braun" } })).visit).toMatchObject({ previsitPrep: "off", warnings: ["previsit_needs_customer_phone"] });
    // An appointment that is over is not prepared.
    expect((await t.put(key, "a3", { ...VISIT, appointmentAt: "2020-01-01T09:00:00+01:00" })).visit!.previsitPrep).toBe("off");
    await new Promise((done) => setTimeout(done, 20));
    expect(smsCount(t)).toBe(1);
  });

  it("waits for the set number of days before the appointment, and follows an appointment that moves", async () => {
    let now = NOON;
    const t = setup({ now: () => now });
    const { key } = await t.integration({ autoPrep: true, prepDaysBefore: 3 });
    // Eleven days ahead: too early.
    expect((await t.put(key, "a1")).visit!.previsitPrep).toBe("scheduled");
    expect(await t.prep.sweep()).toBe(0);
    // The CRM moves the appointment two days later. The questions move with it.
    await t.put(key, "a1", { ...VISIT, appointmentAt: "2030-12-05T09:00:00+01:00" });
    now = Date.parse("2030-11-30T12:00:00+01:00");
    expect(await t.prep.sweep()).toBe(0);
    now = Date.parse("2030-12-02T09:30:00+01:00");
    expect(await t.prep.sweep()).toBe(1);
    expect(String(t.calls.find((call) => call.url.includes("rest.nexmo.com"))!.init.body)).toContain("Thursday+5+December");
    expect(await t.prep.sweep()).toBe(0);
    expect(smsCount(t)).toBe(1);

    // An appointment that is nearer than three days when it comes in is asked about at once.
    expect((await t.put(key, "a2", { ...VISIT, appointmentAt: "2030-12-03T09:00:00+01:00" })).visit!.previsitPrep).toBe("started");
    // Without a date there is nothing to count back from.
    expect((await t.put(key, "a3", { ...VISIT, appointmentAt: null })).visit!.previsitPrep).toBe("scheduled");
  });

  it("never writes to a homeowner at night, and not for a visit that is done", async () => {
    let now = Date.parse("2030-11-22T23:30:00+01:00");
    const t = setup({ now: () => now });
    const { key } = await t.integration({ autoPrep: true });
    const night = await t.put(key, "a1");
    expect(night.visit!.previsitPrep).toBe("scheduled");
    expect(await t.prep.sweep()).toBe(0);
    const done = await t.put(key, "a2");
    await t.store.insert("visit_closures", [{ visitId: done.visit!.visitId, status: "done", at: new Date(now).toISOString(), overrideReason: null, openGaps: [] }]);
    now = Date.parse("2030-11-23T08:05:00+01:00");
    expect(await t.prep.sweep()).toBe(1);
    expect(t.store.tables.outreach.every((request) => request.visitId === night.visit!.visitId)).toBe(true);

    const on = { autoPrep: true, prepDaysBefore: null };
    const visit = { homeownerPhone: "+49 170 1234567", appointmentAt: "2030-12-03T08:00:00.000Z" };
    expect(prepTiming(on, visit, Date.parse("2030-11-22T07:59:00+01:00"))).toBe("later");
    expect(prepTiming(on, visit, Date.parse("2030-11-22T19:59:00+01:00"))).toBe("now");
    expect(prepTiming(on, visit, Date.parse("2030-11-22T20:00:00+01:00"))).toBe("later");
    expect(prepTiming({ ...on, autoPrep: false }, visit, NOON)).toBe("never");
    // Counted in calendar days: three days before Tuesday the 3rd is Saturday the 30th, from the morning on.
    expect(prepTiming({ ...on, prepDaysBefore: 3 }, visit, Date.parse("2030-11-29T19:00:00+01:00"))).toBe("later");
    expect(prepTiming({ ...on, prepDaysBefore: 3 }, visit, Date.parse("2030-11-30T08:00:00+01:00"))).toBe("now");
  });
});

const freetext = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items).find((item) => item.type === "Freetext")!;
const freetextAnswer = (visitId: string): Answer => ({ visitId, itemId: freetext.id, type: "Freetext", value: { text: "old" }, status: "filled", confidence: 0.9, evidenceFactIds: [], source: "ai", note: null, version: 1, runId: null, createdAt: "2026-11-28T16:00:00.000Z" } as Answer);

describe("webhooks", () => {
  const signed = (hook: Hook, secret: string) => {
    const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(hook.headers["X-OnSite-Signature"]!)!;
    return v1 === createHmac("sha256", secret).update(`${t}.${hook.body}`).digest("hex") && signWebhook(secret, Number(t), hook.body) === hook.headers["X-OnSite-Signature"];
  };

  it("tells the CRM that a visit is completed and sends the filled checklist, both signed", async () => {
    const t = setup();
    const { key, secret } = await t.integration({ webhookUrl: HOOK });
    const { visit } = await t.put(key, "a1");
    expect((await t.send("POST", `/api/visits/${visit!.visitId}/finish`, { overrideReason: "The homeowner had to leave early." })).status).toBe(200);
    await t.webhooks.flush();

    expect(t.hooks.map((hook) => hook.headers["X-OnSite-Event"])).toEqual(["visit.completed", "visit.checklist_exported"]);
    expect(t.hooks.every((hook) => hook.url === HOOK && signed(hook, secret))).toBe(true);
    const [completed, exported] = t.hooks.map((hook) => WebhookEnvelopeSchema.parse(JSON.parse(hook.body)));
    expect(completed).toMatchObject({ type: "visit.completed", data: { visit: { externalId: "a1", status: "completed" }, overrideReason: "The homeowner had to leave early." } });
    expect(completed!.id).toBe(t.hooks[0]!.headers["X-OnSite-Delivery"]);
    if (exported?.type !== "visit.checklist_exported") throw new Error("wrong event");
    // The same JSON the export route gives.
    const viaApi = OutputSchema.parse(await (await t.send("GET", `${BASE}/a1/export`, undefined, key)).json());
    expect(Object.keys(exported.data.checklist.items)).toEqual(Object.keys(viaApi.items));

    await t.send("POST", `/api/visits/${visit!.visitId}/reopen`);
    await t.webhooks.flush();
    expect(t.hooks.at(-1)!.headers["X-OnSite-Event"]).toBe("visit.reopened");
    expect(t.store.tables.webhook_deliveries.map((delivery) => [delivery.event, delivery.ok, delivery.attempts])).toEqual([
      ["visit.completed", true, 1],
      ["visit.checklist_exported", true, 1],
      ["visit.reopened", true, 1],
    ]);
  });

  it("sends changed items together, as they are now, and only the events that were picked", async () => {
    const t = setup();
    const { key } = await t.integration({ webhookUrl: HOOK, events: ["visit.items_changed"] });
    const { visit } = await t.put(key, "a1");
    for (const text of ["Gas boiler from 1998", "Gas boiler from 1999"]) {
      expect((await t.send("PATCH", `/api/visits/${visit!.visitId}/items/${freetext.id}`, { type: "Freetext", text })).status).toBe(200);
    }
    // Each edit also starts a short run that checks flags again. It reports its own changes when it is done.
    await vi.waitFor(() => expect(activeRunCount()).toBe(0));
    await t.webhooks.flush();
    expect(t.hooks).toHaveLength(1);
    const event = WebhookEnvelopeSchema.parse(JSON.parse(t.hooks[0]!.body));
    if (event.type !== "visit.items_changed") throw new Error("wrong event");
    // Keyed by item id, like the items of the export.
    expect(event.data.items[freetext.id]).toMatchObject({ type: "Freetext", value: { text: "Gas boiler from 1999" }, source: "human", status: "filled" });

    // "Completed" was not picked for this integration.
    await t.send("POST", `/api/visits/${visit!.visitId}/finish`, { overrideReason: "The homeowner had to leave early." });
    await t.webhooks.flush();
    expect(t.hooks.map((hook) => hook.headers["X-OnSite-Event"])).toEqual(["visit.items_changed"]);
  });

  it("says nothing about visits that were made by hand, or without a webhook address", async () => {
    const t = setup();
    const { key } = await t.integration();
    const { visit } = await t.put(key, "a1");
    await t.store.insert("visits", [{ visitId: "v_manual", checklistJson: JSON.stringify(exampleChecklist), homeownerPhone: null, createdAt: "2026-11-28T16:00:00.000Z" }]);
    for (const visitId of [visit!.visitId, "v_manual"]) await t.send("POST", `/api/visits/${visitId}/finish`, { overrideReason: "The homeowner had to leave early." });
    await t.webhooks.flush();
    expect(t.hooks).toHaveLength(0);
  });

  it("tries again when the CRM answers with an error, with the same delivery id, and gives up after three tries", async () => {
    const t = setup({ hook: (_hook, count) => new Response(null, { status: count < 3 ? 503 : 200 }) });
    const { id } = await t.integration({ webhookUrl: HOOK });
    const integration = (await t.directory.get(id))!;
    const delivered = await t.webhooks.send(t, integration, { type: "ping", data: { message: "hello" } }, null);
    expect(delivered).toMatchObject({ ok: true, status: 200, attempts: 3 });
    expect(new Set(t.hooks.map((hook) => hook.headers["X-OnSite-Delivery"])).size).toBe(1);

    const down = setup({ hook: () => new Response(null, { status: 500 }) });
    const other = (await down.directory.get((await down.integration({ webhookUrl: HOOK })).id))!;
    expect(await down.webhooks.send(down, other, { type: "ping", data: { message: "hello" } }, null)).toMatchObject({ ok: false, status: 500, attempts: 3 });
    // "Gone" is an answer, not an outage.
    const gone = setup({ hook: () => new Response(null, { status: 410 }) });
    const third = (await gone.directory.get((await gone.integration({ webhookUrl: HOOK })).id))!;
    expect(await gone.webhooks.send(gone, third, { type: "ping", data: { message: "hello" } }, null)).toMatchObject({ ok: false, status: 410, attempts: 1 });
  });

  it("refuses an address that points into a private network, and the test button reports it", async () => {
    const t = setup({ resolve: async () => ["10.0.0.5"] });
    const { id } = await t.integration({ webhookUrl: "https://internal.crm.example/hook" });
    const result = WebhookDeliverySchema.parse(await (await t.send("POST", `/api/admin/integrations/${id}/test-webhook`)).json());
    expect(result).toMatchObject({ ok: false, attempts: 0, error: "The webhook address points into a private network." });
    expect(t.hooks).toHaveLength(0);
    for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "not-an-address"]) expect(isPrivateAddress(address), address).toBe(true);
    for (const address of ["203.0.113.10", "8.8.8.8", "2001:4860:4860::8888"]) expect(isPrivateAddress(address), address).toBe(false);

    const ok = setup();
    const made = await ok.integration({ webhookUrl: HOOK });
    expect(WebhookDeliverySchema.parse(await (await ok.send("POST", `/api/admin/integrations/${made.id}/test-webhook`)).json())).toMatchObject({ ok: true, event: "ping", attempts: 1 });
    const list = IntegrationsReplySchema.parse(await (await ok.send("GET", "/api/admin/integrations")).json());
    expect(list.integrations[0]!.recentDeliveries).toMatchObject([{ event: "ping", ok: true }]);
  });
});

describe("the description for developers", () => {
  it("is a valid-looking OpenAPI file whose example passes the server's own check", async () => {
    const t = setup();
    const reply = await t.send("GET", "/api/integration/v1/openapi.json");
    expect(reply.status).toBe(200);
    const doc = (await reply.json()) as ReturnType<typeof openApiDocument>;
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.servers[0]!.url).toBe("https://copilot.example/api/integration/v1");
    expect(Object.keys(doc.paths)).toEqual(["/visits/{externalId}", "/visits/{externalId}/export"]);
    expect(doc.components.schemas.VisitInput).toMatchObject({ type: "object", required: ["customer"] });
    // Every $ref in the file points at something that is in the file.
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((match) => match[1]!);
    expect(refs.length).toBeGreaterThan(5);
    expect(refs.every((name) => name in doc.components.schemas)).toBe(true);
    expect(IntegrationVisitBodySchema.safeParse(EXAMPLE_VISIT).success).toBe(true);
  });

  it("serves a docs page that needs no key and loads nothing from elsewhere", async () => {
    const t = setup();
    const reply = await t.send("GET", "/api/integration/v1/docs");
    expect(reply.status).toBe(200);
    expect(reply.headers.get("content-type")).toContain("text/html");
    const page = await reply.text();
    expect(page).toContain("https://copilot.example/api/integration/v1/visits/appointment-4711");
    expect(page).not.toMatch(/<script|src=|href="http/);
    expect(integrationDocsPage("https://x.example/")).toContain("https://x.example/api/integration/v1");
  });
});
