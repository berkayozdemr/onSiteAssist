/**
 * Checks that every test visit is internally consistent, without calling any model:
 *   - every item id and part id in expected.json exists in the visit's checklist
 *   - every photo named in expected.json exists in the photos folder, and every photo is listed in visit.json
 *   - every cited transcript segment exists and its quote is really in that segment
 *   - the show/hide rules of the checklist are well-formed, and the items expected.json calls hidden are
 *     exactly the ones the rules hide for the expected answers
 *   - every planted case is used by at least one check, and every case id used is declared
 *   - the oracle output scores 100 %
 *
 * Usage: node eval/validate.ts
 */
import { ANSWERABLE, flatten, ruleProblems, visibility } from "./src/checklist.ts";
import { loadVisits, photoFiles } from "./src/load.ts";
import { oracleOutput, emptyOutput } from "./src/oracle.ts";
import { scoreVisit, summarize } from "./src/score.ts";
import type { ExpectedEvidence, TestVisit } from "./src/types.ts";

function problemsOf(visit: TestVisit): string[] {
  const problems: string[] = [];
  const { expected, checklist, transcript } = visit;
  const flat = flatten(checklist);
  const items = new Map(flat.map((f) => [f.item.id, f.item]));
  const files = new Set(photoFiles(visit));
  const usedCases = new Set<string>();
  const declaredCases = new Set(visit.meta.plantedCases.map((c) => c.id));

  problems.push(...ruleProblems(checklist));

  const checkEvidence = (where: string, e: ExpectedEvidence | undefined) => {
    for (const file of e?.photos ?? []) if (!files.has(file)) problems.push(`${where}: evidence photo ${file} does not exist`);
    (e?.segments ?? []).forEach((index, i) => {
      const segment = transcript.segments[index];
      if (!segment) problems.push(`${where}: segment ${index} does not exist`);
      else if (e?.quotes?.[i] && !segment.text.includes(e.quotes[i]!)) problems.push(`${where}: quote is not in segment ${index}`);
    });
  };
  const useCase = (id: string | null | undefined) => {
    if (id) usedCases.add(id);
  };

  for (const [itemId, exp] of Object.entries(expected.items)) {
    const item = items.get(itemId);
    const where = `item "${exp.title}"`;
    if (!item) {
      problems.push(`${where}: id ${itemId} is not in the checklist`);
      continue;
    }
    if (item.type !== exp.type) problems.push(`${where}: type is ${item.type} in the checklist, ${exp.type} in expected.json`);
    const partIds = new Set((item.parts ?? []).map((p) => p.id));
    const wanted = [exp.value?.partId, ...(exp.value?.partIds ?? []), ...(exp.acceptPartIds ?? []), ...(exp.mustInclude ?? []).map((p) => p.partId), ...(exp.mustExclude ?? []).map((p) => p.partId), ...Object.keys(exp.parts ?? {})];
    for (const partId of wanted) if (partId && !partIds.has(partId)) problems.push(`${where}: part ${partId} is not in the checklist`);
    for (const part of Object.values(exp.parts ?? {}))
      for (const file of [...part.photos, ...part.alsoOk, ...(part.anyOf ?? [])]) if (!files.has(file)) problems.push(`${where}: photo ${file} does not exist`);
    checkEvidence(where, exp.evidence);
    useCase(exp.case);
  }
  for (const flag of expected.flags.required) {
    checkEvidence(`flag ${flag.ruleId}`, flag.evidence);
    useCase(flag.case);
  }
  for (const flag of expected.flags.forbidden ?? []) useCase(flag.case);
  for (const conflict of expected.keyConflicts?.required ?? []) {
    checkEvidence(`key conflict ${conflict.key}`, conflict.evidence);
    useCase(conflict.case);
  }
  for (const conflict of expected.keyConflicts?.forbidden ?? []) useCase(conflict.case);
  for (const bad of expected.badPhotos) {
    if (!files.has(bad.file)) problems.push(`bad photo ${bad.file} does not exist`);
    useCase(bad.case);
  }
  for (const file of expected.unsortedPhotos) if (!files.has(file)) problems.push(`unsorted photo ${file} does not exist`);
  if (expected.unsortedPhotos.length) useCase(expected.unsortedCase);

  const listed = new Set(visit.meta.photos.map((p) => p.file));
  for (const file of files) if (!listed.has(file)) problems.push(`photo ${file} is not described in visit.json`);
  for (const file of listed) if (!files.has(file)) problems.push(`visit.json lists ${file}, which is not in the photos folder`);

  for (const id of usedCases) if (!declaredCases.has(id)) problems.push(`case "${id}" is used but not declared in visit.json`);
  for (const id of declaredCases) if (!usedCases.has(id)) problems.push(`case "${id}" is declared but no check uses it`);

  // hidden items must be exactly what the rules hide, given the expected answers
  const filled = new Set<string>();
  for (const exp of Object.values(expected.items)) {
    if (exp.status === "missing" || exp.status === "hidden") continue;
    if (exp.value?.partId) filled.add(exp.value.partId);
    for (const partId of exp.value?.partIds ?? []) filled.add(partId);
  }
  const visible = visibility(checklist, filled);
  for (const { item } of flat) {
    if (!ANSWERABLE.has(item.type)) continue;
    const exp = expected.items[item.id];
    const saysHidden = exp?.status === "hidden";
    if (visible.get(item.id) === false && !saysHidden) problems.push(`"${item.title}" is hidden by a rule but expected.json does not say hidden`);
    if (visible.get(item.id) === true && saysHidden) problems.push(`"${item.title}" is marked hidden but no rule hides it`);
  }

  // the perfect output must score perfectly, the empty one must not
  const fileList = [...files].sort();
  const perfect = summarize(scoreVisit(visit, oracleOutput(visit, fileList), fileList));
  if (perfect.overall.correct !== perfect.overall.total) problems.push(`oracle output scores ${perfect.overall.correct}/${perfect.overall.total}, expected a perfect score`);
  const floor = summarize(scoreVisit(visit, emptyOutput(visit, fileList), fileList));
  if (floor.overall.accuracy > 0.6 && !visit.meta.emptyIsNearlyRight) problems.push(`empty output already scores ${(floor.overall.accuracy * 100).toFixed(0)} %, the visit is too easy`);
  return problems;
}

let failed = false;
for (const visit of loadVisits()) {
  const problems = problemsOf(visit);
  const files = photoFiles(visit);
  const checks = scoreVisit(visit, oracleOutput(visit, files), files).length;
  const floor = summarize(scoreVisit(visit, emptyOutput(visit, files), files)).overall;
  if (problems.length) {
    failed = true;
    console.log(`FAIL ${visit.expected.visitId}`);
    for (const p of problems) console.log(`     ${p}`);
  } else {
    console.log(
      `ok   ${visit.expected.visitId}  ${files.length} photos, ${visit.transcript.segments.length} segments, ${checks} checks, ${visit.meta.plantedCases.length} planted cases, empty output scores ${(floor.accuracy * 100).toFixed(0)} %`,
    );
  }
}
process.exit(failed ? 1 : 0);
