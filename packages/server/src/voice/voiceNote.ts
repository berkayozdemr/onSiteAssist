/**
 * Consultant voice notes: the consultant taps a flagged item and speaks the fix instead of typing.
 * Owner: partners thread. See architecture section 4, "Hands-free with voice (Gradium)".
 *
 * Audio in, Gradium speech to text, then the same path as an SMS reply (outreach/textFacts.ts): the text is
 * stored as a transcript segment with origin "voice_note" and turned into facts whose source reads
 * "consultant voice note". A value the consultant measured is marked "measured", which step 6 trusts over a
 * homeowner's guess.
 */
import type { VoiceNoteReply } from "@onsite/shared";
import { HttpError } from "../errors";
import { findItem } from "../outreach/checklistLookup";
import { recordTextEvidence, type Deps } from "../outreach/textFacts";
import { GradiumError, speechInputType, type Audio } from "../partners/gradium";

const MAX_AUDIO_BYTES = 20 * 1024 * 1024;

export async function handleVoiceNote(deps: Deps, input: { visitId: string; itemId?: string; audio: Audio }): Promise<VoiceNoteReply> {
  const { store, gradium } = deps.partners;
  const visit = await store.getVisit(input.visitId);
  if (!visit) throw new HttpError(404, "Visit not found.");
  if (!speechInputType(input.audio.mimeType)) throw new HttpError(415, `Cannot read ${input.audio.mimeType}. Record the note as WAV or Ogg Opus.`);
  if (input.audio.data.length === 0) throw new HttpError(400, "The recording is empty.");
  if (input.audio.data.length > MAX_AUDIO_BYTES) throw new HttpError(413, "The recording is too long. The limit is 20 MB.");

  let text: string;
  try {
    text = (await gradium.speechToText(input.audio)).text;
  } catch (error) {
    if (error instanceof GradiumError) throw new HttpError(502, error.message);
    throw error;
  }
  if (!text) throw new HttpError(422, "No speech was heard in the recording.");

  const target = input.itemId ? findItem(visit.checklistJson, input.itemId, null) : null;
  const evidence = await recordTextEvidence(deps, {
    visitId: input.visitId,
    text,
    origin: "voice_note",
    context: target ? { itemTitle: target.title, itemDescription: target.description, options: target.options } : undefined,
  });
  return { text, ...evidence };
}
