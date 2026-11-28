/**
 * The run queue. A full pipeline run takes minutes of Gemini calls. Started inside the request that asked for
 * it, the run would be lost whenever that server copy is replaced: a deploy, scaling down, a crash.
 *
 * With a queue the run becomes a task in Google Cloud Tasks. Cloud Tasks calls POST /internal/tasks/run on
 * any server copy, and the run executes inside that call:
 *   - Cloud Run keeps a copy alive while it is answering a request, so a deploy or scale-down waits for the run.
 *   - When the copy dies anyway, the call fails and Cloud Tasks sends it again. The run continues under the same
 *     run id. Every step is safe to repeat, and photos and transcript that were already read are not read again.
 *   - The queue's own limit on parallel calls caps how many runs hit Gemini at once.
 *
 * Only full runs go through the queue. Partial runs (one photo, one edit) take seconds and stay in the process.
 * Without RUN_QUEUE everything runs in the process, as in development. See docs/deployment.md.
 */
import { z } from "zod";
import type { Handler } from "hono";
import type { Config } from "../config";
import type { GoogleIdentity } from "../internal/google";
import { log } from "../log";
import type { Partners } from "../partners";
import { RunInProgressError, runPipeline } from "./run";

export const RUN_TASK_PATH = "/internal/tasks/run";
/** A little above Cloud Run's request timeout (600 s, scripts/deploy.sh), so Cloud Run answers first. */
const DISPATCH_DEADLINE = "630s";

export const RunTaskSchema = z.object({ visitId: z.string().min(1), runId: z.string().min(1) });
export type RunTask = z.infer<typeof RunTaskSchema>;

export interface RunQueue {
  /** Hands a full run to the queue. Rejects when the queue did not take it. */
  enqueue(task: RunTask): Promise<void>;
}

type QueueConfig = { runQueue: Config["runQueue"]; internalCaller: Config["internalCaller"]; publicBaseUrl: Config["publicBaseUrl"] };

/** Null when no queue is configured: runs then execute in the server process. */
export function createRunQueue(config: QueueConfig, google: GoogleIdentity, fetchFn: typeof fetch = fetch): RunQueue | null {
  const { name, projectId, location } = config.runQueue;
  if (!name || !projectId || !config.internalCaller) return null;
  const url = `https://cloudtasks.googleapis.com/v2/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(location)}/queues/${encodeURIComponent(name)}/tasks`;
  return {
    enqueue: async (task) => {
      const response = await fetchFn(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${await google.accessToken()}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          task: {
            dispatchDeadline: DISPATCH_DEADLINE,
            httpRequest: {
              httpMethod: "POST",
              url: `${config.publicBaseUrl}${RUN_TASK_PATH}`,
              headers: { "Content-Type": "application/json" },
              body: Buffer.from(JSON.stringify(task)).toString("base64"),
              // Cloud Tasks signs the call as this account. internal/guard.ts checks the signature.
              oidcToken: { serviceAccountEmail: config.internalCaller, audience: config.publicBaseUrl },
            },
          },
        }),
      });
      if (!response.ok) throw new Error(`Cloud Tasks answered ${response.status}: ${(await response.text().catch(() => "")).slice(0, 300)}`);
    },
  };
}

/**
 * POST /internal/tasks/run: the queue's worker. Runs the pipeline to the end before it answers.
 *
 * It answers 200 for every outcome it has dealt with, also a failed run: the failure is stored as run_failed
 * and shown in the app, and starting again is the consultant's choice. Cloud Tasks only sends the task again
 * when there was no answer at all, which means the server copy stopped in the middle.
 */
export function runTaskRoute(deps: { config: Config; partners: Partners }): Handler {
  return async (c) => {
    const task = RunTaskSchema.safeParse(await c.req.json().catch(() => null));
    if (!task.success) return c.json({ outcome: "dropped", reason: "bad_task" });
    const { visitId, runId } = task.data;
    const attempt = Number(c.req.header("X-CloudTasks-TaskRetryCount") ?? 0) || 0;

    const events = await deps.partners.store.listProgress(visitId, runId, 0);
    if (events.some((event) => event.type === "run_completed" || event.type === "run_failed")) return c.json({ outcome: "skipped", reason: "already_finished" });
    // Cloud Tasks may deliver a task twice. A first delivery that finds steps already under way is the copy.
    if (attempt === 0 && events.some((event) => event.type !== "run_started")) return c.json({ outcome: "skipped", reason: "already_running" });
    if (attempt > 0) log.warn("A run is picked up again after its server copy stopped", { event: "run_resumed", visitId, runId, attempt });

    try {
      await runPipeline(deps, { scope: "full", visitId }, { runId, resume: true });
      return c.json({ outcome: "completed" });
    } catch (error) {
      if (error instanceof RunInProgressError) return c.json({ outcome: "skipped", reason: "already_running" });
      // runPipeline has stored and logged run_failed.
      return c.json({ outcome: "failed" });
    }
  };
}
