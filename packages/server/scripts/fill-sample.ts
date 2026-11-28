/**
 * Runs steps 5, 6 and 7 on the sample visit (Reonic's example checklist plus sample.facts.json) against the
 * real Gemini model and prints every answer with its status, plus calls, tokens and time.
 * A quick check of the fill prompt and a way to compare models:
 *
 *   pnpm --filter @onsite/server fill-sample
 *   GEMINI_MODEL_STRONG=gemini-3.1-pro-preview pnpm --filter @onsite/server fill-sample
 *
 * Needs GEMINI_API_KEY in .env. Makes nine calls, one per checklist segment.
 */
import { exampleChecklist, sampleFacts, samplePhotos } from "@onsite/shared/fixtures";
import { loadConfig } from "../src/config";
import type { Partners } from "../src/partners";
import { createGeminiClient, type GeminiUsage } from "../src/partners/gemini";
import { createMemoryStore } from "../src/partners/memoryStore";
import { flattenChecklist } from "../src/pipeline/01-flatten";
import { fillItems } from "../src/pipeline/05-fill-items";
import { crossCheck } from "../src/pipeline/06-cross-check";
import { riskFlags } from "../src/pipeline/07-risk-flags";
import type { RunContext, SlotMatching } from "../src/pipeline/types";

const config = loadConfig();
const usage: GeminiUsage[] = [];
const gemini = createGeminiClient(config.gemini, async (row) => void usage.push(row));
const flat = flattenChecklist(exampleChecklist);
const ctx: RunContext = {
  visitId: "v_sample",
  runId: "r_fill_sample",
  scope: "full",
  config,
  partners: { gemini, store: createMemoryStore() } as unknown as Partners,
  emit: async (event) => {
    if (event.type === "step_progress" && event.message?.startsWith("Could not")) console.log(event.message);
  },
};

// The sample has no stored slot matching, so the three photos that matter for show/hide and status are placed by hand.
const inSlot = (itemIdStart: string, photoId: string) =>
  flat.slots.filter((slot) => slot.itemId.startsWith(itemIdStart)).map((slot) => ({ slotId: slot.slotId, itemId: slot.itemId, partId: slot.partId, photoIds: [photoId], reason: null }));
const matching: SlotMatching = { assignments: [...inSlot("9b1143a1", "p_01"), ...inSlot("2541a74d", "p_02"), ...inSlot("2dd18f63", "p_06")], emptySlotIds: [], unsortedPhotoIds: [] };

const startedAt = Date.now();
const drafts = await fillItems(ctx, { flat, facts: sampleFacts, matching, existingAnswers: [] });
const wallMs = Date.now() - startedAt;
const { answers } = await crossCheck(ctx, { flat, drafts, facts: sampleFacts, photos: samplePhotos, matching, existingAnswers: [] });

const counts: Record<string, number> = {};
for (const answer of answers) {
  if (answer.type === "Image" || answer.type === "Signature") continue;
  counts[answer.status] = (counts[answer.status] ?? 0) + 1;
  const item = flat.items.find((candidate) => candidate.itemId === answer.itemId)!;
  const value = answer.value === null ? "-" : "text" in answer.value ? answer.value.text : answer.value.texts.join(" + ");
  console.log(`${answer.status.padEnd(11)} ${answer.confidence.toFixed(2)} ${item.segmentKey} ${item.title.slice(0, 44).padEnd(44)} | ${value.replace(/\s+/g, " ").slice(0, 110)} | ${answer.evidenceFactIds.join(",")}`);
}
console.log("");
for (const flag of riskFlags({ flat, facts: sampleFacts, answers, thresholds: config.pipeline.risk })) console.log(`${flag.level}: ${flag.text}`);
const sum = (pick: (row: GeminiUsage) => number) => usage.reduce((total, row) => total + pick(row), 0);
console.log(`\nmodel ${config.gemini.models.strong} | calls ${usage.length} | input ${sum((row) => row.inputTokens)} | output ${sum((row) => row.outputTokens)} tokens | wall ${(wallMs / 1000).toFixed(1)} s | slowest call ${(Math.max(0, ...usage.map((row) => row.durationMs)) / 1000).toFixed(1)} s`);
console.log(Object.entries(counts).map(([status, count]) => `${status} ${count}`).join(", "));
