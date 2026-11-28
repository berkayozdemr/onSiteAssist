/**
 * The guide's ranking: which open items matter most right now. Pure code over the checklist template and
 * the current output, so the list follows every checklist update without asking the server.
 *
 * Order, most important first:
 *   1. required before optional, because a missing required item is what forces a second visit;
 *   2. a conflict before a missing answer before an answer that only needs a look, because the person who
 *      can settle a conflict is standing next to the consultant only now;
 *   3. the order of the checklist.
 * Hidden items, filled items, signatures (given at the end, on the device) and display items never show.
 */
import type { Checklist, ChecklistItem, ItemStatus, Output } from "@onsite/shared";

export type CoachItem = {
  /** "<itemId>" or "<itemId>:<partId>" for a photo slot. */
  key: string;
  itemId: string;
  /** Set for a photo slot. */
  partId?: string;
  /** photo: take a picture. ask: get an answer. settle: two sources disagree. confirm: an unsure answer. */
  kind: "photo" | "ask" | "settle" | "confirm";
  /** What to get: the slot title for a photo, the item title otherwise. */
  title: string;
  /** Where it belongs: the segment, and for a photo slot the item it is part of. */
  where: string;
  required: boolean;
  status: Exclude<ItemStatus, "filled" | "hidden">;
};

const STATUS_WEIGHT: Record<CoachItem["status"], number> = { conflict: 3, missing: 2, needs_human: 1 };

const isOpen = (status: ItemStatus): status is CoachItem["status"] => status !== "filled" && status !== "hidden";

function entriesOf(item: ChecklistItem, segmentName: string, output: Output | null, mustHaves: Record<string, boolean>): CoachItem[] {
  const out = output?.items[item.id];
  if (item.type === "Image") {
    return item.parts.flatMap((part) => {
      const status = (out?.type === "Image" ? out.parts[part.id]?.status : undefined) ?? "missing";
      if (!isOpen(status)) return [];
      return [{ key: `${item.id}:${part.id}`, itemId: item.id, partId: part.id, kind: "photo" as const, title: part.title, where: `${segmentName} · ${item.title}`, required: mustHaves[`${item.id}:${part.id}`] ?? part.required, status }];
    });
  }
  if (item.type !== "Radio" && item.type !== "Checkbox" && item.type !== "Freetext") return [];
  const status = (out && out.type !== "Image" ? out.status : undefined) ?? "missing";
  if (!isOpen(status)) return [];
  const required = mustHaves[item.id] ?? (item.type === "Checkbox" ? item.parts.some((part) => part.required) : item.required);
  const kind = status === "conflict" ? ("settle" as const) : status === "needs_human" ? ("confirm" as const) : ("ask" as const);
  return [{ key: item.id, itemId: item.id, kind, title: item.title, where: segmentName, required, status }];
}

/**
 * Every open item and photo slot, most important first. Before the first run everything counts as missing.
 * `mustHaves` are the items an admin made a must-have, or took off the list (Admin page).
 */
export function openItems(checklist: Checklist, output: Output | null, mustHaves: Record<string, boolean> = {}): CoachItem[] {
  const all = checklist.blocks.flatMap((block) => block.segments.flatMap((segment) => segment.items.flatMap((item) => entriesOf(item, segment.name, output, mustHaves))));
  const score = (entry: CoachItem) => (entry.required ? 10 : 0) + STATUS_WEIGHT[entry.status];
  // Array.sort is stable, so equal scores keep the order of the checklist.
  return all.sort((a, b) => score(b) - score(a));
}

/** The keys in `before` that are filled now. The guide shows them for a moment as "got it". */
export function justFilled(before: CoachItem[], output: Output | null): CoachItem[] {
  if (!output) return [];
  return before.filter((entry) => {
    const out = output.items[entry.itemId];
    if (!out) return false;
    if (entry.partId) return out.type === "Image" && out.parts[entry.partId]?.status === "filled";
    return out.type !== "Image" && out.status === "filled";
  });
}

export const COACH_VERB: Record<CoachItem["kind"], string> = { photo: "Photo", ask: "Ask", settle: "Settle", confirm: "Confirm" };
