import { createMemoryLocks } from "../partners/locks";
import { OutputSchema, ProgressEventSchema, type Answer, type Fact, type TranscriptSegment } from "@onsite/shared";
import { exampleChecklist, sampleFacts, samplePhotos } from "@onsite/shared/fixtures";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Partners } from "../partners";
import { flattenChecklist } from "./01-flatten";
import { loadOutput, runPipeline, RunInProgressError, segmentsTouchedBy, startRun, VisitNotFoundError } from "./run";
import { fakeGemini, fakeStore, photo, photoFact, saidFact, testChecklist, testConfig, type Script } from "./testing";
import type { SlotMatching } from "./types";

// Steps 2, 3 and 4 belong to other modules. Here they are stand-ins that record how they were called.
const steps = vi.hoisted(() => ({ analyzePhotos: vi.fn(), matchPhotosToSlots: vi.fn(), understandTranscript: vi.fn() }));
vi.mock("./02-photo-vision", () => ({ analyzePhotos: steps.analyzePhotos }));
vi.mock("./03-slot-matching", () => ({ matchPhotosToSlots: steps.matchPhotosToSlots }));
vi.mock("./04-transcript", async (original) => ({ ...(await original<typeof import("./04-transcript")>()), understandTranscript: steps.understandTranscript }));

// Writing the homeowner messages ahead is an extra that runs on the side after every run. It has tests of its own.
const prepare = vi.hoisted(() => ({ prepareDrafts: vi.fn(async () => 0) }));
vi.mock("../outreach/prepare", () => prepare);

const config = testConfig();
const flat = flattenChecklist(testChecklist);
const hp = saidFact("heat_pump_planned", "yes", { segment: 3 });
const roof = photoFact("roof_material", "fibre_cement", "p_roof");
const tileSeen = photoFact("tile_type", "pantile", "p_roof");
const tileSaid = saidFact("tile_type", "flat_tile", { segment: 5 });
const facts = [hp, roof, tileSeen, tileSaid];
const photos = [photo("p_roof"), photo("p_misc")];
const matching: SlotMatching = { assignments: [{ slotId: "roof:roof.surface", itemId: "roof", partId: "roof.surface", photoIds: ["p_roof"], reason: "Shows the roof." }], emptySlotIds: ["roof:roof.tile", "heating:heating.nameplate"], unsortedPhotoIds: ["p_misc"] };
const script: Script = { "want a heat pump": { option: 1, factIds: [hp.factId] }, "Tile type": { option: 2, factIds: [tileSaid.factId] }, "Is there a garden": { option: 1, factIds: [hp.factId] } };

function setup(seed: Parameters<typeof fakeStore>[0] = {}, fillScript: Script = script) {
  const db = fakeStore({ checklist: testChecklist, photos, facts, ...seed });
  const gemini = fakeGemini(fillScript);
  const deps = { config, partners: { store: db.store, gemini: gemini.client, locks: createMemoryLocks() } as Partners };
  return { deps, db, gemini };
}

beforeEach(() => {
  for (const step of Object.values(steps)) step.mockReset();
  steps.matchPhotosToSlots.mockResolvedValue(matching);
  steps.analyzePhotos.mockResolvedValue([]);
  steps.understandTranscript.mockResolvedValue({ segments: [], facts: [] });
});

describe("run.ts: full run", () => {
  it("runs the steps in order and returns an output that matches the contract", async () => {
    const { deps, db, gemini } = setup();
    const output = OutputSchema.parse(await runPipeline(deps, { scope: "full", visitId: "v_test" }));

    expect(Object.keys(output.items).sort()).toEqual(flat.items.filter((item) => item.type !== "Title").map((item) => item.itemId).sort());
    expect(output.items.wants_hp).toMatchObject({ status: "filled", value: { text: "Yes" }, evidence: [{ type: "transcript", segment: 3, factId: hp.factId }] });
    // The photo beats what was said, the conflict stays visible, and the other side is kept.
    expect(output.items.tile).toMatchObject({ status: "conflict", value: { text: "Pantile" }, alternatives: [{ value: { text: "Flat tile" }, evidence: [{ type: "transcript", segment: 5 }] }] });
    expect(output.items.roof).toMatchObject({ parts: { "roof.surface": { status: "filled", photoIds: ["p_roof"] }, "roof.tile": { status: "missing", photoIds: [] } } });
    expect(output.items.sign).toMatchObject({ type: "Signature", status: "needs_human" });
    expect(output.flags.map((flag) => flag.ruleId)).toEqual(["possible_asbestos"]);
    expect(output.unsortedPhotoIds).toEqual(["p_misc"]);
    expect(output.photos).toEqual([{ photoId: "p_misc", fileName: "p_misc.jpg", usable: true }, { photoId: "p_roof", fileName: "p_roof.jpg", usable: true }]);

    // Photos were already analysed and there is no transcript to read, so steps 2 and 4 cost nothing.
    expect(steps.analyzePhotos).not.toHaveBeenCalled();
    expect(steps.understandTranscript).not.toHaveBeenCalled();
    expect(gemini.prompts).toHaveLength(3);

    expect(db.tables.answers).toHaveLength(11);
    expect(db.tables.flags).toMatchObject([{ ruleId: "possible_asbestos", visitId: "v_test", runId: output.runId }]);
    expect(db.tables.slot_assignments).toHaveLength(1);
    const events = ProgressEventSchema.array().parse(db.tables.progress_events);
    expect(events.map((event) => event.seq)).toEqual(events.map((_, index) => index + 1));
    expect(events[0]).toMatchObject({ type: "run_started", scope: "full" });
    expect(events.at(-1)!.type).toBe("run_completed");
    expect(events.flatMap((event) => (event.type === "step_completed" ? [event.step] : []))).toEqual(["flatten", "slot_matching", "fill_items", "cross_check", "risk_flags", "output"]);
    expect(events.filter((event) => event.type === "item_updated")).toHaveLength(11);
  });

  it("analyses new photos and reads a new transcript once, and stores what comes back", async () => {
    const fresh = { ...photo("p_new"), analyzedAt: null, category: null, caption: null, quality: null, model: null };
    const segment: TranscriptSegment = { visitId: "v_test", segmentIndex: 0, speaker: "Speaker 1", speakerRole: "unknown", text: "We want a wallbox.", timeSeconds: 1, origin: "meeting" };
    const wallbox = saidFact("existing_wallbox", "yes", { segment: 0 });
    const { deps, db } = setup({ photos: [...photos, fresh], facts: [roof], segments: [segment] });
    steps.analyzePhotos.mockResolvedValue([{ photo: photo("p_new"), facts: [photoFact("existing_pv", "yes", "p_new")] }]);
    steps.understandTranscript.mockResolvedValue({ segments: [{ ...segment, speakerRole: "homeowner" }], facts: [wallbox] });

    const output = await runPipeline(deps, { scope: "full", visitId: "v_test" });
    expect(steps.analyzePhotos.mock.calls[0]![1].map((entry: { photoId: string }) => entry.photoId)).toEqual(["p_new"]);
    expect(steps.understandTranscript.mock.calls[0]![1]).toEqual([segment]);
    expect(output.flags.map((flag) => flag.ruleId)).toEqual(["possible_asbestos", "existing_pv_or_solar_thermal", "existing_wallbox"]);
    expect(db.tables.facts).toHaveLength(3);

    // A second full run finds everything analysed and writes no new answer rows.
    const rows = db.tables.answers.length;
    await runPipeline(deps, { scope: "full", visitId: "v_test" });
    expect(steps.analyzePhotos).toHaveBeenCalledTimes(1);
    expect(steps.understandTranscript).toHaveBeenCalledTimes(1);
    expect(db.tables.answers).toHaveLength(rows);
  });

  it("stores run_failed with the step and frees the visit when a step throws", async () => {
    const { deps, db } = setup();
    steps.matchPhotosToSlots.mockRejectedValue(new Error("boom"));
    await expect(runPipeline(deps, { scope: "full", visitId: "v_test" })).rejects.toThrow("boom");
    expect(db.tables.progress_events.at(-1)).toMatchObject({ type: "run_failed", step: "slot_matching", error: "boom" });
    steps.matchPhotosToSlots.mockResolvedValue(matching);
    await expect(runPipeline(deps, { scope: "full", visitId: "v_test" })).resolves.toBeTruthy();
  });

  it("refuses a second run for the same visit while one is in progress", async () => {
    const { deps } = setup();
    let release!: (value: SlotMatching) => void;
    steps.matchPhotosToSlots.mockReturnValue(new Promise<SlotMatching>((resolve) => (release = resolve)));
    const first = runPipeline(deps, { scope: "full", visitId: "v_test" });
    expect(() => startRun(deps, { scope: "full", visitId: "v_test" })).toThrow(RunInProgressError);
    await expect(runPipeline(deps, { scope: "full", visitId: "v_test" })).rejects.toThrow(RunInProgressError);
    release(matching);
    await first;
    expect(startRun(deps, { scope: "full", visitId: "v_test" })).toMatchObject({ visitId: "v_test", runId: expect.stringMatching(/^r_/) });
    await vi.waitFor(() => expect(() => startRun(deps, { scope: "full", visitId: "v_test" })).not.toThrow());
  });

  it("fails clearly for a visit that does not exist", async () => {
    const { deps } = setup();
    await expect(runPipeline(deps, { scope: "full", visitId: "v_nope" })).rejects.toThrow(VisitNotFoundError);
    await expect(loadOutput(deps, "v_nope")).rejects.toThrow(VisitNotFoundError);
  });
});

describe("run.ts: partial runs for the fix loop", () => {
  const afterFullRun = async (fillScript: Script = script) => {
    const world = setup({}, fillScript);
    await runPipeline(world.deps, { scope: "full", visitId: "v_test" });
    world.gemini.prompts.length = 0;
    for (const step of Object.values(steps)) step.mockClear();
    return world;
  };
  const humanEdit = (db: ReturnType<typeof fakeStore>, itemId: string, partId: string, text: string) => {
    const before = db.tables.answers.filter((answer) => answer.itemId === itemId).at(-1)!;
    db.tables.answers.push({ ...before, type: "Radio", version: before.version + 1, status: "filled", value: { partId, text }, confidence: 1, evidenceFactIds: [], source: "human", note: null, runId: null } as Answer);
  };

  it("human edit: no model call, the conflict is settled, flags and show/hide are recomputed", async () => {
    const { deps, db, gemini } = await afterFullRun();
    humanEdit(db, "tile", "tile.flat_tile", "Flat tile");
    humanEdit(db, "distance", "distance._5_m", "< 5 m");
    const rows = db.tables.answers.length;

    prepare.prepareDrafts.mockClear();
    const output = await runPipeline(deps, { scope: "partial", visitId: "v_test", trigger: { type: "human_edit", itemId: "tile" } });
    // A partial run prepares the homeowner messages too, not only a full one.
    await vi.waitFor(() => expect(prepare.prepareDrafts).toHaveBeenCalledWith(deps, "v_test", expect.any(Array)));
    expect(gemini.prompts).toHaveLength(0);
    expect(steps.matchPhotosToSlots).not.toHaveBeenCalled();
    expect(output.items.tile).toMatchObject({ status: "filled", source: "human", value: { text: "Flat tile" } });
    expect(output.flags.map((flag) => flag.ruleId)).toEqual(["possible_asbestos", "heat_pump_near_neighbours"]);
    expect(db.tables.answers).toHaveLength(rows);
    expect(output.items.roof).toMatchObject({ parts: { "roof.surface": { photoIds: ["p_roof"] } } });
    expect(output.unsortedPhotoIds).toEqual(["p_misc"]);
  });

  it("human edit that hides a block: its items turn hidden, and visible again when the edit is undone", async () => {
    const { deps, db, gemini } = await afterFullRun();
    humanEdit(db, "wants_hp", "wants_hp.no", "No");
    const hiddenRun = await runPipeline(deps, { scope: "partial", visitId: "v_test", trigger: { type: "human_edit", itemId: "wants_hp" } });
    expect(["distance", "has_garden", "garden_note", "sign", "passage"].map((id) => (hiddenRun.items[id] as { status: string }).status)).toEqual(Array(5).fill("hidden"));
    expect(hiddenRun.items.heating).toMatchObject({ parts: { "heating.nameplate": { status: "hidden" } } });
    expect(gemini.prompts).toHaveLength(0);

    humanEdit(db, "wants_hp", "wants_hp.yes", "Yes");
    const shownRun = await runPipeline(deps, { scope: "partial", visitId: "v_test", trigger: { type: "human_edit", itemId: "wants_hp" } });
    // The block is back, so its two segments are filled again: two calls, not a whole run.
    expect(gemini.prompts).toHaveLength(2);
    expect(shownRun.items.has_garden).toMatchObject({ status: "filled", value: { text: "Yes" } });
    expect(shownRun.items.sign).toMatchObject({ status: "needs_human" });
    const versions = db.tables.answers.filter((answer) => answer.itemId === "has_garden").map((answer) => [answer.version, answer.status]);
    expect(versions).toEqual([[1, "filled"], [2, "hidden"], [3, "filled"]]);
  });

  it("new photo: goes into its slot without a matching call and refills only that slot's segment", async () => {
    const { deps, db, gemini } = await afterFullRun();
    db.tables.photos.push({ ...photo("p_tile"), origin: "guided_camera", analyzedAt: null });
    steps.analyzePhotos.mockResolvedValue([{ photo: { ...photo("p_tile"), origin: "guided_camera" }, facts: [photoFact("tile_type", "pantile", "p_tile")] }]);

    const output = await runPipeline(deps, { scope: "partial", visitId: "v_test", trigger: { type: "new_photo", photoId: "p_tile", itemId: "roof", partId: "roof.tile" } });
    expect(steps.analyzePhotos).toHaveBeenCalledTimes(1);
    expect(steps.matchPhotosToSlots).not.toHaveBeenCalled();
    expect(gemini.prompts).toHaveLength(1);
    expect(gemini.prompts[0]).toContain("Section: Basics");
    expect(output.items.roof).toMatchObject({ parts: { "roof.tile": { status: "filled", photoIds: ["p_tile"] }, "roof.surface": { status: "filled", photoIds: ["p_roof"] } } });
    expect(db.tables.answers.filter((answer) => answer.type === "Image" && answer.partId === "roof.tile").map((answer) => answer.version)).toEqual([1, 2]);
    expect(db.tables.progress_events.filter((event) => event.type === "item_updated" && event.runId === output.runId)).toMatchObject([
      // The new photo also adds a fact to the tile answer of the same segment.
      { itemId: "tile", status: "conflict" },
      { itemId: "roof", partId: "roof.tile", status: "filled" },
    ]);
    expect(db.tables.progress_events.find((event) => event.type === "run_started" && event.runId === output.runId)).toMatchObject({ scope: "partial" });
  });

  it("new text with its facts (voice note, SMS reply): no step 4, only the touched segment is refilled", async () => {
    const { deps, db, gemini } = await afterFullRun();
    const note = saidFact("narrowest_passage_width_cm", "71", { role: "consultant", certainty: "measured", segment: 40, origin: "voice_note" });
    db.tables.facts.push(note);
    gemini.prompts.length = 0;
    const world = { ...deps, partners: { ...deps.partners, gemini: fakeGemini({ ...script, "Narrowest passage": { text: "71 cm wide.", factIds: [note.factId] } }).client } };

    const output = await runPipeline(world, { scope: "partial", visitId: "v_test", trigger: { type: "new_text", segmentIndexes: [40] } });
    expect(steps.understandTranscript).not.toHaveBeenCalled();
    expect(output.items.passage).toMatchObject({ status: "filled", value: { text: "71 cm wide." }, evidence: [{ type: "transcript", segment: 40 }] });
    const changed = db.tables.answers.filter((answer) => answer.runId === output.runId).map((answer) => answer.itemId);
    expect(changed).toEqual(["passage"]);
  });

  it("new text without facts: step 4 reads just the new segments first", async () => {
    const { deps, db } = await afterFullRun();
    const sms: TranscriptSegment = { visitId: "v_test", segmentIndex: 41, speaker: "Homeowner", speakerRole: "homeowner", text: "Stairs are steep.", timeSeconds: null, origin: "sms" };
    db.tables.transcript_segments.push(sms);
    steps.understandTranscript.mockResolvedValue({ segments: [sms], facts: [saidFact("steep_stairs", "yes", { segment: 41, origin: "sms" })] });
    const output = await runPipeline(deps, { scope: "partial", visitId: "v_test", trigger: { type: "new_text", segmentIndexes: [41] } });
    expect(steps.understandTranscript.mock.calls[0]![1]).toEqual([sms]);
    // The stored facts go along so the new statement can replace an earlier one.
    expect(steps.understandTranscript.mock.calls[0]![2].priorFacts.length).toBeGreaterThan(0);
    expect(output.flags.map((flag) => flag.ruleId)).toContain("tight_access");
  });

  it("new facts (a measurement): only the segment they touch is filled again, and the measurement is the evidence", async () => {
    const { deps, db, gemini } = await afterFullRun();
    const measured: Fact = {
      ...saidFact("narrowest_passage_width_cm", "71"),
      confidence: 0.84,
      source: { type: "measurement", method: "photo_reference", tolerance: 0.06, photoId: "p_misc", reference: { kind: "folding_rule", label: "Folding rule, fully open", lengthCm: 200, line: { a: { x: 0.1, y: 0.8 }, b: { x: 0.9, y: 0.8 } } }, line: { a: { x: 0.3, y: 0.5 }, b: { x: 0.6, y: 0.5 } }, placedBy: "human" },
    };
    db.tables.facts.push(measured);
    gemini.prompts.length = 0;
    const filler = fakeGemini({ ...script, "Narrowest passage": { text: "71 cm wide.", factIds: [measured.factId] } });
    const world = { ...deps, partners: { ...deps.partners, gemini: filler.client } };

    const output = OutputSchema.parse(await runPipeline(world, { scope: "partial", visitId: "v_test", trigger: { type: "new_facts", factIds: [measured.factId] } }));
    expect(steps.understandTranscript).not.toHaveBeenCalled();
    expect(steps.analyzePhotos).not.toHaveBeenCalled();
    expect(output.items.passage).toMatchObject({ status: "filled", confidence: 0.84, value: { text: "71 cm wide." }, evidence: [{ type: "measurement", method: "photo_reference", photoId: "p_misc", fact: "narrowest_passage_width_cm = 71" }] });
    expect(filler.prompts.join("\n")).toContain("measurement: Measured in a photo against folding rule, fully open (200 cm), within about 6 percent");
    expect(db.tables.answers.filter((answer) => answer.runId === output.runId).map((answer) => answer.itemId)).toEqual(["passage"]);
    // 71 cm is below the 80 cm line, so the measurement alone raises the access flag.
    expect(output.flags.map((flag) => flag.ruleId)).toContain("tight_access");
  });

  it("export: rebuilds the same output from stored rows without running anything", async () => {
    const { deps, gemini } = await afterFullRun();
    const output = OutputSchema.parse(await loadOutput(deps, "v_test"));
    expect(gemini.prompts).toHaveLength(0);
    expect(output.items.tile).toMatchObject({ status: "conflict", value: { text: "Pantile" } });
    expect(output.flags.map((flag) => flag.ruleId)).toEqual(["possible_asbestos"]);
    expect(output.unsortedPhotoIds).toEqual(["p_misc"]);
    expect(output.runId).toMatch(/^r_/);
  });
});

describe("which segments a new fact touches", () => {
  const answer = (itemId: string, status: Answer["status"], evidenceFactIds: string[] = []): Answer => ({ visitId: "v_test", itemId, type: "Freetext", version: 1, status, value: null, confidence: 0, evidenceFactIds, source: "ai", note: null, runId: "r_0", createdAt: "2026-11-28T16:00:00.000Z" });
  it("finds them by shared evidence key, then by wording, then falls back to every open segment", () => {
    const old = saidFact("narrowest_passage_width_cm", "80");
    const filled = flat.items.filter((item) => item.fillable && item.type !== "Image").map((item) => answer(item.itemId, "filled"));
    const withEvidence = filled.map((entry) => (entry.itemId === "passage" ? answer("passage", "filled", [old.factId]) : entry));
    expect(segmentsTouchedBy(flat, withEvidence, [saidFact("narrowest_passage_width_cm", "71")], [old])).toEqual(["b1.s1"]);

    const open = filled.map((entry) => (entry.itemId === "distance" || entry.itemId === "tile" ? answer(entry.itemId, "missing") : entry));
    expect(segmentsTouchedBy(flat, open, [saidFact("hp_neighbour_distance_m", "4")], [])).toEqual(["b1.s0"]);
    expect(segmentsTouchedBy(flat, open, [saidFact("customer_date_of_birth", "1970-01-01")], [])).toEqual(["b0.s0", "b1.s0"]);
    expect(segmentsTouchedBy(flat, open, [], [])).toEqual([]);
  });
});

describe("the sample visit on Reonic's example checklist", () => {
  it("runs end to end on the sample facts and raises the old meter cabinet flag", async () => {
    const db = fakeStore({ checklist: exampleChecklist, photos: samplePhotos, facts: sampleFacts.map((fact) => ({ ...fact, visitId: "v_test" })) });
    const gemini = fakeGemini({ "Tile type": { option: 4, factIds: ["f_p08"] }, "Meter cabinet replacement": { option: 1, factIds: ["f_t16"] }, "smart energy management": { option: 1, factIds: ["f_t20"] } });
    steps.matchPhotosToSlots.mockResolvedValue({ assignments: [], emptySlotIds: [], unsortedPhotoIds: [] });
    const output = OutputSchema.parse(await runPipeline({ config, partners: { store: db.store, gemini: gemini.client, locks: createMemoryLocks() } as Partners }, { scope: "full", visitId: "v_test" }));

    // One call per segment: nine segments, nine calls.
    expect(gemini.prompts).toHaveLength(9);
    expect(Object.keys(output.items)).toHaveLength(62);
    const statusOf = (title: string) => Object.values(output.items).find((item) => item.title === title) as { status: string };
    expect(statusOf("Tile type").status).toBe("conflict");
    expect(statusOf("Meter cabinet replacement").status).toBe("filled");
    expect(statusOf("Does the customer want smart energy management?").status).toBe("needs_human");
    expect(statusOf("Ownership").status).toBe("missing");
    expect(Object.values(output.items).filter((item) => item.type === "Signature").map((item) => (item as { status: string }).status)).toEqual(Array(7).fill("needs_human"));
    // The measured 72 cm passage is below the provisional 80 cm default.
    expect(output.flags.map((flag) => flag.ruleId)).toEqual(["old_meter_cabinet", "weak_main_fuse", "tight_access"]);
  });
});
