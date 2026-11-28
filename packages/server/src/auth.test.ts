import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { createAuth } from "./auth";
import { configureLogging } from "./log";
import { createMemoryStore } from "./partners/memoryStore";
import { createVerifyClient, type VerifyClient } from "./partners/vonageVerify";
import { createSettingsRoutes, homeownerContact } from "./settings";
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
  const settings = createSettingsRoutes({ config, partners: { store }, identify: auth.identify });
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
      { phone: ADMIN, name: null, role: "admin", pinned: true, self: true },
      { phone: "+491512223344", name: "Mia", role: "consultant", pinned: false, self: false },
      { phone: INSTALLER, name: null, role: "installer", pinned: false, self: false },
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
  it("uses the server's contact until an admin saves one, and leaves the line out when it is saved empty", async () => {
    const { signInBySms, as, store, config } = makeRolesApp();
    const deps = { config, partners: { store } };
    const admin = await signInBySms(ADMIN);
    expect(await homeownerContact(deps)).toBe("+49 30 1234567");
    expect(await (await as(admin, "/api/admin/settings")).json()).toEqual({ homeownerContact: "+49 30 1234567", homeownerContactDefault: "+49 30 1234567" });

    const saved = await as(admin, "/api/admin/settings", "PUT", { homeownerContact: " +49 152 0000001 or team@example.com " });
    expect(await saved.json()).toEqual({ homeownerContact: "+49 152 0000001 or team@example.com", homeownerContactDefault: "+49 30 1234567" });
    expect(await homeownerContact(deps)).toBe("+49 152 0000001 or team@example.com");

    expect((await as(admin, "/api/admin/settings", "PUT", { homeownerContact: "" })).status).toBe(200);
    expect(await homeownerContact(deps)).toBeNull();
    expect((await as(admin, "/api/admin/settings", "PUT", { homeownerContact: "two\nlines" })).status).toBe(400);
    expect((await as(admin, "/api/admin/settings", "PUT", { homeownerContact: "x".repeat(201) })).status).toBe(400);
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
