/**
 * Turns one short text into evidence: a homeowner's SMS reply or a consultant's voice note.
 *
 * The text is stored as a new transcript segment (origin "sms" or "voice_note"), Gemini pulls facts out of it
 * with the fixed vocabulary, code checks every fact (known key, well-written value, quote really in the text),
 * and a partial pipeline run is started so steps 5 to 7 pick the new facts up. A fact from an SMS is shown as
 * "homeowner SMS" and one from a voice note as "consultant voice note": that label is the fact's source
 * (type transcript, with origin and speakerRole).
 *
 * The segment itself and the rule for replacing an older statement come from step 4 (pipeline/04-transcript.ts),
 * so a note is stored exactly like the meeting transcript. The facts are taken here and not by step 4's own
 * prompt because a short reply ("1962", "yes") only makes sense next to the question that was asked.
 *
 * The segment is stored even when Gemini is unavailable, so nothing the person said is lost.
 */
import { FACT_KEYS, isValidFactValue, newId, type Fact, type FactKey } from "@onsite/shared";
import type { Config } from "../config";
import type { Partners } from "../partners";
import { linkUnlinkedChanges, nextSegmentIndex, textSegment } from "../pipeline/04-transcript";
import { startRun } from "../pipeline/run";
import { segmentsLock } from "../transcript/route";
import { looksLikeInstruction, numberIsStated, UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import { textFactsPrompt, textFactsSystem, TextFactsReplySchema, type TextFactsContext, type TextFactsReply } from "../prompts/text-facts";

export type Deps = { config: Config; partners: Partners };

export type TextEvidenceInput = {
  visitId: string;
  text: string;
  origin: "sms" | "voice_note";
  context?: TextFactsContext;
  /**
   * False stores the segment and the facts but leaves starting the fix run to the caller, who then calls
   * startPartialRun itself. Used when the caller first writes an answer the run has to see.
   */
  startRun?: boolean;
};

export type TextEvidence = { segmentIndex: number; facts: Fact[]; runStarted: boolean };

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** Keeps only facts with a known key, a well-written value and a quote that really appears in the text. */
export function checkedFacts(
  reply: TextFactsReply,
  input: { visitId: string; text: string; segmentIndex: number; origin: "sms" | "voice_note"; now: string },
): Fact[] {
  const role = input.origin === "sms" ? "homeowner" : "consultant";
  const haystack = squash(input.text);
  const facts: Fact[] = [];
  // A message that talks to the model is not evidence about the house. The words are still stored as a
  // segment for the consultant to read; no fact is taken from them (prompts/untrusted.ts).
  if (looksLikeInstruction(input.text)) return facts;
  for (const draft of reply.facts) {
    if (!(draft.key in FACT_KEYS)) continue;
    const key = draft.key as FactKey;
    const value = draft.value.trim();
    const quote = draft.quote.trim();
    if (!isValidFactValue(key, value) || !quote || !haystack.includes(squash(quote))) continue;
    facts.push({
      factId: newId("f"),
      visitId: input.visitId,
      key,
      value,
      // A number the message does not state stays unsure, so a person confirms it before it fills anything.
      confidence: Math.min(1, Math.max(0, draft.confidence), FACT_KEYS[key].kind === "number" && !numberIsStated(value, input.text) ? UNVERIFIED_MAX_CONFIDENCE : 1),
      source: {
        type: "transcript",
        segmentIndex: input.segmentIndex,
        quote,
        speakerRole: role,
        // Only the consultant's own measurement counts as measured. See step 6: it may overrule a photo.
        certainty: role === "homeowner" && draft.certainty === "measured" ? "stated" : draft.certainty,
        origin: input.origin,
      },
      supersedes: null,
      createdAt: input.now,
    });
  }
  return facts;
}

export async function recordTextEvidence(deps: Deps, input: TextEvidenceInput): Promise<TextEvidence> {
  const { store, gemini } = deps.partners;
  const role = input.origin === "sms" ? "homeowner" : "consultant";
  const text = input.text.trim();

  // Number and store in one step (transcript/route.ts), so two texts at the same instant get two numbers.
  const segment = await segmentsLock(deps.partners, input.visitId, async () => {
    const fresh = textSegment({ visitId: input.visitId, nextSegmentIndex: nextSegmentIndex(await store.listSegments(input.visitId)), text, origin: input.origin });
    await store.insert("transcript_segments", [fresh]);
    return fresh;
  });
  const { segmentIndex } = segment;

  let facts: Fact[] = [];
  try {
    const { data } = await gemini.generateJson({
      tier: "fast",
      system: textFactsSystem,
      prompt: textFactsPrompt({ text, speaker: role, context: input.context }),
      schema: TextFactsReplySchema,
      visitId: input.visitId,
      step: input.origin === "sms" ? "outreach" : "transcript",
    });
    facts = checkedFacts(data, { visitId: input.visitId, text, segmentIndex, origin: input.origin, now: new Date().toISOString() });
    // A new statement can replace an older spoken one: a changed wish, or a consultant's voice note against what
    // was said in the meeting. Photo and web facts are never replaced here. A disagreement with them is a
    // conflict for step 6 to show.
    const spokenBefore = (await store.listFacts(input.visitId)).filter((fact) => fact.source.type === "transcript");
    linkUnlinkedChanges(facts, spokenBefore);
    await store.insert("facts", facts);
  } catch (error) {
    console.warn(`No facts taken from the ${input.origin} text of visit ${input.visitId}: ${error instanceof Error ? error.message : error}`);
  }

  const runStarted = input.startRun !== false && startPartialRun(deps, { scope: "partial", visitId: input.visitId, trigger: { type: "new_text", segmentIndexes: [segmentIndex] } });
  return { segmentIndex, facts, runStarted };
}

/** Starts the fix loop. A run that cannot start (not built yet, or one is already going) must not lose the evidence. */
export function startPartialRun(deps: Deps, request: Parameters<typeof startRun>[1]): boolean {
  try {
    startRun(deps, request);
    return true;
  } catch (error) {
    console.warn(`Partial run for visit ${request.visitId} did not start: ${error instanceof Error ? error.message : error}`);
    return false;
  }
}
