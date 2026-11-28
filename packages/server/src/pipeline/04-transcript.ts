/**
 * Step 4: understand the transcript. One Gemini text call (strong model) over all numbered segments.
 * It first decides who is the consultant and who is the homeowner, then extracts facts, each with segment
 * index, exact quote, who said it and how sure it is (measured, stated, guessed). When a statement changes
 * during the talk, the later fact sets `supersedes` to the earlier one.
 * Code then checks that every quote really appears in the cited segment and drops facts that fail.
 * Voice notes and SMS replies run through the same step for just their new segments.
 */
import type { TranscriptSegment } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { RunContext, TranscriptUnderstanding } from "./types";

export async function understandTranscript(_ctx: RunContext, _segments: TranscriptSegment[]): Promise<TranscriptUnderstanding> {
  throw new NotImplementedError("pipeline/04-transcript");
}
