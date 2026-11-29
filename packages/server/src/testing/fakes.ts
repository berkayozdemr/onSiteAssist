/** Fake partners for tests: an in-memory store, real clients on a fake fetch, and a scripted Gemini. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { loadConfig, type Config } from "../config";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";
import type { GeminiClient, GenerateJsonRequest } from "../partners/gemini";
import { createGradiumClient } from "../partners/gradium";
import { createMemoryLocks } from "../partners/locks";
import { createMemoryStore } from "../partners/memoryStore";
import { createLocalStorage } from "../partners/storage";
import { createTavilyClient } from "../partners/tavily";
import { createVonageClient } from "../partners/vonage";
import { createWhatsAppClient } from "../partners/vonageMessages";

export type FetchCall = { url: string; init: RequestInit };
type Responder = (call: FetchCall) => Response | Promise<Response>;

/** A fetch that records every call and answers with `responder`. */
export function fakeFetch(responder: Responder) {
  const calls: FetchCall[] = [];
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const call = { url: String(input), init };
    calls.push(call);
    return responder(call);
  }) as typeof fetch;
  return { fetchFn, calls };
}

export const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Answers each generateJson call with `reply(request)`. Without a reply function it behaves like the unbuilt stub. */
export function fakeGemini(reply?: (request: GenerateJsonRequest<unknown>) => unknown): GeminiClient & { requests: GenerateJsonRequest<unknown>[] } {
  const requests: GenerateJsonRequest<unknown>[] = [];
  return {
    requests,
    generateJson: async <T>(request: GenerateJsonRequest<T>) => {
      requests.push(request as GenerateJsonRequest<unknown>);
      if (!reply) throw new NotImplementedError("partners/gemini.generateJson");
      const data = request.schema.parse(reply(request as GenerateJsonRequest<unknown>));
      return { data, usage: { visitId: request.visitId, step: request.step, model: "fake", inputTokens: 0, outputTokens: 0, durationMs: 0 } };
    },
    generateImage: async () => {
      throw new NotImplementedError("partners/gemini.generateImage");
    },
  };
}

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({
    PUBLIC_BASE_URL: "https://copilot.example",
    VONAGE_API_KEY: "key",
    VONAGE_API_SECRET: "secret",
    VONAGE_FROM: "4915700000000",
    GRADIUM_API_KEY: "gradium-key",
    TAVILY_API_KEY: "tavily-key",
    // Most tests post webhooks without proof. The tests of the proof itself switch this off.
    ALLOW_UNSIGNED_WEBHOOKS: "true",
    ...env,
  });
}

export function fakeDeps(options: { env?: Record<string, string>; fetch?: Responder; gemini?: Parameters<typeof fakeGemini>[0] } = {}) {
  const config = testConfig(options.env);
  const { fetchFn, calls } = fakeFetch(options.fetch ?? (() => new Response("no fake reply set", { status: 500 })));
  const store = createMemoryStore();
  const gemini = fakeGemini(options.gemini);
  const partners: Partners = {
    store,
    gemini,
    storage: createLocalStorage(mkdtempSync(join(tmpdir(), "photos-"))),
    locks: createMemoryLocks(),
    gradium: createGradiumClient(config.gradium, fetchFn),
    vonage: createVonageClient(config.vonage, fetchFn),
    whatsapp: createWhatsAppClient(config.whatsapp, fetchFn),
    tavily: createTavilyClient(config.tavily, fetchFn),
  };
  return { config, partners, store, gemini, calls };
}

export const VISIT_ID = "v_test";

/** Stores a visit with Reonic's example checklist. */
export async function seedVisit(store: ReturnType<typeof createMemoryStore>, homeownerPhone: string | null = "+49 170 1234567") {
  await store.insert("visits", [{ visitId: VISIT_ID, checklistJson: JSON.stringify(exampleChecklist), homeownerPhone, createdAt: "2026-11-28T16:00:00.000Z" }]);
  const items = exampleChecklist.blocks.flatMap((block) => block.segments).flatMap((segment) => segment.items);
  const image = items.find((item) => item.type === "Image");
  const freetext = items.find((item) => item.type === "Freetext");
  if (image?.type !== "Image" || freetext?.type !== "Freetext" || !image.parts[0]) throw new Error("The example checklist changed.");
  return { imageItem: image, slot: image.parts[0], freetextItem: freetext };
}

/** A WAV recording (16 kHz, one channel, 16 bit) of `seconds` of silence. */
export function wavOfSeconds(seconds: number): Uint8Array {
  const dataBytes = Math.round(seconds * 32_000);
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataBytes, 40);
  return new Uint8Array(wav);
}
