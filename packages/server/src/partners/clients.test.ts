import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fakeFetch, jsonResponse, testConfig } from "../testing/fakes";
import { createGradiumClient, speechInputType } from "./gradium";
import { createTavilyClient } from "./tavily";
import { createVonageClient, normalizePhone, signParams } from "./vonage";

describe("Vonage client", () => {
  it("sends a form-encoded SMS with basic auth and the status callback", async () => {
    const { fetchFn, calls } = fakeFetch(() => jsonResponse({ "message-count": "1", messages: [{ status: "0", "message-id": "abc" }] }));
    const vonage = createVonageClient(testConfig().vonage, fetchFn);
    const sent = await vonage.sendSms({ to: "+49 170 1234567", text: "Hello", statusCallbackUrl: "https://copilot.example/webhooks/vonage/status" });
    expect(sent).toEqual({ messageId: "abc" });
    expect(calls[0]?.url).toBe("https://rest.nexmo.com/sms/json");
    const form = calls[0]?.init.body as URLSearchParams;
    expect(Object.fromEntries(form)).toEqual({ from: "4915700000000", to: "491701234567", text: "Hello", callback: "https://copilot.example/webhooks/vonage/status" });
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from("key:secret").toString("base64")}`);
  });

  it("marks text outside the basic SMS alphabet as unicode and leaves a localhost callback out", async () => {
    const { fetchFn, calls } = fakeFetch(() => jsonResponse({ messages: [{ status: "0", "message-id": "abc" }] }));
    await createVonageClient(testConfig().vonage, fetchFn).sendSms({ to: "491701234567", text: "Zähler 😀", statusCallbackUrl: "http://localhost:8787/x" });
    const form = Object.fromEntries(calls[0]?.init.body as URLSearchParams);
    expect(form.type).toBe("unicode");
    expect(form.callback).toBeUndefined();
  });

  it("throws with Vonage's reason when the SMS is not accepted", async () => {
    const { fetchFn } = fakeFetch(() => jsonResponse({ messages: [{ status: "29", "error-text": "Non White-listed Destination" }] }));
    await expect(createVonageClient(testConfig().vonage, fetchFn).sendSms({ to: "491701234567", text: "Hi" })).rejects.toMatchObject({
      code: "29",
      message: expect.stringContaining("Non White-listed Destination"),
    });
  });

  it("refuses to send without a key", async () => {
    const vonage = createVonageClient(testConfig({ VONAGE_API_KEY: "" }).vonage, fakeFetch(() => jsonResponse({})).fetchFn);
    await expect(vonage.sendSms({ to: "491701234567", text: "Hi" })).rejects.toThrow(/not configured/);
  });

  it("parses an inbound SMS and a delivery receipt", () => {
    const vonage = createVonageClient(testConfig().vonage);
    expect(
      vonage.parseInbound({ msisdn: "491701234567", to: "4915700000000", messageId: "m1", text: "15 March 1962", "message-timestamp": "2026-11-28 17:05:00" }, new Headers()),
    ).toEqual({ from: "491701234567", to: "4915700000000", text: "15 March 1962", messageId: "m1", receivedAt: "2026-11-28T17:05:00.000Z" });
    expect(vonage.parseInbound({ msisdn: "491701234567" }, new Headers())).toBeNull();
    expect(vonage.parseStatus({ msisdn: "491701234567", messageId: "m1", status: "delivered", "err-code": "0" }, new Headers())).toEqual({
      messageId: "m1",
      to: "491701234567",
      status: "delivered",
    });
    expect(vonage.parseStatus({ messageId: "m1", status: "failed", "err-code": "9" }, new Headers())).toMatchObject({ status: "failed", errorCode: "9" });
    expect(vonage.parseStatus({ messageId: "m1", status: "buffered" }, new Headers())?.status).toBe("submitted");
  });

  it("builds the signature the way Vonage documents it", () => {
    const params = { msisdn: "491701234567", text: "a&b=c", timestamp: "1700000000", sig: "ignored" };
    // Sorted by key, "&" and "=" in values replaced by "_", the secret appended, then MD5.
    const expected = createHash("md5").update("&msisdn=491701234567&text=a_b_c&timestamp=1700000000" + "s3cret").digest("hex");
    expect(signParams(params, "s3cret", "md5hash")).toBe(expected);
    expect(signParams(params, "s3cret", "sha256")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("with a signature secret, accepts only correctly signed webhooks", () => {
    const config = testConfig({ VONAGE_SIGNATURE_SECRET: "s3cret", VONAGE_SIGNATURE_METHOD: "sha256" }).vonage;
    const vonage = createVonageClient(config);
    const params = { msisdn: "491701234567", to: "49157", messageId: "m1", text: "yes", timestamp: "1700000000", nonce: "n" };
    const sig = signParams(params, "s3cret", "sha256");
    expect(vonage.parseInbound({ ...params, sig }, new Headers())?.text).toBe("yes");
    expect(vonage.parseInbound({ ...params, sig: sig.toUpperCase() }, new Headers())?.text).toBe("yes");
    expect(vonage.parseInbound({ ...params, text: "no", sig }, new Headers())).toBeNull();
    expect(vonage.parseInbound(params, new Headers())).toBeNull();
    expect(vonage.parseStatus({ messageId: "m1", status: "delivered" }, new Headers())).toBeNull();
  });

  it("normalizes phone numbers to Vonage's digits-only form", () => {
    expect(normalizePhone("+49 170 123-4567")).toBe("491701234567");
    expect(normalizePhone("0049 170 1234567")).toBe("491701234567");
    expect(normalizePhone("0170 1234567")).toBe("491701234567");
    expect(normalizePhone("491701234567")).toBe("491701234567");
  });
});

describe("Gradium client", () => {
  it("posts the raw audio and joins the text pieces of the line-by-line reply", async () => {
    const lines = [
      { type: "text", text: "Door is 71 wide,", start_s: 0.4, stream_id: 0 },
      { type: "end_text", stop_s: 1.9, stream_id: 0 },
      { type: "text", text: " beam at 1.85.", start_s: 2.1, stream_id: 0 },
    ];
    const { fetchFn, calls } = fakeFetch(() => new Response(lines.map((line) => JSON.stringify(line)).join("\n") + "\n"));
    const gradium = createGradiumClient(testConfig().gradium, fetchFn);
    const result = await gradium.speechToText({ mimeType: "audio/x-wav", data: new Uint8Array([1, 2, 3]) });
    expect(result.text).toBe("Door is 71 wide, beam at 1.85.");
    const url = new URL(calls[0]?.url ?? "");
    expect(url.origin + url.pathname).toBe("https://api.gradium.ai/api/post/speech/asr");
    expect(JSON.parse(url.searchParams.get("json_config") ?? "")).toEqual({ language: "en" });
    expect(calls[0]?.init.headers).toEqual({ "x-api-key": "gradium-key", "content-type": "audio/wav" });
  });

  it("fails on an error line and on formats Gradium cannot read", async () => {
    const { fetchFn } = fakeFetch(() => new Response(JSON.stringify({ type: "error", message: "bad audio" }) + "\n"));
    const gradium = createGradiumClient(testConfig().gradium, fetchFn);
    await expect(gradium.speechToText({ mimeType: "audio/wav", data: new Uint8Array([1]) })).rejects.toThrow(/bad audio/);
    await expect(gradium.speechToText({ mimeType: "audio/webm;codecs=opus", data: new Uint8Array([1]) })).rejects.toThrow(/cannot read/);
    expect(speechInputType("audio/ogg; codecs=opus")).toBe("audio/ogg");
    expect(speechInputType("audio/mp4")).toBeNull();
  });

  it("asks for a WAV file with the configured voice", async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(new Uint8Array([82, 73, 70, 70])));
    const audio = await createGradiumClient(testConfig({ GRADIUM_VOICE_ID: "voice_1" }).gradium, fetchFn).textToSpeech("Move right.");
    expect(audio).toEqual({ mimeType: "audio/wav", data: new Uint8Array([82, 73, 70, 70]) });
    expect(calls[0]?.url).toBe("https://api.gradium.ai/api/post/speech/tts");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: "Move right.", voice_id: "voice_1", output_format: "wav", only_audio: true });
  });
});

describe("Tavily client", () => {
  it("searches with a bearer key and keeps only results with a web address", async () => {
    const { fetchFn, calls } = fakeFetch(() =>
      jsonResponse({ results: [{ title: "A", url: "https://a.example/x", content: "text", score: 0.9 }, { title: "no url" }, { url: "ftp://b.example" }] }),
    );
    const results = await createTavilyClient(testConfig().tavily, fetchFn).search("query", { maxResults: 3, includeDomains: ["a.example"] });
    expect(results).toEqual([{ title: "A", url: "https://a.example/x", content: "text", score: 0.9 }]);
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe("Bearer tavily-key");
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ query: "query", search_depth: "basic", max_results: 3, include_domains: ["a.example"] });
  });

  it("throws without a key, so callers fall back", async () => {
    await expect(createTavilyClient(testConfig({ TAVILY_API_KEY: "" }).tavily).search("q")).rejects.toThrow(/not configured/);
  });
});
