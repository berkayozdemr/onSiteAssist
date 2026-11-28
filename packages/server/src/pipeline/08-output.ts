/**
 * Step 8: build the output JSON. Code only.
 * Turns the latest answers, flags and facts into the Output contract from @onsite/shared: every answerable
 * item keyed by item id, evidence made readable from facts, flags, unsorted photos and the photo list.
 * Writing rows to ClickHouse happens in run.ts, so this function stays pure and easy to test.
 */
import { answerKey, slotId, type Answer, type Fact, type Flag, type FlatChecklist, type KeyFactConflict, type Output, type OutputImagePart, type OutputItem, type PhotoRecord } from "@onsite/shared";
import { conflictNote, evidenceFor, keyConflicts, readableValue } from "./evidence";
import type { SlotMatching } from "./types";

export function buildOutput(input: {
  visitId: string;
  runId: string | null;
  flat: FlatChecklist;
  answers: Answer[];
  flags: Flag[];
  facts: Fact[];
  photos: PhotoRecord[];
  matching: SlotMatching;
}): Output {
  // Evidence may point at a superseded fact in an old answer, so all facts are looked up, not only current ones.
  const factsById = new Map(input.facts.map((fact) => [fact.factId, fact]));
  const photosById = new Map(input.photos.map((photo) => [photo.photoId, photo]));
  const latest = new Map<string, Answer>();
  for (const answer of input.answers) {
    const before = latest.get(answerKey(answer));
    if (!before || answer.version > before.version) latest.set(answerKey(answer), answer);
  }
  const note = (text: string | null | undefined) => (text ? { note: text } : {});

  // A photo sorted into a slot that the show/hide rules hide would vanish from the consultant's view. It is
  // listed as unsorted instead, unless a visible slot shows it too.
  const hiddenPhotoIds = new Set<string>();
  const shownPhotoIds = new Set<string>();

  const items: Record<string, OutputItem> = {};
  for (const item of input.flat.items) {
    const answer = latest.get(item.itemId);

    if (item.type === "Image") {
      const parts: Record<string, OutputImagePart> = {};
      for (const slot of input.flat.slots.filter((candidate) => candidate.itemId === item.itemId)) {
        const slotAnswer = latest.get(slotId(item.itemId, slot.partId));
        const isHidden = slotAnswer?.status === "hidden";
        if (slotAnswer?.type === "Image") for (const photoId of slotAnswer.value.photoIds) (isHidden ? hiddenPhotoIds : shownPhotoIds).add(photoId);
        parts[slot.partId] =
          slotAnswer?.type === "Image"
            ? { title: slot.title, status: slotAnswer.status, photoIds: isHidden ? [] : slotAnswer.value.photoIds, source: slotAnswer.source, ...note(slotAnswer.note) }
            : { title: slot.title, status: "missing", photoIds: [], source: "ai" };
      }
      items[item.itemId] = { type: "Image", title: item.title, parts };
    } else if (item.type === "Signature") {
      items[item.itemId] = { type: "Signature", title: item.title, status: answer?.status === "hidden" ? "hidden" : "needs_human", ...note(answer?.note) };
    } else if (item.type === "Radio" || item.type === "Checkbox" || item.type === "Freetext") {
      const typed = answer && answer.type === item.type ? answer : null;
      const alternatives = typed && "alternatives" in typed ? typed.alternatives : undefined;
      items[item.itemId] = {
        type: item.type,
        title: item.title,
        status: typed?.status ?? "missing",
        value: typed?.value ?? null,
        confidence: typed?.confidence ?? 0,
        source: typed?.source ?? "ai",
        evidence: evidenceFor(typed?.evidenceFactIds ?? [], factsById),
        ...note(typed?.note),
        ...(alternatives?.length ? { alternatives: alternatives.map((alternative) => ({ value: alternative.value, evidence: evidenceFor(alternative.evidenceFactIds, factsById) })) } : {}),
      } as OutputItem;
    }
  }

  const keyFactConflicts: KeyFactConflict[] = keyConflicts(input.facts, input.photos).map((conflict) => {
    const facts = conflict.sides.flatMap((side) => side.facts);
    return {
      key: conflict.key,
      preferredValue: conflict.sides[0]!.values.map((value) => readableValue(conflict.key, value)).join(" and "),
      note: conflictNote(conflict, photosById),
      evidence: evidenceFor(facts.map((fact) => fact.factId), factsById),
      evidenceFactIds: facts.map((fact) => fact.factId),
    };
  });

  return {
    visitId: input.visitId,
    runId: input.runId,
    generatedAt: new Date().toISOString(),
    items,
    flags: input.flags,
    ...(keyFactConflicts.length > 0 ? { keyFactConflicts } : {}),
    unsortedPhotoIds: [...new Set([...input.matching.unsortedPhotoIds, ...[...hiddenPhotoIds].filter((photoId) => !shownPhotoIds.has(photoId) && photosById.has(photoId))])],
    photos: input.photos.map((photo) => ({ photoId: photo.photoId, fileName: photo.fileName ?? photo.photoId, ...(photo.quality ? { usable: photo.quality.usable } : {}) })),
  };
}
