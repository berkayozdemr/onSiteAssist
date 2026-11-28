import { describe, expect, it } from "vitest";
import { FACT_KEYS, FACT_KEY_LIST, isValidFactValue } from "./factKeys";
import { exampleChecklist, sampleFacts, sampleOutput, samplePhotos, sampleProgress } from "./fixtures";

describe("fact vocabulary", () => {
  it("gives every enum key its values and every number key a unit", () => {
    for (const key of FACT_KEY_LIST) {
      const spec: { kind: string; values?: readonly string[]; unit?: string } = FACT_KEYS[key];
      if (spec.kind === "enum") expect(spec.values?.length, key).toBeGreaterThan(1);
      if (spec.kind === "number") expect(spec.unit, key).toBeTruthy();
    }
  });
});

describe("sample fixtures", () => {
  // Importing ./fixtures already parses every sample against its schema.
  it("has facts with valid values and existing photos", () => {
    const photoIds = new Set(samplePhotos.map((photo) => photo.photoId));
    for (const fact of sampleFacts) {
      expect(isValidFactValue(fact.key, fact.value), `${fact.factId} ${fact.key}=${fact.value}`).toBe(true);
      if (fact.source.type === "photo") expect(photoIds.has(fact.source.photoId)).toBe(true);
    }
  });

  it("has an output that covers every answerable item of the example checklist with real ids", () => {
    const factIds = new Set(sampleFacts.map((fact) => fact.factId));
    const answerable = exampleChecklist.blocks
      .flatMap((block) => block.segments)
      .flatMap((segment) => segment.items)
      .filter((item) => ["Radio", "Checkbox", "Freetext", "Image", "Signature"].includes(item.type));
    expect(Object.keys(sampleOutput.items).sort()).toEqual(answerable.map((item) => item.id).sort());

    for (const item of answerable) {
      const out = sampleOutput.items[item.id]!;
      expect(out.type).toBe(item.type);
      if (out.type === "Radio" && out.value && item.type === "Radio") {
        expect(item.parts.map((part) => part.id)).toContain(out.value.partId);
      }
      if (out.type === "Image" && item.type === "Image") {
        expect(Object.keys(out.parts).sort()).toEqual(item.parts.map((part) => part.id).sort());
      }
      if ("evidence" in out) for (const evidence of out.evidence) expect(factIds.has(evidence.factId!)).toBe(true);
    }
  });

  it("has progress events in seq order", () => {
    expect(sampleProgress.map((event) => event.seq)).toEqual(sampleProgress.map((_, index) => index + 1));
  });
});
