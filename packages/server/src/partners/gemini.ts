/**
 * Gemini client: every model call in the system goes through here.
 * Owner: photo pipeline thread. Uses the Google Gen AI SDK for JavaScript with structured JSON output.
 *
 * What it does for every call:
 *   - Sends the Zod schema as the response JSON schema, checks the reply against it and retries once on a miss.
 *   - Retries "too many requests" and "model busy" with a growing wait.
 *   - Holds the per-visit and total concurrency caps from the config.
 *   - Reports one usage record per call (visit, step, model, tokens, duration) through `onUsage`.
 *     A failing `onUsage` is logged and never fails the call.
 */
import { ApiError, GoogleGenAI, type ThinkingLevel } from "@google/genai";
import type { PipelineStep } from "@onsite/shared";
import { z } from "zod";
import type { Config } from "../config";
import { log } from "../log";

/** fast: per-photo vision and camera hints. strong: transcript and item filling. Names live in config.ts. */
export type GeminiModelTier = "fast" | "strong";

export type GeminiImage = { mimeType: string; data: Uint8Array };

export type GeminiUsage = {
  visitId: string | null;
  /** The pipeline step, or the feature for calls outside the pipeline. */
  step: PipelineStep | "camera_hint" | "outreach" | "eval" | "measure";
  model: string;
  inputTokens: number;
  /** Includes thinking tokens, because they are billed as output. */
  outputTokens: number;
  durationMs: number;
};

export type GenerateJsonRequest<T> = {
  tier: GeminiModelTier;
  system?: string;
  prompt: string;
  images?: GeminiImage[];
  /** The reply must match this schema. It is also sent to Gemini as the response schema. */
  schema: z.ZodType<T>;
  /** For the usage row and the per-visit concurrency cap. */
  visitId: string | null;
  step: GeminiUsage["step"];
  /**
   * Thinking tokens the model may spend. 0 switches thinking off, which is right for simple, high-volume
   * calls (one photo, one camera frame). Leave undefined for the model's default.
   */
  thinkingBudget?: number;
  /**
   * How hard the model should think, for models that take a level and not a token budget (the Pro-class
   * models refuse a budget of 0). Wins over `thinkingBudget` when both are set.
   */
  thinkingLevel?: GeminiThinkingLevel;
  /** Upper limit for the reply. Leave undefined for the model's default. */
  maxOutputTokens?: number;
};

export type GeminiThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface GeminiClient {
  generateJson<T>(request: GenerateJsonRequest<T>): Promise<{ data: T; usage: GeminiUsage }>;
  /** Test photos for the eval harness only. */
  generateImage(request: { prompt: string }): Promise<GeminiImage>;
  /** One tiny call to a model by name. Throws when the model does not answer. Used before a model name is saved in the settings. */
  probe?(model: string): Promise<void>;
}

export class GeminiNotConfiguredError extends Error {
  constructor() {
    super("GEMINI_API_KEY is not set.");
    this.name = "GeminiNotConfiguredError";
  }
}

/** The reply was not valid JSON for the schema, even after the retry. */
export class GeminiSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeminiSchemaError";
  }
}

// ---------------------------------------------------------------------------------------------------------
// The raw call, separated so tests can pass a fake
// ---------------------------------------------------------------------------------------------------------

export type GeminiTransportRequest = {
  model: string;
  system?: string;
  prompt: string;
  images?: GeminiImage[];
  /** JSON schema for the reply. Absent for image generation. */
  jsonSchema?: unknown;
  thinkingBudget?: number;
  thinkingLevel?: GeminiThinkingLevel;
  maxOutputTokens?: number;
  wantImage?: boolean;
};
export type GeminiTransportReply = { text: string; image?: GeminiImage; inputTokens: number; outputTokens: number };
export type GeminiTransport = (request: GeminiTransportRequest) => Promise<GeminiTransportReply>;

export type GeminiClientDeps = {
  transport?: GeminiTransport;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  /** Runs before every JSON call and may refuse it by throwing. The cost limits use it (budget.ts). */
  beforeCall?: (visitId: string | null) => Promise<void>;
};

/** Attempts per call for rate-limit and busy errors, including the first one. */
const MAX_ATTEMPTS = 5;
const BASE_WAIT_MS = 1000;
const MAX_WAIT_MS = 20_000;
/**
 * One call may not hang forever, so a stuck request frees its concurrency slot. The limit has to fit the
 * slowest real call: reading a 290 segment transcript takes the strong model about 60 seconds at low thinking.
 */
const REQUEST_TIMEOUT_MS = 180_000;

function sdkTransport(apiKey: string): GeminiTransport {
  // v1beta is pinned on purpose: preview models such as gemini-3.1-pro-preview answer 404 on v1.
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta", httpOptions: { timeout: REQUEST_TIMEOUT_MS } });
  return async (request) => {
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    for (const image of request.images ?? []) {
      parts.push({ inlineData: { mimeType: image.mimeType, data: Buffer.from(image.data).toString("base64") } });
    }
    parts.push({ text: request.prompt });

    // Temperature is left at the model's default on purpose: at 0, a Gemini 3 model looped on a long transcript
    // until it hit the output limit and returned broken JSON.
    const response = await ai.models.generateContent({
      model: request.model,
      contents: [{ role: "user", parts }],
      config: {
        ...(request.system ? { systemInstruction: request.system } : {}),
        ...(request.jsonSchema ? { responseMimeType: "application/json", responseJsonSchema: request.jsonSchema } : {}),
        ...(request.wantImage ? { responseModalities: ["IMAGE"] } : {}),
        ...(request.thinkingLevel !== undefined
          ? { thinkingConfig: { thinkingLevel: request.thinkingLevel.toUpperCase() as ThinkingLevel } }
          : request.thinkingBudget !== undefined
            ? { thinkingConfig: { thinkingBudget: request.thinkingBudget } }
            : {}),
        ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
      },
    });

    const usage = response.usageMetadata;
    let image: GeminiImage | undefined;
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.inlineData?.data) {
        image = { mimeType: part.inlineData.mimeType ?? "image/png", data: new Uint8Array(Buffer.from(part.inlineData.data, "base64")) };
      }
    }
    return {
      text: request.wantImage ? "" : (response.text ?? ""),
      image,
      inputTokens: usage?.promptTokenCount ?? 0,
      outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
    };
  };
}

// ---------------------------------------------------------------------------------------------------------
// Concurrency caps
// ---------------------------------------------------------------------------------------------------------

/** Lets at most `limit` tasks run at once. The rest wait in order. */
export class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async acquire(): Promise<void> {
    if (this.active < this.limit) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active -= 1;
  }

  get idle(): boolean {
    return this.active === 0 && this.waiting.length === 0;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Errors worth retrying
// ---------------------------------------------------------------------------------------------------------

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export function isRetryableGeminiError(error: unknown): boolean {
  if (error instanceof ApiError) return RETRYABLE_STATUS.has(error.status);
  if (error && typeof error === "object") {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number") return RETRYABLE_STATUS.has(status);
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"].includes(code)) return true;
    const name = (error as { name?: unknown }).name;
    if (name === "AbortError" || name === "TimeoutError") return true;
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && /fetch failed|socket hang up|overloaded|RESOURCE_EXHAUSTED|UNAVAILABLE/i.test(message)) return true;
  }
  return false;
}

/** What went wrong, in a few fixed words. The log-based metrics and the alerts count by this. */
export type GeminiErrorKind = "timeout" | "rate_limit" | "unavailable" | "schema" | "not_configured" | "other";

export function geminiErrorKind(error: unknown): GeminiErrorKind {
  if (error instanceof GeminiSchemaError) return "schema";
  if (error instanceof GeminiNotConfiguredError) return "not_configured";
  if (!error || typeof error !== "object") return "other";
  const { status, name, code, message } = error as { status?: unknown; name?: unknown; code?: unknown; message?: unknown };
  const text = typeof message === "string" ? message : "";
  if (name === "AbortError" || name === "TimeoutError" || status === 408 || status === 504 || code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT" || /timed? ?out|DEADLINE_EXCEEDED/i.test(text)) return "timeout";
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(text)) return "rate_limit";
  if ((typeof status === "number" && status >= 500) || /UNAVAILABLE|overloaded|fetch failed|socket hang up/i.test(text) || code === "ECONNRESET" || code === "EAI_AGAIN" || code === "UND_ERR_SOCKET") return "unavailable";
  return "other";
}

/** Pulls the JSON out of a reply, tolerating a Markdown code fence around it. */
export function parseJsonReply(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  return JSON.parse(fenced?.[1] ?? trimmed);
}

// ---------------------------------------------------------------------------------------------------------
// The client
// ---------------------------------------------------------------------------------------------------------

export function createGeminiClient(
  config: Config["gemini"],
  onUsage?: (usage: GeminiUsage) => Promise<void>,
  deps: GeminiClientDeps = {},
): GeminiClient {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = deps.random ?? Math.random;
  let transport = deps.transport;
  const getTransport = (): GeminiTransport => {
    if (!transport) {
      if (!config.apiKey) throw new GeminiNotConfiguredError();
      transport = sdkTransport(config.apiKey);
    }
    return transport;
  };

  const total = new Semaphore(Math.max(1, config.concurrencyTotal));
  const perVisit = new Map<string, Semaphore>();

  /** Runs `task` inside both caps. The per-visit cap is taken first, so one big visit cannot fill the total queue. */
  async function limited<R>(visitId: string | null, task: () => Promise<R>): Promise<R> {
    let visitCap: Semaphore | undefined;
    if (visitId) {
      visitCap = perVisit.get(visitId);
      if (!visitCap) {
        visitCap = new Semaphore(Math.max(1, config.concurrencyPerVisit));
        perVisit.set(visitId, visitCap);
      }
      await visitCap.acquire();
    }
    try {
      await total.acquire();
      try {
        return await task();
      } finally {
        total.release();
      }
    } finally {
      if (visitId && visitCap) {
        visitCap.release();
        if (visitCap.idle) perVisit.delete(visitId);
      }
    }
  }

  /** One request with retries for rate-limit and busy errors. The wait doubles each time, with some randomness. */
  async function callWithRetry(request: GeminiTransportRequest, step: GeminiUsage["step"]): Promise<GeminiTransportReply> {
    const send = getTransport();
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await send(request);
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !isRetryableGeminiError(error)) throw error;
        const wait = Math.round(Math.min(MAX_WAIT_MS, BASE_WAIT_MS * 2 ** (attempt - 1)) * (0.5 + random() * 0.5));
        log.warn(`Gemini call failed (${geminiErrorKind(error)}), retrying in ${wait}ms`, { event: "gemini_retry", step, model: request.model, attempt, errorKind: geminiErrorKind(error), waitMs: wait, error });
        await sleep(wait);
      }
    }
  }

  /** One line per call, also for failed ones. The dashboard and the alerts are built on these lines. */
  function logCall(usage: GeminiUsage, failure?: unknown): void {
    const fields = { event: "gemini_call", step: usage.step, model: usage.model, inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, durationMs: usage.durationMs, ...(usage.visitId ? { visitId: usage.visitId } : {}) };
    if (failure === undefined) log.info(`Gemini ${usage.step} ok in ${usage.durationMs}ms`, { ...fields, outcome: "ok" });
    else log.error(`Gemini ${usage.step} failed (${geminiErrorKind(failure)}) after ${usage.durationMs}ms`, { ...fields, outcome: "error", errorKind: geminiErrorKind(failure), error: failure });
  }

  async function report(usage: GeminiUsage): Promise<void> {
    if (!onUsage) return;
    try {
      await onUsage(usage);
    } catch (error) {
      log.warn("Could not store the Gemini usage record", { event: "usage_write_failed", error });
    }
  }

  return {
    async generateJson<T>(request: GenerateJsonRequest<T>): Promise<{ data: T; usage: GeminiUsage }> {
      await deps.beforeCall?.(request.visitId);
      const model = config.models[request.tier];
      const jsonSchema = z.toJSONSchema(request.schema, { target: "draft-7", io: "input", unrepresentable: "any" });
      delete (jsonSchema as { $schema?: unknown }).$schema;

      return limited(request.visitId, async () => {
        const started = Date.now();
        let inputTokens = 0;
        let outputTokens = 0;
        let prompt = request.prompt;
        let lastProblem = "";
        let failure: unknown;
        let succeeded = false;
        try {
          // Two tries: the second one tells the model what was wrong with its first reply.
          for (let attempt = 1; attempt <= 2; attempt += 1) {
            const reply = await callWithRetry(
              {
                model,
                system: request.system,
                prompt,
                images: request.images,
                jsonSchema,
                thinkingBudget: request.thinkingBudget,
                thinkingLevel: request.thinkingLevel,
                maxOutputTokens: request.maxOutputTokens,
              },
              request.step,
            );
            inputTokens += reply.inputTokens;
            outputTokens += reply.outputTokens;

            let parsed: unknown;
            try {
              parsed = parseJsonReply(reply.text);
            } catch {
              lastProblem = "The reply was not valid JSON.";
              prompt = `${request.prompt}\n\nYour previous reply could not be used: ${lastProblem} Reply again with JSON only.`;
              continue;
            }
            const checked = request.schema.safeParse(parsed);
            if (checked.success) {
              const usage: GeminiUsage = { visitId: request.visitId, step: request.step, model, inputTokens, outputTokens, durationMs: Date.now() - started };
              succeeded = true;
              return { data: checked.data, usage };
            }
            lastProblem = z.prettifyError(checked.error).slice(0, 600);
            prompt = `${request.prompt}\n\nYour previous reply did not match the required JSON schema:\n${lastProblem}\nReply again and follow the schema exactly.`;
          }
          throw new GeminiSchemaError(`Gemini reply did not match the schema for step ${request.step}: ${lastProblem}`);
        } catch (error) {
          failure = error;
          throw error;
        } finally {
          const usage: GeminiUsage = { visitId: request.visitId, step: request.step, model, inputTokens, outputTokens, durationMs: Date.now() - started };
          logCall(usage, succeeded ? undefined : (failure ?? new Error("The call ended without a result.")));
          // Tokens are reported for failed calls too, because they were still paid for.
          if (inputTokens + outputTokens > 0) await report(usage);
        }
      });
    },

    async probe(model: string): Promise<void> {
      await getTransport()({ model, prompt: "Reply with the word ok." });
    },

    async generateImage(request: { prompt: string }): Promise<GeminiImage> {
      const model = config.models.image;
      return limited(null, async () => {
        const started = Date.now();
        const reply = await callWithRetry({ model, prompt: request.prompt, wantImage: true }, "eval");
        await report({ visitId: null, step: "eval", model, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens, durationMs: Date.now() - started });
        if (!reply.image) throw new Error("Gemini returned no image.");
        return reply.image;
      });
    },
  };
}
