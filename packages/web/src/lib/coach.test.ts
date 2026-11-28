import type { Checklist, Output } from "@onsite/shared";
import { exampleChecklist, sampleOutput } from "@onsite/shared/fixtures";
import { describe, expect, it } from "vitest";
import { justFilled, openItems } from "./coach";

const base = { description: "", conditionalAction: null } as const;
const checklist = {
  blocks: [
    {
      name: "Block",
      segments: [
        {
          name: "Electrics",
          items: [
            { ...base, id: "heading", type: "Title", title: "Electrics" },
            { ...base, id: "optional_text", type: "Freetext", title: "Notes", required: false, rows: 2, isSingleLine: false },
            { ...base, id: "fuse", type: "Freetext", title: "Main fuse", required: true, rows: 1, isSingleLine: true },
            { ...base, id: "earthing", type: "Radio", title: "Earthing", required: true, isDropdown: false, parts: [{ id: "a", text: "TN" }] },
            {
              ...base,
              id: "photos",
              type: "Image",
              title: "Meter cabinet",
              parts: [
                { id: "open", title: "Cabinet, door open", description: "", required: true, maxAttachments: 1, allowedAttachmentType: "Image" },
                { id: "extra", title: "Anything else", description: "", required: false, maxAttachments: 3, allowedAttachmentType: "Image" },
              ],
            },
            { ...base, id: "hidden_one", type: "Freetext", title: "Hidden", required: true, rows: 1, isSingleLine: true },
            { ...base, id: "done", type: "Freetext", title: "Done", required: true, rows: 1, isSingleLine: true },
            { ...base, id: "unsure", type: "Checkbox", title: "Wishes", parts: [{ id: "c", text: "Wallbox", required: true }] },
            { ...base, id: "sign", type: "Signature", title: "Signature", required: true, locksSegment: true, signingPersonType: "Customer" },
          ],
        },
      ],
    },
  ],
} as unknown as Checklist;

const answered = (status: string) => ({ title: "", status, confidence: 1, source: "ai", evidence: [], value: null });
const output = {
  visitId: "v",
  runId: null,
  generatedAt: "2026-11-28T16:00:00.000Z",
  flags: [],
  unsortedPhotoIds: [],
  photos: [],
  items: {
    optional_text: { type: "Freetext", ...answered("missing") },
    fuse: { type: "Freetext", ...answered("missing") },
    earthing: { type: "Radio", ...answered("conflict") },
    photos: { type: "Image", title: "Meter cabinet", parts: { open: { title: "", status: "missing", photoIds: [], source: "ai" }, extra: { title: "", status: "filled", photoIds: ["p"], source: "ai" } } },
    hidden_one: { type: "Freetext", ...answered("hidden") },
    done: { type: "Freetext", ...answered("filled") },
    unsure: { type: "Checkbox", ...answered("needs_human") },
    sign: { type: "Signature", title: "Signature", status: "needs_human" },
  },
} as unknown as Output;

describe("live coach ranking", () => {
  it("puts required before optional, conflicts before gaps, and keeps the checklist order otherwise", () => {
    const open = openItems(checklist, output);
    expect(open.map((entry) => `${entry.kind} ${entry.key}`)).toEqual(["settle earthing", "ask fuse", "photo photos:open", "confirm unsure", "ask optional_text"]);
    expect(open[2]).toMatchObject({ title: "Cabinet, door open", where: "Electrics · Meter cabinet", required: true });
  });

  it("counts everything as missing before the first run", () => {
    const open = openItems(checklist, null);
    expect(open.every((entry) => entry.status === "missing")).toBe(true);
    expect(open.slice(0, 3).map((entry) => entry.key)).toEqual(["fuse", "earthing", "photos:open"]);
  });

  it("reports what was filled since the last look", () => {
    const before = openItems(checklist, output);
    const after = structuredClone(output) as unknown as { items: Record<string, { status?: string; parts?: Record<string, { status: string }> }> };
    after.items.fuse!.status = "filled";
    after.items.photos!.parts!.open!.status = "filled";
    expect(justFilled(before, after as unknown as Output).map((entry) => entry.key)).toEqual(["fuse", "photos:open"]);
    expect(justFilled(before, null)).toEqual([]);
  });

  it("works on Reonic's example checklist and the sample output", () => {
    const open = openItems(exampleChecklist, sampleOutput);
    expect(open.length).toBeGreaterThan(0);
    expect(new Set(open.map((entry) => entry.key)).size).toBe(open.length);
    for (let index = 1; index < open.length; index++) expect(Number(open[index - 1]!.required)).toBeGreaterThanOrEqual(Number(open[index]!.required));
  });
});
