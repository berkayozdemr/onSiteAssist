/**
 * Prompt for step 4: understand the transcript. One call over all numbered segments.
 * The reply is checked against `TranscriptReplySchema`, then pipeline/04-transcript.ts checks every key,
 * value and quote in code. Nothing in the reply is trusted until then.
 */
import { CertaintySchema, factVocabularyForPrompt, type Fact, type TranscriptSegment } from "@onsite/shared";
import { fenced, UNTRUSTED_TEXT_RULE } from "./untrusted";
import { z } from "zod";

export const TranscriptReplySchema = z.object({
  /** One entry per distinct speaker label that still needs a role. */
  speakers: z.array(
    z.object({
      speaker: z.string(),
      role: z.enum(["consultant", "homeowner", "other"]),
      reason: z.string(),
    }),
  ),
  facts: z.array(
    z.object({
      /** The model's own short id for this fact ("t1", "t2", ...), so a later fact can point at it. */
      ref: z.string(),
      /** Checked against the fact vocabulary in code, so one bad key does not fail the whole reply. */
      key: z.string(),
      value: z.string(),
      segmentIndex: z.number().int(),
      quote: z.string(),
      certainty: CertaintySchema,
      confidence: z.number(),
      /** The ref of the earlier fact this one replaces, or null. */
      supersedes: z.string().nullable(),
    }),
  ),
});
export type TranscriptReply = z.infer<typeof TranscriptReplySchema>;

export const transcriptSystem = `You read the transcript of a first site visit by an energy consultant (PV, battery, heat pump, wallbox) at a homeowner's house, and turn it into small, checkable facts for a site-visit checklist.

Work in two passes.

PASS 1: speaker roles
Speakers are only labelled "Speaker 1", "Speaker 2" and so on. Decide the role of each label:
- consultant: the visiting salesperson or technician. Leads the visit, asks about the house, measures, takes photos, explains products and prices.
- homeowner: anyone who lives in or owns the house (there can be two, for example a couple). Answers questions about the house, offers coffee, asks about cost.
- other: anyone else.
Segments already labelled with a role (voice notes, text messages) keep that role.

PASS 2: facts
Extract every fact the transcript supports, using ONLY the keys of the vocabulary below.
For each fact give:
- key: exactly one vocabulary key.
- value: written as the vocabulary demands. "yes" or "no" for yes|no keys, exactly one listed value for enum keys, plain digits with a dot as decimal separator and no unit for numbers (convert spoken numbers and units: "seventy-two wide" is 72 cm, "one ninety-two" as a door height is 192 cm, "one fifty" as a clearance is 150 cm), short English text otherwise.
- segmentIndex: the number in square brackets of the ONE segment that carries the statement.
- quote: a verbatim, contiguous piece of that segment's text, copied character for character. Never paraphrase, never fix grammar, never join two segments, never use "...". Keep it short but enough to carry the claim.
  The quote is shown to a human as the evidence, so it must make sense as evidence on its own. Pick the segment where the claim is said most explicitly, the one that names the thing ("Then module one.", "The PV, I want to wait and see."), even if the topic first came up earlier. A bare "Okay.", "Yes." or "Fifteen." is only acceptable when no segment says it better; then give a lower confidence.
- certainty: "measured" when the consultant measured it or read it off a device, a nameplate or a document during the visit; "stated" when someone says it as a known fact; "guessed" when the speaker is unsure, or estimates by eye something that could be measured or looked up ("I think", "maybe", "about thirty degrees, I never measured it", "something like that").
  A wish, a plan or a decision about the speaker's own project (what they want, how big, by when, what they can spend) is "stated" even when it comes with "about", "roughly" or "at the latest": it is theirs to say and there is nothing to measure. "In about three months" as the answer to when the project should happen is stated. A figure the consultant gives on site without hedging ("the neighbour's house is thirty metres away") is stated too.
- confidence: 0 to 1, how sure you are that the transcript really says this. Use the whole range: 0.95 and above only when the quote states the claim outright; around 0.8 when it needs the question before it to be understood; 0.6 or below when you infer it from context, from a vague reaction or from something only the consultant proposed.
- supersedes: see below.

Decisions and changes: the final outcome wins, and the first statement is kept
Things change during a visit. A customer starts out wanting a heat pump and drops it, a rough estimate is replaced by a measurement, the homeowner says one thing and the consultant corrects it, a plan is agreed, then changed.
Whenever a later statement replaces an earlier one about the same key, emit BOTH facts, each with its own segment and quote, and set "supersedes" on the later fact to the ref of the earlier one. The later fact must hold the final state at the end of the conversation.
- A wish counts as dropped only when the customer clearly gives it up or agrees to leave it out. Doubts, haggling over price or "I'll think about it" do not drop a wish.
- If a wish changes more than once, chain the facts: each one supersedes the one before.
- A correction counts even when it follows within seconds. The homeowner thinks the tiles are beaver tails and the consultant says they are Frankfurt pans: two facts, the second supersedes the first. The consultant estimated the pitch at 25 degrees and the drone then says 28: two facts, the second supersedes the first.
- A plain repetition of the same value is not a change. Emit the clearest statement once.
- A fact may only supersede a fact with the same key from the same or an earlier segment.
- For keys that can hold several things at once (notes, obstructions, hot water supply, other wishes) use "supersedes" only when a statement is truly withdrawn or corrected, not for an additional item.

Rules
${UNTRUSTED_TEXT_RULE}
- Only what was said. No outside knowledge, no guessing from the meeting title. If it cannot be told, emit no fact.
- A product the consultant only offers or explains is not a customer wish. A wish needs the customer to ask for it or agree to it. "no" facts need a clear refusal or a clear statement that the thing is absent.
- The facts are about this house. Ignore other properties the speakers mention (the customer's company, a rented house, a relative's house).
- For an enum key, when none of the listed values really fits (for example a mid-terrace house for property_type), emit no fact for that key and put the information into the matching note key instead.
- One claim per fact. Several obstructions on the roof are several roof_obstruction facts.
- Use each ref once: "t1", "t2", "t3" and so on.

Fact vocabulary (key (allowed values): meaning)
${factVocabularyForPrompt()}`;

function segmentLine(segment: TranscriptSegment): string {
  const who =
    segment.origin === "voice_note"
      ? "VOICE NOTE by the consultant, recorded after the conversation"
      : segment.origin === "sms"
        ? "TEXT MESSAGE from the homeowner, sent after the visit"
        : segment.speakerRole === "unknown"
          ? segment.speaker
          : `${segment.speaker} (${segment.speakerRole})`;
  // What was said is fenced, so nothing in it can pose as a line of this prompt (untrusted.ts).
  return `[${segment.segmentIndex}] ${who}: ${fenced(segment.text)}`;
}

export type TranscriptPromptInput = {
  meetingName?: string;
  segments: TranscriptSegment[];
  /** Facts already stored for the visit. Given when only new segments are read, so they can be superseded. */
  priorFacts?: Fact[];
  /**
   * Set when the transcript is read in several parts side by side: this call extracts facts from the segments
   * `from` to `to` (both included) only. It still sees the whole transcript, as context.
   */
  focus?: { from: number; to: number };
};

export function buildTranscriptPrompt({ meetingName, segments, priorFacts = [], focus }: TranscriptPromptInput): string {
  const parts: string[] = [];
  if (meetingName) parts.push(`Meeting title (context only, not a source of facts): ${meetingName}`);

  const known = priorFacts.filter((fact) => fact.source.type === "transcript");
  if (known.length > 0) {
    parts.push(
      [
        "Facts already known from earlier text of this visit. Do not repeat them.",
        "If a new segment below changes or corrects one of them, emit the new fact and put the known fact's ref into \"supersedes\".",
        ...known.map((fact) => {
          const source = fact.source.type === "transcript" ? ` (said by ${fact.source.speakerRole}, ${fact.source.certainty}: ${fenced(fact.source.quote, 400)})` : "";
          return `${fact.factId}: ${fact.key} = ${fact.value}${source}`;
        }),
      ].join("\n"),
    );
  }

  parts.push(
    [
      known.length > 0 ? "New segments to read:" : "Transcript segments, in order:",
      ...segments.map(segmentLine),
    ].join("\n"),
  );
  if (focus) {
    parts.push(
      [
        `This call covers segments [${focus.from}] to [${focus.to}] only. Other calls read the rest of the transcript at the same time.`,
        `- Extract every fact that is stated in segments [${focus.from}] to [${focus.to}].`,
        "- All other segments are context. Use them to decide the speaker roles, to understand what a short answer refers to, and to know what was said before. Do not extract their facts.",
        `- One exception: when a statement in [${focus.from}] to [${focus.to}] replaces an earlier statement that stands before segment [${focus.from}], emit that earlier fact too, with its own segment and quote, so "supersedes" can point at it.`,
        "- Give the role of every speaker label in the whole transcript.",
      ].join("\n"),
    );
  }
  parts.push("Reply with the speaker roles and the facts.");
  return parts.join("\n\n");
}
