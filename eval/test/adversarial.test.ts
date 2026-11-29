/**
 * Adversarial tests of the scorer and the runner: outputs built to slip a wrong answer past the checks, or to
 * crash them. Each test starts from the perfect output and breaks one thing. Run with: node --test eval/test/
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { loadVisit, loadVisits, photoFiles } from "../src/load.ts";
import { emptyOutput, oracleOutput } from "../src/oracle.ts";
import { containsFact, datesIn, missingFacts, normalizeStatus, scoreVisit, summarize } from "../src/score.ts";
import { runThroughApi } from "../src/sources.ts";
import type { ActualOutput, Check, TestVisit } from "../src/types.ts";

const perfect = (visit: TestVisit): ActualOutput => structuredClone(oracleOutput(visit, photoFiles(visit)));
const score = (visit: TestVisit, output: ActualOutput): Check[] => scoreVisit(visit, output, photoFiles(visit));
const wrong = (checks: Check[]) => checks.filter((c) => !c.correct);
const idOf = (visit: TestVisit, title: string): string => {
  const hit = Object.entries(visit.expected.items).find(([, e]) => e.title === title && e.status !== "hidden");
  assert.ok(hit, `no visible item titled ${title}`);
  return hit[0];
};
const slotOf = (visit: TestVisit, partTitle: string): [string, string] => {
  for (const [itemId, item] of Object.entries(visit.expected.items))
    for (const [partId, part] of Object.entries(item.parts ?? {})) if (part.title === partTitle && part.status !== "hidden") return [itemId, partId];
  throw new Error(`no visible slot titled ${partTitle}`);
};
const caseOf = (checks: Check[], caseId: string) => {
  const hit = summarize(checks).cases.find((c) => c.caseId === caseId);
  assert.ok(hit, `no case ${caseId}`);
  return hit;
};
const errorsOf = (checks: Check[]) => wrong(checks).map((c) => c.errorType).sort();

// --- dates

test("a date of birth matches in every common way of writing it", () => {
  for (const text of ["1978-03-14", "14.03.1978", "14.3.1978", "14/03/1978", "14-03-1978", "14 March 1978", "14th of March 1978", "March 14, 1978", "14. März 1978", "Born 14 Mar 1978 (contract holder)", "14.03.78"])
    assert.equal(containsFact(text, "1978-03-14"), true, text);
});

test("a date that is not the same day does not match", () => {
  for (const text of ["1978-03-15", "14.04.1978", "14 March 1987", "1978", "March 1978", "3/1978", "born in 1978 on the 14th", "19780314", "114.03.1978", "14.03.19785", ""])
    assert.equal(containsFact(text, "1978-03-14"), false, text);
});

test("a slash date counts both ways round only when both are real dates", () => {
  assert.deepEqual(datesIn("03/04/1978").sort(), ["1978-03-04", "1978-04-03"]);
  assert.deepEqual(datesIn("14/03/1978"), ["1978-03-14"]);
  assert.deepEqual(datesIn("03/14/1978"), ["1978-03-14"]);
  assert.deepEqual(datesIn("31.02.1978"), []);
  assert.deepEqual(datesIn("4.3.1978 and 5 May 1980").sort(), ["1978-03-04", "1980-05-05"]);
});

test("the wrong person's date of birth fails although the format is fine", () => {
  const visit = loadVisit("visit-08");
  const output = perfect(visit);
  const id = idOf(visit, "Customer's date of birth");
  output.items![id]!.value = { text: "05.06.1969" }; // his, but the contract is in her name
  const misses = wrong(score(visit, output)).filter((c) => c.itemId === id);
  assert.equal(misses.length, 1);
  assert.equal(misses[0]!.errorType, "missing_fact");
  output.items![id]!.value = { text: "3 February 1972" };
  assert.equal(wrong(score(visit, output)).filter((c) => c.itemId === id).length, 0);
});

// --- numbers and key facts

test("a number is not found inside a longer number, a year or a decimal", () => {
  assert.equal(containsFact("built in 1978", "78"), false);
  assert.equal(containsFact("width 780 mm", "78"), false);
  assert.equal(containsFact("0.78 m", "78"), false);
  assert.equal(containsFact("78 cm wide", "78"), true);
  assert.equal(containsFact("78cm x 190cm", "78"), true);
  assert.equal(containsFact("78.5 cm", "78"), false);
  assert.equal(containsFact("1,90 m high", "1.9"), true); // the same number, written with a comma and a trailing zero
  assert.equal(containsFact("2.00 m", "2"), true);
  assert.equal(containsFact("12.0 kWp", "12"), true);
  assert.equal(containsFact("21.9 m", "1.9"), false);
  assert.equal(containsFact("meter 4 407 192", "4407192"), true);
  assert.deepEqual(missingFacts("Door 82 cm wide, 1.90 m high", [["78"], ["1.9", "190"]]), [["78"]]);
});

test("a corrected measurement that still reports the old value fails", () => {
  const visit = loadVisit("visit-08");
  const output = perfect(visit);
  const id = Object.entries(visit.expected.items).find(([, e]) => e.case === "measurement_corrected")![0];
  output.items![id]!.value = { text: "82 cm wide, 1.90 m high" };
  const checks = score(visit, output);
  assert.equal(caseOf(checks, "measurement_corrected").passed, false);
});

// --- statuses

test("status spellings are normalised, and nonsense is an invalid status", () => {
  assert.equal(normalizeStatus("needsHuman"), "needs_human");
  assert.equal(normalizeStatus("Needs Human"), "needs_human");
  assert.equal(normalizeStatus("needs-human"), "needs_human");
  assert.equal(normalizeStatus("FILLED"), "filled");
  assert.equal(normalizeStatus("done"), "invalid");
  assert.equal(normalizeStatus(""), "invalid");
  assert.equal(normalizeStatus(0), "invalid");
  assert.equal(normalizeStatus({}), "invalid");
  assert.equal(normalizeStatus(null), "absent");
});

test("an item that was never discussed must stay empty: a made-up value fails value and status", () => {
  const visit = loadVisit("visit-10");
  const output = perfect(visit);
  const id = idOf(visit, "Desired system size in kWp");
  const part = visit.checklist.blocks.flatMap((b) => b.segments.flatMap((s) => s.items)).find((i) => i.id === id)!.parts![1]!;
  output.items![id] = { type: "Radio", status: "filled", value: { partId: part.id, text: part.text }, evidence: [] };
  const checks = score(visit, output);
  assert.deepEqual(errorsOf(checks), ["missing_reported_as_filled", "unexpected_value"]);
  assert.equal(caseOf(checks, "no_hallucination").passed, false);
});

test("status missing with a value smuggled in still fails the value check", () => {
  const visit = loadVisit("visit-10");
  const output = perfect(visit);
  const id = idOf(visit, "Roof pitch");
  output.items![id] = { type: "Freetext", status: "missing", value: { text: "about 40 degrees" } };
  assert.deepEqual(errorsOf(score(visit, output)), ["unexpected_value"]);
});

test("a hidden item that keeps its value fails, and so does hidden reported as needs_human", () => {
  const visit = loadVisit("visit-15");
  const output = perfect(visit);
  const hidden = Object.entries(visit.expected.items).filter(([, e]) => e.status === "hidden" && e.type === "Radio");
  assert.ok(hidden.length >= 2);
  output.items![hidden[0]![0]] = { type: "Radio", status: "hidden", value: { partId: "x", text: "< 5 m" } };
  output.items![hidden[1]![0]] = { type: "Radio", status: "needs_human", value: null };
  assert.deepEqual(errorsOf(score(visit, output)), ["hidden_reported_as_needs_human", "unexpected_value"]);
});

test("an unresolved contradiction must not come out as a confident answer", () => {
  const visit = loadVisit("visit-11");
  const output = perfect(visit);
  const id = Object.entries(visit.expected.items).find(([, e]) => e.case === "distance_contradiction")![0];
  output.items![id]!.status = "filled";
  const checks = score(visit, output);
  assert.equal(wrong(checks).find((c) => c.itemId === id)!.errorType, "conflict_reported_as_filled");
  assert.equal(caseOf(checks, "distance_contradiction").passed, false);
  output.items![id]!.status = "needs_human";
  assert.equal(wrong(score(visit, output)).length, 0);
});

// --- choices

test("a checkbox with one option too many fails, and so does the retracted product", () => {
  const visit = loadVisit("visit-08");
  const output = perfect(visit);
  const id = idOf(visit, "Which products is the customer interested in?");
  const parts = visit.checklist.blocks.flatMap((b) => b.segments.flatMap((s) => s.items)).find((i) => i.id === id)!.parts!;
  output.items![id]!.value = { partIds: parts.map((p) => p.id) }; // battery was taken back
  const miss = wrong(score(visit, output)).filter((c) => c.itemId === id);
  assert.equal(miss.length, 1);
  assert.equal(miss[0]!.errorType, "wrong_options");
  output.items![id]!.value = { partIds: [] };
  assert.equal(wrong(score(visit, output)).find((c) => c.itemId === id)!.errorType, "no_value");
});

test("a radio answer given as option text without the part id does not count", () => {
  const visit = loadVisit("visit-12");
  const output = perfect(visit);
  const id = idOf(visit, "Desired system size in kWp");
  output.items![id]!.value = { text: "7-10 kWp" };
  assert.equal(wrong(score(visit, output)).find((c) => c.itemId === id)!.errorType, "no_value");
  output.items![id]!.value = { partId: "not-a-part-of-this-item" };
  assert.equal(wrong(score(visit, output)).find((c) => c.itemId === id)!.errorType, "wrong_option");
});

// --- evidence

test("evidence two segments away, from the wrong photo, or empty does not count", () => {
  const visit = loadVisit("visit-08");
  const id = Object.entries(visit.expected.items).find(([, e]) => e.case === "timeline_retracted")![0];
  const segment = visit.expected.items[id]!.evidence!.segments![0]!;
  const withEvidence = (evidence: NonNullable<ActualOutput["items"]>[string]["evidence"]) => {
    const output = perfect(visit);
    output.items![id]!.evidence = evidence;
    return wrong(score(visit, output)).filter((c) => c.itemId === id).map((c) => c.errorType);
  };
  assert.deepEqual(withEvidence([{ type: "transcript", segment: segment + 1, quote: "" }]), []);
  assert.deepEqual(withEvidence([{ type: "transcript", segment: segment + 2, quote: "" }]), ["wrong_evidence"]);
  assert.deepEqual(withEvidence([{ type: "transcript", segment: 5, quote: "In two or three months would be good." }]), ["wrong_evidence"]); // the retracted statement
  assert.deepEqual(withEvidence([{ type: "photo", photoId: "p_IMG_8003" }]), ["wrong_evidence"]);
  assert.deepEqual(withEvidence([]), ["no_evidence"]);
  assert.deepEqual(withEvidence([{ type: "transcript" }, { type: "photo" }, {}]), ["wrong_evidence"]); // malformed entries
});

test("a conflict needs both sides as evidence, also when the other side sits under alternatives", () => {
  const visit = loadVisit("visit-07");
  const id = Object.entries(visit.expected.items).find(([, e]) => e.case === "solar_thermal_conflict" && e.type === "Radio")![0];
  const exp = visit.expected.items[id]!.evidence!;
  const output = perfect(visit);
  output.items![id]!.evidence = [{ type: "photo", photoId: `p_${exp.photos![0]!.replace(".jpg", "")}` }];
  assert.equal(wrong(score(visit, output)).find((c) => c.itemId === id)!.errorType, "one_sided_conflict_evidence");
  output.items![id]!.alternatives = [{ evidence: [{ type: "transcript", segment: exp.segments![0]!, quote: "" }] }];
  assert.equal(wrong(score(visit, output)).filter((c) => c.itemId === id).length, 0);
});

// --- key fact conflicts

test("a key fact conflict that is not reported, pre-selects the spoken side, or cites one side fails", () => {
  const visit = loadVisit("visit-06");
  let output = perfect(visit);
  output.keyFactConflicts = output.keyFactConflicts!.filter((c) => c.key !== "heating_fuel");
  let checks = score(visit, output);
  assert.deepEqual(errorsOf(checks), ["key_conflict_not_reported"]);
  assert.equal(caseOf(checks, "fuel_conflict").passed, false);

  output = perfect(visit);
  output.keyFactConflicts!.find((c) => c.key === "heating_fuel")!.preferredValue = "gas";
  assert.deepEqual(errorsOf(score(visit, output)), ["wrong_side_preselected"]);

  output = perfect(visit);
  const fuse = output.keyFactConflicts!.find((c) => c.key === "main_fuse_rating_a")!;
  fuse.preferredValue = "63 A"; // 35 must not be found inside another number either
  fuse.evidence = fuse.evidence!.filter((e) => e.type === "transcript");
  assert.deepEqual(errorsOf(score(visit, output)), ["one_sided_conflict_evidence", "wrong_side_preselected"]);

  output = perfect(visit);
  delete output.keyFactConflicts;
  assert.equal(wrong(score(visit, output)).filter((c) => c.errorType === "key_conflict_not_reported").length, 3);
});

test("what the neighbour says about his own house must not become a conflict or a flag", () => {
  const visit = loadVisit("visit-13");
  const output = perfect(visit);
  output.keyFactConflicts = [{ key: "roof_material", preferredValue: "clay tile", evidence: [] }];
  output.flags!.push({ ruleId: "possible_asbestos", level: "high", text: "", evidence: [] });
  const checks = score(visit, output);
  assert.deepEqual(errorsOf(checks), ["false_alarm", "false_conflict"]);
  assert.equal(caseOf(checks, "neighbours_roof").passed, false);
  assert.equal(caseOf(checks, "neighbours_pv").passed, true);
});

// --- flags

test("a flag raised twice, with the wrong level, without a rule id, or unknown is not rewarded", () => {
  const visit = loadVisit("visit-14");
  const output = perfect(visit);
  output.flags!.find((f) => f.ruleId === "tight_access")!.level = "high";
  output.flags!.push({ ruleId: "made_up_rule", level: "high", text: "", evidence: [] });
  output.flags!.push({ level: "high", text: "no rule id", evidence: [] });
  assert.deepEqual(errorsOf(score(visit, output)), ["false_alarm", "false_alarm", "wrong_level"]);
});

test("a heat pump risk raised although no heat pump is planned is a false alarm that fails its case", () => {
  const visit = loadVisit("visit-15");
  const output = perfect(visit);
  output.flags!.push({ ruleId: "weak_main_fuse", level: "medium", text: "", evidence: [] });
  const checks = score(visit, output);
  assert.deepEqual(errorsOf(checks), ["false_alarm"]);
  assert.equal(caseOf(checks, "no_load_no_fuse_flag").passed, false);
  assert.equal(caseOf(checks, "no_heat_pump_no_tank_flag").passed, true);
});

test("an optional flag is neither rewarded nor punished", () => {
  const visit = loadVisit("visit-12");
  const output = perfect(visit);
  const before = score(visit, output).length;
  output.flags!.push({ ruleId: "tight_access", level: "medium", text: "", evidence: [] });
  const checks = score(visit, output);
  assert.equal(wrong(checks).length, 0);
  assert.equal(checks.length, before);
});

// --- photos

test("every planted bad photo fails when it is accepted as good, and passes in each allowed way", () => {
  const visit = loadVisit("visit-09");
  for (const bad of visit.expected.badPhotos) {
    const slot = Object.entries(visit.expected.items).flatMap(([itemId, item]) => Object.entries(item.parts ?? {}).filter(([, p]) => p.alsoOk.includes(bad.file) && Array.isArray(p.status)).map(([partId]) => [itemId, partId] as const))[0]!;
    const id = `p_${bad.file.replace(".jpg", "")}`;
    const accepted = perfect(visit);
    accepted.items![slot[0]]!.parts![slot[1]] = { status: "filled", photoIds: [id] };
    const checks = score(visit, accepted);
    assert.ok(errorsOf(checks).includes("bad_photo_accepted"), bad.file);
    assert.equal(caseOf(checks, bad.case!).passed, false, bad.case);

    const doubted = perfect(visit);
    doubted.items![slot[0]]!.parts![slot[1]] = { status: "needs_human", photoIds: [id] };
    assert.equal(wrong(score(visit, doubted)).length, 0, `${bad.file} in a needs_human slot`);

    const marked = perfect(visit);
    marked.photos!.find((p) => p.fileName === bad.file)!.usable = false;
    assert.equal(wrong(score(visit, marked)).filter((c) => c.metric === "photo_quality").length, 0, `${bad.file} marked unusable`);
  }
});

test("an irrelevant or wrong-object photo fails wherever it is sorted", () => {
  const visit = loadVisit("visit-09");
  const [cabinetItem, cabinetPart] = slotOf(visit, "Open meter cabinet");
  const [nameItem, namePart] = slotOf(visit, "Nameplate of the current heating system");
  const output = perfect(visit);
  output.items![cabinetItem]!.parts![cabinetPart] = { status: "filled", photoIds: ["p_IMG_9013"] }; // laptop screen with a web shop
  output.items![nameItem]!.parts![namePart] = { status: "filled", photoIds: ["p_IMG_9007"] }; // washing machine label
  const checks = score(visit, output);
  assert.equal(wrong(checks).filter((c) => c.errorType === "misplaced_photo").length, 2);
  assert.equal(wrong(checks).filter((c) => c.errorType === "photo_sorted_into_wrong_slot").length, 2);
  assert.equal(caseOf(checks, "nothing_to_sort").passed, false);
});

test("of two duplicate photos either one is right, both are fine, none is a miss", () => {
  const visit = loadVisit("visit-09");
  const slots = Object.entries(visit.expected.items).flatMap(([itemId, item]) => Object.entries(item.parts ?? {}).filter(([, p]) => p.anyOf?.length).map(([partId]) => [itemId, partId] as const));
  assert.ok(slots.length >= 1);
  const withPhotos = (photoIds: string[]) => {
    const output = perfect(visit);
    for (const [itemId, partId] of slots) output.items![itemId]!.parts![partId] = { status: "filled", photoIds };
    return errorsOf(score(visit, output));
  };
  assert.deepEqual(withPhotos(["p_IMG_9008"]), []);
  assert.deepEqual(withPhotos(["p_IMG_9009"]), []);
  assert.deepEqual(withPhotos(["p_IMG_9009", "p_IMG_9008"]), []);
  assert.deepEqual(new Set(withPhotos([])), new Set(["photo_not_sorted"]));
  assert.deepEqual(new Set(withPhotos(["p_IMG_9010"])), new Set(["misplaced_photo", "photo_not_sorted", "photo_sorted_into_wrong_slot"]));
});

test("photo ids are matched by the photos list, by file name, and by file name without extension", () => {
  const visit = loadVisit("visit-12");
  const [itemId, partId] = slotOf(visit, "Open meter cabinet");
  for (const id of ["p_IMG_1204", "IMG_1204.jpg", "IMG_1204"]) {
    const output = perfect(visit);
    output.items![itemId]!.parts![partId]!.photoIds = [id];
    assert.equal(wrong(score(visit, output)).length, 0, id);
  }
  const output = perfect(visit);
  output.photos = []; // no mapping at all: the oracle's own ids can no longer be resolved
  assert.ok(wrong(score(visit, output)).some((c) => c.errorType === "photo_not_sorted"));
});

// --- robustness

test("malformed outputs are scored as wrong and never crash the scorer", () => {
  const shapes: unknown[] = [
    {},
    { items: null, flags: null, photos: null },
    { items: [], flags: "none", keyFactConflicts: "none" },
    { items: { x: null }, flags: [null, 7, "asbestos"], keyFactConflicts: [null, {}], photos: [] },
    { items: Object.fromEntries(Object.keys(loadVisit("visit-06").expected.items).map((id) => [id, { status: ["filled"], value: "yes", evidence: "photo", parts: "none", alternatives: [null] }])) },
    { items: Object.fromEntries(Object.keys(loadVisit("visit-06").expected.items).map((id) => [id, { status: 1, value: { partId: 5, partIds: "all", text: 42 }, evidence: [null, 3], parts: { a: null, b: { photoIds: "p_1" } } }])) },
  ];
  for (const visit of loadVisits()) {
    const files = photoFiles(visit);
    const floor = summarize(scoreVisit(visit, emptyOutput(visit, files), files)).overall.correct;
    for (const shape of shapes) {
      let checks: Check[] = [];
      assert.doesNotThrow(() => (checks = scoreVisit(visit, shape as ActualOutput, files)), `${visit.expected.visitId}: ${JSON.stringify(shape).slice(0, 60)}`);
      assert.ok(summarize(checks).overall.correct <= floor, `${visit.expected.visitId}: a malformed output must not beat the empty one`);
    }
  }
});

test("answering every item with the same status always costs points, and raising every flag does too", () => {
  for (const visit of loadVisits()) {
    for (const status of ["filled", "missing", "conflict", "needs_human", "hidden"]) {
      const output = perfect(visit);
      for (const item of Object.values(output.items!)) {
        if (item.type === "Signature") continue;
        if (item.type === "Image") for (const part of Object.values(item.parts ?? {})) part.status = status;
        else item.status = status;
      }
      assert.ok(wrong(score(visit, output)).some((c) => c.metric === "status"), `${visit.expected.visitId} all ${status}`);
    }
    const everything = perfect(visit);
    everything.flags = ["possible_asbestos", "old_meter_cabinet", "weak_main_fuse", "no_hot_water_tank", "heat_pump_near_neighbours", "existing_pv_or_solar_thermal", "existing_wallbox", "tight_access", "possible_listed_building"].map((ruleId) => ({ ruleId, level: "high", text: "", evidence: [] }));
    assert.ok(wrong(score(visit, everything)).some((c) => c.metric === "flag"), `${visit.expected.visitId}: raising every flag must cost something`);
  }
});

test("the nearly empty visit punishes every invented answer although the empty output is nearly right", () => {
  const visit = loadVisit("visit-10");
  const files = photoFiles(visit);
  const empty = summarize(scoreVisit(visit, emptyOutput(visit, files), files)).overall;
  assert.ok(empty.accuracy > 0.5 && empty.accuracy < 1);
  // the empty output still misses the three things that were said, and reports hidden items as missing
  const errors = new Set(errorsOf(scoreVisit(visit, emptyOutput(visit, files), files)));
  assert.ok(errors.has("filled_reported_as_missing") && errors.has("hidden_reported_as_missing"));
});

// --- the runner

function fakeServer(run: { status: string; error?: string }, exportBody: unknown) {
  const hits = { export: 0 };
  const server = createServer((req, res) => {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      if (req.method === "POST" && url === "/api/visits") return send(201, { visitId: "v_test" });
      if (req.method === "POST" && url.endsWith("/run")) return send(202, { runId: "r_test" });
      if (req.method === "POST") return send(200, {});
      if (url.endsWith("/export")) {
        hits.export += 1;
        return send(200, exportBody);
      }
      return send(200, { visitId: "v_test", run: { runId: "r_test", ...run } });
    });
  });
  return new Promise<{ base: string; hits: typeof hits; close: () => void }>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, hits, close: () => server.close() })),
  );
}

test("a run that fails on the server is reported at once, not after the timeout", async () => {
  const visit = loadVisit("visit-10");
  // the export still answers with the previous run's items, which is what made the runner wait before
  const server = await fakeServer({ status: "failed", error: "Gemini returned no facts for the transcript." }, { runId: "r_older", items: {} });
  const started = Date.now();
  await assert.rejects(runThroughApi(visit, server.base, 60_000, 20), /run failed on the server: Gemini returned no facts/);
  assert.ok(Date.now() - started < 5000, "must not wait for the timeout");
  server.close();
});

test("a running run is polled until its export arrives, and a timeout is still a timeout", async () => {
  const visit = loadVisit("visit-10");
  const done = await fakeServer({ status: "running" }, { runId: "r_test", items: { a: { status: "missing" } } });
  const output = await runThroughApi(visit, done.base, 10_000, 20);
  assert.equal(output.runId, "r_test");
  done.close();
  const never = await fakeServer({ status: "running" }, { runId: "r_older", items: {} });
  await assert.rejects(runThroughApi(visit, never.base, 300, 20), /did not finish within/);
  never.close();
});

test("a failure of an older run does not stop the wait for the current one", async () => {
  const visit = loadVisit("visit-10");
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      const body = req.method === "POST" && url === "/api/visits" ? { visitId: "v_test" } : req.method === "POST" && url.endsWith("/run") ? { runId: "r_new" } : url.endsWith("/export") ? { runId: "r_new", items: {} } : { run: { runId: "r_old", status: "failed", error: "old" } };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const output = await runThroughApi(visit, `http://127.0.0.1:${(server.address() as AddressInfo).port}`, 5000, 20);
  assert.equal(output.runId, "r_new");
  server.close();
});
