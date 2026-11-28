import type { Answer, Fact } from "@onsite/shared";
import { exampleChecklist, sampleFacts } from "@onsite/shared/fixtures";
import { FlagSchema } from "@onsite/shared";
import { describe, expect, it } from "vitest";
import { flattenChecklist } from "./01-flatten";
import { riskFlags } from "./07-risk-flags";
import { photoFact, saidFact, testChecklist } from "./testing";

const flat = flattenChecklist(testChecklist);
const run = (facts: Fact[], thresholds: { mainFuseMinAmps?: number; passageMinWidthCm?: number } = {}, answers: Answer[] = []) =>
  riskFlags({ flat, facts, answers, thresholds: { mainFuseMinAmps: thresholds.mainFuseMinAmps, passageMinWidthCm: thresholds.passageMinWidthCm } });
const ids = (...args: Parameters<typeof run>) => run(...args).map((flag) => flag.ruleId);

describe("step 7: risk flags", () => {
  it("raises nothing for a house without risks", () => {
    expect(run([photoFact("roof_material", "clay_tile"), photoFact("meter_cabinet_wooden_board", "no"), photoFact("meter_cabinet_free_space", "yes"), saidFact("heat_pump_planned", "yes"), saidFact("hot_water_supply", "storage_tank"), saidFact("existing_pv", "no"), photoFact("facade_style", "conventional")])).toEqual([]);
    expect(run([])).toEqual([]);
  });

  it("possible asbestos: fires high for a fibre cement roof, from a photo or from the talk", () => {
    const seen = photoFact("roof_material", "fibre_cement", "p_roof");
    const [flag] = run([seen]);
    expect(flag).toMatchObject({ ruleId: "possible_asbestos", level: "high", evidenceFactIds: [seen.factId] });
    expect(flag!.evidence[0]).toMatchObject({ type: "photo", photoId: "p_roof", fact: "roof_material = fibre_cement" });
    expect(ids([saidFact("roof_material", "fibre_cement")])).toEqual(["possible_asbestos"]);
    // Also when another source says something else: the planner would rather check.
    expect(ids([saidFact("roof_material", "fibre_cement"), photoFact("roof_material", "concrete_tile")])).toEqual(["possible_asbestos"]);
    expect(ids([photoFact("roof_material", "slate")])).toEqual([]);
  });

  it("old meter cabinet: fires high on a wooden board, screw fuses or no free space, each alone", () => {
    expect(ids([photoFact("meter_cabinet_wooden_board", "yes")])).toEqual(["old_meter_cabinet"]);
    expect(ids([photoFact("screw_fuses_present", "yes")])).toEqual(["old_meter_cabinet"]);
    expect(ids([photoFact("meter_cabinet_free_space", "no")])).toEqual(["old_meter_cabinet"]);
    expect(ids([saidFact("meter_cabinet_replacement_needed", "yes", { role: "consultant" })])).toEqual(["old_meter_cabinet"]);
    expect(ids([photoFact("meter_cabinet_wooden_board", "no"), photoFact("screw_fuses_present", "no"), photoFact("meter_cabinet_free_space", "yes")])).toEqual([]);
    const [flag] = run([photoFact("meter_cabinet_wooden_board", "yes"), photoFact("screw_fuses_present", "yes")]);
    expect(flag).toMatchObject({ level: "high", text: "Old meter cabinet on a wooden board and with screw-in fuses: replacement likely needed." });
  });

  it("weak main fuse: needs a planned heat pump or wallbox, and a rating below the threshold", () => {
    const fuse = photoFact("main_fuse_rating_a", "25");
    expect(ids([fuse, saidFact("heat_pump_planned", "yes")], { mainFuseMinAmps: 35 })).toEqual(["weak_main_fuse"]);
    expect(ids([fuse, saidFact("wallbox_planned", "yes")], { mainFuseMinAmps: 35 })).toEqual(["weak_main_fuse"]);
    expect(ids([fuse], { mainFuseMinAmps: 35 })).toEqual([]);
    expect(ids([fuse, saidFact("heat_pump_planned", "no")], { mainFuseMinAmps: 35 })).toEqual([]);
    expect(ids([photoFact("main_fuse_rating_a", "35"), saidFact("heat_pump_planned", "yes")], { mainFuseMinAmps: 35 })).toEqual([]);
    expect(run([fuse, saidFact("heat_pump_planned", "yes")], { mainFuseMinAmps: 35 })[0]).toMatchObject({ level: "medium", text: "Weak main fuse: 25 A is below 35 A, and a heat pump is planned." });
  });

  it("weak main fuse: the numeric part is off while the threshold is not set", () => {
    expect(ids([photoFact("main_fuse_rating_a", "16"), saidFact("heat_pump_planned", "yes")])).toEqual([]);
  });

  it("weak main fuse: fires as unknown when the service box was closed and no rating was read", () => {
    const flags = run([photoFact("service_box_cover", "closed"), saidFact("heat_pump_planned", "yes"), saidFact("wallbox_planned", "yes")]);
    expect(flags.map((flag) => flag.ruleId)).toEqual(["weak_main_fuse"]);
    expect(flags[0]!.text).toBe("Main fuse rating unknown: the service connection box was photographed closed, and a heat pump and a wallbox are planned.");
    expect(ids([photoFact("service_box_cover", "closed")])).toEqual([]);
    expect(ids([photoFact("service_box_cover", "open"), saidFact("heat_pump_planned", "yes")])).toEqual([]);
    // A rating that was read wins over the closed cover.
    expect(ids([photoFact("service_box_cover", "closed"), saidFact("main_fuse_rating_a", "63"), saidFact("heat_pump_planned", "yes")], { mainFuseMinAmps: 35 })).toEqual([]);
  });

  it("no hot water tank: fires for a combi boiler or instantaneous heater when a heat pump is planned", () => {
    const hp = saidFact("heat_pump_planned", "yes");
    expect(ids([hp, saidFact("hot_water_supply", "combi_boiler")])).toEqual(["no_hot_water_tank"]);
    expect(ids([hp, saidFact("hot_water_supply", "instantaneous_heater")])).toEqual(["no_hot_water_tank"]);
    expect(ids([saidFact("hot_water_supply", "combi_boiler")])).toEqual([]);
    expect(ids([hp, saidFact("hot_water_supply", "instantaneous_heater"), saidFact("hot_water_supply", "storage_tank")])).toEqual([]);
    expect(ids([hp, saidFact("hot_water_supply", "instantaneous_heater"), photoFact("hot_water_tank_visible", "yes")])).toEqual([]);
    expect(ids([hp])).toEqual([]);
  });

  it("heat pump near neighbours: fires under 10 m, from the fact or from the chosen option", () => {
    expect(ids([saidFact("hp_neighbour_distance_m", "4")])).toEqual(["heat_pump_near_neighbours"]);
    expect(ids([saidFact("hp_neighbour_distance_m", "8.5")])).toEqual(["heat_pump_near_neighbours"]);
    expect(ids([saidFact("hp_neighbour_distance_m", "10")])).toEqual([]);
    expect(ids([saidFact("hp_neighbour_distance_m", "30")])).toEqual([]);

    const answer = (text: string, status: Answer["status"] = "filled"): Answer => ({ visitId: "v_test", itemId: "distance", type: "Radio", version: 1, status, value: { partId: "x", text }, confidence: 1, evidenceFactIds: [], source: "human", note: null, runId: null, createdAt: "2026-11-28T16:00:00.000Z" });
    expect(ids([], {}, [answer("< 5 m")])).toEqual(["heat_pump_near_neighbours"]);
    expect(ids([], {}, [answer("5-10 m")])).toEqual(["heat_pump_near_neighbours"]);
    expect(ids([], {}, [answer("10-20 m")])).toEqual([]);
    expect(ids([], {}, [answer("Detached (> 50 m)")])).toEqual([]);
    expect(ids([], {}, [answer("< 5 m", "hidden")])).toEqual([]);
    // The same wording on an item that is not about neighbours does nothing.
    expect(ids([], {}, [{ ...answer("< 5 m"), itemId: "tile" }])).toEqual([]);
  });

  it("existing PV or solar thermal, and existing wallbox: fire as info", () => {
    expect(run([photoFact("existing_pv", "yes")])[0]).toMatchObject({ ruleId: "existing_pv_or_solar_thermal", level: "info" });
    expect(run([saidFact("solar_thermal_present", "yes")])[0]).toMatchObject({ ruleId: "existing_pv_or_solar_thermal", level: "info" });
    expect(run([photoFact("existing_pv", "yes"), photoFact("solar_thermal_present", "yes")])[0]!.text).toContain("a PV system and a solar thermal system");
    expect(ids([photoFact("existing_pv", "no"), saidFact("solar_thermal_present", "no")])).toEqual([]);
    expect(run([photoFact("existing_wallbox", "yes")])[0]).toMatchObject({ ruleId: "existing_wallbox", level: "info" });
    expect(ids([saidFact("existing_wallbox", "no")])).toEqual([]);
  });

  it("tight access: fires on steep stairs, and on a narrow passage once the threshold is set", () => {
    expect(ids([saidFact("steep_stairs", "yes")])).toEqual(["tight_access"]);
    expect(ids([saidFact("narrowest_passage_width_cm", "62")])).toEqual([]);
    expect(ids([saidFact("narrowest_passage_width_cm", "62")], { passageMinWidthCm: 70 })).toEqual(["tight_access"]);
    expect(ids([saidFact("narrowest_passage_width_cm", "85")], { passageMinWidthCm: 70 })).toEqual([]);
    expect(run([saidFact("narrowest_passage_width_cm", "62"), saidFact("steep_stairs", "yes")], { passageMinWidthCm: 70 })[0]).toMatchObject({ level: "medium", text: "Tight access: the narrowest passage is 62 cm, below 70 cm and the way in has steep stairs. Check that the indoor unit can be brought in." });
  });

  it("possible listed building: fires for a historic facade unless the building is known to be listed", () => {
    expect(ids([photoFact("facade_style", "half_timbered")])).toEqual(["possible_listed_building"]);
    expect(ids([photoFact("facade_style", "historic"), saidFact("building_listed", "no")])).toEqual(["possible_listed_building"]);
    expect(ids([photoFact("facade_style", "half_timbered"), saidFact("building_listed", "yes")])).toEqual([]);
    expect(ids([photoFact("facade_style", "conventional")])).toEqual([]);
  });

  it("ignores a fact that a later statement replaced", () => {
    const first = saidFact("heat_pump_planned", "yes");
    const changedMind = saidFact("heat_pump_planned", "no", {}, { supersedes: first.factId });
    expect(ids([first, changedMind, saidFact("hot_water_supply", "combi_boiler")])).toEqual([]);
  });

  it("gives every flag evidence that matches the contract, each fact once", () => {
    const hp = saidFact("heat_pump_planned", "yes");
    const flags = run([hp, photoFact("roof_material", "fibre_cement"), photoFact("service_box_cover", "closed"), saidFact("hot_water_supply", "combi_boiler"), saidFact("steep_stairs", "yes")]);
    expect(flags.map((flag) => flag.ruleId)).toEqual(["possible_asbestos", "weak_main_fuse", "no_hot_water_tank", "tight_access"]);
    for (const flag of flags) {
      expect(() => FlagSchema.parse(flag)).not.toThrow();
      expect(flag.evidence).toHaveLength(flag.evidenceFactIds.length);
      expect(new Set(flag.evidenceFactIds).size).toBe(flag.evidenceFactIds.length);
      expect(flag.evidenceFactIds.length).toBeGreaterThan(0);
    }
  });

  it("raises the two flags of the sample visit: old meter cabinet and unknown main fuse", () => {
    const flags = riskFlags({ flat: flattenChecklist(exampleChecklist), facts: sampleFacts, answers: [], thresholds: { mainFuseMinAmps: undefined, passageMinWidthCm: undefined } });
    expect(flags.map((flag) => [flag.ruleId, flag.level])).toEqual([["old_meter_cabinet", "high"], ["weak_main_fuse", "medium"]]);
    expect(flags[0]!.evidenceFactIds).toEqual(["f_p01", "f_p02", "f_p03", "f_t16"]);
    expect(flags[1]!.evidenceFactIds).toEqual(["f_p11", "f_t22"]);
  });
});
