/**
 * Gemini client: every model call in the system goes through here.
 * Owner: photo pipeline thread (first user). Uses the Google Gen AI SDK for JavaScript with structured JSON output.
 *
 * What the implementation must do:
 *   - Validate every JSON reply against the given Zod schema and retry once on a schema miss.
 *   - Retry "too many requests" and "model busy" with a growing wait.
 *   - Respect the per-visit and total concurrency caps from the config.
 *   - Write one llm_calls row per call (visit, step, model, tokens, duration) through `onUsage`.
 */
import type { PipelineStep } from "@onsite/shared";
import type { z } from "zod";
import type { Config } from "../config";
import { NotImplementedError } from "../errors";

/** fast: per-photo vision and camera hints. strong: transcript and item filling. Names live in config.ts. */
export type GeminiModelTier = "fast" | "strong";

export type GeminiImage = { mimeType: string; data: Uint8Array };

export type GeminiUsage = {
  visitId: string | null;
  /** The pipeline step, or the feature for calls outside the pipeline. */
  step: PipelineStep | "camera_hint" | "outreach" | "eval";
  model: string;
  inputTokens: number;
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
};

export interface GeminiClient {
  generateJson<T>(request: GenerateJsonRequest<T>): Promise<{ data: T; usage: GeminiUsage }>;
  /** Test photos for the eval harness only. */
  generateImage(request: { prompt: string }): Promise<GeminiImage>;
}

export function createGeminiClient(_config: Config["gemini"], _onUsage?: (usage: GeminiUsage) => Promise<void>): GeminiClient {
  return {
    generateJson: async () => {
      throw new NotImplementedError("partners/gemini.generateJson");
    },
    generateImage: async () => {
      throw new NotImplementedError("partners/gemini.generateImage");
    },
  };
}
