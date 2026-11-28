/**
 * An in-memory ClickHouseStore for development: the same interface as partners/clickhouse.ts, kept in arrays.
 * Used only when ClickHouse is not configured (see devFallback.ts), so the app runs with no keys at all.
 * Everything is lost when the server restarts.
 */
import { answerKey, type Answer, type Fact, type Flag, type PhotoRecord, type ProgressEvent, type TranscriptSegment } from "@onsite/shared";
import type { ClickHouseStore } from "../partners";
import type { Tables, VisitRow } from "../partners/clickhouse";

export class MemoryStore implements ClickHouseStore {
  readonly tables: { [T in keyof Tables]: Tables[T][] } = {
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
  };

  async ping(): Promise<boolean> {
    return true;
  }

  async insert<T extends keyof Tables>(table: T, rows: Tables[T][]): Promise<void> {
    this.tables[table].push(...structuredClone(rows));
  }

  async query<Row>(): Promise<Row[]> {
    throw new Error("The in-memory store cannot run SQL. Set CLICKHOUSE_URL to use ClickHouse.");
  }

  async getVisit(visitId: string): Promise<VisitRow | null> {
    return this.tables.visits.find((visit) => visit.visitId === visitId) ?? null;
  }

  /** The latest row per photo: a photo gets a second row once step 2 has analysed it. */
  async listPhotos(visitId: string): Promise<PhotoRecord[]> {
    const latest = new Map<string, PhotoRecord>();
    for (const photo of this.tables.photos) if (photo.visitId === visitId) latest.set(photo.photoId, photo);
    return [...latest.values()];
  }

  async findPhotoByHash(fileHash: string): Promise<PhotoRecord | null> {
    return this.tables.photos.findLast((photo) => photo.fileHash === fileHash && photo.analyzedAt !== null) ?? null;
  }

  async listSegments(visitId: string): Promise<TranscriptSegment[]> {
    const latest = new Map<number, TranscriptSegment>();
    for (const segment of this.tables.transcript_segments) if (segment.visitId === visitId) latest.set(segment.segmentIndex, segment);
    return [...latest.values()].sort((a, b) => a.segmentIndex - b.segmentIndex);
  }

  async listFacts(visitId: string): Promise<Fact[]> {
    return this.tables.facts.filter((fact) => fact.visitId === visitId);
  }

  async latestAnswers(visitId: string): Promise<Answer[]> {
    const latest = new Map<string, Answer>();
    for (const answer of this.tables.answers) {
      if (answer.visitId !== visitId) continue;
      const key = answerKey(answer);
      const current = latest.get(key);
      if (!current || answer.version >= current.version) latest.set(key, answer);
    }
    return [...latest.values()];
  }

  /** The flags of the latest run that wrote any. */
  async latestFlags(visitId: string): Promise<Flag[]> {
    const rows = this.tables.flags.filter((flag) => flag.visitId === visitId);
    const lastRunId = rows.at(-1)?.runId;
    return rows.filter((flag) => flag.runId === lastRunId).map(({ visitId: _visitId, runId: _runId, ...flag }) => flag);
  }

  async listProgress(visitId: string, runId: string, afterSeq: number): Promise<ProgressEvent[]> {
    return this.tables.progress_events
      .filter((event) => event.visitId === visitId && event.runId === runId && event.seq > afterSeq)
      .sort((a, b) => a.seq - b.seq);
  }
}
