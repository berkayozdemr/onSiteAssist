import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpError } from "./errors";
import { errorHandler, requestLogging } from "./httpLog";
import { configureLogging, log, redact, scrub, traceFromHeaders, withLogContext } from "./log";
import { geminiErrorKind, GeminiSchemaError } from "./partners/gemini";

let lines: Record<string, unknown>[] = [];
beforeEach(() => {
  lines = [];
  configureLogging({ json: true, minSeverity: "DEBUG", projectId: "my-project", write: (line) => void lines.push(JSON.parse(line) as Record<string, unknown>) });
});
afterEach(() => configureLogging({ json: false, minSeverity: "WARNING", write: (line) => void process.stdout.write(`${line}\n`) }));

describe("log lines", () => {
  it("writes one JSON object with severity, message, time and the fields", () => {
    log.info("Step done", { event: "step_completed", durationMs: 120, model: "m", inputTokens: 10, outputTokens: 5 });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ severity: "INFO", message: "Step done", event: "step_completed", durationMs: 120, model: "m", inputTokens: 10, outputTokens: 5 });
    expect(Date.parse(String(lines[0]?.time))).not.toBeNaN();
  });

  it("carries the context through awaits and nested calls", async () => {
    await withLogContext({ requestId: "req_1", traceId: "a".repeat(32), spanId: "b".repeat(16), visitId: "v_1" }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      await withLogContext({ runId: "r_1", step: "transcript" }, async () => {
        await Promise.resolve();
        log.warn("inside");
      });
      log.info("outside");
    });
    expect(lines[0]).toMatchObject({ requestId: "req_1", visitId: "v_1", runId: "r_1", step: "transcript" });
    expect(lines[0]?.["logging.googleapis.com/trace"]).toBe(`projects/my-project/traces/${"a".repeat(32)}`);
    expect(lines[0]?.["logging.googleapis.com/spanId"]).toBe("b".repeat(16));
    expect(lines[1]).not.toHaveProperty("runId");
  });

  it("logs an error with its stack in the shape Error Reporting reads", () => {
    log.error("Run failed", { event: "run_failed", error: Object.assign(new Error("boom"), { status: 503 }) });
    expect(lines[0]).toMatchObject({ severity: "ERROR", error: { name: "Error", message: "boom", status: 503 } });
    expect(String(lines[0]?.stack_trace)).toContain("Error: boom");
    expect(String(lines[0]?.["@type"])).toContain("ReportedError");
  });

  it("drops lines below the level", () => {
    configureLogging({ minSeverity: "WARNING" });
    log.info("quiet");
    log.warn("loud");
    expect(lines.map((line) => line.message)).toEqual(["loud"]);
  });
});

describe("redaction", () => {
  it("cuts phone numbers, emails, keys and link tokens out of text", () => {
    expect(scrub("SMS to +49 170 1234567 failed")).toBe("SMS to [phone] failed");
    expect(scrub("from 491701234567")).toBe("from [phone]");
    expect(scrub("mail anna.schmidt@example.com now")).toBe("mail [email] now");
    expect(scrub("GET https://x.test/v1?key=AIzaSyA1234567890abcdefghijklmn&alt=json")).not.toContain("AIzaSy");
    expect(scrub("open https://app.test/h/k3f9x2ab71qd")).toBe("open https://app.test/h/[token]");
  });

  it("leaves ids, times and counts alone", () => {
    const text = "visit v_k3f9x2ab71qd run r_000000000001 at 2026-11-28T18:00:38.123Z took 1234 ms";
    expect(scrub(text)).toBe(text);
  });

  it("replaces values under personal or secret keys, at any depth", () => {
    const safe = redact({ homeownerPhone: "+491701234567", text: "My name is Anna", apiKey: "abc", token: "t", nested: { password: "p", inputTokens: 12, outputTokens: 3 } });
    expect(safe).toEqual({ homeownerPhone: "[redacted]", text: "[redacted]", apiKey: "[redacted]", token: "[redacted]", nested: { password: "[redacted]", inputTokens: 12, outputTokens: 3 } });
  });

  it("scrubs the message, the fields and the error of a line", () => {
    log.error("Could not text +491701234567", { to: "+49 170 1234567", error: new Error("number 491701234567 rejected, key=AIzaSyA1234567890abcdefghijklmn") });
    const line = JSON.stringify(lines[0]);
    expect(line).not.toContain("1701234567");
    expect(line).not.toContain("AIzaSy");
  });
});

describe("trace headers", () => {
  it("reads Cloud Run's header and turns the span into hex", () => {
    expect(traceFromHeaders(new Headers({ "x-cloud-trace-context": `${"c".repeat(32)}/255;o=1` }))).toEqual({ traceId: "c".repeat(32), spanId: "00000000000000ff" });
  });
  it("reads a W3C traceparent", () => {
    expect(traceFromHeaders(new Headers({ traceparent: `00-${"d".repeat(32)}-${"e".repeat(16)}-01` }))).toEqual({ traceId: "d".repeat(32), spanId: "e".repeat(16) });
  });
  it("is empty without a header", () => {
    expect(traceFromHeaders(new Headers())).toEqual({});
  });
});

describe("request logging", () => {
  const makeApp = () => {
    const app = new Hono();
    app.use(requestLogging());
    app.onError(errorHandler);
    app.get("/api/visits/:id", (c) => {
      log.info("in handler");
      return c.json({ ok: true });
    });
    app.get("/api/h/:token", (c) => c.json({ ok: true }));
    app.get("/api/broken", () => {
      throw new Error("kaputt");
    });
    app.get("/api/gone", () => {
      throw new HttpError(410, "This link has expired.");
    });
    app.get("/api/photos/:photoId", (c) => c.text("jpeg"));
    app.get("/index.html", (c) => c.text("page"));
    return app;
  };

  it("logs one line per API request with route, status, duration and ids", async () => {
    const response = await makeApp().request("/api/visits/v_abc123?secret=1", { headers: { "x-cloud-trace-context": `${"f".repeat(32)}/1` } });
    const requestId = response.headers.get("x-request-id");
    expect(requestId).toMatch(/^req_/);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ message: "in handler", requestId, visitId: "v_abc123" });
    expect(lines[1]).toMatchObject({ event: "http_request", severity: "INFO", method: "GET", route: "/api/visits/:id", status: 200, requestId, visitId: "v_abc123", httpRequest: { requestUrl: "/api/visits/v_abc123", status: 200 } });
    expect(typeof lines[1]?.durationMs).toBe("number");
    expect(lines[1]?.["logging.googleapis.com/trace"]).toContain("f".repeat(32));
  });

  it("keeps a caller's request id and never logs a homeowner link token", async () => {
    const response = await makeApp().request("/api/h/k3f9x2ab71qd", { headers: { "x-request-id": "client-id-123" } });
    expect(response.headers.get("x-request-id")).toBe("client-id-123");
    expect(JSON.stringify(lines)).not.toContain("k3f9x2ab71qd");
    expect(lines[0]).toMatchObject({ route: "/api/h/:token", requestId: "client-id-123" });
  });

  it("logs an unexpected error with its stack and answers 500 with the request id", async () => {
    const response = await makeApp().request("/api/broken");
    const body = (await response.json()) as { error: string; requestId: string };
    expect(response.status).toBe(500);
    expect(body).toMatchObject({ error: "internal_error", requestId: response.headers.get("x-request-id") });
    expect(lines[0]).toMatchObject({ severity: "ERROR", event: "unhandled_error", error: { message: "kaputt" } });
    expect(String(lines[0]?.stack_trace)).toContain("kaputt");
    expect(lines[1]).toMatchObject({ severity: "ERROR", event: "http_request", status: 500 });
  });

  it("answers an HttpError with its own status and logs it as a warning", async () => {
    const response = await makeApp().request("/api/gone");
    expect(response.status).toBe(410);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ severity: "WARNING", status: 410 });
  });

  it("logs photo reads at DEBUG and skips files of the web app", async () => {
    await makeApp().request("/api/photos/p_1");
    await makeApp().request("/index.html");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ severity: "DEBUG", route: "/api/photos/:photoId" });
  });
});

describe("geminiErrorKind", () => {
  it("names the kinds the alerts count", () => {
    expect(geminiErrorKind(Object.assign(new Error("slow"), { name: "TimeoutError" }))).toBe("timeout");
    expect(geminiErrorKind(Object.assign(new Error("x"), { status: 504 }))).toBe("timeout");
    expect(geminiErrorKind(Object.assign(new Error("x"), { status: 429 }))).toBe("rate_limit");
    expect(geminiErrorKind(Object.assign(new Error("x"), { status: 503 }))).toBe("unavailable");
    expect(geminiErrorKind(new GeminiSchemaError("bad"))).toBe("schema");
    expect(geminiErrorKind(Object.assign(new Error("bad request"), { status: 400 }))).toBe("other");
  });
});
