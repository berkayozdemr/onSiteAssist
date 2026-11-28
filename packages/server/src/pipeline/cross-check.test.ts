import { AnswerSchema, type Answer, type Fact, type PhotoRecord } from "@onsite/shared";
import { describe, expect, it } from "vitest";
import { flattenChecklist } from "./01-flatten";
import { crossCheck, resolveDraft } from "./06-cross-check";
import { buildOutput } from "./08-output";
import { conflictForKey, keyConflicts, matchOption } from "./evidence";
import { photo, photoFact, saidFact, testChecklist, testContext, webFact } from "./testing";
import type { DraftAnswer, SlotMatching } from "./types";

const flat = flattenChecklist(testChecklist);
const item = (id: string) => flat.items.find((candidate) => candidate.itemId === id)!;
const photos = (...list: PhotoRecord[]) => new Map(list.map((entry) => [entry.photoId, entry]));
const tile = (name: string) => ({ partId: `tile.${name}`, text: item("tile").options.find((option) => option.partId === `tile.${name}`)!.text });
const tileDraft = (name: string, facts: Fact[], extra: Partial<DraftAnswer> = {}): DraftAnswer => ({ itemId: "tile", type: "Radio", value: tile(name), evidenceFactIds: facts.map((fact) => fact.factId), confidence: 0.9, ...extra }) as DraftAnswer;

describe("mapping a fact value to an option", () => {
  const options = item("tile").options;
  it("finds enum values, yes and no, and number ranges", () => {
    expect(matchOption(options, "tile_type", "beaver_tail")?.text).toBe("Beaver tail");
    expect(matchOption(options, "tile_type", "frankfurt_pan")?.text).toBe("Frankfurt pan tile");
    expect(matchOption(options, "tile_type", "pantile")?.text).toBe("Pantile");
    expect(matchOption(item("wants_hp").options, "heat_pump_planned", "no")?.text).toBe("No");
    expect(matchOption(item("hot_water").options, "hot_water_supply", "instantaneous_heater")?.text).toBe("Instantaneous water heater");
    const distance = item("distance").options;
    expect([4, 5, 9.9, 10, 35, 50, 80].map((metres) => matchOption(distance, "hp_neighbour_distance_m", String(metres))?.text)).toEqual(["< 5 m", "5-10 m", "5-10 m", "10-20 m", "20-50 m", "Detached (> 50 m)", "Detached (> 50 m)"]);
  });
  it("returns nothing rather than guess", () => {
    expect(matchOption(options, "tile_type", "slate")).toBeNull();
    expect(matchOption(item("hot_water").options, "hot_water_supply", "combi_boiler")).toBeNull();
  });
});

describe("step 6: comparing the facts behind one answer", () => {
  it("leaves agreeing sources alone", () => {
    const seen = photoFact("tile_type", "frankfurt_pan");
    const said = saidFact("tile_type", "frankfurt_pan", { role: "consultant" });
    const resolved = resolveDraft(item("tile"), tileDraft("frankfurt_pan_tile", [seen]), [seen, said], photos(photo("p_1")));
    expect(resolved).toMatchObject({ value: tile("frankfurt_pan_tile"), sourcesDisagree: false, confidence: 0.9, alternatives: [], note: null });
  });

  it("marks a conflict, keeps both sides as evidence and pre-selects the photo", () => {
    const seen = photoFact("tile_type", "frankfurt_pan");
    const guessed = saidFact("tile_type", "beaver_tail", { certainty: "guessed" });
    // The model only cited the photo. The contradicting statement is still found.
    const resolved = resolveDraft(item("tile"), tileDraft("frankfurt_pan_tile", [seen]), [seen, guessed], photos(photo("p_1")));
    expect(resolved.sourcesDisagree).toBe(true);
    expect(resolved.value).toEqual(tile("frankfurt_pan_tile"));
    expect(resolved.alternatives).toEqual([{ value: tile("beaver_tail"), evidenceFactIds: [guessed.factId] }]);
    expect(resolved.evidenceFactIds).toEqual([seen.factId, guessed.factId]);
    expect(resolved.confidence).toBe(0.6);
    expect(resolved.note).toBe("Sources disagree on tile type: a photo shows frankfurt pan, but the homeowner guessed beaver tail. Pre-selected: frankfurt pan, because a photo usually beats a spoken statement.");
  });

  it("pre-selects the photo also when the model chose what was said", () => {
    const seen = photoFact("tile_type", "frankfurt_pan");
    const said = saidFact("tile_type", "beaver_tail");
    const resolved = resolveDraft(item("tile"), tileDraft("beaver_tail", [said]), [seen, said], photos(photo("p_1")));
    expect(resolved.value).toEqual(tile("frankfurt_pan_tile"));
    expect(resolved.alternatives).toEqual([{ value: tile("beaver_tail"), evidenceFactIds: [said.factId] }]);
    expect(resolved.sourcesDisagree).toBe(true);
  });

  it("prefers what was said when the photo is poor", () => {
    const seen = photoFact("tile_type", "frankfurt_pan", "p_blurry");
    const said = saidFact("tile_type", "beaver_tail");
    const resolved = resolveDraft(item("tile"), tileDraft("frankfurt_pan_tile", [seen]), [seen, said], photos(photo("p_blurry", false)));
    expect(resolved.value).toEqual(tile("beaver_tail"));
    expect(resolved.alternatives.map((alternative) => alternative.value)).toEqual([tile("frankfurt_pan_tile")]);
    expect(resolved.sourcesDisagree).toBe(true);
  });

  it("prefers a measurement by the consultant over a good photo, and says why", () => {
    const seen = photoFact("hp_neighbour_distance_m", "12");
    const measured = saidFact("hp_neighbour_distance_m", "4", { role: "consultant", certainty: "measured" });
    const draft: DraftAnswer = { itemId: "distance", type: "Radio", value: { partId: "distance.10_20_m", text: "10-20 m" }, evidenceFactIds: [seen.factId], confidence: 0.9 };
    const resolved = resolveDraft(item("distance"), draft, [seen, measured], photos(photo("p_1")));
    expect(resolved.value).toEqual({ partId: "distance._5_m", text: "< 5 m" });
    expect(resolved.note).toContain("the consultant measured 4 m");
    expect(resolved.note).toContain("because it was measured on site");
  });

  it("does not let a homeowner's measurement beat a photo", () => {
    const seen = photoFact("tile_type", "pantile");
    const said = saidFact("tile_type", "flat_tile", { role: "homeowner", certainty: "measured" });
    expect(conflictForKey("tile_type", [seen, said], photos(photo("p_1")))!.sides[0]!.values).toEqual(["pantile"]);
  });

  it("uses the model's alternative when code cannot map the other side to an option", () => {
    const seen = photoFact("roof_material", "slate");
    const said = saidFact("roof_material", "fibre_cement");
    // The item has no option called "fibre cement", so only the model knows it means "Other".
    const draft = tileDraft("flat_tile", [seen], { alternatives: [{ value: tile("other"), evidenceFactIds: [said.factId] }] } as Partial<DraftAnswer>);
    const resolved = resolveDraft(item("tile"), draft, [seen, said], photos(photo("p_1")));
    expect(resolved.value).toEqual(tile("flat_tile"));
    expect(resolved.alternatives).toEqual([{ value: tile("other"), evidenceFactIds: [said.factId] }]);
  });

  it("lets a web fact contradict but never win", () => {
    const said = saidFact("heating_fuel", "gas");
    const web = webFact("heating_fuel", "oil");
    const conflict = conflictForKey("heating_fuel", [web, said], photos())!;
    expect(conflict.sides.map((side) => side.values[0])).toEqual(["gas", "oil"]);
  });

  it("treats close numbers as the same and ignores free text and replaced statements", () => {
    expect(conflictForKey("meter_reading_kwh", [photoFact("meter_reading_kwh", "48213"), saidFact("meter_reading_kwh", "48213.0")], photos())).toBeNull();
    expect(conflictForKey("roof_pitch_deg", [photoFact("roof_pitch_deg", "28"), saidFact("roof_pitch_deg", "35")], photos())).not.toBeNull();
    expect(conflictForKey("meter_number", [photoFact("meter_number", "A1"), saidFact("meter_number", "B2")], photos())).toBeNull();
  });

  it("hot water: two ways are fine, a photo of a tank nobody mentioned is a conflict", () => {
    const tank = photoFact("hot_water_tank_visible", "yes");
    const saidTank = saidFact("hot_water_supply", "storage_tank");
    const saidHeater = saidFact("hot_water_supply", "instantaneous_heater");
    expect(conflictForKey("hot_water_supply", [tank, saidTank, saidHeater], photos())).toBeNull();
    expect(conflictForKey("hot_water_supply", [saidTank, saidHeater], photos())).toBeNull();

    const draft: DraftAnswer = { itemId: "hot_water", type: "Checkbox", value: { partIds: ["hot_water.instant"], texts: ["Instantaneous water heater"] }, evidenceFactIds: [saidHeater.factId], confidence: 0.85 };
    const resolved = resolveDraft(item("hot_water"), draft, [tank, saidHeater], photos(photo("p_1")));
    expect(resolved.sourcesDisagree).toBe(true);
    expect(resolved.value).toEqual({ partIds: ["hot_water.tank"], texts: ["Hot water storage tank"] });
    expect(resolved.alternatives[0]!.value).toEqual({ partIds: ["hot_water.instant"], texts: ["Instantaneous water heater"] });
    expect(resolved.note).toBe("Sources disagree on hot water supply: a photo shows storage tank (hot water tank visible = yes), but the homeowner said instantaneous heater. Pre-selected: storage tank, because a photo usually beats a spoken statement.");
  });

  it("never rewrites a free text answer, but still shows the conflict", () => {
    const measured = saidFact("narrowest_passage_width_cm", "72", { role: "consultant", certainty: "measured" });
    const guess = saidFact("narrowest_passage_width_cm", "90", { certainty: "guessed" });
    const draft: DraftAnswer = { itemId: "passage", type: "Freetext", value: { text: "Basement door, 72 cm wide." }, evidenceFactIds: [measured.factId], confidence: 0.95 };
    const resolved = resolveDraft(item("passage"), draft, [guess, measured], photos());
    expect(resolved.value).toEqual({ text: "Basement door, 72 cm wide." });
    expect(resolved.sourcesDisagree).toBe(true);
    expect(resolved.alternatives).toEqual([{ value: { text: "90 cm" }, evidenceFactIds: [guess.factId] }]);
  });

  it("flags an answer whose only evidence is a poor photo", () => {
    const seen = photoFact("tile_type", "pantile", "p_dark");
    expect(resolveDraft(item("tile"), tileDraft("pantile", [seen]), [seen], photos(photo("p_dark", false)))).toMatchObject({ onlyPhotoIsPoor: true, sourcesDisagree: false });
    const said = saidFact("tile_type", "pantile");
    expect(resolveDraft(item("tile"), tileDraft("pantile", [seen, said]), [seen, said], photos(photo("p_dark", false))).onlyPhotoIsPoor).toBe(false);
  });

  it("always compares the key facts, even when no item asks for them", () => {
    const facts = [photoFact("heating_fuel", "oil"), saidFact("heating_fuel", "gas"), photoFact("roof_material", "slate"), saidFact("tile_type", "pantile"), photoFact("tile_type", "flat_tile")];
    expect(keyConflicts(facts, [photo("p_1")]).map((conflict) => [conflict.key, conflict.sides[0]!.values[0]])).toEqual([["heating_fuel", "oil"]]);
  });
});

describe("step 6: every answer gets its status", () => {
  const matching: SlotMatching = { assignments: [{ slotId: "roof:roof.surface", itemId: "roof", partId: "roof.surface", photoIds: ["p_good"], reason: null }, { slotId: "heating:heating.nameplate", itemId: "heating", partId: "heating.nameplate", photoIds: ["p_bad"], reason: null }], emptySlotIds: ["roof:roof.tile"], unsortedPhotoIds: [] };
  const allPhotos = [photo("p_good"), photo("p_bad", false, "Flash glare hides the nameplate.")];
  const hp = saidFact("heat_pump_planned", "yes");
  const garden = saidFact("outdoor_note", "There is a garden.");
  const lowTile = saidFact("tile_type", "pantile", { certainty: "guessed" }, { confidence: 0.4 });
  const yes = (itemId: string, fact: Fact): DraftAnswer => ({ itemId, type: "Radio", value: { partId: `${itemId}.yes`, text: "Yes" }, evidenceFactIds: [fact.factId], confidence: 0.9 });
  const no = (itemId: string, fact: Fact): DraftAnswer => ({ itemId, type: "Radio", value: { partId: `${itemId}.no`, text: "No" }, evidenceFactIds: [fact.factId], confidence: 0.9 });
  const empty = (itemId: string, type: "Radio" | "Checkbox" | "Freetext"): DraftAnswer => ({ itemId, type, value: null, evidenceFactIds: [], confidence: 0 });
  const check = async (drafts: DraftAnswer[], existingAnswers: Answer[] = []) => {
    const { answers } = await crossCheck(testContext(), { flat, drafts, facts: [hp, garden, lowTile], photos: allPhotos, matching, existingAnswers });
    for (const answer of answers) expect(() => AnswerSchema.parse(answer)).not.toThrow();
    return { answers, status: Object.fromEntries(answers.map((answer) => [answer.type === "Image" ? answer.partId : answer.itemId, answer.status])) };
  };

  it("covers every answerable item and photo slot, and never reports a hidden item as missing", async () => {
    const { status, answers } = await check([no("wants_hp", hp), empty("tile", "Radio"), empty("hot_water", "Checkbox")]);
    expect(status).toEqual({
      wants_hp: "filled",
      tile: "missing",
      "roof.surface": "filled",
      "roof.tile": "missing",
      hot_water: "missing",
      distance: "hidden",
      has_garden: "hidden",
      garden_note: "hidden",
      sign: "hidden",
      passage: "hidden",
      "heating.nameplate": "hidden",
    });
    expect(answers.find((answer) => answer.type === "Image" && answer.partId === "roof.tile")!.note).toBe('No photo for "tile". Take one or ask the homeowner.');
    expect(answers.every((answer) => answer.version === 1 && answer.runId === "r_test")).toBe(true);
  });

  it("shows the block once its rule holds: signature for a person, poor photo and low confidence need a human", async () => {
    const { status, answers } = await check([yes("wants_hp", hp), { itemId: "tile", type: "Radio", value: { partId: "tile.pantile", text: "Pantile" }, evidenceFactIds: [lowTile.factId], confidence: 0.4 }, empty("distance", "Radio"), yes("has_garden", garden), empty("garden_note", "Freetext"), empty("passage", "Freetext")]);
    expect(status).toMatchObject({ wants_hp: "filled", tile: "needs_human", distance: "missing", has_garden: "filled", garden_note: "missing", sign: "needs_human", passage: "missing", "heating.nameplate": "needs_human" });
    expect(answers.find((answer) => answer.itemId === "sign")).toMatchObject({ value: null, note: "Signatures are left for a person." });
    expect(answers.find((answer) => answer.itemId === "heating")!.note).toBe("Flash glare hides the nameplate.");
  });

  it("drops what the model proposed for an item that an answer of the same segment hides", async () => {
    const { answers, status } = await check([yes("wants_hp", hp), no("has_garden", garden), { itemId: "garden_note", type: "Freetext", value: { text: "Nice lawn." }, evidenceFactIds: [garden.factId], confidence: 0.9 }]);
    expect(status).toMatchObject({ has_garden: "filled", garden_note: "hidden", passage: "hidden", "heating.nameplate": "hidden", sign: "needs_human" });
    expect(answers.find((answer) => answer.itemId === "garden_note")).toMatchObject({ value: null, evidenceFactIds: [] });
  });

  it("keeps a human answer, lets it drive show/hide, and writes no new row for what did not change", async () => {
    const first = await check([no("wants_hp", hp), empty("tile", "Radio"), empty("hot_water", "Checkbox")]);
    const human: Answer = { visitId: "v_test", itemId: "wants_hp", type: "Radio", version: 2, status: "filled", value: { partId: "wants_hp.yes", text: "Yes" }, confidence: 1, evidenceFactIds: [], source: "human", note: null, runId: null, createdAt: "2026-11-28T17:00:00.000Z" };
    const existing = first.answers.map((answer) => (answer.itemId === "wants_hp" ? human : answer));

    // The model still says No. The human Yes stands and the heat pump block appears.
    const second = await check([no("wants_hp", hp)], existing);
    expect(second.answers.find((answer) => answer.itemId === "wants_hp")).toBe(human);
    expect(second.status).toMatchObject({ wants_hp: "filled", distance: "missing", has_garden: "missing", garden_note: "hidden", sign: "needs_human", "heating.nameplate": "needs_human" });
    const changed = second.answers.filter((answer) => !existing.includes(answer));
    expect(changed.map((answer) => answer.itemId).sort()).toEqual(["distance", "has_garden", "heating", "passage", "sign"]);
    expect(changed.every((answer) => answer.version === 2)).toBe(true);
    expect(second.answers.find((answer) => answer.itemId === "tile")).toBe(existing.find((answer) => answer.itemId === "tile"));
  });

  it("keeps a slot a person sorted by hand", async () => {
    const byHand: Answer = { visitId: "v_test", itemId: "roof", partId: "roof.tile", type: "Image", version: 3, status: "filled", value: { photoIds: ["p_good"] }, confidence: 1, evidenceFactIds: [], source: "human", note: null, runId: null, createdAt: "2026-11-28T17:00:00.000Z" };
    const { answers } = await check([], [byHand]);
    expect(answers.find((answer) => answer.type === "Image" && answer.partId === "roof.tile")).toMatchObject({ status: "filled", source: "human", value: { photoIds: ["p_good"] } });
  });
});

describe("step 6: the photo quality check", () => {
  const points = ["No distracting reflections", "Correct brightness (adjust the brightness settings)", "No fingers, shadows or other objects in the picture", "Important areas photographed from different angles"];
  const qualityFlat = flattenChecklist({
    type: "h360Request",
    blocks: [
      {
        name: "Grid",
        textColor: "#000",
        backgroundColor: "#fff",
        segments: [
          {
            name: "Photos",
            textColor: "#000",
            backgroundColor: "#fff",
            items: [
              { id: "meter", type: "Image", title: "Meter", description: "", parts: [{ id: "meter.one", title: "Meter 1.8.0", description: "", required: true, maxAttachments: 2, allowedAttachmentType: "Image" }] },
              { id: "quality", type: "Checkbox", title: "Photo quality check", description: "", parts: points.map((text, index) => ({ id: `quality.${index + 1}`, text, required: false })) },
            ],
          },
        ],
      },
    ],
  });
  const run = async (photoList: PhotoRecord[], drafts: DraftAnswer[] = [{ itemId: "quality", type: "Checkbox", value: null, evidenceFactIds: [], confidence: 0 }]) => {
    const matching: SlotMatching = { assignments: photoList.length ? [{ slotId: "meter:meter.one", itemId: "meter", partId: "meter.one", photoIds: photoList.map((entry) => entry.photoId), reason: null }] : [], emptySlotIds: [], unsortedPhotoIds: [] };
    const { answers } = await crossCheck(testContext(), { flat: qualityFlat, drafts, facts: [], photos: photoList, matching, existingAnswers: [] });
    for (const answer of answers) expect(() => AnswerSchema.parse(answer)).not.toThrow();
    return answers.find((answer) => answer.itemId === "quality" && answer.type === "Checkbox")!;
  };
  const flawed = (photoId: string, flaw: "glare" | "dark" | "obstruction"): PhotoRecord => ({ ...photo(photoId), quality: { ...photo(photoId).quality!, [flaw]: true } });

  it("ticks the points every photo of the visit passes, and leaves the one it cannot judge", async () => {
    const answer = await run([photo("p_1"), photo("p_2")]);
    expect(answer).toMatchObject({ status: "filled", value: { partIds: ["quality.1", "quality.2", "quality.3"] }, note: null });
  });

  it("does not tick a point a photo fails, names the photo and asks a person", async () => {
    const answer = await run([photo("p_1"), flawed("p_glare", "glare")]);
    expect(answer).toMatchObject({ status: "filled", value: { partIds: ["quality.2", "quality.3"] } });
    expect(answer.note).toContain("glare (p_glare.jpg)");
    const all = await run([flawed("p_a", "glare"), flawed("p_b", "dark"), flawed("p_c", "obstruction")]);
    expect(all).toMatchObject({ status: "needs_human", value: null });
  });

  it("stays out of the way without photos, and when the conversation already answered it", async () => {
    expect(await run([])).toMatchObject({ status: "missing", value: null });
    // A flawed photo counts wherever it was sorted, also when it is in no slot at all.
    const { answers: unsorted } = await crossCheck(testContext(), {
      flat: qualityFlat,
      drafts: [{ itemId: "quality", type: "Checkbox", value: null, evidenceFactIds: [], confidence: 0 }],
      facts: [],
      photos: [flawed("p_dark", "dark")],
      matching: { assignments: [], emptySlotIds: [], unsortedPhotoIds: ["p_dark"] },
      existingAnswers: [],
    });
    expect(unsorted.find((answer) => answer.itemId === "quality")).toMatchObject({ status: "filled", value: { partIds: ["quality.1", "quality.3"] } });
    const said = saidFact("outdoor_note", "The photos are fine.");
    const matching: SlotMatching = { assignments: [{ slotId: "meter:meter.one", itemId: "meter", partId: "meter.one", photoIds: ["p_glare"], reason: null }], emptySlotIds: [], unsortedPhotoIds: [] };
    const { answers } = await crossCheck(testContext(), {
      flat: qualityFlat,
      drafts: [{ itemId: "quality", type: "Checkbox", value: { partIds: ["quality.1"], texts: [points[0]!] }, evidenceFactIds: [said.factId], confidence: 0.9 }],
      facts: [said],
      photos: [flawed("p_glare", "glare")],
      matching,
      existingAnswers: [],
    });
    expect(answers.find((answer) => answer.itemId === "quality")).toMatchObject({ status: "filled", value: { partIds: ["quality.1"] } });
  });
});

describe("step 8: a photo in a hidden slot", () => {
  it("is listed as unsorted instead of vanishing with the slot", async () => {
    // The heat pump block is hidden (no heat pump wanted), and one photo was sorted into its nameplate slot.
    const no = saidFact("heat_pump_planned", "no");
    const matching: SlotMatching = {
      assignments: [
        { slotId: "roof:roof.surface", itemId: "roof", partId: "roof.surface", photoIds: ["p_roof"], reason: null },
        { slotId: "heating:heating.nameplate", itemId: "heating", partId: "heating.nameplate", photoIds: ["p_boiler", "p_roof"], reason: null },
      ],
      emptySlotIds: ["roof:roof.tile"],
      unsortedPhotoIds: ["p_misc"],
    };
    const photoList = [photo("p_roof"), photo("p_boiler"), photo("p_misc")];
    const drafts: DraftAnswer[] = [{ itemId: "wants_hp", type: "Radio", value: { partId: "wants_hp.no", text: "No" }, evidenceFactIds: [no.factId], confidence: 0.9 }];
    const { answers } = await crossCheck(testContext(), { flat, drafts, facts: [no], photos: photoList, matching, existingAnswers: [] });
    const output = buildOutput({ visitId: "v_test", runId: "r_test", flat, answers, facts: [no], flags: [], photos: photoList, matching });
    const heating = output.items.heating;
    expect(heating?.type === "Image" && heating.parts["heating.nameplate"]).toMatchObject({ status: "hidden", photoIds: [] });
    // p_roof is still shown in the roof slot, so only the boiler photo joins the unsorted ones.
    expect(output.unsortedPhotoIds).toEqual(["p_misc", "p_boiler"]);
  });
});
