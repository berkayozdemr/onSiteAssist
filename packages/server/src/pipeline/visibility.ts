/**
 * Show/hide logic for conditionalAction rules. Code only. Used by step 5, by step 6 and after a human edit.
 *
 * From checklist.types.ts: "show" means hidden unless the condition holds, "hide" means hidden while it
 * holds. The condition holds when the referenced part's filled state equals `filled`. A Checkbox or Radio
 * part is filled when checked, an Image part when it has an upload. The parts of a hidden item count as not
 * filled. A hidden block hides its segments and items, a hidden segment its items.
 */
import type { Answer, ConditionalAction, FlatChecklist, FlatItem } from "@onsite/shared";

/** Tells whether a part is currently filled. Built from the latest answers. */
export type PartFilledLookup = (itemId: string, partId: string) => boolean;

/** Builds the lookup from the latest answers. Parts of hidden items count as not filled. */
export function partFilledLookup(answers: Answer[]): PartFilledLookup {
  const filled = new Set<string>();
  for (const answer of answers) {
    if (answer.status === "hidden") continue;
    if (answer.type === "Radio" && answer.value) filled.add(`${answer.itemId}:${answer.value.partId}`);
    if (answer.type === "Checkbox" && answer.value) for (const partId of answer.value.partIds) filled.add(`${answer.itemId}:${partId}`);
    if (answer.type === "Image" && answer.value.photoIds.length > 0) filled.add(`${answer.itemId}:${answer.partId}`);
  }
  return (itemId, partId) => filled.has(`${itemId}:${partId}`);
}

/** True when this single rule lets the element through. */
export function ruleAllows(rule: ConditionalAction, isFilled: PartFilledLookup): boolean {
  const holds = isFilled(rule.condition.itemId, rule.condition.partId) === rule.condition.filled;
  return rule.action === "show" ? holds : !holds;
}

/** True when every rule in the item's chain (block, segment, item) lets it through. */
export function isItemVisible(item: FlatItem, isFilled: PartFilledLookup): boolean {
  return item.conditions.every((rule) => ruleAllows(rule, isFilled));
}

/**
 * The hidden items for any "is this part filled" source, evaluated in checklist order. A rule may only point
 * at an earlier item, so by the time an item is checked we already know whether the item it depends on is
 * hidden, and a hidden item's parts count as not filled. That makes hiding cascade.
 */
export function hiddenItemIdsFrom(flat: FlatChecklist, rawIsFilled: PartFilledLookup): Set<string> {
  const hidden = new Set<string>();
  const isFilled: PartFilledLookup = (itemId, partId) => !hidden.has(itemId) && rawIsFilled(itemId, partId);
  for (const item of flat.items) if (!isItemVisible(item, isFilled)) hidden.add(item.itemId);
  return hidden;
}

/** The ids of all items that are hidden right now, evaluated in checklist order. */
export function hiddenItemIds(flat: FlatChecklist, answers: Answer[]): Set<string> {
  // The stored status is ignored on purpose: an item hidden in an earlier run may be visible again now.
  const visibleAgain = answers.map((answer) => (answer.status === "hidden" ? { ...answer, status: "filled" as const } : answer));
  return hiddenItemIdsFrom(flat, partFilledLookup(visibleAgain));
}
