import type { Checklist as ChecklistTemplate, Evidence, Flag, HumanEdit, ItemStatus, Measurement, MeasureKey, SaveMeasurementResult, VisitDetail } from "@onsite/shared";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { ApiError, editItem, removeSlotPhoto, startRun } from "../api";
import { cameraLink, type CameraResult } from "../camera/link";
import { AskHomeowner, type AskTarget } from "../components/AskHomeowner";
import { EvidenceList, type EvidenceContext } from "../components/EvidenceList";
import { FlagList } from "../components/FlagList";
import { Icon, Spinner } from "../components/Icon";
import { GuideDock } from "../components/GuideDock";
import { ItemCard } from "../components/ItemCard";
import { Lightbox } from "../components/Lightbox";
import { MeasureSheet, type MeasureAsk } from "../components/MeasureSheet";
import { MeasureTool } from "../components/MeasureTool";
import { RunProgress } from "../components/RunProgress";
import { Sheet } from "../components/Sheet";
import { StatusRing } from "../components/Ring";
import { STATUS, StatusBadge } from "../components/StatusBadge";
import { Thumb } from "../components/Thumb";
import { PrevisitStatus } from "../components/PrevisitStatus";
import { UploadPanel } from "../components/UploadPanel";
import { useRun } from "../hooks/useRun";
import { enqueue, isOffline } from "../offline/outbox";
import { applyPendingJobs, pendingPhotoCounts } from "../offline/overlay";
import type { Job } from "../offline/queue";
import { useOutbox, useVisitJobs } from "../offline/useOutbox";
import { loadVisit } from "../offline/visitCache";
import { cameraPhotoSettled, checklistViewRestored, checklistViewToRestore, rememberChecklistView, type CameraPhoto } from "../lib/checklistView";
import { ATTENTION, blocksOf, countItems, countOutput, matchesFilter, type Filter, type FixTarget } from "../lib/checklist";

type Drawer =
  | { kind: "evidence"; title: string; evidence: Evidence[]; other?: { label: string; evidence: Evidence[] }[] }
  | { kind: "fix"; title: string; targets: FixTarget[] }
  | { kind: "ask"; target: AskTarget }
  | null;

/** How often the visit is read again while a camera photo is being checked, and for how long at most. */
const CAMERA_PHOTO_POLL_MS = 3000;
const CAMERA_PHOTO_WAIT_MS = 90_000;

type OpenPhoto = { photoId: string; slot?: { itemId: string; partId: string } } | null;

/** The checklist of one visit: inputs, live run progress, risk flags, and every item by block and segment. */
export function Checklist() {
  const { visitId = "" } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const cameraResult = (location.state as Partial<CameraResult> | null)?.camera;

  /** The visit as the server last gave it. `visit` below adds what is still waiting in the outbox. */
  const [serverVisit, setVisit] = useState<VisitDetail | null>(null);
  /** True when the server could not be reached and the page shows the copy saved on the phone. */
  const [savedCopy, setSavedCopy] = useState(false);
  const jobs = useVisitJobs(visitId);
  const { sent } = useOutbox();
  const visit = useMemo(() => (serverVisit ? applyPendingJobs(serverVisit, jobs) : null), [serverVisit, jobs]);
  const pendingPhotos = useMemo(() => pendingPhotoCounts(jobs), [jobs]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  /** The filter and position from before the guided camera opened, when this page opens right after it. */
  const [restore] = useState(() => checklistViewToRestore(visitId));
  const [filter, setFilter] = useState<Filter>(restore?.filter ?? "all");
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [openPhoto, setOpenPhoto] = useState<OpenPhoto>(null);
  const [measuring, setMeasuring] = useState<{ photoId: string; existing?: Measurement; key?: MeasureKey } | null>(null);
  const [measureAsk, setMeasureAsk] = useState<MeasureAsk | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [runId, setRunId] = useState<string | null>(cameraResult?.runId ?? null);
  const [starting, setStarting] = useState(false);
  /** True while the run being followed is the quiet re-check after an edit, which shows no banner. */
  const [quietRun, setQuietRun] = useState(false);
  const [flashItem, setFlashItem] = useState<string | null>(cameraResult?.itemId ?? searchParams.get("item"));
  /** The photo the camera has just uploaded, until the checklist shows what became of it. */
  const [cameraPhoto, setCameraPhoto] = useState<CameraPhoto | null>(cameraResult?.photoId ? { itemId: cameraResult.itemId, partId: cameraResult.partId, photoId: cameraResult.photoId } : null);
  // Back from the camera the page returns to where it was, so it must not also scroll to the item.
  const scrolled = useRef(restore !== null);
  const position = useRef<{ scrollY: number; anchor: { id: string; top: number } | null }>({ scrollY: restore?.scrollY ?? 0, anchor: restore?.anchor ?? null });
  /** False until the old position is back, so the empty page that is shown while loading is not remembered. */
  const positionReady = useRef(false);

  const reload = useCallback(async () => {
    try {
      const { data: detail, saved } = await loadVisit(visitId);
      setVisit(detail);
      setSavedCopy(saved);
      setLoadError(null);
      // Pick up a run that is going: after a page reload, or one started by the camera, a voice note or an SMS reply.
      if (detail.run?.status === "running") setRunId((current) => current ?? detail.run!.runId);
      return detail;
    } catch (error) {
      setLoadError(
        error instanceof ApiError && error.status === 404
          ? "This visit does not exist."
          : isOffline(error)
            ? "You are offline and this visit was never opened on this phone, so there is no saved copy of it."
            : error instanceof Error
              ? error.message
              : "Could not load the visit.",
      );
      return null;
    }
  }, [visitId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Something from the outbox reached the server: read the visit again. The server has started its own re-check
  // for an answer, a slot photo or a voice note, and `reload` picks that run up.
  const sentBefore = useRef(sent);
  useEffect(() => {
    if (sent === sentBefore.current) return;
    sentBefore.current = sent;
    setQuietRun(false);
    void reload();
  }, [sent, reload]);

  // Back from the camera, the server needs some seconds to look at the photo. The slot shows it as "checking"
  // meanwhile, and the visit is read again every few seconds until the photo is in. The live run events usually
  // bring it sooner. This also covers a run that could not start right away and a stream that dropped.
  const cameraPhotoDone = cameraPhoto !== null && serverVisit !== null && cameraPhotoSettled(serverVisit, cameraPhoto);
  useEffect(() => {
    if (!cameraPhoto) return;
    if (cameraPhotoDone) {
      setCameraPhoto(null);
      return;
    }
    const poll = window.setInterval(() => void reload(), CAMERA_PHOTO_POLL_MS);
    const giveUp = window.setTimeout(() => setCameraPhoto(null), CAMERA_PHOTO_WAIT_MS);
    return () => {
      window.clearInterval(poll);
      window.clearTimeout(giveUp);
    };
  }, [cameraPhoto, cameraPhotoDone, reload]);
  const checkingPhotos = useMemo(() => new Map(cameraPhoto && !cameraPhotoDone ? [[`${cameraPhoto.itemId}:${cameraPhoto.partId}`, cameraPhoto.photoId]] : []), [cameraPhoto, cameraPhotoDone]);

  const reloadSoon = useRef<number | undefined>(undefined);
  const progress = useRun(visitId, runId, {
    onItemUpdated: () => {
      window.clearTimeout(reloadSoon.current);
      reloadSoon.current = window.setTimeout(() => void reload(), 400);
    },
    onFinished: (status) => {
      void reload();
      // Only this run is let go. Another one may have started in the meantime.
      const finished = runId;
      window.setTimeout(() => setRunId((current) => (current === finished ? null : current)), status === "completed" ? 1800 : 8000);
    },
  });
  const running = progress?.status === "running";

  // Back from the camera: the same place as before. The first item under the sticky bar goes back to where it was,
  // which still holds when a banner above it appeared or left. Without that item, the old scroll offset is used.
  const loaded = visit !== null;
  useLayoutEffect(() => {
    if (!loaded || positionReady.current) return;
    checklistViewRestored();
    if (!restore) {
      positionReady.current = true;
      return;
    }
    const place = () => {
      const { scrollY, anchor } = position.current;
      const top = anchor ? document.getElementById(anchor.id)?.getBoundingClientRect().top : undefined;
      window.scrollTo({ top: top !== undefined && anchor ? window.scrollY + top - anchor.top : scrollY, behavior: "instant" });
    };
    place();
    // Once more after the first paint, when the run banner and the photos have taken their room.
    const frame = window.requestAnimationFrame(() => {
      place();
      positionReady.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loaded, restore]);

  // Remember the filter and the position, for the way back from the camera.
  useLayoutEffect(() => {
    const remember = () => rememberChecklistView({ visitId, filter, ...position.current });
    remember();
    let frame = 0;
    const onScroll = () => {
      if (frame || !positionReady.current) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        // Below the sticky bar, which covers about the top 150 px.
        const first = [...document.querySelectorAll<HTMLElement>('[id^="item-"]')].find((element) => element.getBoundingClientRect().bottom > 150);
        position.current = { scrollY: window.scrollY, anchor: first ? { id: first.id, top: first.getBoundingClientRect().top } : null };
        remember();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    // A layout effect, so the listener is gone before the page leaves the screen and the browser scrolls to the top.
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.cancelAnimationFrame(frame);
    };
  }, [visitId, filter]);

  // Scroll to the item the camera came back from, once.
  useEffect(() => {
    if (!visit || !flashItem || scrolled.current) return;
    scrolled.current = true;
    window.setTimeout(() => document.getElementById(`item-${flashItem}`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 100);
    const timer = window.setTimeout(() => setFlashItem(null), 3500);
    return () => window.clearTimeout(timer);
  }, [visit, flashItem]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const context = useMemo<EvidenceContext>(
    () => ({
      visitId,
      photos: new Map(visit?.photos.map((photo) => [photo.photoId, photo])),
      segments: new Map(visit?.segments.map((segment) => [segment.segmentIndex, segment])),
      openPhoto: (photoId) => setOpenPhoto({ photoId }),
    }),
    [visitId, visit?.photos, visit?.segments],
  );
  const asked = useMemo(() => {
    // Newest first, so the first request seen per item or slot is the current one.
    const latest = new Map<string, NonNullable<typeof visit>["outreach"][number]>();
    for (const request of visit?.outreach ?? []) {
      const key = request.partId ? `${request.itemId}:${request.partId}` : request.itemId;
      if (!latest.has(key)) latest.set(key, request);
    }
    return latest;
  }, [visit?.outreach]);
  const blocks = useMemo(() => (visit ? blocksOf(visit.checklist as ChecklistTemplate) : []), [visit?.checklist]);

  const applyItem = (itemId: string, item: NonNullable<VisitDetail["output"]>["items"][string]) =>
    setVisit((current) => {
      if (!current?.output) return current;
      const output = { ...current.output, items: { ...current.output.items, [itemId]: item } };
      return { ...current, output, counts: countOutput(output) };
    });

  const SAVED_ON_PHONE = "Saved on this phone. It is sent when you are back online.";

  /** `offlineJob` is what goes to the outbox when the server cannot be reached. The answer still shows at once. */
  const withSaving = async (itemId: string, action: () => Promise<{ itemId: string; item: NonNullable<VisitDetail["output"]>["items"][string]; runId?: string | null }>, offlineJob: Job) => {
    setSaving((current) => new Set(current).add(itemId));
    try {
      const update = await action();
      if (serverVisit?.output) applyItem(update.itemId, update.item);
      // Flags and hidden items can change with an answer, so the visit is read again, now or when the re-check is done.
      if (update.runId) {
        setQuietRun(true);
        setRunId(update.runId);
      } else void reload();
      setFlashItem(itemId);
      window.setTimeout(() => setFlashItem((current) => (current === itemId ? null : current)), 2500);
    } catch (error) {
      if (isOffline(error)) {
        await enqueue(offlineJob)
          .then(() => setToast(SAVED_ON_PHONE))
          .catch(() => setToast("The change could not be saved, and the phone's storage did not take it either."));
      } else setToast(error instanceof Error ? error.message : "The change could not be saved.");
    }
    setSaving((current) => {
      const next = new Set(current);
      next.delete(itemId);
      return next;
    });
  };

  const onEdit = (itemId: string, edit: HumanEdit) => void withSaving(itemId, () => editItem(visitId, itemId, edit), { kind: "edit", visitId, itemId, edit });

  /** A measurement was stored. The run that brings it into the checklist is followed like a camera photo's. */
  const onMeasured = (result: SaveMeasurementResult, message: string) => {
    setMeasuring(null);
    setMeasureAsk(null);
    setToast(result.runId || !visit?.output ? message : "Saved. It shows in the checklist after the next run.");
    if (result.runId) {
      setQuietRun(false);
      setRunId(result.runId);
    }
    void reload();
  };

  const onRun = async () => {
    setStarting(true);
    try {
      const run = await startRun(visitId);
      setQuietRun(false);
      setRunId(run.runId);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      if (isOffline(error)) {
        await enqueue({ kind: "run", visitId })
          .then(() => setToast("You are offline. The checklist is filled as soon as you are back online."))
          .catch(() => setToast("The run could not be started."));
      } else setToast(error instanceof Error ? error.message : "The run could not be started.");
    }
    setStarting(false);
  };

  /** Jumps to a checklist item, for example from "capture before you leave" in the verdict. */
  const goToItem = (itemId: string) => {
    setFilter("all");
    // The scroll happens here, so the "back from the camera" scroll must not run for this item.
    scrolled.current = true;
    setFlashItem(itemId);
    // Below the sticky bar and well above the guide, which covers the lower part of the screen.
    window.setTimeout(() => {
      const top = document.getElementById(`item-${itemId}`)?.getBoundingClientRect().top;
      if (top !== undefined) window.scrollTo({ top: window.scrollY + top - 150, behavior: "smooth" });
    }, 50);
    window.setTimeout(() => setFlashItem((current) => (current === itemId ? null : current)), 3500);
  };

  const download = () => {
    if (!visit?.output) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(visit.output, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${visit.visitId}.checklist.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loadError && !visit) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <p className="text-zinc-700">{loadError}</p>
        <div className="mt-4 flex justify-center gap-3">
          <button type="button" onClick={() => void reload()} className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">
            Try again
          </button>
          <Link to="/" className="rounded-full px-4 py-2 text-sm font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-300">
            All visits
          </Link>
        </div>
      </div>
    );
  }
  if (!visit) {
    return (
      <div className="flex justify-center py-24 text-zinc-400">
        <Spinner className="size-6" />
      </div>
    );
  }

  const { output, counts } = visit;
  const attention = counts ? ATTENTION.reduce((sum, status) => sum + counts[status], 0) : 0;
  const total = counts ? attention + counts.filled : 0;
  const filters: { key: Filter; label: string; count: number; status?: ItemStatus }[] = counts
    ? [
        { key: "all", label: "All", count: total },
        { key: "attention", label: "To fix", count: attention },
        { key: "conflict", label: "Conflicts", count: counts.conflict, status: "conflict" },
        { key: "missing", label: "Missing", count: counts.missing, status: "missing" },
        { key: "needs_human", label: "Needs a look", count: counts.needs_human, status: "needs_human" },
        { key: "filled", label: "Filled", count: counts.filled, status: "filled" },
      ]
    : [];
  const partialRun = progress && progress.scope === "partial";
  const slotPhoto = openPhoto?.slot;

  return (
    <div className="pb-96">
      {/* Sticky bar: where you are, how far along, and the filters. */}
      <div className="sticky top-0 z-20 -mx-4 -mt-3 border-b border-zinc-200 bg-paper/95 px-4 pb-2 pt-2 backdrop-blur">
        <div className="flex items-center gap-2">
          <Link to="/" className="-ml-2 rounded-full p-2 text-zinc-600 hover:bg-zinc-100" aria-label="All visits">
            <Icon name="chevronLeft" className="size-5" />
          </Link>
          {counts && (
            <StatusRing counts={counts} className="size-9" thickness={5.5}>
              <span className="text-[10px] font-semibold tabular-nums text-ink">{Math.round((counts.filled / Math.max(1, total)) * 100)}</span>
            </StatusRing>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold leading-tight text-ink">{visit.name}</h1>
            {counts ? (
              <p className="text-xs text-zinc-500">
                {counts.filled} of {total} filled{attention > 0 ? ` · ${attention} to fix` : " · all done"}
              </p>
            ) : (
              <p className="text-xs text-zinc-500">Not filled yet</p>
            )}
          </div>
          {visit.isSample && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Sample</span>}
          {output && (
            <button type="button" onClick={download} className="rounded-full p-2 text-zinc-600 hover:bg-zinc-100" aria-label="Download the checklist as JSON" title="Download the checklist as JSON">
              <Icon name="download" className="size-5" />
            </button>
          )}
        </div>
        {counts && (
          <>
            <div className="no-scrollbar -mx-4 mt-2 flex gap-1.5 overflow-x-auto px-4" role="tablist" aria-label="Filter by status">
              {filters.map((entry) => (
                <button
                  key={entry.key}
                  type="button"
                  role="tab"
                  aria-selected={filter === entry.key}
                  onClick={() => setFilter(entry.key)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition ${filter === entry.key ? "bg-ink text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"}`}
                >
                  {entry.status && <span className={`size-2 rounded-full ${STATUS[entry.status].dot}`} />}
                  {entry.label}
                  <span className={`tabular-nums ${filter === entry.key ? "text-zinc-300" : "text-zinc-500"}`}>{entry.count}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="mt-4 space-y-4">
        {savedCopy && (
          <p className="flex items-center gap-2 rounded-xl bg-zinc-100 px-3.5 py-2.5 text-sm text-zinc-700" data-testid="saved-copy">
            <Icon name="cloudOff" /> This is the copy saved on this phone. You can answer items, take photos and record voice notes.
          </p>
        )}
        {progress && !partialRun && <RunProgress progress={progress} />}
        {partialRun && !quietRun && progress.status !== "completed" && (
          <p className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium ${progress.status === "failed" ? "bg-rose-50 text-rose-800" : "bg-zinc-100 text-zinc-800"}`}>
            {progress.status === "failed" ? <Icon name="alert" /> : <Spinner />}
            {progress.status === "failed" ? (progress.error ?? "The update failed.") : "Updating the checklist with the new input"}
          </p>
        )}
        <PrevisitStatus visit={visit} onChanged={() => void reload()} />
        <UploadPanel key={String(output !== null)} visit={visit} pendingPhotos={pendingPhotos.get("") ?? 0} runQueued={jobs.some((entry) => entry.error === undefined && entry.job.kind === "run")} running={running} starting={starting} onChanged={() => void reload()} onRun={() => void onRun()} onOpenPhoto={(photoId) => setOpenPhoto({ photoId })} />

        {output && <FlagList flags={output.flags} onOpenEvidence={(flag: Flag, title) => setDrawer({ kind: "evidence", title, evidence: flag.evidence })} />}

        {!output && !running && (
          <p className="px-1 text-sm text-zinc-500">
            The checklist below is empty until the first run. You can already answer items by hand.
          </p>
        )}

        {blocks.length > 1 && (
          <nav className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" aria-label="Blocks">
            {blocks.map((block, index) => {
              const blockCounts = output ? countItems(block.segments.flatMap((segment) => segment.items), output) : null;
              const open = blockCounts ? ATTENTION.reduce((sum, status) => sum + blockCounts[status], 0) : 0;
              return (
                <button
                  key={block.key}
                  type="button"
                  onClick={() => document.getElementById(`block-${block.key}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                  className="flex shrink-0 flex-col items-start rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left shadow-sm hover:border-zinc-300"
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Block {index + 1}</span>
                  <span className="max-w-44 truncate text-sm font-semibold text-ink">{block.label}</span>
                  {blockCounts && <span className={`text-xs ${open ? "text-rose-600" : "text-emerald-600"}`}>{open ? `${open} to fix` : "Complete"}</span>}
                </button>
              );
            })}
          </nav>
        )}

        {blocks.map((block, blockIndex) => {
          const segments = block.segments
            .map((segment) => ({ segment, items: segment.items.filter((item) => matchesFilter(item, output, filter)) }))
            .filter((entry) => entry.items.length > 0);
          if (segments.length === 0) return null;
          return (
            <section key={block.key} id={`block-${block.key}`} className="scroll-mt-32 space-y-3">
              <div className="flex items-baseline gap-2 px-1 pt-2">
                <span className="rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">Block {blockIndex + 1}</span>
                <h2 className="text-lg font-semibold text-ink">{block.name}</h2>
              </div>
              {segments.map(({ segment, items }) => {
                const segmentCounts = output ? countItems(segment.items, output) : null;
                return (
                  <div key={segment.key} className="space-y-2.5">
                    <div className="flex items-center gap-3 px-1">
                      <h3 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">{segment.name}</h3>
                      {segmentCounts && (
                        <>
                          <StatusRing counts={segmentCounts} className="size-4" thickness={7} />
                          <span className="text-xs tabular-nums text-zinc-500">
                            {segmentCounts.filled}/{segmentCounts.filled + ATTENTION.reduce((sum, status) => sum + segmentCounts[status], 0)}
                          </span>
                        </>
                      )}
                    </div>
                    {items.map((item) => (
                      <ItemCard
                        key={item.id}
                        visitId={visitId}
                        item={item}
                        out={output?.items[item.id]}
                        output={output}
                        segment={segment}
                        context={context}
                        saving={saving.has(item.id)}
                        pendingPhotos={pendingPhotos}
                        checkingPhotos={checkingPhotos}
                        flash={flashItem === item.id}
                        onEdit={(edit) => onEdit(item.id, edit)}
                        onOpenEvidence={(title, evidence, other) => setDrawer({ kind: "evidence", title, evidence, other })}
                        onOpenSlotPhoto={(itemId, partId, photoId) => setOpenPhoto({ photoId, slot: { itemId, partId } })}
                        onFix={(title, targets) => setDrawer({ kind: "fix", title, targets })}
                        onAsk={(target) => setDrawer({ kind: "ask", target })}
                        onMeasure={(mode, keys) => {
                          const slot = segment.items.flatMap((entry) => (entry.type === "Image" ? entry.parts.map((part) => ({ itemId: entry.id, part })) : []))[0];
                          setMeasureAsk({ mode, keys, title: item.title, camera: slot && cameraLink({ visitId, itemId: slot.itemId, partId: slot.part.id, title: slot.part.title, description: slot.part.description || undefined }) });
                        }}
                        onVoiceNote={(heard, answer) => {
                          setToast(
                            !heard
                              ? "Nothing was heard. Try again a little closer to the phone."
                              : answer
                                ? `Heard: “${heard}”. Set to: ${answer}`
                                : `Heard: “${heard}”. That did not clearly answer this item, so please choose it by hand.`,
                          );
                          setQuietRun(false);
                          void reload();
                          window.setTimeout(() => void reload(), 1500);
                        }}
                        onError={setToast}
                        asked={asked}
                      />
                    ))}
                  </div>
                );
              })}
            </section>
          );
        })}

        {output && filter !== "all" && blocks.every((block) => block.segments.every((segment) => segment.items.every((item) => !matchesFilter(item, output, filter)))) && (
          <div className="rounded-2xl border border-dashed border-zinc-300 px-4 py-10 text-center">
            <Icon name="check" className="mx-auto size-8 text-emerald-500" />
            <p className="mt-2 font-medium text-zinc-800">Nothing here.</p>
            <button type="button" onClick={() => setFilter("all")} className="mt-1 text-sm font-medium text-ink underline underline-offset-2">
              Show all items
            </button>
          </div>
        )}

        {output && output.unsortedPhotoIds.length > 0 && filter === "all" && (
          <section className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm">
            <h2 className="font-semibold text-ink">Photos that fit no slot</h2>
            <p className="text-sm text-zinc-500">These were looked at but not used in the checklist.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {output.unsortedPhotoIds.map((photoId) => (
                <Thumb key={photoId} visitId={visitId} photoId={photoId} photo={context.photos.get(photoId)} onClick={() => setOpenPhoto({ photoId })} className="size-20" />
              ))}
            </div>
          </section>
        )}
      </div>

      {drawer?.kind === "evidence" && (
        <Sheet title={drawer.title} subtitle="Where this comes from" onClose={() => setDrawer(null)}>
          <EvidenceList evidence={drawer.evidence} context={context} />
          {drawer.other?.map((group) => (
            <div key={group.label} className="mt-5">
              <h3 className="mb-2 text-sm font-semibold text-violet-800">{group.label}</h3>
              <EvidenceList evidence={group.evidence} context={context} />
            </div>
          ))}
        </Sheet>
      )}

      {drawer?.kind === "fix" && (
        <Sheet title="Fix with a photo" subtitle={drawer.title} onClose={() => setDrawer(null)}>
          <p className="mb-3 text-sm text-zinc-600">Pick what to photograph. The camera guides you, and the checklist updates when the photo is in.</p>
          <ul className="space-y-2">
            {drawer.targets.map((target) => (
              <li key={`${target.itemId}:${target.partId}`}>
                <Link
                  to={cameraLink({ visitId, itemId: target.itemId, partId: target.partId, title: target.title, problem: target.status === "missing" ? "No photo yet" : undefined })}
                  className="flex min-h-14 items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2.5 hover:border-zinc-300 hover:bg-zinc-50"
                >
                  <span className="flex size-9 items-center justify-center rounded-full bg-ink text-white">
                    <Icon name="camera" />
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-medium leading-snug text-ink">{target.title}</span>
                  <StatusBadge status={target.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {drawer?.kind === "ask" && (
        <Sheet title="Ask the homeowner" subtitle={drawer.target.title} onClose={() => setDrawer(null)}>
          <AskHomeowner
            visitId={visitId}
            target={drawer.target}
            phone={visit.homeownerPhone}
            prepared={asked.get(drawer.target.partId ? `${drawer.target.itemId}:${drawer.target.partId}` : drawer.target.itemId)}
            onSent={() => void reload()} />
        </Sheet>
      )}

      {openPhoto && (
        <Lightbox
          visitId={visitId}
          photoId={openPhoto.photoId}
          photo={context.photos.get(openPhoto.photoId)}
          onClose={() => setOpenPhoto(null)}
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  setMeasuring({ photoId: openPhoto.photoId });
                  setOpenPhoto(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-sm font-semibold text-ink hover:bg-zinc-100"
              >
                <Icon name="ruler" /> Measure in this photo
              </button>
              {slotPhoto && (
              <button
                type="button"
                onClick={() => {
                  void withSaving(slotPhoto.itemId, () => removeSlotPhoto(visitId, slotPhoto.itemId, slotPhoto.partId, openPhoto.photoId), {
                    kind: "removeSlotPhoto",
                    visitId,
                    itemId: slotPhoto.itemId,
                    partId: slotPhoto.partId,
                    photoId: openPhoto.photoId,
                  });
                  setOpenPhoto(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2 text-sm font-medium hover:bg-white/20"
              >
                <Icon name="trash" /> Wrong slot, remove it here
              </button>
              )}
            </>
          }
        />
      )}

      <GuideDock visit={visit} onShowItem={goToItem} />

      {measureAsk && (
        <MeasureSheet
          visitId={visitId}
          visitAddress={visit.address}
          ask={measureAsk}
          photos={visit.photos}
          measurements={visit.measurements ?? []}
          onMeasurePhoto={(photoId, key) => {
            setMeasureAsk(null);
            setMeasuring({ photoId, key });
          }}
          onSaved={onMeasured}
          onClose={() => setMeasureAsk(null)}
        />
      )}

      {measuring && (
        <MeasureTool
          key={measuring.photoId}
          initialKey={measuring.key}
          visitId={visitId}
          photoId={measuring.photoId}
          photo={context.photos.get(measuring.photoId)}
          existing={measuring.existing}
          onClose={() => setMeasuring(null)}
          onSaved={(result) => onMeasured(result, visit.output ? "Measurement saved. The checklist is being updated." : "Measurement saved. It fills the checklist on the first run.")}
        />
      )}

      {toast && (
        <div className="fixed inset-x-4 bottom-20 z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-lg" role="alert">
          {toast}
        </div>
      )}
    </div>
  );
}
