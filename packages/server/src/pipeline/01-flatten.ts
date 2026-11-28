/**
 * Step 1: flatten the checklist. Code only.
 * Walk blocks, segments and items. Keep ids, type, title, description, parts, `required` and the chain of
 * conditionalAction rules (block, segment, item). Drop nothing, but mark Title, Description, Signature and
 * the layout items as not fillable. Output one flat item per item and one photo slot per Image part.
 */
import type { Checklist, FlatChecklist } from "@onsite/shared";
import { NotImplementedError } from "../errors";

export function flattenChecklist(_checklist: Checklist): FlatChecklist {
  throw new NotImplementedError("pipeline/01-flatten");
}
