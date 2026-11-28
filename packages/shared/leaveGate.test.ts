import { describe, expect, it } from "vitest";
import type { Checklist } from "./checklist.types";
import { exampleChecklist, sampleOutput } from "./fixtures";
import { countMustHaves, leaveGaps } from "./leaveGate";
import { OutputSchema, type Output } from "./schemas";

const checklist = exampleChecklist as Checklist;
const output = OutputSchema.parse(sampleOutput);

/** A two-item checklist: a required yes/no question that shows or hides a required photo slot. */
const small: Checklist = {
  type: "h360Installation",
  blocks: [
    {
      name: "Roof",
      textColor: "#000",
      backgroundColor: "#fff",
      segments: [
        {
          name: "Access",
          textColor: "#000",
          backgroundColor: "#fff",
          items: [
            { id: "q", type: "Radio", title: "Scaffold needed?", description: "", required: true, parts: [{ id: "yes", text: "Yes" }, { id: "no", text: "No" }] },
            { id: "boxes", type: "Checkbox", title: "Checks", description: "", parts: [{ id: "a", text: "Roof walked", required: true }, { id: "b", text: "Drone used", required: false }] },
            { id: "note", type: "Freetext", title: "Notes", description: "", required: false, rows: 2 },
            { id: "sig", type: "Signature", title: "Signature", description: "", required: true },
            {
              id: "img",
              type: "Image",
              title: "Roof photos",
              description: "",
              parts: [
                { id: "must", title: "South side", description: "", required: true, maxAttachments: 3, allowedAttachmentType: "image" },
                { id: "nice", title: "Chimney", description: "", required: false, maxAttachments: 3, allowedAttachmentType: "image" },
              ],
            },
          ],
        },
      ],
    },
  ],
} as unknown as Checklist;

const base = { confidence: 1, source: "human" as const, evidence: [] };
const smallOutput = (items: Output["items"]): Output => ({ visitId: "v_1", runId: null, generatedAt: "2026-11-28T16:00:00.000Z", items, flags: [], unsortedPhotoIds: [], photos: [] });

describe("leaveGaps", () => {
  it("with nothing filled, lists every required answer and photo, and skips optional ones and signatures", () => {
    const gaps = leaveGaps(small, null);
    expect(gaps.map((gap) => gap.key)).toEqual(["q", "boxes", "img:must"]);
    expect(gaps.find((gap) => gap.key === "img:must")).toMatchObject({ kind: "photo", title: "South side", itemTitle: "Roof photos", where: "Roof · Access", reason: "No photo yet" });
    expect(gaps.find((gap) => gap.key === "boxes")?.reason).toBe("Not ticked: Roof walked");
    expect(countMustHaves(small, null)).toBe(3);
  });

  it("follows the must-haves an admin switched on or off", () => {
    // The yes/no question and the required photo are taken off, the notes and the optional photo are put on.
    const overrides = { q: false, "img:must": false, note: true, "img:nice": true };
    expect(leaveGaps(small, null, overrides).map((gap) => gap.key)).toEqual(["boxes", "note", "img:nice"]);
    expect(countMustHaves(small, null, overrides)).toBe(3);
    // A checkbox item with no required box, made a must-have: any answer closes it.
    const loose: Checklist = structuredClone(small);
    const boxes = loose.blocks[0]!.segments[0]!.items[1]!;
    if (boxes.type === "Checkbox") boxes.parts.forEach((part) => (part.required = false));
    expect(leaveGaps(loose, null).map((gap) => gap.key)).toEqual(["q", "img:must"]);
    expect(leaveGaps(loose, null, { boxes: true }).map((gap) => gap.key)).toEqual(["q", "boxes", "img:must"]);
    expect(leaveGaps(small, null, { boxes: false }).map((gap) => gap.key)).toEqual(["q", "img:must"]);
  });

  it("is empty once every must-have is filled", () => {
    const done = smallOutput({
      q: { ...base, type: "Radio", title: "Scaffold needed?", status: "filled", value: { partId: "no", text: "No" } },
      boxes: { ...base, type: "Checkbox", title: "Checks", status: "filled", value: { partIds: ["a"], texts: ["Roof walked"] } },
      img: { type: "Image", title: "Roof photos", parts: { must: { title: "South side", status: "filled", photoIds: ["p_1"], source: "ai" }, nice: { title: "Chimney", status: "missing", photoIds: [], source: "ai" } } },
    });
    expect(leaveGaps(small, done)).toEqual([]);
  });

  it("keeps an unsure answer, a conflict, a poor photo and an unticked required box open", () => {
    const shaky = smallOutput({
      q: { ...base, type: "Radio", title: "Scaffold needed?", status: "conflict", value: { partId: "no", text: "No" } },
      boxes: { ...base, type: "Checkbox", title: "Checks", status: "filled", value: { partIds: ["b"], texts: ["Drone used"] } },
      img: { type: "Image", title: "Roof photos", parts: { must: { title: "South side", status: "needs_human", photoIds: ["p_1"], source: "ai", note: "Too dark to read" }, nice: { title: "Chimney", status: "filled", photoIds: ["p_2"], source: "ai" } } },
    });
    expect(leaveGaps(small, shaky).map((gap) => [gap.key, gap.reason])).toEqual([
      ["q", "Two sources disagree"],
      ["boxes", "Not ticked: Roof walked"],
      ["img:must", "Too dark to read"],
    ]);
  });

  it("does not ask for what a condition has hidden", () => {
    const hidden = smallOutput({
      q: { ...base, type: "Radio", title: "Scaffold needed?", status: "filled", value: { partId: "no", text: "No" } },
      boxes: { ...base, type: "Checkbox", title: "Checks", status: "hidden", value: null },
      img: { type: "Image", title: "Roof photos", parts: { must: { title: "South side", status: "hidden", photoIds: [], source: "ai" }, nice: { title: "Chimney", status: "hidden", photoIds: [], source: "ai" } } },
    });
    expect(leaveGaps(small, hidden)).toEqual([]);
    expect(countMustHaves(small, hidden)).toBe(1);
  });

  it("finds the open must-haves of the sample visit, and none of them is filled or hidden", () => {
    const gaps = leaveGaps(checklist, output);
    expect(gaps.length).toBeGreaterThan(0);
    expect(gaps.length).toBeLessThan(countMustHaves(checklist, output));
    for (const gap of gaps) {
      const item = output.items[gap.itemId]!;
      const status = item.type === "Image" ? item.parts[gap.partId!]!.status : item.status;
      expect(["missing", "needs_human", "conflict"]).toContain(gap.status);
      if (item.type !== "Checkbox") expect(status).toBe(gap.status);
    }
  });
});
