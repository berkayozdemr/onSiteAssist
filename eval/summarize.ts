/**
 * Writes the numbers the app's accuracy page shows (packages/server/src/eval/summary.json) from the committed
 * reports in eval/reports. Which reports count as "before" and "after" is set in
 * eval/reports/dashboard.config.json.
 *
 *   node eval/summarize.ts
 *
 * After a new test run: put its reports under eval/reports, point the config at them, run this, commit.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EVAL_DIR = dirname(fileURLToPath(import.meta.url));
const REPORTS = join(EVAL_DIR, "reports");
const OUT = resolve(EVAL_DIR, "../packages/server/src/eval/summary.json");

type Score = { correct: number; total: number };
type Row = { id: string; label: string; detail?: string; after: Score; before?: Score };
type SuiteId = "visits_original" | "visits_hard" | "photos" | "chat";
type Suite = { id: SuiteId; title: string; unit: string; about: string; after: Score; before?: Score; beforeNote?: string; groups: { title: string; rows: Row[] }[] };
type Failure = { suite: SuiteId; text: string; count: number; where: string[] };

type Check = { visitId: string; title: string; metric: string; correct: boolean; errorType: string | null };
type VisitRun = { pipelineVersion: string; results: { visitId: string; title: string; checks: Check[] }[] };
type PhotoRun = { model: string; rows: { case: string; debatable: boolean; ok: boolean; slotOk: boolean; slotProblem: string; categoryOk: boolean; poorExpected: boolean | null; poorFound: boolean; issueOk: boolean | null; factsForbidden: string[]; factsMissing: string[] }[] };
type ChatRun = { results: { id: string; title: string; probe: boolean; ok: boolean; turns: { problems: string[] }[] }[] };
type Config = {
  runDate: string;
  models: string[];
  visits: { after: string; groups: { id: SuiteId; title: string; about: string; from: number; to: number; before?: string; beforeNote?: string }[] };
  photos: { title: string; about: string; before?: string; after: string; beforeNote?: string };
  chat: { title: string; about: string; before?: string; after: string; beforeNote?: string };
  notes: string[];
};

const read = <T>(path: string) => JSON.parse(readFileSync(join(REPORTS, path), "utf8")) as T;
const score = (flags: boolean[]): Score => ({ correct: flags.filter(Boolean).length, total: flags.length });
const visitNumber = (visitId: string) => Number(visitId.replace(/\D/g, ""));
const unique = <T>(list: T[]) => [...new Set(list)];

const METRIC_LABEL: Record<string, string> = {
  status: "Right status",
  value: "Right value",
  evidence: "Right evidence",
  slot: "Photo in the right slot",
  flag: "Risk warnings",
  photo_quality: "Bad photos caught",
};

/** What kind of mistake an error type is, in the words the page shows. */
function mistake(errorType: string | null): string {
  const type = errorType ?? "wrong";
  if (/photo_in_wrong_slot|misplaced_photo|photo_not_sorted|photo_sorted_into_wrong_slot/.test(type)) return "Photo sorted into the wrong slot";
  if (type === "bad_photo_accepted") return "Bad photo accepted as good";
  if (type === "filled_reported_as_conflict") return "Conflict reported where the answer is clear";
  if (/conflict_reported_as|conflict_not_reported|one_sided_conflict/.test(type)) return "Planted contradiction missed";
  if (type === "filled_reported_as_needs_human") return "Clear answer sent to a person";
  if (/filled_reported_as_missing|no_value/.test(type)) return "Answer left empty";
  if (type === "missing_reported_as_filled") return "Filled in although nothing was said";
  if (type === "false_alarm") return "Risk warning raised without cause";
  if (type === "missed_flag") return "Risk warning missed";
  if (/option|wrong_value|wrong_text/.test(type)) return "Wrong option or value";
  if (/evidence/.test(type)) return "Wrong or missing evidence";
  return type.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase());
}

/** The "By visit" and "By metric" tables of an older markdown report, for a run whose results.json was not kept. */
function scoresFromMarkdown(path: string): { byVisit: Map<string, Score>; byMetric: Map<string, Score> } {
  const text = readFileSync(join(REPORTS, path), "utf8");
  const table = (heading: string) => {
    const rows = new Map<string, Score>();
    const section = text.split(`## ${heading}`)[1]?.split("\n## ")[0] ?? "";
    for (const line of section.split("\n")) {
      const match = /^\|\s*([\w-]+)\s*\|[^|]*\|\s*(\d+)\/(\d+)\s*\|/.exec(line);
      if (match) rows.set(match[1]!, { correct: Number(match[2]), total: Number(match[3]) });
    }
    return rows;
  };
  return { byVisit: table("By visit"), byMetric: table("By metric") };
}

const sum = (scores: Score[]): Score => ({ correct: scores.reduce((total, entry) => total + entry.correct, 0), total: scores.reduce((total, entry) => total + entry.total, 0) });

function visitSuites(config: Config): { suites: Suite[]; failures: Failure[]; version: string } {
  const after = read<VisitRun>(config.visits.after);
  const suites: Suite[] = [];
  const failures: Failure[] = [];
  for (const group of config.visits.groups) {
    const inGroup = (visitId: string) => visitNumber(visitId) >= group.from && visitNumber(visitId) <= group.to;
    const visits = after.results.filter((result) => inGroup(result.visitId));
    const checks = visits.flatMap((result) => result.checks);

    // The earlier run: a results.json when it was kept, otherwise the tables of its markdown report.
    let beforeVisit = new Map<string, Score>();
    let beforeMetric = new Map<string, Score>();
    if (group.before?.endsWith(".json")) {
      const run = read<VisitRun>(group.before);
      const old = run.results.filter((result) => inGroup(result.visitId));
      beforeVisit = new Map(old.map((result) => [result.visitId, score(result.checks.map((check) => check.correct))]));
      for (const metric of unique(old.flatMap((result) => result.checks.map((check) => check.metric)))) {
        beforeMetric.set(metric, score(old.flatMap((result) => result.checks).filter((check) => check.metric === metric).map((check) => check.correct)));
      }
    } else if (group.before) {
      const tables = scoresFromMarkdown(group.before);
      beforeVisit = new Map([...tables.byVisit].filter(([visitId]) => inGroup(visitId)));
      // The metric table of a markdown report covers all its visits, so it only counts when the group is all of them.
      if ([...tables.byVisit.keys()].every(inGroup)) beforeMetric = tables.byMetric;
    }

    const withBefore = <T extends Row>(row: T, before: Score | undefined): T => (before ? { ...row, before } : row);
    suites.push({
      id: group.id,
      title: group.title,
      unit: "checks",
      about: group.about,
      after: score(checks.map((check) => check.correct)),
      ...(beforeVisit.size > 0 ? { before: sum([...beforeVisit.values()]) } : {}),
      ...(group.beforeNote ? { beforeNote: group.beforeNote } : {}),
      groups: [
        {
          title: "By kind of check",
          rows: Object.keys(METRIC_LABEL)
            .filter((metric) => checks.some((check) => check.metric === metric))
            .map((metric) => withBefore({ id: metric, label: METRIC_LABEL[metric]!, after: score(checks.filter((check) => check.metric === metric).map((check) => check.correct)) }, beforeMetric.get(metric))),
        },
        {
          title: "By visit",
          rows: visits.map((result) => withBefore({ id: result.visitId, label: `Visit ${visitNumber(result.visitId)}`, detail: result.title, after: score(result.checks.map((check) => check.correct)) }, beforeVisit.get(result.visitId))),
        },
      ],
    });

    const wrong = checks.filter((check) => !check.correct);
    for (const kind of unique(wrong.map((check) => mistake(check.errorType)))) {
      const cases = wrong.filter((check) => mistake(check.errorType) === kind);
      // Flag and fact names are written with underscores (old_meter_cabinet). The page shows words.
      const items = unique(cases.map((check) => check.title.replace(/_/g, " ").replace(/\s+/g, " ").trim()));
      failures.push({
        suite: group.id,
        text: `${kind}: ${items.slice(0, 3).join("; ")}${items.length > 3 ? ` and ${items.length - 3} more` : ""}`,
        count: cases.length,
        where: unique(cases.map((check) => `Visit ${visitNumber(check.visitId)}`)),
      });
    }
  }
  return { suites, failures, version: after.pipelineVersion };
}

function photoSuite(config: Config): { suite: Suite; failures: Failure[] } {
  const after = read<PhotoRun>(config.photos.after);
  const before = config.photos.before ? read<PhotoRun>(config.photos.before) : null;
  const caseLabel = (name: string) => name.replace(/-/g, " ").replace(/^./, (letter) => letter.toUpperCase());
  const measures: [string, string, (row: PhotoRun["rows"][number]) => boolean | null][] = [
    ["slot", "Sorted into the right slot", (row) => row.slotOk],
    ["poor_found", "Bad photos caught", (row) => (row.poorExpected === true ? row.poorFound : null)],
    ["good_kept", "Good photos kept", (row) => (row.poorExpected === false ? !row.poorFound : null)],
    ["no_invention", "No invented detail", (row) => row.factsForbidden.length === 0],
    ["facts", "Labels read correctly", (row) => row.factsMissing.length === 0],
  ];
  const measure = (run: PhotoRun, test: (row: PhotoRun["rows"][number]) => boolean | null) => score(run.rows.map(test).filter((result): result is boolean => result !== null));
  const cases = unique(after.rows.map((row) => row.case));
  const byCase = (run: PhotoRun, name: string) => score(run.rows.filter((row) => row.case === name).map((row) => row.ok));
  const suite: Suite = {
    id: "photos",
    title: config.photos.title,
    unit: "photos",
    about: config.photos.about,
    after: score(after.rows.map((row) => row.ok)),
    ...(before ? { before: score(before.rows.map((row) => row.ok)) } : {}),
    ...(config.photos.beforeNote ? { beforeNote: config.photos.beforeNote } : {}),
    groups: [
      { title: "By kind of check", rows: measures.map(([id, label, test]) => ({ id, label, after: measure(after, test), ...(before ? { before: measure(before, test) } : {}) })) },
      { title: "By case", rows: cases.map((name) => ({ id: name, label: caseLabel(name), after: byCase(after, name), ...(before ? { before: byCase(before, name) } : {}) })) },
    ],
  };
  const failures: Failure[] = cases.flatMap((name) => {
    const wrong = after.rows.filter((row) => row.case === name && !row.ok);
    if (wrong.length === 0) return [];
    const why = unique(wrong.map((row) => row.slotProblem || (row.factsForbidden.length ? `invented ${row.factsForbidden.join(", ")}` : "wrong verdict")));
    return [{ suite: "photos" as const, text: `${caseLabel(name)}: ${why.join("; ")}`, count: wrong.length, where: [caseLabel(name)] }];
  });
  return { suite, failures };
}

const ACTION_TEXT: Record<string, string> = {
  photo_guidance: "asked for another photo",
  photo_accepted: "accepted the photo",
  answer_recorded: "noted the answer",
  answer_unclear: "asked which option was meant",
  nothing_open: "said nothing is open",
  off_topic: "treated it as off-topic",
};
const action = (name: string) => ACTION_TEXT[name] ?? name.replace(/_/g, " ");

/** The chat eval's own wording ('did "x", expected y') in plain words. */
function plainProblem(problem: string): string {
  const match = /^did "(\w+)", expected ([\w, ]+)$/.exec(problem);
  if (!match) return problem;
  const wanted = match[2]!.split(/,\s*/).map(action).join(" or ");
  return `the bot ${action(match[1]!)}, it should have ${wanted}`;
}

function chatSuite(config: Config): { suite: Suite; failures: Failure[] } {
  const after = read<ChatRun>(config.chat.after);
  const before = config.chat.before ? read<ChatRun>(config.chat.before) : null;
  const scored = (run: ChatRun, prefix?: string) => score(run.results.filter((result) => !result.probe && (!prefix || result.id.startsWith(prefix))).map((result) => result.ok));
  const probes = (run: ChatRun) => score(run.results.filter((result) => result.probe).map((result) => result.ok));
  const row = (id: string, label: string, pick: (run: ChatRun) => Score): Row => ({ id, label, after: pick(after), ...(before ? { before: pick(before) } : {}) });
  const suite: Suite = {
    id: "chat",
    title: config.chat.title,
    unit: "conversations",
    about: config.chat.about,
    after: scored(after),
    ...(before ? { before: scored(before) } : {}),
    ...(config.chat.beforeNote ? { beforeNote: config.chat.beforeNote } : {}),
    groups: [
      {
        title: "By kind of conversation",
        rows: [row("text", "Written and spoken answers", (run) => scored(run, "T")), row("photo", "Photos sent in the chat", (run) => scored(run, "P")), row("probe", "Extra probes, not in the score", probes)],
      },
    ],
  };
  const failures: Failure[] = after.results
    .filter((result) => !result.ok)
    .map((result) => ({
      suite: "chat" as const,
      text: `${result.title}: ${unique(result.turns.flatMap((turn) => turn.problems)).map(plainProblem).join("; ") || "ended in the wrong state"}`,
      count: 1,
      where: [result.probe ? `${result.id} (probe)` : result.id],
    }));
  return { suite, failures };
}

const config = read<Config>("dashboard.config.json");
const visits = visitSuites(config);
const photos = photoSuite(config);
const chat = chatSuite(config);
const summary = {
  generatedAt: new Date().toISOString(),
  runDate: config.runDate,
  version: visits.version,
  models: unique([...config.models]),
  suites: [...visits.suites, photos.suite, chat.suite],
  failures: [...visits.failures, ...photos.failures, ...chat.failures].sort((a, b) => b.count - a.count),
  notes: config.notes,
};
writeFileSync(OUT, `${JSON.stringify(summary, null, 2)}\n`);
for (const suite of summary.suites) {
  const percent = (value: Score) => `${((100 * value.correct) / Math.max(1, value.total)).toFixed(1)}% (${value.correct}/${value.total})`;
  console.log(`${suite.title.padEnd(26)} ${suite.before ? `${percent(suite.before)} -> ` : ""}${percent(suite.after)}`);
}
console.log(`${summary.failures.length} kinds of failure. Written to ${OUT}`);
