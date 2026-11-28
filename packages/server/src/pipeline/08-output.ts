/**
 * Step 8: build the output JSON. Code only.
 * Turns the latest answers, flags and facts into the Output contract from @onsite/shared: every answerable
 * item keyed by item id, evidence made readable from facts, flags, unsorted photos and the photo list.
 * Writing rows to ClickHouse happens in run.ts, so this function stays pure and easy to test.
 */
import type { Answer, Fact, Flag, FlatChecklist, Output, PhotoRecord } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { SlotMatching } from "./types";

export function buildOutput(_input: {
  visitId: string;
  runId: string | null;
  flat: FlatChecklist;
  answers: Answer[];
  flags: Flag[];
  facts: Fact[];
  photos: PhotoRecord[];
  matching: SlotMatching;
}): Output {
  throw new NotImplementedError("pipeline/08-output");
}
