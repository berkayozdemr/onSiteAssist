/**
 * The routes the checklist app talks to: visits, uploads, starting a run, live progress and human edits.
 * Reply shapes are in @onsite/shared (api.ts). The server keeps nothing in memory between requests: every
 * handler reads from the store and writes new rows back.
 */
import { createHash } from "node:crypto";
import {
  CreateVisitBodySchema,
  HumanEditSchema,
  SAMPLE_VISIT_ID,
  TranscriptSchema,
  answerKey,
  newId,
  type Answer,
  type Checklist,
  type ItemUpdate,
  type PhotoRecord,
  type StartRunResult,
  type TranscriptSegment,
  type UploadPhotosResult,
  type VisitDetail,
  type VisitSummary,
} from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import type { Context, Handler } from "hono";
import { streamSSE } from "hono/streaming";
import type { Config } from "../config";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";
import type { VisitRow } from "../partners/clickhouse";
import { startRun, type RunHandle } from "../pipeline/run";
import { findPhotoVisitId, latestRun, listVisits } from "./repo";
import { seedSampleVisit, startSampleRun } from "./sample";
import { EditError, applyHumanEdit, buildOutputItem, buildVisitOutput, countStatuses, findItem } from "./view";

type Deps = { config: Config; partners: Partners };

const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const PROGRESS_POLL_MS = 400;
const STREAM_MAX_MS = 15 * 60 * 1000;

const notFound = (c: Context, what = "Visit") => c.json({ error: "not_found", message: `${what} not found.` }, 404);
const badRequest = (c: Context, message: string) => c.json({ error: "bad_request", message }, 400);

function visitName(visit: VisitRow): string {
  if (visit.name?.trim()) return visit.name.trim();
  const date = new Date(visit.createdAt);
  return `Visit of ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Berlin" })}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}`;
}

async function loadVisit(deps: Deps, visit: VisitRow): Promise<VisitDetail> {
  const { store } = deps.partners;
  const { visitId } = visit;
  const [photos, segments, answers, facts, flags, run] = await Promise.all([
    store.listPhotos(visitId),
    store.listSegments(visitId),
    store.latestAnswers(visitId),
    store.listFacts(visitId),
    store.latestFlags(visitId),
    latestRun(store, visitId),
  ]);
  const checklist = JSON.parse(visit.checklistJson) as Checklist;
  const output = buildVisitOutput({ visitId, checklist, answers, facts, flags, photos });
  const flagCounts = { high: 0, medium: 0, info: 0 };
  for (const flag of flags) flagCounts[flag.level] += 1;
  return {
    visitId,
    name: visitName(visit),
    createdAt: new Date(visit.createdAt).toISOString(),
    isSample: visitId === SAMPLE_VISIT_ID,
    photoCount: photos.length,
    segmentCount: segments.length,
    counts: output ? countStatuses(output) : null,
    flagCounts,
    run,
    checklist,
    output,
    photos: photos.sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt) || a.photoId.localeCompare(b.photoId)),
    segments: segments.map(({ visitId: _visitId, ...segment }) => segment),
  };
}

function summaryOf(detail: VisitDetail): VisitSummary {
  const { checklist: _checklist, output: _output, photos: _photos, segments: _segments, ...summary } = detail;
  return summary;
}

export function createVisitRoutes(deps: Deps) {
  const { store, storage } = deps.partners;

  const create: Handler = async (c) => {
    const body = CreateVisitBodySchema.safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return badRequest(c, "The visit details are not valid.");

    if (body.data.sample) {
      if (!(await store.getVisit(SAMPLE_VISIT_ID))) await seedSampleVisit(deps.partners);
      return c.json(summaryOf(await loadVisit(deps, (await store.getVisit(SAMPLE_VISIT_ID))!)), 201);
    }

    const checklist = (body.data.checklist ?? exampleChecklist) as Checklist;
    if (!Array.isArray(checklist?.blocks)) return badRequest(c, "The checklist has no blocks.");
    const visit: VisitRow = {
      visitId: newId("v"),
      name: body.data.name || null,
      checklistJson: JSON.stringify(checklist),
      homeownerPhone: body.data.homeownerPhone || null,
      createdAt: new Date().toISOString(),
    };
    await store.insert("visits", [visit]);
    return c.json(summaryOf(await loadVisit(deps, visit)), 201);
  };

  const list: Handler = async (c) => {
    const visits = await listVisits(store);
    const summaries = await Promise.all(visits.map(async (visit) => summaryOf(await loadVisit(deps, visit))));
    return c.json(summaries satisfies VisitSummary[]);
  };

  const get: Handler = async (c) => {
    const visit = await store.getVisit(c.req.param("id")!);
    if (!visit) return notFound(c);
    return c.json(await loadVisit(deps, visit));
  };

  /** Bulk upload: multipart field "photos", many files in one request. */
  const uploadPhotos: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    if (!(await store.getVisit(visitId))) return notFound(c);
    const body = await c.req.parseBody({ all: true }).catch(() => null);
    const field = body?.photos ?? body?.["photos[]"];
    const files = (Array.isArray(field) ? field : field ? [field] : []).filter((entry): entry is File => entry instanceof File);
    if (files.length === 0) return badRequest(c, 'No photos were sent. Use the multipart field "photos".');

    const knownHashes = new Set((await store.listPhotos(visitId)).map((photo) => photo.fileHash));
    const result: UploadPhotosResult = { photos: [], rejected: [] };
    for (const file of files) {
      if (!file.type.startsWith("image/")) {
        result.rejected.push({ fileName: file.name, reason: "Not an image." });
        continue;
      }
      if (file.size > MAX_PHOTO_BYTES) {
        result.rejected.push({ fileName: file.name, reason: "Larger than 25 MB." });
        continue;
      }
      const data = new Uint8Array(await file.arrayBuffer());
      const fileHash = createHash("sha256").update(data).digest("hex");
      if (knownHashes.has(fileHash)) {
        result.rejected.push({ fileName: file.name, reason: "Already uploaded." });
        continue;
      }
      knownHashes.add(fileHash);
      const photoId = newId("p");
      const filePath = await storage.put({ visitId, photoId, mimeType: file.type, data });
      result.photos.push({
        photoId,
        visitId,
        filePath,
        fileHash,
        mimeType: file.type,
        origin: "upload",
        uploadedAt: new Date().toISOString(),
        fileName: file.name,
        category: null,
        caption: null,
        quality: null,
        readableText: [],
        duplicateOfPhotoId: null,
        model: null,
        analyzedAt: null,
      } satisfies PhotoRecord);
    }
    if (result.photos.length) await store.insert("photos", result.photos);
    return c.json(result, 201);
  };

  /** Attach a transcript in Reonic's format. Uploading again replaces the meeting segments from index 0. */
  const uploadTranscript: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    if (!(await store.getVisit(visitId))) return notFound(c);
    const transcript = TranscriptSchema.safeParse(await c.req.json().catch(() => null));
    if (!transcript.success) return badRequest(c, 'This is not a transcript in Reonic\'s format: { "segments": [{ "timeSeconds", "speaker", "text" }] }.');
    if (transcript.data.segments.length === 0) return badRequest(c, "The transcript has no segments.");
    const segments: TranscriptSegment[] = transcript.data.segments.map((segment, segmentIndex) => ({
      visitId,
      segmentIndex,
      speaker: segment.speaker,
      speakerRole: "unknown",
      text: segment.text,
      timeSeconds: segment.timeSeconds,
      origin: "meeting",
    }));
    await store.insert("transcript_segments", segments);
    return c.json({ segmentCount: segments.length }, 201);
  };

  const servePhoto: Handler = async (c) => {
    const photoId = c.req.param("photoId")!;
    const visitId = c.req.query("visitId") ?? (await findPhotoVisitId(store, photoId));
    const photo = visitId ? (await store.listPhotos(visitId)).find((candidate) => candidate.photoId === photoId) : undefined;
    if (!photo) return notFound(c, "Photo");
    const file = await storage.get(photo.filePath);
    return c.body(file.data as Uint8Array<ArrayBuffer>, 200, { "Content-Type": file.mimeType || photo.mimeType, "Cache-Control": "private, max-age=86400, immutable" });
  };

  /** Starts a full pipeline run and returns at once. The pipeline itself is behind pipeline/run.ts. */
  const run: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    if (!(await store.getVisit(visitId))) return notFound(c);
    if ((await latestRun(store, visitId))?.status === "running") {
      return c.json({ error: "run_in_progress", message: "A run for this visit is already in progress." }, 409);
    }
    let handle: RunHandle;
    try {
      handle = startRun(deps, { scope: "full", visitId });
    } catch (error) {
      // Until the pipeline is built, the sample visit can still be run: it plays back the fixture results.
      if (!(error instanceof NotImplementedError)) throw error;
      if (visitId !== SAMPLE_VISIT_ID) {
        return c.json({ error: "not_implemented", message: "The pipeline is not connected on this server yet. The sample visit can be run." }, 501);
      }
      handle = startSampleRun(deps.partners);
    }
    return c.json(handle satisfies StartRunResult, 202);
  };

  /**
   * Live progress as Server-Sent Events. Reads stored progress rows, so any server copy can answer.
   * `runId` picks the run (default: the latest). The stream resumes after `Last-Event-ID` or `after`, and
   * ends once the run has completed or failed.
   */
  const events: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    if (!(await store.getVisit(visitId))) return notFound(c);
    const runId = c.req.query("runId") ?? (await latestRun(store, visitId))?.runId;
    let afterSeq = Number(c.req.header("Last-Event-ID") ?? c.req.query("after") ?? 0) || 0;
    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      if (!runId) {
        await stream.writeSSE({ event: "idle", data: "{}" });
        return;
      }
      const startedAt = Date.now();
      let lastBeat = Date.now();
      while (!stream.aborted && Date.now() - startedAt < STREAM_MAX_MS) {
        const batch = await store.listProgress(visitId, runId, afterSeq);
        for (const event of batch) {
          await stream.writeSSE({ id: String(event.seq), data: JSON.stringify(event) });
          afterSeq = event.seq;
          if (event.type === "run_completed" || event.type === "run_failed") return;
        }
        if (Date.now() - lastBeat > 15_000) {
          await stream.writeSSE({ event: "ping", data: "{}" });
          lastBeat = Date.now();
        }
        await stream.sleep(PROGRESS_POLL_MS);
      }
    });
  };

  /** Re-checks flags and show/hide after a human change. Skipped quietly while the pipeline is not built. */
  const rerunAfterEdit = (visitId: string, itemId: string) => {
    try {
      startRun(deps, { scope: "partial", visitId, trigger: { type: "human_edit", itemId } });
    } catch (error) {
      if (!(error instanceof NotImplementedError)) console.error(error);
    }
  };

  const itemUpdate = async (visitId: string, checklist: Checklist, itemId: string): Promise<ItemUpdate | null> => {
    const item = findItem(checklist, itemId);
    if (!item) return null;
    const [answers, facts] = await Promise.all([store.latestAnswers(visitId), store.listFacts(visitId)]);
    const output = buildOutputItem(item, new Map(answers.map((answer) => [answerKey(answer), answer])), new Map(facts.map((fact) => [fact.factId, fact])));
    return output ? { itemId, item: output } : null;
  };

  /** A human correction, or confirming one side of a conflict. Writes a new answer version. */
  const editItem: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    const itemId = c.req.param("itemId")!;
    const visit = await store.getVisit(visitId);
    if (!visit) return notFound(c);
    const checklist = JSON.parse(visit.checklistJson) as Checklist;
    const item = findItem(checklist, itemId);
    if (!item) return notFound(c, "Item");
    const edit = HumanEditSchema.safeParse(await c.req.json().catch(() => null));
    if (!edit.success) return badRequest(c, "The edit is not valid.");

    const previous = (await store.latestAnswers(visitId)).find((answer) => answerKey(answer) === itemId);
    let next: Answer;
    try {
      next = applyHumanEdit({ visitId, item, edit: edit.data, previous });
    } catch (error) {
      if (error instanceof EditError) return badRequest(c, error.message);
      throw error;
    }
    await store.insert("answers", [next]);
    rerunAfterEdit(visitId, itemId);
    return c.json((await itemUpdate(visitId, checklist, itemId))!);
  };

  /** Removes a wrongly sorted photo from one slot. The photo itself stays in the visit. */
  const removeSlotPhoto: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    const itemId = c.req.param("itemId")!;
    const partId = c.req.param("partId")!;
    const photoId = c.req.param("photoId")!;
    const visit = await store.getVisit(visitId);
    if (!visit) return notFound(c);
    const previous = (await store.latestAnswers(visitId)).find((answer) => answerKey(answer) === answerKey({ itemId, partId }));
    if (previous?.type !== "Image" || !previous.value.photoIds.includes(photoId)) return notFound(c, "Photo in this slot");

    const photoIds = previous.value.photoIds.filter((id) => id !== photoId);
    await store.insert("answers", [
      {
        ...previous,
        version: previous.version + 1,
        value: { photoIds },
        status: photoIds.length ? previous.status : "missing",
        confidence: photoIds.length ? previous.confidence : 0,
        source: "human",
        note: photoIds.length ? previous.note : null,
        runId: null,
        createdAt: new Date().toISOString(),
      },
    ]);
    rerunAfterEdit(visitId, itemId);
    return c.json((await itemUpdate(visitId, JSON.parse(visit.checklistJson) as Checklist, itemId))!);
  };

  return { create, list, get, uploadPhotos, uploadTranscript, servePhoto, run, events, editItem, removeSlotPhoto };
}
