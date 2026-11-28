import { countMustHaves, leaveGaps, type Checklist, type VisitDetail } from "@onsite/shared";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Icon } from "./Icon";

/**
 * The bar at the bottom of the checklist that leads to the final check before leaving. It shows how many
 * must-have photos and answers are still open, so the consultant sees at a glance whether they can go.
 */
export function LeaveBar({ visit }: { visit: VisitDetail }) {
  const { open, total } = useMemo(() => {
    const checklist = visit.checklist as Checklist;
    return { open: leaveGaps(checklist, visit.output).length, total: countMustHaves(checklist, visit.output) };
  }, [visit.checklist, visit.output]);
  if (total === 0) return null;
  const done = visit.closure?.status === "done";
  const clear = open === 0;

  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-paper/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${done || clear ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>
          <Icon name={done || clear ? "check" : "alert"} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">
            {done ? "Visit marked done" : clear ? "Every must-have is in" : `${open} must-${open === 1 ? "have" : "haves"} open`}
          </p>
          <p className="truncate text-xs text-zinc-500">
            {done && open > 0 ? `Left with ${open} open` : `${total - open} of ${total} in`}
          </p>
        </div>
        <Link
          to={`/visits/${encodeURIComponent(visit.visitId)}/leave`}
          className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold shadow-sm ${done ? "bg-white text-ink ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50" : "bg-ink text-paper hover:bg-ink-soft"}`}
        >
          {done ? "View" : "Final check"} <Icon name="chevronRight" />
        </Link>
      </div>
    </div>
  );
}
