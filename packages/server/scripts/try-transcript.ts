/**
 * Runs step 4 on one transcript file with the real Gemini model and prints what came out.
 * One model call per file.
 *
 *   pnpm --filter @onsite/server exec tsx --env-file-if-exists=../../.env scripts/try-transcript.ts <transcript.json> [--note "voice note text"] [--thinking low|medium|high] [--out result.json]
 *
 * With --note, the note is read in a second call as a new segment on top of the facts of the first call,
 * the way a voice note arrives after the pipeline has run.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { TranscriptSchema, type Fact } from "@onsite/shared";
import { loadConfig } from "../src/config";
import { createGeminiClient, type GeminiThinkingLevel } from "../src/partners/gemini";
import { currentFacts, nextSegmentIndex, textSegment, understandTranscript, type TranscriptResult } from "../src/pipeline/04-transcript";
import type { RunContext } from "../src/pipeline/types";
import { meetingSegments } from "../src/transcript/route";

const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const file = args.find((arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file) throw new Error("Usage: try-transcript.ts <transcript.json> [--note \"text\"] [--out result.json]");

const config = loadConfig();
if (!config.gemini.apiKey) throw new Error("GEMINI_API_KEY is not set. Put it in .env.");
const gemini = createGeminiClient(config.gemini, async (usage) => {
  console.log(`  ${usage.model}: ${usage.inputTokens} tokens in, ${usage.outputTokens} out, ${(usage.durationMs / 1000).toFixed(1)} s`);
});

const visitId = "v_try";
const ctx = { visitId, runId: "r_try", scope: "full", config, partners: { gemini }, emit: async () => {} } as unknown as RunContext;

function print(result: TranscriptResult, allFacts: Fact[]) {
  for (const speaker of result.speakers) console.log(`  ${speaker.speaker} = ${speaker.role} (${speaker.reason})`);
  const byId = new Map(allFacts.map((fact) => [fact.factId, fact]));
  const live = new Set(currentFacts(allFacts).map((fact) => fact.factId));
  const line = (fact: Fact) =>
    fact.source.type === "transcript"
      ? `${fact.key} = ${fact.value}  [${fact.source.segmentIndex}, ${fact.source.speakerRole}, ${fact.source.certainty}, ${fact.confidence}] "${fact.source.quote}"`
      : `${fact.key} = ${fact.value}`;
  console.log(`\n  ${result.facts.length} facts, ${result.facts.filter((fact) => live.has(fact.factId)).length} current, ${result.dropped.length} dropped`);
  for (const fact of result.facts) {
    if (!live.has(fact.factId)) continue;
    console.log(`  ${line(fact)}`);
    for (let old = fact.supersedes ? byId.get(fact.supersedes) : undefined; old; old = old.supersedes ? byId.get(old.supersedes) : undefined) {
      console.log(`      replaces: ${line(old)}`);
    }
  }
  for (const drop of result.dropped) console.log(`  DROPPED (${drop.reason}): ${drop.key} = ${drop.value} [${drop.segmentIndex}] "${drop.quote}"`);
}

const thinkingLevel = flag("--thinking") as GeminiThinkingLevel | undefined;
const transcript = TranscriptSchema.parse(JSON.parse(readFileSync(file, "utf8")));
const segments = meetingSegments(visitId, transcript);
console.log(`${file}: ${segments.length} segments`);
const meeting = await understandTranscript(ctx, segments, { meetingName: transcript.meetingName, thinkingLevel });
print(meeting, meeting.facts);

let noteResult: TranscriptResult | undefined;
const note = flag("--note");
if (note) {
  const segment = textSegment({ visitId, nextSegmentIndex: nextSegmentIndex(segments), text: note, origin: "voice_note" });
  console.log(`\nVoice note as segment ${segment.segmentIndex}: ${segment.text}`);
  noteResult = await understandTranscript(ctx, [segment], { priorFacts: meeting.facts, thinkingLevel });
  print(noteResult, [...meeting.facts, ...noteResult.facts]);
}

const out = flag("--out");
if (out) mkdirSync(dirname(out), { recursive: true });
if (out) writeFileSync(out, JSON.stringify({ meeting, note: noteResult ?? null }, null, 2));
