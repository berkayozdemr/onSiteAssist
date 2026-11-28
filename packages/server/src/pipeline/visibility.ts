/**
 * Show/hide logic for conditionalAction rules. Code only. Used by step 5, by step 6 and after a human edit.
 *
 * From checklist.types.ts: "show" means hidden unless the condition holds, "hide" means hidden while it
 * holds. The condition holds when the referenced part's filled state equals `filled`. A Checkbox or Radio
 * part is filled when checked, an Image part when it has an upload. The parts of a hidden item count as not
 * filled. A hidden block hides its segments and items, a hidden segment its items.
 */
import type { Answer, ConditionalAction, FlatChecklist, FlatItem } from "@onsite/shared";
import { NotImplementedError } from "../errors";

/** Tells whether a part is currently filled. Built from the latest answers. */
export type PartFilledLookup = (itemId: string, partId: string) => boolean;

/** Builds the lookup from the latest answers. Parts of hidden items count as not filled. */
export function partFilledLookup(_answers: Answer[]): PartFilledLookup {
  throw new NotImplementedError("pipeline/visibility.partFilledLookup");
}

/** True when this single rule lets the element through. */
export function ruleAllows(_rule: ConditionalAction, _isFilled: PartFilledLookup): boolean {
  throw new NotImplementedError("pipeline/visibility.ruleAllows");
}

/** True when every rule in the item's chain (block, segment, item) lets it through. */
export function isItemVisible(_item: FlatItem, _isFilled: PartFilledLookup): boolean {
  throw new NotImplementedError("pipeline/visibility.isItemVisible");
}

/** The ids of all items that are hidden right now, evaluated in checklist order. */
export function hiddenItemIds(_flat: FlatChecklist, _answers: Answer[]): Set<string> {
  throw new NotImplementedError("pipeline/visibility.hiddenItemIds");
}
