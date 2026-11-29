import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createGeminiClient, parseJsonReply, type GeminiTransport, type GeminiUsage } from "./gemini";

const config = { apiKey: "test", models: { fast: "fast-model", strong: "strong-model", image: "image-model" }, photoTier: "fast" as const, transcriptTier: "strong" as const, fillTier: "strong" as const, transcriptParts: 1, transcriptThinking: "low" as const, concurrencyPerVisit: 2, concurrencyTotal: 3 };
const schema = z.object({ answer: z.string() });
const ok = (text: string) => ({ text, inputTokens: 10, outputTokens: 5 });
const request = { tier: "fast" as const, prompt: "hi", schema, visitId: "v_1", step: "photo_vision" as const };
const noSleep = async () => undefined;

describe("gemini client", () => {
  it("returns checked data and reports usage once", async () => {
    const usage: GeminiUsage[] = [];
    const client = createGeminiClient(config, async (row) => void usage.push(row), { transport: async () => ok('{"answer":"yes"}') });
    const result = await client.generateJson(request);
    expect(result.data).toEqual({ answer: "yes" });
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ visitId: "v_1", step: "photo_vision", model: "fast-model", inputTokens: 10, outputTokens: 5 });
  });

  it("sends the JSON schema and picks the model by tier", async () => {
    const seen: Parameters<GeminiTransport>[0][] = [];
    const client = createGeminiClient(config, undefined, { transport: async (r) => (seen.push(r), ok('{"answer":"x"}')) });
    await client.generateJson({ ...request, tier: "strong" });
    expect(seen[0]?.model).toBe("strong-model");
    expect(seen[0]?.jsonSchema).toMatchObject({ type: "object", required: ["answer"] });
  });

  it("retries once when the reply misses the schema, and adds up the tokens", async () => {
    const prompts: string[] = [];
    const replies = ['{"wrong":1}', '```json\n{"answer":"second"}\n```'];
    const client = createGeminiClient(config, undefined, { transport: async (r) => (prompts.push(r.prompt), ok(replies.shift() ?? "")) });
    const result = await client.generateJson(request);
    expect(result.data.answer).toBe("second");
    expect(result.usage.inputTokens).toBe(20);
    expect(prompts[1]).toContain("did not match");
  });

  it("gives up after two schema misses but still reports the tokens", async () => {
    const usage: GeminiUsage[] = [];
    const client = createGeminiClient(config, async (row) => void usage.push(row), { transport: async () => ok("not json") });
    await expect(client.generateJson(request)).rejects.toThrow(/schema/);
    expect(usage[0]?.inputTokens).toBe(20);
  });

  it("retries rate-limit and busy errors with a growing wait", async () => {
    const waits: number[] = [];
    let calls = 0;
    const transport: GeminiTransport = async () => {
      calls += 1;
      if (calls <= 2) throw Object.assign(new Error("busy"), { status: calls === 1 ? 429 : 503 });
      return ok('{"answer":"ok"}');
    };
    const client = createGeminiClient(config, undefined, { transport, sleep: async (ms) => void waits.push(ms), random: () => 1 });
    await client.generateJson(request);
    expect(calls).toBe(3);
    expect(waits).toEqual([1000, 2000]);
  });

  it("does not retry a bad request", async () => {
    let calls = 0;
    const client = createGeminiClient(config, undefined, { transport: async () => ((calls += 1), Promise.reject(Object.assign(new Error("bad"), { status: 400 }))), sleep: noSleep });
    await expect(client.generateJson(request)).rejects.toThrow("bad");
    expect(calls).toBe(1);
  });

  it("holds the per-visit and the total cap", async () => {
    let running = 0;
    let peak = 0;
    const perVisitPeak = new Map<string, number>();
    const perVisit = new Map<string, number>();
    const transport: GeminiTransport = async (r) => {
      const visit = r.prompt;
      running += 1;
      perVisit.set(visit, (perVisit.get(visit) ?? 0) + 1);
      peak = Math.max(peak, running);
      perVisitPeak.set(visit, Math.max(perVisitPeak.get(visit) ?? 0, perVisit.get(visit) ?? 0));
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      perVisit.set(visit, (perVisit.get(visit) ?? 0) - 1);
      return ok('{"answer":"ok"}');
    };
    const client = createGeminiClient(config, undefined, { transport });
    const calls = ["a", "b", "c"].flatMap((visit) => Array.from({ length: 6 }, () => client.generateJson({ ...request, visitId: visit, prompt: visit })));
    await Promise.all(calls);
    expect(peak).toBe(3);
    expect(Math.max(...perVisitPeak.values())).toBe(2);
  });

  it("a failing usage hook does not fail the call", async () => {
    const client = createGeminiClient(config, async () => Promise.reject(new Error("store down")), { transport: async () => ok('{"answer":"ok"}') });
    await expect(client.generateJson(request)).resolves.toBeTruthy();
  });

  it("fails clearly without a key", async () => {
    const client = createGeminiClient({ ...config, apiKey: undefined });
    await expect(client.generateJson(request)).rejects.toThrow("GEMINI_API_KEY");
  });

  it("parses fenced JSON", () => {
    expect(parseJsonReply('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
