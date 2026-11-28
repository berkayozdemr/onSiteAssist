import { FinishRefusedSchema, VisitClosureSchema, VisitDetailSchema, leaveGaps, type Checklist } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { fakeDeps, seedVisit, VISIT_ID } from "../testing/fakes";
import { createLeaveRoutes } from "./leave";
import { createVisitRoutes } from "./routes";

function setup() {
  const deps = fakeDeps();
  const leave = createLeaveRoutes(deps);
  const app = new Hono();
  app.get("/api/visits/:id", createVisitRoutes(deps).get);
  app.post("/api/visits/:id/finish", leave.finish);
  app.post("/api/visits/:id/reopen", leave.reopen);
  const post = (path: string, body?: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  const visit = async () => VisitDetailSchema.parse(await (await app.request(`/api/visits/${VISIT_ID}`)).json());
  return { ...deps, app, post, visit };
}

const openCount = leaveGaps(exampleChecklist as Checklist, null).length;

describe("leave-site gate", () => {
  it("refuses to mark a visit done while must-haves are open, and names them", async () => {
    const t = setup();
    await seedVisit(t.store);
    const reply = await t.post(`/api/visits/${VISIT_ID}/finish`);
    expect(reply.status).toBe(409);
    const refused = FinishRefusedSchema.parse(await reply.json());
    expect(refused.gaps).toHaveLength(openCount);
    expect(t.store.tables.visit_closures).toHaveLength(0);
    expect((await t.visit()).closure).toBeNull();
  });

  it("needs a real reason to leave anyway, and stores it with what was left open", async () => {
    const t = setup();
    await seedVisit(t.store);
    expect((await t.post(`/api/visits/${VISIT_ID}/finish`, { overrideReason: "later" })).status).toBe(400);
    expect(t.store.tables.visit_closures).toHaveLength(0);

    const reply = await t.post(`/api/visits/${VISIT_ID}/finish`, { overrideReason: "  Homeowner had to leave, roof not reachable today.  " });
    expect(reply.status).toBe(200);
    const closure = VisitClosureSchema.parse(await reply.json());
    expect(closure).toMatchObject({ status: "done", overrideReason: "Homeowner had to leave, roof not reachable today." });
    expect(closure.openGaps).toHaveLength(openCount);
    expect((await t.visit()).closure).toMatchObject({ status: "done", overrideReason: closure.overrideReason });
  });

  it("opens a done visit again", async () => {
    const t = setup();
    await seedVisit(t.store);
    await t.post(`/api/visits/${VISIT_ID}/finish`, { overrideReason: "No access to the cellar today." });
    expect((await t.post(`/api/visits/${VISIT_ID}/reopen`)).status).toBe(200);
    expect((await t.visit()).closure).toBeNull();
    expect(t.store.tables.visit_closures.map((row) => row.status)).toEqual(["done", "open"]);
  });

  it("waits for a run that is still going", async () => {
    const t = setup();
    await seedVisit(t.store);
    await t.store.insert("progress_events", [{ visitId: VISIT_ID, runId: "r_1", seq: 1, at: new Date().toISOString(), type: "run_started", scope: "full" } as never]);
    const reply = await t.post(`/api/visits/${VISIT_ID}/finish`, { overrideReason: "No access to the cellar today." });
    expect(reply.status).toBe(409);
    expect(await reply.json()).toMatchObject({ error: "run_in_progress" });
  });

  it("answers 404 for a visit that does not exist", async () => {
    const t = setup();
    expect((await t.post("/api/visits/v_nope/finish")).status).toBe(404);
    expect((await t.post("/api/visits/v_nope/reopen")).status).toBe(404);
  });
});
