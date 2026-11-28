/**
 * Step 6: cross-check sources. Code, plus Gemini for unclear cases.
 * For each item, compare the photo facts and transcript facts behind it. If they disagree the status becomes
 * conflict, both pieces of evidence are kept, and the photo value is pre-selected unless the photo is poor or
 * the spoken value was measured by the consultant. The keys in CROSS_CHECK_KEYS are always compared, even
 * when no item asks. Web facts can confirm or contradict but never fill an item on their own.
 * The final status of every answer comes from decideStatus in status.ts.
 */
import type { Answer, Fact, FlatChecklist, PhotoRecord } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { CrossCheckResult, DraftAnswer, RunContext, SlotMatching } from "./types";

export async function crossCheck(
  _ctx: RunContext,
  _input: { flat: FlatChecklist; drafts: DraftAnswer[]; facts: Fact[]; photos: PhotoRecord[]; matching: SlotMatching; existingAnswers: Answer[] },
): Promise<CrossCheckResult> {
  throw new NotImplementedError("pipeline/06-cross-check");
}
