import type { Answer } from "@onsite/shared";
import { describe, expect, it } from "vitest";
import { flattenChecklist } from "./01-flatten";
import { fillItems } from "./05-fill-items";
import { fakeGemini, photoFact, saidFact, testChecklist, testContext, webFact, type Script } from "./testing";
import type { SlotMatching } from "./types";

const flat = flattenChecklist(testChecklist);
const noPhotos: SlotMatching = { assignments: [], emptySlotIds: flat.slots.map((slot) => slot.slotId), unsortedPhotoIds: [] };
const hp = saidFact("heat_pump_planned", "yes");
const seenTile = photoFact("tile_type", "frankfurt_pan", "p_1", { confidence: 0.8 });
const web = webFact("heating_fuel", "oil");
const facts = [hp, seenTile, web];

async function fill(script: Script, options: { existingAnswers?: Answer[]; segmentKeys?: string[] } = {}) {
  const gemini = fakeGemini(script);
  const ctx = testContext({ gemini: gemini.client });
  const drafts = await fillItems(ctx, { flat, facts, matching: noPhotos, existingAnswers: options.existingAnswers ?? [], ...(options.segmentKeys ? { segmentKeys: options.segmentKeys } : {}) });
  return { drafts, prompts: gemini.prompts, byId: Object.fromEntries(drafts.map((draft) => [draft.itemId, draft])), events: ctx.events };
}
const asked = (prompts: string[]) => prompts.flatMap((prompt) => [...prompt.matchAll(/^I\d+ \[\w+\] (.*)$/gm)].map((found) => found[1]!));

describe("step 5: fill items", () => {
  it("makes one call per visible segment and skips a block that is hidden", async () => {
    const { prompts, drafts } = await fill({ "want a heat pump": { option: 2, factIds: [hp.factId] } });
    expect(prompts).toHaveLength(1);
    expect(asked(prompts)).toEqual(["Does the customer want a heat pump?", "Tile type", "How is hot water supplied?"]);
    expect(drafts.map((draft) => draft.itemId)).toEqual(["wants_hp", "tile", "hot_water"]);
  });

  it("fills in checklist order: a later segment sees the answers that show or hide it", async () => {
    const { prompts, byId } = await fill({ "want a heat pump": { option: 1, factIds: [hp.factId] }, "Is there a garden": { option: 2, factIds: [hp.factId] } });
    // Basics, then Outdoor. Indoor is hidden by "garden = No", so it costs no call.
    expect(prompts).toHaveLength(2);
    // The garden note depends on an answer of the same call, so it is asked and step 6 decides.
    expect(asked([prompts[1]!])).toEqual(["How far is the heat pump's location from neighbouring buildings?", "Is there a garden?", "Notes about the garden"]);
    expect(byId.passage).toBeUndefined();
    expect(byId.wants_hp).toMatchObject({ type: "Radio", value: { partId: "wants_hp.yes", text: "Yes" }, evidenceFactIds: [hp.factId] });
  });

  it("maps option numbers to part ids and gives the model the facts, not the photos", async () => {
    const { byId, prompts } = await fill({ "Tile type": { option: 4, factIds: [seenTile.factId], confidence: 0.95 }, "hot water": { options: [2, 1, 2], factIds: [hp.factId] } });
    expect(byId.tile).toMatchObject({ value: { partId: "tile.frankfurt_pan_tile", text: "Frankfurt pan tile" } });
    expect(byId.hot_water!.value).toEqual({ partIds: ["hot_water.instant", "hot_water.tank"], texts: ["Instantaneous water heater", "Hot water storage tank"] });
    expect(prompts[0]).toContain(`${seenTile.factId} | tile_type = frankfurt_pan | photo p_1 | confidence 0.80`);
    expect(prompts[0]).toContain("# About the house");
    expect(prompts[0]).toContain("    4. Frankfurt pan tile");
    expect(prompts[0]).not.toContain("tile.frankfurt_pan_tile");
  });

  it("caps the confidence at the best fact behind the answer", async () => {
    const { byId } = await fill({ "Tile type": { option: 4, factIds: [seenTile.factId], confidence: 0.99 }, "want a heat pump": { option: 1, factIds: [hp.factId], confidence: 7 } });
    expect(byId.tile!.confidence).toBe(0.8);
    expect(byId.wants_hp!.confidence).toBe(0.9);
  });

  it("rejects options and facts that do not exist, and answers without evidence", async () => {
    const { byId } = await fill({
      "Tile type": { option: 9, factIds: [seenTile.factId] },
      "want a heat pump": { option: 1, factIds: ["f_made_up"] },
      "hot water": { options: [1, 7], factIds: [hp.factId, "f_made_up"] },
    });
    expect(byId.tile).toMatchObject({ value: null, evidenceFactIds: [], confidence: 0 });
    expect(byId.wants_hp).toMatchObject({ value: null, evidenceFactIds: [] });
    expect(byId.hot_water).toMatchObject({ value: { partIds: ["hot_water.tank"] }, evidenceFactIds: [hp.factId] });
  });

  it("never fills an item from a web fact alone", async () => {
    expect((await fill({ "Tile type": { option: 5, factIds: [web.factId] } })).byId.tile!.value).toBeNull();
    expect((await fill({ "Tile type": { option: 5, factIds: [web.factId, seenTile.factId] } })).byId.tile).toMatchObject({ value: { text: "Other" }, evidenceFactIds: [web.factId, seenTile.factId] });
  });

  it("keeps alternatives that hold up and differ from the main value", async () => {
    const { byId } = await fill({ "Tile type": { option: 4, factIds: [seenTile.factId], alternatives: [{ option: 1, factIds: [hp.factId] }, { option: 4, factIds: [hp.factId] }, { option: 2, factIds: [] }] } });
    expect(byId.tile).toMatchObject({ alternatives: [{ value: { partId: "tile.beaver_tail", text: "Beaver tail" }, evidenceFactIds: [hp.factId] }] });
  });

  it("does not ask about an item a person answered, and uses that answer for show/hide", async () => {
    const human: Answer = { visitId: "v_test", itemId: "wants_hp", type: "Radio", version: 2, status: "filled", value: { partId: "wants_hp.yes", text: "Yes" }, confidence: 1, evidenceFactIds: [], source: "human", note: null, runId: null, createdAt: "2026-11-28T17:00:00.000Z" };
    const { prompts, byId } = await fill({}, { existingAnswers: [human] });
    expect(asked(prompts)).not.toContain("Does the customer want a heat pump?");
    expect(byId.wants_hp).toBeUndefined();
    // The human "Yes" opens the heat pump block: Basics, Outdoor and Indoor are all asked.
    expect(prompts).toHaveLength(3);
  });

  it("fills only the requested segments in a partial run, against the answers that exist", async () => {
    const stored: Answer = { visitId: "v_test", itemId: "wants_hp", type: "Radio", version: 1, status: "filled", value: { partId: "wants_hp.yes", text: "Yes" }, confidence: 0.9, evidenceFactIds: [hp.factId], source: "ai", note: null, runId: "r_0", createdAt: "2026-11-28T16:00:00.000Z" };
    const { prompts, drafts, events } = await fill({}, { existingAnswers: [stored], segmentKeys: ["b1.s1"] });
    expect(prompts).toHaveLength(1);
    expect(drafts.map((draft) => draft.itemId)).toEqual(["passage"]);
    expect(events).toEqual([{ type: "step_progress", step: "fill_items", done: 1, total: 1, message: "Indoor" }]);
  });

  it("survives one failed segment and fails when every call fails", async () => {
    const working = fakeGemini({ "want a heat pump": { option: 1, factIds: [hp.factId] } });
    let call = 0;
    const flaky = { ...working.client, generateJson: ((request) => (++call === 2 ? Promise.reject(new Error("model busy")) : working.client.generateJson(request))) as typeof working.client.generateJson };
    const ctx = testContext({ gemini: flaky });
    const drafts = await fillItems(ctx, { flat, facts, matching: noPhotos, existingAnswers: [] });
    expect(drafts.find((draft) => draft.itemId === "wants_hp")!.value).not.toBeNull();
    expect(drafts.filter((draft) => draft.value === null).length).toBeGreaterThan(2);
    expect(JSON.stringify(ctx.events)).toContain("model busy");

    const down = { ...working.client, generateJson: (() => Promise.reject(new Error("no key"))) as typeof working.client.generateJson };
    await expect(fillItems(testContext({ gemini: down }), { flat, facts, matching: noPhotos, existingAnswers: [] })).rejects.toThrow("no key");
  });
});
