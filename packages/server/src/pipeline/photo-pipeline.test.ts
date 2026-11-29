import { FactSchema, PhotoRecordSchema, type PhotoRecord, type PhotoSlot } from "@onsite/shared";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config";
import type { GenerateJsonRequest } from "../partners/gemini";
import type { Partners } from "../partners";
import type { PhotoVisionReply } from "../prompts/02-photo-vision";
import { analyzePhotos, buildQuality, cleanFacts, clearPhotoAnalysisCache, trustedFacts } from "./02-photo-vision";
import { applySlotRules, matchPhotosToSlots, slotsByCategoryRule } from "./03-slot-matching";
import type { RunContext } from "./types";

const goodQuality = { blur: false, glare: false, dark: false, finger: false, partlyHidden: false, usable: true, score: 0.9, note: "" };

function reply(overrides: Partial<PhotoVisionReply> = {}): PhotoVisionReply {
  return { category: "meter_cabinet", categoryConfidence: 0.9, caption: "Open meter cabinet.", quality: goodQuality, readableText: [], facts: [], ...overrides };
}

function photo(id: string, overrides: Partial<PhotoRecord> = {}): PhotoRecord {
  return {
    photoId: id, visitId: "v_1", filePath: id, fileHash: `hash_${id}`, mimeType: "image/jpeg", origin: "upload", uploadedAt: "2026-11-28T16:00:00.000Z",
    category: null, caption: null, quality: null, readableText: [], duplicateOfPhotoId: null, model: null, analyzedAt: null, ...overrides,
  };
}

/** A sharp-edged test picture. Different seeds give clearly different pictures. */
async function picture(seed: number): Promise<Uint8Array> {
  const size = 64;
  const pixels = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i += 1) {
    const x = i % size;
    const y = Math.floor(i / size);
    const on = (Math.floor(x / (4 + seed)) + Math.floor(y / (3 + seed * 2))) % 2 === 0;
    pixels.fill(on ? 230 : 40 + seed * 10, i * 3, i * 3 + 3);
  }
  return new Uint8Array(await sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).jpeg().toBuffer());
}

function context(gemini: (request: GenerateJsonRequest<unknown>) => unknown, files: Record<string, Uint8Array> = {}) {
  const calls: GenerateJsonRequest<unknown>[] = [];
  const events: unknown[] = [];
  const partners = {
    gemini: {
      generateJson: async (request: GenerateJsonRequest<unknown>) => {
        calls.push(request);
        return { data: request.schema.parse(await gemini(request)), usage: {} };
      },
    },
    storage: { get: async (path: string) => ({ mimeType: "image/jpeg", data: files[path] as Uint8Array }) },
    store: { findPhotoByHash: async () => Promise.reject(new Error("not built")), listFacts: async () => [] },
  } as unknown as Partners;
  const ctx: RunContext = { visitId: "v_1", runId: "r_1", scope: "full", config: loadConfig({ GEMINI_PHOTO_TIER: "fast" }), partners, emit: async (event) => void events.push(event) };
  return { ctx, calls, events };
}

describe("step 2: photo vision", () => {
  beforeEach(() => clearPhotoAnalysisCache());

  it("fills the photo record and turns model facts into facts with a photo source", async () => {
    const { ctx, calls, events } = context(
      () => reply({ facts: [{ key: "meter_cabinet_wooden_board", value: "yes", confidence: 0.9 }, { key: "main_fuse_rating_a", value: "35 A", confidence: 0.8 }], readableText: [{ kind: "fuse_rating", text: " 3 x 35 A " }] }),
      { a: await picture(1) },
    );
    const [result] = await analyzePhotos(ctx, [photo("a")]);
    expect(PhotoRecordSchema.parse(result?.photo)).toMatchObject({ category: "meter_cabinet", model: "gemini-3.8-flash", readableText: [{ kind: "fuse_rating", text: "3 x 35 A" }] });
    expect(result?.facts).toHaveLength(1); // "35 A" is not a plain number, so that fact is dropped
    expect(FactSchema.parse(result?.facts[0])).toMatchObject({ key: "meter_cabinet_wooden_board", value: "yes", source: { type: "photo", photoId: "a" } });
    expect(calls[0]).toMatchObject({ tier: "fast", thinkingBudget: 0, step: "photo_vision", visitId: "v_1" });
    expect(calls[0]?.images?.[0]?.mimeType).toBe("image/jpeg");
    expect(events).toEqual([{ type: "step_progress", step: "photo_vision", done: 1, total: 1 }]);
  });

  it("analyses the same file only once, across calls too", async () => {
    const data = await picture(1);
    const { ctx, calls } = context(() => reply({ facts: [{ key: "screw_fuses_present", value: "yes", confidence: 0.9 }] }), { a: data, b: data });
    const results = await analyzePhotos(ctx, [photo("a", { fileHash: "same" }), photo("b", { fileHash: "same" })]);
    expect(calls).toHaveLength(1);
    expect(results[1]?.photo).toMatchObject({ category: "meter_cabinet", duplicateOfPhotoId: "a" });
    expect(results[1]?.facts).toEqual([]);

    const again = await analyzePhotos(ctx, [photo("c", { fileHash: "same" })]);
    expect(calls).toHaveLength(1);
    expect(again[0]?.facts[0]).toMatchObject({ key: "screw_fuses_present", source: { type: "photo", photoId: "c" } });
  });

  it("judges what a screen shows only for the demo visit", async () => {
    const { ctx, calls } = context(() => reply(), { a: await picture(1), b: await picture(3) });
    await analyzePhotos(ctx, [photo("a")]);
    expect(calls[0]?.prompt).not.toMatch(/screen/);
    await analyzePhotos({ ...ctx, screenPhotosAllowed: true }, [photo("b", { fileHash: "other" })]);
    expect(calls[1]?.prompt).toMatch(/photo of a screen does not make it unusable/);
  });

  it("asks the strong model when the fast one is unsure", async () => {
    const { ctx, calls } = context((request) => (request.tier === "fast" ? reply({ categoryConfidence: 0.3, category: "other" }) : reply({ category: "wallbox" })), { a: await picture(2) });
    const [result] = await analyzePhotos(ctx, [photo("a")]);
    expect(calls.map((call) => call.tier)).toEqual(["fast", "strong"]);
    expect(result?.photo).toMatchObject({ category: "wallbox", model: "gemini-4-neon" });
  });

  it("keeps going when one photo fails, and fails when all do", async () => {
    const files = { a: await picture(1), b: await picture(3) };
    const { ctx } = context((request) => {
      if (request.images?.[0]?.data.length === undefined) throw new Error("no image");
      return reply();
    }, { a: files.a });
    const results = await analyzePhotos(ctx, [photo("a"), photo("b")]);
    expect(results[0]?.photo.category).toBe("meter_cabinet");
    expect(results[1]?.photo.category).toBeNull();

    clearPhotoAnalysisCache();
    const broken = context(() => reply(), {});
    await expect(analyzePhotos(broken.ctx, [photo("x")])).rejects.toThrow(/every photo/);
  });

  it("merges the model verdict with the local check", () => {
    expect(buildQuality(goodQuality, { sharpness: 2000, brightness: 120 })).toEqual({ blur: false, glare: false, dark: false, obstruction: false, usable: true, score: 0.9 });
    const finger = buildQuality({ ...goodQuality, finger: true, glare: true, usable: false, score: 0.8, note: "" }, { sharpness: 100, brightness: 120 });
    expect(finger).toMatchObject({ obstruction: true, blur: true, usable: false, score: 0.4, issues: ["finger", "glare", "blur"] });
    expect(finger.note).toContain("finger");
  });

  it("lets a dark or blurred unusable photo prove nothing, and never reads the main fuse off a meter", () => {
    const facts = [
      { key: "meter_cabinet_wooden_board" as const, value: "yes", confidence: 0.9 },
      { key: "main_fuse_rating_a" as const, value: "35", confidence: 0.9 },
    ];
    const quality = { blur: false, glare: false, dark: false, obstruction: false, usable: true, score: 0.9 };
    expect(trustedFacts("meter_cabinet", quality, facts)).toEqual(facts);
    expect(trustedFacts("meter_cabinet", { ...quality, dark: true, usable: false, score: 0.2 }, facts)).toEqual([]);
    expect(trustedFacts("service_connection_box", { ...quality, blur: true, usable: false, score: 0.2 }, facts)).toEqual([]);
    // Flawed but still usable, or spoiled in one place only: what was read from the rest counts.
    expect(trustedFacts("meter_cabinet", { ...quality, dark: true, score: 0.5 }, facts)).toEqual(facts);
    expect(trustedFacts("heating_nameplate", { ...quality, glare: true, usable: false, score: 0.3 }, facts)).toEqual(facts);
    expect(trustedFacts("meter", quality, facts).map((fact) => fact.key)).toEqual(["meter_cabinet_wooden_board"]);
  });

  it("drops badly written facts and repeats", () => {
    const facts = cleanFacts([
      { key: "roof_material", value: "fibre_cement", confidence: 0.9 },
      { key: "roof_material", value: "slate", confidence: 0.5 },
      { key: "tile_type", value: "round", confidence: 0.9 },
      { key: "roof_obstruction", value: "chimney", confidence: 0.9 },
      { key: "roof_obstruction", value: "skylight", confidence: 0.9 },
    ]);
    expect(facts.map((fact) => `${fact.key}=${fact.value}`)).toEqual(["roof_material=fibre_cement", "roof_obstruction=chimney", "roof_obstruction=skylight"]);
  });
});

function slot(partId: string, title: string, overrides: Partial<PhotoSlot> = {}): PhotoSlot {
  return { slotId: `item_${partId}:${partId}`, itemId: `item_${partId}`, partId, itemTitle: title, title, description: "", required: true, maxAttachments: 10, allowedAttachmentType: "Image", segmentKey: "b0.s0", ...overrides };
}
const analysed = (id: string, category: PhotoRecord["category"], score = 0.9, usable = true, extra: Partial<PhotoRecord> = {}) =>
  photo(id, { category, caption: `${category} photo`, quality: { blur: !usable, glare: false, dark: false, obstruction: false, usable, score, ...(usable ? {} : { note: "The picture is blurred.", issues: ["blur" as const] }) }, analyzedAt: "2026-11-28T16:00:00.000Z", ...extra });

describe("step 3: slot matching", () => {
  const cabinet = slot("cab", "Open meter cabinet");
  const meterPv = slot("m1", "Meter 1.8.0 (readable meter number and reading)");
  const meterHp = slot("m2", "Meter 1.8.0 (readable meter number and reading)", { segmentKey: "b3.s0" });
  const heating = slot("heat", "Current heating system");
  const slots = [cabinet, meterPv, meterHp, heating];

  it("ranks by quality, keeps poor photos and marks them for a retake", () => {
    const photos = [analysed("blurry", "meter_cabinet", 0.3, false), analysed("fine", "meter_cabinet", 0.7), analysed("best", "meter_cabinet", 0.95)];
    const result = applySlotRules({ slots, photos }, photos.map((p) => ({ photoId: p.photoId, slotIds: [cabinet.slotId], reason: "cabinet" })));
    expect(result.assignments[0]).toMatchObject({ slotId: cabinet.slotId, photoIds: ["best", "fine", "blurry"], reshootPhotoIds: ["blurry"], needsReshoot: false, note: null });
    expect(result.emptySlotIds).toEqual([meterPv.slotId, meterHp.slotId, heating.slotId]);
    expect(result.unsortedPhotoIds).toEqual([]);
  });

  it("flags a slot whose only photo is poor, with a note for the consultant", () => {
    const photos = [analysed("glare", "meter", 0.3, false)];
    const result = applySlotRules({ slots, photos }, [{ photoId: "glare", slotIds: [meterPv.slotId], reason: null }]);
    expect(result.assignments.map((a) => a.slotId)).toEqual([meterPv.slotId, meterHp.slotId]); // the twin slot gets it too
    expect(result.assignments[0]).toMatchObject({ needsReshoot: true, reshootPhotoIds: ["glare"], note: "Retake this photo: The picture is blurred." });
  });

  it("enforces maxAttachments and reports what is left over as unsorted", () => {
    const tight = slot("one", "Roof tile", { maxAttachments: 1 });
    const photos = [analysed("a", "roof_tile", 0.6), analysed("b", "roof_tile", 0.9), analysed("c", "wallbox")];
    const result = applySlotRules({ slots: [tight], photos }, [
      { photoId: "a", slotIds: [tight.slotId], reason: null },
      { photoId: "b", slotIds: [tight.slotId, "made-up-slot"], reason: null },
      { photoId: "ghost", slotIds: [tight.slotId], reason: null },
    ]);
    expect(result.assignments[0]?.photoIds).toEqual(["b"]);
    expect(result.unsortedPhotoIds).toEqual(["a", "c"]);
  });

  it("never puts a photo into a slot for PDFs only", () => {
    const pdf = slot("pdf", "Power of attorney", { allowedAttachmentType: "Pdf" });
    const result = applySlotRules({ slots: [pdf], photos: [analysed("doc", "document")] }, [{ photoId: "doc", slotIds: [pdf.slotId], reason: null }]);
    expect(result).toMatchObject({ assignments: [], emptySlotIds: [pdf.slotId], unsortedPhotoIds: ["doc"] });
  });

  it("maps the model's short ids, and uses category rules for photos the model skipped", async () => {
    const photos = [analysed("p_cab", "meter_cabinet"), analysed("p_box", "wallbox"), analysed("p_heat", "heating_system"), photo("p_failed")];
    const { ctx, calls } = context(() => ({ assignments: [{ photo: "P1", slots: ["S1", "S99"], reason: "Shows the open cabinet." }, { photo: "P2", slots: [], reason: "No slot asks for a wallbox." }] }));
    const result = await matchPhotosToSlots(ctx, { slots, photos });
    expect(calls[0]?.prompt).toContain("S2: Meter 1.8.0");
    expect(calls[0]?.prompt).toContain("P3: [heating_system]");
    expect(calls[0]?.prompt).not.toContain("p_failed");
    expect(result.assignments).toMatchObject([
      { slotId: cabinet.slotId, photoIds: ["p_cab"], reason: "Shows the open cabinet." },
      { slotId: heating.slotId, photoIds: ["p_heat"], reason: "Sorted by photo category." },
    ]);
    expect(result.unsortedPhotoIds).toEqual(["p_box", "p_failed"]);
  });

  it("falls back to category rules when the model call fails", async () => {
    const photos = [analysed("m", "meter", 0.9, true, { caption: "Meter display showing 1.8.0" }), analysed("h", "heating_system")];
    const { ctx } = context(() => {
      throw new Error("model busy");
    });
    const result = await matchPhotosToSlots(ctx, { slots, photos });
    expect(result.assignments.map((a) => [a.slotId, a.photoIds])).toEqual([[meterPv.slotId, ["m"]], [meterHp.slotId, ["m"]], [heating.slotId, ["h"]]]);
    expect(slotsByCategoryRule(analysed("w", "wallbox"), slots)).toEqual([]);
  });
});
