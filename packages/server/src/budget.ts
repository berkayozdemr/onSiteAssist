/**
 * Cost limits for Gemini, set by an admin in the app (Admin page, "AI and cost") or with DAILY_COST_LIMIT_USD
 * and VISIT_COST_LIMIT_USD. Once today's spend (UTC day) or one visit's spend is at its limit, new Gemini calls
 * are refused until the day is over or an admin raises the limit. The features that have a fixed-text fallback
 * (homeowner messages, the chatbot) keep working with it; a pipeline run stops with a message that says why.
 *
 * Spend is tokens from the llm_calls table times the prices in the settings. A model without a price counts as
 * zero, so a limit only works with prices set. Sums are read at most every 30 seconds per server copy, so a
 * limit can be passed by what runs in that time. When the table cannot be read, calls are let through.
 *
 * Demo mode (DEMO_MODE=true) has no cost limits: a visitor of a public demonstration must never be turned away
 * by them, whatever is saved or set. "Try a demo visit" still hands out a recent visit instead of paying for a
 * new run (visits/demo.ts), and messages to phones stay capped per day.
 */
import type { Config } from "./config";
import { log } from "./log";
import { isMemoryStore, pricesFromConfig } from "./ops/summary";
import type { ClickHouseStore } from "./partners/clickhouse";

export class BudgetReachedError extends Error {
  constructor(
    public scope: "day" | "visit",
    limitUsd: number,
  ) {
    super(`${scope === "day" ? "Today's AI budget" : "This visit's AI budget"} of $${limitUsd} is used up. An admin can raise it on the Admin page.`);
    this.name = "BudgetReachedError";
  }
}

export type Budget = { check(visitId: string | null): Promise<void> };
type ModelSum = { model: string; input: number; output: number };

const CACHE_MS = 30_000;

export function createBudget(config: Pick<Config, "costLimits" | "gemini" | "prices"> & Partial<Pick<Config, "demoMode">>, store: ClickHouseStore, now: () => number = Date.now): Budget {
  const cache = new Map<string, { at: number; usd: number }>();

  const sums = async (visitId: string | null): Promise<ModelSum[]> => {
    if (isMemoryStore(store)) {
      // The in-memory store keeps no time per call, so all of its calls count as today's.
      return store.tables.llm_calls.filter((call) => visitId === null || call.visitId === visitId).map((call) => ({ model: call.model, input: call.inputTokens, output: call.outputTokens }));
    }
    const where = visitId === null ? "at >= toStartOfDay(now('UTC'))" : "visit_id = {visitId:String}";
    const rows = await store.query<{ model: string; input: string | number; output: string | number }>(
      `SELECT model, sum(input_tokens) AS input, sum(output_tokens) AS output FROM llm_calls WHERE ${where} GROUP BY model`,
      visitId === null ? undefined : { visitId },
    );
    return rows.map((row) => ({ model: row.model, input: Number(row.input), output: Number(row.output) }));
  };

  const spent = async (visitId: string | null): Promise<number | null> => {
    const key = visitId ?? "";
    const known = cache.get(key);
    if (known && now() - known.at < CACHE_MS) return known.usd;
    try {
      const prices = pricesFromConfig(config);
      const usd = (await sums(visitId)).reduce((total, sum) => {
        const price = prices[sum.model];
        return price ? total + (sum.input * price.input + sum.output * price.output) / 1e6 : total;
      }, 0);
      cache.set(key, { at: now(), usd });
      if (cache.size > 500) cache.delete(cache.keys().next().value as string);
      return usd;
    } catch (error) {
      log.warn("The spend could not be read, the cost limit is not checked", { event: "budget_read_failed", error });
      return null;
    }
  };

  return {
    async check(visitId) {
      if (config.demoMode) return;
      const { dailyUsd, visitUsd } = config.costLimits;
      if (dailyUsd !== null) {
        const usd = await spent(null);
        if (usd !== null && usd >= dailyUsd) throw new BudgetReachedError("day", dailyUsd);
      }
      if (visitUsd !== null && visitId) {
        const usd = await spent(visitId);
        if (usd !== null && usd >= visitUsd) throw new BudgetReachedError("visit", visitUsd);
      }
    },
  };
}
