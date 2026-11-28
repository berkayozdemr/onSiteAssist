import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";
import { createAuth } from "./auth";
import { configureLogging } from "./log";
import { createVerifyClient, type VerifyClient } from "./partners/vonageVerify";
import { fakeFetch, jsonResponse, testConfig } from "./testing/fakes";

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
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: false, signedIn: true, smsLogin: false, codeLogin: false });
  });

  it("refuses the API without a session, and says so", async () => {
    const { app } = makeApp("orange-roof-42");
    const response = await app.request("/api/visits");
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "sign_in_required" });
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: true, signedIn: false, smsLogin: false, codeLogin: true });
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
    expect(await (await app.request("/api/auth/session", { headers: { cookie } })).json()).toEqual({ required: true, signedIn: true, smsLogin: false, codeLogin: true });
  });

  it("refuses a changed, expired or foreign cookie", async () => {
    const { app, clock } = makeApp("orange-roof-42");
    const cookie = cookieOf(await login(app, "orange-roof-42"));
    const [name, token] = cookie.split("=");
    const [expires, signature] = token!.split(".");
    expect((await app.request("/api/visits", { headers: { cookie: `${name}=${Number(expires) + 1000}.${signature}` } })).status).toBe(401);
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
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: true, signedIn: false, smsLogin: true, codeLogin: false });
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
    expect(challenge.split(".")).toHaveLength(3);
    const check = await post(app, "/api/auth/sms/check", { challenge, code: "123456" });
    expect(check.status).toBe(401);
    expect(check.headers.get("set-cookie")).toBeNull();
  });

  it("refuses a made-up, changed or old challenge", async () => {
    const { app, clock } = makeSmsApp();
    const { challenge } = await askCode(app, "+491701234567");
    const [requestId, expires, signature] = challenge.split(".");
    expect((await post(app, "/api/auth/sms/check", { challenge: `other-request.${expires}.${signature}`, code: "123456" })).status).toBe(401);
    expect((await post(app, "/api/auth/sms/check", { challenge: `${requestId}.${Number(expires) + 60_000}.${signature}`, code: "123456" })).status).toBe(401);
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
