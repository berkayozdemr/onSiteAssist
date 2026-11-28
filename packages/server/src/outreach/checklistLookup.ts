/** Finds one item (and one of its photo slots) in a visit's checklist JSON, by Reonic id. */
import type { Checklist, ChecklistItem, ImagePart } from "@onsite/shared";

export type ItemTarget = {
  item: ChecklistItem;
  title: string;
  description: string;
  /** The photo slot, when the item is an Image item and partId names one of its parts. */
  slot: ImagePart | null;
  /** Option texts of a Radio or Checkbox item. */
  options: string[];
};

export function findItem(checklistJson: string, itemId: string, partId: string | null): ItemTarget | null {
  let checklist: Checklist;
  try {
    checklist = JSON.parse(checklistJson) as Checklist;
  } catch {
    return null;
  }
  for (const block of checklist.blocks ?? []) {
    for (const segment of block.segments ?? []) {
      for (const item of segment.items ?? []) {
        if (item.id !== itemId) continue;
        const slot = item.type === "Image" && partId ? (item.parts.find((part) => part.id === partId) ?? null) : null;
        return {
          item,
          title: "title" in item ? item.title : "",
          description: "description" in item ? item.description : "",
          slot,
          options: item.type === "Radio" || item.type === "Checkbox" ? item.parts.map((part) => part.text) : [],
        };
      }
    }
  }
  return null;
}
