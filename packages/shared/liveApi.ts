/**
 * The live "still missing" coach: while the visit is going on, the phone records the talk in short pieces,
 * the server writes each piece into the checklist, and the app shows the open items that matter most.
 *
 *   POST /api/visits/:id/live-audio    multipart: optional field "audio" (WAV or Ogg Opus, one piece of the
 *                                      talk), optional field "pending" (segment numbers, comma separated,
 *                                      that an earlier call stored but could not start a run for) and
 *                                      optional field "offsetSeconds". LiveAudioReply out.
 */
import { z } from "zod";
import { RunIdSchema } from "./schemas";

/** The speaker label of every segment the live recording stores. One microphone hears both people. */
export const LIVE_SPEAKER = "Live recording";

export const LiveAudioReplySchema = z.object({
  /** What was heard in this piece. Empty when it held no speech or no audio was sent. */
  text: z.string(),
  /** The transcript segment the piece was stored as. Null when nothing was heard. */
  segmentIndex: z.number().int().min(0).nullable(),
  /** The partial run that writes the new text into the checklist. Null when none was started. */
  runId: RunIdSchema.nullable(),
  /**
   * Segments that are stored but not in the checklist yet, because a run was already going. Send them along
   * with the next call. Empty when a run was started.
   */
  pending: z.array(z.number().int().min(0)),
});
export type LiveAudioReply = z.infer<typeof LiveAudioReplySchema>;
