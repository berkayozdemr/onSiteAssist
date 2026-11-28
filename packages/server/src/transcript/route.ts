/**
 * POST /api/visits/:id/transcript: attach the meeting transcript in Reonic's format.
 * The segments are stored as they come, with speakerRole "unknown". Step 4 works out the roles during the run.
 * A visit has one meeting transcript. Voice notes and SMS replies are appended later by their own routes.
 */
import { TranscriptSchema, type Transcript, type TranscriptSegment } from "@onsite/shared";
import type { Handler } from "hono";
import type { Partners } from "../partners";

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

    const existing = await store.listSegments(visitId);
    if (existing.some((segment) => segment.origin === "meeting")) {
      return c.json({ error: "conflict", message: "This visit already has a transcript. Segment numbers never change, so it cannot be replaced." }, 409);
    }
    // Voice notes may already be there. The meeting goes after them, so no stored index changes.
    const startIndex = existing.reduce((max, segment) => Math.max(max, segment.segmentIndex + 1), 0);
    const segments = meetingSegments(visitId, body.data, startIndex);
    if (segments.length === 0) return c.json({ error: "bad_request", message: "The transcript has no segments with text." }, 400);

    await store.insert("transcript_segments", segments);
    return c.json({ visitId, segmentCount: segments.length, speakers: [...new Set(segments.map((segment) => segment.speaker))] }, 201);
  };
}
