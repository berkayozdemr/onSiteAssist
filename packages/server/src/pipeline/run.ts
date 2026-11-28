/**
 * Runs the steps in order, full or partial. This is the only entry point the API, the fix loop and the eval
 * runner use, so all three run exactly the same pipeline.
 *
 * Full run:    1, then 2 and 4 side by side, then 3, 5, 6, 7, 8.
 * Partial run: see RunRequest and architecture section 4, "What gets re-run after a fix".
 *
 * Rules for the implementation:
 *   - The server keeps nothing in memory between requests. Read state from the store, write new rows back.
 *   - Refuse to start when a run for the same visit is in progress.
 *   - Emit run_started, step_started, step_progress, step_completed and run_completed or run_failed.
 *   - Every step is safe to repeat, so a crashed run can simply be started again.
 */
import { newId, type Output } from "@onsite/shared";
import type { Config } from "../config";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";
import type { RunRequest } from "./types";

export type RunHandle = { visitId: string; runId: string };

/** Starts a run and returns at once. Progress arrives through the stored progress events. */
export function startRun(_deps: { config: Config; partners: Partners }, request: RunRequest): RunHandle {
  const handle = { visitId: request.visitId, runId: newId("r") };
  throw new NotImplementedError(`pipeline/run.startRun (${handle.runId})`);
}

/** Runs to the end and returns the output. Used by the eval runner and by startRun. */
export async function runPipeline(_deps: { config: Config; partners: Partners }, _request: RunRequest): Promise<Output> {
  throw new NotImplementedError("pipeline/run.runPipeline");
}
