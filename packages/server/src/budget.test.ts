import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BudgetReachedError, createBudget } from "./budget";
import { createGeminiClient } from "./partners/gemini";
import { createMemoryStore } from "./partners/memoryStore";
import { testConfig } from "./testing/fakes";

const call = (visitId: string, model: string, inputTokens: number, outputTokens: number) => ({ visitId, runId: null, step: "fill_items" as const, model, inputTokens, outputTokens, durationMs: 1 });

describe("cost limits", () => {
  it("lets everything through while no limit is set", async () => {
    const config = testConfig({ GEMINI_PRICE_STRONG_INPUT: "3", GEMINI_PRICE_STRONG_OUTPUT: "15" });
    const store = createMemoryStore();
    await store.insert("llm_calls", [call("v_1", config.gemini.models.strong, 5_000_000, 1_000_000)]);
    await expect(createBudget(config, store).check("v_1")).resolves.toBeUndefined();
  });

  it("checks no limit in demo mode", async () => {
    const config = testConfig({ GEMINI_PRICE_STRONG_INPUT: "3", GEMINI_PRICE_STRONG_OUTPUT: "15", DAILY_COST_LIMIT_USD: "10", VISIT_COST_LIMIT_USD: "2", DEMO_MODE: "true" });
    const store = createMemoryStore();
    await store.insert("llm_calls", [call("v_1", config.gemini.models.strong, 5_000_000, 1_000_000)]);
    const budget = createBudget(config, store);
    await expect(budget.check(null)).resolves.toBeUndefined();
    await expect(budget.check("v_1")).resolves.toBeUndefined();
  });

  it("refuses once the day's spend or one visit's spend is at its limit, and follows a changed limit", async () => {
    const config = testConfig({ GEMINI_PRICE_STRONG_INPUT: "3", GEMINI_PRICE_STRONG_OUTPUT: "15", DAILY_COST_LIMIT_USD: "10", VISIT_COST_LIMIT_USD: "2" });
    const store = createMemoryStore();
    const clock = { now: 0 };
    const budget = createBudget(config, store, () => clock.now);
    // $3 for v_1, $0.30 for v_2, and a model without a price that counts as nothing.
    await store.insert("llm_calls", [call("v_1", config.gemini.models.strong, 500_000, 100_000), call("v_2", config.gemini.models.strong, 50_000, 10_000), call("v_2", "no-price-model", 9_000_000, 9_000_000)]);

    await expect(budget.check("v_1")).rejects.toThrow(/This visit's AI budget of \$2/);
    await expect(budget.check("v_2")).resolves.toBeUndefined();
    await expect(budget.check(null)).resolves.toBeUndefined();

    // An admin lowers the daily limit in the app: it counts on the next call, without a new budget object.
    config.costLimits.dailyUsd = 3;
    await expect(budget.check("v_2")).rejects.toBeInstanceOf(BudgetReachedError);
    config.costLimits.dailyUsd = null;
    config.costLimits.visitUsd = 5;
    await expect(budget.check("v_1")).resolves.toBeUndefined();

    // New spend is seen once the half-minute copy is old.
    await store.insert("llm_calls", [call("v_1", config.gemini.models.strong, 1_000_000, 0)]);
    await expect(budget.check("v_1")).resolves.toBeUndefined();
    clock.now += 31_000;
    await expect(budget.check("v_1")).rejects.toThrow(/budget of \$5/);
  });

  it("stops a Gemini call before it is sent", async () => {
    const config = testConfig({ GEMINI_API_KEY: "key" });
    let sent = 0;
    const gemini = createGeminiClient(config.gemini, undefined, {
      transport: async () => ((sent += 1), { text: '{"ok":true}', inputTokens: 1, outputTokens: 1 }),
      beforeCall: async (visitId) => {
        if (visitId === "v_over") throw new BudgetReachedError("visit", 1);
      },
    });
    const request = { tier: "fast" as const, prompt: "hi", schema: z.object({ ok: z.boolean() }), step: "outreach" as const };
    await expect(gemini.generateJson({ ...request, visitId: "v_over" })).rejects.toBeInstanceOf(BudgetReachedError);
    expect(sent).toBe(0);
    await expect(gemini.generateJson({ ...request, visitId: "v_fine" })).resolves.toMatchObject({ data: { ok: true } });
    expect(sent).toBe(1);
  });
});
