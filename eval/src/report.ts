/** Turns check rows into something a person can read: a console summary and a Markdown report. */
import type { Check, VisitResult } from "./types.ts";
import type { Summary, Tally } from "./score.ts";

/**
 * Names, titles and error texts come from the data under test, and end up in a terminal and in a report file.
 * Whatever they hold, each stays one line of plain text: control characters and line breaks are taken out (so no
 * value can start a line of its own or send escape codes to the terminal), and long values are cut.
 */
export const plain = (value: unknown, max = 300): string =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ")
    .trim()
    .slice(0, max);

const pct = (t: Tally) => `${(t.accuracy * 100).toFixed(1)}%`.padStart(6);
const frac = (t: Tally) => `${t.correct}/${t.total}`;

function table(title: string, rows: Record<string, Tally>): string[] {
  const width = Math.max(...Object.keys(rows).map((k) => k.length), 10);
  return [title, ...Object.entries(rows).map(([k, t]) => `  ${plain(k).padEnd(width)}  ${pct(t)}  ${frac(t)}`), ""];
}

export function consoleReport(runId: string, source: string, summary: Summary, results: VisitResult[]): string {
  const lines: string[] = [];
  lines.push(`Eval run ${plain(runId)} (source: ${plain(source)})`, "");
  lines.push(`Overall  ${pct(summary.overall).trim()}  ${frac(summary.overall)} checks`, "");
  lines.push(...table("By visit", summary.byVisit));
  lines.push(...table("By metric", summary.byMetric));
  lines.push(...table("By item type", summary.byItemType));
  lines.push(...table("Status checks, by the status we expected", summary.byExpectedStatus));
  lines.push("Planted cases");
  for (const c of summary.cases) lines.push(`  ${c.passed ? "PASS" : "FAIL"}  ${plain(c.visitId)}  ${plain(c.caseId)}  (${c.correct}/${c.total})`);
  lines.push("");
  const failed = results.filter((r) => r.error);
  if (failed.length) {
    lines.push("Visits that did not run");
    for (const r of failed) lines.push(`  ${plain(r.visitId)}: ${plain(r.error)}`);
    lines.push("");
  }
  const misses = results.flatMap((r) => r.checks).filter((c) => !c.correct);
  if (misses.length) {
    lines.push(`Misses (${misses.length})`);
    for (const m of misses.slice(0, 40)) lines.push(`  ${plain(m.visitId)}  ${plain(m.metric).padEnd(13)}  ${plain(m.title, 44).padEnd(44)}  expected ${plain(m.expected)} | got ${plain(m.actual)}  [${plain(m.errorType)}]`);
    if (misses.length > 40) lines.push(`  ... and ${misses.length - 40} more, see the report file`);
  }
  return lines.join("\n");
}

/** One table cell: plain text with nothing that Markdown or HTML would read as markup. */
const md = (s: unknown) => plain(s, 600).replace(/[\\|`*_<>[\]]/g, (char) => `\\${char}`);

export function markdownReport(runId: string, source: string, pipelineVersion: string, summary: Summary, results: VisitResult[]): string {
  const out: string[] = [];
  const mdTable = (head: string, rows: Record<string, Tally>) => {
    out.push(`| ${head} | Accuracy | Correct |`, "| --- | ---: | ---: |");
    for (const [k, t] of Object.entries(rows)) out.push(`| ${md(k)} | ${pct(t).trim()} | ${frac(t)} |`);
    out.push("");
  };
  out.push(`# Eval run ${md(runId)}`, "", `Source: ${md(source)}. Pipeline version: ${md(pipelineVersion)}.`, "");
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
  for (const c of summary.cases) out.push(`| ${md(c.visitId)} | ${md(c.caseId)} | ${c.passed ? "pass" : "**fail**"} | ${c.correct}/${c.total} |`);
  out.push("");
  const misses: Check[] = results.flatMap((r) => r.checks).filter((c) => !c.correct);
  out.push(`## Misses (${misses.length})`, "");
  if (misses.length) {
    out.push("| Visit | Metric | Item | Expected | Got | Why |", "| --- | --- | --- | --- | --- | --- |");
    for (const m of misses) out.push(`| ${md(m.visitId)} | ${md(m.metric)} | ${md(m.title)} | ${md(m.expected)} | ${md(m.actual)} | ${md(m.errorType)} |`);
  } else out.push("None.");
  out.push("");
  return out.join("\n");
}
