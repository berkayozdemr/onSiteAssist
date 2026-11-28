/**
 * The two reads the visit routes need that ClickHouseStore has no method for: the list of visits and the
 * latest run of a visit. Against ClickHouse they use `store.query` with bound parameters. Against the
 * in-memory store they read its arrays.
 */
import { ProgressEventSchema, type ProgressEvent, type RunState } from "@onsite/shared";
import type { ClickHouseStore } from "../partners";
import type { VisitRow } from "../partners/clickhouse";
import { MemoryStore } from "./memoryStore";

const MAX_VISITS = 50;
/** A run with no new progress for this long is taken as crashed, so it can be started again. */
const STALE_RUN_MS = 10 * 60 * 1000;

export async function listVisits(store: ClickHouseStore): Promise<VisitRow[]> {
  if (store instanceof MemoryStore) {
    return [...store.tables.visits].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_VISITS);
  }
  const rows = await store.query<{ visit_id: string }>(`SELECT visit_id FROM visits ORDER BY created_at DESC LIMIT ${MAX_VISITS}`);
  const visits = await Promise.all(rows.map((row) => store.getVisit(row.visit_id)));
  return visits.filter((visit): visit is VisitRow => visit !== null);
}

async function lastProgressEvent(store: ClickHouseStore, visitId: string): Promise<ProgressEvent | null> {
  if (store instanceof MemoryStore) {
    return store.tables.progress_events.findLast((event) => event.visitId === visitId) ?? null;
  }
  const rows = await store.query<{ event_json: string }>(
    "SELECT event_json FROM progress_events WHERE visit_id = {visitId:String} ORDER BY at DESC, seq DESC LIMIT 1",
    { visitId },
  );
  const parsed = rows[0] ? ProgressEventSchema.safeParse(JSON.parse(rows[0].event_json)) : null;
  return parsed?.success ? parsed.data : null;
}

export function runStateOf(last: ProgressEvent | null, now = Date.now()): RunState | null {
  if (!last) return null;
  if (last.type === "run_completed") return { runId: last.runId, status: "completed" };
  if (last.type === "run_failed") return { runId: last.runId, status: "failed", error: last.error };
  if (now - Date.parse(last.at) > STALE_RUN_MS) return { runId: last.runId, status: "failed", error: "The run stopped without finishing." };
  return { runId: last.runId, status: "running" };
}

export async function latestRun(store: ClickHouseStore, visitId: string): Promise<RunState | null> {
  return runStateOf(await lastProgressEvent(store, visitId));
}

/** Finds a photo when only its id is known. */
export async function findPhotoVisitId(store: ClickHouseStore, photoId: string): Promise<string | null> {
  if (store instanceof MemoryStore) return store.tables.photos.find((photo) => photo.photoId === photoId)?.visitId ?? null;
  const rows = await store.query<{ visit_id: string }>("SELECT visit_id FROM photos WHERE photo_id = {photoId:String} LIMIT 1", { photoId });
  return rows[0]?.visit_id ?? null;
}
