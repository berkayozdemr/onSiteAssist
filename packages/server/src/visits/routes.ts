/**
 * The routes the checklist app talks to: visits, uploads, starting a run, live progress and human edits.
 * Reply shapes are in @onsite/shared (api.ts). The server keeps nothing in memory between requests: every
 * handler reads from the store and writes new rows back.
 */
import {
  CreateVisitBodySchema,
  HumanEditSchema,
  SAMPLE_VISIT_ID,
  addressStreetLine,
  answerKey,
  newId,
  type Answer,
  type Checklist,
  type ItemUpdate,
  type Output,
  type StartRunResult,
  type VisitDetail,
  type VisitSummary,
} from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import type { Context, Handler } from "hono";
import { streamSSE } from "hono/streaming";
import { BudgetReachedError } from "../budget";
import type { Config } from "../config";
import { publishVisitEvent } from "../integrations/events";
import type { Identity } from "../users";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";
import type { VisitRow } from "../partners/clickhouse";
import { feasibilityVerdict } from "../feasibility/verdict";
import { flattenChecklist } from "../pipeline/01-flatten";
import { RunInProgressError, loadOutput, startRun, startRunWhenFree, type RunHandle } from "../pipeline/run";
import { measurementsOf } from "../measure/save";
import { prepareDraftsSoon } from "../outreach/prepare";
import { latestRun } from "./repo";
import { LockBusyError, withLock } from "../partners/locks";
import { mayAccessVisit } from "./access";
import { DEMO_VISIT_LOCK, isDemoVisit, recentDemoVisit, seedDemoVisit } from "./demo";
import { seedSampleVisit, startSampleRun } from "./sample";
import { EditError, applyHumanEdit, buildOutputItem, buildVisitOutput, countStatuses, findItem } from "./view";

type Deps = { config: Config; partners: Partners };
/** `identify` says who asks: the list holds only that person's visits, and marks the ones assigned to them. */
type RouteDeps = Deps & { identify?: (c: Context) => Promise<Identity | null> };

const PROGRESS_POLL_MS = 400;
const MAX_VISITS = 50;
const STREAM_MAX_MS = 15 * 60 * 1000;

const notFound = (c: Context, what = "Visit") => c.json({ error: "not_found", message: `${what} not found.` }, 404);
const badRequest = (c: Context, message: string) => c.json({ error: "bad_request", message }, 400);

function visitName(visit: VisitRow): string {
  if (visit.name?.trim()) return visit.name.trim();
  // No name typed: the house says which visit it is. The full address is shown next to it.
  if (visit.address) return `${addressStreetLine(visit.address)}, ${visit.address.city}`;
  const date = new Date(visit.createdAt);
  return `Visit of ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/Berlin" })}, ${date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })}`;
}

export async function loadVisit(deps: Deps, visit: VisitRow): Promise<VisitDetail> {
  const { store } = deps.partners;
  const { visitId } = visit;
  const [photos, segments, answers, run, outreach, closure, measuredFacts] = await Promise.all([
    store.listPhotos(visitId),
    store.listSegments(visitId),
    store.latestAnswers(visitId),
    latestRun(store, visitId),
    store.listOutreach(visitId).catch(() => []),
    // A table newer than the first deploy: until it exists the visit simply reads as open.
    store.latestClosure(visitId).catch(() => null),
    store.listFacts(visitId).catch(() => []),
  ]);
  const checklist = JSON.parse(visit.checklistJson) as Checklist;
  // A visit whose open items have no homeowner message yet (it ran before messages were written ahead, or a
  // draft has expired) gets them now, on the side, so they are ready by the time the consultant wants to ask.
  prepareDraftsSoon(deps, visit, answers, outreach);
  // The same output the export route gives, with flags worked out again from the latest answers.
  let output: Output | null = null;
  if (answers.length > 0) {
    output = await loadOutput(deps, visitId).catch(async (error) => {
      console.error("Could not build the output with the pipeline, using the plain view:", error);
      const [facts, flags] = await Promise.all([store.listFacts(visitId), store.latestFlags(visitId)]);
      return buildVisitOutput({ visitId, checklist, answers, facts, flags, photos });
    });
  }
  const flagCounts = { high: 0, medium: 0, info: 0 };
  for (const flag of output?.flags ?? []) flagCounts[flag.level] += 1;
  return {
    visitId,
    name: visitName(visit),
    address: visit.address ?? null,
    createdAt: new Date(visit.createdAt).toISOString(),
    isSample: visitId === SAMPLE_VISIT_ID,
    isDemo: isDemoVisit(visit),
    photoCount: photos.length,
    segmentCount: segments.length,
    counts: output ? countStatuses(output) : null,
    flagCounts,
    run,
    closure: closure?.status === "done" ? closure : null,
    appointmentAt: visit.appointmentAt ?? null,
    assignee: visit.assignee ? { ...visit.assignee, phone: `+${visit.assignee.phone}` } : null,
    fromCrm: Boolean(visit.integrationId),
    checklist,
    output,
    photos: photos.sort((a, b) => a.uploadedAt.localeCompare(b.uploadedAt) || a.photoId.localeCompare(b.photoId)),
    segments: segments.map(({ visitId: _visitId, ...segment }) => segment),
    homeownerPhone: visit.homeownerPhone,
    outreach,
    measurements: measurementsOf(measuredFacts),
  };
}

function summaryOf(detail: VisitDetail): VisitSummary {
  const { checklist: _checklist, output: _output, photos: _photos, segments: _segments, homeownerPhone: _phone, outreach: _outreach, measurements: _measurements, ...summary } = detail;
  return summary;
}

export function createVisitRoutes(deps: RouteDeps) {
  const { store } = deps.partners;
  /** Marks the visits assigned to the person who asks. The phone number of a session is digits only. */
  const forViewer = async <T extends VisitSummary>(c: Context, visits: T[]): Promise<T[]> => {
    if (!visits.some((visit) => visit.assignee)) return visits;
    const me = (await deps.identify?.(c))?.subject;
    return visits.map((visit) => (visit.assignee ? { ...visit, assignedToMe: visit.assignee.phone === `+${me}` } : visit));
  };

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
      address: body.data.address ?? null,
      createdAt: new Date().toISOString(),
      // The person who makes a visit keeps seeing it. See visits/access.ts.
      createdBy: (await deps.identify?.(c))?.subject ?? null,
    };
    await store.insert("visits", [visit]);
    return c.json(summaryOf(await loadVisit(deps, visit)), 201);
  };

  /**
   * Demo mode only: one tap gives a visit with the bundled photos and transcript and a run already going
   * (visits/demo.ts). Answers 201 for a new visit and 200 for a recent one that is handed out again, so tapping
   * twice, or many visitors in the same minutes, pay for one run.
   */
  const demo: Handler = async (c) => {
    if (!deps.config.demoMode) return notFound(c, "Demo visit");
    try {
      const result = await withLock(deps.partners.locks, DEMO_VISIT_LOCK, { ttlMs: 60_000, waitMs: 20_000 }, async () => {
        const recent = await recentDemoVisit(store, deps.config.demoVisitReuseMinutes * 60_000);
        if (recent) return { visit: recent, created: false };
        // Asked before anything is stored: with the day's budget used up there would be a visit nobody can fill.
        await deps.partners.budget?.check(null);
        const visit = await seedDemoVisit(deps.partners);
        // Without a Gemini key (development) the visit is made and left ready to fill.
        if (deps.config.gemini.apiKey) await startRunWhenFree(deps, { scope: "full", visitId: visit.visitId });
        return { visit, created: true };
      });
      return c.json(summaryOf(await loadVisit(deps, result.visit)), result.created ? 201 : 200);
    } catch (error) {
      if (error instanceof BudgetReachedError) return c.json({ error: "budget_reached", message: "Today's AI budget for the demo is used up. Open a visit from the list to look around." }, 409);
      if (error instanceof LockBusyError) return c.json({ error: "conflict", message: "The demo visit is being prepared. Try again in a moment." }, 409);
      throw error;
    }
  };

  const list: Handler = async (c) => {
    // Without `identify` (tests, scripts that build the routes themselves) nothing is left out.
    const who = deps.identify ? await deps.identify(c) : undefined;
    const visits = (await store.listVisits()).filter((visit) => who === undefined || mayAccessVisit(who, visit)).slice(0, MAX_VISITS);
    const summaries = await Promise.all(visits.map(async (visit) => summaryOf(await loadVisit(deps, visit))));
    return c.json((await forViewer(c, summaries)) satisfies VisitSummary[]);
  };

  const get: Handler = async (c) => {
    const visit = await store.getVisit(c.req.param("id")!);
    if (!visit) return notFound(c);
    const detail = await loadVisit(deps, visit);
    // The verdict is worked out fresh on every read, like the flags, so an edit made a moment ago already counts.
    const feasibility = await Promise.all([store.listFacts(visit.visitId), store.latestAnswers(visit.visitId)])
      .then(([facts, answers]) => feasibilityVerdict({ flat: flattenChecklist(detail.checklist as Checklist), facts, answers, photos: detail.photos, thresholds: deps.config.pipeline.risk, limits: deps.config.feasibility }))
      .catch((error) => {
        console.error("Could not work out the feasibility verdict:", error);
        return null;
      });
    return c.json({ ...(await forViewer(c, [detail]))[0]!, feasibility } satisfies VisitDetail);
  };

  /** Starts a full pipeline run and returns at once. The pipeline itself is behind pipeline/run.ts. */
  const run: Handler = async (c) => {
    const visitId = c.req.param("id")!;
    if (!(await store.getVisit(visitId))) return notFound(c);
    if ((await latestRun(store, visitId))?.status === "running") {
      return c.json({ error: "run_in_progress", message: "A run for this visit is already in progress." }, 409);
    }
    // Without a Gemini key the pipeline cannot run. The sample visit then plays back the fixture results instead.
    if (visitId === SAMPLE_VISIT_ID && !deps.config.gemini.apiKey) {
      return c.json(startSampleRun(deps.partners) satisfies StartRunResult, 202);
    }
    try {
      await deps.partners.budget?.check(visitId);
    } catch (error) {
      if (error instanceof BudgetReachedError) return c.json({ error: "budget_reached", message: error.message }, 409);
      throw error;
    }
    let handle: RunHandle;
    try {
      // Waits for the claim that all server copies share, so two taps at once start one run.
      handle = await startRunWhenFree(deps, { scope: "full", visitId });
    } catch (error) {
      if (error instanceof RunInProgressError) return c.json({ error: "run_in_progress", message: "A run for this visit is already in progress." }, 409);
      throw error;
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

  /** Re-checks flags and show/hide after a human change. Returns null when a run is already going. */
  const rerunAfterEdit = (visitId: string, itemId: string): string | null => {
    // The sample visit without a Gemini key has no real run to start.
    if (visitId === SAMPLE_VISIT_ID && !deps.config.gemini.apiKey) return null;
    try {
      return startRun(deps, { scope: "partial", visitId, trigger: { type: "human_edit", itemId } }).runId;
    } catch (error) {
      if (!(error instanceof RunInProgressError) && !(error instanceof NotImplementedError)) console.error(error);
      return null;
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
    publishVisitEvent(deps, { type: "items_changed", visitId, since: next.createdAt });
    const update = (await itemUpdate(visitId, checklist, itemId))!;
    return c.json({ ...update, runId: rerunAfterEdit(visitId, itemId) } satisfies ItemUpdate);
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
    const createdAt = new Date().toISOString();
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
        createdAt,
      },
    ]);
    publishVisitEvent(deps, { type: "items_changed", visitId, since: createdAt });
    const update = (await itemUpdate(visitId, JSON.parse(visit.checklistJson) as Checklist, itemId))!;
    return c.json({ ...update, runId: rerunAfterEdit(visitId, itemId) } satisfies ItemUpdate);
  };

  return { create, demo, list, get, run, events, editItem, removeSlotPhoto };
}
