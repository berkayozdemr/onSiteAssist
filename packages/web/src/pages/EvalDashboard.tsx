import type { EvalFailure, EvalRow, EvalScore, EvalSuite, EvalSummary } from "@onsite/shared";
import { useEffect, useState } from "react";
import { getEvalSummary } from "../api";
import { Spinner } from "../components/Icon";
import { ProgressRing } from "../components/Ring";

const share = (score: EvalScore) => (score.total > 0 ? score.correct / score.total : 0);
/** One decimal, and never "100%" for a score that lost a point. */
function percent(score: EvalScore): string {
  if (score.total === 0) return "–";
  if (score.correct === score.total) return "100%";
  return `${Math.min(99.9, (100 * score.correct) / score.total).toFixed(1)}%`;
}
const whole = (score: EvalScore) => (score.correct === score.total ? "100" : String(Math.min(99, Math.floor((100 * score.correct) / Math.max(1, score.total)))));

/** Green when nothing is lost, the brand orange otherwise, red when a third or more is wrong. */
const tone = (score: EvalScore) => (score.correct === score.total ? "stroke-emerald-500" : share(score) < 0.67 ? "stroke-rose-500" : "stroke-brand-500");

const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "was 93.4%" with the change in points, when an earlier run measured the same thing. */
function Change({ before, after }: { before?: EvalScore; after: EvalScore }) {
  if (!before || before.total === 0) return null;
  const points = 100 * (share(after) - share(before));
  const style = points > 0.05 ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20" : points < -0.05 ? "bg-rose-50 text-rose-800 ring-rose-600/20" : "bg-zinc-100 text-zinc-600 ring-zinc-500/20";
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-zinc-500">
      was {percent(before)}
      <span className={`rounded-full px-1.5 py-0.5 font-medium tabular-nums ring-1 ring-inset ${style}`}>{Math.abs(points) < 0.05 ? "same" : `${points > 0 ? "+" : "−"}${Math.abs(points).toFixed(1)}`}</span>
    </span>
  );
}

function SuiteCard({ suite, selected, onSelect }: { suite: EvalSuite; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`flex items-center gap-4 rounded-2xl border bg-white p-4 text-left shadow-sm transition-colors ${selected ? "border-ink" : "border-zinc-200 hover:border-zinc-300"}`}
    >
      <ProgressRing value={share(suite.after)} tone={tone(suite.after)} className="size-20" thickness={3.5} label={`${suite.title}: ${percent(suite.after)}`}>
        <span className="text-xl font-semibold tracking-tight tabular-nums text-ink">
          {whole(suite.after)}
          <span className="text-xs font-medium text-zinc-500">%</span>
        </span>
      </ProgressRing>
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{suite.title}</span>
        <span className="block text-sm tabular-nums text-zinc-600">
          {suite.after.correct} of {suite.after.total} {suite.unit}
        </span>
        <span className="mt-1.5 block">
          <Change before={suite.before} after={suite.after} />
        </span>
      </span>
    </button>
  );
}

/** A few rows as rings side by side: the kinds of check, where each is a share of its own total. */
function RingRow({ rows }: { rows: EvalRow[] }) {
  return (
    <ul className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
      {rows.map((row) => (
        <li key={row.id} className="flex items-center gap-3">
          <ProgressRing value={share(row.after)} tone={tone(row.after)} className="size-12" thickness={4.5} label={`${row.label}: ${percent(row.after)}`}>
            <span className="text-[11px] font-semibold tabular-nums text-ink">{whole(row.after)}</span>
          </ProgressRing>
          <span className="min-w-0">
            <span className="block text-sm font-medium leading-tight text-ink">{row.label}</span>
            <span className="block text-xs tabular-nums text-zinc-500">
              {row.after.correct}/{row.after.total}
              {row.before && row.before.total > 0 ? ` · was ${percent(row.before)}` : ""}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Many rows as a list: visits or photo cases. */
function RowList({ rows }: { rows: EvalRow[] }) {
  return (
    <ul className="divide-y divide-zinc-100">
      {rows.map((row) => (
        <li key={row.id} className="flex items-center gap-3 py-2">
          <ProgressRing value={share(row.after)} tone={tone(row.after)} className="size-6" thickness={6} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-ink">
              <span className="font-medium">{row.label}</span>
              {row.detail && <span className="text-zinc-500"> · {row.detail}</span>}
            </span>
          </span>
          <span className="hidden sm:block">
            <Change before={row.before} after={row.after} />
          </span>
          <span className="w-16 shrink-0 text-right text-sm tabular-nums text-zinc-700">
            {row.after.correct}/{row.after.total}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Failures({ failures, unit }: { failures: EvalFailure[]; unit: string }) {
  if (failures.length === 0) return <p className="py-2 text-sm text-emerald-700">Nothing fails here in the latest run.</p>;
  return (
    <ul className="divide-y divide-zinc-100">
      {failures.map((failure) => {
        const [what, ...rest] = failure.text.split(": ");
        return (
          <li key={failure.text} className="flex gap-3 py-2.5">
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-rose-50 text-xs font-semibold tabular-nums text-rose-800 ring-1 ring-inset ring-rose-600/20" title={`${failure.count} ${unit} lost`}>
              {failure.count}
            </span>
            <span className="min-w-0 text-sm">
              <span className="font-medium text-ink">{what}</span>
              {rest.length > 0 && <span className="block text-zinc-600">{rest.join(": ")}</span>}
              <span className="mt-0.5 block text-xs text-zinc-500">{failure.where.join(", ")}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const PANEL = "rounded-2xl border border-zinc-200 bg-white px-4 pb-3 pt-3.5 shadow-sm";
const HEADING = "text-xs font-medium uppercase tracking-wide text-zinc-500";

/** How accurate the AI is: the scores of the test runs in eval/, before and after the latest fixes. */
export function EvalDashboard() {
  const [summary, setSummary] = useState<EvalSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<EvalSuite["id"]>("visits_original");

  useEffect(() => {
    let live = true;
    getEvalSummary()
      .then((next) => live && setSummary(next))
      .catch((cause: unknown) => live && setError(cause instanceof Error ? cause.message : "Could not load the test results."));
    return () => {
      live = false;
    };
  }, []);

  if (error) return <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</p>;
  if (!summary)
    return (
      <div className="flex justify-center py-16 text-zinc-400">
        <Spinner className="size-6" />
      </div>
    );

  const suite = summary.suites.find((entry) => entry.id === selectedId) ?? summary.suites[0];
  if (!suite) return <p className="mt-4 text-sm text-zinc-500">No test run has been summarised yet.</p>;
  const failures = summary.failures.filter((failure) => failure.suite === suite.id);

  return (
    <section className="space-y-4 pb-12">
      <div className="pt-2">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Accuracy</h1>
        <p className="text-sm text-zinc-500">
          Tested on {longDate(summary.runDate)} · version <span className="font-mono text-[13px]">{summary.version}</span> · {summary.models.join(", ")}
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {summary.suites.map((entry) => (
          <SuiteCard key={entry.id} suite={entry} selected={entry.id === suite.id} onSelect={() => setSelectedId(entry.id)} />
        ))}
      </div>

      <div className={PANEL}>
        <h2 className="font-semibold text-ink">{suite.title}</h2>
        <p className="mt-0.5 text-sm text-zinc-600">{suite.about}</p>
        {suite.beforeNote && <p className="mt-1 text-xs text-zinc-500">{suite.beforeNote}</p>}

        {suite.groups.map((group) => (
          <div key={group.title} className="mt-4">
            <h3 className={`${HEADING} mb-2`}>{group.title}</h3>
            {group.rows.length <= 6 ? <RingRow rows={group.rows} /> : <RowList rows={group.rows} />}
          </div>
        ))}
      </div>

      <div className={PANEL}>
        <h2 className="font-semibold text-ink">Still failing</h2>
        <Failures failures={failures} unit={suite.unit} />
      </div>

      <ul className="space-y-1 px-1 text-xs text-zinc-500">
        {summary.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </section>
  );
}
