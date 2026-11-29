import { MeasureProposalSchema, RoofLookupResultSchema, SaveMeasurementResultSchema, type Fact } from "@onsite/shared";
import { Hono } from "hono";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { conflictForKey, sourceRank } from "../pipeline/evidence";
import { startRun } from "../pipeline/run";
import { fakeDeps, fakeFetch, jsonResponse, seedVisit, VISIT_ID } from "../testing/fakes";
import { toLine } from "./propose";
import { createRoofDataClient, orientationOf, toRoofData } from "./roofData";
import { createMeasureRoutes } from "./routes";
import { draftsFromRoof, manualValue, measurementsOf } from "./save";

// The pipeline has its own tests. Here it is enough to see which run a measurement asks for.
vi.mock("../pipeline/run", async (original) => ({
  ...(await original<typeof import("../pipeline/run")>()),
  startRun: vi.fn((_deps: unknown, request: { visitId: string }) => ({ visitId: request.visitId, runId: "r_test" })),
}));
beforeEach(() => {
  vi.mocked(startRun).mockClear();
});

const h = (y: number, x1: number, x2: number) => ({ a: { x: x1, y }, b: { x: x2, y } });

/** What the Solar API answers for a house with a south and a north face and a small porch roof. */
const SOLAR_REPLY = {
  name: "buildings/abc",
  center: { latitude: 52.52001, longitude: 13.40501 },
  imageryDate: { year: 2023, month: 6, day: 14 },
  imageryQuality: "HIGH",
  solarPotential: {
    maxArrayPanelsCount: 24,
    maxArrayAreaMeters2: 47.1,
    panelCapacityWatts: 400,
    wholeRoofStats: { areaMeters2: 118.4, groundAreaMeters2: 96.2 },
    roofSegmentStats: [
      { pitchDegrees: 37.6, azimuthDegrees: 358, stats: { areaMeters2: 56.2 } },
      { pitchDegrees: 38.2, azimuthDegrees: 178, stats: { areaMeters2: 55.9 } },
      { pitchDegrees: 12, azimuthDegrees: 90, stats: { areaMeters2: 2.1 } },
    ],
  },
};

async function setup(options: Parameters<typeof fakeDeps>[0] = {}, solar: (url: string) => Response = () => jsonResponse(SOLAR_REPLY)) {
  const deps = fakeDeps(options);
  const solarFetch = fakeFetch((call) => solar(call.url));
  const routes = createMeasureRoutes({ ...deps, roofData: createRoofDataClient({ apiKey: "maps-key" }, solarFetch.fetchFn) });
  const app = new Hono();
  app.post("/api/visits/:id/photos/:photoId/measure", routes.propose);
  app.post("/api/visits/:id/measurements", routes.save);
  app.post("/api/visits/:id/roof-data", routes.roofData);
  await seedVisit(deps.store);
  // A real 800 x 600 JPEG, because the routes read the photo's shape from the file.
  const data = new Uint8Array(await sharp({ create: { width: 800, height: 600, channels: 3, background: "#888" } }).jpeg().toBuffer());
  const filePath = await deps.partners.storage.put({ visitId: VISIT_ID, photoId: "p_door", mimeType: "image/jpeg", data });
  await deps.store.insert("photos", [
    { photoId: "p_door", visitId: VISIT_ID, filePath, fileHash: "h", mimeType: "image/jpeg", origin: "upload", uploadedAt: "2026-11-28T16:00:00.000Z", category: "passage", caption: "A cellar door.", quality: null, readableText: [], duplicateOfPhotoId: null, model: null, analyzedAt: null },
  ]);
  const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ...deps, post, solarCalls: solarFetch.calls };
}

const photoBody = { method: "photo_reference", key: "narrowest_passage_width_cm", photoId: "p_door", reference: { kind: "folding_rule", lengthCm: 200, line: h(0.8, 0.1, 0.9) }, line: h(0.5, 0.3, 0.62), placedBy: "human" };

describe("proposal", () => {
  it("turns the model's points into two lines and a target", async () => {
    const t = await setup({ gemini: () => ({ referenceKind: "folding_rule", referenceStart: [800, 100], referenceEnd: [800, 900], target: "narrowest_passage_width_cm", targetStart: [500, 300], targetEnd: [500, 620], note: "Marked the rule on the floor and the door opening." }) });
    const proposal = MeasureProposalSchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/photos/p_door/measure`, {})).json());
    expect(proposal).toMatchObject({ fromModel: true, key: "narrowest_passage_width_cm", reference: { kind: "folding_rule", lengthCm: 200, line: h(0.8, 0.1, 0.9) }, line: h(0.5, 0.3, 0.62) });
    expect(proposal.aspect).toBeCloseTo(4 / 3, 3);
    expect(t.gemini.requests[0]).toMatchObject({ step: "measure", tier: "strong", visitId: VISIT_ID });
    expect(t.store.tables.facts).toHaveLength(0);
  });

  it("keeps no reference the model did not find, and still opens without a model", async () => {
    const none = await setup({ gemini: () => ({ referenceKind: "none", referenceStart: [1, 1], referenceEnd: [5, 900], target: "none", targetStart: null, targetEnd: null, note: "Lay an open folding rule across the doorway." }) });
    expect(MeasureProposalSchema.parse(await (await none.post(`/api/visits/${VISIT_ID}/photos/p_door/measure`, { key: "scaffolding_clearance_cm" })).json())).toMatchObject({ reference: null, line: null, key: "scaffolding_clearance_cm", fromModel: true });

    const down = await setup();
    const reply = await down.post(`/api/visits/${VISIT_ID}/photos/p_door/measure`, {});
    expect(reply.status).toBe(200);
    expect(MeasureProposalSchema.parse(await reply.json())).toMatchObject({ reference: null, line: null, fromModel: false });
    expect((await down.post(`/api/visits/${VISIT_ID}/photos/p_nope/measure`, {})).status).toBe(404);
  });

  it("reads points as [y, x] on a 0 to 1000 grid", () => {
    expect(toLine([250, 100], [750, 2000])).toEqual({ a: { x: 0.1, y: 0.25 }, b: { x: 1, y: 0.75 } });
    expect(toLine([250, 100], [251, 101])).toBeNull();
    expect(toLine(null, [1, 2])).toBeNull();
  });
});

describe("saving a measurement", () => {
  it("stores a photo measurement as a fact with everything needed to show it again", async () => {
    const t = await setup();
    const reply = await t.post(`/api/visits/${VISIT_ID}/measurements`, photoBody);
    expect(reply.status).toBe(201);
    const result = SaveMeasurementResultSchema.parse(await reply.json());
    expect(result.measurements).toMatchObject([{ key: "narrowest_passage_width_cm", value: "80", text: "80 cm", method: "photo_reference" }]);
    expect(t.store.tables.facts).toMatchObject([
      { key: "narrowest_passage_width_cm", value: "80", supersedes: null, source: { type: "measurement", method: "photo_reference", photoId: "p_door", placedBy: "human", reference: { kind: "folding_rule", lengthCm: 200 } } },
    ]);
    expect(result.measurements[0]!.confidence).toBeGreaterThanOrEqual(0.8);
    // No checklist has been filled yet, so there is nothing to update: the first full run reads the fact.
    expect(result.runId).toBeNull();
    expect(startRun).not.toHaveBeenCalled();
  });

  it("replaces the earlier measurement of the same thing and asks for a partial run once there is a checklist", async () => {
    const t = await setup();
    await t.store.insert("answers", [{ visitId: VISIT_ID, itemId: "x", version: 1, type: "Freetext", value: null, status: "missing", confidence: 0, evidenceFactIds: [], source: "ai", note: null, runId: "r_0", createdAt: "2026-11-28T16:00:00.000Z" }]);
    await t.post(`/api/visits/${VISIT_ID}/measurements`, photoBody);
    const second = SaveMeasurementResultSchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/measurements`, { method: "manual", key: "narrowest_passage_width_cm", value: "78,5" })).json());

    const [first, typed] = t.store.tables.facts as [Fact, Fact];
    expect(typed).toMatchObject({ value: "78.5", confidence: 1, supersedes: first.factId, source: { method: "manual", tolerance: null } });
    expect(measurementsOf(t.store.tables.facts).map((measurement) => measurement.value)).toEqual(["78.5"]);
    expect(second.runId).toBe("r_test");
    expect(vi.mocked(startRun).mock.calls.at(-1)![1]).toEqual({ scope: "partial", visitId: VISIT_ID, trigger: { type: "new_facts", factIds: [typed.factId] } });
  });

  it("uses the known length of a standard reference, whatever the phone sends", async () => {
    const t = await setup();
    await t.post(`/api/visits/${VISIT_ID}/measurements`, { ...photoBody, reference: { ...photoBody.reference, lengthCm: 2000 } });
    expect(t.store.tables.facts[0]!.value).toBe("80");
  });

  it("turns down what cannot be right", async () => {
    const t = await setup();
    const bad = [
      { ...photoBody, line: h(0.5, 0.3, 0.3001) },
      { ...photoBody, key: "roof_area_m2" },
      { ...photoBody, photoId: "p_other" },
      { ...photoBody, reference: { kind: "custom", lengthCm: 5000, line: h(0.8, 0.1, 0.2) }, line: h(0.5, 0, 1) },
      { method: "manual", key: "roof_pitch_deg", value: "120" },
      { method: "manual", key: "roof_orientation", value: "upwards" },
      { method: "manual", key: "heating_fuel", value: "gas" },
    ];
    for (const body of bad) expect((await t.post(`/api/visits/${VISIT_ID}/measurements`, body)).status, JSON.stringify(body)).toBeGreaterThanOrEqual(400);
    expect(t.store.tables.facts).toHaveLength(0);
    expect((await t.post("/api/visits/v_nope/measurements", photoBody)).status).toBe(404);
    expect(manualValue("roof_orientation", "South East")).toBe("south_east");
  });
});

describe("roof data", () => {
  it("summarises the building and only stores it when asked to", async () => {
    const t = await setup();
    const asked = { latitude: 52.52, longitude: 13.405 };
    const looked = RoofLookupResultSchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/roof-data`, asked)).json());
    expect(looked.saved).toBeNull();
    expect(looked.roof).toMatchObject({ roofAreaM2: 118.4, usableAreaM2: 47.1, maxModules: 24, maxKwp: 9.6, pitchDeg: 38, orientation: "south", imageryYear: 2023, imageryQuality: "HIGH" });
    // The porch roof is too small to count as a face.
    expect(looked.roof.faces.map((face) => face.orientation)).toEqual(["north", "south"]);
    expect(looked.roof.distanceM).toBeLessThan(5);
    expect(t.store.tables.facts).toHaveLength(0);
    expect(t.solarCalls[0]!.url).toContain("location.latitude=52.52&location.longitude=13.405");

    const saved = RoofLookupResultSchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/roof-data`, { ...asked, save: true })).json()).saved!;
    expect(Object.fromEntries(saved.measurements.map((measurement) => [measurement.key, measurement.value]))).toEqual({
      roof_area_m2: "118",
      roof_usable_area_m2: "47",
      pv_max_modules: "24",
      pv_max_kwp: "9.6",
      roof_pitch_deg: "38",
      roof_orientation: "south",
    });
    expect(saved.measurements.every((measurement) => measurement.confidence >= 0.8 && measurement.source.url?.includes("google.com/maps"))).toBe(true);
    // The second request was answered from memory.
    expect(t.solarCalls).toHaveLength(1);
  });

  it("is careful when the building is far from where the consultant stands, and with coarse imagery", () => {
    const far = draftsFromRoof(toRoofData(SOLAR_REPLY, { latitude: 52.5206, longitude: 13.405 }));
    expect(far[0]!.confidence).toBe(0.6);
    expect(far[0]!.source.note).toContain("check that it is the right one");
    const coarse = draftsFromRoof(toRoofData({ ...SOLAR_REPLY, imageryQuality: "BASE" }, SOLAR_REPLY.center));
    expect(coarse[0]!.confidence).toBeLessThan(0.7);
    // A reply with nothing in it gives no measurements instead of made-up ones.
    expect(draftsFromRoof(toRoofData({}, SOLAR_REPLY.center))).toEqual([]);
  });

  it("names the direction a face points to", () => {
    expect([0, 90, 135, 180, 225, 270, 330].map((azimuth) => orientationOf(azimuth, 35))).toEqual(["north", "east", "south_east", "south", "south_west", "west", "north"]);
    expect(orientationOf(180, 2)).toBe("flat");
    const eastWest = toRoofData({ solarPotential: { roofSegmentStats: [{ pitchDegrees: 30, azimuthDegrees: 92, stats: { areaMeters2: 40 } }, { pitchDegrees: 30, azimuthDegrees: 271, stats: { areaMeters2: 38 } }] } }, SOLAR_REPLY.center);
    expect(eastWest.orientation).toBe("east_west");
  });

  it("says plainly what went wrong", async () => {
    const none = await setup({}, () => jsonResponse({ error: { status: "NOT_FOUND" } }, 404));
    expect((await none.post(`/api/visits/${VISIT_ID}/roof-data`, { latitude: 1, longitude: 1 })).status).toBe(404);

    // An older server that does not know the widest quality level is asked again with the next one.
    const older = await setup({}, (url) => (url.includes("BASE") ? jsonResponse({ error: {} }, 400) : jsonResponse(SOLAR_REPLY)));
    expect((await older.post(`/api/visits/${VISIT_ID}/roof-data`, { latitude: 52.52, longitude: 13.405 })).status).toBe(200);
    expect(older.solarCalls.map((call) => /requiredQuality=(\w+)/.exec(call.url)![1])).toEqual(["BASE", "LOW"]);

    const address = await setup({}, (url) => (url.includes("geocode") ? jsonResponse({ status: "OK", results: [{ geometry: { location: { lat: 52.52, lng: 13.405 } } }] }) : jsonResponse(SOLAR_REPLY)));
    expect((await address.post(`/api/visits/${VISIT_ID}/roof-data`, { address: "Musterstr. 1, Berlin" })).status).toBe(200);
    expect((await address.post(`/api/visits/${VISIT_ID}/roof-data`, {})).status).toBe(400);
    // A visit without an address cannot be looked up by it.
    expect((await address.post(`/api/visits/${VISIT_ID}/roof-data`, { visitAddress: true })).status).toBe(400);
  });

  it("finds the house when the address point is further than Google's reach from the building", async () => {
    // Nothing at the point itself (the street in front of the house), a building 40 m to the north.
    const t = await setup({}, (url) => (url.includes("location.latitude=52.52&") ? jsonResponse({ error: { status: "NOT_FOUND", message: "Requested entity was not found." } }, 404) : url.includes("location.latitude=52.5203") ? jsonResponse(SOLAR_REPLY) : jsonResponse({ error: { status: "NOT_FOUND" } }, 404)));
    const reply = await t.post(`/api/visits/${VISIT_ID}/roof-data`, { latitude: 52.52, longitude: 13.405 });
    expect(reply.status).toBe(200);
    expect(RoofLookupResultSchema.parse(await reply.json()).roof.maxModules).toBe(24);
  });

  it("tells a refused key and a vague address apart from a missing building", async () => {
    const badKey = await setup({}, () => jsonResponse({ error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key.", details: [{ reason: "API_KEY_INVALID" }] } }, 400));
    const refused = await badKey.post(`/api/visits/${VISIT_ID}/roof-data`, { latitude: 52.52, longitude: 13.405 });
    expect(refused.status).toBe(503);
    expect(((await refused.json()) as { message: string }).message).toContain("not valid");
    expect(badKey.solarCalls).toHaveLength(1);

    const blocked = await setup({}, () => jsonResponse({ error: { code: 403, status: "PERMISSION_DENIED", message: "Requests to this API solar.googleapis.com method are blocked.", details: [{ reason: "API_KEY_SERVICE_BLOCKED" }] } }, 403));
    expect(((await (await blocked.post(`/api/visits/${VISIT_ID}/roof-data`, { latitude: 52.52, longitude: 13.405 })).json()) as { message: string }).message).toContain("not enabled");

    const town = await setup({}, (url) => (url.includes("geocode") ? jsonResponse({ status: "OK", results: [{ types: ["locality", "political"], geometry: { location: { lat: 52.52, lng: 13.405 }, location_type: "APPROXIMATE" } }] }) : jsonResponse(SOLAR_REPLY)));
    const vague = await town.post(`/api/visits/${VISIT_ID}/roof-data`, { address: "Berlin" });
    expect(vague.status).toBe(400);
    expect(((await vague.json()) as { message: string }).message).toContain("house number");
    expect(town.solarCalls.filter((call) => call.url.includes("solar"))).toHaveLength(0);
  });

  it("uses the position stored with the visit's address, with no geocoding", async () => {
    const t = await setup();
    await t.store.insert("visits", [{ ...(await t.store.getVisit(VISIT_ID))!, address: { street: "Musterstr.", houseNumber: "1", postalCode: "10115", city: "Berlin", countryCode: "DE", latitude: 52.52, longitude: 13.405 } }]);
    const looked = RoofLookupResultSchema.parse(await (await t.post(`/api/visits/${VISIT_ID}/roof-data`, { visitAddress: true })).json());
    expect(looked.roof.distanceM).toBeLessThan(5);
    expect(t.solarCalls).toHaveLength(1);
    expect(t.solarCalls[0]!.url).toContain("location.latitude=52.52&location.longitude=13.405");

    const noKey = createRoofDataClient({ apiKey: undefined });
    await expect(noKey.lookup({ latitude: 1, longitude: 1 })).rejects.toMatchObject({ status: 503 });
  });
});

describe("measurements as evidence", () => {
  const fact = (value: string, source: Fact["source"], id: string): Fact => ({ factId: id, visitId: VISIT_ID, key: "narrowest_passage_width_cm", value, confidence: 0.85, source, supersedes: null, createdAt: "2026-11-28T16:00:00.000Z" });
  const said = (value: string) => fact(value, { type: "transcript", segmentIndex: 1, quote: "about eighty", speakerRole: "homeowner", certainty: "guessed", origin: "meeting" }, `f_said_${value}`);
  const measured = fact("84", { type: "measurement", method: "photo_reference", tolerance: 0.07, photoId: "p_door" }, "f_measured");

  it("agrees with a spoken value inside its tolerance and disagrees outside it", () => {
    expect(conflictForKey("narrowest_passage_width_cm", [measured, said("80")], new Map())).toBeNull();
    const conflict = conflictForKey("narrowest_passage_width_cm", [said("70"), measured], new Map())!;
    // The measurement is the side that is pre-selected.
    expect(conflict.sides[0]!.values).toEqual(["84"]);
  });

  it("ranks a typed value above a photo measurement, and both above a guess", () => {
    const typed = fact("82", { type: "measurement", method: "manual", tolerance: null }, "f_typed");
    expect(sourceRank(typed, new Map())).toBeGreaterThan(sourceRank(measured, new Map()));
    expect(sourceRank(measured, new Map())).toBeGreaterThan(sourceRank(said("80"), new Map()));
  });
});
