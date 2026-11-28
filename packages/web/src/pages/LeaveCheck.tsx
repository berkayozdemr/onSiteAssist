import { useAppSettings } from "../lib/appSettings";
import {
  OVERRIDE_REASON_MAX,
  OVERRIDE_REASON_MIN,
  countMustHaves,
  leaveGaps,
  type Checklist,
  type ChecklistItem,
  type Evidence,
  type HumanEdit,
  type LeaveGap,
  type OutputItem,
  type VisitDetail,
} from "@onsite/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ApiError, editItem, finishVisit, getVisit, reopenVisit } from "../api";
import { cameraLink } from "../camera/link";
import { EvidenceList, type EvidenceContext } from "../components/EvidenceList";
import { FeasibilityPanel } from "../components/FeasibilityPanel";
import { Icon, Spinner } from "../components/Icon";
import { Lightbox } from "../components/Lightbox";
import { Sheet } from "../components/Sheet";
import { VoiceNoteButton } from "../components/VoiceNoteButton";

/** Reasons a consultant can pick with one tap. They can still be edited before sending. */
const QUICK_REASONS = [
  "The homeowner had to leave before we were done.",
  "No access to this part of the house today.",
  "The homeowner will send the missing photos later.",
  "Too dark or unsafe to take the photo today.",
];

const REASON_TONE: Record<string, string> = {
  missing: "bg-rose-50 text-rose-800 ring-rose-600/20",
  needs_human: "bg-amber-50 text-amber-900 ring-amber-600/20",
  conflict: "bg-violet-50 text-violet-800 ring-violet-600/20",
};

function Pill({ selected, disabled, onClick, children }: { selected: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition disabled:opacity-60 ${selected ? "bg-amber-50 text-amber-900 ring-2 ring-amber-400" : "bg-white text-zinc-800 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50"}`}
    >
      {selected && <Icon name="check" className="size-3.5" />}
      {children}
    </button>
  );
}

function GapShell({ gap, children }: { gap: LeaveGap; children: React.ReactNode }) {
  return (
    <li className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm">
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full ${gap.kind === "photo" ? "bg-ink text-white" : "bg-zinc-100 text-zinc-700"}`}>
          <Icon name={gap.kind === "photo" ? "camera" : "quote"} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug text-ink">{gap.title}</p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {gap.kind === "photo" && gap.itemTitle !== gap.title ? `${gap.itemTitle} · ` : ""}
            {gap.where}
          </p>
          <span className={`mt-1.5 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${REASON_TONE[gap.status] ?? REASON_TONE.missing}`}>{gap.reason}</span>
        </div>
      </div>
      <div className="mt-3">{children}</div>
    </li>
  );
}

/** One open answer: tap an option or type it, or just say it. */
function AnswerGap(props: {
  visitId: string;
  gap: LeaveGap;
  item: ChecklistItem | undefined;
  out: OutputItem | undefined;
  saving: boolean;
  onEdit: (edit: HumanEdit) => void;
  onVoiceNote: (heard: string, answer: string | null) => void;
  onError: (message: string) => void;
}) {
  const { gap, item, out, saving } = props;
  const [text, setText] = useState(out?.type === "Freetext" ? (out.value?.text ?? "") : "");

  let control: React.ReactNode = null;
  if (item?.type === "Radio") {
    const current = out?.type === "Radio" ? out.value?.partId : undefined;
    control = (
      <div className="flex flex-wrap gap-2" role="group" aria-label={gap.title}>
        {item.parts.map((part) => (
          <Pill key={part.id} selected={current === part.id} disabled={saving} onClick={() => props.onEdit({ type: "Radio", partId: part.id })}>
            {part.text}
          </Pill>
        ))}
      </div>
    );
  } else if (item?.type === "Checkbox") {
    const ticked = out?.type === "Checkbox" ? (out.value?.partIds ?? []) : [];
    control = (
      <div className="flex flex-wrap gap-2" role="group" aria-label={gap.title}>
        {item.parts.map((part) => (
          <Pill
            key={part.id}
            selected={ticked.includes(part.id)}
            disabled={saving}
            onClick={() => props.onEdit({ type: "Checkbox", partIds: ticked.includes(part.id) ? ticked.filter((id) => id !== part.id) : [...ticked, part.id] })}
          >
            {part.text}
            {part.required && <span className="text-rose-500">*</span>}
          </Pill>
        ))}
      </div>
    );
  } else if (item?.type === "Freetext") {
    control = (
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) props.onEdit({ type: "Freetext", text });
        }}
      >
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Type the answer"
          aria-label={gap.title}
          className="block min-h-11 w-full min-w-0 flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
        />
        <button type="submit" disabled={saving || !text.trim()} className="min-h-11 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-40">
          Save
        </button>
      </form>
    );
  }

  return (
    <GapShell gap={gap}>
      {control}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <VoiceNoteButton visitId={props.visitId} itemId={gap.itemId} onSent={props.onVoiceNote} onError={props.onError} />
        <Link to={`/visits/${encodeURIComponent(props.visitId)}?item=${encodeURIComponent(gap.itemId)}`} className="rounded-full px-3 py-1.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
          Show in checklist
        </Link>
        {saving && <Spinner />}
      </div>
    </GapShell>
  );
}

/**
 * The final check before leaving the site. It lists every must-have photo and answer that is still open,
 * each with the quickest way to close it: the guided camera for a photo, a tap or a voice note for an
 * answer. "Mark visit done" works only when the list is empty. Leaving with items open is possible, but
 * only with a written reason, which is stored with the visit. Below the list it answers "can you quote
 * today?": the feasibility verdict with its evidence, so the consultant sees it at the moment of leaving.
 */
export function LeaveCheck() {
  const { visitId = "" } = useParams();
  const [visit, setVisit] = useState<VisitDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [overriding, setOverriding] = useState(false);
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState<{ title: string; evidence: Evidence[] } | null>(null);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const navigate = useNavigate();

  const reload = useCallback(async () => {
    try {
      setVisit(await getVisit(visitId));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof ApiError && error.status === 404 ? "This visit does not exist." : error instanceof Error ? error.message : "Could not load the visit.");
    }
  }, [visitId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // A photo, an edit or a voice note starts a re-check. Read the visit again until it is through.
  const running = visit?.run?.status === "running";
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void reload(), 1500);
    return () => window.clearInterval(timer);
  }, [running, reload]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const checklist = visit?.checklist as Checklist | undefined;
  const { mustHaves } = useAppSettings();
  const gaps = useMemo(() => (checklist ? leaveGaps(checklist, visit?.output ?? null, mustHaves) : []), [checklist, visit?.output, mustHaves]);
  const total = useMemo(() => (checklist ? countMustHaves(checklist, visit?.output ?? null, mustHaves) : 0), [checklist, visit?.output, mustHaves]);
  const items = useMemo(() => new Map((checklist?.blocks ?? []).flatMap((block) => block.segments.flatMap((segment) => segment.items)).map((item) => [item.id, item])), [checklist]);

  const evidenceContext = useMemo<EvidenceContext>(
    () => ({
      visitId,
      photos: new Map(visit?.photos.map((photo) => [photo.photoId, photo])),
      segments: new Map(visit?.segments.map((segment) => [segment.segmentIndex, segment])),
      openPhoto: setOpenPhoto,
    }),
    [visitId, visit?.photos, visit?.segments],
  );

  const onEdit = async (itemId: string, edit: HumanEdit) => {
    setSaving((current) => new Set(current).add(itemId));
    try {
      await editItem(visitId, itemId, edit);
      await reload();
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The change could not be saved.");
    }
    setSaving((current) => {
      const next = new Set(current);
      next.delete(itemId);
      return next;
    });
  };

  const finish = async (overrideReason?: string) => {
    setBusy(true);
    try {
      await finishVisit(visitId, overrideReason);
      setOverriding(false);
      setReason("");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The visit could not be marked done.");
    }
    await reload();
    setBusy(false);
  };

  const reopen = async () => {
    setBusy(true);
    try {
      await reopenVisit(visitId);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The visit could not be opened again.");
    }
    await reload();
    setBusy(false);
  };

  if (loadError && !visit) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <p className="text-zinc-700">{loadError}</p>
        <button type="button" onClick={() => void reload()} className="mt-4 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">
          Try again
        </button>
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

  const back = `/visits/${encodeURIComponent(visitId)}`;
  const closure = visit.closure?.status === "done" ? visit.closure : null;
  const photos = gaps.filter((gap) => gap.kind === "photo");
  const answers = gaps.filter((gap) => gap.kind === "answer");
  const inCount = total - gaps.length;
  const clear = gaps.length === 0;
  const reasonOk = reason.trim().length >= OVERRIDE_REASON_MIN;

  return (
    <div className="pb-36">
      <div className="flex items-center gap-2">
        <Link to={back} className="-ml-2 rounded-full p-2 text-zinc-600 hover:bg-zinc-100" aria-label="Back to the checklist">
          <Icon name="chevronLeft" className="size-5" />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold leading-tight text-ink">Before you leave</h1>
          <p className="truncate text-xs text-zinc-500">{visit.name}</p>
        </div>
      </div>

      {/* Where things stand. */}
      <section className={`mt-3 rounded-2xl p-4 ${closure ? (closure.openGaps.length ? "bg-amber-50 ring-1 ring-inset ring-amber-600/20" : "bg-emerald-50 ring-1 ring-inset ring-emerald-600/20") : clear ? "bg-emerald-50 ring-1 ring-inset ring-emerald-600/20" : "bg-white shadow-sm ring-1 ring-inset ring-zinc-200"}`}>
        <div className="flex items-center gap-3">
          <span className={`flex size-11 shrink-0 items-center justify-center rounded-full ${clear || closure ? "bg-emerald-600 text-white" : "bg-rose-100 text-rose-700"}`}>
            <Icon name={clear || closure ? "check" : "alert"} className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-tight text-ink">
              {closure
                ? closure.openGaps.length
                  ? `Visit done, ${closure.openGaps.length} left open`
                  : "Visit done. Nothing to come back for."
                : clear
                  ? "Everything is in. You can leave."
                  : `${gaps.length} must-have ${gaps.length === 1 ? "item is" : "items are"} still open`}
            </h2>
            <p className="mt-0.5 text-sm text-zinc-600">
              {closure
                ? `Marked done at ${new Date(closure.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : clear
                  ? `All ${total} must-have photos and answers are in.`
                  : "Close these now and this visit will not need a second trip."}
            </p>
          </div>
        </div>
        {total > 0 && (
          <div className="mt-3 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-200" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={inCount}>
              <div className={`h-full rounded-full transition-all ${clear ? "bg-emerald-500" : "bg-ink"}`} style={{ width: `${(inCount / total) * 100}%` }} />
            </div>
            <span className="text-sm font-medium tabular-nums text-zinc-700">
              {inCount} of {total}
            </span>
          </div>
        )}
        {closure?.overrideReason && (
          <p className="mt-3 rounded-xl bg-white/70 px-3 py-2 text-sm text-zinc-800">
            <span className="font-semibold">Reason for leaving: </span>
            {closure.overrideReason}
          </p>
        )}
      </section>

      {running && (
        <p className="mt-3 flex items-center gap-2 rounded-xl bg-zinc-100 px-3.5 py-2.5 text-sm font-medium text-zinc-800">
          <Spinner /> Checking the new input
        </p>
      )}

      {photos.length > 0 && (
        <section className="mt-5">
          <h2 className="px-1 text-sm font-semibold uppercase tracking-wide text-zinc-500">Photos to take · {photos.length}</h2>
          <ul className="mt-2 space-y-2.5">
            {photos.map((gap) => (
              <GapShell key={gap.key} gap={gap}>
                <Link
                  to={cameraLink({ visitId, itemId: gap.itemId, partId: gap.partId!, title: gap.title, problem: gap.reason, back: "leave" })}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-2.5 text-[15px] font-semibold text-white hover:bg-ink-soft"
                >
                  <Icon name="camera" className="size-5" /> {gap.status === "missing" ? "Take photo" : "Retake photo"}
                </Link>
              </GapShell>
            ))}
          </ul>
        </section>
      )}

      {answers.length > 0 && (
        <section className="mt-5">
          <h2 className="px-1 text-sm font-semibold uppercase tracking-wide text-zinc-500">Answers to get · {answers.length}</h2>
          <ul className="mt-2 space-y-2.5">
            {answers.map((gap) => (
              <AnswerGap
                key={gap.key}
                visitId={visitId}
                gap={gap}
                item={items.get(gap.itemId)}
                out={visit.output?.items[gap.itemId]}
                saving={saving.has(gap.itemId)}
                onEdit={(edit) => void onEdit(gap.itemId, edit)}
                onVoiceNote={(heard, answer) => {
                  setToast(
                    !heard
                      ? "Nothing was heard. Try again a little closer to the phone."
                      : answer
                        ? `Heard: “${heard}”. Set to: ${answer}`
                        : `Heard: “${heard}”. That did not clearly answer this item, so please choose it by hand.`,
                  );
                  void reload();
                  window.setTimeout(() => void reload(), 1500);
                }}
                onError={setToast}
              />
            ))}
          </ul>
        </section>
      )}

      {visit.feasibility && (
        <div className="mt-6">
          <FeasibilityPanel
            feasibility={visit.feasibility}
            onOpenEvidence={(title, entries) => setEvidence({ title, evidence: entries })}
            onGoToItem={(itemId) => navigate(`/visits/${encodeURIComponent(visitId)}?item=${encodeURIComponent(itemId)}`)}
          />
        </div>
      )}

      {/* The gate itself. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-paper/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto max-w-3xl">
          {closure ? (
            <div className="flex gap-2">
              <Link to="/" className="flex min-h-12 flex-1 items-center justify-center rounded-full bg-ink px-4 text-[15px] font-semibold text-paper hover:bg-ink-soft">
                All visits
              </Link>
              <button type="button" disabled={busy} onClick={() => void reopen()} className="min-h-12 rounded-full px-4 text-sm font-semibold text-zinc-700 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50 disabled:opacity-60">
                Open again
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={!clear || busy || running}
                onClick={() => void finish()}
                className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 text-[15px] font-semibold transition ${clear ? "bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60" : "bg-zinc-200 text-zinc-500"}`}
              >
                {busy && !overriding ? <Spinner /> : <Icon name={clear ? "check" : "alert"} />}
                {clear ? "Mark visit done" : `Not done yet: ${gaps.length} open`}
              </button>
              {!clear && (
                <button type="button" disabled={busy || running} onClick={() => setOverriding(true)} className="mt-1 w-full rounded-full py-2 text-sm font-medium text-zinc-600 underline decoration-zinc-300 underline-offset-2 hover:text-ink disabled:opacity-50">
                  I have to leave anyway
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {overriding && (
        <Sheet title="Leave with items open" subtitle={`${gaps.length} must-have ${gaps.length === 1 ? "item stays" : "items stay"} open. This usually means a second visit.`} onClose={() => setOverriding(false)}>
          <ul className="space-y-1 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-700 ring-1 ring-inset ring-zinc-200">
            {gaps.map((gap) => (
              <li key={gap.key} className="flex items-start gap-2">
                <Icon name={gap.kind === "photo" ? "camera" : "quote"} className="mt-0.5 size-4 shrink-0 text-zinc-400" />
                <span>{gap.title}</span>
              </li>
            ))}
          </ul>
          <label htmlFor="leave-reason" className="mt-4 block text-sm font-semibold text-ink">
            Why are you leaving without them?
          </label>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((quick) => (
              <button key={quick} type="button" onClick={() => setReason(quick)} className="rounded-full bg-zinc-100 px-3 py-1.5 text-left text-sm text-zinc-700 hover:bg-zinc-200">
                {quick}
              </button>
            ))}
          </div>
          <textarea
            id="leave-reason"
            rows={3}
            value={reason}
            maxLength={OVERRIDE_REASON_MAX}
            onChange={(event) => setReason(event.target.value)}
            placeholder="One sentence is enough. The planner will read this."
            className="mt-2 block w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base leading-snug outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
          />
          <button
            type="button"
            disabled={!reasonOk || busy}
            onClick={() => void finish(reason.trim())}
            className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-rose-600 px-4 text-[15px] font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
          >
            {busy && <Spinner />} Mark done with {gaps.length} open
          </button>
          <button type="button" onClick={() => setOverriding(false)} className="mt-1 w-full rounded-full py-2.5 text-sm font-semibold text-ink hover:bg-zinc-100">
            Go back and close them
          </button>
        </Sheet>
      )}

      {evidence && (
        <Sheet title={evidence.title} subtitle="Where this comes from" onClose={() => setEvidence(null)}>
          <EvidenceList evidence={evidence.evidence} context={evidenceContext} />
        </Sheet>
      )}

      {openPhoto && <Lightbox visitId={visitId} photoId={openPhoto} photo={evidenceContext.photos.get(openPhoto)} onClose={() => setOpenPhoto(null)} />}

      {toast && (
        <div className="fixed inset-x-4 bottom-32 z-50 mx-auto max-w-md rounded-xl bg-ink px-4 py-3 text-sm text-white shadow-lg" role="alert">
          {toast}
        </div>
      )}
    </div>
  );
}
