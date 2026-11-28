/**
 * Runs steps 2 and 3 on a folder of photos and scores the result against a hand-made answer key.
 *
 *   pnpm --filter @onsite/server photo-eval <photo folder> [--out report.md] [--no-cache]
 *        [--labels answer-key.json] [--rounds] [--json results.json]
 *
 * --labels  another answer key than the 48 example photos (eval/hard-photos/labels.json is the hard set).
 * --rounds  files named <case>-<n>.jpg are sorted in one step 3 call per <n>, so four takes of the same
 *           subject do not compete for one slot and a round has the size of a real visit.
 * --json    also writes every row as JSON, for a report that compares runs.
 *
 * Reads GEMINI_API_KEY and the model names from the environment (the repo's .env is loaded by the script
 * entry in package.json). Step 2 results are cached on disk by file hash in .data/photo-eval-cache.json, so
 * a second run costs one text call for step 3 and nothing else.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { slotId, type Checklist, type Fact, type PhotoRecord, type PhotoSlot } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { loadConfig } from "../src/config";
import { createGeminiClient, type GeminiUsage } from "../src/partners/gemini";
import type { Partners } from "../src/partners";
import { analyzePhotos } from "../src/pipeline/02-photo-vision";
import { matchPhotosToSlots } from "../src/pipeline/03-slot-matching";
import type { RunContext } from "../src/pipeline/types";

type Label = {
  n: number;
  shows: string;
  categories: string[];
  okSlots: string[];
  needsOneOf: string[];
  /** true: must be marked not usable. false: must not be. null: either is fine (a flaw that leaves the subject clear). */
  poor: boolean | null;
  /** A quality problem that has to be named: blur, glare, dark, finger or partly_hidden. */
  issue?: string;
  /** Facts the photo proves, as key=value. Numbers match by value, text when the expected words are contained. */
  facts?: string[];
  /** Facts the photo cannot prove, as key or key=value. Emitting one is a miss. */
  forbidFacts?: string[];
  /** The hard case this photo belongs to, for the summary per case. */
  case?: string;
  /** The right answer is a matter of opinion. Counted, but listed apart. */
  debatable?: boolean;
};
type Labels = { slots: Record<string, string>; photos: Record<string, Label> };

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const photoDir = args.find((arg, index) => !arg.startsWith("--") && !(args[index - 1] ?? "").match(/^--(out|labels|json|only)$/));
const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : undefined;
const useCache = !args.includes("--no-cache");
const labelsPath = args.includes("--labels") ? resolve(args[args.indexOf("--labels") + 1] ?? "") : undefined;
const jsonPath = args.includes("--json") ? args[args.indexOf("--json") + 1] : undefined;
const rounds = args.includes("--rounds");

if (!photoDir) {
  console.error("Usage: photo-eval <photo folder> [--out report.md] [--no-cache]");
  process.exit(1);
}

/** Step 1 is another module's file, so the slots are read straight from the checklist here. */
function photoSlots(checklist: Checklist): PhotoSlot[] {
  const slots: PhotoSlot[] = [];
  checklist.blocks.forEach((block, blockIndex) =>
    block.segments.forEach((segment, segmentIndex) =>
      segment.items.forEach((item) => {
        if (item.type !== "Image") return;
        for (const part of item.parts) {
          slots.push({
            slotId: slotId(item.id, part.id),
            itemId: item.id,
            partId: part.id,
            itemTitle: item.title ?? "",
            title: part.title ?? "",
            description: part.description ?? "",
            required: part.required ?? false,
            maxAttachments: part.maxAttachments,
            allowedAttachmentType: part.allowedAttachmentType,
            segmentKey: `b${blockIndex}.s${segmentIndex}`,
          });
        }
      }),
    ),
  );
  return slots;
}

const config = loadConfig();
const labels = JSON.parse(readFileSync(labelsPath ?? join(here, "photo-eval.labels.json"), "utf8")) as Labels;
const slotName = new Map(Object.entries(labels.slots).map(([name, partId]) => [partId, name]));

// --- photos from disk
const files = readdirSync(photoDir).filter((file) => /\.(jpe?g|png|webp)$/i.test(file)).sort();
const visitId = "v_photo_eval";
/** --only 2,5,13 keeps just those photos of the answer key, for a quick look at a few hard ones. */
const only = args.includes("--only") ? new Set((args[args.indexOf("--only") + 1] ?? "").split(",").map(Number)) : null;
const photos: PhotoRecord[] = files.filter((file) => !only || only.has(labels.photos[file]?.n ?? -1)).map((file, index) => {
  const data = readFileSync(join(photoDir, file));
  return {
    photoId: `p_${String(index + 1).padStart(2, "0")}`,
    visitId,
    filePath: resolve(photoDir, file),
    fileHash: createHash("sha256").update(data).digest("hex"),
    mimeType: /\.png$/i.test(file) ? "image/png" : /\.webp$/i.test(file) ? "image/webp" : "image/jpeg",
    origin: "upload",
    uploadedAt: new Date().toISOString(),
    fileName: file,
    category: null,
    caption: null,
    quality: null,
    readableText: [],
    duplicateOfPhotoId: null,
    model: null,
    analyzedAt: null,
  };
});

// --- a disk cache standing in for the store's lookup by file hash
const cachePath = resolve(".data/photo-eval-cache.json");
type CacheEntry = { photo: PhotoRecord; facts: Fact[] };
const cache: Record<string, CacheEntry> = useCache && existsSync(cachePath) ? (JSON.parse(readFileSync(cachePath, "utf8")) as Record<string, CacheEntry>) : {};
const photoModel = config.gemini.models[config.gemini.photoTier];
const cacheKey = (hash: string) => `${photoModel}:${hash}`;

const usage: GeminiUsage[] = [];
const notBuilt = async (): Promise<never> => {
  throw new Error("not available in the eval script");
};
const partners = {
  gemini: createGeminiClient(config.gemini, async (row) => void usage.push(row)),
  storage: { put: notBuilt, get: async (filePath: string) => ({ mimeType: "image/jpeg", data: new Uint8Array(readFileSync(filePath)) }) },
  store: {
    findPhotoByHash: async (hash: string) => cache[cacheKey(hash)]?.photo ?? null,
    listFacts: async (cachedVisitId: string) => Object.values(cache).filter((entry) => entry.photo.visitId === cachedVisitId).flatMap((entry) => entry.facts),
  },
} as unknown as Partners;

const ctx: RunContext = {
  visitId,
  runId: "r_photo_eval",
  scope: "full",
  config,
  partners,
  emit: async (event) => {
    if (event.type === "step_progress" && (event.done % 8 === 0 || event.done === event.total)) console.error(`  photo ${event.done} of ${event.total}`);
  },
};

// --- run
const started = Date.now();
console.error(`Step 2 on ${photos.length} photos with ${photoModel} ...`);
const analyses = await analyzePhotos(ctx, photos);
const step2Ms = Date.now() - started;
for (const analysis of analyses) {
  if (!analysis.photo.category) continue;
  // Cache entries get their own visit id per file, so listFacts can find the facts of exactly one photo.
  const cachedVisit = `cache_${analysis.photo.fileHash.slice(0, 16)}`;
  cache[cacheKey(analysis.photo.fileHash)] ??= {
    photo: { ...analysis.photo, visitId: cachedVisit },
    facts: analysis.facts.map((fact) => ({ ...fact, visitId: cachedVisit })),
  };
}
mkdirSync(dirname(cachePath), { recursive: true });
writeFileSync(cachePath, JSON.stringify(cache));

console.error("Step 3 ...");
const slots = photoSlots(exampleChecklist);
const step3Started = Date.now();
const analysed = analyses.map((analysis) => analysis.photo);
const roundOf = (photo: PhotoRecord) => (rounds ? (/-(\d+)\.\w+$/.exec(photo.fileName ?? "")?.[1] ?? "1") : "all");
const roundNames = [...new Set(analysed.map(roundOf))].sort();
const matchings = [];
for (const round of roundNames) matchings.push(await matchPhotosToSlots(ctx, { slots, photos: analysed.filter((photo) => roundOf(photo) === round) }));
const matching = {
  assignments: matchings.flatMap((entry) => entry.assignments),
  emptySlotIds: matchings.flatMap((entry) => entry.emptySlotIds),
  unsortedPhotoIds: matchings.flatMap((entry) => entry.unsortedPhotoIds),
};
const step3Ms = Date.now() - step3Started;

// --- score
const slotsOfPhoto = new Map<string, string[]>();
const reshootPhotos = new Set<string>();
for (const assignment of matching.assignments) {
  for (const photoId of assignment.photoIds) slotsOfPhoto.set(photoId, [...(slotsOfPhoto.get(photoId) ?? []), slotName.get(assignment.partId) ?? assignment.partId]);
  for (const photoId of assignment.reshootPhotoIds ?? []) reshootPhotos.add(photoId);
}

type Row = {
  n: number;
  file: string;
  shows: string;
  case: string;
  debatable: boolean;
  category: string;
  categoryOk: boolean;
  slots: string[];
  slotOk: boolean;
  slotProblem: string;
  poorExpected: boolean | null;
  poorFound: boolean;
  issueExpected: string;
  issueOk: boolean;
  factsMissing: string[];
  factsForbidden: string[];
  issues: string;
  facts: string;
  caption: string;
  ok: boolean;
};

/** 4512.7 matches "4512.7" and "004512.7"; text matches when the expected words are contained, spaces and case aside. */
function sameFactValue(expected: string, actual: string): boolean {
  const [a, b] = [Number(expected.replace(",", ".")), Number(actual.replace(",", "."))];
  if (expected.trim() !== "" && Number.isFinite(a) && Number.isFinite(b)) return Math.abs(a - b) < 0.06;
  const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9.]/g, "");
  return squash(actual).includes(squash(expected));
}
const rows: Row[] = [];
let unlabelled = 0;
for (const analysis of analyses) {
  const photo = analysis.photo;
  const label = labels.photos[photo.fileName ?? ""];
  if (!label) {
    unlabelled += 1;
    continue;
  }
  const assigned = slotsOfPhoto.get(photo.photoId) ?? [];
  const wrong = assigned.filter((name) => !label.okSlots.includes(name));
  const missing = label.needsOneOf.length > 0 && !assigned.some((name) => label.needsOneOf.includes(name));
  const issuesFound = photo.quality?.issues ?? [];
  const factsMissing = (label.facts ?? []).filter((entry) => {
    const [key, value = ""] = entry.split("=");
    return !analysis.facts.some((fact) => fact.key === key && sameFactValue(value, fact.value));
  });
  const factsForbidden = (label.forbidFacts ?? []).filter((entry) => {
    const [key, value] = entry.split("=");
    return analysis.facts.some((fact) => fact.key === key && (value === undefined || sameFactValue(value, fact.value)));
  });
  const poorFound = photo.quality ? !photo.quality.usable : false;
  const slotOk = wrong.length === 0 && !missing;
  const categoryOk = photo.category !== null && label.categories.includes(photo.category);
  const issueOk = !label.issue || (issuesFound as string[]).includes(label.issue);
  rows.push({
    case: label.case ?? "",
    debatable: label.debatable ?? false,
    issueExpected: label.issue ?? "",
    issueOk,
    factsMissing,
    factsForbidden,
    caption: photo.caption ?? "",
    ok: slotOk && categoryOk && issueOk && factsMissing.length === 0 && factsForbidden.length === 0 && (label.poor === null || label.poor === poorFound),
    n: label.n,
    file: photo.fileName ?? "",
    shows: label.shows,
    category: photo.category ?? "(not analysed)",
    categoryOk: photo.category !== null && label.categories.includes(photo.category),
    slots: assigned,
    slotOk: wrong.length === 0 && !missing,
    slotProblem: wrong.length > 0 ? `wrong slot: ${wrong.join(", ")}` : missing ? `expected one of: ${label.needsOneOf.join(", ")}` : "",
    poorExpected: label.poor,
    poorFound: photo.quality ? !photo.quality.usable : false,
    issues: (photo.quality?.issues ?? []).join(", "),
    facts: analysis.facts.map((fact) => `${fact.key}=${fact.value}`).join("; "),
  });
}

const count = (predicate: (row: Row) => boolean) => rows.filter(predicate).length;
const percent = (part: number, whole: number) => (whole === 0 ? "n/a" : `${((100 * part) / whole).toFixed(1)}%`);
const tokens = (step: string) => usage.filter((row) => row.step === step).reduce((sum, row) => ({ input: sum.input + row.inputTokens, output: sum.output + row.outputTokens, calls: sum.calls + 1 }), { input: 0, output: 0, calls: 0 });
const vision = tokens("photo_vision");
const matchingTokens = tokens("slot_matching");

const lines: string[] = [];
lines.push(`# Photo pipeline accuracy on ${rows.length} labelled photos`, "");
lines.push(`Models: ${photoModel} for step 2 and step 3. Folder: ${basename(resolve(photoDir))}.`, "");
lines.push("| Measure | Result |", "| --- | --- |");
lines.push(`| Photos sorted into a correct slot (or correctly left unsorted) | ${count((row) => row.slotOk)} of ${rows.length} (${percent(count((row) => row.slotOk), rows.length)}) |`);
lines.push(`| Category correct | ${count((row) => row.categoryOk)} of ${rows.length} (${percent(count((row) => row.categoryOk), rows.length)}) |`);
lines.push(`| Poor photos found (marked not usable) | ${count((row) => row.poorExpected === true && row.poorFound)} of ${count((row) => row.poorExpected === true)} |`);
lines.push(`| Good photos wrongly marked not usable | ${count((row) => row.poorExpected === false && row.poorFound)} of ${count((row) => row.poorExpected === false)} |`);
if (rows.some((row) => row.issueExpected)) lines.push(`| Quality problem named (finger, glare, blur, dark, cut off) | ${count((row) => row.issueExpected !== "" && row.issueOk)} of ${count((row) => row.issueExpected !== "")} |`);
const factsExpected = rows.reduce((sum, row) => sum + (labels.photos[row.file]?.facts?.length ?? 0), 0);
if (factsExpected > 0) lines.push(`| Facts read off the photo | ${factsExpected - rows.reduce((sum, row) => sum + row.factsMissing.length, 0)} of ${factsExpected} |`);
const forbidPhotos = rows.filter((row) => (labels.photos[row.file]?.forbidFacts?.length ?? 0) > 0);
if (forbidPhotos.length > 0) lines.push(`| Photos with an invented fact (of those where one was possible) | ${forbidPhotos.filter((row) => row.factsForbidden.length > 0).length} of ${forbidPhotos.length} |`);
if (rows.some((row) => row.case)) lines.push(`| Photos right on every count | ${count((row) => row.ok)} of ${rows.length} (${percent(count((row) => row.ok), rows.length)}) |`);
lines.push(`| Slots filled / empty | ${matching.assignments.length} / ${matching.emptySlotIds.length} of ${slots.length} |`);
lines.push(`| Slots that need a retake | ${matching.assignments.filter((assignment) => assignment.needsReshoot).length} |`);
lines.push(`| Unsorted photos | ${matching.unsortedPhotoIds.length} |`);
lines.push(`| Step 2 Gemini calls and tokens | ${vision.calls} calls, ${vision.input} in, ${vision.output} out |`);
lines.push(`| Step 3 Gemini calls and tokens | ${matchingTokens.calls} calls, ${matchingTokens.input} in, ${matchingTokens.output} out |`);
lines.push(`| Time | step 2: ${(step2Ms / 1000).toFixed(1)} s, step 3: ${(step3Ms / 1000).toFixed(1)} s |`);
if (unlabelled > 0) lines.push(`| Photos without a label (not scored) | ${unlabelled} |`);
lines.push("", "## Per photo", "", "| # | Shows | Category | Slots | Retake | Result |", "| --- | --- | --- | --- | --- | --- |");
for (const row of rows.sort((a, b) => a.n - b.n)) {
  const result = [
    row.categoryOk ? "" : "category off",
    row.slotOk ? "" : row.slotProblem,
    row.poorExpected === true && !row.poorFound ? "poor photo not caught" : "",
    row.poorExpected === false && row.poorFound ? "wrongly marked poor" : "",
    row.issueOk ? "" : `${row.issueExpected} not named`,
    row.factsMissing.length > 0 ? `fact missing: ${row.factsMissing.join(", ")}` : "",
    row.factsForbidden.length > 0 ? `invented fact: ${row.factsForbidden.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  lines.push(`| ${row.n} | ${row.shows} | ${row.category} | ${row.slots.join(", ") || "(unsorted)"} | ${row.poorFound ? `yes (${row.issues})` : row.issues} | ${result || "ok"} |`);
}
if (rows.some((row) => row.case)) {
  lines.push("", "## Per hard case", "", "| Case | Photos right on every count | What went wrong |", "| --- | --- | --- |");
  for (const name of [...new Set(rows.map((row) => row.case))]) {
    const group = rows.filter((row) => row.case === name);
    const problems = new Map<string, number>();
    for (const row of group) {
      const found = [
        row.categoryOk ? "" : `category ${row.category}`,
        row.slotOk ? "" : row.slotProblem,
        row.poorExpected === true && !row.poorFound ? "not marked unusable" : "",
        row.poorExpected === false && row.poorFound ? "wrongly marked unusable" : "",
        row.issueOk ? "" : `${row.issueExpected} not named`,
        ...row.factsMissing.map((fact) => `fact missing: ${fact}`),
        ...row.factsForbidden.map((fact) => `invented fact: ${fact}`),
      ].filter(Boolean);
      for (const problem of found) problems.set(problem, (problems.get(problem) ?? 0) + 1);
    }
    lines.push(`| ${name}${group[0]?.debatable ? " (debatable)" : ""} | ${group.filter((row) => row.ok).length} of ${group.length} | ${[...problems].map(([problem, times]) => `${problem} (${times})`).join("; ")} |`);
  }
}
lines.push("", "## Slots", "", "| Slot | Photos (best first) | Retake | Reason |", "| --- | --- | --- | --- |");
const numberOf = new Map(analyses.map((analysis) => [analysis.photo.photoId, labels.photos[analysis.photo.fileName ?? ""]?.n ?? analysis.photo.photoId]));
for (const slot of slots) {
  const assignment = matching.assignments.find((entry) => entry.slotId === slot.slotId);
  lines.push(`| ${slotName.get(slot.partId) ?? slot.title} | ${assignment ? assignment.photoIds.map((photoId) => `#${numberOf.get(photoId)}`).join(" ") : "(empty)"} | ${assignment?.needsReshoot ? (assignment.note ?? "yes") : ""} | ${assignment?.reason ?? ""} |`);
}
lines.push("", "## Facts and readable text per photo", "");
for (const analysis of analyses) {
  const label = labels.photos[analysis.photo.fileName ?? ""];
  const text = analysis.photo.readableText.map((entry) => `${entry.kind} "${entry.text}"`).join(", ");
  lines.push(`- #${label?.n ?? "?"} ${analysis.photo.caption ?? ""}${analysis.facts.length > 0 ? ` Facts: ${analysis.facts.map((fact) => `${fact.key}=${fact.value}`).join("; ")}.` : ""}${text ? ` Text: ${text}.` : ""}${analysis.photo.quality?.note ? ` Quality: ${analysis.photo.quality.note}` : ""}`);
}

const report = lines.join("\n");
if (jsonPath) {
  mkdirSync(dirname(resolve(jsonPath)), { recursive: true });
  writeFileSync(resolve(jsonPath), JSON.stringify({ model: photoModel, rounds: roundNames, rows }, null, 2));
}
if (outPath) {
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  writeFileSync(resolve(outPath), report);
  console.error(`Report written to ${resolve(outPath)}`);
}
console.log(report);
