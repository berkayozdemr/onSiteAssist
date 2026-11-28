/** GET /api/ops/summary?hours=24: the ops page's numbers. Reply: OpsSummary. */
import type { OpsSummary } from "@onsite/shared";
import type { Handler } from "hono";
import { configuredPartners, type Config } from "../config";
import type { Partners } from "../partners";
import { buildOpsSummary, loadOpsRows, pricesFromConfig } from "./summary";

const MAX_WINDOW_HOURS = 24 * 14;

export function opsSummaryRoute(deps: { config: Config; partners: Partners }): Handler {
  return async (c) => {
    const { store } = deps.partners;
    const asked = Number(c.req.query("hours"));
    const windowHours = Number.isFinite(asked) && asked >= 1 ? Math.min(Math.round(asked), MAX_WINDOW_HOURS) : 24;
    const [rows, clickhouseReachable] = await Promise.all([loadOpsRows(store, windowHours), store.ping().catch(() => false)]);
    const summary: OpsSummary = {
      ...buildOpsSummary(rows, { prices: pricesFromConfig(deps.config), windowHours }),
      fromClickHouse: Boolean(deps.config.clickhouse.url),
      health: { clickhouseReachable, partners: configuredPartners(deps.config), revision: deps.config.log.revision ?? null },
    };
    c.header("Cache-Control", "no-store");
    return c.json(summary);
  };
}
