import { PIPELINE_STEPS, type PipelineStep } from "@onsite/shared";
import type { RunProgress as Progress } from "../hooks/useRun";
import { Icon, Spinner } from "./Icon";
import { ProgressRing } from "./Ring";

const LABEL: Record<PipelineStep, string> = {
  flatten: "Reading the checklist",
  photo_vision: "Looking at each photo",
  slot_matching: "Sorting photos into slots",
  transcript: "Understanding the conversation",
  fill_items: "Filling the checklist",
  cross_check: "Cross-checking photos against the conversation",
  risk_flags: "Checking for risks",
  output: "Building the result",
};

/** Live progress of a pipeline run: one line per step, with a count where a step has parts. */
export function RunProgress({ progress }: { progress: Progress }) {
  const doneSteps = PIPELINE_STEPS.filter((step) => progress.steps[step].status === "done").length;
  const partial = PIPELINE_STEPS.reduce((sum, step) => {
    const state = progress.steps[step];
    return sum + (state.status === "running" && state.total ? (state.done ?? 0) / state.total : 0);
  }, 0);
  const fraction = progress.status === "completed" ? 1 : (doneSteps + partial) / PIPELINE_STEPS.length;
  const failed = progress.status === "failed";

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm" aria-live="polite">
      <div className="px-4 pt-4">
        <div className="flex items-center gap-3">
          <ProgressRing value={fraction} tone={failed ? "stroke-rose-500" : progress.status === "completed" ? "stroke-emerald-500" : "stroke-brand-500"} track="stroke-zinc-100" className="size-12" thickness={4.5} label="Progress of the run">
            {failed ? (
              <Icon name="alert" className="size-5 text-rose-600" />
            ) : progress.status === "completed" ? (
              <Icon name="check" className="size-5 text-emerald-600" />
            ) : (
              <span className="text-xs font-semibold tabular-nums text-ink">{Math.round(fraction * 100)}%</span>
            )}
          </ProgressRing>
          <h2 className="font-semibold text-ink">{failed ? "The run stopped" : progress.status === "completed" ? "Checklist filled" : "Filling the checklist"}</h2>
        </div>
        {failed && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{progress.error ?? "Something went wrong."} You can start the run again.</p>}
      </div>
      <ol className="px-4 py-3">
        {PIPELINE_STEPS.map((step) => {
          const state = progress.steps[step];
          const stopped = failed && (progress.failedStep === step || (state.status === "running" && !progress.failedStep));
          return (
            <li key={step} className="flex items-center gap-3 py-1.5 text-sm">
              <span className="flex size-5 items-center justify-center">
                {stopped ? (
                  <Icon name="x" className="size-4 text-rose-600" />
                ) : state.status === "done" ? (
                  <span className="flex size-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                    <Icon name="check" className="size-3" />
                  </span>
                ) : state.status === "running" ? (
                  <Spinner className="size-4 text-brand-500" />
                ) : (
                  <span className="size-2 rounded-full bg-zinc-300" />
                )}
              </span>
              <span className={`min-w-0 ${state.status === "pending" ? "text-zinc-400" : state.status === "running" ? "font-medium text-ink" : "text-zinc-600"}`}>
                {LABEL[step]}
                {/* What the step is doing right now, so a long step does not look stuck. */}
                {state.status === "running" && state.message && <span className="block truncate text-xs font-normal text-zinc-500">{state.message}</span>}
              </span>
              {state.total !== undefined && state.status !== "pending" && (
                <span className="ml-auto shrink-0 tabular-nums text-zinc-500">
                  {state.done ?? 0} of {state.total}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
