/** Reads a checklist: the answerable items in display order, and which of them a show/hide rule hides. */
import type { Checklist, ChecklistItem, ConditionalAction } from "./types.ts";

export const ANSWERABLE = new Set(["Radio", "Checkbox", "Freetext", "Image", "Signature"]);

export type FlatItem = {
  item: ChecklistItem;
  blockIndex: number;
  blockName: string;
  segmentIndex: number;
  segmentName: string;
  /** Rules that apply to the item, outermost first: block, segment, item. */
  rules: ConditionalAction[];
};

export function flatten(checklist: Checklist): FlatItem[] {
  const out: FlatItem[] = [];
  checklist.blocks.forEach((block, blockIndex) => {
    block.segments.forEach((segment, segmentIndex) => {
      for (const item of segment.items) {
        const rules = [block.conditionalAction, segment.conditionalAction, item.conditionalAction].filter(
          (r): r is ConditionalAction => Boolean(r),
        );
        out.push({ item, blockIndex, blockName: block.name, segmentIndex, segmentName: segment.name, rules });
      }
    });
  });
  return out;
}

/**
 * Evaluates every show/hide rule in checklist order.
 * `filledParts` holds the ids of the checked Radio and Checkbox parts (and Image parts with an upload).
 * The parts of a hidden item count as not filled, as checklist.types.ts specifies.
 */
export function visibility(checklist: Checklist, filledParts: Set<string>): Map<string, boolean> {
  const visible = new Map<string, boolean>();
  const partOwner = new Map<string, string>();
  for (const { item } of flatten(checklist)) for (const part of item.parts ?? []) partOwner.set(part.id, item.id);

  const holds = (rule: ConditionalAction | undefined): boolean => {
    if (!rule) return true;
    const { itemId, partId, filled } = rule.condition;
    const isFilled = (visible.get(itemId) ?? false) && filledParts.has(partId);
    const conditionHolds = isFilled === filled;
    return rule.action === "show" ? conditionHolds : !conditionHolds;
  };

  for (const block of checklist.blocks) {
    const blockVisible = holds(block.conditionalAction);
    for (const segment of block.segments) {
      const segmentVisible = blockVisible && holds(segment.conditionalAction);
      for (const item of segment.items) visible.set(item.id, segmentVisible && holds(item.conditionalAction));
    }
  }
  return visible;
}

/** Structural problems in the rules themselves: unknown ids, or a rule that points forward. */
export function ruleProblems(checklist: Checklist): string[] {
  const problems: string[] = [];
  const flat = flatten(checklist);
  const position = new Map(flat.map((f, index) => [f.item.id, index]));
  const byId = new Map(flat.map((f) => [f.item.id, f]));
  const check = (rule: ConditionalAction | undefined, where: string, firstIndex: number) => {
    if (!rule) return;
    const target = byId.get(rule.condition.itemId);
    if (!target) return void problems.push(`${where}: rule points at unknown item ${rule.condition.itemId}`);
    if (!(target.item.parts ?? []).some((p) => p.id === rule.condition.partId))
      problems.push(`${where}: rule points at unknown part ${rule.condition.partId}`);
    if ((position.get(target.item.id) ?? Infinity) >= firstIndex)
      problems.push(`${where}: rule points at "${target.item.title}", which does not come earlier in the checklist`);
  };
  for (const block of checklist.blocks) {
    const first = block.segments[0]?.items[0];
    check(block.conditionalAction, `block "${block.name}"`, first ? (position.get(first.id) ?? 0) : 0);
    for (const segment of block.segments) {
      const firstItem = segment.items[0];
      check(segment.conditionalAction, `segment "${segment.name}"`, firstItem ? (position.get(firstItem.id) ?? 0) : 0);
      for (const item of segment.items) check(item.conditionalAction, `item "${item.title}"`, position.get(item.id) ?? 0);
    }
  }
  return problems;
}
