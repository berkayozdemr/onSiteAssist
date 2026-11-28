/**
 * The guide at the bottom of every visit: how many items are still open, the three that matter most with
 * what to do for each (see lib/coach.ts), and the way to the final check before leaving.
 *
 * Tapping a photo row opens the guided camera. Tapping any other row jumps to the item, where it is answered
 * with a tap or a voice note. The guide can be folded down to one line; it remembers that until the app is closed.
 */
import { leaveGaps, type Checklist, type VisitDetail } from "@onsite/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cameraLink } from "../camera/link";
import { useAppSettings } from "../lib/appSettings";
import { COACH_VERB, justFilled, openItems, type CoachItem } from "../lib/coach";
import { Icon } from "./Icon";

const FOLDED_KEY = "svc:guide-folded";

const VERB_STYLE: Record<CoachItem["kind"], string> = {
  photo: "bg-brand-500 text-white",
  ask: "bg-white text-ink",
  settle: "bg-violet-400 text-white",
  confirm: "bg-amber-300 text-ink",
};

/** What to do, in a few words. */
const TODO: Record<CoachItem["kind"], string> = {
  photo: "Take this photo",
  ask: "Ask and set the answer",
  settle: "Two sources disagree, pick one",
  confirm: "Not sure, check the answer",
};

function readFolded(): boolean {
  try {
    return window.sessionStorage.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
}

export function GuideDock({ visit, onShowItem }: { visit: VisitDetail; onShowItem: (itemId: string) => void }) {
  const checklist = visit.checklist as Checklist;
  const { output, visitId } = visit;
  const [folded, setFolded] = useState(readFolded);
  const [gotIt, setGotIt] = useState<CoachItem[]>([]);

  const { guideTopN: TOP, mustHaves: overrides } = useAppSettings();
  const open = useMemo(() => openItems(checklist, output, overrides), [checklist, output, overrides]);
  // The same count as the final check, so the two never disagree.
  const mustHaves = useMemo(() => leaveGaps(checklist, output, overrides).length, [checklist, output, overrides]);
  const done = visit.closure?.status === "done";

  const fold = () =>
    setFolded((value) => {
      try {
        window.sessionStorage.setItem(FOLDED_KEY, value ? "0" : "1");
      } catch {
        // Without storage the guide simply opens unfolded next time.
      }
      return !value;
    });

  // What left the list because it was filled is shown for a few seconds, so the consultant sees the work land.
  const before = useRef<CoachItem[]>(open);
  useEffect(() => {
    const filled = justFilled(before.current, output);
    before.current = open;
    if (filled.length === 0) return;
    setGotIt(filled);
    const timer = window.setTimeout(() => setGotIt([]), 8000);
    return () => window.clearTimeout(timer);
  }, [open, output]);

  const top = open.slice(0, TOP);
  return (
    <section className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-3xl rounded-t-2xl bg-ink px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-white shadow-2xl" aria-label="What is still missing">
      <div className="flex items-center gap-2.5">
        <button type="button" onClick={fold} className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left" aria-expanded={!folded}>
          <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${mustHaves === 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>
            <Icon name={mustHaves === 0 ? "check" : "alert"} className="size-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold leading-tight">{open.length === 0 ? "Everything is in" : `${open.length} still missing`}</span>
            <span className="block truncate text-xs text-zinc-400">{mustHaves === 0 ? "Every must-have is in" : `${mustHaves} must-${mustHaves === 1 ? "have" : "haves"} open`}</span>
          </span>
          <Icon name="chevronDown" className={`size-5 shrink-0 text-zinc-400 transition ${folded ? "rotate-180" : ""}`} />
        </button>
        <Link to={`/visits/${encodeURIComponent(visitId)}/leave`} className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-white px-3.5 py-2 text-sm font-semibold text-ink hover:bg-zinc-100">
          {done ? "View" : "Final check"} <Icon name="chevronRight" />
        </Link>
      </div>

      {!folded && (
        <>
          {open.length === 0 ? (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-3 text-sm font-medium text-emerald-300">
              <Icon name="check" className="size-5" /> Nothing is missing. Do the final check and you can leave.
            </p>
          ) : (
            <ol className="mt-3 space-y-1.5">
              {top.map((entry) => {
                const body = (
                  <>
                    <span className={`w-16 shrink-0 rounded-md px-1.5 py-0.5 text-center text-[11px] font-bold uppercase tracking-wide ${VERB_STYLE[entry.kind]}`}>{COACH_VERB[entry.kind]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold leading-snug">{entry.title}</span>
                      <span className="block truncate text-xs text-zinc-400">
                        {TODO[entry.kind]}
                        {entry.required ? "" : " · optional"} · {entry.where}
                      </span>
                    </span>
                    <Icon name={entry.kind === "photo" ? "camera" : "chevronRight"} className="size-5 text-zinc-400" />
                  </>
                );
                const rowClass = "flex min-h-12 w-full items-center gap-3 rounded-xl bg-white/10 px-3 py-2 text-left hover:bg-white/15";
                return (
                  <li key={entry.key}>
                    {entry.kind === "photo" && entry.partId ? (
                      <Link to={cameraLink({ visitId, itemId: entry.itemId, partId: entry.partId, title: entry.title, problem: entry.status === "missing" ? "No photo yet" : undefined })} className={rowClass}>
                        {body}
                      </Link>
                    ) : (
                      <button type="button" onClick={() => onShowItem(entry.itemId)} className={rowClass}>
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          {open.length > TOP && <p className="mt-1.5 text-xs text-zinc-400">and {open.length - TOP} more in the checklist</p>}
          {gotIt.length > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-emerald-300" role="status">
              <Icon name="check" /> <span className="truncate">Got it: {gotIt.map((entry) => entry.title).join(", ")}</span>
            </p>
          )}
        </>
      )}
    </section>
  );
}
