/**
 * Step 4: understand the transcript. One Gemini text call (strong model) over all numbered segments, or, for a
 * long meeting, several calls side by side that each see everything and each extract one part (splitForReading).
 * It first decides who is the consultant and who is the homeowner, then extracts facts, each with segment
 * index, exact quote, who said it and how sure it is (measured, stated, guessed). When a statement changes
 * during the talk, the later fact sets `supersedes` to the earlier one.
 * Code then checks that every quote really appears in the cited segment and drops facts that fail.
 * A second, separate call then checks fact by fact that the quote says what the fact claims (04-support.ts).
 * Voice notes and SMS replies run through the same step for just their new segments.
 *
 * What the model decides: speaker roles, which facts there are, which fact replaces which.
 * What code decides: whether a key and value are allowed, whether the quote is real, who said it (from the
 * segment's speaker, never from the model), and whether a `supersedes` link is legal.
 */
import {
  FACT_KEYS,
  FactKeySchema,
  isValidFactValue,
  newId,
  type Certainty,
  type Fact,
  type FactKey,
  type FactKeySpec,
  type SpeakerRole,
  type TextOrigin,
  type TranscriptSegment,
} from "@onsite/shared";
import type { GeminiThinkingLevel } from "../partners/gemini";
import { buildTranscriptPrompt, TranscriptReplySchema, transcriptSystem, type TranscriptReply } from "../prompts/04-transcript";
import { looksLikeInstruction, numberIsStated, UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import { applySupport, checkSupport } from "./04-support";
import type { RunContext, TranscriptUnderstanding } from "./types";

export type DroppedFact = {
  key: string;
  value: string;
  segmentIndex: number;
  quote: string;
  reason: "unknown_key" | "bad_value" | "unknown_segment" | "quote_not_found" | "duplicate" | "instruction_like" | "not_supported";
};

export type TranscriptResult = TranscriptUnderstanding & {
  /** The role decided for each speaker label, with the model's reason. For logs and the evidence view. */
  speakers: { speaker: string; role: SpeakerRole; reason: string }[];
  /** Model facts that code refused, with the reason. Never stored, only reported. */
  dropped: DroppedFact[];
};

export type UnderstandTranscriptOptions = {
  /** Reonic's meeting name. Context for the model only. */
  meetingName?: string;
  /**
   * Facts already stored for the visit. Pass them when `segments` holds only new text (a voice note or an
   * SMS reply), so a new fact can supersede a stored one.
   */
  priorFacts?: Fact[];
  /** Overrides the step's thinking level. For trying a model out, not for the pipeline. */
  thinkingLevel?: GeminiThinkingLevel;
};

/**
 * Reading a transcript is extraction, not a puzzle. At the default thinking level the strong model did not
 * answer within the client's 90 second limit on a 292 segment transcript, so the step asks for little thinking.
 */
const TRANSCRIPT_THINKING_LEVEL: GeminiThinkingLevel = "low";

export async function understandTranscript(
  ctx: RunContext,
  segments: TranscriptSegment[],
  options: UnderstandTranscriptOptions = {},
): Promise<TranscriptResult> {
  if (segments.length === 0) return { segments: [], facts: [], speakers: [], dropped: [] };

  // A meeting is read in parts side by side when it is long enough. A voice note or an SMS reply is one call.
  const ranges = options.priorFacts?.length ? [segments] : splitForReading(segments, ctx.config.gemini.transcriptParts);
  const total = ranges.length + 1;
  let read = 0;
  const progress = (message: string) => ctx.emit?.({ type: "step_progress", step: "transcript", done: read, total, message })?.catch(() => undefined);
  await progress(`Reading ${segments.length} ${segments.length === 1 ? "line" : "lines"} of conversation${ranges.length > 1 ? `, in ${ranges.length} parts at once` : ""}`);

  const replies = await Promise.all(
    ranges.map(async (range) => {
      const focus = ranges.length > 1 ? { from: range[0]!.segmentIndex, to: range[range.length - 1]!.segmentIndex } : undefined;
      const { data } = await ctx.partners.gemini.generateJson({
        tier: ctx.config.gemini.transcriptTier,
        system: transcriptSystem,
        prompt: buildTranscriptPrompt({ meetingName: options.meetingName, segments, priorFacts: options.priorFacts, ...(focus ? { focus } : {}) }),
        schema: TranscriptReplySchema,
        visitId: ctx.visitId,
        step: "transcript",
        thinkingLevel: options.thinkingLevel ?? TRANSCRIPT_THINKING_LEVEL,
      });
      read += 1;
      if (read < ranges.length) await progress(`Part ${read} of ${ranges.length} read`);
      return { reply: data, ...(focus ?? { from: -Infinity, to: Infinity }) };
    }),
  );
  const data = replies.length === 1 ? replies[0]!.reply : mergeTranscriptReplies(replies);

  const result = interpretTranscriptReply({ visitId: ctx.visitId, segments, reply: data, priorFacts: options.priorFacts });
  // Shown under the step while the second look runs. Progress is for the eyes only and must never fail the step.
  await progress(`${result.facts.length} statements found, checking each against its quote`);
  // Code has checked that every quote is real. Whether the quote says what the fact claims is checked now, fact
  // by fact, by a second call that can only answer yes or no (04-support.ts).
  const verdicts = await checkSupport(ctx, result.facts, result.segments);
  const dropped = [
    ...result.dropped,
    ...verdicts.unsupported.map((fact) => ({
      key: fact.key,
      value: fact.value,
      segmentIndex: fact.source.type === "transcript" ? fact.source.segmentIndex : -1,
      quote: fact.source.type === "transcript" ? fact.source.quote : "",
      reason: "not_supported" as const,
    })),
  ];
  return { ...result, facts: applySupport(result.facts, verdicts), dropped };
}

/** Below this much spoken text a part is not worth its own call. */
const MIN_CHARS_PER_PART = 2500;

/**
 * Cuts a transcript into at most `maxParts` runs of segments with about the same amount of text. The wait for a
 * reading is mostly the model writing out the facts, so three calls that each write a third finish in about a
 * third of the time. Every call still sees the whole transcript (prompts/04-transcript.ts, `focus`).
 */
export function splitForReading(segments: TranscriptSegment[], maxParts: number): TranscriptSegment[][] {
  const chars = segments.reduce((sum, segment) => sum + segment.text.length, 0);
  const parts = Math.max(1, Math.min(Math.floor(maxParts), Math.floor(chars / MIN_CHARS_PER_PART), segments.length));
  if (parts <= 1) return [segments];
  const ranges: TranscriptSegment[][] = Array.from({ length: parts }, () => []);
  let seen = 0;
  for (const segment of segments) {
    // The part is chosen by where the middle of the segment falls in the whole text.
    const at = Math.min(parts - 1, Math.floor(((seen + segment.text.length / 2) / chars) * parts));
    ranges[at]!.push(segment);
    seen += segment.text.length;
  }
  return ranges.filter((range) => range.length > 0);
}

/**
 * Joins the replies of the parts into one reply, as if one call had read everything. Pure code.
 *   - Refs are made unique per part.
 *   - A fact from a part's own segments is kept.
 *   - A fact from outside a part's segments is only there as the earlier statement that something replaces. When
 *     the part that owns that segment found the same statement, the link points at that one. Otherwise the fact
 *     is kept, so the change is not lost. An outside fact that nothing points at is dropped.
 */
export function mergeTranscriptReplies(parts: { reply: TranscriptReply; from: number; to: number }[]): TranscriptReply {
  type RawFact = TranscriptReply["facts"][number];
  const refOf = (part: number, ref: string) => `p${part + 1}.${ref}`;
  const inside = (part: { from: number; to: number }, fact: RawFact) => fact.segmentIndex >= part.from && fact.segmentIndex <= part.to;
  const exact = (fact: RawFact) => `${fact.key.trim()}|${fact.segmentIndex}|${fact.value.trim().toLowerCase()}`;
  const loose = (fact: RawFact) => `${fact.key.trim()}|${fact.segmentIndex}`;

  const speakers: TranscriptReply["speakers"] = [];
  const seenSpeakers = new Set<string>();
  for (const { reply } of parts) {
    for (const entry of reply.speakers) {
      if (seenSpeakers.has(labelKey(entry.speaker))) continue;
      seenSpeakers.add(labelKey(entry.speaker));
      speakers.push(entry);
    }
  }

  const facts: RawFact[] = [];
  const owned = new Map<string, string>();
  parts.forEach((part, index) => {
    for (const fact of part.reply.facts) {
      if (!inside(part, fact)) continue;
      const ref = refOf(index, fact.ref);
      facts.push({ ...fact, ref, supersedes: fact.supersedes ? refOf(index, fact.supersedes) : null });
      for (const key of [exact(fact), loose(fact)]) if (!owned.has(key)) owned.set(key, ref);
    }
  });

  const alias = new Map<string, string>();
  parts.forEach((part, index) => {
    const pointedAt = new Set(part.reply.facts.flatMap((fact) => fact.supersedes ?? []));
    for (const fact of part.reply.facts) {
      if (inside(part, fact) || !pointedAt.has(fact.ref)) continue;
      const ref = refOf(index, fact.ref);
      const twin = owned.get(exact(fact)) ?? owned.get(loose(fact));
      if (twin) alias.set(ref, twin);
      else facts.push({ ...fact, ref, supersedes: fact.supersedes ? refOf(index, fact.supersedes) : null });
    }
  });

  return {
    speakers,
    facts: facts.map((fact) => {
      const target = fact.supersedes ? (alias.get(fact.supersedes) ?? fact.supersedes) : null;
      return { ...fact, supersedes: target === fact.ref ? null : target };
    }),
  };
}

/** Turns the model's reply into checked facts. Pure code, so it is tested without a model. */
export function interpretTranscriptReply(input: {
  visitId: string;
  segments: TranscriptSegment[];
  reply: TranscriptReply;
  priorFacts?: Fact[];
  now?: Date;
}): TranscriptResult {
  const { visitId, reply } = input;
  const priorFacts = (input.priorFacts ?? []).filter((fact) => fact.source.type === "transcript");
  const createdAt = (input.now ?? new Date()).toISOString();

  // --- roles: the model names a role per speaker label, code applies it to the segments.
  const roleByLabel = new Map<string, SpeakerRole>();
  for (const entry of reply.speakers) roleByLabel.set(labelKey(entry.speaker), entry.role);
  const segments = input.segments.map((segment) => ({ ...segment, speakerRole: roleOf(segment, roleByLabel) }));
  const byIndex = new Map(segments.map((segment) => [segment.segmentIndex, segment]));

  // --- facts: key, value and quote are checked one by one.
  const dropped: DroppedFact[] = [];
  const accepted: { ref: string; supersedesRef: string | null; fact: Fact }[] = [];
  const seen = new Set<string>();

  for (const raw of reply.facts) {
    const drop = (reason: DroppedFact["reason"]) =>
      dropped.push({ key: raw.key, value: raw.value, segmentIndex: raw.segmentIndex, quote: raw.quote, reason });

    const key = FactKeySchema.safeParse(raw.key.trim());
    if (!key.success) {
      drop("unknown_key");
      continue;
    }
    const value = cleanValue(key.data, raw.value);
    if (!isValidFactValue(key.data, value)) {
      drop("bad_value");
      continue;
    }
    const located = locateQuote(byIndex, raw.segmentIndex, raw.quote);
    if (located === "unknown_segment" || located === "quote_not_found") {
      drop(located);
      continue;
    }
    const { segment, quote } = located;
    // Text that talks to the model is not evidence about the house. No fact is taken from it (prompts/untrusted.ts).
    if (looksLikeInstruction(segment.text)) {
      drop("instruction_like");
      continue;
    }
    const identity = `${key.data}|${value}|${segment.segmentIndex}`;
    if (seen.has(identity)) {
      drop("duplicate");
      continue;
    }
    seen.add(identity);

    accepted.push({
      ref: raw.ref,
      supersedesRef: raw.supersedes,
      fact: {
        factId: newId("f"),
        visitId,
        key: key.data,
        value,
        confidence: Math.min(clamp01(raw.confidence), MAX_CONFIDENCE[raw.certainty], supportLimit(key.data, value, segment, byIndex)),
        source: {
          type: "transcript",
          segmentIndex: segment.segmentIndex,
          quote,
          speakerRole: segment.speakerRole,
          certainty: raw.certainty,
          origin: segment.origin,
        },
        supersedes: null,
        createdAt,
      },
    });
  }

  // --- decisions: a later fact may replace an earlier one with the same key. Anything else is unlinked.
  const byRef = new Map<string, Fact>();
  for (const fact of priorFacts) byRef.set(fact.factId, fact);
  for (const { ref, fact } of accepted) if (!byRef.has(ref)) byRef.set(ref, fact);

  for (const entry of accepted) {
    if (!entry.supersedesRef) continue;
    const earlier = byRef.get(entry.supersedesRef);
    if (earlier && earlier !== entry.fact && canSupersede(entry.fact, earlier)) entry.fact.supersedes = earlier.factId;
  }

  const facts = accepted.map((entry) => entry.fact);
  linkUnlinkedChanges(facts, priorFacts);

  const speakers = reply.speakers.map((entry) => ({ speaker: entry.speaker, role: entry.role as SpeakerRole, reason: entry.reason }));
  return { segments, facts, speakers, dropped };
}

/**
 * Builds the segment for a voice note or an SMS reply. It is appended after the visit's last segment, so no
 * existing index changes. A voice note is always the consultant, an SMS reply always the homeowner.
 */
export function textSegment(input: { visitId: string; nextSegmentIndex: number; text: string; origin: Exclude<TextOrigin, "meeting"> }): TranscriptSegment {
  const consultant = input.origin === "voice_note";
  return {
    visitId: input.visitId,
    segmentIndex: input.nextSegmentIndex,
    speaker: consultant ? "Consultant" : "Homeowner",
    speakerRole: consultant ? "consultant" : "homeowner",
    text: input.text.trim(),
    timeSeconds: null,
    origin: input.origin,
  };
}

/** The index the next appended segment gets. */
export function nextSegmentIndex(segments: readonly TranscriptSegment[]): number {
  return segments.reduce((max, segment) => Math.max(max, segment.segmentIndex + 1), 0);
}

// ---------------------------------------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------------------------------------

const labelKey = (label: string) => label.trim().toLowerCase();

function roleOf(segment: TranscriptSegment, roleByLabel: Map<string, SpeakerRole>): SpeakerRole {
  if (segment.origin === "voice_note") return "consultant";
  if (segment.origin === "sms") return "homeowner";
  if (segment.speakerRole !== "unknown") return segment.speakerRole;
  return roleByLabel.get(labelKey(segment.speaker)) ?? "unknown";
}

// ---------------------------------------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------------------------------------

function cleanValue(key: FactKey, value: string): string {
  const spec: FactKeySpec = FACT_KEYS[key];
  const trimmed = value.trim();
  if (spec.kind === "boolean" || spec.kind === "enum") return trimmed.toLowerCase();
  if (spec.kind === "number") return trimmed.replace(",", ".");
  return trimmed;
}

/**
 * The highest confidence a spoken fact can have, by how sure the speaker was. The model tends to answer 1 for
 * everything, so code caps it: a guess ("I think", "about") must never look as solid as a measurement.
 */
const MAX_CONFIDENCE: Record<Certainty, number> = { measured: 1, stated: 0.9, guessed: 0.6 };

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5);

/**
 * That the quote stands in the segment says nothing about whether it carries the value. For a number this can be
 * checked without a model: the number must be said in the segment itself or in the two before it (an answer
 * "yes, exactly" belongs to the question just asked). A number that is said nowhere near its quote stays, but
 * unsure, so it cannot fill an item until a person has confirmed it.
 */
function supportLimit(key: FactKey, value: string, segment: TranscriptSegment, byIndex: Map<number, TranscriptSegment>): number {
  if (FACT_KEYS[key].kind !== "number") return 1;
  const near = [segment, byIndex.get(segment.segmentIndex - 1), byIndex.get(segment.segmentIndex - 2)].flatMap((entry) => entry?.text ?? []).join(" ");
  return numberIsStated(value, near) ? 1 : UNVERIFIED_MAX_CONFIDENCE;
}

// ---------------------------------------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------------------------------------

const CHAR_FOLD: Record<string, string> = {
  "‘": "'",
  "’": "'",
  "‚": "'",
  "“": '"',
  "”": '"',
  "„": '"',
  "–": "-",
  "—": "-",
  "…": "...",
};

/** Lower case, straight quotes, single spaces. `map[i]` is the position in the original text of character i. */
function fold(raw: string): { text: string; map: number[] } {
  let text = "";
  const map: number[] = [];
  let pendingSpace = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] as string;
    if (/\s/.test(ch)) {
      pendingSpace = text.length > 0;
      continue;
    }
    if (pendingSpace) {
      text += " ";
      map.push(i - 1);
      pendingSpace = false;
    }
    for (const c of (CHAR_FOLD[ch] ?? ch).toLowerCase()) {
      text += c;
      map.push(i);
    }
  }
  return { text, map };
}

/**
 * Looks for `quote` in `segmentText`, ignoring case, kinds of quotation mark, runs of spaces and punctuation
 * at the very start or end of the quote. Returns the words exactly as they stand in the segment, or null.
 */
export function findQuote(segmentText: string, quote: string): string | null {
  const haystack = fold(segmentText);
  const full = fold(quote).text;
  const bare = full.replace(/^["'\s.,;:!?-]+/, "").replace(/["'\s.,;:!?-]+$/, "");
  if (!/[\p{L}\p{N}]/u.test(bare)) return null;
  for (const needle of [full, bare]) {
    const start = haystack.text.indexOf(needle);
    if (start === -1) continue;
    const from = haystack.map[start] as number;
    const to = (haystack.map[start + needle.length - 1] as number) + 1;
    return segmentText.slice(from, to);
  }
  return null;
}

/** A quote this long is unlikely to sit in a neighbouring segment by chance. */
const MIN_QUOTE_LENGTH_FOR_NEARBY = 12;
const NEARBY_SEGMENTS = 2;

/**
 * Finds the quote in the cited segment. Models sometimes cite the segment next to the right one, so when a
 * long enough quote is missing there but stands in exactly one segment close by, that segment is cited
 * instead. The quote is real either way. Anything else is refused.
 */
function locateQuote(
  byIndex: Map<number, TranscriptSegment>,
  segmentIndex: number,
  quote: string,
): { segment: TranscriptSegment; quote: string } | "unknown_segment" | "quote_not_found" {
  const cited = byIndex.get(segmentIndex);
  if (cited) {
    const found = findQuote(cited.text, quote);
    if (found) return { segment: cited, quote: found };
  }
  if (fold(quote).text.length >= MIN_QUOTE_LENGTH_FOR_NEARBY) {
    const hits: { segment: TranscriptSegment; quote: string }[] = [];
    for (let offset = -NEARBY_SEGMENTS; offset <= NEARBY_SEGMENTS; offset++) {
      const segment = offset === 0 ? undefined : byIndex.get(segmentIndex + offset);
      const found = segment ? findQuote(segment.text, quote) : null;
      if (segment && found) hits.push({ segment, quote: found });
    }
    if (hits.length === 1 && hits[0]) return hits[0];
  }
  return cited ? "quote_not_found" : "unknown_segment";
}

// ---------------------------------------------------------------------------------------------------------
// Decisions
// ---------------------------------------------------------------------------------------------------------

/** Keys that can hold several values at once. A second value there is an addition, not a change. */
function isMultiValue(key: FactKey): boolean {
  const spec: FactKeySpec = FACT_KEYS[key];
  return spec.kind === "text" || key === "hot_water_supply";
}

const segmentOf = (fact: Fact) => (fact.source.type === "transcript" ? fact.source.segmentIndex : -1);

function canSupersede(later: Fact, earlier: Fact): boolean {
  return later.key === earlier.key && segmentOf(earlier) <= segmentOf(later);
}

/**
 * Safety net for changes the model reported as two separate facts without linking them:
 *   - a wish (yes/no or a number) stated twice with different values: the later statement is the final one;
 *   - a consultant voice note that differs from what was said in the meeting: the voice note is the final one.
 * Other disagreements stay as two live facts, and step 6 shows them as a conflict.
 */
export function linkUnlinkedChanges(facts: Fact[], priorFacts: Fact[]): void {
  const all = [...priorFacts, ...facts];
  const outdated = new Set(all.map((fact) => fact.supersedes).filter((id): id is string => id !== null));
  const inOrder = [...facts].sort((a, b) => segmentOf(a) - segmentOf(b));

  for (const later of inOrder) {
    if (later.supersedes || isMultiValue(later.key) || later.source.type !== "transcript") continue;
    const isWish = FACT_KEYS[later.key].group === "wishes";
    const isVoiceNote = later.source.origin === "voice_note";
    if (!isWish && !isVoiceNote) continue;

    const earlier = all
      .filter((fact) => fact !== later && fact.key === later.key && !outdated.has(fact.factId) && segmentOf(fact) < segmentOf(later))
      .sort((a, b) => segmentOf(b) - segmentOf(a))[0];
    if (!earlier || earlier.value === later.value) continue;

    later.supersedes = earlier.factId;
    outdated.add(earlier.factId);
  }
}

/** The facts that still hold: every fact no other fact supersedes. Steps 5 to 7 read only these. */
export function currentFacts(facts: readonly Fact[]): Fact[] {
  const outdated = new Set(facts.map((fact) => fact.supersedes).filter((id): id is string => id !== null));
  return facts.filter((fact) => !outdated.has(fact.factId));
}
