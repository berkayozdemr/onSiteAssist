/** Follows one pipeline run over Server-Sent Events and keeps the state of each step. */
import { PIPELINE_STEPS, ProgressEventSchema, type PipelineStep, type ProgressEvent, type RunScope } from "@onsite/shared";
import { useEffect, useRef, useState } from "react";
import { eventsUrl } from "../api";

export type StepState = { status: "pending" | "running" | "done"; done?: number; total?: number; message?: string; durationMs?: number };

export type RunProgress = {
  runId: string;
  status: "running" | "completed" | "failed";
  /** Unknown until the first event has arrived. */
  scope?: RunScope;
  steps: Record<PipelineStep, StepState>;
  error?: string;
  failedStep?: PipelineStep;
  durationMs?: number;
};

export function initialProgress(runId: string): RunProgress {
  const steps = Object.fromEntries(PIPELINE_STEPS.map((step) => [step, { status: "pending" }])) as Record<PipelineStep, StepState>;
  return { runId, status: "running", steps };
}

export function reduceProgress(state: RunProgress, event: ProgressEvent): RunProgress {
  const withStep = (step: PipelineStep, patch: Partial<StepState>): RunProgress => ({ ...state, steps: { ...state.steps, [step]: { ...state.steps[step], ...patch } } });
  switch (event.type) {
    case "run_started":
      return { ...state, scope: event.scope };
    case "step_started":
      return withStep(event.step, { status: "running", total: event.total, done: event.total ? 0 : undefined });
    case "step_progress":
      return withStep(event.step, { status: "running", done: event.done, total: event.total, message: event.message });
    case "step_completed":
      return withStep(event.step, { status: "done", durationMs: event.durationMs, done: state.steps[event.step].total });
    case "run_completed":
      return { ...state, status: "completed", durationMs: event.durationMs };
    case "run_failed":
      return { ...state, status: "failed", error: event.error, failedStep: event.step };
    default:
      return state;
  }
}

/**
 * Connects while `runId` is set. `onItemUpdated` fires when an item got a new answer, `onFinished` when the
 * run completed or failed. If the connection drops, the browser reconnects and the server resumes after the
 * last event it sent.
 */
export function useRun(visitId: string, runId: string | null, handlers: { onItemUpdated?: () => void; onFinished?: (status: "completed" | "failed") => void }) {
  const [progress, setProgress] = useState<RunProgress | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!runId) {
      setProgress(null);
      return;
    }
    setProgress(initialProgress(runId));
    const source = new EventSource(eventsUrl(visitId, runId));
    let errors = 0;
    source.onmessage = (message) => {
      errors = 0;
      const parsed = ProgressEventSchema.safeParse(JSON.parse(message.data as string));
      if (!parsed.success) return;
      const event = parsed.data;
      setProgress((current) => reduceProgress(current ?? initialProgress(runId), event));
      if (event.type === "item_updated") handlersRef.current.onItemUpdated?.();
      if (event.type === "run_completed" || event.type === "run_failed") {
        source.close();
        handlersRef.current.onFinished?.(event.type === "run_completed" ? "completed" : "failed");
      }
    };
    source.onerror = () => {
      // The browser retries on its own. Give up after a few failures in a row and let the page reload the visit.
      if (++errors >= 5) {
        source.close();
        setProgress((current) => (current ? { ...current, status: "failed", error: "Lost the connection to the server." } : current));
        handlersRef.current.onFinished?.("failed");
      }
    };
    return () => source.close();
  }, [visitId, runId]);

  return progress;
}
