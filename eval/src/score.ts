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
  ActualFlag,
  ActualItem,
  ActualKeyConflict,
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
  if (typeof raw !== "string") return "invalid";
  const s = raw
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

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, januar: 1, february: 2, feb: 2, februar: 2, march: 3, mar: 3, "märz": 3, maerz: 3, mrz: 3, april: 4, apr: 4,
  may: 5, mai: 5, june: 6, jun: 6, juni: 6, july: 7, jul: 7, juli: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, oktober: 10, okt: 10, november: 11, nov: 11, december: 12, dec: 12, dezember: 12, dez: 12,
};
const MONTH_NAMES = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

function isoDate(year: number, month: number, day: number): string | null {
  const y = year < 100 ? 1900 + year + (year < 30 ? 100 : 0) : year;
  if (month < 1 || month > 12 || day < 1 || day > 31 || y < 1000) return null;
  const date = new Date(Date.UTC(y, month - 1, day));
  if (date.getUTCMonth() !== month - 1) return null; // 31.02. and friends
  return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Every calendar date written in `text`, as ISO dates. Reads 1978-03-14, 14.03.1978, 14/3/78, 14 March 1978,
 * 14th of March 1978, March 14, 1978 and 14. März 1978. A slash date that could be read both ways
 * (03/04/1978) counts as both, because the scorer cannot know which convention the writer used.
 */
export function datesIn(text: string): string[] {
  const found = new Set<string>();
  const add = (date: string | null) => void (date && found.add(date));
  const t = text.toLowerCase();
  for (const m of t.matchAll(/(?<![0-9])(\d{4})-(\d{1,2})-(\d{1,2})(?![0-9])/g)) add(isoDate(Number(m[1]), Number(m[2]), Number(m[3])));
  for (const m of t.matchAll(/(?<![0-9])(\d{1,2})\s*([./-])\s*(\d{1,2})\s*\2\s*(\d{4}|\d{2})(?![0-9])/g)) {
    add(isoDate(Number(m[4]), Number(m[3]), Number(m[1])));
    if (m[2] === "/") add(isoDate(Number(m[4]), Number(m[1]), Number(m[3])));
  }
  const dayMonth = new RegExp(`(?<![0-9])(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s*(?:of\\s+)?(${MONTH_NAMES})\\.?,?\\s*(\\d{4})(?![0-9])`, "g");
  for (const m of t.matchAll(dayMonth)) add(isoDate(Number(m[3]), MONTHS[m[2]!]!, Number(m[1])));
  const monthDay = new RegExp(`(?<![a-zà-ɏ])(${MONTH_NAMES})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?![0-9])`, "g");
  for (const m of t.matchAll(monthDay)) add(isoDate(Number(m[3]), MONTHS[m[1]!]!, Number(m[2])));
  return [...found];
}

/**
 * True when `fact` appears in `text`. Numbers must not be glued to other digits ("15" is not in "1975").
 * A fact written as an ISO date (1978-03-14) matches the same day in any common format.
 */
export function containsFact(text: string, fact: string): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(fact.trim())) return datesIn(text).includes(fact.trim());
  const hay = squash(text);
  const needle = squash(fact);
  if (!needle) return false;
  if (/^[0-9]+(\.[0-9]+)?$/.test(needle)) {
    // Compare as numbers first, so 1.9 is found in "1,90 m" and 78 is not found in "0.78" or "78.5".
    const numbers = text.replace(/(\d),(\d)/g, "$1.$2").match(/\d+(?:\.\d+)?/g) ?? [];
    if (numbers.some((n) => Number(n) === Number(needle))) return true;
    // Then as digits, for numbers written with spaces ("4 407 192"), but never as part of another number.
    const escaped = needle.replace(/\./g, "\\.");
    return new RegExp(`(?<![0-9])(?<![0-9]\\.)${escaped}(?![0-9])(?!\\.[0-9])`).test(hay);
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
    for (const photo of Array.isArray(output.photos) ? output.photos : []) {
      if (!photo || typeof photo.photoId !== "string" || typeof photo.fileName !== "string") continue;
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
  const list = (value: unknown): ActualEvidence[] => (Array.isArray(value) ? value.filter((e) => e && typeof e === "object") : []);
  return [...list(item.evidence), ...(Array.isArray(item.alternatives) ? item.alternatives : []).flatMap((a) => list(a?.evidence))];
}

function matchEvidence(expected: ExpectedEvidence, actual: ActualEvidence[], names: PhotoNames) {
  actual = Array.isArray(actual) ? actual.filter((e) => e && typeof e === "object") : [];
  const photos = actual.filter((e) => e.type === "photo" && typeof e.photoId === "string" && e.photoId).map((e) => names.file(e.photoId!));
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
  // A pipeline output is untrusted input: anything that is not shaped like an item is treated as absent.
  const isObject = (value: unknown): value is Record<string, any> => typeof value === "object" && value !== null && !Array.isArray(value);
  const outputItems: Record<string, ActualItem> = {};
  if (isObject(output.items)) {
    for (const [itemId, raw] of Object.entries(output.items)) {
      if (!isObject(raw)) continue;
      const value = isObject(raw.value)
        ? {
            ...(typeof raw.value.partId === "string" ? { partId: raw.value.partId } : {}),
            ...(Array.isArray(raw.value.partIds) ? { partIds: raw.value.partIds.filter((p: unknown) => typeof p === "string") } : {}),
            ...(typeof raw.value.text === "string" ? { text: raw.value.text } : {}),
          }
        : null;
      const parts: Record<string, { status?: string; photoIds?: string[] }> = {};
      if (isObject(raw.parts))
        for (const [partId, part] of Object.entries(raw.parts))
          if (isObject(part)) parts[partId] = { status: part.status, photoIds: Array.isArray(part.photoIds) ? part.photoIds.filter((p: unknown) => typeof p === "string") : [] };
      outputItems[itemId] = { ...raw, value, parts };
    }
  }
  for (const [itemId, item] of Object.entries(outputItems)) {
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
    const actual = outputItems[itemId];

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
        if (part.anyOf?.length) {
          const hit = part.anyOf.find((file) => files.includes(file));
          const somewhere = part.anyOf.some((file) => placements.has(file));
          add(itemId, partExp, "slot", `one of: ${part.anyOf.join(", ")}`, hit ?? (somewhere ? part.anyOf.map(whereIs).join(", ") : "in no slot"), Boolean(hit), somewhere ? "photo_in_wrong_slot" : "photo_not_sorted", partId);
        }
        for (const file of files) {
          if (part.photos.includes(file) || part.alsoOk.includes(file) || part.anyOf?.includes(file)) continue;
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

  // key facts on which the sources disagree, with no checklist item of their own
  const reported = (Array.isArray(output.keyFactConflicts) ? output.keyFactConflicts : []).filter(isObject) as ActualKeyConflict[];
  for (const want of expected.keyConflicts?.required ?? []) {
    const exp = { type: "KeyFact", title: `Sources disagree on ${want.key}`, case: want.case };
    const got = reported.find((c) => c?.key === want.key);
    add(`key:${want.key}`, exp, "status", "conflict", got ? "conflict" : "(no conflict reported)", Boolean(got), "key_conflict_not_reported");
    if (got && want.preferred?.length) {
      const text = String(got.preferredValue ?? "");
      add(`key:${want.key}`, exp, "value", `pre-selected: ${want.preferred.join(" | ")}`, text || "(empty)", want.preferred.some((p) => containsFact(text, p)), "wrong_side_preselected");
    }
    if (got && want.evidence) {
      const m = matchEvidence(want.evidence, got.evidence ?? [], names);
      const needBoth = Boolean(want.evidence.photos?.length && want.evidence.segments?.length);
      const ok = needBoth ? m.photoHit && m.segmentHit : m.photoHit || m.segmentHit;
      add(`key:${want.key}`, exp, "evidence", `${needBoth ? "both: " : ""}${describeExpectedEvidence(want.evidence)}`, m.describe, ok, !m.any ? "no_evidence" : needBoth && (m.photoHit || m.segmentHit) ? "one_sided_conflict_evidence" : "wrong_evidence");
    }
  }
  for (const not of expected.keyConflicts?.forbidden ?? []) {
    const got = reported.find((c) => c?.key === not.key);
    add(`key:${not.key}`, { type: "KeyFact", title: `Sources agree on ${not.key}`, case: not.case }, "status", "(no conflict)", got ? `conflict, pre-selected ${got.preferredValue ?? "?"}` : "(no conflict)", !got, "false_conflict");
  }

  // flags
  const flags = (Array.isArray(output.flags) ? output.flags : []).filter(isObject) as ActualFlag[];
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
