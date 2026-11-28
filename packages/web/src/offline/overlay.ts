/**
 * Shows a visit the way it will look once the outbox is sent: answers given offline are laid over the last
 * copy from the server. Nothing here is stored; when the jobs are sent the server's own answer replaces it.
 */
import type { Checklist, ChecklistItem, HumanEdit, Output, OutputItem, VisitDetail } from "@onsite/shared";
import { countOutput } from "../lib/checklist";
import type { QueuedJob } from "./queue";

function findItem(checklist: Checklist, itemId: string): ChecklistItem | undefined {
  for (const block of checklist.blocks) for (const segment of block.segments) for (const item of segment.items) if (item.id === itemId) return item;
  return undefined;
}

/** The item as it stands after a human edit. Mirrors what the server answers to the same edit. */
export function editedItem(item: ChecklistItem, edit: HumanEdit, previous: OutputItem | undefined): OutputItem | null {
  const base = { title: item.title, confidence: 1, source: "human" as const, evidence: previous && "evidence" in previous ? previous.evidence : [] };
  if (edit.type === "Radio" && item.type === "Radio") {
    const part = item.parts.find((candidate) => candidate.id === edit.partId);
    return { ...base, type: "Radio", status: part ? "filled" : "missing", value: part ? { partId: part.id, text: part.text } : null, evidence: part ? base.evidence : [] };
  }
  if (edit.type === "Checkbox" && item.type === "Checkbox") {
    const parts = item.parts.filter((candidate) => edit.partIds.includes(candidate.id));
    return { ...base, type: "Checkbox", status: parts.length ? "filled" : "missing", value: { partIds: parts.map((part) => part.id), texts: parts.map((part) => part.text) } };
  }
  if (edit.type === "Freetext" && item.type === "Freetext") {
    const text = edit.text.trim();
    return { ...base, type: "Freetext", status: text ? "filled" : "missing", value: text ? { text: edit.text } : null };
  }
  return null;
}

export function applyPendingJobs(visit: VisitDetail, jobs: QueuedJob[]): VisitDetail {
  const pending = jobs.filter((entry) => entry.error === undefined && entry.job.visitId === visit.visitId && (entry.job.kind === "edit" || entry.job.kind === "removeSlotPhoto"));
  if (pending.length === 0) return visit;
  const checklist = visit.checklist as Checklist;
  const output: Output = visit.output
    ? { ...visit.output, items: { ...visit.output.items } }
    : { visitId: visit.visitId, runId: null, generatedAt: new Date(pending[0]!.createdAt).toISOString(), items: {}, flags: [], unsortedPhotoIds: [], photos: [] };
  let changed = false;
  for (const { job } of pending) {
    if (job.kind === "edit") {
      const item = findItem(checklist, job.itemId);
      const next = item && editedItem(item, job.edit, output.items[job.itemId]);
      if (!next) continue;
      output.items[job.itemId] = next;
      changed = true;
    } else if (job.kind === "removeSlotPhoto") {
      const current = output.items[job.itemId];
      const part = current?.type === "Image" ? current.parts[job.partId] : undefined;
      if (current?.type !== "Image" || !part?.photoIds.includes(job.photoId)) continue;
      const photoIds = part.photoIds.filter((id) => id !== job.photoId);
      output.items[job.itemId] = { ...current, parts: { ...current.parts, [job.partId]: { ...part, photoIds, status: photoIds.length ? part.status : "missing", source: "human" } } };
      changed = true;
    }
  }
  return changed ? { ...visit, output, counts: countOutput(output) } : visit;
}

/** How many photos are waiting per slot, keyed "itemId:partId". Bulk photos are under the key "". */
export function pendingPhotoCounts(jobs: QueuedJob[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { job, error } of jobs) {
    if (error !== undefined) continue;
    const key = job.kind === "slotPhoto" ? `${job.itemId}:${job.partId}` : job.kind === "photo" ? "" : null;
    if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
