import { MEASURE_TARGETS, measureKeysForItem, type ChecklistItem, type Evidence, type HumanEdit, type ItemStatus, type MeasureKey, type Output, type OutputItem, type OutreachRequest } from "@onsite/shared";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { photoUrl } from "../api";
import { cameraLink } from "../camera/link";
import { ATTENTION, fixTargets, sourceLabel, type FixTarget, type SegmentView } from "../lib/checklist";
import { formatTime, percent, plainText } from "../lib/format";
import type { EvidenceContext } from "./EvidenceList";
import { Icon, Spinner } from "./Icon";
import { ProgressRing } from "./Ring";
import { STATUS, StatusBadge } from "./StatusBadge";
import { Thumb } from "./Thumb";
import { VoiceNoteButton } from "./VoiceNoteButton";

type AnswerItem = Extract<OutputItem, { type: "Radio" | "Checkbox" | "Freetext" }>;
type AnswerValue = NonNullable<AnswerItem["value"]>;

export type ItemCardProps = {
  visitId: string;
  item: ChecklistItem;
  out: OutputItem | undefined;
  output: Output | null;
  segment: SegmentView;
  context: EvidenceContext;
  saving: boolean;
  flash: boolean;
  /** Photos taken offline that wait to be uploaded, per slot, keyed "itemId:partId". */
  pendingPhotos?: Map<string, number>;
  /** The photo the camera has just uploaded for a slot and the server is still checking, keyed "itemId:partId". */
  checkingPhotos?: Map<string, string>;
  onEdit: (edit: HumanEdit) => void;
  onOpenEvidence: (title: string, evidence: Evidence[], other?: { label: string; evidence: Evidence[] }[]) => void;
  onOpenSlotPhoto: (itemId: string, partId: string, photoId: string) => void;
  onFix: (title: string, targets: FixTarget[]) => void;
  onAsk: (target: { itemId: string; partId: string | null; title: string }) => void;
  onVoiceNote: (heard: string, answer: string | null) => void;
  /** One of the ways to take a measurement was tapped on an item that takes one. */
  onMeasure: (mode: "photo" | "type" | "location", keys: MeasureKey[]) => void;
  onError: (message: string) => void;
  /** The latest homeowner request per item or slot, keyed "<itemId>" or "<itemId>:<partId>". */
  asked: Map<string, OutreachRequest>;
};

const ASKED: Record<OutreachRequest["status"], string> = {
  draft: "",
  sent: "Homeowner asked",
  delivered: "Homeowner asked",
  answered: "Homeowner answered",
  expired: "Request expired",
  failed: "Message failed",
};

function AskedChip({ request }: { request: OutreachRequest | undefined }) {
  if (!request || !ASKED[request.status]) return null;
  const tone = request.status === "answered" ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20" : request.status === "failed" || request.status === "expired" ? "bg-rose-50 text-rose-800 ring-rose-600/20" : "bg-sky-50 text-sky-800 ring-sky-600/20";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${tone}`}>
      <Icon name="send" className="size-3" /> {ASKED[request.status]}
    </span>
  );
}

const SECONDARY = "inline-flex min-h-9 items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-zinc-800 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50";

const ACCENT: Record<ItemStatus, string> = {
  filled: "border-l-transparent",
  needs_human: "border-l-amber-400",
  missing: "border-l-rose-400",
  conflict: "border-l-violet-500",
  hidden: "border-l-transparent",
};

function valueText(value: AnswerValue): string {
  if ("texts" in value) return value.texts.join(", ");
  return value.text;
}

function editFor(type: AnswerItem["type"], value: AnswerValue): HumanEdit {
  if (type === "Radio" && "partId" in value) return { type: "Radio", partId: value.partId };
  if (type === "Checkbox" && "partIds" in value) return { type: "Checkbox", partIds: value.partIds };
  return { type: "Freetext", text: "text" in value ? value.text : "" };
}

/** A one-line preview of the evidence: photo thumbnails and the first quote with its time. Opens the drawer. */
function EvidenceStrip({ evidence, context, onOpen }: { evidence: Evidence[]; context: EvidenceContext; onOpen: () => void }) {
  if (evidence.length === 0) return null;
  const photoIds = [...new Set(evidence.flatMap((entry) => ((entry.type === "photo" || entry.type === "measurement") && entry.photoId ? [entry.photoId] : [])))];
  const quote = evidence.find((entry) => entry.type === "transcript");
  const measured = evidence.find((entry) => entry.type === "measurement");
  const time = quote ? formatTime(context.segments.get(quote.segment)?.timeSeconds) : null;
  return (
    <button type="button" onClick={onOpen} className="group flex w-full items-center gap-2.5 rounded-xl bg-zinc-50 p-2 text-left ring-1 ring-inset ring-zinc-200 transition hover:bg-zinc-100">
      {photoIds.slice(0, 2).map((photoId) => (
        <img key={photoId} src={photoUrl(context.visitId, photoId, 160)} alt="" loading="lazy" className="size-10 shrink-0 rounded-md object-cover ring-1 ring-ink/10" />
      ))}
      <span className="min-w-0 flex-1">
        {quote ? (
          <span className="line-clamp-2 text-sm italic leading-snug text-zinc-700">“{quote.quote}”</span>
        ) : (
          <span className="line-clamp-2 text-sm leading-snug text-zinc-700">{measured?.how ?? context.photos.get(photoIds[0] ?? "")?.caption ?? "Photo evidence"}</span>
        )}
        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
          {time && <span className="font-mono tabular-nums">{time}</span>}
          <span>
            {evidence.length} {evidence.length === 1 ? "piece" : "pieces"} of evidence
          </span>
        </span>
      </span>
      <Icon name="chevronRight" className="size-4 text-zinc-400 group-hover:text-zinc-600" />
    </button>
  );
}

function Confidence({ out }: { out: AnswerItem }) {
  if (out.source === "human") {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600">
        <Icon name="user" className="size-3.5" /> Set by you
      </span>
    );
  }
  if (out.value === null) return null;
  const tone = out.confidence >= 0.7 ? "stroke-emerald-500" : out.confidence >= 0.5 ? "stroke-amber-400" : "stroke-rose-500";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-600" title="How sure the AI is">
      <Icon name="sparkle" className="size-3.5 text-zinc-400" />
      <ProgressRing value={out.confidence} tone={tone} className="size-4" thickness={7} />
      <span className="tabular-nums">{percent(out.confidence)} sure</span>
    </span>
  );
}

function Note({ status, children }: { status: ItemStatus; children: ReactNode }) {
  return <p className={`rounded-lg border px-2.5 py-1.5 text-sm leading-snug ${STATUS[status].soft}`}>{children}</p>;
}

/** Both sides of a conflict next to each other. Tapping "Use this" stores that side as the human answer. */
function ConflictPanel({ out, context, saving, onEdit }: { out: AnswerItem; context: EvidenceContext; saving: boolean; onEdit: (edit: HumanEdit) => void }) {
  const sides: { value: AnswerValue; evidence: Evidence[]; suggested: boolean }[] = [];
  if (out.value) sides.push({ value: out.value, evidence: out.evidence, suggested: true });
  for (const alt of out.alternatives ?? []) sides.push({ value: alt.value, evidence: alt.evidence, suggested: false });
  if (sides.length < 2) return null;

  return (
    <div className="grid grid-cols-2 gap-2">
      {sides.map((side, index) => {
        const photoId = side.evidence.find((entry) => entry.type === "photo")?.photoId;
        const quote = side.evidence.find((entry) => entry.type === "transcript");
        return (
          <div key={index} className={`flex flex-col rounded-xl border p-2.5 ${side.suggested ? "border-violet-300 bg-violet-50" : "border-zinc-200 bg-white"}`}>
            <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
              <Icon name={photoId ? "image" : "quote"} className="size-3" />
              <span className="truncate">{sourceLabel(side.evidence)}</span>
            </p>
            <p className="mt-1 text-base font-semibold leading-tight text-ink">{valueText(side.value)}</p>
            <div className="mt-2 flex-1 space-y-1.5">
              {photoId && <Thumb visitId={context.visitId} photoId={photoId} photo={context.photos.get(photoId)} onClick={() => context.openPhoto(photoId)} className="h-20 w-full" />}
              {quote && <p className="line-clamp-3 text-xs italic leading-snug text-zinc-600">“{quote.quote}”</p>}
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => onEdit(editFor(out.type, side.value))}
              className={`mt-2.5 rounded-full px-2 py-2 text-sm font-semibold transition disabled:opacity-50 ${side.suggested ? "bg-violet-600 text-white hover:bg-violet-700" : "bg-white text-violet-700 ring-1 ring-inset ring-violet-300 hover:bg-violet-50"}`}
            >
              {side.suggested ? "Confirm" : "Use this"}
            </button>
            {side.suggested && <p className="mt-1 text-center text-[11px] text-violet-700">Suggested</p>}
          </div>
        );
      })}
    </div>
  );
}

function OptionPill({ selected, status, multi, disabled, onClick, children }: { selected: boolean; status: ItemStatus; multi: boolean; disabled: boolean; onClick: () => void; children: ReactNode }) {
  const on = status === "needs_human" ? "bg-amber-50 text-amber-900 ring-2 ring-amber-400" : status === "conflict" ? "bg-violet-50 text-violet-900 ring-2 ring-violet-400" : "bg-ink text-white ring-1 ring-ink";
  return (
    <button
      type="button"
      role={multi ? "checkbox" : "radio"}
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition disabled:opacity-60 ${selected ? on : "bg-white text-zinc-700 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50"}`}
    >
      {selected && <Icon name="check" className="size-3.5" />}
      {children}
    </button>
  );
}

function FreetextBody({ value, rows, saving, hideEmpty, onSave }: { value: string; rows: number; saving: boolean; hideEmpty?: boolean; onSave: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  if (editing) {
    return (
      <div className="space-y-2">
        <textarea
          autoFocus
          rows={Math.max(2, Math.min(rows, 6))}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Type the answer"
          className="block w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-base leading-snug outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25"
        />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={saving || draft.trim() === value.trim()}
            onClick={() => {
              onSave(draft);
              setEditing(false);
            }}
            className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-ink-soft disabled:opacity-40"
          >
            Save
          </button>
          <button type="button" onClick={() => { setDraft(value); setEditing(false); }} className="rounded-full px-3 py-2 text-sm font-medium text-zinc-600 hover:bg-zinc-100">
            Cancel
          </button>
        </div>
      </div>
    );
  }
  if (value === "") {
    if (hideEmpty) return null;
    return (
      <button type="button" onClick={() => { setDraft(""); setEditing(true); }} className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-dashed border-zinc-300 px-3 py-2 text-left text-sm font-medium text-zinc-600 hover:border-zinc-400 hover:bg-zinc-100/50">
        <Icon name="pencil" className="text-zinc-400" /> Type an answer
      </button>
    );
  }
  return (
    <button type="button" onClick={() => { setDraft(value); setEditing(true); }} className="group flex w-full items-start gap-2 rounded-xl bg-zinc-50 px-3 py-2 text-left ring-1 ring-inset ring-zinc-200 hover:bg-zinc-100">
      <span className="flex-1 whitespace-pre-wrap text-[15px] leading-snug text-ink">{value}</span>
      <Icon name="pencil" className="mt-0.5 size-4 text-zinc-400 group-hover:text-zinc-600" />
    </button>
  );
}

function SlotRow({ props, part, slot }: { props: ItemCardProps; part: Extract<ChecklistItem, { type: "Image" }>["parts"][number]; slot: { status: ItemStatus; photoIds: string[]; note?: string } | undefined }) {
  const { visitId, item, context } = props;
  const status = slot?.status ?? "missing";
  const flagged = ATTENTION.includes(status);
  const hasPhotos = (slot?.photoIds.length ?? 0) > 0;
  const waiting = props.pendingPhotos?.get(`${item.id}:${part.id}`) ?? 0;
  const uploaded = props.checkingPhotos?.get(`${item.id}:${part.id}`);
  /** Shown ahead of the server's answer, so the slot does not look empty while the photo is checked. */
  const checking = uploaded !== undefined && !slot?.photoIds.includes(uploaded) ? uploaded : undefined;
  const camera = cameraLink({ visitId, itemId: item.id, partId: part.id, title: part.title, description: part.description || undefined, problem: slot?.note ?? (hasPhotos ? undefined : "No photo yet") });
  return (
    <li className="rounded-xl bg-zinc-50 p-2.5 ring-1 ring-inset ring-zinc-200">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium leading-snug text-ink">
            {part.title}
            {part.required && <span className="text-rose-500"> *</span>}
          </p>
          {part.description && part.description !== part.title && <p className="mt-0.5 text-xs leading-snug text-zinc-500">{plainText(part.description)}</p>}
        </div>
        {props.output && !checking && <StatusBadge status={status} />}
      </div>
      {(hasPhotos || checking) && (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
          {checking && <Thumb visitId={visitId} photoId={checking} photo={context.photos.get(checking)} onClick={() => context.openPhoto(checking)} className="size-20" />}
          {(slot?.photoIds ?? []).map((photoId) => (
            <Thumb key={photoId} visitId={visitId} photoId={photoId} photo={context.photos.get(photoId)} onClick={() => props.onOpenSlotPhoto(item.id, part.id, photoId)} className="size-20" />
          ))}
        </div>
      )}
      {waiting > 0 && (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900" data-testid="slot-waiting">
          <Icon name="upload" className="size-3.5" /> {waiting === 1 ? "1 photo saved on this phone" : `${waiting} photos saved on this phone`}, uploads when online
        </p>
      )}
      {checking && (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-900" data-testid="slot-checking" role="status">
          <span className="size-3 animate-spin rounded-full border-2 border-sky-300 border-t-sky-800" aria-hidden /> Photo saved. Checking it…
        </p>
      )}
      {slot?.note && flagged && !checking && <div className="mt-2"><Note status={status}>{slot.note}</Note></div>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Link
          to={camera}
          className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition sm:flex-none ${flagged && props.output && !checking ? "bg-ink text-white hover:bg-zinc-800" : "bg-white text-zinc-700 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50"}`}
        >
          <Icon name="camera" /> {hasPhotos || waiting || checking ? (flagged && !waiting && !checking ? "Retake photo" : "Add another photo") : "Take photo"}
        </Link>
        {flagged && props.output && (
          <button type="button" onClick={() => props.onAsk({ itemId: item.id, partId: part.id, title: part.title })} className={`${SECONDARY} min-h-10`}>
            <Icon name="send" /> Ask homeowner
          </button>
        )}
        <AskedChip request={props.asked.get(`${item.id}:${part.id}`)} />
      </div>
    </li>
  );
}

/** One checklist item: its answer, status, confidence, evidence preview, and the ways to correct it. */
export function ItemCard(props: ItemCardProps) {
  const { item, out, context, saving } = props;

  if (item.type === "Title") return <h4 className="px-1 pt-2 text-[15px] font-semibold text-zinc-800">{item.title}</h4>;
  if (item.type === "Description") {
    return (
      <div className="flex gap-2 rounded-xl bg-zinc-200/60 px-3 py-2 text-sm leading-snug text-zinc-600">
        <Icon name="info" className="mt-0.5 text-zinc-400" />
        <p>
          {item.title && <span className="font-medium text-zinc-700">{item.title}. </span>}
          {plainText(item.description)}
        </p>
      </div>
    );
  }
  if (item.type === "Signature") {
    return (
      <div id={`item-${item.id}`} className="flex items-center gap-2.5 rounded-xl border border-dashed border-zinc-300 px-3 py-2.5 text-sm text-zinc-500">
        <Icon name="signature" className="size-4" />
        <span className="flex-1">
          <span className="font-medium text-zinc-700">{item.title}</span> · signed in person, never filled automatically
        </span>
      </div>
    );
  }
  if (item.type !== "Radio" && item.type !== "Checkbox" && item.type !== "Freetext" && item.type !== "Image") return null;

  const description = "description" in item && item.description ? plainText(item.description) : null;
  const required = item.type === "Image" || item.type === "Checkbox" ? false : item.required;
  const shell = (status: ItemStatus | null, body: ReactNode, badge: ReactNode) => (
    <article id={`item-${item.id}`} className={`scroll-mt-32 rounded-2xl border border-l-4 border-zinc-200 bg-white p-3.5 shadow-sm ${status ? ACCENT[status] : "border-l-transparent"} ${props.flash ? "item-flash" : ""}`}>
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold leading-snug text-ink">
            {item.title}
            {required && <span className="text-rose-500"> *</span>}
          </h3>
          {description && <p className="mt-0.5 text-sm leading-snug text-zinc-500">{description}</p>}
        </div>
        {saving ? <Spinner className="mt-0.5 size-4 text-brand-500" /> : badge}
      </header>
      <div className="mt-3 space-y-3">{body}</div>
    </article>
  );

  if (item.type === "Image") {
    const parts = out?.type === "Image" ? out.parts : {};
    return shell(
      null,
      <ul className="space-y-2">
        {item.parts.map((part) => (
          <SlotRow key={part.id} props={props} part={part} slot={parts[part.id]} />
        ))}
      </ul>,
      <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600">
        <Icon name="image" className="size-3" /> {item.parts.length === 1 ? "Photo" : `${item.parts.length} photos`}
      </span>,
    );
  }

  const answer = out && out.type === item.type ? (out as AnswerItem) : undefined;
  const status = answer?.status ?? null;

  if (status === "hidden") {
    return (
      <div id={`item-${item.id}`} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-zinc-400">
        <Icon name="eyeOff" /> <span className="line-through">{item.title}</span> <span>· hidden by a checklist rule</span>
      </div>
    );
  }

  const isConflict = status === "conflict" && (answer?.alternatives?.length ?? 0) > 0;
  const flagged = status !== null && ATTENTION.includes(status);
  const targets = flagged && props.output ? fixTargets(item, props.segment, props.output) : [];
  const allEvidence = answer ? [...answer.evidence, ...(answer.alternatives ?? []).flatMap((alt) => alt.evidence)] : [];
  const openEvidence = () =>
    answer &&
    props.onOpenEvidence(
      item.title,
      answer.evidence,
      answer.alternatives?.map((alt) => ({ label: `Other side: ${valueText(alt.value)}`, evidence: alt.evidence })),
    );

  // An item that takes a measurement offers the ways to get it right at the field, flagged or not.
  const measureKeys = measureKeysForItem(item.title);
  const measureRow = measureKeys.length > 0 && (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Ways to fill this in">
      {measureKeys.some((key) => MEASURE_TARGETS[key].fromPhoto) && (
        <button type="button" onClick={() => props.onMeasure("photo", measureKeys)} className={SECONDARY}>
          <Icon name="camera" /> Take photo
        </button>
      )}
      <button type="button" onClick={() => props.onMeasure("type", measureKeys)} className={SECONDARY}>
        <Icon name="pencil" /> Type
      </button>
      <VoiceNoteButton visitId={props.visitId} itemId={item.id} label="Voice" onSent={props.onVoiceNote} onError={props.onError} />
      {measureKeys.some((key) => MEASURE_TARGETS[key].fromRoofData) && (
        <button type="button" onClick={() => props.onMeasure("location", measureKeys)} className={SECONDARY}>
          <Icon name="pin" /> Measure by location
        </button>
      )}
    </div>
  );

  let control: ReactNode;
  if (item.type === "Radio") {
    const selected = answer?.type === "Radio" ? answer.value?.partId : undefined;
    control = (
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={item.title}>
        {item.parts.map((part) => (
          <OptionPill key={part.id} multi={false} selected={selected === part.id} status={status ?? "filled"} disabled={saving} onClick={() => props.onEdit({ type: "Radio", partId: selected === part.id && answer?.source === "human" ? null : part.id })}>
            {part.text}
          </OptionPill>
        ))}
      </div>
    );
  } else if (item.type === "Checkbox") {
    const selected = answer?.type === "Checkbox" ? (answer.value?.partIds ?? []) : [];
    control = (
      <div className="flex flex-wrap gap-2" role="group" aria-label={item.title}>
        {item.parts.map((part) => (
          <OptionPill
            key={part.id}
            multi
            selected={selected.includes(part.id)}
            status={status ?? "filled"}
            disabled={saving}
            onClick={() => props.onEdit({ type: "Checkbox", partIds: selected.includes(part.id) ? selected.filter((id) => id !== part.id) : [...selected, part.id] })}
          >
            {part.text}
          </OptionPill>
        ))}
      </div>
    );
  } else {
    const text = answer?.type === "Freetext" ? (answer.value?.text ?? "") : "";
    control = <FreetextBody key={text} value={text} rows={item.rows} saving={saving} hideEmpty={measureKeys.length > 0} onSave={(next) => props.onEdit({ type: "Freetext", text: next })} />;
  }

  return shell(
    status,
    <>
      {isConflict && answer && <ConflictPanel out={answer} context={context} saving={saving} onEdit={props.onEdit} />}
      {answer?.note && status && <Note status={status}>{answer.note}</Note>}
      {isConflict ? (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-sm font-medium text-zinc-600">
            <Icon name="chevronRight" className="size-4 transition group-open:rotate-90" /> Choose a different answer
          </summary>
          <div className="mt-2">{control}</div>
        </details>
      ) : (
        control
      )}
      {measureRow}
      {answer && !isConflict && <EvidenceStrip evidence={answer.evidence} context={context} onOpen={openEvidence} />}
      {answer && (answer.value !== null || allEvidence.length > 0 || flagged) && (
        <footer className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Confidence out={answer} />
          {isConflict && allEvidence.length > 0 && (
            <button type="button" onClick={openEvidence} className="text-sm font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-2">
              All evidence ({allEvidence.length})
            </button>
          )}
          <AskedChip request={props.asked.get(item.id)} />
          {flagged && props.output && (
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              {targets.length > 0 && !measureRow && (
                <button type="button" onClick={() => props.onFix(item.title, targets)} className={SECONDARY}>
                  <Icon name="camera" /> Photo
                </button>
              )}
              {!measureRow && <VoiceNoteButton visitId={props.visitId} itemId={item.id} onSent={props.onVoiceNote} onError={props.onError} />}
              <button type="button" onClick={() => props.onAsk({ itemId: item.id, partId: null, title: item.title })} className={SECONDARY}>
                <Icon name="send" /> Ask homeowner
              </button>
            </div>
          )}
        </footer>
      )}
    </>,
    status ? <StatusBadge status={status} /> : null,
  );
}
