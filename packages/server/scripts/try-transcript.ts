/**
 * Runs step 4 on one transcript file with the real Gemini model and prints what came out.
 * One model call per file.
 *
 *   pnpm --filter @onsite/server exec tsx --env-file-if-exists=../../.env scripts/try-transcript.ts <transcript.json> [--note "voice note text"] [--out result.json]
 *
 * With --note, the note is read in a second call as a new segment on top of the facts of the first call,
 * the way a voice note arrives after the pipeline has run.
 *
 * Until partners/gemini.ts is built, this script talks to the Gemini REST API itself. That small client
 * lives only here and is not used by the server.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { TranscriptSchema, type Fact } from "@onsite/shared";
import { z } from "zod";
import { loadConfig } from "../src/config";
import type { GeminiClient } from "../src/partners/gemini";
import { currentFacts, nextSegmentIndex, textSegment, understandTranscript, type TranscriptResult } from "../src/pipeline/04-transcript";
import type { RunContext } from "../src/pipeline/types";
import { meetingSegments } from "../src/transcript/route";

const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const file = args.find((arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"));
if (!file) throw new Error("Usage: try-transcript.ts <transcript.json> [--note \"text\"] [--out result.json]");

const config = loadConfig();
if (!config.gemini.apiKey) throw new Error("GEMINI_API_KEY is not set. Put it in .env.");
const apiKey = config.gemini.apiKey;
const model = config.gemini.models.strong;

const gemini: GeminiClient = {
  async generateJson(request) {
    // No temperature setting: Google advises leaving Gemini 3 models at their default, a low value can make them loop.
    const body = JSON.stringify({
      systemInstruction: request.system ? { parts: [{ text: request.system }] } : undefined,
      contents: [{ role: "user", parts: [{ text: request.prompt }] }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(request.schema) },
    });
    for (let attempt = 1; ; attempt++) {
      const started = Date.now();
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body,
      });
      if (!response.ok) throw new Error(`Gemini answered ${response.status}: ${(await response.text()).slice(0, 500)}`);
      const reply = (await response.json()) as {
        candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
      };
      const text = reply.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      const usage = {
        visitId: request.visitId,
        step: request.step,
        model,
        inputTokens: reply.usageMetadata?.promptTokenCount ?? 0,
        outputTokens: (reply.usageMetadata?.candidatesTokenCount ?? 0) + (reply.usageMetadata?.thoughtsTokenCount ?? 0),
        durationMs: Date.now() - started,
      };
      console.log(`  ${model}: ${usage.inputTokens} tokens in, ${usage.outputTokens} out, ${(usage.durationMs / 1000).toFixed(1)} s`);
      try {
        return { data: request.schema.parse(JSON.parse(text)), usage };
      } catch (error) {
        // The real client retries once on a reply that misses the schema. This one does the same and keeps the bad reply.
        const rawFile = `bad-reply-${Date.now()}.txt`;
        writeFileSync(rawFile, text);
        console.log(`  Reply was not usable (finish reason ${reply.candidates?.[0]?.finishReason ?? "unknown"}, ${text.length} characters, saved to ${rawFile}).`);
        if (attempt >= 2) throw error;
        console.log("  Trying once more.");
      }
    }
  },
  generateImage: async () => {
    throw new Error("not used");
  },
};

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

const transcript = TranscriptSchema.parse(JSON.parse(readFileSync(file, "utf8")));
const segments = meetingSegments(visitId, transcript);
console.log(`${file}: ${segments.length} segments`);
const meeting = await understandTranscript(ctx, segments, { meetingName: transcript.meetingName });
print(meeting, meeting.facts);

let noteResult: TranscriptResult | undefined;
const note = flag("--note");
if (note) {
  const segment = textSegment({ visitId, nextSegmentIndex: nextSegmentIndex(segments), text: note, origin: "voice_note" });
  console.log(`\nVoice note as segment ${segment.segmentIndex}: ${segment.text}`);
  noteResult = await understandTranscript(ctx, [segment], { priorFacts: meeting.facts });
  print(noteResult, [...meeting.facts, ...noteResult.facts]);
}

const out = flag("--out");
if (out) writeFileSync(out, JSON.stringify({ meeting, note: noteResult ?? null }, null, 2));
