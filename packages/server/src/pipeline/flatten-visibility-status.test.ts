import { DEFAULT_CONFIDENCE_THRESHOLD, type Answer } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { describe, expect, it } from "vitest";
import { flattenChecklist } from "./01-flatten";
import { decideStatus, type StatusInput } from "./status";
import { testChecklist } from "./testing";
import { hiddenItemIds, partFilledLookup, ruleAllows } from "./visibility";

const flat = flattenChecklist(testChecklist);
const item = (id: string) => flat.items.find((candidate) => candidate.itemId === id)!;

describe("step 1: flatten", () => {
  it("keeps every item of Reonic's example and makes one slot per Image part", () => {
    const example = flattenChecklist(exampleChecklist);
    expect(example.segments).toHaveLength(9);
    expect(example.items).toHaveLength(76);
    expect(example.slots).toHaveLength(18);
    expect(example.items.filter((entry) => entry.fillable)).toHaveLength(55);
    expect(example.items.filter((entry) => entry.type === "Signature").every((entry) => !entry.fillable)).toBe(true);
    expect(example.items.map((entry) => entry.order)).toEqual(example.items.map((_, index) => index));
    expect(new Set(example.items.map((entry) => entry.itemId)).size).toBe(76);
    // Two blocks have the same name, so the segment key carries the position, not the name.
    expect(new Set(example.segments.map((segment) => segment.segmentKey)).size).toBe(9);
  });

  it("chains the rules outermost first: block, segment, item", () => {
    expect(item("tile").conditions).toEqual([]);
    expect(item("distance").conditions.map((rule) => rule.condition.itemId)).toEqual(["wants_hp"]);
    expect(item("garden_note").conditions.map((rule) => rule.condition.itemId)).toEqual(["wants_hp", "has_garden"]);
    expect(item("passage").conditions.map((rule) => [rule.action, rule.condition.itemId])).toEqual([["show", "wants_hp"], ["hide", "has_garden"]]);
    expect(flat.slots.find((slot) => slot.slotId === "heating:heating.nameplate")?.segmentKey).toBe("b1.s1");
    expect(item("hot_water").options.map((option) => option.partId)).toEqual(["hot_water.tank", "hot_water.instant"]);
  });
});

const base = { visitId: "v_test", version: 1, status: "filled" as const, confidence: 0.9, evidenceFactIds: [], source: "ai" as const, note: null, runId: null, createdAt: "2026-11-28T16:00:00.000Z" };
const radioAnswer = (itemId: string, part: string | null, status: Answer["status"] = "filled"): Answer => ({ ...base, itemId, type: "Radio", status, value: part ? { partId: `${itemId}.${part}`, text: part } : null });

describe("show/hide rules", () => {
  it("reads show and hide the way checklist.types.ts defines them", () => {
    const isFilled = partFilledLookup([radioAnswer("wants_hp", "yes")]);
    expect(ruleAllows({ action: "show", condition: { type: "partFilled", filled: true, itemId: "wants_hp", partId: "wants_hp.yes" } }, isFilled)).toBe(true);
    expect(ruleAllows({ action: "hide", condition: { type: "partFilled", filled: true, itemId: "wants_hp", partId: "wants_hp.yes" } }, isFilled)).toBe(false);
    expect(ruleAllows({ action: "show", condition: { type: "partFilled", filled: false, itemId: "wants_hp", partId: "wants_hp.no" } }, isFilled)).toBe(true);
    expect(ruleAllows({ action: "show", condition: { type: "partFilled", filled: true, itemId: "wants_hp", partId: "wants_hp.no" } }, isFilled)).toBe(false);
  });

  it("counts a Checkbox part when ticked and an Image part when it has an upload", () => {
    const isFilled = partFilledLookup([
      { ...base, itemId: "hot_water", type: "Checkbox", value: { partIds: ["hot_water.tank"], texts: ["Tank"] } },
      { ...base, itemId: "roof", partId: "roof.surface", type: "Image", value: { photoIds: ["p_1"] } },
      { ...base, itemId: "roof", partId: "roof.tile", type: "Image", status: "missing", value: { photoIds: [] } },
    ]);
    expect([isFilled("hot_water", "hot_water.tank"), isFilled("hot_water", "hot_water.instant"), isFilled("roof", "roof.surface"), isFilled("roof", "roof.tile")]).toEqual([true, false, true, false]);
  });

  it("hides a whole block when its rule fails, and nothing in it when it holds", () => {
    expect([...hiddenItemIds(flat, [])].sort()).toEqual(["distance", "garden_note", "has_garden", "heating", "passage", "sign"]);
    expect([...hiddenItemIds(flat, [radioAnswer("wants_hp", "no")])]).toHaveLength(6);
    // has_garden is not answered yet: the note waits for "Yes", the indoor segment is only hidden by "No".
    expect([...hiddenItemIds(flat, [radioAnswer("wants_hp", "yes")])]).toEqual(["garden_note"]);
  });

  it("applies segment and item rules inside a visible block", () => {
    expect([...hiddenItemIds(flat, [radioAnswer("wants_hp", "yes"), radioAnswer("has_garden", "yes")])]).toEqual([]);
    expect([...hiddenItemIds(flat, [radioAnswer("wants_hp", "yes"), radioAnswer("has_garden", "no")])].sort()).toEqual(["garden_note", "heating", "passage"]);
  });

  it("treats the parts of a hidden item as not filled, so hiding cascades", () => {
    // has_garden says No, which would hide the indoor segment, but has_garden itself is hidden with its block.
    const hidden = hiddenItemIds(flat, [radioAnswer("wants_hp", "no"), radioAnswer("has_garden", "yes")]);
    expect(hidden.has("garden_note")).toBe(true);
    // A stale "hidden" status on the stored answer does not stick once the rule lets the item through again.
    expect(hiddenItemIds(flat, [radioAnswer("wants_hp", "yes", "hidden"), radioAnswer("has_garden", "yes", "hidden")]).size).toBe(0);
  });
});

describe("status rules", () => {
  const ok: StatusInput = { type: "Radio", hidden: false, source: "ai", hasValue: true, confidence: 0.9, evidenceCount: 1, sourcesDisagree: false, onlyPhotoIsPoor: false };
  const status = (change: Partial<StatusInput>) => decideStatus({ ...ok, ...change }, DEFAULT_CONFIDENCE_THRESHOLD);

  it("is filled with a value, evidence, enough confidence and agreeing sources", () => {
    expect(status({})).toBe("filled");
    expect(status({ confidence: 0.7 })).toBe("filled");
  });

  it("is needs_human below the threshold, with a poor only photo, or without evidence", () => {
    expect(status({ confidence: 0.69 })).toBe("needs_human");
    expect(status({ onlyPhotoIsPoor: true })).toBe("needs_human");
    expect(status({ evidenceCount: 0 })).toBe("needs_human");
    expect(decideStatus({ ...ok, confidence: 0.75 }, 0.8)).toBe("needs_human");
  });

  it("is missing without a value and conflict when sources disagree", () => {
    expect(status({ hasValue: false, confidence: 0, evidenceCount: 0 })).toBe("missing");
    expect(status({ sourcesDisagree: true })).toBe("conflict");
    expect(status({ sourcesDisagree: true, confidence: 0.2, onlyPhotoIsPoor: true })).toBe("conflict");
  });

  it("is hidden before anything else, so a hidden item is never missing", () => {
    expect(status({ hidden: true, hasValue: false })).toBe("hidden");
    expect(status({ hidden: true, sourcesDisagree: true })).toBe("hidden");
    expect(status({ hidden: true, type: "Signature" })).toBe("hidden");
    expect(status({ hidden: true, source: "human" })).toBe("hidden");
  });

  it("always leaves a Signature to a person", () => {
    expect(status({ type: "Signature", hasValue: false })).toBe("needs_human");
    expect(status({ type: "Signature", hasValue: true, source: "human" })).toBe("needs_human");
  });

  it("lets a human answer win over doubt and disagreement", () => {
    expect(status({ source: "human", confidence: 0, evidenceCount: 0, sourcesDisagree: true })).toBe("filled");
    expect(status({ source: "human", hasValue: false })).toBe("missing");
  });

  it("treats a photo slot like any item", () => {
    expect(status({ type: "Image", hasValue: false, evidenceCount: 0 })).toBe("missing");
    expect(status({ type: "Image", confidence: 1, onlyPhotoIsPoor: true })).toBe("needs_human");
    expect(status({ type: "Image", confidence: 1 })).toBe("filled");
  });
});
