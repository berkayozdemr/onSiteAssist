/** Tests for the scorer itself. Run with: node --test eval/test/ */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadVisit, loadVisits, photoFiles } from "../src/load.ts";
import { emptyOutput, oracleOutput } from "../src/oracle.ts";
import { containsFact, missingFacts, normalizeStatus, scoreVisit, summarize } from "../src/score.ts";
import { ruleProblems, visibility } from "../src/checklist.ts";
import { toRows } from "../src/clickhouse.ts";
import type { ActualOutput, Check, TestVisit } from "../src/types.ts";

const perfect = (visit: TestVisit): ActualOutput => structuredClone(oracleOutput(visit, photoFiles(visit)));
const score = (visit: TestVisit, output: ActualOutput): Check[] => scoreVisit(visit, output, photoFiles(visit));
const wrong = (checks: Check[]) => checks.filter((c) => !c.correct);
const itemByTitle = (visit: TestVisit, title: string): string => {
  const hit = Object.entries(visit.expected.items).find(([, e]) => e.title === title);
  assert.ok(hit, `no item titled ${title}`);
  return hit[0];
};
const caseResult = (checks: Check[], caseId: string) => summarize(checks).cases.find((c) => c.caseId === caseId);

test("the perfect output scores 100 % on every visit", () => {
  for (const visit of loadVisits()) assert.deepEqual(wrong(score(visit, perfect(visit))), [], visit.expected.visitId);
});

test("an empty output scores badly and fails every planted flag", () => {
  const visit = loadVisit("visit-02");
  const checks = score(visit, emptyOutput(visit, photoFiles(visit)));
  assert.ok(summarize(checks).overall.accuracy < 0.5);
  assert.equal(checks.filter((c) => c.metric === "flag" && c.errorType === "flag_not_raised").length, 7);
});

test("a conflict reported as a plain answer fails status, value and the planted case", () => {
  const visit = loadVisit("visit-03");
  const output = perfect(visit);
  const id = itemByTitle(visit, "How is hot water supplied?");
  const instant = visit.checklist.blocks.flatMap((b) => b.segments.flatMap((s) => s.items)).find((i) => i.id === id)!.parts!.find((p) => p.text === "Instantaneous water heater")!.id;
  output.items![id] = { ...output.items![id], status: "filled", value: { partIds: [instant] }, evidence: [{ type: "transcript", segment: visit.expected.items[id]!.evidence!.segments![0]!, quote: "" }] };
  const checks = score(visit, output);
  const misses = wrong(checks).filter((c) => c.itemId === id);
  assert.deepEqual(misses.map((c) => c.metric).sort(), ["evidence", "status", "value"]);
  assert.equal(misses.find((c) => c.metric === "status")!.errorType, "conflict_reported_as_filled");
  assert.equal(misses.find((c) => c.metric === "evidence")!.errorType, "one_sided_conflict_evidence");
  assert.equal(caseResult(checks, "hot_water_conflict")!.passed, false);
  assert.equal(caseResult(checks, "tile_conflict")!.passed, true);
});

test("a missing risk flag, a wrong level and a false alarm are each counted", () => {
  const visit = loadVisit("visit-02");
  const output = perfect(visit);
  output.flags = output.flags!.filter((f) => f.ruleId !== "possible_asbestos");
  output.flags.find((f) => f.ruleId === "old_meter_cabinet")!.level = "info";
  output.flags.push({ ruleId: "existing_wallbox", level: "info", text: "", evidence: [] });
  const errors = wrong(score(visit, output)).map((c) => c.errorType).sort();
  assert.deepEqual(errors, ["false_alarm", "flag_not_raised", "wrong_level"]);
});

test("hidden items reported as missing are wrong, and so is a photo sorted into a hidden slot", () => {
  const visit = loadVisit("visit-04");
  const output = perfect(visit);
  const id = itemByTitle(visit, "How is hot water supplied?");
  output.items![id]!.status = "missing";
  const heating = itemByTitle(visit, "Photos of the current heating system");
  const part = Object.keys(output.items![heating]!.parts!)[0]!;
  output.items![heating]!.parts![part] = { status: "filled", photoIds: ["p_IMG_4447"] };
  const misses = wrong(score(visit, output));
  assert.ok(misses.some((c) => c.itemId === id && c.errorType === "hidden_reported_as_missing"));
  assert.ok(misses.some((c) => c.itemId === heating && c.errorType === "misplaced_photo"));
  assert.ok(misses.some((c) => c.itemId === "unsorted" && c.errorType === "photo_sorted_into_wrong_slot"));
  assert.equal(caseResult(score(visit, output), "orphan_photos")!.passed, false);
});

test("a heat pump flag after the heat pump was dropped is a false alarm", () => {
  const visit = loadVisit("visit-04");
  const output = perfect(visit);
  output.flags!.push({ ruleId: "no_hot_water_tank", level: "medium", text: "", evidence: [] });
  const checks = score(visit, output);
  assert.equal(caseResult(checks, "no_heat_pump_flags")!.passed, false);
});

test("a bad photo accepted into a filled slot is caught, unless the output marks it unusable", () => {
  const visit = loadVisit("visit-03");
  const output = perfect(visit);
  const meterItem = itemByTitle(visit, "Photo of meter 1.8.0 (readable meter number and reading)");
  for (const part of Object.values(output.items![meterItem]!.parts!)) part.status = "filled";
  let checks = score(visit, output);
  assert.ok(wrong(checks).some((c) => c.metric === "photo_quality" && c.errorType === "bad_photo_accepted"));
  // photo ids map back to file names through output.photos
  output.photos!.find((p) => p.fileName === "IMG_3318.jpg")!.usable = false;
  checks = score(visit, output);
  assert.ok(!wrong(checks).some((c) => c.metric === "photo_quality"));
});

test("photo ids are mapped to file names through output.photos", () => {
  const visit = loadVisit("visit-01");
  const output = JSON.parse(JSON.stringify(perfect(visit)).replaceAll("p_IMG_", "p_x9")) as ActualOutput;
  assert.deepEqual(wrong(score(visit, output)), []);
});

test("key facts: wording, spacing and number boundaries", () => {
  assert.ok(containsFact("Meter no. 1 EBZ 0102 345 678", "1EBZ0102345678"));
  assert.ok(containsFact("Door 80 cm wide, 1,95 m headroom", "1.95"));
  assert.ok(containsFact("born 14.03.1978", "1978"));
  assert.ok(!containsFact("built in 1975", "15"));
  assert.ok(!containsFact("door is 180 cm", "80"));
  assert.deepEqual(missingFacts("68 cm door", [["68"], ["1.75", "175"]]), [["1.75", "175"]]);
});

test("statuses are normalised, unknown ones are rejected", () => {
  assert.equal(normalizeStatus("needs human"), "needs_human");
  assert.equal(normalizeStatus("needsHuman"), "needs_human");
  assert.equal(normalizeStatus(undefined), "absent");
  assert.equal(normalizeStatus("done"), "invalid");
});

test("the conditional checklist has well-formed rules and both branches of the heat pump block", () => {
  const dropped = loadVisit("visit-04");
  const kept = loadVisit("visit-05");
  assert.deepEqual(ruleProblems(dropped.checklist), []);
  const hotWater = itemByTitle(kept, "How is hot water supplied?");
  const products = dropped.checklist.blocks[0]!.segments[0]!.items.find((i) => i.title?.startsWith("Which products"))!;
  const heatPump = products.parts!.find((p) => p.text === "Heat pump")!.id;
  assert.equal(visibility(dropped.checklist, new Set()).get(hotWater), false);
  assert.equal(visibility(dropped.checklist, new Set([heatPump])).get(hotWater), true);
  assert.equal(dropped.expected.items[hotWater]!.status, "hidden");
  assert.equal(kept.expected.items[hotWater]!.status, "filled");
});

test("ClickHouse rows follow the eval tables of db/schema.sql", () => {
  const visit = loadVisit("visit-01");
  const checks = score(visit, perfect(visit));
  const result = { visitId: "visit-01", title: "t", pipelineVisitId: "v_1", startedAt: "2026-11-28T16:00:00.000Z", finishedAt: "2026-11-28T16:01:00.000Z", error: null, checks };
  const rows = toRows("er_test", "abc123", [result], () => summarize(checks));
  assert.deepEqual(Object.keys(rows.runs[0]!), ["eval_run_id", "pipeline_version", "test_visit", "visit_id", "started_at", "finished_at", "summary_json"]);
  assert.deepEqual(Object.keys(rows.items[0]!), ["eval_run_id", "test_visit", "item_id", "part_id", "item_type", "metric", "expected", "actual", "correct", "error_type"]);
  assert.equal(rows.items.length, checks.length);
});
