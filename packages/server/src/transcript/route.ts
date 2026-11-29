/**
 * POST /api/visits/:id/transcript: attach the meeting transcript in Reonic's format.
 * The segments are stored as they come, with speakerRole "unknown". Step 4 works out the roles during the run.
 * A visit has one meeting transcript. Voice notes and SMS replies are appended later by their own routes.
 */
import { TranscriptSchema, type Transcript, type TranscriptSegment } from "@onsite/shared";
import type { Handler } from "hono";
import type { Partners } from "../partners";
import { LockBusyError, withLock } from "../partners/locks";

/**
 * Whoever adds segments to a visit holds this lock while reading the segments that are there and writing the new
 * ones (partners/locks.ts). So two writers never get the same segment numbers, and of two meeting transcripts
 * sent at the same instant the second one finds the first and is turned down.
 */
export const segmentsLock = <T>(partners: Pick<Partners, "locks">, visitId: string, work: () => Promise<T>): Promise<T> =>
  withLock(partners.locks, `segments/${visitId}`, { ttlMs: 60_000, waitMs: 20_000 }, work);

/** Reonic's transcript as stored segments, numbered from `startIndex`. Segments without text are left out. */
export function meetingSegments(visitId: string, transcript: Transcript, startIndex = 0): TranscriptSegment[] {
  return transcript.segments
    .filter((segment) => segment.text.trim().length > 0)
    .map((segment, offset) => ({
      visitId,
      segmentIndex: startIndex + offset,
      speaker: segment.speaker.trim(),
      speakerRole: "unknown" as const,
      text: segment.text.trim(),
      timeSeconds: segment.timeSeconds,
      origin: "meeting" as const,
    }));
}

export function postTranscript(deps: { partners: Partners }): Handler {
  return async (c) => {
    const visitId = c.req.param("id") ?? "";
    const body = TranscriptSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return c.json({ error: "bad_request", message: "The body must be a transcript in Reonic's format: { meetingName?, segments: [{ timeSeconds, speaker, text }] }." }, 400);
    }

    const { store } = deps.partners;
    if (!(await store.getVisit(visitId))) return c.json({ error: "not_found", message: "No such visit." }, 404);

    if (meetingSegments(visitId, body.data).length === 0) return c.json({ error: "bad_request", message: "The transcript has no segments with text." }, 400);

    // The check "no transcript yet" and the write are one step: nobody else adds segments in between.
    let segments: TranscriptSegment[] | null;
    try {
      segments = await segmentsLock(deps.partners, visitId, async () => {
        const existing = await store.listSegments(visitId);
        if (existing.some((segment) => segment.origin === "meeting")) return null;
        // Voice notes may already be there. The meeting goes after them, so no stored index changes.
        const startIndex = existing.reduce((max, segment) => Math.max(max, segment.segmentIndex + 1), 0);
        const fresh = meetingSegments(visitId, body.data, startIndex);
        await store.insert("transcript_segments", fresh);
        return fresh;
      });
    } catch (error) {
      if (error instanceof LockBusyError) return c.json({ error: "conflict", message: "Something else is being added to this visit right now. Try again in a moment." }, 409);
      throw error;
    }
    if (!segments) {
      return c.json({ error: "conflict", message: "This visit already has a transcript. Segment numbers never change, so it cannot be replaced." }, 409);
    }
    return c.json({ visitId, segmentCount: segments.length, speakers: [...new Set(segments.map((segment) => segment.speaker))] }, 201);
  };
}
