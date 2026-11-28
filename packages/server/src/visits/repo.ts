/**
 * The latest run of a visit, worked out from its stored progress events. ClickHouseStore has no method for
 * this, so it uses `store.query` with a bound parameter, or the arrays of the in-memory store.
 */
import { ProgressEventSchema, type ProgressEvent, type RunState } from "@onsite/shared";
import type { ClickHouseStore } from "../partners";

/** A run with no new progress for this long is taken as crashed, so it can be started again. */
const STALE_RUN_MS = 10 * 60 * 1000;

type WithTables = { tables: { progress_events: ProgressEvent[] } };
const hasTables = (store: object): store is WithTables => "tables" in store;

async function lastProgressEvent(store: ClickHouseStore, visitId: string): Promise<ProgressEvent | null> {
  if (hasTables(store)) return store.tables.progress_events.findLast((event) => event.visitId === visitId) ?? null;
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
