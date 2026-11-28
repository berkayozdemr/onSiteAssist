/**
 * The numbers behind the ops page: runs, failures, step timings, and tokens and cost per visit.
 * Everything comes from two tables that already exist: progress_events (one row per run and step event)
 * and llm_calls (one row per Gemini call). `buildOpsSummary` is plain code over those rows, so it is tested
 * without a database.
 */
import { ProgressEventSchema, type OpsRun, type OpsSummary, type ProgressEvent } from "@onsite/shared";
import type { Config } from "../config";
import { scrub } from "../log";
import type { ClickHouseStore } from "../partners";
import type { Tables } from "../partners/clickhouse";

/** Gemini calls added up per visit, run, step and model. */
export type UsageGroup = { visitId: string | null; runId: string | null; step: string; model: string; calls: number; inputTokens: number; outputTokens: number; lastAt: string | null };
/** USD per million tokens, by model name. */
export type Prices = Record<string, { input: number; output: number }>;
export type OpsRows = { events: ProgressEvent[]; lastEventAt: Record<string, string>; usage: UsageGroup[] };

/** A run with no new progress for this long is taken as stopped. The same limit as visits/repo.ts. */
const STALLED_AFTER_MS = 10 * 60 * 1000;
const MAX_LISTED = 50;

export function pricesFromConfig(config: Pick<Config, "gemini" | "prices">): Prices {
  const prices: Prices = {};
  for (const tier of ["fast", "strong"] as const) {
    const price = config.prices[tier];
    if (price) prices[config.gemini.models[tier]] = price;
  }
  return prices;
}

type Sum = { calls: number; inputTokens: number; outputTokens: number; costUsd: number | null };
const zero = (): Sum => ({ calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
const round = (usd: number | null) => (usd === null ? null : Math.round(usd * 1e6) / 1e6);

function add(sum: Sum, group: UsageGroup, prices: Prices): void {
  sum.calls += group.calls;
  sum.inputTokens += group.inputTokens;
  sum.outputTokens += group.outputTokens;
  const price = prices[group.model];
  // One call of a model without a price makes the whole sum unknown, which is more honest than a number that is too low.
  if (!price && group.inputTokens + group.outputTokens > 0) sum.costUsd = null;
  else if (price && sum.costUsd !== null) sum.costUsd += (group.inputTokens * price.input + group.outputTokens * price.output) / 1e6;
}
const done = (sum: Sum): Sum => ({ ...sum, costUsd: round(sum.costUsd) });

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;
}

export function buildOpsSummary(rows: OpsRows, options: { prices: Prices; windowHours: number; now?: number }): Omit<OpsSummary, "health" | "fromClickHouse"> {
  const now = options.now ?? Date.now();
  const { prices } = options;

  // --- runs, from their progress events
  const byRun = new Map<string, ProgressEvent[]>();
  for (const event of rows.events) byRun.set(event.runId, [...(byRun.get(event.runId) ?? []), event]);

  const usageByRun = new Map<string, Sum>();
  const usageByVisit = new Map<string, Sum & { lastAt: string | null }>();
  const usageByStep = new Map<string, Sum>();
  const usageByModel = new Map<string, Sum>();
  const total = zero();
  for (const group of rows.usage) {
    add(total, group, prices);
    if (group.runId) add(usageByRun.get(group.runId) ?? usageByRun.set(group.runId, zero()).get(group.runId)!, group, prices);
    add(usageByStep.get(group.step) ?? usageByStep.set(group.step, zero()).get(group.step)!, group, prices);
    add(usageByModel.get(group.model) ?? usageByModel.set(group.model, zero()).get(group.model)!, group, prices);
    if (group.visitId) {
      const visit = usageByVisit.get(group.visitId) ?? usageByVisit.set(group.visitId, { ...zero(), lastAt: null }).get(group.visitId)!;
      add(visit, group, prices);
      if (group.lastAt && (!visit.lastAt || group.lastAt > visit.lastAt)) visit.lastAt = group.lastAt;
    }
  }

  const stepDurations = new Map<string, number[]>();
  const stepFailures = new Map<string, number>();
  const runs: OpsRun[] = [];
  for (const [runId, events] of byRun) {
    events.sort((a, b) => a.seq - b.seq);
    const first = events[0]!;
    const started = events.find((event) => event.type === "run_started");
    const completed = events.find((event) => event.type === "run_completed");
    const failed = events.find((event) => event.type === "run_failed");
    for (const event of events) {
      if (event.type === "step_completed") stepDurations.set(event.step, [...(stepDurations.get(event.step) ?? []), event.durationMs]);
    }
    if (failed?.type === "run_failed" && failed.step) stepFailures.set(failed.step, (stepFailures.get(failed.step) ?? 0) + 1);

    const lastAt = rows.lastEventAt[runId] ?? events.at(-1)!.at;
    const stalled = !completed && !failed && now - Date.parse(lastAt) > STALLED_AFTER_MS;
    const ended = completed ?? failed;
    runs.push({
      runId,
      visitId: first.visitId,
      scope: started?.type === "run_started" ? started.scope : "full",
      status: completed ? "completed" : failed ? "failed" : stalled ? "stalled" : "running",
      startedAt: first.at,
      durationMs: completed?.type === "run_completed" ? completed.durationMs : ended ? Date.parse(ended.at) - Date.parse(first.at) : null,
      failedStep: failed?.type === "run_failed" ? (failed.step ?? null) : null,
      // The stored message is also shown to the consultant. It is scrubbed again here to be sure.
      error: failed?.type === "run_failed" ? scrub(failed.error).slice(0, 300) : stalled ? "The run stopped without finishing." : null,
      ...done(usageByRun.get(runId) ?? zero()),
    });
  }
  runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));

  const count = (status: OpsRun["status"]) => runs.filter((run) => run.status === status).length;
  const ended = count("completed") + count("failed") + count("stalled");
  const fullDurations = runs.flatMap((run) => (run.status === "completed" && run.scope === "full" && run.durationMs !== null ? [run.durationMs] : []));

  // --- visits: every visit with a run or a Gemini call in the window
  const visitIds = new Set([...runs.map((run) => run.visitId), ...usageByVisit.keys()]);
  const visits = [...visitIds].map((visitId) => {
    const ofVisit = runs.filter((run) => run.visitId === visitId);
    const usage = usageByVisit.get(visitId);
    const lastRunAt = ofVisit[0]?.startedAt ?? null;
    const lastActivityAt = [lastRunAt, usage?.lastAt ?? null].filter((value): value is string => value !== null).sort().at(-1) ?? null;
    const { lastAt: _lastAt, ...sum } = usage ?? { ...zero(), lastAt: null };
    return { visitId, runs: ofVisit.length, failedRuns: ofVisit.filter((run) => run.status === "failed" || run.status === "stalled").length, lastActivityAt, ...done(sum) };
  });
  visits.sort((a, b) => (b.lastActivityAt ?? "").localeCompare(a.lastActivityAt ?? ""));
  const paying = visits.filter((visit) => visit.calls > 0);
  const allPriced = paying.every((visit) => visit.costUsd !== null);

  const steps = [...new Set([...stepDurations.keys(), ...stepFailures.keys(), ...usageByStep.keys()])].map((step) => {
    const durations = stepDurations.get(step) ?? [];
    return {
      step,
      runs: durations.length,
      failures: stepFailures.get(step) ?? 0,
      p50Ms: percentile(durations, 50),
      p95Ms: percentile(durations, 95),
      maxMs: durations.length ? Math.max(...durations) : null,
      ...done(usageByStep.get(step) ?? zero()),
    };
  });
  const STEP_ORDER = ["flatten", "photo_vision", "slot_matching", "transcript", "fill_items", "cross_check", "risk_flags", "output"];
  const rank = (step: string) => (STEP_ORDER.includes(step) ? STEP_ORDER.indexOf(step) : STEP_ORDER.length);
  steps.sort((a, b) => rank(a.step) - rank(b.step) || a.step.localeCompare(b.step));

  return {
    generatedAt: new Date(now).toISOString(),
    windowHours: options.windowHours,
    totals: {
      runs: runs.length,
      completed: count("completed"),
      failed: count("failed"),
      stalled: count("stalled"),
      running: count("running"),
      failureRate: ended > 0 ? (count("failed") + count("stalled")) / ended : null,
      fullRunP50Ms: percentile(fullDurations, 50),
      fullRunP95Ms: percentile(fullDurations, 95),
      visits: visits.length,
      costPerVisitUsd: paying.length > 0 && allPriced ? round(paying.reduce((sum, visit) => sum + (visit.costUsd ?? 0), 0) / paying.length) : null,
      tokensPerVisit: paying.length > 0 ? Math.round(paying.reduce((sum, visit) => sum + visit.inputTokens + visit.outputTokens, 0) / paying.length) : null,
      ...done(total),
    },
    steps,
    models: [...usageByModel.entries()].map(([model, sum]) => ({ model, price: prices[model] ?? null, ...done(sum) })).sort((a, b) => b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens)),
    visits: visits.slice(0, MAX_LISTED),
    recentRuns: runs.slice(0, MAX_LISTED),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Reading the rows
// ---------------------------------------------------------------------------------------------------------

type MemoryTables = { tables: { progress_events: ProgressEvent[]; llm_calls: Tables["llm_calls"][] } };
export const isMemoryStore = (store: object): store is MemoryTables => "tables" in store;
const RUN_EVENTS = ["run_started", "step_completed", "run_completed", "run_failed"];

export async function loadOpsRows(store: ClickHouseStore, windowHours: number, now = Date.now()): Promise<OpsRows> {
  if (isMemoryStore(store)) {
    // The in-memory store keeps no time per Gemini call, so its calls are all counted.
    const since = new Date(now - windowHours * 3600_000).toISOString();
    const all = store.tables.progress_events.filter((event) => event.at >= since);
    const lastEventAt: Record<string, string> = {};
    for (const event of all) if (!lastEventAt[event.runId] || event.at > lastEventAt[event.runId]!) lastEventAt[event.runId] = event.at;
    const groups = new Map<string, UsageGroup>();
    for (const call of store.tables.llm_calls) {
      const key = [call.visitId, call.runId, call.step, call.model].join("|");
      const group = groups.get(key) ?? groups.set(key, { visitId: call.visitId, runId: call.runId, step: call.step, model: call.model, calls: 0, inputTokens: 0, outputTokens: 0, lastAt: null }).get(key)!;
      group.calls += 1;
      group.inputTokens += call.inputTokens;
      group.outputTokens += call.outputTokens;
    }
    return { events: all.filter((event) => RUN_EVENTS.includes(event.type)), lastEventAt, usage: [...groups.values()] };
  }

  const params = { hours: windowHours };
  const [eventRows, lastRows, usageRows] = await Promise.all([
    store.query<{ event_json: string }>(
      `SELECT event_json FROM progress_events
       WHERE at >= now() - toIntervalHour({hours:UInt32}) AND type IN ('run_started', 'step_completed', 'run_completed', 'run_failed')
       ORDER BY at DESC LIMIT 1 BY visit_id, run_id, seq LIMIT 20000`,
      params,
    ),
    store.query<{ run_id: string; last_at: string }>(
      "SELECT run_id, max(at) AS last_at FROM progress_events WHERE at >= now() - toIntervalHour({hours:UInt32}) GROUP BY run_id",
      params,
    ),
    store.query<{ visit_id: string | null; run_id: string | null; step: string; model: string; calls: string; input_tokens: string; output_tokens: string; last_at: string }>(
      `SELECT visit_id, run_id, step, model, count() AS calls, sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens, max(at) AS last_at
       FROM llm_calls WHERE at >= now() - toIntervalHour({hours:UInt32})
       GROUP BY visit_id, run_id, step, model`,
      params,
    ),
  ]);
  const events = eventRows.flatMap((row) => {
    try {
      const parsed = ProgressEventSchema.safeParse(JSON.parse(row.event_json));
      return parsed.success ? [parsed.data] : [];
    } catch {
      return [];
    }
  });
  return {
    events,
    lastEventAt: Object.fromEntries(lastRows.map((row) => [row.run_id, new Date(row.last_at).toISOString()])),
    usage: usageRows.map((row) => ({
      visitId: row.visit_id || null,
      runId: row.run_id || null,
      step: row.step,
      model: row.model,
      calls: Number(row.calls),
      inputTokens: Number(row.input_tokens),
      outputTokens: Number(row.output_tokens),
      lastAt: row.last_at ? new Date(row.last_at).toISOString() : null,
    })),
  };
}
