import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { bodySizeLimit, maxBodyBytes, rateLimit, rateRuleFor, securityHeaders } from "./httpGuards";

describe("body size limit", () => {
  it("picks the limit by what the request carries", () => {
    expect(maxBodyBytes("GET", "/api/visits", "")).toBe(0);
    expect(maxBodyBytes("POST", "/api/visits/v_1/transcript", "application/json")).toBe(2 * 1024 * 1024);
    expect(maxBodyBytes("POST", "/api/visits/v_1/photos", "multipart/form-data; boundary=x")).toBe(32 * 1024 * 1024);
    expect(maxBodyBytes("POST", "/api/camera/hint", "multipart/form-data; boundary=x")).toBe(1024 * 1024);
    expect(maxBodyBytes("POST", "/webhooks/vonage/inbound", "application/json")).toBe(64 * 1024);
    expect(maxBodyBytes("POST", "/api/visits/v_1/items/i_1/parts/p_1/photos", "multipart/form-data; boundary=x")).toBe(32 * 1024 * 1024);
    expect(maxBodyBytes("POST", "/api/h/sometoken/photo", "multipart/form-data; boundary=x")).toBe(32 * 1024 * 1024);
  });

  it("does not let the Content-Type raise the limit of a route that takes no file", () => {
    expect(maxBodyBytes("POST", "/webhooks/vonage/inbound", "multipart/form-data; boundary=x")).toBe(64 * 1024);
    expect(maxBodyBytes("POST", "/api/visits/v_1/transcript", "multipart/form-data; boundary=x")).toBe(2 * 1024 * 1024);
    expect(maxBodyBytes("POST", "/api/auth/login", "multipart/form-data; boundary=x")).toBe(2 * 1024 * 1024);
  });

  it("answers 413 with a message before the handler runs", async () => {
    const app = new Hono();
    app.use(bodySizeLimit());
    let reached = false;
    app.post("/webhooks/vonage/inbound", async (c) => {
      reached = true;
      return c.json(await c.req.json());
    });
    const big = await app.request("/webhooks/vonage/inbound", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(70_000) }) });
    expect(big.status).toBe(413);
    expect(await big.json()).toMatchObject({ error: "too_large", message: expect.stringContaining("64 kB") });
    expect(reached).toBe(false);
    const small = await app.request("/webhooks/vonage/inbound", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "hi" }) });
    expect(small.status).toBe(200);
  });
});

describe("rate limit", () => {
  it("puts the costly routes under the tight limits", () => {
    expect(rateRuleFor("POST", "/api/visits/v_1/outreach")).toMatchObject({ name: "outreach", perMinute: 10 });
    expect(rateRuleFor("POST", "/api/auth/sms/request")).toMatchObject({ name: "login_code", perMinute: 3 });
    expect(rateRuleFor("POST", "/api/auth/sms/check")).toMatchObject({ name: "login", perMinute: 10 });
    expect(rateRuleFor("POST", "/api/visits/v_1/run")?.name).toBe("model");
    expect(rateRuleFor("POST", "/api/camera/hint")?.name).toBe("camera");
    expect(rateRuleFor("GET", "/api/h/sometoken")?.name).toBe("homeowner");
    expect(rateRuleFor("GET", "/api/photos/p_1")?.name).toBe("read");
    expect(rateRuleFor("GET", "/api/address/search")?.name).toBe("address");
    expect(rateRuleFor("PATCH", "/api/visits/v_1/items/i_1")?.name).toBe("write");
    expect(rateRuleFor("GET", "/api/health")).toBeNull();
  });

  it("refuses the request over the limit with 429 and Retry-After, per client, and opens again after a minute", async () => {
    let time = 1_000_000;
    const app = new Hono();
    app.use(rateLimit({ now: () => time, ruleFor: () => ({ name: "test", perMinute: 2 }) }));
    app.get("/api/x", (c) => c.text("ok"));
    // Cloud Run appends the address it saw. What comes before it was sent by the caller.
    const call = (ip: string, madeUp = "10.0.0.1") => app.request("/api/x", { headers: { "x-forwarded-for": `${madeUp}, ${ip}` } });

    expect((await call("1.1.1.1")).status).toBe(200);
    expect((await call("1.1.1.1")).status).toBe(200);
    time += 20_000;
    const refused = await call("1.1.1.1");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("40");
    expect(await refused.json()).toMatchObject({ error: "rate_limited" });
    // A made-up first entry does not buy a fresh counter.
    expect((await call("1.1.1.1", "9.9.9.9")).status).toBe(429);
    expect((await call("2.2.2.2")).status).toBe(200);
    time += 41_000;
    expect((await call("1.1.1.1")).status).toBe(200);
  });
});

describe("security headers", () => {
  it("sets them on every reply", async () => {
    const app = new Hono();
    app.use(securityHeaders());
    app.get("/", (c) => c.text("ok"));
    const response = await app.request("/");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("strict-transport-security")).toContain("max-age");
  });
});
