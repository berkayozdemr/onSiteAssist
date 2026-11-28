/**
 * The live "still missing" coach, server side. See packages/shared/liveApi.ts.
 *
 * One piece of the talk (about 20 seconds of audio) comes in, Gradium turns it into text, and the text is
 * stored as a meeting segment. A partial run with the "new text" trigger then does the rest with the normal
 * pipeline: step 4 reads just the new segments, step 5 fills the checklist segments the new facts touch, and
 * steps 6 to 8 follow. Nothing here fills an item itself, so a live visit and an uploaded transcript end up
 * with the same answers and the same evidence.
 *
 * Only one run per visit can go at a time. A piece that arrives while a run is busy is stored and its segment
 * number goes back to the phone as "pending". The phone sends the pending numbers with its next call, so the
 * server keeps nothing in memory between requests.
 */
import { LIVE_SPEAKER, type LiveAudioReply, type TranscriptSegment } from "@onsite/shared";
import { HttpError } from "../errors";
import { log } from "../log";
import type { Deps } from "../outreach/textFacts";
import { GradiumError, speechInputType, type Audio } from "../partners/gradium";
import { nextSegmentIndex } from "../pipeline/04-transcript";
import { RunInProgressError, startRun } from "../pipeline/run";

/** A piece is about 20 seconds: 16 kHz mono WAV is under 1 MB. The limit leaves room for a slower cut. */
const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
const MAX_PENDING = 200;

export type LiveAudioInput = { visitId: string; audio?: Audio; pending?: number[]; offsetSeconds?: number | null };

export async function handleLiveAudio(deps: Deps, input: LiveAudioInput): Promise<LiveAudioReply> {
  const { store, gradium } = deps.partners;
  if (!(await store.getVisit(input.visitId))) throw new HttpError(404, "Visit not found.");

  let text = "";
  if (input.audio) {
    if (!speechInputType(input.audio.mimeType)) throw new HttpError(415, `Cannot read ${input.audio.mimeType}. Record as WAV or Ogg Opus.`);
    if (input.audio.data.length === 0) throw new HttpError(400, "The recording is empty.");
    if (input.audio.data.length > MAX_AUDIO_BYTES) throw new HttpError(413, "This piece of the recording is too long. The limit is 8 MB.");
    try {
      text = (await gradium.speechToText(input.audio)).text.trim();
    } catch (error) {
      if (error instanceof GradiumError) throw new HttpError(502, error.message);
      throw error;
    }
  }

  let segments = await store.listSegments(input.visitId);
  let segmentIndex: number | null = null;
  if (text) {
    const segment: TranscriptSegment = {
      visitId: input.visitId,
      segmentIndex: nextSegmentIndex(segments),
      speaker: LIVE_SPEAKER,
      speakerRole: "unknown",
      text,
      timeSeconds: input.offsetSeconds ?? null,
      origin: "meeting",
    };
    await store.insert("transcript_segments", [segment]);
    segments = [...segments, segment];
    segmentIndex = segment.segmentIndex;
  }

  // Only live segments of this visit that no fact rests on yet can be waiting. Anything else in the list is ignored.
  const live = new Set(segments.filter((segment) => segment.origin === "meeting" && segment.speaker === LIVE_SPEAKER).map((segment) => segment.segmentIndex));
  const read = new Set((await store.listFacts(input.visitId)).flatMap((fact) => (fact.source.type === "transcript" ? [fact.source.segmentIndex] : [])));
  const waiting = [...new Set([...(input.pending ?? []).slice(0, MAX_PENDING), ...(segmentIndex === null ? [] : [segmentIndex])])]
    .filter((index) => live.has(index) && !read.has(index))
    .sort((a, b) => a - b);
  if (waiting.length === 0) return { text, segmentIndex, runId: null, pending: [] };

  try {
    const run = startRun(deps, { scope: "partial", visitId: input.visitId, trigger: { type: "new_text", segmentIndexes: waiting } });
    log.info(`Live recording: ${waiting.length} new segment(s) go into the checklist`, { event: "live_audio_run", visitId: input.visitId, runId: run.runId, segments: waiting.length });
    return { text, segmentIndex, runId: run.runId, pending: [] };
  } catch (error) {
    if (error instanceof RunInProgressError) return { text, segmentIndex, runId: null, pending: waiting };
    throw error;
  }
}

/** "3,4,7" as segment numbers. Anything that is not a whole number from 0 up is dropped. */
export function parsePending(raw: unknown): number[] {
  if (typeof raw !== "string") return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^\d{1,9}$/.test(part))
    .map(Number);
}
