import { FeasibilitySchema, type Answer, type Fact, type FeasibilityTopicId } from "@onsite/shared";
import { exampleChecklist, sampleFacts, samplePhotos } from "@onsite/shared/fixtures";
import { describe, expect, it } from "vitest";
import { flattenChecklist } from "../pipeline/01-flatten";
import { photo, photoFact, saidFact } from "../pipeline/testing";
import { feasibilityVerdict } from "./verdict";

const flat = flattenChecklist(exampleChecklist);
const itemId = (title: RegExp, type: string) => flat.items.find((item) => item.type === type && title.test(item.title))!.itemId;
const verdict = (facts: Fact[], answers: Answer[] = [], photos = [photo("p_1")]) => feasibilityVerdict({ flat, facts, answers, photos, thresholds: { mainFuseMinAmps: 50, passageMinWidthCm: 80 } })!;
const topic = (id: FeasibilityTopicId, ...args: Parameters<typeof verdict>) => verdict(...args).topics.find((entry) => entry.topic === id)!;
const texts = (id: FeasibilityTopicId, ...args: Parameters<typeof verdict>) => topic(id, ...args).points.map((point) => `${point.status}: ${point.text}`);

/** A Radio answer set by a person on the checklist. */
function byHand(title: RegExp, option: string): Answer {
  const item = flat.items.find((candidate) => candidate.type === "Radio" && title.test(candidate.title))!;
  const part = item.options.find((candidate) => candidate.text.trim() === option)!;
  return { visitId: "v_test", itemId: item.itemId, type: "Radio", value: { partId: part.partId, text: part.text }, version: 2, status: "filled", confidence: 1, source: "human", evidenceFactIds: [], note: null, runId: null, createdAt: "2026-11-28T16:00:00.000Z" };
}

const goodCabinet = [photoFact("meter_cabinet_wooden_board", "no"), photoFact("screw_fuses_present", "no"), photoFact("meter_cabinet_free_space", "yes"), photoFact("main_fuse_rating_a", "63"), saidFact("meters_need_merging", "no")];
const goodHeatPump = [
  saidFact("heat_pump_planned", "yes"),
  saidFact("hp_neighbour_distance_m", "14", { role: "consultant", certainty: "measured" }),
  saidFact("hp_outdoor_location", "beside the garage"),
  saidFact("narrowest_passage_width_cm", "90", { role: "consultant", certainty: "measured" }),
  saidFact("lowest_passage_height_cm", "200", { role: "consultant", certainty: "measured" }),
  saidFact("hot_water_supply", "storage_tank"),
  photoFact("heating_fuel", "gas"),
  photoFact("heating_output_kw", "24"),
];
const goodRoof = [
  saidFact("roof_usable_area_m2", "60", { role: "consultant", certainty: "measured" }),
  photoFact("roof_material", "concrete_tile"),
  saidFact("roof_pitch_deg", "30"),
  saidFact("roof_orientation", "south"),
  saidFact("scaffolding_possible", "yes"),
  saidFact("building_listed", "no"),
];

describe("feasibility verdict", () => {
  it("is null while nothing is known about the visit", () => {
    expect(feasibilityVerdict({ flat, facts: [], answers: [], photos: [], thresholds: { mainFuseMinAmps: undefined, passageMinWidthCm: undefined } })).toBeNull();
  });

  it("says ready to quote for a house where everything is known and fine", () => {
    const result = verdict([...goodCabinet, ...goodHeatPump, ...goodRoof]);
    expect(() => FeasibilitySchema.parse(result)).not.toThrow();
    expect(result).toMatchObject({ overall: "ready", headline: "Ready to quote", blockers: [] });
    expect(result.topics.map((entry) => [entry.topic, entry.status, entry.headline])).toEqual([
      ["meter_cabinet", "ok", "No upgrade needed"],
      ["heat_pump", "ok", "Placement OK"],
      ["pv", "ok", "Roof fits about 9.5 to 12.5 kWp"],
    ]);
    for (const entry of result.topics) {
      expect(entry.confidence).toBeGreaterThan(0.8);
      expect(entry.missing).toEqual([]);
      expect(entry.points.every((point) => point.evidence.length > 0)).toBe(true);
    }
  });

  it("gives the sample visit a verdict that points at real checklist items for what is missing", () => {
    const result = feasibilityVerdict({ flat, facts: sampleFacts, answers: [], photos: samplePhotos, thresholds: { mainFuseMinAmps: 50, passageMinWidthCm: 80 } })!;
    expect(() => FeasibilitySchema.parse(result)).not.toThrow();
    expect(result.overall).toBe("incomplete");
    const [cabinet, heatPump, roof] = result.topics;
    expect(cabinet).toMatchObject({ status: "caution", headline: "Upgrade needed" });
    expect(cabinet!.points[0]!.text).toBe("Old meter cabinet with a wooden board, screw-in fuses and no free meter space: put a new cabinet in the quote.");
    expect(heatPump).toMatchObject({ status: "unknown" });
    expect(heatPump!.missing[0]).toEqual({ text: "Measure the distance from the outdoor unit to the nearest neighbouring building.", itemId: itemId(/neighbou?r/i, "Radio") });
    expect(roof).toMatchObject({ status: "unknown", headline: "10.8 kWp wished, roof not measured" });
    expect(roof!.missing[0]!.itemId).toBe(itemId(/roof surfaces/i, "Image"));
  });

  describe("meter cabinet", () => {
    it("needs an upgrade on one old sign, or when someone says so", () => {
      expect(topic("meter_cabinet", [photoFact("screw_fuses_present", "yes")])).toMatchObject({ status: "caution", headline: "Upgrade needed" });
      expect(topic("meter_cabinet", [saidFact("meter_cabinet_replacement_needed", "yes")])).toMatchObject({ status: "caution", headline: "Upgrade needed" });
    });

    it("cannot tell without a look at the cabinet, and asks for the photo", () => {
      const result = topic("meter_cabinet", [photoFact("main_fuse_rating_a", "63")]);
      expect(result).toMatchObject({ status: "unknown", headline: "Cannot tell yet" });
      expect(result.missing[0]).toEqual({ text: "Photograph the open meter cabinet.", itemId: itemId(/meter cabinet/i, "Image") });
    });

    it("is less sure when only one good sign was seen", () => {
      const one = topic("meter_cabinet", [photoFact("screw_fuses_present", "no")]);
      const all = topic("meter_cabinet", goodCabinet);
      expect(one.status).toBe("ok");
      expect(one.confidence).toBeLessThan(all.confidence);
      expect(one.points.map((point) => point.text)).toContain("Not checked yet: wooden board and free meter space.");
    });

    it("lets a hand-set checklist answer beat the photo, but still shows what the photo says", () => {
      const facts = [photoFact("meter_cabinet_wooden_board", "yes")];
      expect(texts("meter_cabinet", facts, [byHand(/meter cabinet replacement/i, "No")])).toEqual([
        "caution: The cabinet still shows a wooden board: check that it really can stay.",
        "ok: No meter cabinet replacement, as set on the checklist.",
      ]);
      expect(topic("meter_cabinet", [], [byHand(/meter cabinet replacement/i, "Yes")]).headline).toBe("Upgrade needed");
    });

    it("flags a weak main fuse only when a heat pump or wallbox is planned", () => {
      const fuse = photoFact("main_fuse_rating_a", "35");
      expect(texts("meter_cabinet", [...goodCabinet.slice(0, 3), fuse, saidFact("wallbox_planned", "yes")])).toContain(
        "caution: Main fuse 3 x 35 A is below 50 A with a wallbox planned: ask the grid operator for a stronger connection.",
      );
      expect(topic("meter_cabinet", [...goodCabinet.slice(0, 3), fuse]).status).toBe("ok");
      expect(topic("meter_cabinet", [...goodCabinet.slice(0, 3), fuse, saidFact("wallbox_planned", "yes")]).headline).toBe("Cabinet can stay, 1 point to quote");
    });
  });

  describe("heat pump", () => {
    it("is not judged when the customer does not want one", () => {
      const result = verdict([...goodCabinet, ...goodRoof, saidFact("heat_pump_planned", "no")]);
      expect(result.topics[1]).toMatchObject({ status: "not_planned", headline: "No heat pump planned" });
      expect(result.overall).toBe("ready");
    });

    it("blocks on a passage no indoor unit gets through, and on a unit right at the neighbour's wall", () => {
      const narrow = verdict([...goodHeatPump.filter((fact) => fact.key !== "narrowest_passage_width_cm"), saidFact("narrowest_passage_width_cm", "55")]);
      expect(narrow.overall).toBe("blocked");
      expect(narrow.blockers).toHaveLength(1);
      expect(narrow.blockers[0]).toMatchObject({ topic: "heat_pump", status: "blocker" });
      const close = topic("heat_pump", [...goodHeatPump.filter((fact) => fact.key !== "hp_neighbour_distance_m"), saidFact("hp_neighbour_distance_m", "2")]);
      expect(close).toMatchObject({ status: "blocker", headline: "Placement not OK yet" });
    });

    it("counts the points to check: tight passage, close neighbour, no tank", () => {
      const facts = [saidFact("heat_pump_planned", "yes"), saidFact("hp_neighbour_distance_m", "7"), saidFact("narrowest_passage_width_cm", "72"), saidFact("hot_water_supply", "instantaneous_heater")];
      expect(topic("heat_pump", facts)).toMatchObject({ status: "caution", headline: "Placement OK, 3 points to check" });
    });

    it("reads the distance from the checklist option when no number was measured", () => {
      const facts = goodHeatPump.filter((fact) => fact.key !== "hp_neighbour_distance_m");
      expect(texts("heat_pump", facts, [byHand(/neighbou?r/i, "5-10 m")])[0]).toBe('caution: Distance to the neighbours is "5-10 m": check the noise limits and plan a quiet unit.');
      expect(topic("heat_pump", facts, [byHand(/neighbou?r/i, "20-50 m")]).status).toBe("ok");
    });
  });

  describe("PV", () => {
    it("estimates the size from the usable area and compares it with the wish", () => {
      const fits = topic("pv", [...goodRoof, saidFact("pv_desired_size_kwp", "10")]);
      expect(fits.pvEstimate).toEqual({ minKwp: 9.5, maxKwp: 12.5, areaM2: 60, desiredKwp: 10 });
      expect(fits.points[0]!.text).toBe("The roof fits about 9.5 to 12.5 kWp on 60 m² of usable area: the wished 10 kWp should fit.");
      const tooBig = topic("pv", [...goodRoof, saidFact("pv_desired_size_kwp", "15")]);
      expect(tooBig).toMatchObject({ status: "caution", headline: "Roof fits about 9.5 to 12.5 kWp" });
    });

    it("lowers the careful end of the estimate when something is on the roof", () => {
      expect(topic("pv", [...goodRoof, photoFact("roof_obstruction", "dormer")]).pvEstimate).toMatchObject({ minKwp: 8, maxKwp: 12.5 });
    });

    it("blocks on possible asbestos and on a listed building", () => {
      const asbestos = verdict([...goodRoof.filter((fact) => fact.key !== "roof_material"), photoFact("roof_material", "fibre_cement")]);
      expect(asbestos.overall).toBe("blocked");
      expect(asbestos.headline).toBe("Do not quote yet: 1 blocker to clear first");
      expect(asbestos.blockers[0]!.evidence[0]).toMatchObject({ type: "photo", fact: "roof_material = fibre_cement" });
      expect(topic("pv", goodRoof, [byHand(/listed/i, "Yes")]).status).toBe("blocker");
    });

    it("trusts a guess less than a measurement", () => {
      const guessed = topic("pv", [...goodRoof.slice(1), saidFact("roof_usable_area_m2", "60", { certainty: "guessed" })]);
      expect(guessed.confidence).toBeLessThan(topic("pv", goodRoof).confidence);
    });
  });
});
