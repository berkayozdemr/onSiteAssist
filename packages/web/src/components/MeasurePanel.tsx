import {
  FACT_KEYS,
  MEASURE_KEYS,
  MEASURE_TARGETS,
  measureUnit,
  type Measurement,
  type MeasureKey,
  type PhotoRecord,
  type RoofData,
  type SaveMeasurementResult,
} from "@onsite/shared";
import { useState } from "react";
import { lookupRoof, saveMeasurement } from "../api";
import { percent } from "../lib/format";
import { Icon, Spinner, type IconName } from "./Icon";
import { Sheet } from "./Sheet";
import { Thumb } from "./Thumb";

const METHOD: Record<Measurement["method"], { label: string; icon: IconName }> = {
  photo_reference: { label: "Photo", icon: "image" },
  roof_data: { label: "Roof data", icon: "pin" },
  manual: { label: "Typed in", icon: "user" },
};

/** Photos where a distance is usually worth measuring come first in the picker. */
const MEASURE_FIRST: readonly NonNullable<PhotoRecord["category"]>[] = ["passage", "scaffolding_area", "hp_outdoor_location", "hp_indoor_location", "wall_penetration_outside", "wall_penetration_inside", "house_exterior", "meter_cabinet"];

type Mode = null | "photo" | "roof" | "manual";

/**
 * The measurements of a visit, and the three ways to add one: mark a distance in a photo, look up the roof
 * from aerial data, or type a value in. Saved measurements fill the checklist through the normal pipeline.
 */
export function MeasurePanel({
  visitId,
  measurements,
  photos,
  onMeasurePhoto,
  onSaved,
}: {
  visitId: string;
  measurements: Measurement[];
  photos: PhotoRecord[];
  /** Opens the measuring tool on a photo, optionally to adjust an earlier measurement. */
  onMeasurePhoto: (photoId: string, existing?: Measurement) => void;
  onSaved: (result: SaveMeasurementResult, message: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(null);
  const rank = (photo: PhotoRecord) => {
    const index = photo.category ? MEASURE_FIRST.indexOf(photo.category) : -1;
    return index < 0 ? MEASURE_FIRST.length : index;
  };
  const pickable = photos.filter((photo) => photo.duplicateOfPhotoId === null).sort((a, b) => rank(a) - rank(b));

  return (
    <section aria-labelledby="measure-title" className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-sm">
      <h2 id="measure-title" className="flex items-center gap-2 font-semibold text-ink">
        <Icon name="ruler" /> Measurements
        {measurements.length > 0 && <span className="rounded-full bg-zinc-200 px-1.5 text-xs text-zinc-700">{measurements.length}</span>}
      </h2>
      <p className="mt-0.5 text-sm text-zinc-500">Take distances from a photo and the roof from aerial data, without a second trip.</p>

      {measurements.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-100 rounded-xl ring-1 ring-inset ring-zinc-200">
          {measurements.map((measurement) => {
            const photoId = measurement.source.photoId;
            const sure = measurement.confidence >= 0.7;
            return (
              <li key={measurement.factId} className="flex items-center gap-3 px-3 py-2.5">
                {photoId ? (
                  <Thumb visitId={visitId} photoId={photoId} onClick={() => onMeasurePhoto(photoId, measurement)} className="size-11" />
                ) : (
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-500">
                    <Icon name={METHOD[measurement.method].icon} className="size-5" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-zinc-600">{measurement.label}</p>
                  <p className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="font-semibold tabular-nums text-ink">{measurement.text}</span>
                    {measurement.toleranceText && <span className="text-xs text-zinc-500">{measurement.toleranceText}</span>}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-xs text-zinc-500">{METHOD[measurement.method].label}</p>
                  <p className={`text-xs font-medium tabular-nums ${sure ? "text-emerald-700" : "text-amber-700"}`} title={measurement.how}>
                    {measurement.method === "manual" ? "Set by you" : `${percent(measurement.confidence)} sure`}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => setMode("photo")} disabled={pickable.length === 0} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
          <Icon name="ruler" /> Measure in a photo
        </button>
        <button type="button" onClick={() => setMode("roof")} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-ink ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50">
          <Icon name="pin" /> Roof from aerial data
        </button>
        <button type="button" onClick={() => setMode("manual")} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-ink ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50">
          <Icon name="pencil" /> Type a value
        </button>
      </div>
      {pickable.length === 0 && <p className="mt-2 text-xs text-zinc-500">Upload a photo first to measure in it.</p>}

      {mode === "photo" && (
        <Sheet title="Measure in a photo" subtitle="Pick a photo that shows a folding rule or another object of known size" onClose={() => setMode(null)}>
          <div className="grid grid-cols-3 gap-2">
            {pickable.map((photo) => (
              <Thumb
                key={photo.photoId}
                visitId={visitId}
                photoId={photo.photoId}
                photo={photo}
                onClick={() => {
                  setMode(null);
                  onMeasurePhoto(photo.photoId);
                }}
                className="aspect-square w-full"
              />
            ))}
          </div>
          <p className="mt-4 rounded-xl bg-zinc-100 px-3 py-2.5 text-sm text-zinc-700">
            For a good result, lay an open folding rule flat against what you measure (across the doorway, along the wall) and photograph it straight on.
          </p>
        </Sheet>
      )}
      {mode === "roof" && (
        <Sheet title="Roof from aerial data" subtitle="Area, pitch, direction and how many modules fit" onClose={() => setMode(null)}>
          <RoofLookup
            visitId={visitId}
            onSaved={(result) => {
              setMode(null);
              onSaved(result, "Roof data saved. The checklist is being updated.");
            }}
          />
        </Sheet>
      )}
      {mode === "manual" && (
        <Sheet title="Type a value" subtitle="For something you measured with a tape or a laser" onClose={() => setMode(null)}>
          <ManualEntry
            visitId={visitId}
            onSaved={(result) => {
              setMode(null);
              onSaved(result, "Saved. The checklist is being updated.");
            }}
          />
        </Sheet>
      )}
    </section>
  );
}

const ORIENTATION_TEXT = (value: string) => value.replaceAll("_", " ");

function RoofLookup({ visitId, onSaved }: { visitId: string; onSaved: (result: SaveMeasurementResult) => void }) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState<null | "position" | "address" | "save">(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ roof: RoofData; asked: { latitude: number; longitude: number } | { address: string } } | null>(null);

  const look = async (asked: { latitude: number; longitude: number } | { address: string }, how: "position" | "address") => {
    setBusy(how);
    setError(null);
    try {
      const { roof } = await lookupRoof(visitId, asked);
      setFound({ roof, asked });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The roof data could not be loaded.");
    }
    setBusy(null);
  };

  const usePosition = () => {
    if (!("geolocation" in navigator)) return setError("This device does not share its position. Type the address instead.");
    setBusy("position");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => void look({ latitude: position.coords.latitude, longitude: position.coords.longitude }, "position"),
      () => {
        setBusy(null);
        setError("The position could not be read. Allow location access, or type the address.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  };

  const save = async () => {
    if (!found) return;
    setBusy("save");
    setError(null);
    try {
      // The same question again, now with save. The server remembers the answer for a few minutes, so it is the roof shown here.
      const { saved } = await lookupRoof(visitId, { ...found.asked, save: true });
      if (saved) onSaved(saved);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The roof data could not be saved.");
    }
    setBusy(null);
  };

  const roof = found?.roof;
  const rows: [string, string | null][] = roof
    ? [
        ["Usable for PV", roof.usableAreaM2 !== null ? `${Math.round(roof.usableAreaM2)} m²` : null],
        ["Whole roof", roof.roofAreaM2 !== null ? `${Math.round(roof.roofAreaM2)} m²` : null],
        ["Modules that fit", roof.maxModules !== null ? `${roof.maxModules}${roof.maxKwp !== null ? ` (${roof.maxKwp} kWp)` : ""}` : null],
        ["Main face", roof.pitchDeg !== null && roof.orientation ? `${roof.pitchDeg}°, ${ORIENTATION_TEXT(roof.orientation)}` : null],
      ]
    : [];

  return (
    <div className="space-y-4">
      <button type="button" onClick={usePosition} disabled={busy !== null} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-white disabled:opacity-40">
        {busy === "position" ? <Spinner /> : <Icon name="pin" />} Use my position at the house
      </button>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (address.trim().length >= 3) void look({ address: address.trim() }, "address");
        }}
      >
        <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Or the address: street, number, town" aria-label="Address" className="min-w-0 flex-1 rounded-lg border border-zinc-300 px-3 py-2.5 text-base" />
        <button type="submit" disabled={busy !== null || address.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold text-ink ring-1 ring-inset ring-zinc-300 disabled:opacity-40">
          {busy === "address" ? <Spinner /> : "Search"}
        </button>
      </form>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}

      {roof && (
        <div className="space-y-3">
          <dl className="divide-y divide-zinc-100 rounded-xl ring-1 ring-inset ring-zinc-200">
            {rows.map(([label, text]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <dt className="text-sm text-zinc-600">{label}</dt>
                <dd className="font-semibold tabular-nums text-ink">{text ?? "not known"}</dd>
              </div>
            ))}
          </dl>
          {roof.faces.length > 0 && (
            <p className="text-sm text-zinc-600">
              Roof faces: {roof.faces.slice(0, 6).map((face) => `${Math.round(face.areaM2)} m² ${ORIENTATION_TEXT(face.orientation)}${face.orientation === "flat" ? "" : ` at ${face.pitchDeg}°`}`).join(" · ")}
            </p>
          )}
          <p className={`flex items-start gap-1.5 text-sm ${roof.distanceM > 30 ? "text-amber-700" : "text-zinc-600"}`}>
            <Icon name={roof.distanceM > 30 ? "alert" : "info"} className="mt-0.5" />
            <span>
              Building {roof.distanceM} m from {"address" in found.asked ? "the address" : "your position"}
              {roof.imageryYear ? `, imagery from ${roof.imageryYear}` : ""}
              {roof.imageryQuality ? `, quality ${roof.imageryQuality.toLowerCase()}` : ""}.{" "}
              <a href={roof.mapUrl} target="_blank" rel="noreferrer" className="font-medium text-ink underline underline-offset-2">
                Check it is the right house
              </a>
            </span>
          </p>
          <button type="button" onClick={() => void save()} disabled={busy !== null} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-white disabled:opacity-40">
            {busy === "save" ? <Spinner /> : <Icon name="check" />} Save to the checklist
          </button>
        </div>
      )}
    </div>
  );
}

function ManualEntry({ visitId, onSaved }: { visitId: string; onSaved: (result: SaveMeasurementResult) => void }) {
  const [key, setKey] = useState<MeasureKey>("narrowest_passage_width_cm");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const spec = FACT_KEYS[key];
  const options = "values" in spec ? spec.values : null;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await saveMeasurement(visitId, { method: "manual", key, value }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The value could not be saved.");
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) void save();
      }}
    >
      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">What</span>
        <select
          value={key}
          onChange={(event) => {
            setKey(event.target.value as MeasureKey);
            setValue("");
          }}
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base"
        >
          {MEASURE_KEYS.map((option) => (
            <option key={option} value={option}>
              {MEASURE_TARGETS[option].label}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Value{measureUnit(key) ? ` in ${measureUnit(key) === "m2" ? "m²" : measureUnit(key)}` : ""}</span>
        {options ? (
          <select value={value} onChange={(event) => setValue(event.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base">
            <option value="">Choose</option>
            {options.map((option) => (
              <option key={option} value={option}>
                {ORIENTATION_TEXT(option)}
              </option>
            ))}
          </select>
        ) : (
          <input value={value} onChange={(event) => setValue(event.target.value)} inputMode="decimal" autoFocus className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-base" />
        )}
      </label>
      <p className="text-sm text-zinc-500">A typed value replaces an earlier measurement of the same thing and counts as measured by you.</p>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <button type="submit" disabled={busy || !value.trim()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-white disabled:opacity-40">
        {busy ? <Spinner /> : <Icon name="check" />} Save to the checklist
      </button>
    </form>
  );
}
