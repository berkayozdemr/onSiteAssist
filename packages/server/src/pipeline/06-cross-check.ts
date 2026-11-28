/**
 * Step 6: cross-check sources. Code only.
 * For each item, compare the photo facts and transcript facts behind it. If they disagree the status becomes
 * conflict, both pieces of evidence are kept, and the photo value is pre-selected unless the photo is poor or
 * the spoken value was measured by the consultant. The keys in CROSS_CHECK_KEYS are always compared, even
 * when no item asks: those come out through keyConflicts in evidence.ts and land in the output JSON.
 * Web facts can confirm or contradict but never fill an item on their own.
 * The final status of every answer comes from decideStatus in status.ts.
 *
 * How a conflict is found without a model: the facts an answer cites tell which fact keys the item is about.
 * For each of those keys, all current facts of the visit are compared, not only the cited ones, so a
 * contradicting fact the model left out is still caught.
 *
 * This step also decides hidden items, photo slots and Signatures, and gives every answer its version: an
 * answer that did not change keeps its existing row, a changed one gets the next version number.
 */
import { answerKey, slotId, type Answer, type CheckboxValue, type Fact, type FlatChecklist, type FlatItem, type FreetextValue, type PhotoRecord, type RadioValue } from "@onsite/shared";
import { conflictForKey, conflictKeyOf, conflictNote, currentFacts, isFromPoorPhoto, matchOption, readableValue, unique, type KeyConflict, type Side } from "./evidence";
import { decideStatus } from "./status";
import type { CrossCheckResult, DraftAnswer, RunContext, SlotMatching } from "./types";
import { hiddenItemIdsFrom, type PartFilledLookup } from "./visibility";

/** A conflict is never shown as more certain than this, whatever the model said. */
const CONFLICT_CONFIDENCE_CAP = 0.6;

type Value = RadioValue | CheckboxValue | FreetextValue;
type Alternative = { value: Value; evidenceFactIds: string[] };

/** What step 6 worked out for one Radio, Checkbox or Freetext item, before visibility and status. */
export type Resolved = {
  value: Value | null;
  evidenceFactIds: string[];
  confidence: number;
  alternatives: Alternative[];
  sourcesDisagree: boolean;
  onlyPhotoIsPoor: boolean;
  note: string | null;
};

const sameChoice = (a: Value, b: Value): boolean => {
  if ("partIds" in a && "partIds" in b) return [...a.partIds].sort().join() === [...b.partIds].sort().join();
  if ("partId" in a && "partId" in b) return a.partId === b.partId;
  if ("text" in a && "text" in b && !("partId" in a) && !("partId" in b)) return a.text.trim().toLowerCase() === b.text.trim().toLowerCase();
  return false;
};

/** What one side of a conflict means as a value of this item, or null when code cannot tell. */
function sideValue(item: FlatItem, key: KeyConflict["key"], side: Side): Value | null {
  if (item.type === "Radio") {
    const option = side.values.length === 1 ? matchOption(item.options, key, side.values[0]!) : null;
    return option ? { partId: option.partId, text: option.text } : null;
  }
  if (item.type === "Checkbox") {
    const options = side.values.map((value) => matchOption(item.options, key, value));
    if (options.some((option) => option === null)) return null;
    return { partIds: options.map((option) => option!.partId), texts: options.map((option) => option!.text) };
  }
  return { text: side.values.map((value) => readableValue(key, value)).join(", ") };
}

/** Compares the facts behind one draft and picks the side to pre-select. Exported for the unit tests. */
export function resolveDraft(item: FlatItem, draft: DraftAnswer, facts: Fact[], photosById: Map<string, PhotoRecord>): Resolved {
  const empty: Resolved = { value: null, evidenceFactIds: [], confidence: 0, alternatives: [], sourcesDisagree: false, onlyPhotoIsPoor: false, note: null };
  if (!draft.value) return empty;

  const factsById = new Map(facts.map((fact) => [fact.factId, fact]));
  const cited = draft.evidenceFactIds.flatMap((id) => factsById.get(id) ?? []);
  const grounded = cited.filter((fact) => fact.source.type !== "web");
  const onlyPhotoIsPoor = grounded.length > 0 && grounded.every((fact) => isFromPoorPhoto(fact, photosById));
  const agreed: Resolved = {
    ...empty,
    value: draft.value,
    evidenceFactIds: cited.map((fact) => fact.factId),
    confidence: draft.confidence,
    onlyPhotoIsPoor,
    note: onlyPhotoIsPoor ? "The only evidence is a photo of poor quality. Check the value or retake the photo." : null,
  };

  const conflict = unique(cited.map((fact) => conflictKeyOf(fact.key)))
    .map((key) => conflictForKey(key, facts, photosById))
    .find((found) => found !== null);
  if (!conflict) return agreed;

  const { key, sides } = conflict;
  const factIdsOf = (side: Side) => side.facts.map((fact) => fact.factId);
  /** A value the model proposed that rests on this side only. */
  const modelValueFor = (side: Side): Value | null => {
    const mine = new Set(factIdsOf(side));
    const others = new Set(sides.filter((other) => other !== side).flatMap(factIdsOf));
    const candidates: Alternative[] = [{ value: draft.value!, evidenceFactIds: draft.evidenceFactIds }, ...(draft.alternatives ?? [])];
    return candidates.find((candidate) => candidate.evidenceFactIds.some((id) => mine.has(id)) && !candidate.evidenceFactIds.some((id) => others.has(id)))?.value ?? null;
  };
  const valueOf = (side: Side) => sideValue(item, key, side) ?? modelValueFor(side);

  let value: Value = draft.value;
  const alternatives: Alternative[] = [];
  const addAlternative = (alternative: Alternative) => {
    if (!sameChoice(alternative.value, value) && !alternatives.some((existing) => sameChoice(existing.value, alternative.value))) alternatives.push(alternative);
  };

  // A free text answer is a sentence, often about more than one fact, so it is never swapped out. For a choice
  // the preferred side is pre-selected, also when the model chose the other one.
  if (item.type !== "Freetext") {
    const preferred = valueOf(sides[0]!);
    if (preferred && !sameChoice(preferred, draft.value)) {
      value = preferred;
      addAlternative({ value: draft.value, evidenceFactIds: draft.evidenceFactIds });
    }
  }
  for (const side of sides.slice(1)) {
    const other = valueOf(side);
    if (other) addAlternative({ value: other, evidenceFactIds: factIdsOf(side) });
  }

  return {
    value,
    evidenceFactIds: unique([...sides[0]!.facts.map((fact) => fact.factId), ...agreed.evidenceFactIds, ...sides.slice(1).flatMap(factIdsOf)]),
    confidence: Math.min(draft.confidence, CONFLICT_CONFIDENCE_CAP),
    alternatives,
    sourcesDisagree: true,
    onlyPhotoIsPoor: false,
    note: conflictNote(conflict, photosById),
  };
}

export async function crossCheck(
  ctx: RunContext,
  input: { flat: FlatChecklist; drafts: DraftAnswer[]; facts: Fact[]; photos: PhotoRecord[]; matching: SlotMatching; existingAnswers: Answer[] },
): Promise<CrossCheckResult> {
  const { flat } = input;
  const threshold = ctx.config.pipeline.confidenceThreshold;
  const facts = currentFacts(input.facts);
  const photosById = new Map(input.photos.map((photo) => [photo.photoId, photo]));
  const existing = new Map(input.existingAnswers.map((answer) => [answerKey(answer), answer]));
  const draftById = new Map(input.drafts.map((draft) => [draft.itemId, draft]));
  const assignmentBySlot = new Map(input.matching.assignments.map((assignment) => [assignment.slotId, assignment]));
  const now = new Date().toISOString();

  // --- pass 1: the value of every item and slot, as if everything were visible.
  type Plan =
    | { kind: "human"; item: FlatItem; answer: Answer }
    | { kind: "draft"; item: FlatItem; resolved: Resolved }
    | { kind: "keep"; item: FlatItem; answer: Answer }
    | { kind: "empty"; item: FlatItem }
    | { kind: "quality"; item: FlatItem; check: QualityCheck }
    | { kind: "signature"; item: FlatItem }
    | { kind: "slot"; item: FlatItem; partId: string; title: string; photoIds: string[]; human: boolean };
  const plans: Plan[] = [];
  const filledParts = new Set<string>();

  for (const item of flat.items) {
    if (item.type === "Signature") {
      plans.push({ kind: "signature", item });
    } else if (item.type === "Image") {
      for (const slot of flat.slots.filter((candidate) => candidate.itemId === item.itemId)) {
        const before = existing.get(slot.slotId);
        // A person sorted this slot by hand (added or removed a photo): that choice stands.
        const human = before?.type === "Image" && before.source === "human";
        const photoIds = human ? before.value.photoIds : (assignmentBySlot.get(slot.slotId)?.photoIds ?? []);
        if (photoIds.length > 0) filledParts.add(slot.slotId);
        plans.push({ kind: "slot", item, partId: slot.partId, title: slot.title, photoIds, human });
      }
    } else if (item.type === "Radio" || item.type === "Checkbox" || item.type === "Freetext") {
      const before = existing.get(item.itemId);
      const draft = draftById.get(item.itemId);
      let value: Value | null = null;
      if (before && before.source === "human" && before.type === item.type) {
        plans.push({ kind: "human", item, answer: before });
        value = before.value as Value | null;
      } else if (draft && draft.type === item.type) {
        const resolved = resolveDraft(item, draft, facts, photosById);
        // Nobody said anything about the quality of the photos: the photos themselves answer it.
        const check = resolved.value === null ? photoQualityCheck(item, flat, assignmentBySlot, photosById) : null;
        if (check) {
          plans.push({ kind: "quality", item, check });
          value = check.value;
        } else {
          plans.push({ kind: "draft", item, resolved });
          value = resolved.value;
        }
      } else if (before && before.type === item.type) {
        // A partial run did not refill this item, so its answer stays as it is.
        plans.push({ kind: "keep", item, answer: before });
        value = before.value as Value | null;
      } else {
        plans.push({ kind: "empty", item });
      }
      if (value && "partId" in value) filledParts.add(`${item.itemId}:${value.partId}`);
      if (value && "partIds" in value) for (const partId of value.partIds) filledParts.add(`${item.itemId}:${partId}`);
    }
  }

  // --- pass 2: show/hide, in checklist order, against those values.
  const rawIsFilled: PartFilledLookup = (itemId, partId) => filledParts.has(`${itemId}:${partId}`);
  const hidden = hiddenItemIdsFrom(flat, rawIsFilled);

  // --- pass 3: status, and a new version only where something changed.
  const answers: Answer[] = [];
  const base = { visitId: ctx.visitId, runId: ctx.runId, createdAt: now };
  const versioned = (key: string, candidate: Record<string, unknown>): Answer => {
    const before = existing.get(key);
    if (before && sameAnswer(before, candidate)) return before;
    return { ...base, ...candidate, version: (before?.version ?? 0) + 1 } as Answer;
  };

  for (const plan of plans) {
    const { item } = plan;
    const isHidden = hidden.has(item.itemId);
    const status = (input: { source?: "ai" | "human"; hasValue: boolean; confidence?: number; evidenceCount?: number; sourcesDisagree?: boolean; onlyPhotoIsPoor?: boolean }) =>
      decideStatus(
        {
          type: item.type as "Radio",
          hidden: isHidden,
          source: input.source ?? "ai",
          hasValue: input.hasValue,
          confidence: input.confidence ?? 0,
          evidenceCount: input.evidenceCount ?? 0,
          sourcesDisagree: input.sourcesDisagree ?? false,
          onlyPhotoIsPoor: input.onlyPhotoIsPoor ?? false,
        },
        threshold,
      );

    switch (plan.kind) {
      case "signature":
        answers.push(
          versioned(item.itemId, { itemId: item.itemId, type: "Signature", value: null, status: status({ hasValue: false }), confidence: 0, evidenceFactIds: [], source: "ai", note: isHidden ? null : "Signatures are left for a person." }),
        );
        break;

      case "slot": {
        const photos = plan.photoIds.flatMap((id) => photosById.get(id) ?? []);
        const usable = photos.filter((photo) => photo.quality?.usable !== false);
        const poor = plan.photoIds.length > 0 && photos.length > 0 && usable.length === 0;
        const slotStatus = status({ source: plan.human ? "human" : "ai", hasValue: plan.photoIds.length > 0, confidence: 1, evidenceCount: plan.photoIds.length, onlyPhotoIsPoor: poor });
        const note =
          slotStatus === "missing"
            ? `No photo for "${plan.title}". Take one or ask the homeowner.`
            : slotStatus === "needs_human"
              ? (photos[0]?.quality?.note ?? "The photo is not good enough to use. Retake it.")
              : null;
        answers.push(
          versioned(slotId(item.itemId, plan.partId), {
            itemId: item.itemId,
            partId: plan.partId,
            type: "Image",
            value: { photoIds: plan.photoIds },
            status: slotStatus,
            confidence: plan.photoIds.length === 0 ? 0 : Math.max(0, ...photos.map((photo) => photo.quality?.score ?? 0)),
            evidenceFactIds: [],
            source: plan.human ? "human" : "ai",
            note,
          }),
        );
        break;
      }

      case "human":
      case "keep": {
        const before = plan.answer;
        const hasValue = before.value !== null;
        // A kept answer keeps its status. Only show/hide can change it, and an item that was hidden and is
        // visible again without a value is simply missing until its segment is filled.
        const next =
          plan.kind === "human"
            ? status({ source: "human", hasValue })
            : isHidden
              ? "hidden"
              : before.status === "hidden"
                ? status({ hasValue, confidence: before.confidence, evidenceCount: before.evidenceFactIds.length })
                : before.status;
        answers.push(next === before.status ? before : versioned(item.itemId, { ...stripRow(before), status: next }));
        break;
      }

      case "draft": {
        const { resolved } = plan;
        // A hidden item is not filled out: whatever the model proposed for it is dropped.
        const shown = isHidden ? { ...resolved, value: null, evidenceFactIds: [], confidence: 0, alternatives: [], note: null } : resolved;
        answers.push(
          versioned(item.itemId, {
            itemId: item.itemId,
            type: item.type,
            value: shown.value,
            ...(shown.alternatives.length > 0 ? { alternatives: shown.alternatives } : {}),
            status: status({ hasValue: shown.value !== null, confidence: shown.confidence, evidenceCount: shown.evidenceFactIds.length, sourcesDisagree: shown.sourcesDisagree, onlyPhotoIsPoor: shown.onlyPhotoIsPoor }),
            confidence: shown.confidence,
            evidenceFactIds: shown.evidenceFactIds,
            source: "ai",
            note: shown.note,
          }),
        );
        break;
      }

      case "quality": {
        const { check } = plan;
        // Every listed point failed: nothing can be ticked, and a person has to look at the photos.
        const next = isHidden ? "hidden" : check.note ? "needs_human" : status({ hasValue: true, confidence: 1, evidenceCount: check.photoCount });
        answers.push(versioned(item.itemId, { itemId: item.itemId, type: "Checkbox", value: isHidden ? null : check.value, status: next, confidence: isHidden ? 0 : QUALITY_CHECK_CONFIDENCE, evidenceFactIds: [], source: "ai", note: isHidden ? null : check.note }));
        break;
      }

      case "empty":
        answers.push(versioned(item.itemId, { itemId: item.itemId, type: item.type, value: null, status: status({ hasValue: false }), confidence: 0, evidenceFactIds: [], source: "ai", note: null }));
        break;
    }
  }

  return { answers };
}

/** How sure the photo quality check is: it rests on the vision step's verdict on every photo, not on a statement. */
const QUALITY_CHECK_CONFIDENCE = 0.8;

type QualityCheck = { value: { partIds: string[]; texts: string[] } | null; note: string | null; photoCount: number };

/** What each point of a "photo quality check" asks for, found by words in the option's text. */
const QUALITY_POINTS: { words: RegExp; failedBy: (photo: PhotoRecord) => boolean; problem: string }[] = [
  { words: /reflection|glare/i, failedBy: (photo) => photo.quality?.glare === true, problem: "glare" },
  { words: /brightness|dark|light/i, failedBy: (photo) => photo.quality?.dark === true, problem: "too dark" },
  { words: /finger|shadow|object/i, failedBy: (photo) => photo.quality?.obstruction === true, problem: "something in the way" },
  { words: /sharp|blur|focus/i, failedBy: (photo) => photo.quality?.blur === true, problem: "blurred" },
];

/**
 * The checklist's "Photo quality check" is a list of points like "No distracting reflections". When the
 * conversation says nothing about it, the photos sorted into the same section decide: a point is ticked when
 * no photo there fails it. A point the vision step cannot judge ("photographed from different angles") is
 * left for a person. Null when the item is something else or the section has no photos yet.
 */
function photoQualityCheck(item: FlatItem, flat: FlatChecklist, assignmentBySlot: Map<string, { photoIds: string[] }>, photosById: Map<string, PhotoRecord>): QualityCheck | null {
  if (item.type !== "Checkbox" || !/photo quality/i.test(item.title)) return null;
  const sectionItems = new Set(flat.items.filter((candidate) => candidate.segmentKey === item.segmentKey).map((candidate) => candidate.itemId));
  const photos = unique(flat.slots.filter((slot) => sectionItems.has(slot.itemId)).flatMap((slot) => assignmentBySlot.get(slot.slotId)?.photoIds ?? [])).flatMap((id) => photosById.get(id) ?? []);
  if (photos.length === 0) return null;

  const passed: { partId: string; text: string }[] = [];
  const problems: string[] = [];
  let judged = 0;
  for (const option of item.options) {
    const point = QUALITY_POINTS.find((candidate) => candidate.words.test(option.text));
    if (!point) continue;
    judged++;
    const failing = photos.filter(point.failedBy);
    if (failing.length === 0) passed.push(option);
    else problems.push(`${point.problem} (${failing.map((photo) => photo.fileName ?? photo.photoId).join(", ")})`);
  }
  if (judged === 0) return null;
  const note = problems.length > 0 ? `Not ticked: ${problems.join("; ")}. Retake these photos or tick the point by hand.` : null;
  return { value: passed.length > 0 ? { partIds: passed.map((option) => option.partId), texts: passed.map((option) => option.text) } : null, note, photoCount: photos.length };
}

/** The fields that make an answer what it is, without the row bookkeeping. */
function stripRow(answer: Answer): Record<string, unknown> {
  const { visitId: _visitId, version: _version, runId: _runId, createdAt: _createdAt, ...rest } = answer;
  return rest;
}

function sameAnswer(before: Answer, candidate: Record<string, unknown>): boolean {
  const normal = (row: Record<string, unknown>) => JSON.stringify(Object.entries({ alternatives: undefined, ...row, note: row.note ?? null }).sort(([a], [b]) => a.localeCompare(b)));
  return normal(stripRow(before)) === normal(candidate);
}
