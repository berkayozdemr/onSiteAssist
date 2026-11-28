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
import { answerKey, type Answer, type VoiceNoteReply } from "@onsite/shared";
import { HttpError } from "../errors";
import { findItem } from "../outreach/checklistLookup";
import { recordTextEvidence, startPartialRun, type Deps } from "../outreach/textFacts";
import { GradiumError, speechInputType, type Audio } from "../partners/gradium";
import type { RunRequest } from "../pipeline/types";
import { applyHumanEdit } from "../visits/view";
import { isSpeakable, resolveSpokenAnswer } from "./spokenAnswer";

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
    const previous = (await store.latestAnswers(input.visitId)).find((answer) => answerKey(answer) === item.id);
    const answer = applyHumanEdit({ visitId: input.visitId, item, edit, previous });
    // The answer is a human one, given by voice. It says so, and it points at the facts of the note.
    answer.note = `Spoken by the consultant: "${text}"`;
    answer.evidenceFactIds = [...new Set([...answer.evidenceFactIds, ...evidence.facts.map((fact) => fact.factId)])];
    await store.insert("answers", [answer]);
    applied = { itemId: item.id, answer: answerText(answer) };
  }

  // The run starts only now, so it sees the spoken answer and never fills over it. New facts may touch other
  // items too. Without new facts the run only has to refresh flags and what the answer shows or hides.
  const trigger: Extract<RunRequest, { scope: "partial" }>["trigger"] =
    evidence.facts.length > 0 || !applied ? { type: "new_text", segmentIndexes: [evidence.segmentIndex] } : { type: "human_edit", itemId: applied.itemId };
  const runStarted = startPartialRun(deps, { scope: "partial", visitId: input.visitId, trigger } as RunRequest);
  return { text, ...evidence, runStarted, applied };
}

/** The answer in words, for the app's confirmation. */
function answerText(answer: Answer): string {
  if (answer.type === "Radio") return answer.value?.text ?? "";
  if (answer.type === "Checkbox") return answer.value?.texts.join(", ") ?? "";
  if (answer.type === "Freetext") return answer.value?.text ?? "";
  return "";
}
