/**
 * The leave-site gate: what must be in before the consultant drives away, so the visit does not need a
 * second trip. A must-have is a required item or photo slot that is shown (not hidden by a condition).
 * It is a gap until its status is `filled`: no answer, no photo, an unusable photo, an answer the pipeline
 * was not sure of, or two sources that disagree. The same function runs in the app (to draw the final
 * check) and on the server (to refuse "done" while gaps are open).
 *
 * Signature items are left out: the app cannot take a signature, so they would block every visit.
 *
 * An admin can switch single must-haves on or off (Admin page, "Must-haves before leaving"). Those choices
 * come in as `overrides` and win over what the checklist says.
 */
import { z } from "zod";
import type { Checklist } from "./checklist.types";
import { ItemStatusSchema, TimestampSchema, type ItemStatus, type Output } from "./schemas";

export const LeaveGapSchema = z.object({
  /** "<itemId>" or "<itemId>:<partId>" for a photo slot. */
  key: z.string(),
  itemId: z.string(),
  /** Set for a photo slot only. */
  partId: z.string().nullable(),
  /** A photo gap is closed with the guided camera, an answer gap with a tap or a voice note. */
  kind: z.enum(["photo", "answer"]),
  /** What to get: the slot title for a photo, the question for an answer. */
  title: z.string(),
  /** The title of the item the slot belongs to. Equal to `title` for an answer. */
  itemTitle: z.string(),
  /** Where it is in the checklist, for example "Electrical · Meter cabinet". */
  where: z.string(),
  status: ItemStatusSchema,
  /** Why it is still open, in words for the consultant. */
  reason: z.string(),
});
export type LeaveGap = z.infer<typeof LeaveGapSchema>;

const PHOTO_REASON: Record<ItemStatus, string> = {
  missing: "No photo yet",
  needs_human: "The photo is not good enough",
  conflict: "The photos disagree",
  filled: "",
  hidden: "",
};
const ANSWER_REASON: Record<ItemStatus, string> = {
  missing: "No answer yet",
  needs_human: "Not sure, please confirm",
  conflict: "Two sources disagree",
  filled: "",
  hidden: "",
};

/**
 * Every open must-have of a visit, in checklist order. With no output yet (nothing has run and nothing was
 * answered by hand) every required item and slot is a gap, because nothing says which ones are hidden.
 */
export function leaveGaps(checklist: Checklist, output: Output | null, overrides: Record<string, boolean> = {}): LeaveGap[] {
  const gaps: LeaveGap[] = [];
  const mustHave = (key: string, fallback: boolean) => overrides[key] ?? fallback;
  for (const block of checklist.blocks ?? []) {
    for (const segment of block.segments ?? []) {
      const where = block.name === segment.name ? block.name : `${block.name} · ${segment.name}`;
      for (const item of segment.items ?? []) {
        const out = output?.items[item.id];

        if (item.type === "Image") {
          const parts = out?.type === "Image" ? out.parts : undefined;
          for (const part of item.parts) {
            if (!mustHave(`${item.id}:${part.id}`, part.required)) continue;
            const slot = parts?.[part.id];
            const status = slot?.status ?? "missing";
            if (status === "filled" || status === "hidden") continue;
            gaps.push({
              key: `${item.id}:${part.id}`,
              itemId: item.id,
              partId: part.id,
              kind: "photo",
              title: part.title || item.title,
              itemTitle: item.title,
              where,
              status,
              reason: (status !== "missing" && slot?.note) || PHOTO_REASON[status],
            });
          }
          continue;
        }

        if (item.type !== "Radio" && item.type !== "Freetext" && item.type !== "Checkbox") continue;
        const typed = out && out.type === item.type ? out : undefined;
        const status = typed && "status" in typed ? typed.status : "missing";
        if (status === "hidden") continue;
        const answer = { key: item.id, itemId: item.id, partId: null, kind: "answer" as const, title: item.title, itemTitle: item.title, where };

        if (item.type === "Checkbox") {
          // Every required box is a task of its own: it must be ticked.
          const required = item.parts.filter((part) => part.required);
          if (!mustHave(item.id, required.length > 0)) continue;
          // Made a must-have by an admin, with no box that has to be ticked: any answer will do.
          if (required.length === 0) {
            if (status !== "filled") gaps.push({ ...answer, status, reason: ANSWER_REASON[status] });
            continue;
          }
          const ticked = new Set(typed?.type === "Checkbox" ? (typed.value?.partIds ?? []) : []);
          const unticked = required.filter((part) => !ticked.has(part.id));
          if (status === "conflict" || status === "needs_human") gaps.push({ ...answer, status, reason: ANSWER_REASON[status] });
          else if (unticked.length > 0) gaps.push({ ...answer, status: "missing", reason: `Not ticked: ${unticked.map((part) => part.text).join(", ")}` });
          continue;
        }

        if (!mustHave(item.id, item.required) || status === "filled") continue;
        gaps.push({ ...answer, status, reason: ANSWER_REASON[status] });
      }
    }
  }
  return gaps;
}

/** How many must-haves the checklist has in total, shown or not yet known. Used for "5 of 12 in". */
export function countMustHaves(checklist: Checklist, output: Output | null, overrides: Record<string, boolean> = {}): number {
  // Everything that would be a gap if nothing at all were filled, minus what is hidden.
  const blank = leaveGaps(checklist, null, overrides);
  if (!output) return blank.length;
  return blank.filter((gap) => {
    const out = output.items[gap.itemId];
    if (!out) return true;
    if (out.type === "Image") return gap.partId ? out.parts[gap.partId]?.status !== "hidden" : true;
    return out.status !== "hidden";
  }).length;
}

/**
 * The record that a visit was marked done, or opened again. Rows are only added, the newest one counts.
 * `overrideReason` is set when the consultant left with must-haves open; `openGaps` are the ones left.
 */
export const VisitClosureSchema = z.object({
  status: z.enum(["done", "open"]),
  at: TimestampSchema,
  overrideReason: z.string().nullable(),
  openGaps: z.array(LeaveGapSchema),
});
export type VisitClosure = z.infer<typeof VisitClosureSchema>;

export const OVERRIDE_REASON_MIN = 10;
export const OVERRIDE_REASON_MAX = 500;

/** `POST /api/visits/:id/finish`. Without a reason the server refuses while must-haves are open. */
export const FinishVisitBodySchema = z.object({
  overrideReason: z.string().trim().min(OVERRIDE_REASON_MIN).max(OVERRIDE_REASON_MAX).optional(),
});
export type FinishVisitBody = z.infer<typeof FinishVisitBodySchema>;

/** The 409 answer of the finish route when must-haves are open and no reason was given. */
export const FinishRefusedSchema = z.object({ error: z.literal("must_haves_open"), message: z.string(), gaps: z.array(LeaveGapSchema) });
