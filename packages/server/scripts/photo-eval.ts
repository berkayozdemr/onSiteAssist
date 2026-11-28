/**
 * Runs steps 2 and 3 on a folder of photos and scores the result against a hand-made answer key.
 *
 *   pnpm --filter @onsite/server photo-eval <photo folder> [--out report.md] [--no-cache]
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

type Label = { n: number; shows: string; categories: string[]; okSlots: string[]; needsOneOf: string[]; poor: boolean };
type Labels = { slots: Record<string, string>; photos: Record<string, Label> };

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const photoDir = args.find((arg) => !arg.startsWith("--"));
const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : undefined;
const useCache = !args.includes("--no-cache");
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
const labels = JSON.parse(readFileSync(join(here, "photo-eval.labels.json"), "utf8")) as Labels;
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
const matching = await matchPhotosToSlots(ctx, { slots, photos: analyses.map((analysis) => analysis.photo) });
const step3Ms = Date.now() - step3Started;

// --- score
const slotsOfPhoto = new Map<string, string[]>();
const reshootPhotos = new Set<string>();
for (const assignment of matching.assignments) {
  for (const photoId of assignment.photoIds) slotsOfPhoto.set(photoId, [...(slotsOfPhoto.get(photoId) ?? []), slotName.get(assignment.partId) ?? assignment.partId]);
  for (const photoId of assignment.reshootPhotoIds ?? []) reshootPhotos.add(photoId);
}

type Row = { n: number; file: string; shows: string; category: string; categoryOk: boolean; slots: string[]; slotOk: boolean; slotProblem: string; poorExpected: boolean; poorFound: boolean; issues: string; facts: string };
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
  rows.push({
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
lines.push(`| Poor photos found (marked not usable) | ${count((row) => row.poorExpected && row.poorFound)} of ${count((row) => row.poorExpected)} |`);
lines.push(`| Good photos wrongly marked not usable | ${count((row) => !row.poorExpected && row.poorFound)} of ${count((row) => !row.poorExpected)} |`);
lines.push(`| Slots filled / empty | ${matching.assignments.length} / ${matching.emptySlotIds.length} of ${slots.length} |`);
lines.push(`| Slots that need a retake | ${matching.assignments.filter((assignment) => assignment.needsReshoot).length} |`);
lines.push(`| Unsorted photos | ${matching.unsortedPhotoIds.length} |`);
lines.push(`| Step 2 Gemini calls and tokens | ${vision.calls} calls, ${vision.input} in, ${vision.output} out |`);
lines.push(`| Step 3 Gemini calls and tokens | ${matchingTokens.calls} calls, ${matchingTokens.input} in, ${matchingTokens.output} out |`);
lines.push(`| Time | step 2: ${(step2Ms / 1000).toFixed(1)} s, step 3: ${(step3Ms / 1000).toFixed(1)} s |`);
if (unlabelled > 0) lines.push(`| Photos without a label (not scored) | ${unlabelled} |`);
lines.push("", "## Per photo", "", "| # | Shows | Category | Slots | Retake | Result |", "| --- | --- | --- | --- | --- | --- |");
for (const row of rows.sort((a, b) => a.n - b.n)) {
  const result = [row.categoryOk ? "" : "category off", row.slotOk ? "" : row.slotProblem, row.poorExpected && !row.poorFound ? "poor photo not caught" : "", !row.poorExpected && row.poorFound ? "wrongly marked poor" : ""].filter(Boolean).join("; ");
  lines.push(`| ${row.n} | ${row.shows} | ${row.category} | ${row.slots.join(", ") || "(unsorted)"} | ${row.poorFound ? `yes (${row.issues})` : row.issues} | ${result || "ok"} |`);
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
if (outPath) {
  mkdirSync(dirname(resolve(outPath)), { recursive: true });
  writeFileSync(resolve(outPath), report);
  console.error(`Report written to ${resolve(outPath)}`);
}
console.log(report);
