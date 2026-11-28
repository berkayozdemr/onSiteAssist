import { describe, expect, it } from "vitest";
import { FACT_KEYS } from "./factKeys";
import { MEASURE_KEYS, MEASURE_TARGETS, confidenceFromTolerance, lengthFactValue, measureFromPhoto, measurementHow, toMeasurement, toleranceText, type PhotoMeasureInput } from "./measure";
import { FactSchema, type Fact } from "./schemas";

const h = (y: number, x1: number, x2: number) => ({ a: { x: x1, y }, b: { x: x2, y } });
const base: PhotoMeasureInput = { reference: { kind: "folding_rule", lengthCm: 200, line: h(0.8, 0.1, 0.9) }, line: h(0.5, 0.3, 0.62), aspect: 4 / 3, placedBy: "human" };

describe("measureFromPhoto", () => {
  it("scales the distance by the reference", () => {
    const result = measureFromPhoto(base)!;
    // 0.32 of the width against 0.8 of the width, times 200 cm.
    expect(result.valueCm).toBeCloseTo(80, 5);
    expect(result.tolerance).toBeGreaterThan(0.04);
    expect(result.tolerance).toBeLessThan(0.08);
    expect(result.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it("uses the photo's shape, so a vertical and a horizontal line of the same real length agree", () => {
    const portrait = 3 / 4;
    const vertical = { a: { x: 0.5, y: 0.2 }, b: { x: 0.5, y: 0.2 + 0.3 * portrait } };
    const result = measureFromPhoto({ ...base, aspect: portrait, reference: { kind: "custom", lengthCm: 100, line: h(0.9, 0.2, 0.5) }, line: vertical })!;
    expect(result.valueCm).toBeCloseTo(100, 5);
  });

  it("is less sure with a small reference, with points nobody checked, and far beyond the reference", () => {
    const good = measureFromPhoto(base)!;
    const card = measureFromPhoto({ ...base, reference: { kind: "bank_card", lengthCm: 8.56, line: h(0.8, 0.5, 0.53) } })!;
    const byModel = measureFromPhoto({ ...base, placedBy: "ai" })!;
    const farBeyond = measureFromPhoto({ ...base, reference: { kind: "a4_long", lengthCm: 29.7, line: h(0.8, 0.1, 0.2) }, line: h(0.5, 0.05, 0.95) })!;
    expect(card.confidence).toBeLessThan(0.7);
    expect(byModel.tolerance).toBeGreaterThan(good.tolerance);
    expect(farBeyond.confidence).toBeLessThan(0.7);
  });

  it("refuses a line without length", () => {
    expect(measureFromPhoto({ ...base, line: h(0.5, 0.3, 0.301) })).toBeNull();
    expect(measureFromPhoto({ ...base, reference: { ...base.reference, lengthCm: 0 } })).toBeNull();
  });
});

describe("measurement values", () => {
  it("writes centimetres whole and metres with decimals", () => {
    expect(lengthFactValue("narrowest_passage_width_cm", 81.6)).toBe("82");
    expect(lengthFactValue("hp_neighbour_distance_m", 437.4)).toBe("4.37");
    expect(lengthFactValue("cable_run_length_m", 1234)).toBe("12.3");
  });

  it("maps tolerance to confidence around the needs-a-look line", () => {
    expect(confidenceFromTolerance(0.04)).toBe(0.9);
    expect(confidenceFromTolerance(0.12)).toBe(0.7);
    expect(confidenceFromTolerance(0.5)).toBe(0.2);
    expect(toleranceText("narrowest_passage_width_cm", "82", 0.06)).toBe("± 4.9 cm");
    expect(toleranceText("roof_orientation", "south", 0.1)).toBe("");
  });

  it("only offers keys that exist in the fact vocabulary, with a number or a choice", () => {
    for (const key of MEASURE_KEYS) {
      expect(FACT_KEYS[key].kind === "number" || FACT_KEYS[key].kind === "enum").toBe(true);
      expect(MEASURE_TARGETS[key].fromPhoto && MEASURE_TARGETS[key].fromRoofData).toBe(false);
    }
  });

  it("turns a measurement fact into its view, and nothing else", () => {
    const fact: Fact = FactSchema.parse({
      factId: "f_1",
      visitId: "v_1",
      key: "narrowest_passage_width_cm",
      value: "82",
      confidence: 0.85,
      source: { type: "measurement", method: "photo_reference", tolerance: 0.06, photoId: "p_1", reference: { kind: "folding_rule", label: "Folding rule, fully open", lengthCm: 200, line: h(0.8, 0.1, 0.9) }, line: h(0.5, 0.3, 0.62), placedBy: "human" },
      supersedes: null,
      createdAt: "2026-11-28T16:00:00.000Z",
    });
    expect(toMeasurement(fact)).toMatchObject({ label: "Narrowest passage, width", text: "82 cm", toleranceText: "± 4.9 cm", method: "photo_reference" });
    expect(measurementHow(fact.source as never)).toBe("Measured in a photo against folding rule, fully open (200 cm), within about 6 percent, checked by the consultant.");
    expect(toMeasurement({ ...fact, source: { type: "photo", photoId: "p_1" } })).toBeNull();
  });
});

describe("measureKeysForItem", () => {
  it("finds the measurement an item takes from its title", async () => {
    const { measureKeysForItem } = await import("./measure");
    expect(measureKeysForItem("Roof pitch")).toEqual(["roof_pitch_deg"]);
    expect(measureKeysForItem("What are the dimensions of the narrowest and lowest passage on the way to the room?")).toEqual(["narrowest_passage_width_cm", "lowest_passage_height_cm"]);
    expect(measureKeysForItem("How far is the heat pump's location from neighbouring buildings?")).toEqual(["hp_neighbour_distance_m"]);
    expect(measureKeysForItem("Dachneigung")).toEqual(["roof_pitch_deg"]);
  });
  it("leaves other items alone", async () => {
    const { measureKeysForItem } = await import("./measure");
    for (const title of ["Desired system size in kWp", "Can scaffolding be put up?", "Meter number", "Tile type", "More information about the building"]) expect(measureKeysForItem(title)).toEqual([]);
  });
});
