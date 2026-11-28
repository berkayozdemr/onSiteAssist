import { readFileSync } from "node:fs";
import { SAMPLE_VISIT_ID, type Role } from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configureLogging } from "../log";
import type { VisitRow } from "../partners/clickhouse";
import { fakeDeps } from "../testing/fakes";
import type { Identity } from "../users";
import { createVisitAccess, mayAccessVisit } from "./access";
import { createVisitRoutes } from "./routes";

const ANNA = "491701234567";
const BEN = "491709999999";
const who = (role: Role, subject: string): Identity => ({ role, subject, name: null });
const row = (visitId: string, extra: Partial<VisitRow> = {}): VisitRow => ({ visitId, checklistJson: JSON.stringify(exampleChecklist), homeownerPhone: null, createdAt: "2026-11-28T16:00:00.000Z", ...extra });
const assignedTo = (phone: string) => ({ phone, name: "Somebody", role: "installer" as const });

describe("who may see a visit", () => {
  const mine = row("v_mine", { createdBy: ANNA });
  const assigned = row("v_assigned", { integrationId: "int_1", externalId: "a-1", assignee: assignedTo(ANNA) });
  const unassigned = row("v_unassigned", { integrationId: "int_1", externalId: "a-2", assignee: null });
  const old = row("v_old");

  it("lets an admin see every visit", () => {
    for (const visit of [mine, assigned, unassigned, old]) expect(mayAccessVisit(who("admin", "4930111111"), visit)).toBe(true);
  });

  it("lets an installer or consultant see the visits they made and the ones assigned to them, and no others", () => {
    for (const role of ["installer", "consultant"] as const) {
      expect(mayAccessVisit(who(role, ANNA), mine)).toBe(true);
      expect(mayAccessVisit(who(role, ANNA), assigned)).toBe(true);
      expect(mayAccessVisit(who(role, BEN), mine)).toBe(false);
      expect(mayAccessVisit(who(role, BEN), assigned)).toBe(false);
    }
  });

  it("shows a CRM visit without an installer to admins only", () => {
    expect(mayAccessVisit(who("installer", ANNA), unassigned)).toBe(false);
    expect(mayAccessVisit(who("installer", "code"), unassigned)).toBe(false);
  });

  it("keeps the sample visit and visits from before creators were stored open to everybody signed in", () => {
    expect(mayAccessVisit(who("installer", BEN), old)).toBe(true);
    expect(mayAccessVisit(who("installer", BEN), row(SAMPLE_VISIT_ID, { createdBy: ANNA }))).toBe(true);
  });

  it("treats the shared access code as one person, apart from people who sign in by phone", () => {
    const byCode = row("v_code", { createdBy: "code" });
    expect(mayAccessVisit(who("installer", "code"), byCode)).toBe(true);
    expect(mayAccessVisit(who("installer", ANNA), byCode)).toBe(false);
    expect(mayAccessVisit(who("installer", "code"), mine)).toBe(false);
  });

  it("lets nobody in without an identity", () => {
    expect(mayAccessVisit(null, old)).toBe(false);
  });
});

/** The routes as index.ts registers them, with the person named by a test header instead of a session. */
function setup() {
  const deps = fakeDeps();
  const identify = async (c: { req: { header: (name: string) => string | undefined } }): Promise<Identity | null> => {
    const [role, subject] = (c.req.header("x-test-who") ?? "").split(":");
    return role && subject ? who(role as Role, subject) : null;
  };
  const access = createVisitAccess({ store: deps.store, identify });
  const visits = createVisitRoutes({ ...deps, identify });
  const reached: string[] = [];
  const app = new Hono();
  app.use("/api/visits/:id", access.visit);
  app.use("/api/visits/:id/*", access.visit);
  app.use("/api/photos/:photoId", access.photo);
  app.post("/api/visits", visits.create);
  app.get("/api/visits", visits.list);
  app.get("/api/visits/:id", visits.get);
  app.get("/api/photos/:photoId", (c) => c.text("photo bytes"));
  // Every other route under a visit: reaching the handler at all is what the test looks at.
  app.all("/api/visits/:id/*", (c) => {
    reached.push(`${c.req.method} ${c.req.path}`);
    return c.json({ ok: true });
  });
  const as = (person: string, path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { "x-test-who": person, "content-type": "application/json", ...(init.headers as Record<string, string> | undefined) } });
  return { ...deps, app, as, reached };
}

const anna = `installer:${ANNA}`;
const ben = `consultant:${BEN}`;
const admin = "admin:4930111111";

describe("visit routes and ownership", () => {
  const lines: string[] = [];
  beforeEach(() => {
    lines.length = 0;
    configureLogging({ json: true, minSeverity: "WARNING", write: (line) => void lines.push(line) });
  });
  afterEach(() => configureLogging({ json: false, minSeverity: "WARNING", write: (line) => void process.stdout.write(`${line}\n`) }));

  it("stores who made a visit, and lists it for that person and the admins only", async () => {
    const t = setup();
    const created = await t.as(anna, "/api/visits", { method: "POST", body: JSON.stringify({ name: "Roof in Kreuzberg" }) });
    expect(created.status).toBe(201);
    const { visitId } = (await created.json()) as { visitId: string };
    expect(t.store.tables.visits.at(-1)).toMatchObject({ visitId, createdBy: ANNA });

    const listFor = async (person: string) => ((await (await t.as(person, "/api/visits")).json()) as { visitId: string }[]).map((visit) => visit.visitId);
    expect(await listFor(anna)).toEqual([visitId]);
    expect(await listFor(ben)).toEqual([]);
    expect(await listFor(admin)).toEqual([visitId]);
    expect(await listFor("installer:code")).toEqual([]);
  });

  it("lists a CRM visit for its installer, marked as theirs, and hides it from the others", async () => {
    const t = setup();
    await t.store.insert("visits", [row("v_crm", { integrationId: "int_1", externalId: "a-1", assignee: assignedTo(ANNA) }), row("v_nobody", { integrationId: "int_1", externalId: "a-2" })]);
    const mine = (await (await t.as(anna, "/api/visits")).json()) as { visitId: string; assignedToMe?: boolean }[];
    expect(mine.map((visit) => [visit.visitId, visit.assignedToMe])).toEqual([["v_crm", true]]);
    expect(await (await t.as(ben, "/api/visits")).json()).toEqual([]);
    expect(((await (await t.as(admin, "/api/visits")).json()) as unknown[]).length).toBe(2);
  });

  it("answers 404 on every route of a visit that belongs to somebody else, before the route runs", async () => {
    const t = setup();
    await t.store.insert("visits", [row("v_anna", { createdBy: ANNA })]);
    const routes: [string, string][] = [
      ["GET", ""],
      ["POST", "/photos"],
      ["POST", "/transcript"],
      ["POST", "/voice-notes"],
      ["POST", "/run"],
      ["GET", "/events"],
      ["GET", "/export"],
      ["PATCH", "/items/i1"],
      ["POST", "/items/i1/parts/p1/photos"],
      ["DELETE", "/items/i1/parts/p1/photos/ph1"],
      ["POST", "/finish"],
      ["POST", "/reopen"],
      ["POST", "/photos/ph1/measure"],
      ["POST", "/measurements"],
      ["POST", "/roof-data"],
      ["POST", "/outreach"],
      ["POST", "/previsit"],
      ["POST", "/nameplate-check"],
    ];
    for (const [method, rest] of routes) {
      const refused = await t.as(ben, `/api/visits/v_anna${rest}`, { method });
      expect([method, rest, refused.status]).toEqual([method, rest, 404]);
      expect(await refused.json()).toEqual({ error: "not_found", message: "Visit not found." });
    }
    expect(t.reached).toEqual([]);
    for (const [method, rest] of routes) expect([rest, (await t.as(anna, `/api/visits/v_anna${rest}`, { method })).status]).toEqual([rest, 200]);
    for (const [method, rest] of routes) expect([rest, (await t.as(admin, `/api/visits/v_anna${rest}`, { method })).status]).toEqual([rest, 200]);
    expect(t.reached).toHaveLength((routes.length - 1) * 2);
  });

  it("logs a refused visit without saying who asked", async () => {
    const t = setup();
    await t.store.insert("visits", [row("v_anna", { createdBy: ANNA })]);
    await t.as(ben, "/api/visits/v_anna/export");
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ event: "visit_access_refused", visitId: "v_anna", method: "GET" });
    expect(lines[0]).not.toContain(BEN);
    expect(lines[0]).not.toContain(ANNA);
  });

  it("serves a photo only to somebody who may see its visit", async () => {
    const t = setup();
    await t.store.insert("visits", [row("v_anna", { createdBy: ANNA })]);
    await t.store.insert("photos", [{ photoId: "ph_1", visitId: "v_anna", filePath: "x", fileHash: "h", mimeType: "image/jpeg", origin: "upload", uploadedAt: "2026-11-28T16:00:00.000Z", category: null, caption: null } as never]);
    expect((await t.as(ben, "/api/photos/ph_1")).status).toBe(404);
    expect((await t.as(anna, "/api/photos/ph_1")).status).toBe(200);
    expect((await t.as(admin, "/api/photos/ph_1")).status).toBe(200);
  });

  it("leaves a visit that does not exist to the route", async () => {
    const t = setup();
    expect((await t.as(ben, "/api/visits/v_missing")).status).toBe(404);
    expect((await t.as(ben, "/api/visits/v_missing/export")).status).toBe(200);
    expect(t.reached).toEqual(["GET /api/visits/v_missing/export"]);
  });

  it("is registered in the server before the first route of a visit", () => {
    const source = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
    const guard = source.indexOf('app.use("/api/visits/:id/*", visitAccess.visit)');
    const firstRoute = source.search(/app\.(get|post|patch|put|delete|on|all)\([^\n]*"\/api\/(visits\/:id|photos\/)/);
    expect(guard).toBeGreaterThan(-1);
    expect(source.indexOf('app.use("/api/photos/:photoId", visitAccess.photo)')).toBeGreaterThan(-1);
    expect(source.indexOf('app.use("/api/*", auth.guard)')).toBeLessThan(guard);
    expect(firstRoute).toBeGreaterThan(guard);
  });
});
