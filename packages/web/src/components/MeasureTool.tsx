import {
  MEASURE_TARGETS,
  PHOTO_MEASURE_KEYS,
  REFERENCE_KINDS,
  REFERENCE_OBJECTS,
  lengthFactValue,
  measureFromPhoto,
  measureValueText,
  toleranceText,
  type MeasureKey,
  type MeasureTarget,
  type Measurement,
  type PhotoLine,
  type PhotoPoint,
  type PhotoRecord,
  type ReferenceKind,
  type SaveMeasurementResult,
} from "@onsite/shared";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { photoUrl, proposeMeasurement, saveMeasurement } from "../api";
import { percent } from "../lib/format";
import { Icon, Spinner } from "./Icon";

type Handle = "refA" | "refB" | "lineA" | "lineB";
type Lines = { reference: PhotoLine; line: PhotoLine };

const REFERENCE_COLOUR = "#f59e0b";
const LINE_COLOUR = "#10b981";
const LOUPE_PX = 112;
const LOUPE_ZOOM = 3;
/** Where the lines start when nothing was found: the reference low in the picture, the distance across the middle. */
const DEFAULT_LINES: Lines = {
  reference: { a: { x: 0.3, y: 0.78 }, b: { x: 0.7, y: 0.78 } },
  line: { a: { x: 0.25, y: 0.45 }, b: { x: 0.75, y: 0.45 } },
};

/** The category of a photo decides which target is offered first. */
const TARGET_BY_CATEGORY: Partial<Record<NonNullable<PhotoRecord["category"]>, MeasureKey>> = {
  passage: "narrowest_passage_width_cm",
  scaffolding_area: "scaffolding_clearance_cm",
  hp_outdoor_location: "hp_wall_clearance_cm",
  wall_penetration_outside: "pipe_run_length_m",
  wall_penetration_inside: "pipe_run_length_m",
  meter_cabinet: "cable_run_length_m",
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Measures a distance in one photo. The photo must show an object of known length (amber line); the distance
 * (green line) follows from the ratio of the two. The lines start where the AI found them and can be dragged.
 * Nothing is saved until the consultant presses Save, so every saved value has been looked at by a person.
 */
export function MeasureTool({
  visitId,
  photoId,
  photo,
  existing,
  initialKey,
  onClose,
  onSaved,
}: {
  visitId: string;
  photoId: string;
  photo: PhotoRecord | undefined;
  /** An earlier measurement in this photo, to adjust. */
  existing?: Measurement;
  /** The value to measure, when the tool was opened from a checklist item. It also keeps the AI's guess from changing it. */
  initialKey?: MeasureKey;
  onClose: () => void;
  onSaved: (result: SaveMeasurementResult) => void;
}) {
  const earlier = existing?.source.method === "photo_reference" && existing.source.reference && existing.source.line ? existing.source : null;
  const [key, setKey] = useState<MeasureKey>(existing?.key ?? initialKey ?? TARGET_BY_CATEGORY[photo?.category ?? "other"] ?? "narrowest_passage_width_cm");
  const [kind, setKind] = useState<ReferenceKind>((earlier?.reference?.kind as ReferenceKind | undefined) ?? "folding_rule");
  const [customCm, setCustomCm] = useState(earlier?.reference && earlier.reference.kind === "custom" ? String(earlier.reference.lengthCm) : "");
  const [lines, setLines] = useState<Lines>(earlier ? { reference: earlier.reference!.line, line: earlier.line! } : DEFAULT_LINES);
  const [placedBy, setPlacedBy] = useState<"ai" | "human">("human");
  const [finding, setFinding] = useState(!earlier);
  const [note, setNote] = useState<string | null>(null);
  const [found, setFound] = useState<{ reference: boolean; line: boolean } | null>(null);
  const [aspect, setAspect] = useState<number | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [dragging, setDragging] = useState<Handle | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const src = photoUrl(visitId, photoId, 1600);

  // Ask once where the reference and the distance are. Lines the consultant has already moved are kept.
  useEffect(() => {
    if (earlier) return;
    let cancelled = false;
    void proposeMeasurement(visitId, photoId)
      .then((proposal) => {
        if (cancelled || touched.current) return;
        setFound(proposal.fromModel ? { reference: proposal.reference !== null, line: proposal.line !== null } : null);
        setNote(proposal.note || null);
        if (!initialKey && proposal.key && MEASURE_TARGETS[proposal.key].fromPhoto) setKey(proposal.key);
        if (proposal.reference) setKind(proposal.reference.kind);
        setLines((current) => ({ reference: proposal.reference?.line ?? current.reference, line: proposal.line ?? current.line }));
        if (proposal.reference && proposal.line) setPlacedBy("ai");
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setFinding(false));
    return () => {
      cancelled = true;
    };
  }, [visitId, photoId, earlier]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  // The photo is fitted into the free space by hand, so the overlay sits exactly on it.
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element || !aspect) return;
    const fit = () => {
      // The free space inside the padding. Measured with the padding, the photo is wider than its column on a wide
      // screen, the column grows to hold it, and the photo grows again until the panel is pushed off the screen.
      const style = getComputedStyle(element);
      const width = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      if (width <= 0 || height <= 0) return;
      const fitted = width / height > aspect ? { width: height * aspect, height } : { width, height: width / aspect };
      setBox({ width: Math.floor(fitted.width), height: Math.floor(fitted.height) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [aspect]);

  const lengthCm = REFERENCE_OBJECTS[kind].lengthCm ?? Number(customCm.replace(",", "."));
  const result = useMemo(
    () => (aspect && lengthCm > 0 ? measureFromPhoto({ reference: { kind, lengthCm, line: lines.reference }, line: lines.line, aspect, placedBy }) : null),
    [aspect, kind, lengthCm, lines, placedBy],
  );
  const value = result ? lengthFactValue(key, result.valueCm) : null;
  const points: Record<Handle, PhotoPoint> = { refA: lines.reference.a, refB: lines.reference.b, lineA: lines.line.a, lineB: lines.line.b };

  const move = (handle: Handle, event: ReactPointerEvent) => {
    const rect = frame.current?.getBoundingClientRect();
    if (!rect) return;
    const point = { x: clamp01((event.clientX - rect.left) / rect.width), y: clamp01((event.clientY - rect.top) / rect.height) };
    touched.current = true;
    setPlacedBy("human");
    setLines((current) =>
      handle === "refA" ? { ...current, reference: { ...current.reference, a: point } }
      : handle === "refB" ? { ...current, reference: { ...current.reference, b: point } }
      : handle === "lineA" ? { ...current, line: { ...current.line, a: point } }
      : { ...current, line: { ...current.line, b: point } },
    );
  };

  const save = async () => {
    if (!result) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await saveMeasurement(visitId, { method: "photo_reference", key, photoId, reference: { kind, lengthCm, line: lines.reference }, line: lines.line, placedBy }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The measurement could not be saved.");
      setSaving(false);
    }
  };

  const active = dragging ? points[dragging] : null;
  const loupeOnRight = active ? active.x < 0.5 : false;
  const hint = (MEASURE_TARGETS[key] as MeasureTarget).hint;
  const status = finding
    ? "Looking for something of known size in the photo"
    : found?.reference && found.line
      ? "Found both. Check the two lines and drag the ends where they are off."
      : found?.reference
        ? "Found the reference. Drag the green line onto the distance."
        : found
          ? "No object of known size found. Drag the amber line onto one, or retake the photo with a folding rule in it."
          : null;

  return (
    <div className="sheet-fade fixed inset-0 z-50 flex flex-col bg-ink text-white md:flex-row" role="dialog" aria-modal="true" aria-label="Measure in this photo">
      {/* min-w-0: beside the panel on a wide screen, this column may never grow wider than the space it is given. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-3 py-2">
          <p className="flex items-center gap-2 px-1 text-sm font-medium">
            <Icon name="ruler" /> Measure in this photo
          </p>
          <button type="button" onClick={onClose} className="rounded-full p-2 hover:bg-white/10" aria-label="Close">
            <Icon name="x" className="size-6" />
          </button>
        </div>
        <div ref={stage} className="relative flex min-h-0 flex-1 touch-none select-none items-center justify-center px-2 pb-2">
          <div ref={frame} className="relative" style={box ? { width: box.width, height: box.height } : { visibility: "hidden" }}>
            <img
              src={src}
              alt={photo?.caption ?? "Photo"}
              draggable={false}
              onLoad={(event) => setAspect(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
              className="block size-full rounded-lg"
            />
            <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
              {(
                [
                  [lines.reference, REFERENCE_COLOUR],
                  [lines.line, LINE_COLOUR],
                ] as const
              ).map(([line, colour]) => (
                <g key={colour}>
                  <line x1={line.a.x * 1000} y1={line.a.y * 1000} x2={line.b.x * 1000} y2={line.b.y * 1000} stroke="#000" strokeOpacity="0.55" strokeWidth="6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  <line x1={line.a.x * 1000} y1={line.a.y * 1000} x2={line.b.x * 1000} y2={line.b.y * 1000} stroke={colour} strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </g>
              ))}
            </svg>
            {(Object.keys(points) as Handle[]).map((handle) => {
              const isReference = handle.startsWith("ref");
              return (
                <button
                  key={handle}
                  type="button"
                  aria-label={`${isReference ? "Reference" : "Distance"} ${handle.endsWith("A") ? "start" : "end"}`}
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setDragging(handle);
                    move(handle, event);
                  }}
                  onPointerMove={(event) => dragging === handle && move(handle, event)}
                  onPointerUp={() => setDragging(null)}
                  onPointerCancel={() => setDragging(null)}
                  className="absolute flex size-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
                  style={{ left: `${points[handle].x * 100}%`, top: `${points[handle].y * 100}%` }}
                >
                  <span className={`block rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.6)] ${dragging === handle ? "size-3 bg-transparent" : "size-4"}`} style={dragging === handle ? undefined : { backgroundColor: isReference ? REFERENCE_COLOUR : LINE_COLOUR }} />
                </button>
              );
            })}
            {/* While a point is dragged the finger covers it, so a magnified copy shows in a corner. */}
            {active && box && (
              <div
                className={`pointer-events-none absolute top-2 overflow-hidden rounded-full border-2 border-white shadow-xl ${loupeOnRight ? "right-2" : "left-2"}`}
                style={{
                  width: LOUPE_PX,
                  height: LOUPE_PX,
                  backgroundImage: `url(${src})`,
                  backgroundRepeat: "no-repeat",
                  backgroundSize: `${box.width * LOUPE_ZOOM}px ${box.height * LOUPE_ZOOM}px`,
                  backgroundPosition: `${LOUPE_PX / 2 - active.x * box.width * LOUPE_ZOOM}px ${LOUPE_PX / 2 - active.y * box.height * LOUPE_ZOOM}px`,
                }}
              >
                <span className="absolute left-1/2 top-0 h-full w-px bg-white/80" />
                <span className="absolute left-0 top-1/2 h-px w-full bg-white/80" />
              </div>
            )}
          </div>
          {!aspect && <Spinner className="absolute size-6 text-zinc-400" />}
        </div>
      </div>

      <div className="max-h-[52dvh] shrink-0 space-y-3 overflow-y-auto rounded-t-2xl bg-white px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-ink md:max-h-none md:w-[380px] md:rounded-none md:py-5">
        {status && (
          <p className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm ${finding || (found?.reference && found.line) ? "bg-zinc-100 text-zinc-700" : "bg-amber-50 text-amber-900"}`}>
            {finding ? <Spinner className="mt-0.5" /> : <Icon name="sparkle" className="mt-0.5" />}
            <span>
              {status}
              {!finding && note && <span className="mt-0.5 block text-zinc-500">{note}</span>}
            </span>
          </p>
        )}

        <label className="block">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: LINE_COLOUR }} /> Green line: what you measure
          </span>
          <select value={key} onChange={(event) => setKey(event.target.value as MeasureKey)} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base">
            {PHOTO_MEASURE_KEYS.map((option) => (
              <option key={option} value={option}>
                {MEASURE_TARGETS[option].label}
              </option>
            ))}
          </select>
          {hint && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
        </label>

        <label className="block">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: REFERENCE_COLOUR }} /> Amber line: the known length
          </span>
          <div className="mt-1 flex gap-2">
            <select value={kind} onChange={(event) => setKind(event.target.value as ReferenceKind)} className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base">
              {REFERENCE_KINDS.map((option) => (
                <option key={option} value={option}>
                  {REFERENCE_OBJECTS[option].label}
                  {REFERENCE_OBJECTS[option].lengthCm ? ` (${REFERENCE_OBJECTS[option].lengthCm} cm)` : ""}
                </option>
              ))}
            </select>
            {kind === "custom" && (
              <input value={customCm} onChange={(event) => setCustomCm(event.target.value)} inputMode="decimal" placeholder="cm" aria-label="Length in cm" className="w-24 rounded-lg border border-zinc-300 px-3 py-2.5 text-base" />
            )}
          </div>
          <span className="mt-1 block text-xs text-zinc-500">Mark {REFERENCE_OBJECTS[kind].mark}. It must lie flat in the same plane as the distance, at about the same depth.</span>
        </label>

        <div className="rounded-xl bg-zinc-50 p-3 ring-1 ring-inset ring-zinc-200">
          {result && value ? (
            <>
              <p className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-2xl font-semibold tabular-nums">{measureValueText(key, value)}</span>
                <span className="text-sm text-zinc-500">{toleranceText(key, value, result.tolerance)}</span>
              </p>
              <p className={`mt-1 flex items-start gap-1.5 text-sm ${result.confidence >= 0.7 ? "text-emerald-700" : "text-amber-700"}`}>
                <Icon name={result.confidence >= 0.7 ? "check" : "alert"} className="mt-0.5" />
                {result.confidence >= 0.7
                  ? `${percent(result.confidence)} sure. Good enough to fill the checklist.`
                  : `${percent(result.confidence)} sure. It is saved as "needs a look". A longer reference, closer to the distance, makes it more exact.`}
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-500">{kind === "custom" && !(lengthCm > 0) ? "Enter the length of the reference in cm." : "Drag both lines to get a value."}</p>
          )}
        </div>

        {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
        <button type="button" onClick={() => void save()} disabled={!result || saving || finding} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-white disabled:opacity-40">
          {saving ? <Spinner /> : <Icon name="check" />} Save to the checklist
        </button>
      </div>
    </div>
  );
}
