/**
 * Writes eval results to ClickHouse over its HTTP interface (no client library needed).
 * Tables are the ones in packages/server/db/schema.sql: eval_runs (one row per test visit of a run) and
 * eval_item_results (one row per check). Reads the same CLICKHOUSE_* variables as the server.
 */
import type { VisitResult } from "./types.ts";
import type { Summary } from "./score.ts";

export type ClickHouseConfig = { url: string; user: string; password: string; database: string };

export function clickHouseConfigFromEnv(env = process.env): ClickHouseConfig | null {
  if (!env.CLICKHOUSE_URL) return null;
  return {
    url: env.CLICKHOUSE_URL,
    user: env.CLICKHOUSE_USER ?? "default",
    password: env.CLICKHOUSE_PASSWORD ?? "",
    database: env.CLICKHOUSE_DATABASE ?? "site_visit_copilot",
  };
}

const DDL = (db: string) => [
  `CREATE DATABASE IF NOT EXISTS ${db}`,
  `CREATE TABLE IF NOT EXISTS ${db}.eval_runs
   (eval_run_id String, pipeline_version String, test_visit String, visit_id String,
    started_at DateTime64(3, 'UTC'), finished_at Nullable(DateTime64(3, 'UTC')), summary_json Nullable(String))
   ENGINE = MergeTree ORDER BY (started_at, eval_run_id)`,
  `CREATE TABLE IF NOT EXISTS ${db}.eval_item_results
   (eval_run_id String, test_visit String, item_id String, part_id String DEFAULT '',
    item_type LowCardinality(String), metric LowCardinality(String), expected String, actual String,
    correct Bool, error_type LowCardinality(Nullable(String)), at DateTime64(3, 'UTC') DEFAULT now64(3))
   ENGINE = MergeTree ORDER BY (eval_run_id, test_visit, item_id, part_id, metric)`,
];

async function exec(config: ClickHouseConfig, query: string, body?: string): Promise<void> {
  const url = new URL(config.url);
  url.searchParams.set("query", query);
  url.searchParams.set("date_time_input_format", "best_effort");
  const res = await fetch(url, {
    method: "POST",
    headers: { "X-ClickHouse-User": config.user, "X-ClickHouse-Key": config.password },
    body: body ?? "",
  });
  if (!res.ok) throw new Error(`ClickHouse ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

const jsonRows = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join("\n");

/** The rows that go to ClickHouse. Exported so tests and --dry-run can look at them without a database. */
export function toRows(runId: string, pipelineVersion: string, results: VisitResult[], perVisit: (visitId: string) => Summary) {
  const runs = results.map((r) => ({
    eval_run_id: runId,
    pipeline_version: pipelineVersion,
    test_visit: r.visitId,
    visit_id: r.pipelineVisitId ?? "",
    started_at: r.startedAt,
    finished_at: r.finishedAt,
    summary_json: JSON.stringify({ title: r.title, error: r.error, ...perVisit(r.visitId) }),
  }));
  const items = results.flatMap((r) =>
    r.checks.map((c) => ({
      eval_run_id: runId,
      test_visit: c.visitId,
      item_id: c.itemId,
      part_id: c.partId,
      item_type: c.itemType,
      metric: c.metric,
      expected: c.expected,
      actual: c.actual,
      correct: c.correct,
      error_type: c.errorType,
    })),
  );
  return { runs, items };
}

export async function writeToClickHouse(config: ClickHouseConfig, rows: ReturnType<typeof toRows>): Promise<void> {
  if (!/^[A-Za-z0-9_]+$/.test(config.database)) throw new Error("CLICKHOUSE_DATABASE must be a plain identifier");
  for (const statement of DDL(config.database)) await exec(config, statement);
  if (rows.runs.length) await exec(config, `INSERT INTO ${config.database}.eval_runs FORMAT JSONEachRow`, jsonRows(rows.runs));
  if (rows.items.length) await exec(config, `INSERT INTO ${config.database}.eval_item_results FORMAT JSONEachRow`, jsonRows(rows.items));
}
