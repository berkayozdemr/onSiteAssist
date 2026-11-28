/**
 * The ClickHouseStore interface, held in memory. Used when CLICKHOUSE_URL is not set (local development) and
 * in tests. It follows the same rules as the real tables: rows are only added, and reads pick the latest row.
 */
import { answerKey } from "@onsite/shared";
import { VISIT_TABLES, type ClickHouseStore, type OutreachLookup, type Tables } from "./clickhouse";

type Stored = { [T in keyof Tables]: Tables[T][] };

export function createMemoryStore(): ClickHouseStore & { tables: Stored } {
  const tables: Stored = {
    visits: [],
    photos: [],
    transcript_segments: [],
    facts: [],
    answers: [],
    slot_assignments: [],
    flags: [],
    progress_events: [],
    outreach: [],
    llm_calls: [],
    web_lookups: [],
    users: [],
    settings: [],
    visit_closures: [],
    integrations: [],
    webhook_deliveries: [],
  };
  const webLookupTimes = new WeakMap<object, string>();

  /** The last row added for each key, in the order the keys first appeared. */
  const latestBy = <R>(rows: R[], key: (row: R) => string): R[] => {
    const latest = new Map<string, R>();
    for (const row of rows) latest.set(key(row), row);
    return [...latest.values()];
  };
  const latestOutreach = () => latestBy(tables.outreach, (o) => o.requestId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const matches = (by: OutreachLookup) => (o: Tables["outreach"]) =>
    by.requestId ? o.requestId === by.requestId
    : by.token ? o.token === by.token
    : by.vonageMessageId ? o.vonageMessageId === by.vonageMessageId
    : by.homeownerPhone ? o.homeownerPhone === by.homeownerPhone
    : false;

  return {
    tables,
    ping: async () => true,
    insert: async (table, rows) => {
      const copies = structuredClone(rows);
      if (table === "web_lookups") for (const row of copies) webLookupTimes.set(row, new Date().toISOString());
      (tables[table] as unknown[]).push(...copies);
    },
    query: async () => {
      throw new Error("The in-memory store has no SQL. Set CLICKHOUSE_URL, or use the typed read methods.");
    },
    ensureColumns: async () => {},
    getVisit: async (visitId) => tables.visits.findLast((v) => v.visitId === visitId) ?? null,
    listVisits: async () => latestBy(tables.visits, (v) => v.visitId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    listPhotos: async (visitId) =>
      latestBy(
        tables.photos.filter((p) => p.visitId === visitId),
        (p) => p.photoId,
      ).sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt) || a.photoId.localeCompare(b.photoId)),
    getPhoto: async (photoId) => tables.photos.findLast((p) => p.photoId === photoId) ?? null,
    findPhotoByHash: async (fileHash) => tables.photos.findLast((p) => p.fileHash === fileHash && p.analyzedAt !== null) ?? null,
    listSegments: async (visitId) =>
      latestBy(
        tables.transcript_segments.filter((s) => s.visitId === visitId),
        (s) => String(s.segmentIndex),
      ).sort((a, b) => a.segmentIndex - b.segmentIndex),
    listFacts: async (visitId) =>
      latestBy(
        tables.facts.filter((f) => f.visitId === visitId),
        (f) => f.factId,
      ),
    latestAnswers: async (visitId) => {
      const latest = new Map<string, Tables["answers"]>();
      for (const answer of tables.answers.filter((a) => a.visitId === visitId)) {
        const key = answerKey(answer);
        const current = latest.get(key);
        if (!current || answer.version >= current.version) latest.set(key, answer);
      }
      return [...latest.values()];
    },
    latestFlags: async (visitId) => {
      const ofVisit = tables.flags.filter((f) => f.visitId === visitId);
      const runId = ofVisit.at(-1)?.runId;
      return ofVisit.filter((f) => f.runId === runId).map(({ visitId: _visitId, runId: _runId, ...flag }) => flag);
    },
    listProgress: async (visitId, runId, afterSeq) =>
      tables.progress_events.filter((e) => e.visitId === visitId && e.runId === runId && e.seq > afterSeq).sort((a, b) => a.seq - b.seq),
    listOutreach: async (visitId) => latestOutreach().filter((o) => o.visitId === visitId),
    findOutreach: async (by) => {
      const ids = new Set(tables.outreach.filter(matches(by)).map((o) => o.requestId));
      return latestOutreach().filter((o) => ids.has(o.requestId));
    },
    latestClosure: async (visitId) => {
      const row = tables.visit_closures.findLast((c) => c.visitId === visitId);
      if (!row) return null;
      const { visitId: _visitId, ...closure } = row;
      return closure;
    },
    getWebLookup: async (cacheKey) => {
      const row = tables.web_lookups.findLast((w) => w.cacheKey === cacheKey);
      return row ? { ...row, at: webLookupTimes.get(row) ?? new Date().toISOString() } : null;
    },
    listUsers: async () => latestBy(tables.users, (u) => u.phone),
    listSettings: async () => latestBy(tables.settings, (s) => s.key),
    listIntegrations: async () => latestBy(tables.integrations, (i) => i.integrationId),
    listWebhookDeliveries: async (perIntegration) => {
      const taken = new Map<string, number>();
      return [...tables.webhook_deliveries].reverse().filter((d) => {
        const count = (taken.get(d.integrationId) ?? 0) + 1;
        taken.set(d.integrationId, count);
        return count <= perIntegration;
      });
    },
    deleteVisit: async (visitId) => {
      for (const table of VISIT_TABLES) {
        const kept = (tables[table] as { visitId?: string | null }[]).filter((row) => row.visitId !== visitId);
        (tables[table] as unknown[]).splice(0, Infinity, ...kept);
      }
    },
    listSettingChanges: async (limit) => [...tables.settings].reverse().slice(0, limit),
  };
}
