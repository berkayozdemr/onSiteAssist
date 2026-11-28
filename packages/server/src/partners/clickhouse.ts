/**
 * ClickHouse client: all rows live here. Tables are defined in packages/server/db/schema.sql.
 * Owner: partners thread. Uses @clickhouse/client over HTTPS.
 *
 * Rows are append-only. Column names are the snake_case form of the camelCase fields in @onsite/shared
 * (visitId is visit_id). Nested values (answer value, fact source details, evidence) are stored as JSON strings.
 * The implementation converts in both directions (clickhouseRows.ts), so the rest of the server only sees the
 * shared types.
 *
 * Without CLICKHOUSE_URL the server uses an in-memory store with the same interface (memoryStore.ts), so the
 * app runs locally and in tests without a database. Its data is gone when the process stops.
 */
import { createClient, type ClickHouseClient } from "@clickhouse/client";
import type { Answer, Fact, Flag, OutreachRequest, PhotoRecord, ProgressEvent, Role, TranscriptSegment, VisitClosure } from "@onsite/shared";
import type { VisitAddress, VisitAssignee, WebhookEvent } from "@onsite/shared";
import type { Config } from "../config";
import { fromRow, toRow, type Row } from "./clickhouseRows";
import type { GeminiUsage } from "./gemini";
import { createMemoryStore } from "./memoryStore";

export type VisitRow = {
  visitId: string;
  /** Shown in the visit list. Optional so older rows still read. */
  name?: string | null;
  /** The checklist template, as JSON text. */
  checklistJson: string;
  homeownerPhone: string | null;
  /** The house the visit is at. Optional so older rows still read. */
  address?: VisitAddress | null;
  createdAt: string;
  // --- set for a visit a CRM pushed in (integrations/). A changed appointment is a new row with a later updatedAt.
  /** The CRM's own id of the appointment. */
  externalId?: string | null;
  integrationId?: string | null;
  customer?: VisitCustomer | null;
  appointmentAt?: string | null;
  /** The user the CRM assigned, as known when the appointment came in. `phone` is digits only. */
  assignee?: VisitAssignee | null;
  updatedAt?: string | null;
};

/** What the CRM said about the customer, next to the phone number in `homeownerPhone`. */
export type VisitCustomer = { name: string; email: string | null; language: string | null };

export type SlotAssignmentRow = { visitId: string; runId: string; itemId: string; partId: string; photoIds: string[]; reason: string | null };

/** One cached web lookup. cacheKey is "rule:<topic>" or "nameplate:<brand> <model>". */
export type WebLookupRow = { cacheKey: string; query: string; resultsJson: string };

/** One change to a person who may sign in. The newest row of a phone number counts. `phone` is digits only, with country code. */
export type UserRow = { phone: string; name: string | null; email?: string | null; role: Role; removed: boolean; updatedBy: string | null; updatedAt: string };

/**
 * One change to a CRM integration. The newest row of an integration counts. The API key itself is never stored,
 * only its SHA-256. The webhook secret is stored as it is, because the server signs with it.
 */
export type IntegrationRow = {
  integrationId: string;
  name: string;
  keyHash: string;
  keyPrefix: string;
  webhookUrl: string | null;
  webhookSecret: string | null;
  events: WebhookEvent[];
  autoPrep: boolean;
  /** Days before the appointment at which the pre-visit questions go out. Null: when the appointment comes in. */
  prepDaysBefore?: number | null;
  createUsers: boolean;
  revoked: boolean;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string;
};

/** One webhook that was sent or given up on, after its last try. */
export type WebhookDeliveryRow = { deliveryId: string; integrationId: string; visitId: string | null; event: string; ok: boolean; status: number | null; attempts: number; error: string | null; at: string };

/** One saved value of a setting an admin can change (settings.ts). The newest row of a key counts. */
export type SettingRow = { key: string; value: string; updatedBy: string | null; updatedAt: string };

/** Table name to the row type written to it. */
export type Tables = {
  visits: VisitRow;
  photos: PhotoRecord;
  transcript_segments: TranscriptSegment;
  facts: Fact;
  answers: Answer;
  slot_assignments: SlotAssignmentRow;
  flags: Flag & { visitId: string; runId: string };
  progress_events: ProgressEvent;
  outreach: OutreachRequest;
  llm_calls: GeminiUsage & { runId: string | null };
  web_lookups: WebLookupRow;
  users: UserRow;
  settings: SettingRow;
  visit_closures: VisitClosure & { visitId: string };
  integrations: IntegrationRow;
  webhook_deliveries: WebhookDeliveryRow;
};

/** How to find homeowner requests. Exactly one field is used, the first that is set. */
export type OutreachLookup = { requestId?: string; token?: string; vonageMessageId?: string; homeownerPhone?: string };

export interface ClickHouseStore {
  ping(): Promise<boolean>;
  insert<T extends keyof Tables>(table: T, rows: Tables[T][]): Promise<void>;
  /**
   * Raw read. `params` are bound as ClickHouse query parameters ({name:Type} in the SQL), never concatenated
   * into the SQL. Rows come back as ClickHouse returns them, in snake_case. Not available in the in-memory store.
   */
  query<Row>(sql: string, params?: Record<string, unknown>): Promise<Row[]>;
  /** Adds columns and tables that are newer than the first setup. Safe on every start. Does nothing in the in-memory store. */
  ensureColumns(): Promise<void>;

  // --- reads the API and the pipeline need. Each returns shared types, already converted from rows.
  getVisit(visitId: string): Promise<VisitRow | null>;
  /** All visits, newest first. */
  listVisits(): Promise<VisitRow[]>;
  /** The latest row of each photo of the visit, in upload order. */
  listPhotos(visitId: string): Promise<PhotoRecord[]>;
  getPhoto(photoId: string): Promise<PhotoRecord | null>;
  /** Cached step 2 result for a file, from any visit. Only analysed rows count. */
  findPhotoByHash(fileHash: string): Promise<PhotoRecord | null>;
  /** The latest row of each segment, ordered by segment index. */
  listSegments(visitId: string): Promise<TranscriptSegment[]>;
  listFacts(visitId: string): Promise<Fact[]>;
  /** The highest version per item (and part). */
  latestAnswers(visitId: string): Promise<Answer[]>;
  /** The flags of the visit's latest run. */
  latestFlags(visitId: string): Promise<Flag[]>;
  /** Progress rows after `afterSeq`, for the live stream. */
  listProgress(visitId: string, runId: string, afterSeq: number): Promise<ProgressEvent[]>;
  /** The current state of every homeowner request of the visit, newest first. */
  listOutreach(visitId: string): Promise<OutreachRequest[]>;
  /** The current state of the requests that match, newest first. */
  findOutreach(by: OutreachLookup): Promise<OutreachRequest[]>;
  /** The newest "done" or "open" record of the visit, from the final check before leaving. */
  latestClosure(visitId: string): Promise<VisitClosure | null>;
  /** The newest cached web lookup for a key. */
  getWebLookup(cacheKey: string): Promise<(WebLookupRow & { at: string }) | null>;
  /** The newest row of every phone number, removed ones included. See users.ts. */
  listUsers(): Promise<UserRow[]>;
  /** The newest row of every setting. See settings.ts. */
  listSettings(): Promise<SettingRow[]>;
  /** The newest row of every integration, revoked ones included. See integrations/directory.ts. */
  listIntegrations(): Promise<IntegrationRow[]>;
  /** The last webhooks of every integration, newest first, at most `perIntegration` each. */
  listWebhookDeliveries(perIntegration: number): Promise<WebhookDeliveryRow[]>;
  /**
   * Removes every row of a visit from every table, for erasure and retention (privacy/erase.ts). The one place
   * where rows are not only added. Safe to repeat.
   */
  deleteVisit(visitId: string): Promise<void>;
  /** The newest rows of the settings table, newest first: who changed what. */
  listSettingChanges(limit: number): Promise<SettingRow[]>;
}

/**
 * Every table that holds rows of one visit. A new table with a visit_id column must be added here, or its
 * rows outlive the visit. The visits table goes last: while it is there, a delete that stopped half way is
 * found again and finished by the next retention sweep.
 */
export const VISIT_TABLES = ["photos", "transcript_segments", "facts", "answers", "slot_assignments", "flags", "progress_events", "outreach", "llm_calls", "visit_closures", "webhook_deliveries", "visits"] as const satisfies readonly (keyof Tables)[];

export function createClickHouseStore(config: Config["clickhouse"]): ClickHouseStore {
  if (!config.url) {
    console.warn("CLICKHOUSE_URL is not set: using the in-memory store. Data is lost when the server stops.");
    return createMemoryStore();
  }
  return createRealStore(
    createClient({
      url: config.url,
      username: config.user,
      password: config.password ?? "",
      database: config.database,
      request_timeout: 30_000,
      clickhouse_settings: {
        // Accept and return ISO times ("2026-11-28T16:00:00.000Z"), which is what the shared types use.
        date_time_input_format: "best_effort",
        date_time_output_format: "iso",
        // Many small inserts (progress events, answers) are batched by the server. We still wait for the write.
        async_insert: 1,
        wait_for_async_insert: 1,
        // A read right after a write must see it, whichever replica answers.
        select_sequential_consistency: "1",
        // A column the table does not have yet is left out and never fails the insert. See ensureColumns.
        input_format_skip_unknown_fields: 1,
      },
    }),
  );
}

/** Columns and tables added after the first setup. The same statements are in db/schema.sql. */
const NEWER_COLUMNS = [
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS address_json Nullable(String)",
  // Visits a CRM pushes in (integrations/).
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS external_id Nullable(String)",
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS integration_id Nullable(String)",
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS customer_json Nullable(String)",
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS appointment_at Nullable(DateTime64(3, 'UTC'))",
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS assignee_json Nullable(String)",
  "ALTER TABLE visits ADD COLUMN IF NOT EXISTS updated_at Nullable(DateTime64(3, 'UTC'))",
  "ALTER TABLE outreach ADD COLUMN IF NOT EXISTS channel Nullable(String)",
  "ALTER TABLE outreach ADD COLUMN IF NOT EXISTS chat_json Nullable(String)",
  "ALTER TABLE outreach ADD COLUMN IF NOT EXISTS prep_json Nullable(String)",
  // A whole table that is newer than the first deploy: the leave-site gate's records.
  `CREATE TABLE IF NOT EXISTS visit_closures (visit_id String, status LowCardinality(String), override_reason Nullable(String), open_gaps_json String DEFAULT '[]', at DateTime64(3, 'UTC')) ENGINE = MergeTree ORDER BY (visit_id, at)`,
  `CREATE TABLE IF NOT EXISTS users
   (phone String, name Nullable(String), role LowCardinality(String), removed Bool DEFAULT false, updated_by Nullable(String), updated_at DateTime64(3, 'UTC') DEFAULT now64(3))
   ENGINE = MergeTree ORDER BY (phone, updated_at)`,
  `CREATE TABLE IF NOT EXISTS settings
   (key String, value String, updated_by Nullable(String), updated_at DateTime64(3, 'UTC') DEFAULT now64(3))
   ENGINE = MergeTree ORDER BY (key, updated_at)`,
  "ALTER TABLE users ADD COLUMN IF NOT EXISTS email Nullable(String)",
  `CREATE TABLE IF NOT EXISTS integrations
   (integration_id String, name String, key_hash String, key_prefix String, webhook_url Nullable(String), webhook_secret Nullable(String),
    events Array(String), auto_prep Bool DEFAULT false, prep_days_before Nullable(UInt8), create_users Bool DEFAULT false, revoked Bool DEFAULT false,
    created_at DateTime64(3, 'UTC'), updated_by Nullable(String), updated_at DateTime64(3, 'UTC') DEFAULT now64(3))
   ENGINE = MergeTree ORDER BY (integration_id, updated_at)`,
  `CREATE TABLE IF NOT EXISTS webhook_deliveries
   (delivery_id String, integration_id String, visit_id Nullable(String), event LowCardinality(String), ok Bool, status Nullable(UInt16),
    attempts UInt8, error Nullable(String), at DateTime64(3, 'UTC'))
   ENGINE = MergeTree ORDER BY (integration_id, at) TTL toDateTime(at) + INTERVAL 30 DAY`,
];

/** Which row of a visit counts: the one changed last. A visit that was never changed has no updated_at. */
const VISIT_VERSION = "ifNull(updated_at, created_at)";

/** Exported for tests, which pass a fake client. */
export function createRealStore(client: Pick<ClickHouseClient, "ping" | "insert" | "query"> & Partial<Pick<ClickHouseClient, "command">>): ClickHouseStore {
  const query = async <R>(sql: string, params?: Record<string, unknown>): Promise<R[]> => {
    const result = await client.query({ query: sql, query_params: params, format: "JSONEachRow" });
    return (await result.json()) as R[];
  };
  const rows = (sql: string, params?: Record<string, unknown>) => query<Row>(sql, params);

  const outreachColumn = (by: OutreachLookup): [string, string] | null =>
    by.requestId ? ["request_id", by.requestId]
    : by.token ? ["token", by.token]
    : by.vonageMessageId ? ["vonage_message_id", by.vonageMessageId]
    : by.homeownerPhone ? ["homeowner_phone", by.homeownerPhone]
    : null;

  return {
    ping: async () => (await client.ping()).success,

    insert: async (table, values) => {
      if (values.length === 0) return;
      const convert = toRow[table] as (value: (typeof values)[number]) => Row;
      await client.insert({ table, values: values.map(convert), format: "JSONEachRow" });
    },

    query,
    ensureColumns: async () => {
      for (const statement of NEWER_COLUMNS) await client.command?.({ query: statement });
    },

    getVisit: async (visitId) => {
      const found = await rows(`SELECT * FROM visits WHERE visit_id = {visitId:String} ORDER BY ${VISIT_VERSION} DESC LIMIT 1`, { visitId });
      return found[0] ? fromRow.visit(found[0]) : null;
    },
    listVisits: async () => (await rows(`SELECT * FROM (SELECT * FROM visits ORDER BY ${VISIT_VERSION} DESC LIMIT 1 BY visit_id) ORDER BY created_at DESC`)).map(fromRow.visit),

    listPhotos: async (visitId) =>
      (
        await rows(
          `SELECT * FROM (SELECT * FROM photos WHERE visit_id = {visitId:String} ORDER BY inserted_at DESC LIMIT 1 BY photo_id)
           ORDER BY uploaded_at, photo_id`,
          { visitId },
        )
      ).map(fromRow.photo),
    getPhoto: async (photoId) => {
      const found = await rows("SELECT * FROM photos WHERE photo_id = {photoId:String} ORDER BY inserted_at DESC LIMIT 1", { photoId });
      return found[0] ? fromRow.photo(found[0]) : null;
    },
    findPhotoByHash: async (fileHash) => {
      const found = await rows(
        "SELECT * FROM photos WHERE file_hash = {fileHash:String} AND analyzed_at IS NOT NULL ORDER BY inserted_at DESC LIMIT 1",
        { fileHash },
      );
      return found[0] ? fromRow.photo(found[0]) : null;
    },

    listSegments: async (visitId) =>
      (
        await rows(
          `SELECT * FROM (SELECT * FROM transcript_segments WHERE visit_id = {visitId:String} ORDER BY inserted_at DESC LIMIT 1 BY segment_index)
           ORDER BY segment_index`,
          { visitId },
        )
      ).map(fromRow.segment),

    listFacts: async (visitId) =>
      (
        await rows(
          `SELECT * FROM (SELECT * FROM facts WHERE visit_id = {visitId:String} LIMIT 1 BY fact_id)
           ORDER BY created_at, fact_id`,
          { visitId },
        )
      ).map(fromRow.fact),

    latestAnswers: async (visitId) =>
      (
        await rows("SELECT * FROM answers WHERE visit_id = {visitId:String} ORDER BY version DESC, created_at DESC LIMIT 1 BY item_id, part_id", {
          visitId,
        })
      ).map(fromRow.answer),

    latestFlags: async (visitId) =>
      (
        await rows(
          `SELECT * FROM flags
           WHERE visit_id = {visitId:String}
             AND run_id = (SELECT argMax(run_id, created_at) FROM flags WHERE visit_id = {visitId:String})
           ORDER BY created_at, rule_id`,
          { visitId },
        )
      ).map(fromRow.flag),

    listProgress: async (visitId, runId, afterSeq) =>
      (
        await rows(
          `SELECT event_json FROM progress_events
           WHERE visit_id = {visitId:String} AND run_id = {runId:String} AND seq > {afterSeq:UInt32}
           ORDER BY seq LIMIT 1 BY seq`,
          { visitId, runId, afterSeq },
        )
      ).map(fromRow.progress),

    listOutreach: async (visitId) =>
      (await rows("SELECT * FROM outreach WHERE visit_id = {visitId:String} ORDER BY updated_at DESC LIMIT 1 BY request_id", { visitId }))
        .map(fromRow.outreach)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),

    findOutreach: async (by) => {
      const column = outreachColumn(by);
      if (!column) return [];
      // column[0] is one of four fixed names from outreachColumn, never user input. The value is bound.
      const found = await rows(
        `SELECT * FROM outreach
         WHERE request_id IN (SELECT request_id FROM outreach WHERE ${column[0]} = {value:String})
         ORDER BY updated_at DESC LIMIT 1 BY request_id`,
        { value: column[1] },
      );
      return found.map(fromRow.outreach).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    latestClosure: async (visitId) => {
      const found = await rows("SELECT * FROM visit_closures WHERE visit_id = {visitId:String} ORDER BY at DESC LIMIT 1", { visitId });
      return found[0] ? fromRow.closure(found[0]) : null;
    },

    getWebLookup: async (cacheKey) => {
      const found = await rows("SELECT * FROM web_lookups WHERE cache_key = {cacheKey:String} ORDER BY at DESC LIMIT 1", { cacheKey });
      return found[0] ? fromRow.webLookup(found[0]) : null;
    },

    listUsers: async () => (await rows("SELECT * FROM users ORDER BY updated_at DESC LIMIT 1 BY phone")).map(fromRow.user),
    listSettings: async () => (await rows("SELECT * FROM settings ORDER BY updated_at DESC LIMIT 1 BY key")).map(fromRow.setting),
    listIntegrations: async () => (await rows("SELECT * FROM integrations ORDER BY updated_at DESC LIMIT 1 BY integration_id")).map(fromRow.integration),
    listWebhookDeliveries: async (perIntegration) =>
      (await rows("SELECT * FROM webhook_deliveries ORDER BY at DESC LIMIT {perIntegration:UInt32} BY integration_id", { perIntegration })).map(fromRow.webhookDelivery),

    deleteVisit: async (visitId) => {
      if (!client.command) throw new Error("This ClickHouse client cannot delete rows.");
      // The table name is one of the fixed names above, never user input. The visit id is bound.
      for (const table of VISIT_TABLES) await client.command({ query: `DELETE FROM ${table} WHERE visit_id = {visitId:String}`, query_params: { visitId } });
    },
    listSettingChanges: async (limit) => (await rows("SELECT * FROM settings ORDER BY updated_at DESC LIMIT {limit:UInt32}", { limit })).map(fromRow.setting),
  };
}
