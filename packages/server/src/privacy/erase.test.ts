import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SAMPLE_VISIT_ID } from "@onsite/shared";
import { describe, expect, it } from "vitest";
import { createRealStore, VISIT_TABLES } from "../partners/clickhouse";
import { createMemoryStore } from "../partners/memoryStore";
import { createLocalStorage } from "../partners/storage";
import { eraseHomeowner, eraseVisit, sweepExpired } from "./erase";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-11-28T12:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW - days * DAY).toISOString();

async function setup(retentionDays: number | null = null) {
  const store = createMemoryStore();
  const dir = mkdtempSync(join(tmpdir(), "erase-"));
  const storage = createLocalStorage(dir);
  const addVisit = async (visitId: string, createdAt: string, homeownerPhone: string | null = null) => {
    await store.insert("visits", [{ visitId, name: null, checklistJson: "{}", homeownerPhone, createdAt }]);
    await store.insert("progress_events", [{ type: "run_started", scope: "full", visitId, runId: `r_${visitId}`, seq: 1, at: createdAt }]);
    await store.insert("llm_calls", [{ visitId, runId: null, step: "fill_items", model: "m", inputTokens: 1, outputTokens: 1, durationMs: 1 } as never]);
    return storage.put({ visitId, photoId: "p_1", mimeType: "image/jpeg", data: new Uint8Array([1, 2, 3]) });
  };
  return { store, storage, addVisit, deps: { config: { retentionDays }, partners: { store, storage } } };
}

describe("eraseVisit", () => {
  it("deletes the files and every row of the visit, and leaves other visits alone", async () => {
    const { store, addVisit, deps } = await setup();
    const gone = await addVisit("v_gone", daysAgo(1));
    const kept = await addVisit("v_kept", daysAgo(1));

    expect(await eraseVisit(deps, "v_gone", "request")).toBe(true);
    expect(existsSync(gone)).toBe(false);
    expect(existsSync(kept)).toBe(true);
    for (const table of VISIT_TABLES) {
      const rows = store.tables[table] as { visitId?: string | null }[];
      expect(rows.some((row) => row.visitId === "v_gone"), table).toBe(false);
    }
    expect(await store.getVisit("v_kept")).not.toBeNull();
    expect(store.tables.progress_events).toHaveLength(1);
    expect(await eraseVisit(deps, "v_gone", "request")).toBe(false);
  });

  it("deletes from every visit table in ClickHouse, with the visit id bound and the visits table last", async () => {
    const commands: { query: string; query_params?: Record<string, unknown> }[] = [];
    const store = createRealStore({ ping: async () => ({ success: true }) as never, insert: async () => ({}) as never, query: async () => ({ json: async () => [] }) as never, command: async (input) => void commands.push(input) as never });
    await store.deleteVisit("v_1' OR 1=1");
    expect(commands.map((command) => command.query)).toEqual(VISIT_TABLES.map((table) => `DELETE FROM ${table} WHERE visit_id = {visitId:String}`));
    expect(commands.every((command) => command.query_params?.visitId === "v_1' OR 1=1")).toBe(true);
    expect(commands.at(-1)!.query).toContain("FROM visits ");
  });
});

describe("eraseHomeowner", () => {
  it("deletes every visit of that phone number, however the number is written", async () => {
    const { store, addVisit, deps } = await setup();
    await addVisit("v_a", daysAgo(3), "+49 170 1234567");
    await addVisit("v_b", daysAgo(2), "491701234567");
    await addVisit("v_other", daysAgo(2), "+491709999999");
    expect(await eraseHomeowner(deps, "+491701234567")).toBe(2);
    expect((await store.listVisits()).map((visit) => visit.visitId)).toEqual(["v_other"]);
    expect(await eraseHomeowner(deps, "123")).toBe(0);
  });
});

describe("sweepExpired", () => {
  it("does nothing without a retention period", async () => {
    const { store, addVisit, deps } = await setup(null);
    await addVisit("v_old", daysAgo(4000));
    expect(await sweepExpired(deps, NOW)).toEqual({ retentionDays: null, erased: 0, failed: 0 });
    expect(await store.getVisit("v_old")).not.toBeNull();
  });

  it("deletes visits older than the period, and keeps newer ones and the sample visit", async () => {
    const { store, addVisit, deps } = await setup(90);
    await addVisit("v_old", daysAgo(91));
    await addVisit("v_new", daysAgo(89));
    await addVisit(SAMPLE_VISIT_ID, daysAgo(400));
    expect(await sweepExpired(deps, NOW)).toEqual({ retentionDays: 90, erased: 1, failed: 0 });
    expect((await store.listVisits()).map((visit) => visit.visitId).sort()).toEqual([SAMPLE_VISIT_ID, "v_new"].sort());
  });

  it("carries on when one visit cannot be deleted, and reports it", async () => {
    const { store, storage, addVisit, deps } = await setup(30);
    await addVisit("v_bad", daysAgo(40));
    await addVisit("v_ok", daysAgo(40));
    const broken = { ...deps, partners: { store, storage: { ...storage, removeVisit: async (visitId: string) => (visitId === "v_bad" ? Promise.reject(new Error("bucket down")) : storage.removeVisit(visitId)) } } };
    expect(await sweepExpired(broken, NOW)).toEqual({ retentionDays: 30, erased: 1, failed: 1 });
    // The rows of the failed visit are still there, so the next sweep finds it again.
    expect(await store.getVisit("v_bad")).not.toBeNull();
  });
});
