/**
 * Consultant voice notes: the consultant taps a flagged item and speaks the fix instead of typing.
 * Owner: partners thread. See architecture section 4, "Hands-free with voice (Gradium)".
 *
 * Audio in, Gradium speech to text, then the same path as an SMS reply (outreach/textFacts.ts): the text is
 * stored as a transcript segment with origin "voice_note" and turned into facts whose source reads
 * "consultant voice note". A value the consultant measured is marked "measured", which step 6 trusts over a
 * homeowner's guess.
 *
 * A note spoken on one item also answers that item directly (spokenAnswer.ts): the option is selected or the
 * text is set as a human answer. Facts alone cannot do that for every item, because many items have no fact
 * key of their own.
 */
import type { VoiceNoteReply } from "@onsite/shared";
import { HttpError } from "../errors";
import { findItem } from "../outreach/checklistLookup";
import { recordTextEvidence, startPartialRun, type Deps } from "../outreach/textFacts";
import { GradiumError, speechInputType, type Audio } from "../partners/gradium";
import { LockBusyError, withLock } from "../partners/locks";
import type { RunRequest } from "../pipeline/types";
import { audioSeconds } from "./audioLength";
import { withinVoiceBudget } from "./quota";
import { answerText, isSpeakable, resolveSpokenAnswer, writeSpokenAnswer } from "./spokenAnswer";

/** A spoken note is a sentence or two. Ten megabytes is several minutes of WAV, far more than a note needs. */
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
/** A note is a sentence or two. Two minutes is generous, and it is what one transcription may cost at most. */
export const MAX_VOICE_NOTE_SECONDS = 120;
/** What is kept of a transcription. Two minutes of fast speech are about 2000 characters. */
export const MAX_VOICE_NOTE_CHARS = 2000;
/** Every note costs a transcription and model calls, so a visit has a ceiling. No real visit comes near it. */
export const MAX_VOICE_NOTES_PER_VISIT = 150;

/**
 * Everything that can be said about a voice note before its audio is read: the visit exists, the item exists,
 * the upload is not larger than a note can be, and the visit has room for one more. The route calls this before
 * it reads the body, so a request that will be turned down costs no memory, no transcription and no model call.
 */
export async function checkVoiceNote(deps: Deps, input: { visitId: string; itemId?: string; declaredBytes?: number }) {
  const visit = await deps.partners.store.getVisit(input.visitId);
  if (!visit) throw new HttpError(404, "Visit not found.");
  if (input.itemId && !findItem(visit.checklistJson, input.itemId, null)) throw new HttpError(404, "Item not found in this visit's checklist.");
  // The form around the audio adds a little, so the declared size gets some room.
  if (input.declaredBytes !== undefined && input.declaredBytes > MAX_AUDIO_BYTES + 64 * 1024) throw new HttpError(413, "The recording is too long. The limit is 10 MB.");
  const notes = (await deps.partners.store.listSegments(input.visitId)).filter((segment) => segment.origin === "voice_note").length;
  if (notes >= MAX_VOICE_NOTES_PER_VISIT) throw new HttpError(429, `This visit already has ${MAX_VOICE_NOTES_PER_VISIT} voice notes, which is the limit.`);
  return visit;
}

export async function handleVoiceNote(deps: Deps, input: { visitId: string; itemId?: string; audio: Audio; /** The signed-in person, for their budget (quota.ts). */ userKey?: string }): Promise<VoiceNoteReply> {
  const type = speechInputType(input.audio.mimeType);
  // Raw PCM has no header, so its length cannot be known. The app records WAV.
  if (!type || type === "audio/pcm") throw new HttpError(415, `Cannot read ${input.audio.mimeType}. Record the note as WAV or Ogg Opus.`);
  if (input.audio.data.length === 0) throw new HttpError(400, "The recording is empty.");
  if (input.audio.data.length > MAX_AUDIO_BYTES) throw new HttpError(413, "The recording is too long. The limit is 10 MB.");
  // The playing time is measured from the file before anything is paid for (audioLength.ts). A small file can
  // hold hours of speech, so the size check above is not enough.
  const seconds = audioSeconds(input.audio);
  if (seconds === null) throw new HttpError(415, "The recording cannot be read. Record the note as WAV or Ogg Opus.");
  if (seconds > MAX_VOICE_NOTE_SECONDS) throw new HttpError(413, `The recording is too long. A voice note may be at most ${MAX_VOICE_NOTE_SECONDS} seconds.`);
  // One note at a time per visit, on all server copies: notes cannot be stacked up to multiply the paid work,
  // and the count above cannot be passed by sending many at once.
  const perVisit = async () => {
    try {
      return await withLock(deps.partners.locks, `voice/${input.visitId}`, { ttlMs: 2 * 60_000 }, () => transcribeAndRecord(deps, input));
    } catch (error) {
      if (error instanceof LockBusyError) throw new HttpError(429, "Another voice note of this visit is still being worked on. Try again in a moment.");
      throw error;
    }
  };
  // And one at a time per person, inside that person's hourly budget, whatever visit the note belongs to.
  return input.userKey ? withinVoiceBudget(deps.partners.locks, input.userKey, perVisit) : perVisit();
}

async function transcribeAndRecord(deps: Deps, input: { visitId: string; itemId?: string; audio: Audio }): Promise<VoiceNoteReply> {
  const { gradium } = deps.partners;
  const visit = await checkVoiceNote(deps, input);

  let text: string;
  try {
    // The client stops reading a reply that is larger than a note can be. What is kept is cut once more here,
    // so no more than this is ever stored or put into a prompt.
    text = (await gradium.speechToText(input.audio)).text.slice(0, MAX_VOICE_NOTE_CHARS).trim();
  } catch (error) {
    if (error instanceof GradiumError) throw new HttpError(502, error.message);
    throw error;
  }
  if (!text) throw new HttpError(422, "No speech was heard in the recording.");

  const target = input.itemId ? findItem(visit.checklistJson, input.itemId, null) : null;
  const item = target?.item;

  // Two things happen with the words, side by side: they become evidence (a segment and facts), and, when the
  // note was spoken on an item, they become that item's answer.
  const [evidence, edit] = await Promise.all([
    recordTextEvidence(deps, {
      visitId: input.visitId,
      text,
      origin: "voice_note",
      context: target ? { itemTitle: target.title, itemDescription: target.description, options: target.options } : undefined,
      startRun: false,
    }),
    isSpeakable(item) ? resolveSpokenAnswer(deps, { visitId: input.visitId, item, heard: text }) : null,
  ]);

  let applied: VoiceNoteReply["applied"] = null;
  if (edit && isSpeakable(item)) {
    // The answer is a human one, given by voice. It says so, and it points at the facts of the note.
    const answer = await writeSpokenAnswer(deps, {
      visitId: input.visitId,
      item,
      edit,
      note: `Spoken by the consultant: "${text}"`,
      factIds: evidence.facts.map((fact) => fact.factId),
    });
    if (answer) applied = { itemId: item.id, answer: answerText(answer) };
  }

  // The run starts only now, so it sees the spoken answer and never fills over it. New facts may touch other
  // items too. Without new facts the run only has to refresh flags and what the answer shows or hides.
  const trigger: Extract<RunRequest, { scope: "partial" }>["trigger"] =
    evidence.facts.length > 0 || !applied ? { type: "new_text", segmentIndexes: [evidence.segmentIndex] } : { type: "human_edit", itemId: applied.itemId };
  const runStarted = startPartialRun(deps, { scope: "partial", visitId: input.visitId, trigger } as RunRequest);
  return { text, ...evidence, runStarted, applied };
}
