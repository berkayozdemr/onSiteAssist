import { FactSchema, TranscriptSegmentSchema, type Fact, type TranscriptSegment } from "@onsite/shared";
import { UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import { describe, expect, it } from "vitest";
import { buildTranscriptPrompt, type TranscriptReply } from "../prompts/04-transcript";
import { loadConfig } from "../config";
import { meetingSegments } from "../transcript/route";
import { currentFacts, findQuote, interpretTranscriptReply, mergeTranscriptReplies, nextSegmentIndex, splitForReading, textSegment, understandTranscript } from "./04-transcript";
import type { RunContext } from "./types";

const VISIT = "v_test";
const segments: TranscriptSegment[] = meetingSegments(VISIT, {
  segments: [
    { timeSeconds: 1, speaker: "Speaker 1", text: "Is it just the heat pump, or are you also thinking about PV?" },
    { timeSeconds: 2, speaker: "Speaker 2", text: "We want the heat pump, yes. And PV too." },
    { timeSeconds: 3, speaker: "Speaker 1", text: "The door at the bottom here, that’s the tight spot. Seventy-two wide." },
    { timeSeconds: 4, speaker: "Speaker 2", text: "The tiles are beaver tails, I think." },
    { timeSeconds: 5, speaker: "Speaker 1", text: "No, these are concrete, Frankfurt pan tiles." },
    { timeSeconds: 6, speaker: "Speaker 2", text: "Honestly, at that price, forget the heat pump. Just the PV." },
    { timeSeconds: 7, speaker: "Speaker 3", text: "Agreed. No heat pump." },
  ],
});

const speakers: TranscriptReply["speakers"] = [
  { speaker: "Speaker 1", role: "consultant", reason: "measures and explains" },
  { speaker: "Speaker 2", role: "homeowner", reason: "answers about the house" },
  { speaker: "Speaker 3", role: "homeowner", reason: "partner" },
];

const fact = (over: Partial<TranscriptReply["facts"][number]>): TranscriptReply["facts"][number] => ({
  ref: "t1",
  key: "heat_pump_planned",
  value: "yes",
  segmentIndex: 1,
  quote: "We want the heat pump, yes.",
  certainty: "stated",
  confidence: 0.9,
  supersedes: null,
  ...over,
});

const interpret = (facts: TranscriptReply["facts"], extra: { segments?: TranscriptSegment[]; priorFacts?: Fact[] } = {}) =>
  interpretTranscriptReply({ visitId: VISIT, segments: extra.segments ?? segments, reply: { speakers, facts }, priorFacts: extra.priorFacts });

describe("findQuote", () => {
  it("returns the words as they stand in the segment", () => {
    expect(findQuote("Okay.  The door is Seventy-two wide, I think.", "the door is seventy-two wide")).toBe("The door is Seventy-two wide");
  });
  it("ignores kinds of quotation mark and punctuation around the quote", () => {
    expect(findQuote("that’s the tight spot. Seventy-two wide.", "\"that's the tight spot.\"")).toBe("that’s the tight spot");
  });
  it("refuses a paraphrase, an elision and an empty quote", () => {
    expect(findQuote("Seventy-two wide.", "72 wide")).toBeNull();
    expect(findQuote("The door at the bottom here, that's the tight spot.", "The door ... tight spot")).toBeNull();
    expect(findQuote("Seventy-two wide.", " . ")).toBeNull();
  });
});

describe("interpretTranscriptReply", () => {
  it("sets roles from the speaker label, and the fact's speaker from its segment", () => {
    const result = interpret([fact({}), fact({ ref: "t2", key: "narrowest_passage_width_cm", value: "72", segmentIndex: 2, quote: "Seventy-two wide", certainty: "measured" })]);
    expect(result.segments.map((s) => s.speakerRole)).toEqual(["consultant", "homeowner", "consultant", "homeowner", "consultant", "homeowner", "homeowner"]);
    expect(result.facts.map((f) => f.source.type === "transcript" && f.source.speakerRole)).toEqual(["homeowner", "consultant"]);
    for (const f of result.facts) FactSchema.parse(f);
    for (const s of result.segments) TranscriptSegmentSchema.parse(s);
  });

  it("keeps the first wish and the final outcome, linked, with both quotes", () => {
    const result = interpret([
      fact({}),
      fact({ ref: "t2", value: "no", segmentIndex: 5, quote: "forget the heat pump", supersedes: "t1" }),
      fact({ ref: "t3", key: "pv_planned", segmentIndex: 1, quote: "And PV too." }),
    ]);
    const [first, final] = result.facts;
    expect(final?.supersedes).toBe(first?.factId);
    expect(final?.source).toMatchObject({ quote: "forget the heat pump", segmentIndex: 5 });
    expect(first?.source).toMatchObject({ quote: "We want the heat pump, yes.", segmentIndex: 1 });
    expect(currentFacts(result.facts).map((f) => `${f.key}=${f.value}`)).toEqual(["heat_pump_planned=no", "pv_planned=yes"]);
  });

  it("links a changed wish even when the model forgot to", () => {
    const result = interpret([fact({ ref: "t2", value: "no", segmentIndex: 5, quote: "forget the heat pump" }), fact({})]);
    const first = result.facts.find((f) => f.value === "yes");
    const final = result.facts.find((f) => f.value === "no");
    expect(final?.supersedes).toBe(first?.factId);
    expect(first?.supersedes).toBeNull();
  });

  it("does not link a homeowner guess and a consultant correction by itself, but accepts the model's link", () => {
    const tiles = [
      fact({ ref: "t1", key: "tile_type", value: "beaver_tail", segmentIndex: 3, quote: "beaver tails, I think", certainty: "guessed" }),
      fact({ ref: "t2", key: "tile_type", value: "frankfurt_pan", segmentIndex: 4, quote: "Frankfurt pan tiles" }),
    ];
    expect(interpret(tiles).facts.every((f) => f.supersedes === null)).toBe(true);
    const linked = interpret([tiles[0]!, { ...tiles[1]!, supersedes: "t1" }]);
    expect(currentFacts(linked.facts).map((f) => f.value)).toEqual(["frankfurt_pan"]);
  });

  it("refuses links to another key, to a later segment and to itself", () => {
    const result = interpret([
      fact({ ref: "t1", supersedes: "t2" }),
      fact({ ref: "t2", value: "no", segmentIndex: 6, quote: "No heat pump.", supersedes: "t2" }),
      fact({ ref: "t3", key: "pv_planned", segmentIndex: 5, quote: "Just the PV.", supersedes: "t1" }),
    ]);
    const byValue = (key: string, value: string) => result.facts.find((f) => f.key === key && f.value === value);
    expect(byValue("heat_pump_planned", "yes")?.supersedes).toBeNull();
    expect(byValue("pv_planned", "yes")?.supersedes).toBeNull();
    // t2 pointed at itself, so the safety net links the changed wish instead.
    expect(byValue("heat_pump_planned", "no")?.supersedes).toBe(byValue("heat_pump_planned", "yes")?.factId);
  });

  it("drops unknown keys, bad values, made-up quotes and duplicates, and says why", () => {
    const result = interpret([
      fact({ key: "favourite_coffee" }),
      fact({ value: "maybe" }),
      fact({ key: "tile_type", value: "frankfurt", segmentIndex: 4, quote: "Frankfurt pan tiles" }),
      fact({ quote: "We definitely want a heat pump" }),
      fact({ segmentIndex: 99, quote: "yes" }),
      fact({}),
      fact({ ref: "t9" }),
    ]);
    expect(result.dropped.map((d) => d.reason)).toEqual(["unknown_key", "bad_value", "bad_value", "quote_not_found", "unknown_segment", "duplicate"]);
    expect(result.facts).toHaveLength(1);
  });

  it("drops the later fact's link when the earlier fact failed the quote check", () => {
    const result = interpret([
      fact({ quote: "We would love a heat pump" }),
      fact({ ref: "t2", value: "no", segmentIndex: 5, quote: "forget the heat pump", supersedes: "t1" }),
    ]);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]?.supersedes).toBeNull();
  });

  it("re-cites a long quote that stands in a neighbouring segment, but not a short one", () => {
    const result = interpret([
      fact({ key: "tile_type", value: "frankfurt_pan", segmentIndex: 3, quote: "these are concrete, Frankfurt pan tiles" }),
      fact({ ref: "t2", value: "no", segmentIndex: 5, quote: "Agreed." }),
    ]);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]?.source).toMatchObject({ segmentIndex: 4 });
    expect(result.dropped[0]?.reason).toBe("quote_not_found");
  });

  it("caps confidence by how sure the speaker was", () => {
    const result = interpret([
      fact({ confidence: 1 }),
      fact({ ref: "t2", key: "tile_type", value: "beaver_tail", segmentIndex: 3, quote: "beaver tails, I think", certainty: "guessed", confidence: 1 }),
      fact({ ref: "t3", key: "narrowest_passage_width_cm", value: "72", segmentIndex: 2, quote: "Seventy-two wide", certainty: "measured", confidence: 7 }),
      fact({ ref: "t4", key: "pv_planned", quote: "And PV too.", confidence: 0.4 }),
    ]);
    expect(result.facts.map((f) => f.confidence)).toEqual([0.9, 0.6, 1, 0.4]);
  });

  it("writes numbers and enums the way the vocabulary wants them", () => {
    const result = interpret([
      fact({ key: "narrowest_passage_width_cm", value: " 72,5 ", segmentIndex: 2, quote: "Seventy-two wide" }),
      fact({ ref: "t2", value: "Yes" }),
    ]);
    expect(result.facts.map((f) => f.value)).toEqual(["72.5", "yes"]);
  });
});

describe("voice notes", () => {
  const meeting = interpret([fact({ key: "narrowest_passage_width_cm", value: "72", segmentIndex: 2, quote: "Seventy-two wide", certainty: "measured" })]);
  const note = textSegment({ visitId: VISIT, nextSegmentIndex: nextSegmentIndex(segments), text: " Correction, the basement door is 68 wide, beam at 1.85. ", origin: "voice_note" });
  const noteFacts = [
    fact({ ref: "t1", key: "narrowest_passage_width_cm", value: "68", segmentIndex: 7, quote: "the basement door is 68 wide", certainty: "measured" }),
    fact({ ref: "t2", key: "lowest_passage_height_cm", value: "185", segmentIndex: 7, quote: "beam at 1.85", certainty: "measured" }),
  ];

  it("appends after the last segment as the consultant", () => {
    expect(note).toMatchObject({ segmentIndex: 7, speakerRole: "consultant", origin: "voice_note", timeSeconds: null });
    TranscriptSegmentSchema.parse(note);
  });

  it("reads a note alone and supersedes the stored fact, with or without the model's link", () => {
    const prior = meeting.facts;
    for (const supersedes of [prior[0]!.factId, null]) {
      const result = interpret([{ ...noteFacts[0]!, supersedes }, noteFacts[1]!], { segments: [note], priorFacts: prior });
      expect(result.segments[0]?.speakerRole).toBe("consultant");
      expect(result.facts[0]?.supersedes).toBe(prior[0]!.factId);
      expect(result.facts[0]?.source).toMatchObject({ origin: "voice_note", speakerRole: "consultant", certainty: "measured" });
      expect(result.facts[1]?.supersedes).toBeNull();
      expect(currentFacts([...prior, ...result.facts]).map((f) => f.value)).toEqual(["68", "185"]);
    }
  });

  it("reads meeting and note in one go", () => {
    const result = interpret([fact({ key: "narrowest_passage_width_cm", value: "72", segmentIndex: 2, quote: "Seventy-two wide" }), { ...noteFacts[0]!, ref: "t2" }], {
      segments: [...segments, note],
    });
    expect(result.facts[1]?.supersedes).toBe(result.facts[0]?.factId);
  });

  it("shows the model the note's origin and the known facts", () => {
    const prompt = buildTranscriptPrompt({ segments: [note], priorFacts: meeting.facts });
    expect(prompt).toContain("[7] VOICE NOTE by the consultant");
    expect(prompt).toContain(`${meeting.facts[0]!.factId}: narrowest_passage_width_cm = 72`);
  });
});

describe("understandTranscript", () => {
  const contextWith = (support: (prompt: string) => unknown) => {
    const calls: { tier: string; step: string; prompt: string; system: string }[] = [];
    const ctx = {
      visitId: VISIT,
      config: loadConfig({}),
      partners: {
        gemini: {
          generateJson: async (request: { tier: string; step: string; prompt: string; system: string }) => {
            calls.push(request);
            if (request.tier === "strong") return { data: { speakers, facts: [fact({})] }, usage: {} };
            return { data: support(request.prompt), usage: {} };
          },
        },
      },
    } as unknown as RunContext;
    return { ctx, calls };
  };

  it("makes one strong-model call, then one small call that checks the facts, and none for no segments", async () => {
    const { ctx, calls } = contextWith(() => ({ checks: [{ claim: "C1", supported: true }] }));
    expect((await understandTranscript(ctx, [])).facts).toEqual([]);
    const result = await understandTranscript(ctx, segments);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ tier: "strong", step: "transcript", thinkingLevel: "low" });
    expect(calls[0]?.prompt).toContain("[1] Speaker 2: <<<We want the heat pump, yes. And PV too.>>>");
    // The second call sees the claim, its quote and its line, fenced, and nothing else of the talk.
    expect(calls[1]).toMatchObject({ tier: "fast", step: "transcript" });
    expect(calls[1]?.prompt).toContain("C1\nClaim: ");
    expect(calls[1]?.prompt).toContain("<<<");
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]!.confidence).toBeGreaterThan(UNVERIFIED_MAX_CONFIDENCE);
  });

  it("drops a fact whose quote does not say what the fact claims", async () => {
    const { ctx } = contextWith(() => ({ checks: [{ claim: "C1", supported: false }] }));
    const result = await understandTranscript(ctx, segments);
    expect(result.facts).toEqual([]);
    expect(result.dropped.at(-1)).toMatchObject({ reason: "not_supported" });
  });

  it("keeps a fact unverified when the check fails, leaves it out or answers for a claim that was not asked", async () => {
    for (const support of [() => { throw new Error("model down"); }, () => ({ checks: [] }), () => ({ checks: [{ claim: "C7", supported: true }] })]) {
      const { ctx } = contextWith(support);
      const result = await understandTranscript(ctx, segments);
      expect(result.facts).toHaveLength(1);
      expect(result.facts[0]!.confidence).toBeLessThanOrEqual(UNVERIFIED_MAX_CONFIDENCE);
    }
  });
});

describe("reading a transcript in parts", () => {
  const long = meetingSegments(VISIT, { segments: Array.from({ length: 30 }, (_, i) => ({ timeSeconds: i, speaker: `Speaker ${(i % 2) + 1}`, text: "x".repeat(i % 3 === 0 ? 600 : 200) })) });

  it("keeps a short transcript in one part and cuts a long one into even runs that cover every segment once", () => {
    expect(splitForReading(segments, 4)).toEqual([segments]);
    expect(splitForReading(long, 1)).toEqual([long]);
    const parts = splitForReading(long, 3);
    expect(parts).toHaveLength(3);
    expect(parts.flat().map((segment) => segment.segmentIndex)).toEqual(long.map((segment) => segment.segmentIndex));
    const sizes = parts.map((part) => part.reduce((sum, segment) => sum + segment.text.length, 0));
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1200);
  });

  it("joins the parts: refs stay apart, a change across parts links to the owner's fact, stray outside facts go", () => {
    const merged = mergeTranscriptReplies([
      { from: 0, to: 3, reply: { speakers, facts: [fact({ ref: "t1" }), fact({ ref: "t2", key: "pv_planned", segmentIndex: 6, quote: "Just the PV." })] } },
      {
        from: 4,
        to: 6,
        reply: {
          speakers: [{ speaker: "Speaker 1", role: "other", reason: "disagrees" }],
          facts: [
            fact({ ref: "t1", segmentIndex: 1, quote: "We want the heat pump" }),
            fact({ ref: "t2", value: "no", segmentIndex: 5, quote: "forget the heat pump", supersedes: "t1" }),
            fact({ ref: "t3", key: "roof_material", value: "clay_tile", segmentIndex: 3, quote: "beaver tails" }),
            fact({ ref: "t4", key: "roof_material", value: "concrete_tile", segmentIndex: 4, quote: "Frankfurt pan tiles", supersedes: "t3" }),
          ],
        },
      },
    ]);
    // The first part's roles win, the pv fact outside part 1 and nothing pointing at it is dropped.
    expect(merged.speakers).toEqual(speakers);
    expect(merged.facts.map((entry) => [entry.ref, entry.supersedes])).toEqual([
      ["p1.t1", null],
      ["p2.t2", "p1.t1"],
      ["p2.t4", "p2.t3"],
      ["p2.t3", null],
    ]);
    const result = interpretTranscriptReply({ visitId: VISIT, segments, reply: merged });
    expect(currentFacts(result.facts).map((entry) => `${entry.key}=${entry.value}`).sort()).toEqual(["heat_pump_planned=no", "roof_material=concrete_tile"]);
  });

  it("asks one call per part, each with the whole transcript and its own range", async () => {
    const prompts: string[] = [];
    const ctx = {
      visitId: VISIT,
      config: loadConfig({ GEMINI_TRANSCRIPT_PARTS: "3" }),
      partners: {
        gemini: {
          generateJson: async (request: { tier: string; prompt: string }) => {
            if (request.tier === "strong") prompts.push(request.prompt);
            return { data: request.tier === "strong" ? { speakers, facts: [] } : { checks: [] }, usage: {} };
          },
        },
      },
    } as unknown as RunContext;
    await understandTranscript(ctx, long);
    expect(prompts).toHaveLength(3);
    for (const prompt of prompts) expect(prompt).toContain("[29] Speaker 2");
    expect(prompts[0]).toContain("This call covers segments [0] to [");
    expect(prompts[2]).toContain("to [29] only");
  });
});
