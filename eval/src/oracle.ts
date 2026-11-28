/**
 * Builds pipeline outputs without running the pipeline. Two uses:
 *   - "oracle": the perfect answer derived from expected.json. Scoring it must give 100 %, which proves the
 *     expected files and the scorer agree, and it documents exactly what a correct Output looks like.
 *   - "empty": every item missing and no flags. This is the floor any real pipeline has to beat.
 */
import type { ActualEvidence, ActualItem, ActualOutput, ExpectedEvidence, Status, StatusSpec, TestVisit } from "./types.ts";
import { ANSWERABLE, flatten } from "./checklist.ts";

const first = (spec: StatusSpec | undefined, fallback: Status): Status => (Array.isArray(spec) ? (spec[0] ?? fallback) : (spec ?? fallback));
const photoId = (file: string) => `p_${file.replace(/\.[^.]+$/, "")}`;

function evidence(e: ExpectedEvidence | undefined): ActualEvidence[] {
  if (!e) return [];
  return [
    ...(e.photos ?? []).map((file) => ({ type: "photo", photoId: photoId(file) })),
    ...(e.segments ?? []).map((segment, i) => ({ type: "transcript", segment, quote: e.quotes?.[i] ?? "" })),
  ];
}

export function oracleOutput(visit: TestVisit, files: string[]): ActualOutput {
  const { expected } = visit;
  const items: Record<string, ActualItem & { title?: string }> = {};
  const placed = new Set<string>();

  for (const { item } of flatten(visit.checklist)) {
    if (!ANSWERABLE.has(item.type)) continue;
    const exp = expected.items[item.id];
    const title = item.title ?? "";
    if (item.type === "Image") {
      const parts: Record<string, { title: string; status: string; photoIds: string[]; source: string }> = {};
      for (const part of item.parts ?? []) {
        const want = exp?.parts?.[part.id];
        const photos = [...(want?.photos ?? []), ...(want?.anyOf?.length ? [want.anyOf[0]!] : [])];
        photos.forEach((f) => placed.add(f));
        parts[part.id] = {
          title: part.title ?? "",
          status: first(want?.status, photos.length ? "filled" : "missing"),
          photoIds: photos.map(photoId),
          source: "ai",
        };
      }
      items[item.id] = { type: "Image", title, parts };
      continue;
    }
    if (item.type === "Signature") {
      items[item.id] = { type: "Signature", title, status: first(exp?.status, "needs_human") };
      continue;
    }
    const status = first(exp?.status, "missing");
    const empty = !exp || status === "missing" || status === "hidden";
    let value: ActualItem["value"] = null;
    if (!empty && exp) {
      if (item.type === "Radio" && exp.value?.partId) value = { partId: exp.value.partId, text: exp.value.text };
      if (item.type === "Checkbox") {
        const partIds = exp.value?.partIds ?? (exp.mustInclude ?? []).map((p) => p.partId);
        const texts = partIds.map((id) => item.parts?.find((p) => p.id === id)?.text ?? "");
        value = { partIds, ...{ texts } };
      }
      if (item.type === "Freetext") value = { text: (exp.keyFacts ?? []).map((alts) => alts[0]).join(", ") };
    }
    items[item.id] = {
      type: item.type,
      title,
      status,
      value,
      evidence: empty ? [] : evidence(exp?.evidence),
      ...{ confidence: empty ? 0 : 0.9, source: "ai" },
    };
  }

  return {
    visitId: `oracle_${expected.visitId}`,
    runId: "r_oracle",
    ...{ generatedAt: new Date().toISOString() },
    items,
    flags: expected.flags.required.map((f) => ({ ruleId: f.ruleId, level: f.level, text: `Planted: ${f.ruleId}`, evidence: evidence(f.evidence), ...{ evidenceFactIds: [] } })),
    keyFactConflicts: (expected.keyConflicts?.required ?? []).map((c) => ({ key: c.key, preferredValue: c.preferred?.[0] ?? "", evidence: evidence(c.evidence) })),
    unsortedPhotoIds: files.filter((f) => !placed.has(f)).map(photoId),
    photos: files.map((fileName) => ({ photoId: photoId(fileName), fileName })),
  };
}

export function emptyOutput(visit: TestVisit, files: string[]): ActualOutput {
  const items: Record<string, ActualItem & { title?: string }> = {};
  for (const { item } of flatten(visit.checklist)) {
    if (!ANSWERABLE.has(item.type)) continue;
    if (item.type === "Image") {
      items[item.id] = {
        type: "Image",
        title: item.title,
        parts: Object.fromEntries((item.parts ?? []).map((p) => [p.id, { title: p.title ?? "", status: "missing", photoIds: [], source: "ai" }])),
      };
    } else if (item.type === "Signature") {
      items[item.id] = { type: "Signature", title: item.title, status: "needs_human" };
    } else {
      items[item.id] = { type: item.type, title: item.title, status: "missing", value: null, evidence: [], ...{ confidence: 0, source: "ai" } };
    }
  }
  return {
    visitId: `empty_${visit.expected.visitId}`,
    runId: "r_empty",
    ...{ generatedAt: new Date().toISOString() },
    items,
    flags: [],
    unsortedPhotoIds: files.map(photoId),
    photos: files.map((fileName) => ({ photoId: photoId(fileName), fileName })),
  };
}
