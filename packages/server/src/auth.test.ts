import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { createAuth } from "./auth";
import { configureLogging } from "./log";
import { createMemoryStore } from "./partners/memoryStore";
import { createVerifyClient, type VerifyClient } from "./partners/vonageVerify";
import { createSettings, createSettingsRoutes, homeownerContact } from "./settings";
import { fakeFetch, jsonResponse, testConfig } from "./testing/fakes";
import { createUserDirectory, createUserRoutes } from "./users";

function makeApp(accessCode: string | undefined, clock = { now: 1_000_000 }) {
  const auth = createAuth({ accessCode, secureCookie: true, now: () => clock.now });
  const app = new Hono();
  app.use("/api/*", auth.guard);
  app.post("/api/auth/login", auth.login);
  app.get("/api/auth/session", auth.session);
  app.post("/api/auth/logout", auth.logout);
  app.get("/api/health", (c) => c.text("ok"));
  app.get("/api/visits", (c) => c.json([]));
  app.get("/api/h/:token", (c) => c.json({ ok: true }));
  app.post("/webhooks/vonage/inbound", (c) => c.body(null, 200));
  return { app, clock };
}
const login = (app: Hono, code: string) => app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
const cookieOf = (response: Response) => (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

describe("access code", () => {
  it("leaves everything open when no code is set", async () => {
    const { app } = makeApp(undefined);
    expect((await app.request("/api/visits")).status).toBe(200);
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: false, signedIn: true, smsLogin: false, codeLogin: false, role: "admin", name: null });
  });

  it("refuses the API without a session, and says so", async () => {
    const { app } = makeApp("orange-roof-42");
    const response = await app.request("/api/visits");
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "sign_in_required" });
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: true, signedIn: false, smsLogin: false, codeLogin: true, role: null, name: null });
  });

  it("keeps the health check, the homeowner link and the webhooks open", async () => {
    const { app } = makeApp("orange-roof-42");
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/h/sometoken")).status).toBe(200);
    expect((await app.request("/webhooks/vonage/inbound", { method: "POST" })).status).toBe(200);
  });

  it("signs in with the right code and sets a safe cookie", async () => {
    const { app } = makeApp("orange-roof-42");
    expect((await login(app, "wrong")).status).toBe(401);
    const ok = await login(app, " orange-roof-42 ");
    expect(ok.status).toBe(200);
    const header = ok.headers.get("set-cookie") ?? "";
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/Secure/i);
    expect(header).toMatch(/SameSite=Lax/i);
    expect(header).not.toContain("orange-roof-42");
    const cookie = cookieOf(ok);
    expect((await app.request("/api/visits", { headers: { cookie } })).status).toBe(200);
    expect(await (await app.request("/api/auth/session", { headers: { cookie } })).json()).toEqual({ required: true, signedIn: true, smsLogin: false, codeLogin: true, role: "installer", name: null });
  });

  it("refuses a changed, expired or foreign cookie", async () => {
    const { app, clock } = makeApp("orange-roof-42");
    const cookie = cookieOf(await login(app, "orange-roof-42"));
    const [name, token] = cookie.split("=");
    const [expires, who, signature] = token!.split(".");
    expect((await app.request("/api/visits", { headers: { cookie: `${name}=${Number(expires) + 1000}.${who}.${signature}` } })).status).toBe(401);
    // A cookie from before there were users (expiry and signature only) is not good any more.
    expect((await app.request("/api/visits", { headers: { cookie: `${name}=${expires}.${signature}` } })).status).toBe(401);
    expect((await app.request("/api/visits", { headers: { cookie: `${name}=garbage` } })).status).toBe(401);
    // A cookie signed under another code does not work here.
    const other = cookieOf(await login(makeApp("another-code").app, "another-code"));
    expect((await app.request("/api/visits", { headers: { cookie: other } })).status).toBe(401);
    clock.now += 8 * 86_400_000;
    expect((await app.request("/api/visits", { headers: { cookie } })).status).toBe(401);
  });

  it("lets a script send the code in a header", async () => {
    const { app } = makeApp("orange-roof-42");
    expect((await app.request("/api/visits", { headers: { "x-access-code": "orange-roof-42" } })).status).toBe(200);
    expect((await app.request("/api/visits", { headers: { "x-access-code": "nope" } })).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Code by SMS
// ---------------------------------------------------------------------------------------------------------

function fakeVerify(overrides: Partial<VerifyClient> = {}) {
  const sent: string[] = [];
  const verify: VerifyClient = {
    configured: true,
    start: async ({ to }) => (sent.push(to), { requestId: `req-${sent.length}-abcdef` }),
    check: async ({ code }) => (code === "123456" ? "ok" : "wrong"),
    ...overrides,
  };
  return { verify, sent };
}

function makeSmsApp(options: { accessCode?: string; verify?: VerifyClient; phones?: string[] } = {}, clock = { now: 1_000_000 }) {
  const fake = fakeVerify();
  const auth = createAuth({
    accessCode: options.accessCode,
    sms: { phones: options.phones ?? ["+49 170 1234567"], verify: options.verify ?? fake.verify, secret: "vonage-secret" },
    secureCookie: true,
    now: () => clock.now,
  });
  const app = new Hono();
  app.use("/api/*", auth.guard);
  app.post("/api/auth/login", auth.login);
  app.post("/api/auth/sms/request", auth.requestCode);
  app.post("/api/auth/sms/check", auth.checkCode);
  app.get("/api/auth/session", auth.session);
  app.get("/api/visits", (c) => c.json([]));
  app.get("/api/h/:token", (c) => c.json({ ok: true }));
  return { app, clock, sent: fake.sent };
}
const post = (app: Hono, path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const askCode = async (app: Hono, phone: string) => {
  const response = await post(app, "/api/auth/sms/request", { phone });
  return { response, challenge: ((await response.clone().json()) as { challenge?: string }).challenge ?? "" };
};

describe("sign-in with a code by SMS", () => {
  afterEach(() => configureLogging({ json: false, minSeverity: "WARNING", write: (line) => void process.stdout.write(`${line}\n`) }));

  it("needs a sign-in without an access code, and keeps the homeowner link open", async () => {
    const { app } = makeSmsApp();
    expect((await app.request("/api/visits")).status).toBe(401);
    expect((await app.request("/api/h/sometoken")).status).toBe(200);
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: true, signedIn: false, smsLogin: true, codeLogin: false, role: null, name: null });
  });

  it("sends a code to a listed number, however it is written, and signs in with it", async () => {
    const { app, sent } = makeSmsApp();
    const { response, challenge } = await askCode(app, "0170 123 45 67");
    expect(response.status).toBe(200);
    expect(sent).toEqual(["491701234567"]);
    expect(challenge).not.toContain("491701234567");

    expect((await post(app, "/api/auth/sms/check", { challenge, code: "000000" })).status).toBe(401);
    const ok = await post(app, "/api/auth/sms/check", { challenge, code: " 123456 " });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie") ?? "").toMatch(/HttpOnly/i);
    expect((await app.request("/api/visits", { headers: { cookie: cookieOf(ok) } })).status).toBe(200);
  });

  it("gives a number that is not listed the same reply, sends nothing, and never signs it in", async () => {
    const { app, sent } = makeSmsApp();
    const { response, challenge } = await askCode(app, "+49 151 0000000");
    expect(response.status).toBe(200);
    expect(sent).toEqual([]);
    expect(challenge.split(".")).toHaveLength(4);
    const check = await post(app, "/api/auth/sms/check", { challenge, code: "123456" });
    expect(check.status).toBe(401);
    expect(check.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a made-up, changed or old challenge", async () => {
    const { app, clock } = makeSmsApp();
    const { challenge } = await askCode(app, "+491701234567");
    const [requestId, expires, number, signature] = challenge.split(".");
    expect((await post(app, "/api/auth/sms/check", { challenge: `other-request.${expires}.${number}.${signature}`, code: "123456" })).status).toBe(401);
    expect((await post(app, "/api/auth/sms/check", { challenge: `${requestId}.${Number(expires) + 60_000}.${number}.${signature}`, code: "123456" })).status).toBe(401);
    // The number of a challenge cannot be swapped for the one of another challenge.
    const other = (await askCode(app, "+491510000000")).challenge.split(".")[2];
    expect((await post(app, "/api/auth/sms/check", { challenge: `${requestId}.${expires}.${other}.${signature}`, code: "123456" })).status).toBe(401);
    expect((await post(app, "/api/auth/sms/check", { challenge: "nonsense", code: "123456" })).status).toBe(401);
    clock.now += 6 * 60_000;
    expect((await post(app, "/api/auth/sms/check", { challenge, code: "123456" })).status).toBe(410);
  });

  it("limits how many codes one number can ask for", async () => {
    const { app, clock, sent } = makeSmsApp();
    for (let i = 0; i < 3; i += 1) expect((await askCode(app, "+491701234567")).response.status).toBe(200);
    expect((await askCode(app, "+491701234567")).response.status).toBe(429);
    // The same limit holds for a number that is not listed, so the limit gives nothing away either.
    for (let i = 0; i < 3; i += 1) expect((await askCode(app, "+491510000000")).response.status).toBe(200);
    expect((await askCode(app, "+491510000000")).response.status).toBe(429);
    expect(sent).toHaveLength(3);
    clock.now += 11 * 60_000;
    expect((await askCode(app, "+491701234567")).response.status).toBe(200);
  });

  it("says so when Vonage does not send, or when the code has run out there", async () => {
    const failing = fakeVerify({ start: async () => Promise.reject(new Error("HTTP 422")) });
    expect((await askCode(makeSmsApp({ verify: failing.verify }).app, "+491701234567")).response.status).toBe(502);
    const { app } = makeSmsApp({ verify: fakeVerify({ check: async () => "expired" }).verify });
    const { challenge } = await askCode(app, "+491701234567");
    expect((await post(app, "/api/auth/sms/check", { challenge, code: "123456" })).status).toBe(410);
  });

  it("keeps the access code working next to it, and is off without a list or without Vonage", async () => {
    const { app } = makeSmsApp({ accessCode: "orange-roof-42" });
    expect(await (await app.request("/api/auth/session")).json()).toMatchObject({ smsLogin: true, codeLogin: true });
    expect((await login(app, "orange-roof-42")).status).toBe(200);

    const noList = makeSmsApp({ accessCode: "orange-roof-42", phones: [] }).app;
    expect(await (await noList.request("/api/auth/session")).json()).toMatchObject({ required: true, smsLogin: false });
    expect((await askCode(noList, "+491701234567")).response.status).toBe(404);
    const noVonage = makeSmsApp({ verify: { ...fakeVerify().verify, configured: false } }).app;
    expect(await (await noVonage.request("/api/auth/session")).json()).toMatchObject({ required: false, smsLogin: false });
  });

  it("never writes a phone number to the log", async () => {
    const lines: string[] = [];
    configureLogging({ json: true, minSeverity: "DEBUG", write: (line) => lines.push(line) });
    const { app } = makeSmsApp();
    const { challenge } = await askCode(app, "+491701234567");
    await askCode(app, "+491510000000");
    await post(app, "/api/auth/sms/check", { challenge, code: "123456" });
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join("\n")).not.toMatch(/1701234567|1510000000/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Users and roles
// ---------------------------------------------------------------------------------------------------------

const ADMIN = "+4915200000001";
const INSTALLER = "+491701234567";

function makeRolesApp(options: { accessCode?: string; adminCode?: string } = { accessCode: "orange-roof-42", adminCode: "admin-code-77" }) {
  const clock = { now: 1_000_000 };
  const store = createMemoryStore();
  const users = createUserDirectory({ store, adminPhones: [ADMIN], installerPhones: [INSTALLER], now: () => clock.now });
  const auth = createAuth({ ...options, sms: { verify: fakeVerify().verify, secret: "vonage-secret" }, users, secureCookie: true, now: () => clock.now });
  const routes = createUserRoutes({ users, identify: auth.identify });
  const config = testConfig({ HOMEOWNER_CONTACT: "+49 30 1234567" });
  const settings = createSettingsRoutes({ config, partners: { store }, identify: auth.identify, users });
  const app = new Hono();
  app.use("/api/*", auth.guard);
  for (const path of ["/api/ops/*", "/api/eval/*", "/api/admin/*"]) app.use(path, auth.adminOnly);
  app.post("/api/auth/login", auth.login);
  app.post("/api/auth/sms/request", auth.requestCode);
  app.post("/api/auth/sms/check", auth.checkCode);
  app.get("/api/auth/session", auth.session);
  app.get("/api/visits", (c) => c.json([]));
  app.get("/api/ops/summary", (c) => c.json({ runs: [] }));
  app.get("/api/eval/runs", (c) => c.json([]));
  app.get("/api/admin/users", routes.list);
  app.put("/api/admin/users", routes.save);
  app.delete("/api/admin/users/:phone", routes.remove);
  app.get("/api/app-settings", settings.client);
  app.get("/api/admin/settings", settings.get);
  app.put("/api/admin/settings", settings.save);
  const signInBySms = async (phone: string) => {
    const { challenge } = await askCode(app, phone);
    return cookieOf(await post(app, "/api/auth/sms/check", { challenge, code: "123456" }));
  };
  const as = (cookie: string, path: string, method = "GET", body?: unknown) =>
    app.request(path, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { app, clock, store, config, signInBySms, as };
}
type Listed = { users: { phone: string; name: string | null; role: string; pinned: boolean; self: boolean }[] };

describe("users and roles", () => {
  it("signs a listed number in with its role, and tells the web app", async () => {
    const { signInBySms, as } = makeRolesApp();
    expect(await (await as(await signInBySms(ADMIN), "/api/auth/session")).json()).toMatchObject({ signedIn: true, role: "admin" });
    expect(await (await as(await signInBySms(INSTALLER), "/api/auth/session")).json()).toMatchObject({ signedIn: true, role: "installer" });
  });

  it("keeps the ops numbers, the test visits and the admin routes for admins", async () => {
    const { signInBySms, as } = makeRolesApp();
    const installer = await signInBySms(INSTALLER);
    expect((await as(installer, "/api/visits")).status).toBe(200);
    for (const path of ["/api/ops/summary", "/api/eval/runs", "/api/admin/users", "/api/admin/settings"]) {
      const refused = await as(installer, path);
      expect(refused.status, path).toBe(403);
      expect(await refused.json()).toMatchObject({ error: "admins_only" });
    }
    expect((await as(installer, "/api/admin/users", "PUT", { phone: INSTALLER, role: "admin" })).status).toBe(403);
    const admin = await signInBySms(ADMIN);
    for (const path of ["/api/ops/summary", "/api/eval/runs", "/api/admin/users", "/api/admin/settings"]) expect((await as(admin, path)).status, path).toBe(200);
    // Without any sign-in the answer is still "sign in", not "admins only".
    expect((await as("", "/api/ops/summary")).status).toBe(401);
  });

  it("signs the access code in as an installer and the admin code as an admin", async () => {
    const { app, as } = makeRolesApp();
    const withCode = cookieOf(await login(app, "orange-roof-42"));
    expect(await (await as(withCode, "/api/auth/session")).json()).toMatchObject({ role: "installer" });
    expect((await as(withCode, "/api/ops/summary")).status).toBe(403);
    const withAdminCode = cookieOf(await login(app, "admin-code-77"));
    expect(await (await as(withAdminCode, "/api/auth/session")).json()).toMatchObject({ role: "admin" });
    expect((await as(withAdminCode, "/api/ops/summary")).status).toBe(200);
    // The same holds for a script that sends the code in a header.
    expect((await app.request("/api/ops/summary", { headers: { "x-access-code": "orange-roof-42" } })).status).toBe(403);
    expect((await app.request("/api/ops/summary", { headers: { "x-access-code": "admin-code-77" } })).status).toBe(200);
  });

  it("lets an admin add a user, change the role and remove the user, and each counts at once", async () => {
    const { signInBySms, as, clock } = makeRolesApp();
    const admin = await signInBySms(ADMIN);
    const added = await as(admin, "/api/admin/users", "PUT", { phone: "0151 222 33 44", name: " Mia ", role: "consultant" });
    expect(added.status).toBe(201);
    expect(((await added.json()) as Listed).users).toEqual([
      { phone: ADMIN, name: null, email: null, role: "admin", pinned: true, self: true },
      { phone: "+491512223344", name: "Mia", email: null, role: "consultant", pinned: false, self: false },
      { phone: INSTALLER, name: null, email: null, role: "installer", pinned: false, self: false },
    ]);

    const mia = await signInBySms("+491512223344");
    expect(await (await as(mia, "/api/auth/session")).json()).toMatchObject({ role: "consultant", name: "Mia" });
    expect((await as(mia, "/api/ops/summary")).status).toBe(403);

    expect((await as(admin, "/api/admin/users", "PUT", { phone: "+491512223344", name: "Mia", role: "admin" })).status).toBe(200);
    expect((await as(mia, "/api/ops/summary")).status).toBe(200);

    expect((await as(admin, `/api/admin/users/${encodeURIComponent("+491512223344")}`, "DELETE")).status).toBe(200);
    expect((await as(mia, "/api/visits")).status).toBe(401);
    // A removed number gets no code any more, and a number from the old list can be removed as well.
    clock.now += 11 * 60_000;
    expect(await signInBySms("+491512223344")).toBe("");
    expect((await as(admin, `/api/admin/users/${encodeURIComponent(INSTALLER)}`, "DELETE")).status).toBe(200);
    expect(await signInBySms(INSTALLER)).toBe("");
  });

  it("does not let an admin lock the admins out", async () => {
    const { signInBySms, as } = makeRolesApp();
    const admin = await signInBySms(ADMIN);
    await as(admin, "/api/admin/users", "PUT", { phone: "+491512223344", name: "Mia", role: "admin" });
    const mia = await signInBySms("+491512223344");
    // Not yourself, and not a number that the server settings make an admin.
    expect((await as(mia, "/api/admin/users", "PUT", { phone: "+491512223344", role: "installer" })).status).toBe(409);
    expect((await as(mia, `/api/admin/users/${encodeURIComponent("+491512223344")}`, "DELETE")).status).toBe(409);
    expect((await as(mia, "/api/admin/users", "PUT", { phone: ADMIN, role: "installer" })).status).toBe(409);
    expect((await as(mia, `/api/admin/users/${encodeURIComponent(ADMIN)}`, "DELETE")).status).toBe(409);
    expect((await as(admin, "/api/ops/summary")).status).toBe(200);
    // A name for such a number is fine.
    expect((await as(mia, "/api/admin/users", "PUT", { phone: ADMIN, name: "Berkay", role: "admin" })).status).toBe(200);
    expect((await as(mia, "/api/admin/users", "PUT", { phone: "12", role: "installer" })).status).toBe(400);
    expect((await as(mia, "/api/admin/users", "PUT", { phone: "+491512223355", role: "owner" })).status).toBe(400);
  });

  it("falls back to the numbers in the settings when the users table cannot be read", async () => {
    const users = createUserDirectory({ store: { listUsers: async () => Promise.reject(new Error("down")), insert: async () => undefined }, adminPhones: [ADMIN], installerPhones: [INSTALLER] });
    configureLogging({ json: true, minSeverity: "ERROR", write: () => undefined });
    expect(await users.find(ADMIN)).toMatchObject({ role: "admin", pinned: true });
    expect(await users.find(INSTALLER)).toMatchObject({ role: "installer" });
    expect(await users.find("+491510000000")).toBeNull();
  });

  it("never writes a user's number to the log", async () => {
    const lines: string[] = [];
    configureLogging({ json: true, minSeverity: "DEBUG", write: (line) => lines.push(line) });
    const { signInBySms, as } = makeRolesApp();
    const admin = await signInBySms(ADMIN);
    await as(admin, "/api/admin/users", "PUT", { phone: "+491512223344", name: "Mia", role: "consultant" });
    await as(admin, `/api/admin/users/${encodeURIComponent("+491512223344")}`, "DELETE");
    await as(await signInBySms(INSTALLER), "/api/ops/summary");
    expect(lines.some((line) => line.includes("user_removed"))).toBe(true);
    expect(lines.join("\n")).not.toMatch(/1512223344|15200000001|1701234567/);
  });
});

describe("admin settings", () => {
  type Reply = { values: Record<string, unknown>; defaults: Record<string, unknown>; changed: string[]; history: { key: string; label: string; value: string; by: string }[]; mustHaveOptions: { key: string; required: boolean }[] };

  it("uses the server's contact until an admin saves one, and leaves the line out when it is saved empty", async () => {
    const { signInBySms, as, store, config } = makeRolesApp();
    const deps = { config, partners: { store } };
    const admin = await signInBySms(ADMIN);
    expect(await homeownerContact(deps)).toBe("+49 30 1234567");
    const first = (await (await as(admin, "/api/admin/settings")).json()) as Reply;
    expect(first.values.homeownerContact).toBe("+49 30 1234567");
    expect(first.changed).toEqual([]);

    const saved = (await (await as(admin, "/api/admin/settings", "PUT", { values: { homeownerContact: " +49 152 0000001 or team@example.com " } })).json()) as Reply;
    expect(saved.values.homeownerContact).toBe("+49 152 0000001 or team@example.com");
    expect(saved.defaults.homeownerContact).toBe("+49 30 1234567");
    expect(saved.changed).toEqual(["homeownerContact"]);
    expect(await homeownerContact(deps)).toBe("+49 152 0000001 or team@example.com");

    expect((await as(admin, "/api/admin/settings", "PUT", { values: { homeownerContact: "" } })).status).toBe(200);
    expect(await homeownerContact(deps)).toBeNull();
    expect((await as(admin, "/api/admin/settings", "PUT", { values: { homeownerContact: "two\nlines" } })).status).toBe(400);
    expect((await as(admin, "/api/admin/settings", "PUT", { values: { homeownerContact: "x".repeat(201) } })).status).toBe(400);

    // Back to the server's own value.
    const reset = (await (await as(admin, "/api/admin/settings", "PUT", { reset: ["homeownerContact"] })).json()) as Reply;
    expect(reset.values.homeownerContact).toBe("+49 30 1234567");
    expect(reset.changed).toEqual([]);
  });

  it("still reads a contact that was saved as plain text before the values were JSON", async () => {
    const { signInBySms, as, store } = makeRolesApp();
    await store.insert("settings", [{ key: "homeownerContact", value: "+49 30 7654321", updatedBy: null, updatedAt: new Date().toISOString() }]);
    const reply = (await (await as(await signInBySms(ADMIN), "/api/admin/settings")).json()) as Reply;
    expect(reply.values.homeownerContact).toBe("+49 30 7654321");
  });

  it("writes saved values over the config, says what is wrong by field, and saves nothing when one value is bad", async () => {
    const { signInBySms, as, config, store } = makeRolesApp();
    const admin = await signInBySms(ADMIN);

    const bad = await as(admin, "/api/admin/settings", "PUT", { values: { companyName: "Sonnendach GmbH", linkDays: 0, pvKwpPerM2Min: 0.3, nonsense: 1 } });
    expect(bad.status).toBe(400);
    expect(Object.keys(((await bad.json()) as { fields: Record<string, string> }).fields).sort()).toEqual(["linkDays", "nonsense"]);
    expect(config.company.name).toBeNull();
    expect(store.tables.settings).toHaveLength(0);

    // 0.3 alone is a valid number, but it is above the high end that is in use.
    const crossed = await as(admin, "/api/admin/settings", "PUT", { values: { pvKwpPerM2Min: 0.3 } });
    expect(((await crossed.json()) as { fields: Record<string, string> }).fields).toHaveProperty("pvKwpPerM2Max");
    const halfPrice = await as(admin, "/api/admin/settings", "PUT", { values: { priceFastInput: 1 } });
    expect(((await halfPrice.json()) as { fields: Record<string, string> }).fields).toHaveProperty("priceFastOutput");

    const good = await as(admin, "/api/admin/settings", "PUT", {
      values: { companyName: "Sonnendach GmbH", language: "de", tone: "formal", channel: "sms", linkDays: 5, prepMaxQuestions: 4, guideTopN: 5, photoStrictness: "strict", neighbourCheckM: 12, mainFuseMinAmps: 63, pvKwpPerM2Max: 0.25, dailyCostLimitUsd: 20, mustHaves: { "item-1": true, "item-2:part-1": false } },
    });
    expect(good.status).toBe(200);
    expect(config.company.name).toBe("Sonnendach GmbH");
    expect(config.outreach).toMatchObject({ language: "de", tone: "formal", channel: "sms", ttlDays: 5 });
    expect(config.previsit.maxQuestions).toBe(4);
    expect(config.guide.topN).toBe(5);
    expect(config.photos.strictness).toBe("strict");
    expect(config.pipeline.risk).toMatchObject({ neighbourDistanceM: 12, mainFuseMinAmps: 63 });
    expect(config.feasibility.kwpPerM2Max).toBe(0.25);
    expect(config.costLimits.dailyUsd).toBe(20);
    expect(config.leaveGate.mustHaves).toEqual({ "item-1": true, "item-2:part-1": false });

    // Saving the same values again adds no rows.
    const rows = store.tables.settings.length;
    await as(admin, "/api/admin/settings", "PUT", { values: { companyName: "Sonnendach GmbH", linkDays: 5 } });
    expect(store.tables.settings).toHaveLength(rows);

    // What the app itself reads, for every signed-in person.
    expect(await (await as(await signInBySms(INSTALLER), "/api/app-settings")).json()).toEqual({ companyName: "Sonnendach GmbH", guideTopN: 5, photoStrictness: "strict", mustHaves: { "item-1": true, "item-2:part-1": false } });
    expect((await as(await signInBySms(INSTALLER), "/api/admin/settings")).status).toBe(403);
  });

  it("records who changed what, newest first", async () => {
    const { signInBySms, as, store } = makeRolesApp();
    const admin = await signInBySms(ADMIN);
    await as(admin, "/api/admin/settings", "PUT", { values: { companyName: "Sonnendach GmbH" } });
    const reply = (await (await as(admin, "/api/admin/settings", "PUT", { values: { linkDays: 7 }, reset: ["companyName"] })).json()) as Reply;
    expect(reply.history.map((change) => [change.label, change.value])).toEqual([["Link valid", "7"], ["Company name", "Default"], ["Company name", "Sonnendach GmbH"]]);
    expect(reply.history.every((change) => change.by === `+${ADMIN.replace(/\D/g, "")}`)).toBe(true);
    expect(store.tables.settings.every((row) => row.updatedBy === ADMIN.replace(/\D/g, ""))).toBe(true);
    expect(reply.mustHaveOptions.length).toBeGreaterThan(10);
  });

  it("picks up a value another server copy saved, and keeps the last copy when the table cannot be read", async () => {
    const { store, config } = makeRolesApp();
    const settings = createSettings({ config, partners: { store } });
    await store.insert("settings", [{ key: "guideTopN", value: "6", updatedBy: "491700000000", updatedAt: new Date().toISOString() }, { key: "linkDays", value: '"many"', updatedBy: null, updatedAt: new Date().toISOString() }]);
    await settings.refresh();
    expect(config.guide.topN).toBe(6);
    // A stored value that is not valid is passed over.
    expect(config.outreach.ttlDays).toBe(3);

    store.listSettings = async () => Promise.reject(new Error("down"));
    await settings.refresh();
    expect(config.guide.topN).toBe(6);
  });

  it("tries a new model name before keeping it", async () => {
    const config = testConfig({ GEMINI_API_KEY: "key" });
    const store = createMemoryStore();
    const asked: string[] = [];
    const probe = async (model: string) => {
      asked.push(model);
      if (model === "gemini-nope") throw new Error("404");
    };
    const settings = createSettings({ config, partners: { store, gemini: { probe } as never } });
    expect(await settings.save({ values: { modelFast: "gemini-nope" }, reset: [] }, null)).toEqual({ ok: false, fields: { modelFast: "This model did not answer" } });
    expect(config.gemini.models.fast).not.toBe("gemini-nope");
    expect(await settings.save({ values: { modelFast: "gemini-9-flash" }, reset: [] }, null)).toEqual({ ok: true, saved: ["modelFast"] });
    expect(config.gemini.models.fast).toBe("gemini-9-flash");
    expect(asked).toEqual(["gemini-nope", "gemini-9-flash"]);
  });
});

describe("Vonage Verify client", () => {
  it("starts a request by SMS with basic auth and reads the request id", async () => {
    const { fetchFn, calls } = fakeFetch(() => jsonResponse({ request_id: "c11236f4-00bf-4b89-84ba-88b25df97315" }, 202));
    const verify = createVerifyClient(testConfig().vonage, fetchFn);
    expect(await verify.start({ to: "+49 170 1234567" })).toEqual({ requestId: "c11236f4-00bf-4b89-84ba-88b25df97315" });
    expect(calls[0]!.url).toBe("https://api.nexmo.com/v2/verify");
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ workflow: [{ channel: "sms", to: "491701234567" }], code_length: 6 });
    expect(new Headers(calls[0]!.init.headers).get("authorization")).toMatch(/^Basic /);
  });

  it("reads right, wrong and run-out codes, and keeps the number out of its errors", async () => {
    const answer = (status: number, body: unknown) => createVerifyClient(testConfig().vonage, fakeFetch(() => jsonResponse(body, status)).fetchFn);
    const input = { requestId: "c11236f4-00bf-4b89-84ba-88b25df97315", code: "123456" };
    expect(await answer(200, { status: "completed" }).check(input)).toBe("ok");
    expect(await answer(400, { title: "Invalid Code" }).check(input)).toBe("wrong");
    expect(await answer(410, { title: "Invalid Code" }).check(input)).toBe("expired");
    expect(await answer(404, { title: "Not Found" }).check(input)).toBe("expired");
    const refused = answer(422, { title: "Invalid params", detail: "The value of 491701234567 is not allowed" }).start({ to: "491701234567" });
    await expect(refused).rejects.toThrow(/HTTP 422, Invalid params/);
    await expect(refused).rejects.not.toThrow(/491701234567/);
  });
});

describe("no sign-in configured", () => {
  const appWith = (failClosed: boolean) => {
    const auth = createAuth({ secureCookie: true, failClosed });
    const app = new Hono();
    app.use("/api/*", auth.guard);
    app.post("/api/auth/login", auth.login);
    app.get("/api/auth/session", auth.session);
    app.get("/api/health", (c) => c.text("ok"));
    app.get("/api/visits", (c) => c.json([]));
    app.get("/api/h/:token", (c) => c.json({ ok: true }));
    return { app, auth };
  };

  it("stays open in development", async () => {
    const { app, auth } = appWith(false);
    expect(auth.locked).toBe(false);
    expect((await app.request("/api/visits")).status).toBe(200);
  });

  it("is closed in production: nobody gets in, with or without a code or a cookie", async () => {
    const { app, auth } = appWith(true);
    expect(auth.locked).toBe(true);
    const refused = await app.request("/api/visits");
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ error: "sign_in_not_configured" });
    expect((await app.request("/api/visits", { headers: { "x-access-code": "" } })).status).toBe(503);
    expect((await app.request("/api/visits", { headers: { cookie: "svc_session=1.2.3" } })).status).toBe(503);
    expect((await app.request("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "" }) })).status).toBe(401);
    expect(await (await app.request("/api/auth/session")).json()).toMatchObject({ required: true, signedIn: false });
    // The uptime check and the homeowner's link keep working.
    expect((await app.request("/api/health")).status).toBe(200);
    expect((await app.request("/api/h/sometoken")).status).toBe(200);
  });
});

describe("the hint on the sign-in page", () => {
  const appWith = (loginHint: string | null) => {
    const auth = createAuth({ accessCode: "four random words here", loginHint, secureCookie: true });
    const app = new Hono();
    app.post("/api/auth/login", auth.login);
    app.get("/api/auth/session", auth.session);
    return app;
  };

  it("is sent to a visitor who is not signed in, and not after signing in", async () => {
    const app = appWith("The access code is in our submission form.");
    expect(((await (await app.request("/api/auth/session")).json()) as { loginHint: string | null }).loginHint).toBe("The access code is in our submission form.");
    const signedIn = await app.request("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "four random words here" }) });
    expect(signedIn.status).toBe(200);
    expect(((await signedIn.json()) as { loginHint?: string }).loginHint).toBeUndefined();
  });

  it("is null when none is set", async () => {
    expect(((await (await appWith(null).request("/api/auth/session")).json()) as { loginHint?: string }).loginHint).toBeUndefined();
  });
});

describe("demo mode", () => {
  const appWith = (demo: boolean) => {
    const auth = createAuth({ accessCode: "four random words here", demo, secureCookie: true, failClosed: true });
    const app = new Hono();
    app.use("/api/*", auth.guard);
    app.use("/api/admin/*", auth.adminOnly);
    app.get("/api/auth/session", auth.session);
    app.get("/api/visits", (c) => c.json([]));
    app.get("/api/admin/users", (c) => c.json([]));
    return app;
  };

  it("lets everybody in as an admin without a sign-in, and says that it is a demo", async () => {
    const app = appWith(true);
    expect(await (await app.request("/api/auth/session")).json()).toMatchObject({ required: false, signedIn: true, role: "admin", demo: true });
    expect((await app.request("/api/visits")).status).toBe(200);
    expect((await app.request("/api/admin/users")).status).toBe(200);
  });

  it("is off unless it is switched on: the same app asks for the sign-in", async () => {
    const app = appWith(false);
    const session = (await (await app.request("/api/auth/session")).json()) as Record<string, unknown>;
    expect(session).toMatchObject({ required: true, signedIn: false });
    expect(session.demo).toBeUndefined();
    expect((await app.request("/api/visits")).status).toBe(401);
  });
});
