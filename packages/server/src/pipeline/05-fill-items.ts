/**
 * Step 5: fill items in checklist order. One Gemini text call per segment (strong model).
 * Before each segment, evaluate the show/hide rules against the answers so far and skip hidden items.
 * For each item the reply holds a part id (Radio), part ids (Checkbox) or text (Freetext), plus the ids of
 * the facts it used and a confidence. Code rejects any part id or fact id that does not exist.
 * This step only reads facts. It never sees a raw photo or raw transcript text.
 */
import type { Answer, Fact, FlatChecklist } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { DraftAnswer, RunContext, SlotMatching } from "./types";

export async function fillItems(
  _ctx: RunContext,
  _input: {
    flat: FlatChecklist;
    /** Current facts only: facts superseded by a later one are already removed. */
    facts: Fact[];
    matching: SlotMatching;
    /** Latest answers so far. Human answers are kept as they are and count for show/hide. */
    existingAnswers: Answer[];
    /** Limit a partial run to these segments. Absent means all. */
    segmentKeys?: string[];
  },
): Promise<DraftAnswer[]> {
  throw new NotImplementedError("pipeline/05-fill-items");
}
