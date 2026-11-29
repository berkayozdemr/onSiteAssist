import { VisitSummarySchema } from "@onsite/shared";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { BudgetReachedError } from "../budget";
import { fakeDeps } from "../testing/fakes";
import { DEMO_PHOTO_FILES, DEMO_VISIT_CREATOR } from "./demo";
import { createVisitRoutes } from "./routes";

/** No Gemini key, so the visit is made and no run is started: nothing keeps working after the test. */
function setup(env: Record<string, string> = { DEMO_MODE: "true" }) {
  const deps = fakeDeps({ env });
  const app = new Hono();
  app.post("/api/demo-visit", createVisitRoutes(deps).demo);
  const tap = () => app.request("/api/demo-visit", { method: "POST" });
  return { ...deps, tap };
}

describe("demo visit", () => {
  it("is only there in demo mode", async () => {
    const t = setup({});
    expect((await t.tap()).status).toBe(404);
    expect(t.store.tables.visits).toHaveLength(0);
  });

  it("makes a visit with the nine photos and the transcript, without the meter cabinet", async () => {
    const t = setup();
    const reply = await t.tap();
    expect(reply.status).toBe(201);
    const visit = VisitSummarySchema.parse(await reply.json());
    expect(visit).toMatchObject({ isDemo: true, isSample: false, photoCount: 9 });
    expect(visit.segmentCount).toBeGreaterThan(50);

    expect(t.store.tables.visits[0]).toMatchObject({ visitId: visit.visitId, createdBy: DEMO_VISIT_CREATOR, homeownerPhone: null });
    const names = t.store.tables.photos.map((photo) => photo.fileName).sort();
    expect(names).toEqual(DEMO_PHOTO_FILES);
    expect(names).not.toContain("IMG_2223.jpg");
    // Every photo is really in the storage, not only a row.
    for (const photo of t.store.tables.photos) expect((await t.partners.storage.get(photo.filePath)).data.byteLength).toBeGreaterThan(10_000);
  });

  it("hands out the same visit again when tapped twice, also at the same instant", async () => {
    const t = setup();
    const replies = await Promise.all([t.tap(), t.tap(), t.tap()]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([200, 200, 201]);
    const ids = new Set(await Promise.all(replies.map(async (reply) => VisitSummarySchema.parse(await reply.json()).visitId)));
    expect(ids.size).toBe(1);
    expect(t.store.tables.visits).toHaveLength(1);
    expect(t.store.tables.photos).toHaveLength(9);
  });

  it("makes a new visit once the last one is too old, or failed", async () => {
    const t = setup();
    const first = VisitSummarySchema.parse(await (await t.tap()).json());
    // A failed run: the visit is not handed out again.
    await t.store.insert("progress_events", [
      { visitId: first.visitId, runId: "r_1", seq: 1, at: new Date().toISOString(), type: "run_started", scope: "full" } as never,
      { visitId: first.visitId, runId: "r_1", seq: 2, at: new Date().toISOString(), type: "run_failed", error: "no" } as never,
    ]);
    const second = await t.tap();
    expect(second.status).toBe(201);
    const secondId = VisitSummarySchema.parse(await second.json()).visitId;
    expect(secondId).not.toBe(first.visitId);

    // Older than the reuse time: a new one.
    const row = t.store.tables.visits.find((visit) => visit.visitId === secondId)!;
    row.createdAt = new Date(Date.now() - 11 * 60_000).toISOString();
    expect((await t.tap()).status).toBe(201);
    expect(t.store.tables.visits).toHaveLength(3);
  });

  it("makes a new visit on every tap when reuse is switched off", async () => {
    const t = setup({ DEMO_MODE: "true", DEMO_VISIT_REUSE_MINUTES: "0" });
    expect((await t.tap()).status).toBe(201);
    expect((await t.tap()).status).toBe(201);
  });

  it("stores nothing when today's budget is used up", async () => {
    const t = setup();
    t.partners.budget = { check: async () => Promise.reject(new BudgetReachedError("day", 5)) };
    const reply = await t.tap();
    expect(reply.status).toBe(409);
    expect(await reply.json()).toMatchObject({ error: "budget_reached" });
    expect(t.store.tables.visits).toHaveLength(0);
    expect(t.store.tables.photos).toHaveLength(0);
  });
});
