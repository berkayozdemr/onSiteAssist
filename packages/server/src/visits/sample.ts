/**
 * The built-in sample visit, "v_sample": eight of Reonic's photos, transcript 1, and the facts, answers and
 * flags from the shared fixtures. It lets the whole app be shown and tested before the pipeline exists.
 *
 * `seedSampleVisit` creates the visit with its inputs only, like a consultant who has just uploaded.
 * `startSampleRun` stands in for the pipeline on this one visit while pipeline/run.ts is not built: it plays
 * the progress of a run and then writes the fixture results. It is never used for a real visit.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  PIPELINE_STEPS,
  SAMPLE_VISIT_ID,
  TranscriptSchema,
  answerKey,
  newId,
  type Answer,
  type Evidence,
  type Output,
  type PipelineStep,
  type TranscriptSegment,
} from "@onsite/shared";
import { exampleChecklist, sampleFacts, sampleOutput, samplePhotos } from "@onsite/shared/fixtures";
import transcriptJson from "../../assets/sample-visit/transcript.json";
import type { Partners } from "../partners";
import type { RunHandle } from "../pipeline/run";
import type { ProgressInput } from "../pipeline/types";

export const SAMPLE_VISIT_NAME = "Sample visit: 1970s house, PV and heat pump";

/** The fixture caption of p_08 describes a photo we do not have, so the stand-in photo gets its own. */
const CAPTION_OVERRIDES: Record<string, string> = { p_08: "Covered garden furniture on a terrace." };

/** Works from src/visits (development) and from dist (the bundled server): both sit two or one level below assets. */
async function readSampleAsset(fileName: string): Promise<Uint8Array> {
  for (const base of ["../../assets/sample-visit/", "../assets/sample-visit/"]) {
    try {
      return new Uint8Array(await readFile(fileURLToPath(new URL(base + fileName, import.meta.url))));
    } catch {
      // try the next place
    }
  }
  throw new Error(`Sample photo ${fileName} was not found.`);
}

function sampleSegments(withRoles: boolean): TranscriptSegment[] {
  // In transcript 1 the consultant is "Speaker 1". Step 4 works this out; the sample run copies its result.
  return TranscriptSchema.parse(transcriptJson).segments.map((segment, index) => ({
    visitId: SAMPLE_VISIT_ID,
    segmentIndex: index,
    speaker: segment.speaker,
    speakerRole: !withRoles ? "unknown" : segment.speaker === "Speaker 1" ? "consultant" : "homeowner",
    text: segment.text,
    timeSeconds: segment.timeSeconds,
    origin: "meeting",
  }));
}

export async function seedSampleVisit(partners: Partners): Promise<void> {
  const now = new Date().toISOString();
  const photos = await Promise.all(
    samplePhotos.map(async (photo) => {
      const data = await readSampleAsset(`${photo.photoId}.jpg`);
      const filePath = await partners.storage.put({ visitId: SAMPLE_VISIT_ID, photoId: photo.photoId, mimeType: "image/jpeg", data });
      // Not analysed yet: step 2 (or the sample run) fills in category, caption and quality.
      return { ...photo, filePath, uploadedAt: now, category: null, caption: null, quality: null, readableText: [], model: null, analyzedAt: null };
    }),
  );
  await partners.store.insert("visits", [
    { visitId: SAMPLE_VISIT_ID, name: SAMPLE_VISIT_NAME, checklistJson: JSON.stringify(exampleChecklist), homeownerPhone: null, createdAt: now },
  ]);
  await partners.store.insert("photos", photos);
  await partners.store.insert("transcript_segments", sampleSegments(false));
}

const factIdsOf = (evidence: Evidence[]): string[] => evidence.flatMap((entry) => (entry.factId ? [entry.factId] : []));

/** The fixture output, turned back into answer rows. `versionOf` gives the version each row has to beat. */
export function sampleAnswers(output: Output, runId: string, versionOf: (key: { itemId: string; partId?: string }) => number, now: string): Answer[] {
  const answers: Answer[] = [];
  for (const [itemId, item] of Object.entries(output.items)) {
    const base = { visitId: output.visitId, itemId, runId, createdAt: now, source: "ai" as const };
    if (item.type === "Image") {
      for (const [partId, part] of Object.entries(item.parts)) {
        answers.push({
          ...base,
          type: "Image",
          partId,
          version: versionOf({ itemId, partId }) + 1,
          status: part.status,
          confidence: part.photoIds.length ? 0.9 : 0,
          evidenceFactIds: [],
          note: part.note ?? null,
          value: { photoIds: part.photoIds },
        });
      }
    } else if (item.type === "Signature") {
      answers.push({ ...base, type: "Signature", version: versionOf({ itemId }) + 1, status: item.status, confidence: 0, evidenceFactIds: [], note: item.note ?? null, value: null });
    } else {
      const common = {
        ...base,
        version: versionOf({ itemId }) + 1,
        status: item.status,
        confidence: item.confidence,
        evidenceFactIds: factIdsOf(item.evidence),
        note: item.note ?? null,
      };
      if (item.type === "Radio") {
        answers.push({ ...common, type: "Radio", value: item.value, alternatives: item.alternatives?.map((alt) => ({ value: alt.value, evidenceFactIds: factIdsOf(alt.evidence) })) });
      } else if (item.type === "Checkbox") {
        answers.push({ ...common, type: "Checkbox", value: item.value, alternatives: item.alternatives?.map((alt) => ({ value: alt.value, evidenceFactIds: factIdsOf(alt.evidence) })) });
      } else {
        answers.push({ ...common, type: "Freetext", value: item.value, alternatives: item.alternatives?.map((alt) => ({ value: alt.value, evidenceFactIds: factIdsOf(alt.evidence) })) });
      }
    }
  }
  return answers;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How long each step takes in the sample run, in milliseconds. A real run takes about 45 seconds. */
const STEP_MS: Record<PipelineStep, number> = {
  flatten: 200,
  photo_vision: 2400,
  slot_matching: 700,
  transcript: 1800,
  fill_items: 2700,
  cross_check: 600,
  risk_flags: 300,
  output: 400,
};

async function playSampleRun(partners: Partners, runId: string): Promise<void> {
  const { store } = partners;
  let seq = 0;
  const emit = (event: ProgressInput) =>
    store.insert("progress_events", [{ ...event, visitId: SAMPLE_VISIT_ID, runId, seq: ++seq, at: new Date().toISOString() } as never]);
  const started = Date.now();
  const segmentCount = exampleChecklist.blocks.reduce((sum, block) => sum + block.segments.length, 0);
  const totals: Partial<Record<PipelineStep, { total: number; label: string }>> = {
    photo_vision: { total: samplePhotos.length, label: "Photo" },
    fill_items: { total: segmentCount, label: "Segment" },
  };

  try {
    await emit({ type: "run_started", scope: "full" });
    for (const step of PIPELINE_STEPS) {
      const stepStarted = Date.now();
      const parts = totals[step];
      await emit({ type: "step_started", step, ...(parts ? { total: parts.total } : {}) });
      if (parts) {
        for (let done = 1; done <= parts.total; done++) {
          await sleep(STEP_MS[step] / parts.total);
          await emit({ type: "step_progress", step, done, total: parts.total, message: `${parts.label} ${done} of ${parts.total}` });
        }
      } else {
        await sleep(STEP_MS[step]);
      }

      // Write what the real step would have written, so the stored rows look like a real run's.
      const now = new Date().toISOString();
      if (step === "photo_vision") {
        const stored = new Map((await store.listPhotos(SAMPLE_VISIT_ID)).map((photo) => [photo.photoId, photo]));
        await store.insert(
          "photos",
          samplePhotos.map((photo) => ({
            ...photo,
            caption: CAPTION_OVERRIDES[photo.photoId] ?? photo.caption,
            filePath: stored.get(photo.photoId)?.filePath ?? photo.filePath,
            uploadedAt: stored.get(photo.photoId)?.uploadedAt ?? now,
            analyzedAt: now,
          })),
        );
      }
      if (step === "transcript") {
        await store.insert("transcript_segments", sampleSegments(true));
        if ((await store.listFacts(SAMPLE_VISIT_ID)).length === 0) await store.insert("facts", sampleFacts);
      }
      if (step === "cross_check") {
        // Like the real pipeline, a re-run never overwrites an answer a human has set.
        const current = new Map((await store.latestAnswers(SAMPLE_VISIT_ID)).map((answer) => [answerKey(answer), answer]));
        const answers = sampleAnswers(sampleOutput, runId, (key) => current.get(answerKey(key))?.version ?? 0, now);
        await store.insert("answers", answers.filter((answer) => current.get(answerKey(answer))?.source !== "human"));
      }
      if (step === "risk_flags") {
        await store.insert("flags", sampleOutput.flags.map((flag) => ({ ...flag, visitId: SAMPLE_VISIT_ID, runId })));
      }
      await emit({ type: "step_completed", step, durationMs: Date.now() - stepStarted });
    }
    await emit({ type: "run_completed", durationMs: Date.now() - started });
  } catch (error) {
    console.error(error);
    await emit({ type: "run_failed", error: error instanceof Error ? error.message : "The sample run failed." }).catch(() => {});
  }
}

export function startSampleRun(partners: Partners): RunHandle {
  const runId = newId("r");
  void playSampleRun(partners, runId);
  return { visitId: SAMPLE_VISIT_ID, runId };
}
