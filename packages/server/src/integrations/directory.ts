/**
 * The CRM integrations and their API keys. An admin creates an integration on the Admin page and gets its key
 * once. Only the SHA-256 of the key is stored, so a copy of the database does not let anybody in. The keys are
 * 24 random bytes, so a plain hash is enough: there is nothing to guess.
 *
 * Rows are only added: the newest row of an integration counts, and `revoked` switches it off. The table is read
 * at most every 30 seconds per server copy. A key that is not known is looked up fresh once (at most every two
 * seconds), so a key made a moment ago on another copy works at once.
 */
import { createHash, randomBytes } from "node:crypto";
import { WEBHOOK_EVENTS, type WebhookEvent } from "@onsite/shared";
import { log } from "../log";
import type { ClickHouseStore, IntegrationRow } from "../partners/clickhouse";

const CACHE_MS = 30_000;
const MISS_REFRESH_MS = 2_000;
const KEY_PREFIX = "osa_";

export const hashKey = (key: string): string => createHash("sha256").update(key).digest("hex");
const newKey = () => `${KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
const newSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;
const newIntegrationId = () => `int_${randomBytes(9).toString("base64url").replace(/[-_]/g, "x").toLowerCase()}`;

export type IntegrationInput = { name: string; webhookUrl: string | null; events: WebhookEvent[]; autoPrep: boolean; prepDaysBefore: number | null; createUsers: boolean };
export type IntegrationDirectory = ReturnType<typeof createIntegrationDirectory>;

/**
 * Checks a webhook address as far as its text goes: https, a host name, no sign-in data in it. Plain http is
 * only taken outside production, for a test receiver on the developer's machine. Where the name points is
 * checked when a webhook is sent (webhooks.ts). Returns the tidy address, or null.
 */
export function cleanWebhookUrl(value: string, allowHttp: boolean): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return null;
  if (url.username || url.password || !url.hostname) return null;
  url.hash = "";
  return url.toString();
}

export function createIntegrationDirectory(options: { store: Pick<ClickHouseStore, "listIntegrations" | "insert">; now?: () => number }) {
  const { store } = options;
  const now = options.now ?? Date.now;
  let cache: { at: number; rows: IntegrationRow[] } | null = null;

  const load = async (maxAgeMs: number): Promise<IntegrationRow[]> => {
    if (cache && now() - cache.at < maxAgeMs) return cache.rows;
    try {
      cache = { at: now(), rows: await store.listIntegrations() };
    } catch (error) {
      log.warn("The integrations table could not be read, using the last copy", { event: "integrations_read_failed", error });
      cache = { at: now(), rows: cache?.rows ?? [] };
    }
    return cache.rows;
  };
  const active = async (maxAgeMs = CACHE_MS) => (await load(maxAgeMs)).filter((row) => !row.revoked);
  const write = async (row: IntegrationRow) => {
    await store.insert("integrations", [row]);
    cache = null;
  };
  const stamp = (by: string | null) => ({ updatedBy: by, updatedAt: new Date(now()).toISOString() });

  return {
    /** The integrations that are in use, oldest first. */
    list: async (): Promise<IntegrationRow[]> => (await active(0)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    get: async (integrationId: string): Promise<IntegrationRow | null> => (await active()).find((row) => row.integrationId === integrationId) ?? null,
    /** The integration a key belongs to. Null for a key that is unknown, replaced or revoked. */
    findByKey: async (key: string): Promise<IntegrationRow | null> => {
      if (!key.startsWith(KEY_PREFIX) || key.length > 100) return null;
      const keyHash = hashKey(key);
      const match = (rows: IntegrationRow[]) => rows.find((row) => row.keyHash === keyHash) ?? null;
      return match(await active()) ?? match(await active(MISS_REFRESH_MS));
    },
    create: async (input: IntegrationInput, by: string | null): Promise<{ integration: IntegrationRow; apiKey: string }> => {
      const apiKey = newKey();
      const createdAt = new Date(now()).toISOString();
      const integration: IntegrationRow = { integrationId: newIntegrationId(), ...input, keyHash: hashKey(apiKey), keyPrefix: apiKey.slice(0, 8), webhookSecret: newSecret(), revoked: false, createdAt, ...stamp(by) };
      await write(integration);
      return { integration, apiKey };
    },
    update: async (current: IntegrationRow, input: IntegrationInput, by: string | null): Promise<IntegrationRow> => {
      const integration: IntegrationRow = { ...current, ...input, webhookSecret: current.webhookSecret ?? newSecret(), ...stamp(by) };
      await write(integration);
      return integration;
    },
    /** The old key stops working at once on this copy, and within half a minute on the others. */
    rotateKey: async (current: IntegrationRow, by: string | null): Promise<string> => {
      const apiKey = newKey();
      await write({ ...current, keyHash: hashKey(apiKey), keyPrefix: apiKey.slice(0, 8), ...stamp(by) });
      return apiKey;
    },
    revoke: (current: IntegrationRow, by: string | null) => write({ ...current, revoked: true, ...stamp(by) }),
  };
}

export const DEFAULT_EVENTS: WebhookEvent[] = [...WEBHOOK_EVENTS];
