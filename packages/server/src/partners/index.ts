import { createBudget, type Budget } from "../budget";
import { type Config } from "../config";
import { logContext } from "../log";
import { createClickHouseStore, type ClickHouseStore } from "./clickhouse";
import { createGeminiClient, type GeminiClient } from "./gemini";
import { createGradiumClient, type GradiumClient } from "./gradium";
import { createLocks, type Locks } from "./locks";
import { createPhotoStorage, type PhotoStorage } from "./storage";
import { createTavilyClient, type TavilyClient } from "./tavily";
import { createVonageClient, type VonageClient } from "./vonage";
import { createWhatsAppClient, type WhatsAppClient } from "./vonageMessages";

/** Everything outside our own code. Passed into the pipeline and the routes, so tests can pass fakes. */
export type Partners = {
  gemini: GeminiClient;
  store: ClickHouseStore;
  storage: PhotoStorage;
  /** Claims only one caller can win, shared by every server copy. See locks.ts. */
  locks: Locks;
  gradium: GradiumClient;
  vonage: VonageClient;
  whatsapp: WhatsAppClient;
  tavily: TavilyClient;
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
    locks: createLocks(config.storage),
    gradium: createGradiumClient(config.gradium),
    vonage: createVonageClient(config.vonage),
    whatsapp: createWhatsAppClient(config.whatsapp),
    tavily: createTavilyClient(config.tavily),
  };
}

export type { ClickHouseStore, GeminiClient, GradiumClient, PhotoStorage, TavilyClient, VonageClient, WhatsAppClient };
