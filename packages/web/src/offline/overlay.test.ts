import { exampleChecklist, sampleOutput } from "@onsite/shared/fixtures";
import type { Checklist, ChecklistItem, VisitDetail } from "@onsite/shared";
import { describe, expect, it } from "vitest";
import { applyPendingJobs, pendingPhotoCounts } from "./overlay";
import type { Job, QueuedJob } from "./queue";

const checklist = exampleChecklist;
const items = checklist.blocks.flatMap((block) => block.segments.flatMap((segment) => segment.items));
const first = <T extends ChecklistItem["type"]>(type: T) => items.find((item) => item.type === type) as Extract<ChecklistItem, { type: T }>;
const radio = first("Radio");
const checkbox = first("Checkbox");
const freetext = first("Freetext");

const visit = (output: VisitDetail["output"]): VisitDetail => ({
  visitId: "v_1",
  name: "Test",
  createdAt: "2026-11-28T10:00:00.000Z",
  isSample: false,
  photoCount: 0,
  segmentCount: 0,
  counts: null,
  flagCounts: { high: 0, medium: 0, info: 0 },
  run: null,
  checklist,
  output,
  photos: [],
  segments: [],
  homeownerPhone: null,
  outreach: [],
});
const queued = (job: Job, index = 0, error?: string): QueuedJob => ({ id: `j${index}`, order: index, createdAt: 1_800_000_000_000 + index, attempts: 0, job, error });

describe("applyPendingJobs", () => {
  it("returns the same visit when nothing is waiting", () => {
    const detail = visit(null);
    expect(applyPendingJobs(detail, [])).toBe(detail);
    expect(applyPendingJobs(detail, [queued({ kind: "edit", visitId: "v_other", itemId: radio.id, edit: { type: "Radio", partId: radio.parts[0]!.id } })])).toBe(detail);
  });

  it("shows answers given offline on a visit that has no output yet", () => {
    const part = radio.parts[0]!;
    const shown = applyPendingJobs(visit(null), [
      queued({ kind: "edit", visitId: "v_1", itemId: radio.id, edit: { type: "Radio", partId: part.id } }, 0),
      queued({ kind: "edit", visitId: "v_1", itemId: checkbox.id, edit: { type: "Checkbox", partIds: [checkbox.parts[0]!.id] } }, 1),
      queued({ kind: "edit", visitId: "v_1", itemId: freetext.id, edit: { type: "Freetext", text: "Zähler im Keller" } }, 2),
    ]);
    expect(shown.output?.items[radio.id]).toMatchObject({ type: "Radio", status: "filled", source: "human", value: { partId: part.id, text: part.text } });
    expect(shown.output?.items[checkbox.id]).toMatchObject({ type: "Checkbox", status: "filled", value: { partIds: [checkbox.parts[0]!.id] } });
    expect(shown.output?.items[freetext.id]).toMatchObject({ type: "Freetext", status: "filled", value: { text: "Zähler im Keller" } });
    expect(shown.counts?.filled).toBe(3);
  });

  it("lays an offline answer over the server's answer without touching the server copy", () => {
    const output = sampleOutput;
    const itemId = Object.keys(output.items).find((id) => output.items[id]!.type === "Radio")!;
    const item = items.find((candidate) => candidate.id === itemId) as Extract<ChecklistItem, { type: "Radio" }>;
    const before = JSON.stringify(output);
    const cleared = applyPendingJobs(visit(output), [queued({ kind: "edit", visitId: "v_1", itemId, edit: { type: "Radio", partId: null } })]);
    expect(cleared.output?.items[itemId]).toMatchObject({ status: "missing", value: null, source: "human" });
    const part = item.parts[item.parts.length - 1]!;
    const picked = applyPendingJobs(visit(output), [queued({ kind: "edit", visitId: "v_1", itemId, edit: { type: "Radio", partId: part.id } })]);
    expect(picked.output?.items[itemId]).toMatchObject({ status: "filled", value: { partId: part.id } });
    expect(JSON.stringify(output)).toBe(before);
  });

  it("ignores failed jobs and edits that do not fit the item", () => {
    const detail = visit(null);
    expect(applyPendingJobs(detail, [queued({ kind: "edit", visitId: "v_1", itemId: radio.id, edit: { type: "Radio", partId: radio.parts[0]!.id } }, 0, "rejected")])).toBe(detail);
    expect(applyPendingJobs(detail, [queued({ kind: "edit", visitId: "v_1", itemId: radio.id, edit: { type: "Freetext", text: "x" } })])).toBe(detail);
    expect(applyPendingJobs(detail, [queued({ kind: "edit", visitId: "v_1", itemId: "nope", edit: { type: "Freetext", text: "x" } })])).toBe(detail);
  });

  it("takes a photo out of its slot", () => {
    const output = sampleOutput;
    const found = Object.entries(output.items).flatMap(([itemId, item]) => (item.type === "Image" ? Object.entries(item.parts).map(([partId, part]) => ({ itemId, partId, part })) : [])).find(({ part }) => part.photoIds.length === 1);
    if (!found) throw new Error("The sample output has no slot with exactly one photo.");
    const shown = applyPendingJobs(visit(output), [queued({ kind: "removeSlotPhoto", visitId: "v_1", itemId: found.itemId, partId: found.partId, photoId: found.part.photoIds[0]! })]);
    const item = shown.output!.items[found.itemId]!;
    expect(item.type === "Image" && item.parts[found.partId]).toMatchObject({ photoIds: [], status: "missing" });
  });
});

describe("pendingPhotoCounts", () => {
  it("counts waiting photos per slot, and bulk photos under the empty key", () => {
    const file = { name: "a.jpg", type: "image/jpeg", bytes: new ArrayBuffer(1) };
    const counts = pendingPhotoCounts([
      queued({ kind: "photo", visitId: "v_1", file }, 0),
      queued({ kind: "photo", visitId: "v_1", file }, 1),
      queued({ kind: "slotPhoto", visitId: "v_1", itemId: "i", partId: "p", file }, 2),
      queued({ kind: "slotPhoto", visitId: "v_1", itemId: "i", partId: "p", file }, 3, "rejected"),
    ]);
    expect(counts.get("")).toBe(2);
    expect(counts.get("i:p")).toBe(1);
  });
});
