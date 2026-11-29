/**
 * Runs the steps in order, full or partial. This is the only entry point the API, the fix loop and the eval
 * runner use, so all three run exactly the same pipeline.
 *
 * Full run:    1, then 2 followed by 3 side by side with 4, then 5, 6, 7, 8.
 * Partial run: see RunRequest and architecture section 4, "What gets re-run after a fix".
 *
 *   new photo for a slot   step 2 for that photo, the photo goes into its slot, step 5 for the slot's segment, then 6, 7, 8
 *   human edit             show/hide again, then 6, 7, 8. Step 5 only for segments where an item became visible
 *   new facts              facts stored outside a run (measurements): step 5 for the segments they touch, then 6, 7, 8
 *   new text               step 4 for the new segments unless their facts already exist, step 5 for the
 *                          segments the new facts touch, then 6, 7, 8
 *
 * Rules:
 *   - The server keeps nothing in memory between requests. State is read from the store and new rows are written back.
 *   - A second run for a visit is refused while one is in progress, on any server copy (see RUN_CLAIM_TTL_MS).
 *   - Emits run_started, step_started, step_progress, step_completed and run_completed or run_failed.
 *   - Every step is safe to repeat, so a crashed run can simply be started again.
 */
import { answerKey, newId, type Answer, type Checklist, type Fact, type Flag, type FlatChecklist, type Output, type PhotoRecord, type PipelineStep, type TranscriptSegment } from "@onsite/shared";
import type { Config } from "../config";
import { publishVisitEvent } from "../integrations/events";
import { log, withLogContext } from "../log";
import type { Partners } from "../partners";
import { checkNameplate } from "../weblookup/nameplate";
import { ruleSourceUrl } from "../weblookup/ruleSources";
import { flattenChecklist } from "./01-flatten";
import { analyzePhotos } from "./02-photo-vision";
import { matchPhotosToSlots } from "./03-slot-matching";
import { acceptsPhotos } from "./slotTypes";
import { understandTranscript } from "./04-transcript";
import { fillItems } from "./05-fill-items";
import { crossCheck } from "./06-cross-check";
import { riskFlags } from "./07-risk-flags";
import { buildOutput } from "./08-output";
import { conflictKeyOf, currentFacts, unique } from "./evidence";
import type { DraftAnswer, ProgressInput, RunContext, RunRequest, SlotMatching } from "./types";
import { hiddenItemIds } from "./visibility";
import { isDemoVisit } from "../visits/demo";

export type RunHandle = { visitId: string; runId: string };
type Deps = { config: Config; partners: Partners };

export class RunInProgressError extends Error {
  constructor(visitId: string) {
    super(`A run for visit ${visitId} is already in progress.`);
    this.name = "RunInProgressError";
  }
}

export class VisitNotFoundError extends Error {
  constructor(visitId: string) {
    super(`Visit ${visitId} does not exist.`);
    this.name = "VisitNotFoundError";
  }
}

/**
 * Visits with a run in this server process. This only saves a trip to the bucket. What makes "one run per visit"
 * true across all server copies is the shared claim below.
 */
const running = new Set<string>();

/**
 * One run per visit, on whichever server copy. A run claims `run/<visitId>` (partners/locks.ts) before it does
 * anything and gives the claim back when it ends. A copy that dies in the middle of a run cannot block the visit
 * for longer than this.
 */
const RUN_CLAIM_TTL_MS = 20 * 60_000;
const runKey = (visitId: string) => `run/${visitId}`;
/** Runs whose claim was already won by startRunWhenFree, by run id. */
const claimedAhead = new Set<string>();

/** How many runs this server copy is working on. Logged when the copy is asked to stop. */
export const activeRunCount = (): number => running.size;

/** Starts a run and returns at once. Progress arrives through the stored progress events. */
export function startRun(deps: Deps, request: RunRequest): RunHandle {
  if (running.has(request.visitId)) throw new RunInProgressError(request.visitId);
  const handle = { visitId: request.visitId, runId: newId("r") };
  // runPipeline has already stored and logged run_failed by the time this catch runs.
  runPipeline(deps, request, { runId: handle.runId }).catch(() => undefined);
  return handle;
}

/**
 * Like startRun, but the caller learns whether the visit was free: the shared claim is won before this returns,
 * so of two "run" requests at the same instant, on one copy or on two, exactly one gets a run and the other
 * gets RunInProgressError.
 */
export async function startRunWhenFree(deps: Deps, request: RunRequest): Promise<RunHandle> {
  const { visitId } = request;
  if (running.has(visitId)) throw new RunInProgressError(visitId);
  running.add(visitId);
  const handle = { visitId, runId: newId("r") };
  try {
    if (!(await deps.partners.locks.claim(runKey(visitId), RUN_CLAIM_TTL_MS))) throw new RunInProgressError(visitId);
  } catch (error) {
    running.delete(visitId);
    throw error;
  }
  claimedAhead.add(handle.runId);
  runPipeline(deps, request, { runId: handle.runId }).catch(() => undefined);
  return handle;
}

/** Runs to the end and returns the output. Used by the eval runner and by startRun. */
export async function runPipeline(deps: Deps, request: RunRequest, options: { runId?: string } = {}): Promise<Output> {
  const runId = options.runId ?? newId("r");
  // Every log line and every token row written during the run carries the visit and the run.
  return withLogContext({ visitId: request.visitId, runId }, () => runWithContext(deps, request, runId));
}

async function runWithContext(deps: Deps, request: RunRequest, runId: string): Promise<Output> {
  const { visitId } = request;
  if (claimedAhead.delete(runId)) {
    // startRunWhenFree has already marked the visit and won the claim for this run.
  } else {
    if (running.has(visitId)) throw new RunInProgressError(visitId);
    running.add(visitId);
    try {
      // Another server copy may be running this visit. Then this run does not start, and nothing is written.
      if (!(await deps.partners.locks.claim(runKey(visitId), RUN_CLAIM_TTL_MS))) {
        log.info("Run not started: another server copy is running this visit", { event: "run_skipped", scope: request.scope });
        throw new RunInProgressError(visitId);
      }
    } catch (error) {
      running.delete(visitId);
      throw error;
    }
  }

  const { store } = deps.partners;
  const startedAt = Date.now();
  const triggerKind = request.scope === "partial" ? request.trigger.type : "full";
  let seq = 0;
  let currentStep: PipelineStep | undefined;

  const emitMany = async (events: ProgressInput[]): Promise<void> => {
    if (events.length === 0) return;
    const rows = events.map((event) => ({ ...event, visitId, runId, seq: ++seq, at: new Date().toISOString() }));
    // Progress is for the eyes only. A failed progress row must never fail the run.
    await store.insert("progress_events", rows).catch((error) => log.warn("Could not store progress", { event: "progress_write_failed", error }));
  };
  const ctx: RunContext = { visitId, runId, scope: request.scope, config: deps.config, partners: deps.partners, emit: (event) => emitMany([event]) };

  const step = async <T>(name: PipelineStep, work: () => T | Promise<T>): Promise<T> => {
    currentStep = name;
    return withLogContext({ step: name }, async () => {
      const began = Date.now();
      await ctx.emit({ type: "step_started", step: name });
      const result = await work();
      const durationMs = Date.now() - began;
      await ctx.emit({ type: "step_completed", step: name, durationMs });
      log.info(`Step ${name} completed in ${durationMs}ms`, { event: "step_completed", scope: request.scope, durationMs });
      return result;
    });
  };

  try {
    log.info(`Run started (${triggerKind})`, { event: "run_started", scope: request.scope, trigger: triggerKind });
    await ctx.emit({ type: "run_started", scope: request.scope });

    const visit = await store.getVisit(visitId);
    if (!visit) throw new VisitNotFoundError(visitId);
    // The demo visit is tried out at a desk: its camera photos are taken off a screen (prompts/02-photo-vision.ts).
    ctx.screenPhotosAllowed = isDemoVisit(visit);
    const flat = await step("flatten", () => flattenChecklist(JSON.parse(visit.checklistJson) as Checklist));

    let [photos, segments, facts, existingAnswers] = await Promise.all([store.listPhotos(visitId), store.listSegments(visitId), store.listFacts(visitId), store.latestAnswers(visitId)]);

    // --- steps 2 and 4: turn new input into facts. Both write their results back before anything reads them.
    const lookAtPhotos = async (todo: PhotoRecord[]) => {
      if (todo.length === 0) return;
      const analyses = await step("photo_vision", () => analyzePhotos(ctx, todo));
      const analysed = new Map(analyses.map((analysis) => [analysis.photo.photoId, analysis.photo]));
      const newFacts = analyses.flatMap((analysis) => analysis.facts);
      await store.insert("photos", [...analysed.values()]);
      if (newFacts.length > 0) await store.insert("facts", newFacts);
      photos = photos.map((photo) => analysed.get(photo.photoId) ?? photo);
      facts = [...facts, ...newFacts];
    };
    const readText = async (todo: TranscriptSegment[], priorFacts?: Fact[]) => {
      if (todo.length === 0) return;
      const understood = await step("transcript", () => understandTranscript(ctx, todo, priorFacts ? { priorFacts } : {}));
      const withRoles = new Map(understood.segments.map((segment) => [segment.segmentIndex, segment]));
      if (understood.segments.length > 0) await store.insert("transcript_segments", understood.segments);
      if (understood.facts.length > 0) await store.insert("facts", understood.facts);
      segments = segments.map((segment) => withRoles.get(segment.segmentIndex) ?? segment);
      facts = [...facts, ...understood.facts];
    };
    const notAnalysed = (photo: PhotoRecord) => photo.analyzedAt === null && photo.duplicateOfPhotoId === null;
    const hasFactsFor = (indexes: Set<number>) => facts.some((fact) => fact.source.type === "transcript" && indexes.has(fact.source.segmentIndex));

    let matching: SlotMatching;
    /** Segments step 5 fills. Undefined means all of them. */
    let segmentKeys: string[] | undefined;

    if (request.scope === "full") {
      // A repeated full run does not read the same transcript or photo a second time.
      const allIndexes = new Set(segments.map((segment) => segment.segmentIndex));
      // Sorting the photos needs only the photos, so it does not wait for the conversation to be read.
      const sortPhotos = async (): Promise<SlotMatching> => {
        await lookAtPhotos(photos.filter(notAnalysed));
        if (photos.length === 0) return emptyMatching(flat);
        return step("slot_matching", async () => {
          const result = await matchPhotosToSlots(ctx, { slots: flat.slots, photos });
          const rows = result.assignments.map((assignment) => ({ visitId, runId, itemId: assignment.itemId, partId: assignment.partId, photoIds: assignment.photoIds, reason: assignment.reason }));
          if (rows.length > 0) await store.insert("slot_assignments", rows);
          return result;
        });
      };
      [matching] = await Promise.all([sortPhotos(), readText(hasFactsFor(allIndexes) ? [] : segments)]);
    } else {
      matching = matchingFromAnswers(flat, existingAnswers, photos);
      const trigger = request.trigger;
      segmentKeys = [];

      if (trigger.type === "new_photo") {
        await lookAtPhotos(photos.filter((photo) => photo.photoId === trigger.photoId && notAnalysed(photo)));
        // The consultant took this photo for this slot, so no model is asked where it belongs.
        const slot = flat.slots.find((candidate) => candidate.itemId === trigger.itemId && candidate.partId === trigger.partId);
        // The checklist says what a slot may hold. A photo for a slot that takes only PDFs or videos is analysed
        // and kept in the visit, but it is not put into that slot, whoever asked for it.
        if (slot && !acceptsPhotos(slot)) log.warn("A photo was sent for a slot that takes no photos, and was left unsorted", { event: "slot_type_refused", allowed: slot.allowedAttachmentType });
        if (slot && acceptsPhotos(slot)) {
          currentStep = "slot_matching";
          // A retake takes the place of the photos that were turned down, so a slot does not keep the bad shot behind the good one.
          const turnedDown = new Set(photos.filter((photo) => photo.quality?.usable === false).map((photo) => photo.photoId));
          matching = withPhotoInSlot(matching, slot, trigger.photoId, turnedDown);
          const assignment = matching.assignments.find((candidate) => candidate.slotId === slot.slotId)!;
          await store.insert("slot_assignments", [{ visitId, runId, itemId: slot.itemId, partId: slot.partId, photoIds: assignment.photoIds, reason: assignment.reason }]);
          // The new photo replaces whatever was in the slot before, also when a person had sorted it by hand.
          existingAnswers = existingAnswers.map((answer) => (answerKey(answer) === slot.slotId && answer.source === "human" ? { ...answer, source: "ai" as const } : answer));
          segmentKeys = [slot.segmentKey];
        }
      } else if (trigger.type === "new_text") {
        const indexes = new Set(trigger.segmentIndexes);
        // Voice notes and SMS replies usually arrive with their facts. Step 4 only runs when they did not.
        // The stored facts go along, so a new statement can replace an earlier one.
        if (!hasFactsFor(indexes)) await readText(segments.filter((segment) => indexes.has(segment.segmentIndex)), facts);
        const newFacts = facts.filter((fact) => fact.source.type === "transcript" && indexes.has(fact.source.segmentIndex));
        segmentKeys = segmentsTouchedBy(flat, existingAnswers, newFacts, facts);
      } else if (trigger.type === "new_facts") {
        const ids = new Set(trigger.factIds);
        segmentKeys = segmentsTouchedBy(flat, existingAnswers, facts.filter((fact) => ids.has(fact.factId)), facts);
      }

      // Items that a changed answer made visible have never been filled, so their segments are filled now.
      const hiddenNow = hiddenItemIds(flat, existingAnswers);
      const segmentOf = new Map(flat.items.map((item) => [item.itemId, item.segmentKey]));
      const appeared = existingAnswers.filter((answer) => answer.status === "hidden" && answer.type !== "Image" && answer.type !== "Signature" && !hiddenNow.has(answer.itemId));
      segmentKeys = unique([...segmentKeys, ...appeared.flatMap((answer) => segmentOf.get(answer.itemId) ?? [])]);
    }

    // A readable nameplate is looked up on the web once. The web fact can confirm or contradict the heating
    // fuel in step 6, never fill an item. The lookup is an extra: without Tavily it simply finds nothing.
    if (request.scope === "full" || request.trigger.type === "new_photo") {
      const nameplate = await checkNameplate(deps.partners, visitId, facts).catch(() => null);
      const webFact = nameplate?.fact;
      if (webFact && !facts.some((fact) => fact.factId === webFact.factId)) facts = [...facts, webFact];
    }

    const current = currentFacts(facts);
    const drafts: DraftAnswer[] =
      segmentKeys === undefined || segmentKeys.length > 0 ? await step("fill_items", async () => fillItems(ctx, { flat, facts: current, matching, existingAnswers, homeownerAskedItemIds: await homeownerAskedItemIds(store, visitId), ...(segmentKeys ? { segmentKeys } : {}) })) : [];

    const { answers } = await step("cross_check", () => crossCheck(ctx, { flat, drafts, facts: current, photos, matching, existingAnswers }));
    // Only changed answers are new rows. A human edit that arrived while the run was busy already holds the
    // next version number, so it is never overwritten.
    const storedVersion = new Map((await store.latestAnswers(visitId)).map((row) => [answerKey(row), row.version]));
    const newRows = answers.filter((answer) => answer.version > (storedVersion.get(answerKey(answer)) ?? 0));
    if (newRows.length > 0) await store.insert("answers", newRows);
    await emitMany(newRows.map((answer) => ({ type: "item_updated" as const, itemId: answer.itemId, ...(answer.type === "Image" ? { partId: answer.partId } : {}), status: answer.status })));

    const flags = await step("risk_flags", async () => {
      const result = await withSourceLinks(deps.partners, riskFlags({ flat, facts: current, answers, thresholds: deps.config.pipeline.risk }));
      if (result.length > 0) await store.insert("flags", result.map((flag) => ({ ...flag, visitId, runId })));
      return result;
    });

    const output = await step("output", () => buildOutput({ visitId, runId, flat, answers, flags, facts, photos, matching }));
    const durationMs = Date.now() - startedAt;
    await ctx.emit({ type: "run_completed", durationMs });
    log.info(`Run completed in ${durationMs}ms`, {
      event: "run_completed",
      scope: request.scope,
      trigger: triggerKind,
      durationMs,
      photos: photos.length,
      facts: facts.length,
      answers: answers.length,
      flags: flags.length,
    });
    // A CRM that listens hears which items this run changed (integrations/webhooks.ts).
    if (newRows.length > 0) publishVisitEvent(deps, { type: "items_changed", visitId, since: newRows.reduce((first, row) => (row.createdAt < first ? row.createdAt : first), newRows[0]!.createdAt) });
    // After every run the messages for what is still missing or unsure are written ahead, so asking the
    // homeowner is instant. It is an extra on the side: the run is done, and a failure here only means drafting
    // on demand. Loaded here and not at the top, because the outreach code itself starts runs.
    void import("../outreach/prepare")
      .then(({ prepareDrafts }) => prepareDrafts(deps, visitId, answers))
      .catch((error) => log.warn("Homeowner messages could not be prepared", { event: "outreach_prepare_failed", error }));
    return output;
  } catch (error) {
    log.error(`Run failed${currentStep ? ` in step ${currentStep}` : ""}`, {
      event: "run_failed",
      scope: request.scope,
      trigger: triggerKind,
      ...(currentStep ? { step: currentStep } : {}),
      durationMs: Date.now() - startedAt,
      error,
    });
    await ctx.emit({ type: "run_failed", ...(currentStep ? { step: currentStep } : {}), error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    running.delete(visitId);
    await deps.partners.locks.release(runKey(visitId)).catch((error) => log.warn("The run claim could not be given back", { event: "run_claim_release_failed", error }));
  }
}

/** The current output of a visit, built from stored rows without running anything. For the export route. */
export async function loadOutput(deps: Deps, visitId: string): Promise<Output> {
  const { store } = deps.partners;
  const visit = await store.getVisit(visitId);
  if (!visit) throw new VisitNotFoundError(visitId);
  const flat = flattenChecklist(JSON.parse(visit.checklistJson) as Checklist);
  const [photos, facts, answers] = await Promise.all([store.listPhotos(visitId), store.listFacts(visitId), store.latestAnswers(visitId)]);
  // Flags are plain rules over facts and answers, so they are worked out again here. That way a human edit
  // that was stored a moment ago already shows, and a flag that no longer applies is gone.
  const flags = await withSourceLinks(deps.partners, riskFlags({ flat, facts, answers, thresholds: deps.config.pipeline.risk }));
  const lastRun = answers.filter((answer) => answer.runId !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return buildOutput({ visitId, runId: lastRun?.runId ?? null, flat, answers, flags, facts, photos, matching: matchingFromAnswers(flat, answers, photos) });
}

// ---------------------------------------------------------------------------------------------------------
// Helpers for partial runs
// ---------------------------------------------------------------------------------------------------------

/** Adds the guidance link of each rule. Looked up once per rule and cached, and a flag without a link is fine. */
async function withSourceLinks(partners: Partners, flags: Flag[]): Promise<Flag[]> {
  return Promise.all(
    flags.map(async (flag) => {
      const sourceUrl = await ruleSourceUrl(partners, flag.ruleId).catch(() => undefined);
      return sourceUrl ? { ...flag, sourceUrl } : flag;
    }),
  );
}

function emptyMatching(flat: FlatChecklist): SlotMatching {
  return { assignments: [], emptySlotIds: flat.slots.map((slot) => slot.slotId), unsortedPhotoIds: [] };
}

/** Rebuilds "which photo sits in which slot" from the stored slot answers, so a partial run needs no model for it. */
export function matchingFromAnswers(flat: FlatChecklist, answers: Answer[], photos: PhotoRecord[]): SlotMatching {
  const bySlot = new Map(answers.flatMap((answer) => (answer.type === "Image" ? [[answerKey(answer), answer] as const] : [])));
  const assignments = flat.slots.flatMap((slot) => {
    const photoIds = bySlot.get(slot.slotId)?.value.photoIds ?? [];
    return photoIds.length > 0 ? [{ slotId: slot.slotId, itemId: slot.itemId, partId: slot.partId, photoIds, reason: null }] : [];
  });
  const sorted = new Set(assignments.flatMap((assignment) => assignment.photoIds));
  return {
    assignments,
    emptySlotIds: flat.slots.filter((slot) => !assignments.some((assignment) => assignment.slotId === slot.slotId)).map((slot) => slot.slotId),
    unsortedPhotoIds: photos.filter((photo) => !sorted.has(photo.photoId) && photo.duplicateOfPhotoId === null).map((photo) => photo.photoId),
  };
}

/**
 * Puts a photo first in a slot and keeps the slot within its maxAttachments. Photos of the slot that are in
 * `replaced` (the ones the photo check turned down) leave it and are unsorted again: the new photo is their retake.
 */
export function withPhotoInSlot(matching: SlotMatching, slot: FlatChecklist["slots"][number], photoId: string, replaced: ReadonlySet<string> = new Set()): SlotMatching {
  if (!acceptsPhotos(slot)) return matching;
  const before = matching.assignments.find((assignment) => assignment.slotId === slot.slotId);
  const earlier = before?.photoIds ?? [];
  const photoIds = unique([photoId, ...earlier.filter((id) => !replaced.has(id))]).slice(0, Math.max(1, slot.maxAttachments));
  const left = earlier.filter((id) => !photoIds.includes(id));
  const assignment = { slotId: slot.slotId, itemId: slot.itemId, partId: slot.partId, photoIds, reason: "Taken for this slot with the guided camera." };
  return {
    assignments: [...matching.assignments.filter((candidate) => candidate.slotId !== slot.slotId), assignment],
    emptySlotIds: matching.emptySlotIds.filter((id) => id !== slot.slotId),
    unsortedPhotoIds: unique([...matching.unsortedPhotoIds.filter((id) => id !== photoId), ...left]),
  };
}

const stems = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4)
    .map((word) => word.slice(0, 5));
/** Words in fact keys that say nothing about the topic. */
const EMPTY_STEMS = new Set(stems("note other needed present planned wanted possible details visible count number type"));

/**
 * The segments a few new facts (a voice note, an SMS reply) can change, found without a model:
 *   1. segments with an answer that already rests on a fact of the same key, and
 *   2. segments with an open item whose wording shares a word with the fact key ("date of birth", "passage").
 * When neither finds anything, every segment that still has an open item is filled again.
 */
export function segmentsTouchedBy(flat: FlatChecklist, answers: Answer[], newFacts: Fact[], allFacts: Fact[]): string[] {
  if (newFacts.length === 0) return [];
  const keys = new Set(newFacts.map((fact) => conflictKeyOf(fact.key)));
  const factsById = new Map(allFacts.map((fact) => [fact.factId, fact]));
  const answerOf = new Map(answers.map((answer) => [answerKey(answer), answer]));
  const keyStems = new Set([...keys].flatMap((key) => stems(key.replaceAll("_", " "))).filter((stem) => !EMPTY_STEMS.has(stem)));

  const touched = new Set<string>();
  const open = new Set<string>();
  for (const item of flat.items) {
    if (item.type !== "Radio" && item.type !== "Checkbox" && item.type !== "Freetext") continue;
    const answer = answerOf.get(item.itemId);
    if (answer?.source === "human" || answer?.status === "hidden") continue;
    if (answer?.evidenceFactIds.some((id) => keys.has(conflictKeyOf(factsById.get(id)?.key ?? "building_note")))) touched.add(item.segmentKey);
    if (answer && answer.status === "filled") continue;
    open.add(item.segmentKey);
    const wording = stems([item.title, item.description, ...item.options.map((option) => option.text)].join(" "));
    if (wording.some((stem) => keyStems.has(stem))) touched.add(item.segmentKey);
  }
  const result = touched.size > 0 ? touched : open;
  return flat.segments.map((segment) => segment.segmentKey).filter((key) => result.has(key));
}

/** The items a message to the homeowner really asked about. A draft that never went out asks nothing. */
async function homeownerAskedItemIds(store: Pick<Partners["store"], "listOutreach">, visitId: string): Promise<Set<string>> {
  return new Set((await store.listOutreach(visitId)).filter((request) => request.status !== "draft").map((request) => request.itemId));
}
