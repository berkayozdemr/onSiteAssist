import { OutputSchema, type Answer, type Checklist, type HumanEdit } from "@onsite/shared";
import { exampleChecklist, sampleFacts, sampleOutput, samplePhotos, sampleProgress } from "@onsite/shared/fixtures";
import { describe, expect, it } from "vitest";
import { runStateOf } from "./repo";
import { sampleAnswers } from "./sample";
import { EditError, applyHumanEdit, buildVisitOutput, countStatuses, findItem } from "./view";

const TILE_TYPE = "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b";
const BEAVER_TAIL = "1b6d6905-c58b-4505-88e7-330c4eeaa753";
const HOT_WATER = "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a";
const now = "2026-11-28T16:00:00.000Z";

const answers = sampleAnswers(sampleOutput, "r_sample", () => 0, now);
const build = (rows: Answer[]) =>
  buildVisitOutput({ visitId: "v_sample", checklist: exampleChecklist, answers: rows, facts: sampleFacts, flags: sampleOutput.flags, photos: samplePhotos });
const item = (id: string) => findItem(exampleChecklist as Checklist, id)!;
const edit = (id: string, change: HumanEdit, previous = answers.find((answer) => answer.itemId === id)) =>
  applyHumanEdit({ visitId: "v_sample", item: item(id), edit: change, previous, now });

describe("buildVisitOutput", () => {
  it("is null while the visit has no answers", () => {
    expect(build([])).toBeNull();
  });

  it("rebuilds the sample output from answer rows and facts", () => {
    const output = build(answers)!;
    expect(() => OutputSchema.parse(output)).not.toThrow();
    expect(output.items).toEqual(sampleOutput.items);
    expect(output.unsortedPhotoIds).toEqual(sampleOutput.unsortedPhotoIds);
    expect(output.runId).toBe("r_sample");
  });

  it("counts items and photo slots per status", () => {
    const counts = countStatuses(build(answers)!);
    expect(counts.conflict).toBe(1);
    expect(counts.filled + counts.needs_human + counts.missing + counts.conflict + counts.hidden).toBe(64);
  });
});

describe("applyHumanEdit", () => {
  it("picking the other side of a conflict keeps that side's evidence", () => {
    const next = edit(TILE_TYPE, { type: "Radio", partId: BEAVER_TAIL });
    expect(next).toMatchObject({ status: "filled", source: "human", confidence: 1, version: 2, runId: null, evidenceFactIds: ["f_t13"] });
    const shown = build([...answers.filter((answer) => answer.itemId !== TILE_TYPE), next])!.items[TILE_TYPE]!;
    expect(shown).toMatchObject({ type: "Radio", status: "filled", value: { partId: BEAVER_TAIL, text: "Beaver tail" } });
    expect("alternatives" in shown && shown.alternatives).toBeFalsy();
  });

  it("confirming the suggested side keeps its evidence", () => {
    const previous = answers.find((answer) => answer.itemId === TILE_TYPE)!;
    const partId = previous.type === "Radio" ? previous.value!.partId : "";
    expect(edit(TILE_TYPE, { type: "Radio", partId }).evidenceFactIds).toEqual(previous.evidenceFactIds);
  });

  it("clearing a value makes the item missing", () => {
    expect(edit(TILE_TYPE, { type: "Radio", partId: null })).toMatchObject({ status: "missing", value: null, evidenceFactIds: [] });
    expect(edit(HOT_WATER, { type: "Checkbox", partIds: [] })).toMatchObject({ status: "missing", value: null });
  });

  it("starts at version 1 when the item has no answer yet", () => {
    const first = applyHumanEdit({ visitId: "v_sample", item: item(TILE_TYPE), edit: { type: "Radio", partId: BEAVER_TAIL }, previous: undefined, now });
    expect(first.version).toBe(1);
  });

  it("rejects an option of another item and an edit of the wrong type", () => {
    expect(() => edit(TILE_TYPE, { type: "Radio", partId: "nope" })).toThrow(EditError);
    expect(() => edit(HOT_WATER, { type: "Checkbox", partIds: [BEAVER_TAIL] })).toThrow(EditError);
    expect(() => edit(TILE_TYPE, { type: "Freetext", text: "x" })).toThrow(EditError);
  });
});

describe("runStateOf", () => {
  const at = (index: number) => sampleProgress[index]!;
  it("reads the state of a run from its last event", () => {
    expect(runStateOf(null)).toBeNull();
    expect(runStateOf(sampleProgress.at(-1)!)).toEqual({ runId: "r_sample", status: "completed" });
    expect(runStateOf(at(3), Date.parse(at(3).at) + 1000)?.status).toBe("running");
  });
  it("treats a run with no progress for ten minutes as failed", () => {
    expect(runStateOf(at(3), Date.parse(at(3).at) + 11 * 60 * 1000)?.status).toBe("failed");
  });
});
