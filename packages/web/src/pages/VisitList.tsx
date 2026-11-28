import type { ItemStatus } from "@onsite/shared";
import { sampleOutput } from "@onsite/shared/fixtures";
import { StatusBadge } from "../components/StatusBadge";

/**
 * Stub. Owner: checklist app thread. Lists visits with counts per status and starts a new visit.
 * Until the API exists it shows the status counts of the sample output, which proves the shared contracts
 * load in the browser.
 */
export function VisitList() {
  const counts: Partial<Record<ItemStatus, number>> = {};
  for (const item of Object.values(sampleOutput.items)) {
    const statuses = item.type === "Image" ? Object.values(item.parts).map((part) => part.status) : [item.status];
    for (const status of statuses) counts[status] = (counts[status] ?? 0) + 1;
  }
  return (
    <section className="space-y-3">
      <h1 className="text-xl font-semibold">Visits</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <p className="font-medium">Sample visit</p>
        <p className="text-sm text-slate-500">From the shared fixtures. No backend yet.</p>
        <ul className="mt-3 flex flex-wrap gap-3">
          {(Object.keys(counts) as ItemStatus[]).map((status) => (
            <li key={status} className="flex items-center gap-1 text-sm">
              <StatusBadge status={status} /> {counts[status]}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
