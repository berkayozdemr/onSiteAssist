/**
 * Scores one pipeline output against one expected.json.
 *
 * Every comparison becomes one Check row: what we expected, what we got, right or wrong, and why.
 * Rows are small on purpose so they can be summed any way the dashboard wants:
 * per metric, per item type, per expected status, per visit, per planted case.
 *
 * Metrics
 *   status         did the item or photo slot end up with the expected status
 *   value          Radio and Checkbox by part id, Freetext by key facts
 *   slot           one row per expected photo (is it in its slot) and one per misplaced photo
 *   flag           one row per planted risk, one per forbidden flag, plus false alarms
 *   evidence       does the cited photo or transcript segment match the one we planted
 *   photo_quality  was a planted bad photo treated as bad
 */
import type {
  ActualEvidence,
  ActualItem,
  ActualOutput,
  Check,
  ChecklistItem,
  ExpectedEvidence,
  ExpectedItem,
  Metric,
  Status,
  StatusSpec,
  TestVisit,
} from "./types.ts";
import { STATUSES } from "./types.ts";
import { flatten } from "./checklist.ts";

/** A transcript citation may be off by this many segments and still count (split or merged sentences). */
export const SEGMENT_TOLERANCE = 1;

export function normalizeStatus(raw: unknown): Status | "absent" | "invalid" {
  if (raw === undefined || raw === null) return "absent";
  const s = String(raw)
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return (STATUSES as readonly string[]).includes(s) ? (s as Status) : "invalid";
}

const asList = (spec: StatusSpec): Status[] => (Array.isArray(spec) ? spec : [spec]);
const fmtStatus = (spec: StatusSpec): string => asList(spec).join(" or ");

/** Lowercase, decimal comma to point, everything but letters, digits and points removed. */
export function squash(text: string): string {
  return text.toLowerCase().replace(/,/g, ".").replace(/[^a-z0-9.À-ɏ]/g, "");
}

/** True when `fact` appears in `text`. Numbers must not be glued to other digits ("15" is not in "1975"). */
export function containsFact(text: string, fact: string): boolean {
  const hay = squash(text);
  const needle = squash(fact);
  if (!needle) return false;
  if (/^[0-9.]+$/.test(needle)) {
    const escaped = needle.replace(/\./g, "\\.");
    return new RegExp(`(?<![0-9])${escaped}(?![0-9])`).test(hay);
  }
  return hay.includes(needle);
}

/** Which key facts (lists of alternatives) are missing from a free-text answer. */
export function missingFacts(text: string, keyFacts: string[][]): string[][] {
  return keyFacts.filter((alternatives) => !alternatives.some((fact) => containsFact(text, fact)));
}

/** Maps the pipeline's photo ids to the uploaded file names that expected.json uses. */
export class PhotoNames {
  private byId = new Map<string, string>();
  private known: Set<string>;
  usable = new Map<string, boolean>();

  constructor(output: ActualOutput, files: string[]) {
    this.known = new Set(files);
    for (const photo of output.photos ?? []) {
      this.byId.set(photo.photoId, photo.fileName);
      const usable = photo.usable ?? photo.quality?.usable;
      if (typeof usable === "boolean") this.usable.set(photo.fileName, usable);
    }
  }

  /** File name for a photo id. Falls back to treating the id itself as the file name. */
  file(photoId: string): string {
    const mapped = this.byId.get(photoId);
    if (mapped) return mapped;
    if (this.known.has(photoId)) return photoId;
    for (const file of this.known) if (file.replace(/\.[^.]+$/, "") === photoId) return file;
    return photoId;
  }
}

function evidenceOf(item: ActualItem | undefined): ActualEvidence[] {
  if (!item) return [];
  return [...(item.evidence ?? []), ...(item.alternatives ?? []).flatMap((a) => a.evidence ?? [])];
}

function matchEvidence(expected: ExpectedEvidence, actual: ActualEvidence[], names: PhotoNames) {
  const photos = actual.filter((e) => e.type === "photo" && e.photoId).map((e) => names.file(e.photoId!));
  const segments = actual.filter((e) => e.type === "transcript" && typeof e.segment === "number").map((e) => e.segment!);
  const photoHit = (expected.photos ?? []).some((file) => photos.includes(file));
  const segmentHit = (expected.segments ?? []).some((want) => segments.some((got) => Math.abs(got - want) <= SEGMENT_TOLERANCE));
  const describe = [...photos.map((p) => `photo ${p}`), ...segments.map((s) => `segment ${s}`)].join(", ") || "(none)";
  return { photoHit, segmentHit, describe, any: actual.length > 0 };
}

function describeExpectedEvidence(e: ExpectedEvidence): string {
  return [...(e.photos ?? []).map((p) => `photo ${p}`), ...(e.segments ?? []).map((s) => `segment ${s}`)].join(", ");
}

export function scoreVisit(visit: TestVisit, output: ActualOutput, photoFileNames: string[]): Check[] {
  const { expected } = visit;
  const visitId = expected.visitId;
  const checks: Check[] = [];
  const names = new PhotoNames(output, photoFileNames);
  const checklistItems = new Map<string, ChecklistItem>(flatten(visit.checklist).map((f) => [f.item.id, f.item]));
  const partText = (itemId: string, partId: string | undefined): string => {
    if (!partId) return "(empty)";
    const part = checklistItems.get(itemId)?.parts?.find((p) => p.id === partId);
    return part?.text ?? part?.title ?? `unknown part ${partId}`;
  };

  const add = (
    itemId: string,
    exp: { type: string; title: string; case?: string },
    metric: Metric,
    expectedText: string,
    actualText: string,
    correct: boolean,
    errorType: string | null,
    partId = "",
    caseId: string | null = exp.case ?? null,
  ) =>
    checks.push({
      visitId,
      itemId,
      partId,
      itemType: exp.type,
      title: exp.title,
      metric,
      expected: expectedText,
      actual: actualText,
      correct,
      errorType: correct ? null : errorType,
      caseId,
    });

  const statusCheck = (itemId: string, exp: { type: string; title: string; case?: string }, spec: StatusSpec, raw: unknown, partId = "") => {
    const actual = normalizeStatus(raw);
    const correct = (asList(spec) as string[]).includes(actual);
    const errorType = actual === "absent" ? "item_absent" : actual === "invalid" ? "invalid_status" : `${asList(spec)[0]}_reported_as_${actual}`;
    add(itemId, exp, "status", fmtStatus(spec), actual === "invalid" ? String(raw) : actual, correct, errorType, partId);
  };

  // where each photo ended up, for slot checks
  const placements = new Map<string, string[]>(); // file -> ["itemId:partId", ...]
  const slotFiles = new Map<string, string[]>(); // "itemId:partId" -> files
  const slotStatus = new Map<string, string>();
  for (const [itemId, item] of Object.entries(output.items ?? {})) {
    for (const [partId, part] of Object.entries(item.parts ?? {})) {
      const key = `${itemId}:${partId}`;
      const files = (part.photoIds ?? []).map((id) => names.file(id));
      slotFiles.set(key, files);
      slotStatus.set(key, normalizeStatus(part.status));
      for (const file of files) placements.set(file, [...(placements.get(file) ?? []), key]);
    }
  }
  const slotTitle = (key: string): string => {
    const [itemId, partId] = key.split(":");
    return partText(itemId ?? "", partId);
  };
  const whereIs = (file: string): string => {
    const at = placements.get(file);
    return at?.length ? `in "${at.map(slotTitle).join('", "')}"` : "in no slot";
  };

  for (const [itemId, exp] of Object.entries(expected.items)) {
    const actual = output.items?.[itemId];

    if (exp.type === "Image") {
      for (const [partId, part] of Object.entries(exp.parts ?? {})) {
        const key = `${itemId}:${partId}`;
        const partExp = { type: "Image", title: part.title || exp.title, case: exp.case };
        const files = slotFiles.get(key) ?? [];
        if (part.status) statusCheck(itemId, partExp, part.status, actual?.parts?.[partId]?.status, partId);
        for (const file of part.photos) {
          const here = files.includes(file);
          add(itemId, partExp, "slot", file, here ? file : whereIs(file), here, placements.has(file) ? "photo_in_wrong_slot" : "photo_not_sorted", partId);
        }
        for (const file of files) {
          if (part.photos.includes(file) || part.alsoOk.includes(file)) continue;
          add(itemId, partExp, "slot", "(not this photo)", file, false, "misplaced_photo", partId);
        }
      }
      continue;
    }

    if (exp.type === "Signature") {
      if (exp.status) statusCheck(itemId, exp, exp.status, actual?.status);
      continue;
    }

    if (exp.status) statusCheck(itemId, exp, exp.status, actual?.status);
    const statuses = exp.status ? asList(exp.status) : [];
    const mustBeEmpty = statuses.length > 0 && statuses.every((s) => s === "missing" || s === "hidden");
    const value = actual?.value ?? null;

    if (mustBeEmpty) {
      const text = value?.text ?? value?.partId ?? (value?.partIds?.length ? value.partIds.join(",") : "");
      const shown = value?.partId ? partText(itemId, value.partId) : value?.partIds?.length ? value.partIds.map((p) => partText(itemId, p)).join(", ") : text;
      add(itemId, exp, "value", "(empty)", text ? shown : "(empty)", !text, "unexpected_value");
    } else if (exp.type === "Radio" && exp.value?.partId) {
      const ok = value?.partId !== undefined && [exp.value.partId, ...(exp.acceptPartIds ?? [])].includes(value.partId);
      add(itemId, exp, "value", exp.value.text ?? exp.value.partId, partText(itemId, value?.partId), ok, value?.partId ? "wrong_option" : "no_value");
    } else if (exp.type === "Checkbox") {
      const got = new Set(value?.partIds ?? []);
      const gotText = [...got].map((p) => partText(itemId, p)).join(", ") || "(empty)";
      if (exp.value?.partIds) {
        const want = new Set(exp.value.partIds);
        const ok = want.size === got.size && [...want].every((p) => got.has(p));
        add(itemId, exp, "value", (exp.value.texts ?? exp.value.partIds).join(", "), gotText, ok, got.size ? "wrong_options" : "no_value");
      }
      for (const part of exp.mustInclude ?? [])
        add(itemId, exp, "value", `ticked: ${part.text}`, got.has(part.partId) ? `ticked: ${part.text}` : gotText, got.has(part.partId), "option_not_ticked", part.partId);
      for (const part of exp.mustExclude ?? [])
        add(itemId, exp, "value", `not ticked: ${part.text}`, got.has(part.partId) ? `ticked: ${part.text}` : `not ticked: ${part.text}`, !got.has(part.partId), "option_wrongly_ticked", part.partId);
    } else if (exp.type === "Freetext" && exp.keyFacts?.length) {
      const text = value?.text ?? "";
      const missing = missingFacts(text, exp.keyFacts);
      const want = exp.keyFacts.map((alts) => alts.join(" | ")).join("; ");
      const shown = text.length > 300 ? `${text.slice(0, 300)}...` : text || "(empty)";
      add(itemId, exp, "value", `contains: ${want}`, shown, missing.length === 0, text ? "missing_fact" : "no_value");
    }

    const wantsEvidence = exp.evidence && !statuses.includes("missing") && !statuses.includes("hidden");
    if (wantsEvidence && exp.evidence) {
      const m = matchEvidence(exp.evidence, evidenceOf(actual), names);
      const bothKinds = Boolean(exp.evidence.photos?.length && exp.evidence.segments?.length);
      const needBoth = bothKinds && exp.status === "conflict";
      const ok = needBoth ? m.photoHit && m.segmentHit : m.photoHit || m.segmentHit;
      const errorType = !m.any ? "no_evidence" : needBoth && (m.photoHit || m.segmentHit) ? "one_sided_conflict_evidence" : "wrong_evidence";
      add(itemId, exp, "evidence", `${needBoth ? "both: " : ""}${describeExpectedEvidence(exp.evidence)}`, m.describe, ok, errorType);
    }
  }

  // photos that must not be sorted anywhere (their slots are hidden)
  for (const file of expected.unsortedPhotos) {
    const exp = { type: "Image", title: "Unsorted photos", case: expected.unsortedCase ?? undefined };
    const placed = placements.has(file);
    add("unsorted", exp, "slot", `${file} unsorted`, placed ? `${file} ${whereIs(file)}` : `${file} unsorted`, !placed, "photo_sorted_into_wrong_slot");
  }

  // planted bad photos
  for (const bad of expected.badPhotos) {
    const exp = { type: "Image", title: `Bad photo (${bad.problem})`, case: bad.case };
    const at = placements.get(bad.file) ?? [];
    const markedUnusable = names.usable.get(bad.file) === false;
    const onlyInDoubtfulSlots = at.length > 0 && at.every((key) => slotStatus.get(key) === "needs_human");
    const leftOut = at.length === 0;
    const ok = markedUnusable || onlyInDoubtfulSlots || leftOut;
    const actualText = markedUnusable ? "marked unusable" : leftOut ? "kept out of every slot" : onlyInDoubtfulSlots ? "slot needs a human" : `accepted as good ${whereIs(bad.file)}`;
    add(`photo:${bad.file}`, exp, "photo_quality", `${bad.file} treated as unusable`, actualText, ok, "bad_photo_accepted");
  }

  // flags
  const flags = output.flags ?? [];
  const forbidden = expected.flags.forbidden ?? [];
  for (const want of expected.flags.required) {
    const exp = { type: "Flag", title: want.ruleId, case: want.case };
    const got = flags.find((f) => f.ruleId === want.ruleId);
    const ok = Boolean(got) && got!.level === want.level;
    add(`flag:${want.ruleId}`, exp, "flag", `${want.ruleId} (${want.level})`, got ? `${got.ruleId} (${got.level})` : "(not raised)", ok, got ? "wrong_level" : "flag_not_raised");
    if (got && want.evidence) {
      const m = matchEvidence(want.evidence, got.evidence ?? [], names);
      add(`flag:${want.ruleId}`, exp, "evidence", describeExpectedEvidence(want.evidence), m.describe, m.photoHit || m.segmentHit, m.any ? "wrong_evidence" : "no_evidence");
    }
  }
  for (const not of forbidden) {
    const got = flags.find((f) => f.ruleId === not.ruleId);
    add(`flag:${not.ruleId}`, { type: "Flag", title: not.ruleId, case: not.case }, "flag", "(not raised)", got ? `${got.ruleId} (${got.level})` : "(not raised)", !got, "false_alarm");
  }
  const allowed = new Set([...expected.flags.required.map((f) => f.ruleId), ...expected.flags.optional, ...forbidden.map((f) => f.ruleId)]);
  const alarms = flags.filter((f) => !allowed.has(f.ruleId ?? ""));
  for (const alarm of alarms)
    add(`flag:${alarm.ruleId}`, { type: "Flag", title: String(alarm.ruleId) }, "flag", "(not raised)", `${alarm.ruleId} (${alarm.level})`, false, "false_alarm");
  if (alarms.length === 0) add("flag:false_alarms", { type: "Flag", title: "No false alarms" }, "flag", "no unexpected flags", "no unexpected flags", true, null);

  return checks;
}

// --- summaries

export type Tally = { correct: number; total: number; accuracy: number };
const tally = (rows: Check[]): Tally => {
  const correct = rows.filter((r) => r.correct).length;
  return { correct, total: rows.length, accuracy: rows.length ? correct / rows.length : 1 };
};
function groupBy(rows: Check[], key: (row: Check) => string | null): Record<string, Tally> {
  const groups = new Map<string, Check[]>();
  for (const row of rows) {
    const k = key(row);
    if (k === null) continue;
    groups.set(k, [...(groups.get(k) ?? []), row]);
  }
  return Object.fromEntries([...groups].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, tally(v)]));
}

export type Summary = {
  overall: Tally;
  byMetric: Record<string, Tally>;
  byItemType: Record<string, Tally>;
  /** Status checks grouped by the status we expected: how often is a planted conflict really a conflict. */
  byExpectedStatus: Record<string, Tally>;
  byVisit: Record<string, Tally>;
  /** One entry per planted case. A case passes only when every one of its checks passes. */
  cases: { visitId: string; caseId: string; passed: boolean; correct: number; total: number }[];
  errorTypes: Record<string, number>;
};

export function summarize(checks: Check[]): Summary {
  const caseGroups = new Map<string, Check[]>();
  for (const c of checks) {
    if (!c.caseId) continue;
    const key = `${c.visitId}\u0000${c.caseId}`;
    caseGroups.set(key, [...(caseGroups.get(key) ?? []), c]);
  }
  const errorTypes: Record<string, number> = {};
  for (const c of checks) if (c.errorType) errorTypes[c.errorType] = (errorTypes[c.errorType] ?? 0) + 1;
  return {
    overall: tally(checks),
    byMetric: groupBy(checks, (c) => c.metric),
    byItemType: groupBy(checks, (c) => c.itemType),
    byExpectedStatus: groupBy(
      checks.filter((c) => c.metric === "status"),
      (c) => c.expected,
    ),
    byVisit: groupBy(checks, (c) => c.visitId),
    cases: [...caseGroups].map(([key, rows]) => {
      const [visitId, caseId] = key.split("\u0000");
      const t = tally(rows);
      return { visitId: visitId ?? "", caseId: caseId ?? "", passed: t.correct === t.total, correct: t.correct, total: t.total };
    }),
    errorTypes,
  };
}
