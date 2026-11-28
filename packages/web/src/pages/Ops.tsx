import type { OpsRun, OpsSummary } from "@onsite/shared";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { getOpsSummary } from "../api";
import { Spinner } from "../components/Icon";
import { formatDate } from "../lib/format";

const WINDOWS = [
  { hours: 1, label: "1 hour" },
  { hours: 24, label: "24 hours" },
  { hours: 168, label: "7 days" },
];
const REFRESH_MS = 15_000;

const STEP_LABEL: Record<string, string> = {
  flatten: "1 Flatten checklist",
  photo_vision: "2 Look at photos",
  slot_matching: "3 Match photos to slots",
  transcript: "4 Understand transcript",
  fill_items: "5 Fill items",
  cross_check: "6 Cross-check",
  risk_flags: "7 Risk flags",
  output: "8 Output",
  camera_hint: "Camera hints",
  outreach: "Homeowner messages",
  eval: "Test visits",
};

const duration = (ms: number | null) => (ms === null ? "–" : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
const tokens = (count: number) => (count >= 1e6 ? `${(count / 1e6).toFixed(2)} M` : count >= 1000 ? `${(count / 1000).toFixed(1)} k` : String(Math.round(count)));
const usd = (cost: number | null) => (cost === null ? "–" : cost > 0 && cost < 0.01 ? "< $0.01" : `$${cost.toFixed(2)}`);
const share = (rate: number | null) => (rate === null ? "–" : `${Math.round(rate * 100)}%`);

const RUN_STYLE: Record<OpsRun["status"], string> = {
  completed: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  running: "bg-sky-50 text-sky-800 ring-sky-600/20",
  failed: "bg-rose-50 text-rose-800 ring-rose-600/20",
  stalled: "bg-amber-50 text-amber-800 ring-amber-600/25",
};

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "bad" }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${tone === "bad" ? "text-rose-700" : "text-ink"}`}>{value}</p>
      {note && <p className="mt-0.5 text-xs text-zinc-500">{note}</p>}
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-3.5">
        <h2 className="font-semibold text-ink">{title}</h2>
        {note && <p className="text-xs text-zinc-500">{note}</p>}
      </header>
      <div className="overflow-x-auto px-4 pb-3 pt-2">{children}</div>
    </section>
  );
}

const TH = "whitespace-nowrap py-1.5 pr-3 text-left text-xs font-medium uppercase tracking-wide text-zinc-500 last:pr-0";
const TD = "whitespace-nowrap border-t border-zinc-100 py-2 pr-3 align-top text-sm tabular-nums text-zinc-700 last:pr-0";
const NUM = " text-right";
const Empty = ({ children }: { children: ReactNode }) => <p className="py-4 text-sm text-zinc-500">{children}</p>;

const VisitLink = ({ visitId }: { visitId: string }) => (
  <Link to={`/visits/${visitId}`} className="font-mono text-[13px] text-ink underline decoration-zinc-300 underline-offset-2 hover:decoration-ink">
    {visitId}
  </Link>
);

/** Runs, failures, step timings, and tokens and cost per visit. Refreshes on its own. */
export function Ops() {
  const [hours, setHours] = useState(24);
  const [summary, setSummary] = useState<OpsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      getOpsSummary(hours)
        .then((next) => {
          if (!live) return;
          setSummary(next);
          setError(null);
        })
        .catch((cause: unknown) => live && setError(cause instanceof Error ? cause.message : "Could not load the numbers."));
    setSummary(null);
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [hours]);

  const totals = summary?.totals;
  const slowest = Math.max(1, ...(summary?.steps.map((step) => step.p95Ms ?? 0) ?? []));
  const unpriced = summary?.models.filter((model) => model.price === null && model.inputTokens + model.outputTokens > 0) ?? [];
  const partnersOff = summary ? Object.entries(summary.health.partners).filter(([, on]) => !on).map(([name]) => name) : [];

  return (
    <section className="space-y-4 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Operations</h1>
          <p className="text-sm text-zinc-500">Runs, failures, step timings, and tokens and cost per visit.</p>
        </div>
        <div className="flex rounded-full bg-zinc-100 p-0.5 text-sm font-medium" role="group" aria-label="Time window">
          {WINDOWS.map((option) => (
            <button key={option.hours} type="button" onClick={() => setHours(option.hours)} aria-pressed={hours === option.hours} className={`rounded-full px-3 py-1.5 ${hours === option.hours ? "bg-white text-ink shadow-sm" : "text-zinc-600 hover:text-ink"}`}>
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{error} Trying again every {REFRESH_MS / 1000} seconds.</p>}

      {!summary && !error && (
        <div className="flex justify-center py-16 text-zinc-400">
          <Spinner className="size-6" />
        </div>
      )}

      {summary && totals && (
        <>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${summary.health.clickhouseReachable ? "bg-emerald-500" : "bg-rose-500"}`} />
              {summary.fromClickHouse ? (summary.health.clickhouseReachable ? "ClickHouse reachable" : "ClickHouse not reachable") : "In-memory store, numbers of this server copy only"}
            </span>
            {partnersOff.length > 0 && <span>Not configured: {partnersOff.join(", ")}</span>}
            {summary.health.revision && <span>Revision {summary.health.revision}</span>}
            <span>Updated {formatDate(summary.generatedAt)}</span>
          </p>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Runs" value={String(totals.runs)} note={`${totals.completed} completed, ${totals.running} running`} />
            <Tile label="Failed runs" value={String(totals.failed + totals.stalled)} note={`${share(totals.failureRate)} of ended runs${totals.stalled ? `, ${totals.stalled} stalled` : ""}`} tone={totals.failed + totals.stalled > 0 ? "bad" : undefined} />
            <Tile label="Full run, median" value={duration(totals.fullRunP50Ms)} note={`p95 ${duration(totals.fullRunP95Ms)}`} />
            <Tile
              label={totals.costPerVisitUsd === null ? "Tokens per visit" : "Cost per visit"}
              value={totals.costPerVisitUsd === null ? (totals.tokensPerVisit === null ? "–" : tokens(totals.tokensPerVisit)) : usd(totals.costPerVisitUsd)}
              note={`${totals.calls} Gemini calls, ${tokens(totals.inputTokens)} in, ${tokens(totals.outputTokens)} out${totals.costUsd !== null && totals.costUsd > 0 ? `, ${usd(totals.costUsd)} in total` : ""}`}
            />
          </div>

          {unpriced.length > 0 && (
            <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              No price is set for {unpriced.map((model) => model.model).join(" and ")}, so cost is not shown. Set the <code className="font-mono text-[13px]">GEMINI_PRICE_*</code> settings (see .env.example) and deploy.
            </p>
          )}

          <Panel title="Step timings" note="Duration per run of the step. Tokens over all calls of the step.">
            {summary.steps.length === 0 ? (
              <Empty>No step has run in this window.</Empty>
            ) : (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={TH}>Step</th>
                    <th className={TH + NUM}>Runs</th>
                    <th className={TH + NUM}>Median</th>
                    <th className={TH}>p95</th>
                    <th className={TH + NUM}>Failed</th>
                    <th className={TH + NUM}>Calls</th>
                    <th className={TH + NUM}>Tokens in / out</th>
                    <th className={TH + NUM}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.steps.map((step) => (
                    <tr key={step.step}>
                      <td className={`${TD} font-medium text-ink`}>{STEP_LABEL[step.step] ?? step.step}</td>
                      <td className={TD + NUM}>{step.runs || "–"}</td>
                      <td className={TD + NUM}>{duration(step.p50Ms)}</td>
                      <td className={TD}>
                        <span className="flex items-center gap-2">
                          <span className="w-14 text-right">{duration(step.p95Ms)}</span>
                          <span className="h-1.5 w-10 overflow-hidden rounded-full bg-zinc-100">
                            <span className="block h-full rounded-full bg-brand-500" style={{ width: `${((step.p95Ms ?? 0) / slowest) * 100}%` }} />
                          </span>
                        </span>
                      </td>
                      <td className={`${TD}${NUM} ${step.failures ? "font-semibold text-rose-700" : ""}`}>{step.failures}</td>
                      <td className={TD + NUM}>{step.calls || "–"}</td>
                      <td className={TD + NUM}>{step.calls ? `${tokens(step.inputTokens)} / ${tokens(step.outputTokens)}` : "–"}</td>
                      <td className={TD + NUM}>{step.calls ? usd(step.costUsd) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Recent runs" note={`Newest first, up to ${summary.recentRuns.length || 50}`}>
            {summary.recentRuns.length === 0 ? (
              <Empty>No run in this window.</Empty>
            ) : (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={TH}>Started</th>
                    <th className={TH}>Visit</th>
                    <th className={TH}>Kind</th>
                    <th className={TH}>Result</th>
                    <th className={TH + NUM}>Duration</th>
                    <th className={TH + NUM}>Tokens</th>
                    <th className={TH + NUM}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.recentRuns.map((run) => (
                    <tr key={run.runId}>
                      <td className={TD}>{formatDate(run.startedAt)}</td>
                      <td className={TD}>
                        <VisitLink visitId={run.visitId} />
                      </td>
                      <td className={TD}>{run.scope === "full" ? "Full" : "After a fix"}</td>
                      <td className={`${TD} !whitespace-normal`}>
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${RUN_STYLE[run.status]}`}>{run.status}</span>
                        {run.error && (
                          <span className="mt-1 block min-w-40 max-w-56 text-xs text-rose-700">
                            {run.failedStep ? `${STEP_LABEL[run.failedStep] ?? run.failedStep}: ` : ""}
                            {run.error}
                          </span>
                        )}
                        <span className="mt-0.5 block font-mono text-[11px] text-zinc-400">{run.runId}</span>
                      </td>
                      <td className={TD + NUM}>{duration(run.durationMs)}</td>
                      <td className={TD + NUM}>{run.calls ? tokens(run.inputTokens + run.outputTokens) : "–"}</td>
                      <td className={TD + NUM}>{run.calls ? usd(run.costUsd) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Tokens and cost per visit" note="Every Gemini call of the visit: runs, camera hints and homeowner messages">
            {summary.visits.length === 0 ? (
              <Empty>No visit was worked on in this window.</Empty>
            ) : (
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={TH}>Visit</th>
                    <th className={TH}>Last activity</th>
                    <th className={TH + NUM}>Runs</th>
                    <th className={TH + NUM}>Failed</th>
                    <th className={TH + NUM}>Calls</th>
                    <th className={TH + NUM}>Tokens in / out</th>
                    <th className={TH + NUM}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.visits.map((visit) => (
                    <tr key={visit.visitId}>
                      <td className={TD}>
                        <VisitLink visitId={visit.visitId} />
                      </td>
                      <td className={TD}>{visit.lastActivityAt ? formatDate(visit.lastActivityAt) : "–"}</td>
                      <td className={TD + NUM}>{visit.runs}</td>
                      <td className={`${TD}${NUM} ${visit.failedRuns ? "font-semibold text-rose-700" : ""}`}>{visit.failedRuns}</td>
                      <td className={TD + NUM}>{visit.calls}</td>
                      <td className={TD + NUM}>
                        {tokens(visit.inputTokens)} / {tokens(visit.outputTokens)}
                      </td>
                      <td className={TD + NUM}>{visit.calls ? usd(visit.costUsd) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          {summary.models.length > 0 && (
            <Panel title="Models" note="Prices in USD per million tokens">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className={TH}>Model</th>
                    <th className={TH + NUM}>Calls</th>
                    <th className={TH + NUM}>Tokens in / out</th>
                    <th className={TH + NUM}>Price in / out</th>
                    <th className={TH + NUM}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.models.map((model) => (
                    <tr key={model.model}>
                      <td className={`${TD} font-mono text-[13px] text-ink`}>{model.model}</td>
                      <td className={TD + NUM}>{model.calls}</td>
                      <td className={TD + NUM}>
                        {tokens(model.inputTokens)} / {tokens(model.outputTokens)}
                      </td>
                      <td className={TD + NUM}>{model.price ? `$${model.price.input} / $${model.price.output}` : "not set"}</td>
                      <td className={TD + NUM}>{usd(model.costUsd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </>
      )}
    </section>
  );
}
