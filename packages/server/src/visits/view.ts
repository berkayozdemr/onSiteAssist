/**
 * Turns stored rows into what the checklist app shows. Pure functions, no partner calls.
 *
 * `buildVisitOutput` reads the latest answers, facts and flags of a visit and builds the Output contract, so
 * the app renders the same shape that `GET /api/visits/:id/export` returns. It walks the checklist itself and
 * needs neither the flattened checklist nor the slot matching, so it also works for a visit that only has
 * human edits. `applyHumanEdit` builds the next answer version for a correction.
 */
import {
  answerKey,
  factLabel,
  type Answer,
  type Checklist,
  type ChecklistItem,
  type Evidence,
  type Fact,
  type Flag,
  type HumanEdit,
  type ItemStatus,
  type Output,
  type OutputItem,
  type PhotoRecord,
  type StatusCounts,
} from "@onsite/shared";
import { measurementEvidence } from "../pipeline/evidence";

export function allItems(checklist: Checklist): ChecklistItem[] {
  return checklist.blocks.flatMap((block) => block.segments.flatMap((segment) => segment.items));
}

export function findItem(checklist: Checklist, itemId: string): ChecklistItem | undefined {
  return allItems(checklist).find((item) => item.id === itemId);
}

export function factToEvidence(fact: Fact): Evidence {
  const label = { factId: fact.factId, fact: factLabel(fact) };
  switch (fact.source.type) {
    case "photo":
      return { type: "photo", photoId: fact.source.photoId, ...label };
    case "transcript":
      return { type: "transcript", segment: fact.source.segmentIndex, quote: fact.source.quote, speakerRole: fact.source.speakerRole, ...label };
    case "web":
      return { type: "web", url: fact.source.url, title: fact.source.title, ...label };
    case "measurement":
      return measurementEvidence(fact.source, label);
  }
}

/** One item of the output, from its latest answer rows. Returns null for display-only items. */
export function buildOutputItem(item: ChecklistItem, answers: Map<string, Answer>, facts: Map<string, Fact>): OutputItem | null {
  const evidenceOf = (factIds: string[]): Evidence[] => factIds.flatMap((id) => (facts.has(id) ? [factToEvidence(facts.get(id)!)] : []));
  const answer = answers.get(item.id);
  const base = {
    title: "title" in item ? item.title : "",
    status: answer?.status ?? ("missing" as ItemStatus),
    confidence: answer?.confidence ?? 0,
    source: answer?.source ?? ("ai" as const),
    evidence: evidenceOf(answer?.evidenceFactIds ?? []),
    ...(answer?.note ? { note: answer.note } : {}),
  };

  switch (item.type) {
    case "Radio": {
      const typed = answer?.type === "Radio" ? answer : undefined;
      const alternatives = typed?.alternatives?.map((alt) => ({ value: alt.value, evidence: evidenceOf(alt.evidenceFactIds) }));
      return { ...base, type: "Radio", value: typed?.value ?? null, ...(alternatives?.length ? { alternatives } : {}) };
    }
    case "Checkbox": {
      const typed = answer?.type === "Checkbox" ? answer : undefined;
      const alternatives = typed?.alternatives?.map((alt) => ({ value: alt.value, evidence: evidenceOf(alt.evidenceFactIds) }));
      return { ...base, type: "Checkbox", value: typed?.value ?? null, ...(alternatives?.length ? { alternatives } : {}) };
    }
    case "Freetext": {
      const typed = answer?.type === "Freetext" ? answer : undefined;
      const alternatives = typed?.alternatives?.map((alt) => ({ value: alt.value, evidence: evidenceOf(alt.evidenceFactIds) }));
      return { ...base, type: "Freetext", value: typed?.value ?? null, ...(alternatives?.length ? { alternatives } : {}) };
    }
    case "Image": {
      const parts: Record<string, { title: string; status: ItemStatus; photoIds: string[]; source: "ai" | "human"; note?: string }> = {};
      for (const part of item.parts) {
        const slot = answers.get(answerKey({ itemId: item.id, partId: part.id }));
        const typed = slot?.type === "Image" ? slot : undefined;
        parts[part.id] = {
          title: part.title,
          status: typed?.status ?? "missing",
          photoIds: typed?.value.photoIds ?? [],
          source: typed?.source ?? "ai",
          ...(typed?.note ? { note: typed.note } : {}),
        };
      }
      return { type: "Image", title: item.title, parts };
    }
    case "Signature":
      return { type: "Signature", title: item.title, status: answer?.status ?? "needs_human", ...(answer?.note ? { note: answer.note } : {}) };
    default:
      return null;
  }
}

/** The filled checklist, or null when the visit has no answers yet. */
export function buildVisitOutput(input: {
  visitId: string;
  checklist: Checklist;
  answers: Answer[];
  facts: Fact[];
  flags: Flag[];
  photos: PhotoRecord[];
}): Output | null {
  if (input.answers.length === 0) return null;
  const answers = new Map(input.answers.map((answer) => [answerKey(answer), answer]));
  const facts = new Map(input.facts.map((fact) => [fact.factId, fact]));

  const items: Output["items"] = {};
  for (const item of allItems(input.checklist)) {
    const outputItem = buildOutputItem(item, answers, facts);
    if (outputItem) items[item.id] = outputItem;
  }

  const sorted = new Set(input.answers.flatMap((answer) => (answer.type === "Image" ? answer.value.photoIds : [])));
  const latestAi = input.answers.filter((answer) => answer.runId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return {
    visitId: input.visitId,
    runId: latestAi?.runId ?? null,
    generatedAt: new Date().toISOString(),
    items,
    flags: input.flags,
    unsortedPhotoIds: input.photos.filter((photo) => !sorted.has(photo.photoId) && !photo.duplicateOfPhotoId).map((photo) => photo.photoId),
    photos: input.photos.map((photo) => ({ photoId: photo.photoId, fileName: photo.fileName ?? photo.photoId })),
  };
}

/** Items and photo slots per status. */
export function countStatuses(output: Output): StatusCounts {
  const counts: StatusCounts = { filled: 0, needs_human: 0, missing: 0, conflict: 0, hidden: 0 };
  for (const item of Object.values(output.items)) {
    const statuses = item.type === "Image" ? Object.values(item.parts).map((part) => part.status) : [item.status];
    for (const status of statuses) counts[status] += 1;
  }
  return counts;
}

export class EditError extends Error {}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((value) => b.includes(value));

/**
 * The next answer version for a human correction. A human answer is `filled` with confidence 1, or `missing`
 * when the value was cleared. When the edit confirms the current value or picks one side of a conflict, the
 * evidence of that side is kept so the answer still shows where it came from.
 */
export function applyHumanEdit(input: { visitId: string; item: ChecklistItem; edit: HumanEdit; previous: Answer | undefined; now?: string }): Answer {
  const { item, edit, previous } = input;
  if (item.type !== edit.type) throw new EditError(`This item is a ${item.type} item, but the edit is for a ${edit.type} item.`);
  const base = {
    visitId: input.visitId,
    itemId: item.id,
    version: (previous?.version ?? 0) + 1,
    confidence: 1,
    source: "human" as const,
    note: null,
    runId: null,
    createdAt: input.now ?? new Date().toISOString(),
  };

  if (item.type === "Radio" && edit.type === "Radio") {
    const part = edit.partId === null ? null : item.parts.find((candidate) => candidate.id === edit.partId);
    if (part === undefined) throw new EditError("That option does not belong to this item.");
    const prev = previous?.type === "Radio" ? previous : undefined;
    const kept =
      part && prev?.value?.partId === part.id
        ? prev.evidenceFactIds
        : (prev?.alternatives?.find((alt) => alt.value.partId === part?.id)?.evidenceFactIds ?? []);
    return { ...base, type: "Radio", value: part ? { partId: part.id, text: part.text } : null, status: part ? "filled" : "missing", evidenceFactIds: part ? kept : [] };
  }

  if (item.type === "Checkbox" && edit.type === "Checkbox") {
    const parts = item.parts.filter((candidate) => edit.partIds.includes(candidate.id));
    if (parts.length !== new Set(edit.partIds).size) throw new EditError("One of the options does not belong to this item.");
    const partIds = parts.map((part) => part.id);
    const prev = previous?.type === "Checkbox" ? previous : undefined;
    const kept =
      prev?.value && sameSet(prev.value.partIds, partIds)
        ? prev.evidenceFactIds
        : (prev?.alternatives?.find((alt) => sameSet(alt.value.partIds, partIds))?.evidenceFactIds ?? []);
    const empty = parts.length === 0;
    return {
      ...base,
      type: "Checkbox",
      value: empty ? null : { partIds, texts: parts.map((part) => part.text) },
      status: empty ? "missing" : "filled",
      evidenceFactIds: empty ? [] : kept,
    };
  }

  if (item.type === "Freetext" && edit.type === "Freetext") {
    const text = edit.text.trim();
    const prev = previous?.type === "Freetext" ? previous : undefined;
    const kept = text && prev?.value?.text.trim() === text ? prev.evidenceFactIds : [];
    return { ...base, type: "Freetext", value: text ? { text } : null, status: text ? "filled" : "missing", evidenceFactIds: kept };
  }

  throw new EditError("This item cannot be edited.");
}
