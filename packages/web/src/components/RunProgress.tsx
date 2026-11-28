import { PIPELINE_STEPS, type PipelineStep } from "@onsite/shared";
import type { RunProgress as Progress } from "../hooks/useRun";
import { Icon, Spinner } from "./Icon";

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
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-live="polite">
      <div className="px-4 pt-4">
        <div className="flex items-center gap-2">
          {failed ? <Icon name="alert" className="size-5 text-rose-600" /> : progress.status === "completed" ? <Icon name="check" className="size-5 text-emerald-600" /> : <Spinner className="size-5 text-teal-600" />}
          <h2 className="font-semibold text-slate-900">{failed ? "The run stopped" : progress.status === "completed" ? "Checklist filled" : "Filling the checklist"}</h2>
          <span className="ml-auto text-sm tabular-nums text-slate-500">{Math.round(fraction * 100)}%</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
          <div className={`h-full rounded-full transition-[width] duration-500 ease-out ${failed ? "bg-rose-500" : "bg-teal-500"}`} style={{ width: `${Math.max(3, fraction * 100)}%` }} />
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
                  <Spinner className="size-4 text-teal-600" />
                ) : (
                  <span className="size-2 rounded-full bg-slate-300" />
                )}
              </span>
              <span className={state.status === "pending" ? "text-slate-400" : state.status === "running" ? "font-medium text-slate-900" : "text-slate-600"}>{LABEL[step]}</span>
              {state.total !== undefined && state.status !== "pending" && (
                <span className="ml-auto tabular-nums text-slate-500">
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
