import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Answer, Flag, OutreachRequest } from "@onsite/shared";
import { sampleFacts, samplePhotos, sampleProgress } from "@onsite/shared/fixtures";
import { describe, expect, it } from "vitest";
import { createRealStore } from "./clickhouse";
import { fromRow, isoTime, toRow } from "./clickhouseRows";
import { createMemoryStore } from "./memoryStore";
import { createLocalStorage } from "./storage";

const at = "2026-11-28T16:00:00.000Z";
const answer = (version: number, patch: Partial<Answer> = {}): Answer =>
  ({
    visitId: "v_1",
    itemId: "item_a",
    version,
    type: "Freetext",
    value: { text: `v${version}` },
    status: "filled",
    confidence: 0.9,
    evidenceFactIds: ["f_1"],
    source: "ai",
    note: null,
    runId: "r_1",
    createdAt: at,
    ...patch,
  }) as Answer;
const request = (patch: Partial<OutreachRequest> = {}): OutreachRequest => ({
  requestId: "o_1",
  visitId: "v_1",
  itemId: "item_a",
  partId: null,
  token: "tok",
  message: "Question?",
  status: "draft",
  createdAt: at,
  expiresAt: "2026-12-01T16:00:00.000Z",
  homeownerPhone: null,
  vonageMessageId: null,
  ...patch,
});

describe("ClickHouse row conversion", () => {
  it("round-trips the sample photos, facts and progress events", () => {
    for (const photo of samplePhotos) expect(fromRow.photo(toRow.photos(photo))).toEqual(photo);
    for (const fact of sampleFacts) expect(fromRow.fact(toRow.facts(fact))).toEqual(fact);
    for (const event of sampleProgress) expect(fromRow.progress(toRow.progress_events(event))).toEqual(event);
  });

  it("round-trips answers, with part_id '' for everything but photo slots", () => {
    const freetext = answer(1, { alternatives: [{ value: { text: "other" }, evidenceFactIds: ["f_2"] }] } as Partial<Answer>);
    expect(toRow.answers(freetext).part_id).toBe("");
    expect(fromRow.answer(toRow.answers(freetext))).toEqual(freetext);
    const image = answer(2, { type: "Image", partId: "part_1", value: { photoIds: ["p_1"] } } as Partial<Answer>);
    expect(fromRow.answer(toRow.answers(image))).toEqual(image);
  });

  it("reads ClickHouse's own time format and float32 confidences", () => {
    expect(isoTime("2026-11-28 16:00:00.000")).toBe(at);
    const row = { ...toRow.facts(sampleFacts[0]!), confidence: 0.8999999761581421, created_at: "2026-11-28 16:00:00.000" };
    expect(fromRow.fact(row).confidence).toBe(0.9);
  });
});

describe("real store", () => {
  it("binds values as query parameters and converts rows", async () => {
    const calls: { query: string; query_params?: Record<string, unknown> }[] = [];
    const inserted: { table: string; values: unknown[] }[] = [];
    const store = createRealStore({
      ping: async () => ({ success: true }),
      insert: async (input: { table: string; values: unknown[] }) => {
        inserted.push(input);
      },
      query: async (input: { query: string; query_params?: Record<string, unknown> }) => {
        calls.push(input);
        return { json: async () => [toRow.outreach(request({ status: "sent", homeownerPhone: "4917012345" }))] };
      },
    } as never);

    await store.insert("outreach", [request()]);
    expect(inserted[0]).toMatchObject({ table: "outreach", values: [{ request_id: "o_1", status: "draft" }] });

    const found = await store.findOutreach({ homeownerPhone: "4917012345'; DROP TABLE outreach" });
    expect(found[0]?.status).toBe("sent");
    expect(calls[0]?.query).toContain("homeowner_phone = {value:String}");
    expect(calls[0]?.query).not.toContain("DROP");
    expect(calls[0]?.query_params).toEqual({ value: "4917012345'; DROP TABLE outreach" });
  });
});

describe("in-memory store", () => {
  it("returns the highest answer version and the latest state of a request", async () => {
    const store = createMemoryStore();
    await store.insert("answers", [answer(1), answer(2), answer(1, { itemId: "item_b" })]);
    const latest = await store.latestAnswers("v_1");
    expect(latest.map((a) => `${a.itemId}@${a.version}`).sort()).toEqual(["item_a@2", "item_b@1"]);

    await store.insert("outreach", [request()]);
    await store.insert("outreach", [request({ status: "sent", homeownerPhone: "4917012345", vonageMessageId: "m_1" })]);
    expect((await store.findOutreach({ token: "tok" }))[0]?.status).toBe("sent");
    expect((await store.findOutreach({ vonageMessageId: "m_1" }))).toHaveLength(1);
    expect(await store.findOutreach({ homeownerPhone: "000" })).toEqual([]);
    expect(await store.listOutreach("v_1")).toHaveLength(1);
  });

  it("keeps only the flags of the latest run", async () => {
    const store = createMemoryStore();
    const flag: Flag = { ruleId: "possible_asbestos", level: "high", text: "t", evidence: [], evidenceFactIds: [] };
    await store.insert("flags", [{ ...flag, visitId: "v_1", runId: "r_1" }]);
    await store.insert("flags", [{ ...flag, ruleId: "existing_wallbox", level: "info", visitId: "v_1", runId: "r_2" }]);
    expect((await store.latestFlags("v_1")).map((f) => f.ruleId)).toEqual(["existing_wallbox"]);
  });
});

describe("local photo storage", () => {
  it("stores and reads a photo, and refuses paths outside its folder", async () => {
    const storage = createLocalStorage(await mkdtemp(join(tmpdir(), "photos-")));
    const path = await storage.put({ visitId: "v_1", photoId: "../p_1", mimeType: "image/jpeg", data: new Uint8Array([1, 2, 3]) });
    expect(path).toMatch(/visits\/v_1\/___p_1\.jpg$/);
    expect(await storage.get(path)).toEqual({ mimeType: "image/jpeg", data: new Uint8Array([1, 2, 3]) });
    await expect(storage.get("/etc/passwd")).rejects.toThrow();
  });
});
