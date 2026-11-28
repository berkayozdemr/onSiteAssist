/** Helpers that join the checklist template with the output, for rendering by block and segment. */
import type { Checklist, ChecklistItem, Evidence, ImagePart, ItemStatus, Output, OutputItem, StatusCounts } from "@onsite/shared";

export type SegmentView = {
  key: string;
  name: string;
  items: ChecklistItem[];
};

export type BlockView = {
  key: string;
  /** Block names repeat in Reonic's checklists, so the tab label adds the segment name when there is only one. */
  label: string;
  name: string;
  segments: SegmentView[];
};

export function blocksOf(checklist: Checklist): BlockView[] {
  return checklist.blocks.map((block, blockIndex) => ({
    key: `b${blockIndex}`,
    name: block.name,
    label: block.segments.length === 1 && block.segments[0] ? `${shortName(block.name)} · ${block.segments[0].name}` : block.name,
    segments: block.segments.map((segment, segmentIndex) => ({ key: `b${blockIndex}.s${segmentIndex}`, name: segment.name, items: segment.items })),
  }));
}

/** "Step 1 - Grid operator registration" becomes "Step 1". */
function shortName(name: string): string {
  return name.split(" - ")[0] ?? name;
}

export const ATTENTION: readonly ItemStatus[] = ["conflict", "missing", "needs_human"];

/** The statuses an item shows: one for most items, one per slot for Image items. */
export function statusesOf(item: OutputItem | undefined): ItemStatus[] {
  if (!item) return [];
  return item.type === "Image" ? Object.values(item.parts).map((part) => part.status) : [item.status];
}

export function emptyCounts(): StatusCounts {
  return { filled: 0, needs_human: 0, missing: 0, conflict: 0, hidden: 0 };
}

export function countItems(items: ChecklistItem[], output: Output): StatusCounts {
  const counts = emptyCounts();
  for (const item of items) for (const status of statusesOf(output.items[item.id])) counts[status] += 1;
  return counts;
}

export function countOutput(output: Output): StatusCounts {
  const counts = emptyCounts();
  for (const item of Object.values(output.items)) for (const status of statusesOf(item)) counts[status] += 1;
  return counts;
}

export type Filter = "all" | "attention" | ItemStatus;

export function matchesFilter(item: ChecklistItem, output: Output | null, filter: Filter): boolean {
  if (filter === "all") return true;
  const statuses = statusesOf(output?.items[item.id]);
  if (filter === "attention") return statuses.some((status) => ATTENTION.includes(status));
  return statuses.includes(filter);
}

export type FixTarget = { itemId: string; partId: string; title: string; status: ItemStatus };

/**
 * The photo slots a flagged item can be fixed with: the slots of the same segment, with slots that already
 * hold one of the item's evidence photos first. For an Image item these are its own slots.
 */
export function fixTargets(item: ChecklistItem, segment: SegmentView, output: Output): FixTarget[] {
  const slotsOf = (candidate: ChecklistItem): FixTarget[] => {
    const out = output.items[candidate.id];
    if (candidate.type !== "Image" || out?.type !== "Image") return [];
    return candidate.parts.map((part: ImagePart) => ({ itemId: candidate.id, partId: part.id, title: part.title, status: out.parts[part.id]?.status ?? "missing" }));
  };
  if (item.type === "Image") return slotsOf(item);

  const out = output.items[item.id];
  const evidencePhotos = new Set(out && "evidence" in out ? out.evidence.flatMap((entry) => (entry.type === "photo" ? [entry.photoId] : [])) : []);
  const targets = segment.items.flatMap(slotsOf);
  const holdsEvidence = (target: FixTarget) => {
    const slot = output.items[target.itemId];
    return slot?.type === "Image" && (slot.parts[target.partId]?.photoIds.some((id) => evidencePhotos.has(id)) ?? false);
  };
  // A slot that is already fine and has nothing to do with this item would not fix anything.
  return targets.filter((target) => target.status !== "filled" || holdsEvidence(target)).sort((a, b) => Number(holdsEvidence(b)) - Number(holdsEvidence(a)));
}

/** A short label for where a side of a conflict comes from, for example "Photo" or "Homeowner said". */
export function sourceLabel(evidence: Evidence[]): string {
  const kinds = new Set<string>();
  for (const entry of evidence) {
    if (entry.type === "photo") kinds.add("Photo");
    else if (entry.type === "web") kinds.add("Web source");
    else if (entry.type === "measurement") kinds.add(entry.method === "manual" ? "Entered on site" : entry.method === "roof_data" ? "Roof data" : "Measured in a photo");
    else kinds.add(entry.speakerRole === "consultant" ? "Consultant said" : entry.speakerRole === "homeowner" ? "Homeowner said" : "Said in the talk");
  }
  return kinds.size ? [...kinds].join(" + ") : "No evidence";
}
