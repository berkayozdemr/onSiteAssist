/**
 * ClickHouse client: all rows live here. Tables are defined in packages/server/db/schema.sql.
 * Owner: partners thread. Uses @clickhouse/client over HTTPS.
 *
 * Rows are append-only. Column names are the snake_case form of the camelCase fields in @onsite/shared
 * (visitId is visit_id). Nested values (answer value, fact source details, evidence) are stored as JSON strings.
 * The implementation converts in both directions, so the rest of the server only sees the shared types.
 */
import type { Answer, Fact, Flag, OutreachRequest, PhotoRecord, ProgressEvent, TranscriptSegment } from "@onsite/shared";
import type { Config } from "../config";
import { NotImplementedError } from "../errors";
import type { GeminiUsage } from "./gemini";

export type VisitRow = {
  visitId: string;
  /** Shown in the visit list. Optional so older rows still read. */
  name?: string | null;
  /** The checklist template, as JSON text. */
  checklistJson: string;
  homeownerPhone: string | null;
  createdAt: string;
};

export type SlotAssignmentRow = { visitId: string; runId: string; itemId: string; partId: string; photoIds: string[]; reason: string | null };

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
};

export interface ClickHouseStore {
  ping(): Promise<boolean>;
  insert<T extends keyof Tables>(table: T, rows: Tables[T][]): Promise<void>;
  /** Raw read. `params` are bound as ClickHouse query parameters, never concatenated into the SQL. */
  query<Row>(sql: string, params?: Record<string, unknown>): Promise<Row[]>;

  // --- reads the API and the pipeline need. Each returns shared types, already converted from rows.
  getVisit(visitId: string): Promise<VisitRow | null>;
  listPhotos(visitId: string): Promise<PhotoRecord[]>;
  /** Cached step 2 result for a file, from any visit. */
  findPhotoByHash(fileHash: string): Promise<PhotoRecord | null>;
  listSegments(visitId: string): Promise<TranscriptSegment[]>;
  listFacts(visitId: string): Promise<Fact[]>;
  /** The highest version per item (and part). */
  latestAnswers(visitId: string): Promise<Answer[]>;
  latestFlags(visitId: string): Promise<Flag[]>;
  /** Progress rows after `afterSeq`, for the live stream. */
  listProgress(visitId: string, runId: string, afterSeq: number): Promise<ProgressEvent[]>;
}

export function createClickHouseStore(_config: Config["clickhouse"]): ClickHouseStore {
  const stub = (name: string) => async (): Promise<never> => {
    throw new NotImplementedError(`partners/clickhouse.${name}`);
  };
  return {
    ping: async () => false,
    insert: stub("insert"),
    query: stub("query"),
    getVisit: stub("getVisit"),
    listPhotos: stub("listPhotos"),
    findPhotoByHash: stub("findPhotoByHash"),
    listSegments: stub("listSegments"),
    listFacts: stub("listFacts"),
    latestAnswers: stub("latestAnswers"),
    latestFlags: stub("latestFlags"),
    listProgress: stub("listProgress"),
  };
}
