/** Turns check rows into something a person can read: a console summary and a Markdown report. */
import type { Check, VisitResult } from "./types.ts";
import type { Summary, Tally } from "./score.ts";

const pct = (t: Tally) => `${(t.accuracy * 100).toFixed(1)}%`.padStart(6);
const frac = (t: Tally) => `${t.correct}/${t.total}`;

function table(title: string, rows: Record<string, Tally>): string[] {
  const width = Math.max(...Object.keys(rows).map((k) => k.length), 10);
  return [title, ...Object.entries(rows).map(([k, t]) => `  ${k.padEnd(width)}  ${pct(t)}  ${frac(t)}`), ""];
}

export function consoleReport(runId: string, source: string, summary: Summary, results: VisitResult[]): string {
  const lines: string[] = [];
  lines.push(`Eval run ${runId} (source: ${source})`, "");
  lines.push(`Overall  ${pct(summary.overall).trim()}  ${frac(summary.overall)} checks`, "");
  lines.push(...table("By visit", summary.byVisit));
  lines.push(...table("By metric", summary.byMetric));
  lines.push(...table("By item type", summary.byItemType));
  lines.push(...table("Status checks, by the status we expected", summary.byExpectedStatus));
  lines.push("Planted cases");
  for (const c of summary.cases) lines.push(`  ${c.passed ? "PASS" : "FAIL"}  ${c.visitId}  ${c.caseId}  (${c.correct}/${c.total})`);
  lines.push("");
  const failed = results.filter((r) => r.error);
  if (failed.length) {
    lines.push("Visits that did not run");
    for (const r of failed) lines.push(`  ${r.visitId}: ${r.error}`);
    lines.push("");
  }
  const misses = results.flatMap((r) => r.checks).filter((c) => !c.correct);
  if (misses.length) {
    lines.push(`Misses (${misses.length})`);
    for (const m of misses.slice(0, 40)) lines.push(`  ${m.visitId}  ${m.metric.padEnd(13)}  ${m.title.slice(0, 44).padEnd(44)}  expected ${m.expected} | got ${m.actual}  [${m.errorType}]`);
    if (misses.length > 40) lines.push(`  ... and ${misses.length - 40} more, see the report file`);
  }
  return lines.join("\n");
}

const md = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function markdownReport(runId: string, source: string, pipelineVersion: string, summary: Summary, results: VisitResult[]): string {
  const out: string[] = [];
  const mdTable = (head: string, rows: Record<string, Tally>) => {
    out.push(`| ${head} | Accuracy | Correct |`, "| --- | ---: | ---: |");
    for (const [k, t] of Object.entries(rows)) out.push(`| ${md(k)} | ${pct(t).trim()} | ${frac(t)} |`);
    out.push("");
  };
  out.push(`# Eval run ${runId}`, "", `Source: ${source}. Pipeline version: ${pipelineVersion}.`, "");
  out.push(`**Overall: ${pct(summary.overall).trim()}** (${frac(summary.overall)} checks)`, "");
  out.push("## By visit", "");
  mdTable("Visit", summary.byVisit);
  out.push("## By metric", "");
  mdTable("Metric", summary.byMetric);
  out.push("## By item type", "");
  mdTable("Item type", summary.byItemType);
  out.push("## Status checks, by the status we expected", "");
  mdTable("Expected status", summary.byExpectedStatus);
  out.push("## Planted cases", "", "| Visit | Case | Result | Checks |", "| --- | --- | --- | ---: |");
  for (const c of summary.cases) out.push(`| ${c.visitId} | ${c.caseId} | ${c.passed ? "pass" : "**fail**"} | ${c.correct}/${c.total} |`);
  out.push("");
  const misses: Check[] = results.flatMap((r) => r.checks).filter((c) => !c.correct);
  out.push(`## Misses (${misses.length})`, "");
  if (misses.length) {
    out.push("| Visit | Metric | Item | Expected | Got | Why |", "| --- | --- | --- | --- | --- | --- |");
    for (const m of misses) out.push(`| ${m.visitId} | ${m.metric} | ${md(m.title)} | ${md(m.expected)} | ${md(m.actual)} | ${m.errorType} |`);
  } else out.push("None.");
  out.push("");
  return out.join("\n");
}
