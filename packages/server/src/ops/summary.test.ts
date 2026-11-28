import type { ProgressEvent } from "@onsite/shared";
import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../partners/memoryStore";
import { buildOpsSummary, loadOpsRows, type UsageGroup } from "./summary";

const NOW = Date.parse("2026-11-28T18:00:00.000Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
let seq = 0;
const event = (runId: string, visitId: string, minutesAgo: number, rest: Record<string, unknown>): ProgressEvent => ({ visitId, runId, seq: ++seq, at: at(minutesAgo), ...rest }) as ProgressEvent;
const usage = (rest: Partial<UsageGroup>): UsageGroup => ({ visitId: "v_1", runId: "r_ok", step: "photo_vision", model: "fast-model", calls: 1, inputTokens: 0, outputTokens: 0, lastAt: at(30), ...rest });
const prices = { "fast-model": { input: 1, output: 4 }, "strong-model": { input: 10, output: 40 } };

const events: ProgressEvent[] = [
  event("r_ok", "v_1", 30, { type: "run_started", scope: "full" }),
  event("r_ok", "v_1", 29, { type: "step_completed", step: "photo_vision", durationMs: 40_000 }),
  event("r_ok", "v_1", 29, { type: "step_completed", step: "transcript", durationMs: 60_000 }),
  event("r_ok", "v_1", 28, { type: "run_completed", durationMs: 90_000 }),
  event("r_bad", "v_2", 20, { type: "run_started", scope: "full" }),
  event("r_bad", "v_2", 20, { type: "step_completed", step: "photo_vision", durationMs: 20_000 }),
  event("r_bad", "v_2", 19, { type: "run_failed", step: "transcript", error: "Gemini timed out for +491701234567" }),
  event("r_edit", "v_1", 5, { type: "run_started", scope: "partial" }),
  event("r_edit", "v_1", 5, { type: "run_completed", durationMs: 800 }),
  event("r_dead", "v_3", 45, { type: "run_started", scope: "full" }),
  event("r_live", "v_3", 1, { type: "run_started", scope: "full" }),
];
const calls: UsageGroup[] = [
  usage({ calls: 48, inputTokens: 1_000_000, outputTokens: 100_000 }),
  usage({ step: "transcript", model: "strong-model", calls: 1, inputTokens: 200_000, outputTokens: 50_000 }),
  usage({ visitId: "v_2", runId: "r_bad", calls: 10, inputTokens: 500_000, outputTokens: 0 }),
  usage({ visitId: null, runId: null, step: "camera_hint", calls: 3, inputTokens: 3000, outputTokens: 300 }),
];

describe("buildOpsSummary", () => {
  const summary = buildOpsSummary({ events, lastEventAt: {}, usage: calls }, { prices, windowHours: 24, now: NOW });

  it("counts runs by how they ended", () => {
    expect(summary.totals).toMatchObject({ runs: 5, completed: 2, failed: 1, stalled: 1, running: 1, failureRate: 0.5 });
  });

  it("tells a stalled run from a running one", () => {
    const status = Object.fromEntries(summary.recentRuns.map((run) => [run.runId, run.status]));
    expect(status).toEqual({ r_ok: "completed", r_bad: "failed", r_edit: "completed", r_dead: "stalled", r_live: "running" });
    expect(summary.recentRuns[0]?.runId).toBe("r_live");
  });

  it("measures full runs only for the run duration", () => {
    expect(summary.totals.fullRunP50Ms).toBe(90_000);
    expect(summary.totals.fullRunP95Ms).toBe(90_000);
  });

  it("gives step timings and failures per step, in pipeline order", () => {
    expect(summary.steps.map((step) => step.step)).toEqual(["photo_vision", "transcript", "camera_hint"]);
    expect(summary.steps[0]).toMatchObject({ runs: 2, failures: 0, p50Ms: 20_000, p95Ms: 40_000, maxMs: 40_000, calls: 58 });
    expect(summary.steps[1]).toMatchObject({ runs: 1, failures: 1, p95Ms: 60_000 });
  });

  it("adds up tokens and cost per run, visit and model", () => {
    const run = summary.recentRuns.find((candidate) => candidate.runId === "r_ok");
    // fast: 1.0 M in at $1 + 0.1 M out at $4 = 1.40. strong: 0.2 M in at $10 + 0.05 M out at $40 = 4.00.
    expect(run).toMatchObject({ calls: 49, inputTokens: 1_200_000, outputTokens: 150_000, costUsd: 5.4 });
    expect(summary.visits.find((visit) => visit.visitId === "v_1")).toMatchObject({ runs: 2, failedRuns: 0, costUsd: 5.4 });
    expect(summary.visits.find((visit) => visit.visitId === "v_2")).toMatchObject({ runs: 1, failedRuns: 1, costUsd: 0.5 });
    expect(summary.models.find((model) => model.model === "strong-model")).toMatchObject({ calls: 1, costUsd: 4, price: { input: 10, output: 40 } });
    expect(summary.totals.costPerVisitUsd).toBe(2.95);
    expect(summary.totals.calls).toBe(62);
  });

  it("shows no cost when a model has no price, and never a number that is too low", () => {
    const unpriced = buildOpsSummary({ events, lastEventAt: {}, usage: calls }, { prices: { "fast-model": prices["fast-model"] }, windowHours: 24, now: NOW });
    expect(unpriced.totals.costUsd).toBeNull();
    expect(unpriced.totals.costPerVisitUsd).toBeNull();
    expect(unpriced.visits.find((visit) => visit.visitId === "v_1")?.costUsd).toBeNull();
    expect(unpriced.visits.find((visit) => visit.visitId === "v_2")?.costUsd).toBe(0.5);
    expect(unpriced.totals.tokensPerVisit).toBe(925_000);
  });

  it("scrubs the error text of a failed run", () => {
    const failed = summary.recentRuns.find((run) => run.runId === "r_bad");
    expect(failed).toMatchObject({ failedStep: "transcript", error: "Gemini timed out for [phone]" });
  });

  it("is empty without rows", () => {
    const empty = buildOpsSummary({ events: [], lastEventAt: {}, usage: [] }, { prices, windowHours: 24, now: NOW });
    expect(empty.totals).toMatchObject({ runs: 0, failureRate: null, fullRunP50Ms: null, costPerVisitUsd: null, costUsd: 0 });
  });
});

describe("loadOpsRows with the in-memory store", () => {
  it("groups the stored calls and keeps the run events of the window", async () => {
    const store = createMemoryStore();
    await store.insert("progress_events", [...events, event("r_old", "v_9", 60 * 30, { type: "run_started", scope: "full" }), event("r_live", "v_3", 0, { type: "step_progress", step: "photo_vision", done: 1, total: 2 })]);
    const call = { visitId: "v_1", runId: "r_ok", step: "photo_vision" as const, model: "fast-model", inputTokens: 10, outputTokens: 5, durationMs: 100 };
    await store.insert("llm_calls", [call, call, { ...call, step: "transcript" as const }]);
    const rows = await loadOpsRows(store, 24, NOW);
    expect(rows.events.some((row) => row.runId === "r_old")).toBe(false);
    expect(rows.events.some((row) => row.type === "step_progress")).toBe(false);
    expect(rows.lastEventAt.r_live).toBe(at(0));
    expect(rows.usage).toHaveLength(2);
    expect(rows.usage.find((group) => group.step === "photo_vision")).toMatchObject({ calls: 2, inputTokens: 20, outputTokens: 10 });
  });
});
