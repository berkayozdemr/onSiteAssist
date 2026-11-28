import { createBudget, type Budget } from "../budget";
import { type Config } from "../config";
import { logContext } from "../log";
import { createClickHouseStore, type ClickHouseStore } from "./clickhouse";
import type { RunQueue } from "../pipeline/queue";
import { createGeminiClient, type GeminiClient } from "./gemini";
import { createGradiumClient, type GradiumClient } from "./gradium";
import { createPhotoStorage, type PhotoStorage } from "./storage";
import { createTavilyClient, type TavilyClient } from "./tavily";
import { createVonageClient, type VonageClient } from "./vonage";
import { createWhatsAppClient, type WhatsAppClient } from "./vonageMessages";

/** Everything outside our own code. Passed into the pipeline and the routes, so tests can pass fakes. */
export type Partners = {
  gemini: GeminiClient;
  store: ClickHouseStore;
  storage: PhotoStorage;
  gradium: GradiumClient;
  vonage: VonageClient;
  whatsapp: WhatsAppClient;
  tavily: TavilyClient;
  /** Carries full pipeline runs when a Cloud Tasks queue is configured. Without it runs execute in this process. */
  runQueue?: RunQueue;
  /** The cost limits. Absent in tests that do not need them. */
  budget?: Budget;
};

export function createPartners(config: Config): Partners {
  const store = createClickHouseStore(config.clickhouse);
  const budget = createBudget(config, store);
  return {
    store,
    budget,
    gemini: createGeminiClient(config.gemini, (usage) => store.insert("llm_calls", [{ ...usage, runId: logContext().runId ?? null }]), { beforeCall: budget.check }),
    storage: createPhotoStorage(config.storage),
    gradium: createGradiumClient(config.gradium),
    vonage: createVonageClient(config.vonage),
    whatsapp: createWhatsAppClient(config.whatsapp),
    tavily: createTavilyClient(config.tavily),
  };
}

export type { ClickHouseStore, GeminiClient, GradiumClient, PhotoStorage, TavilyClient, VonageClient, WhatsAppClient };
