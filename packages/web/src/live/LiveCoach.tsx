/**
 * The live "still missing" coach on the checklist page.
 *
 * Idle, it is one card with a start button. While the visit is recorded it is a dock at the bottom of the
 * screen: how many items are still open, the three that matter most (see lib/coach.ts), what was just filled
 * from the talk, and the last words that were heard. Tapping a photo row opens the guided camera, and the
 * recording goes on meanwhile. Tapping any other row jumps to the item.
 */
import type { Checklist, Output } from "@onsite/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { cameraLink } from "../camera/link";
import { Icon, Spinner } from "../components/Icon";
import { COACH_VERB, justFilled, openItems, type CoachItem } from "../lib/coach";
import { useLiveCoach } from "./LiveCoachProvider";

const TOP = 3;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const VERB_STYLE: Record<CoachItem["kind"], string> = {
  photo: "bg-brand-500 text-white",
  ask: "bg-white text-ink",
  settle: "bg-violet-400 text-white",
  confirm: "bg-amber-300 text-ink",
};

export function LiveCoach({ visitId, checklist, output, onShowItem }: { visitId: string; checklist: Checklist; output: Output | null; onShowItem: (itemId: string) => void }) {
  const coach = useLiveCoach();
  const mine = coach.visitId === visitId;
  const recording = mine && coach.status === "recording";
  const starting = mine && coach.status === "starting";
  const [seconds, setSeconds] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [gotIt, setGotIt] = useState<CoachItem[]>([]);

  const open = useMemo(() => openItems(checklist, output), [checklist, output]);
  const requiredOpen = open.filter((entry) => entry.required).length;

  useEffect(() => {
    if (!recording || coach.startedAt === null) return;
    const startedAt = coach.startedAt;
    const tick = () => setSeconds(Math.max(0, Math.round((Date.now() - startedAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [recording, coach.startedAt]);

  // What left the open list because it was filled is shown for a few seconds, so the consultant sees the talk land.
  const before = useRef<CoachItem[]>(open);
  useEffect(() => {
    const filled = recording ? justFilled(before.current, output) : [];
    before.current = open;
    if (filled.length === 0) return;
    setGotIt(filled);
    const timer = window.setTimeout(() => setGotIt([]), 8000);
    return () => window.clearTimeout(timer);
  }, [open, output, recording]);

  if (!recording) {
    const finishing = mine && coach.busy;
    return (
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <Icon name="mic" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-ink">Live coach</h2>
            <p className="text-sm text-zinc-500">Record the talk during the visit. The checklist fills as you speak and shows what is still missing.</p>
          </div>
        </div>
        <button
          type="button"
          disabled={starting}
          onClick={() => void coach.start(visitId)}
          className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-paper shadow-sm transition hover:bg-ink-soft disabled:bg-zinc-200 disabled:text-zinc-500"
        >
          {starting ? <Spinner /> : <Icon name="mic" className="size-5" />}
          {starting ? "Starting" : "Start live coach"}
        </button>
        {finishing && (
          <p className="mt-2 flex items-center justify-center gap-2 text-xs text-zinc-500">
            <Spinner /> Writing the last part of the talk into the checklist
          </p>
        )}
        {mine && coach.error && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{coach.error}</p>}
      </section>
    );
  }

  const top = open.slice(0, TOP);
  return (
    <section
      className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-3xl rounded-t-2xl bg-ink px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-white shadow-2xl"
      aria-label="Live coach"
    >
      <div className="flex items-center gap-2.5">
        <span className="relative flex size-2.5 shrink-0">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-rose-400 opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-rose-500" />
        </span>
        <button type="button" onClick={() => setCollapsed((value) => !value)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={!collapsed}>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold leading-tight">
              {open.length === 0 ? "Everything is in" : `${open.length} still missing`}
              {requiredOpen > 0 && <span className="font-normal text-zinc-400"> · {requiredOpen} required</span>}
            </span>
            <span className="block text-xs tabular-nums text-zinc-400">
              Listening · {clock(seconds)}
              {coach.busy ? " · updating" : ""}
            </span>
          </span>
          <Icon name="chevronDown" className={`size-5 text-zinc-400 transition ${collapsed ? "rotate-180" : ""}`} />
        </button>
        <button type="button" onClick={() => void coach.stop()} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-rose-600 px-3.5 py-2 text-sm font-semibold hover:bg-rose-500">
          <Icon name="stop" /> Stop
        </button>
      </div>

      {!collapsed && (
        <>
          {open.length === 0 ? (
            <p className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-3 text-sm font-medium text-emerald-300">
              <Icon name="check" className="size-5" /> Nothing is missing. You can finish the visit.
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
                        {entry.where}
                        {entry.required ? "" : " · optional"}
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
          {coach.lastHeard && gotIt.length === 0 && <p className="mt-2 truncate text-xs italic text-zinc-400">Heard: “{coach.lastHeard}”</p>}
          {coach.error && <p className="mt-2 rounded-lg bg-rose-500/20 px-3 py-2 text-sm text-rose-200">{coach.error}</p>}
        </>
      )}
    </section>
  );
}

/** A small "recording" mark for the page header, so the consultant sees it going on other pages and can get back. */
export function LiveCoachMark() {
  const coach = useLiveCoach();
  if (coach.status !== "recording" || !coach.visitId) return null;
  return (
    <Link to={`/visits/${encodeURIComponent(coach.visitId)}`} className="mr-1 inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700" title="The live coach is recording. Back to the visit.">
      <span className="size-2 animate-pulse rounded-full bg-rose-500" /> Live
    </Link>
  );
}
