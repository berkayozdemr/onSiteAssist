import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createAuth } from "./auth";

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
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: false, signedIn: true });
  });

  it("refuses the API without a session, and says so", async () => {
    const { app } = makeApp("orange-roof-42");
    const response = await app.request("/api/visits");
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "sign_in_required" });
    expect(await (await app.request("/api/auth/session")).json()).toEqual({ required: true, signedIn: false });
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
    expect(await (await app.request("/api/auth/session", { headers: { cookie } })).json()).toEqual({ required: true, signedIn: true });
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
