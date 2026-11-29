/**
 * Eval runner: gets a pipeline output for every test visit, scores it against expected.json, prints a
 * summary, writes a report, and optionally stores every check in ClickHouse.
 *
 *   node eval/run.ts --source oracle                 self-test, must score 100 %
 *   node eval/run.ts --api http://localhost:8787     run the real pipeline through the server
 *   node eval/run.ts --outputs ./my-outputs          score output JSON files that already exist
 *   node eval/run.ts --module ./adapter.ts           call a local runVisit(input) function
 *
 * Options
 *   --visits visit-01,visit-03   only these visits (default: all)
 *   --concurrency 3              visits run side by side (default 3)
 *   --timeout 600                seconds to wait for one visit (default 600)
 *   --pipeline-version v0.3      label stored with the results (default: git commit)
 *   --clickhouse                 write results to ClickHouse (needs CLICKHOUSE_URL and friends)
 *   --judge                      let Gemini re-check free-text misses, one request per run (needs GEMINI_API_KEY)
 *   --min-accuracy 0.8           exit with code 1 below this overall accuracy (for CI)
 *   --out eval/results           where reports and raw outputs go
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { EVAL_DIR, loadVisits, photoFiles } from "./src/load.ts";
import { scoreVisit, summarize } from "./src/score.ts";
import { getOutput, type SourceOptions } from "./src/sources.ts";
import { consoleReport, markdownReport, plain } from "./src/report.ts";
import { clickHouseConfigFromEnv, toRows, writeToClickHouse } from "./src/clickhouse.ts";
import { judgeFreetextMisses } from "./src/judge.ts";
import type { TestVisit, VisitResult } from "./src/types.ts";

function parseArgs(argv: string[]) {
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith("--")) throw new Error(`Unexpected argument: ${arg}`);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(arg.slice(2), next);
      i++;
    } else flags.set(arg.slice(2), true);
  }
  const str = (name: string) => (typeof flags.get(name) === "string" ? (flags.get(name) as string) : undefined);
  return { has: (name: string) => flags.has(name), str };
}

function gitVersion(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: EVAL_DIR, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

async function pool<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const source: SourceOptions["source"] = args.str("api")
    ? "api"
    : args.str("outputs")
      ? "outputs"
      : args.str("module")
        ? "module"
        : ((args.str("source") as SourceOptions["source"] | undefined) ?? "oracle");
  if (!["oracle", "empty", "outputs", "api", "module"].includes(source)) throw new Error(`Unknown source: ${source}`);
  const options: SourceOptions = {
    source,
    apiBase: args.str("api"),
    outputsDir: args.str("outputs"),
    modulePath: args.str("module"),
    timeoutMs: Number(args.str("timeout") ?? 600) * 1000,
  };
  const visits = loadVisits(args.str("visits")?.split(",").filter(Boolean));
  const runId = `er_${new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)}_${randomBytes(3).toString("hex")}`;
  const pipelineVersion = args.str("pipeline-version") ?? (source === "oracle" || source === "empty" ? source : gitVersion());
  const outDir = resolve(args.str("out") ?? join(EVAL_DIR, "results"), runId);
  mkdirSync(join(outDir, "outputs"), { recursive: true });

  console.log(`Running ${visits.length} visit(s) from source "${plain(source)}" ...`);
  const results = await pool(visits, Number(args.str("concurrency") ?? 3), async (visit: TestVisit): Promise<VisitResult> => {
    const startedAt = new Date().toISOString();
    const base = { visitId: visit.expected.visitId, title: visit.meta.title, startedAt };
    try {
      const output = await getOutput(visit, options);
      writeFileSync(join(outDir, "outputs", `${visit.expected.visitId}.json`), JSON.stringify(output, null, 2));
      const checks = scoreVisit(visit, output, photoFiles(visit));
      console.log(`  ${plain(visit.expected.visitId)}  scored, ${checks.filter((c) => c.correct).length}/${checks.length}`);
      return { ...base, pipelineVisitId: output.visitId ?? null, finishedAt: new Date().toISOString(), error: null, checks };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.log(`  ${plain(visit.expected.visitId)}  failed: ${plain(message)}`);
      // A visit that did not run counts as all wrong, so a crash can never look like a good score.
      const checks = scoreVisit(visit, {}, photoFiles(visit)).map((c) => (c.correct ? { ...c, correct: false, errorType: "run_failed", actual: "(run failed)" } : { ...c, errorType: "run_failed" }));
      return { ...base, pipelineVisitId: null, finishedAt: new Date().toISOString(), error: message, checks };
    }
  });

  const allChecks = () => results.flatMap((r) => r.checks);
  if (args.has("judge")) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("--judge needs GEMINI_API_KEY");
    const accepted = await judgeFreetextMisses(allChecks(), key);
    console.log(`Judge accepted ${accepted} free-text answer(s) that the key-fact check had rejected.`);
  }

  const summary = summarize(allChecks());
  console.log(`\n${consoleReport(runId, source, summary, results)}`);
  writeFileSync(join(outDir, "report.md"), markdownReport(runId, source, pipelineVersion, summary, results));
  writeFileSync(join(outDir, "results.json"), JSON.stringify({ runId, source, pipelineVersion, summary, results }, null, 2));
  console.log(`\nReport: ${join(outDir, "report.md")}`);

  if (args.has("clickhouse")) {
    const config = clickHouseConfigFromEnv();
    if (!config) throw new Error("--clickhouse needs CLICKHOUSE_URL (and CLICKHOUSE_USER, CLICKHOUSE_PASSWORD, CLICKHOUSE_DATABASE)");
    const rows = toRows(runId, pipelineVersion, results, (visitId) => summarize(allChecks().filter((c) => c.visitId === visitId)));
    await writeToClickHouse(config, rows);
    console.log(`ClickHouse: wrote ${rows.runs.length} run row(s) and ${rows.items.length} check row(s) to ${config.database}.`);
  }

  const min = args.str("min-accuracy");
  if (min && summary.overall.accuracy < Number(min)) {
    console.error(`Accuracy ${summary.overall.accuracy.toFixed(3)} is below --min-accuracy ${min}.`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(plain(err instanceof Error ? err.message : err, 2000));
  process.exit(1);
});
