import { FACT_KEYS, MEASURE_TARGETS, formatAddress, measureUnit, type Measurement, type MeasureKey, type PhotoRecord, type RoofData, type SaveMeasurementResult, type VisitAddress } from "@onsite/shared";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { lookupRoof, saveMeasurement } from "../api";
import { Icon, Spinner } from "./Icon";
import { Sheet } from "./Sheet";
import { Thumb } from "./Thumb";

/** Photos where a distance is usually worth measuring come first in the picker. */
const MEASURE_FIRST: readonly NonNullable<PhotoRecord["category"]>[] = ["passage", "scaffolding_area", "hp_outdoor_location", "hp_indoor_location", "wall_penetration_outside", "wall_penetration_inside", "house_exterior", "meter_cabinet"];

/** What the consultant tapped next to a measurement field: which way, for which item, and which values it takes. */
export type MeasureAsk = {
  mode: "photo" | "type" | "location";
  /** The checklist item's title. */
  title: string;
  keys: MeasureKey[];
  /** The guided camera for a photo slot of the same section, when there is one. */
  camera?: string;
};

/**
 * The sheet behind the options next to a measurement field: pick a photo to measure in, type the value,
 * or look the roof up by location. Saved values fill the checklist through the normal pipeline.
 */
export function MeasureSheet({
  visitId,
  visitAddress,
  ask,
  photos,
  measurements,
  onMeasurePhoto,
  onSaved,
  onClose,
}: {
  visitId: string;
  /** The address picked when the visit was created. With it the roof is looked up without the phone's position. */
  visitAddress?: VisitAddress | null;
  ask: MeasureAsk;
  photos: PhotoRecord[];
  measurements: Measurement[];
  /** Opens the measuring tool on a photo for the first value the item takes. */
  onMeasurePhoto: (photoId: string, key: MeasureKey) => void;
  onSaved: (result: SaveMeasurementResult, message: string) => void;
  onClose: () => void;
}) {
  const rank = (photo: PhotoRecord) => {
    const index = photo.category ? MEASURE_FIRST.indexOf(photo.category) : -1;
    return index < 0 ? MEASURE_FIRST.length : index;
  };
  const pickable = photos.filter((photo) => photo.duplicateOfPhotoId === null).sort((a, b) => rank(a) - rank(b));
  const photoKey = ask.keys.find((key) => MEASURE_TARGETS[key].fromPhoto) ?? ask.keys[0]!;

  if (ask.mode === "photo") {
    return (
      <Sheet title="Measure in a photo" subtitle={ask.title} onClose={onClose}>
        <p className="rounded-xl bg-zinc-100 px-3 py-2.5 text-sm text-zinc-700">
          Lay an open folding rule flat against what you measure and photograph it straight on. Then pick the photo and check the two lines.
        </p>
        {ask.camera && (
          <Link to={ask.camera} className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-white">
            <Icon name="camera" /> Take a new photo
          </Link>
        )}
        {pickable.length > 0 ? (
          <>
            <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Or pick a photo of this visit</p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {pickable.map((photo) => (
                <Thumb key={photo.photoId} visitId={visitId} photoId={photo.photoId} photo={photo} onClick={() => onMeasurePhoto(photo.photoId, photoKey)} className="aspect-square w-full" />
              ))}
            </div>
          </>
        ) : (
          <p className="mt-3 text-sm text-zinc-500">This visit has no photos yet.</p>
        )}
      </Sheet>
    );
  }
  if (ask.mode === "location") {
    return (
      <Sheet title="Measure by location" subtitle="Roof pitch, direction, area and how many modules fit, from aerial data" onClose={onClose}>
        <RoofLookup visitId={visitId} visitAddress={visitAddress ?? null} onSaved={(result) => onSaved(result, "Roof data saved. The checklist is being updated.")} />
      </Sheet>
    );
  }
  return (
    <Sheet title="Type the value" subtitle={ask.title} onClose={onClose}>
      <ManualEntry visitId={visitId} keys={ask.keys} measurements={measurements} onSaved={(result) => onSaved(result, "Saved. The checklist is being updated.")} />
    </Sheet>
  );
}

const ORIENTATION_TEXT = (value: string) => value.replaceAll("_", " ");

type RoofAsk = { latitude: number; longitude: number } | { address: string } | { visitAddress: true };

function RoofLookup({ visitId, visitAddress, onSaved }: { visitId: string; visitAddress: VisitAddress | null; onSaved: (result: SaveMeasurementResult) => void }) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState<null | "visit" | "position" | "address" | "save">(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ roof: RoofData; asked: RoofAsk } | null>(null);

  const look = async (asked: RoofAsk, how: "visit" | "position" | "address") => {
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

  // The visit already knows the house: the roof is looked up on opening, with nothing to type or tap.
  useEffect(() => {
    if (visitAddress) void look({ visitAddress: true }, "visit");
  }, []);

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
      {visitAddress && (
        <div className="rounded-xl bg-zinc-50 px-3 py-2.5">
          <p className="flex items-start gap-2 text-base text-ink">
            <Icon name="pin" className="mt-1 size-4 shrink-0 text-zinc-500" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold uppercase tracking-wide text-zinc-500">Address of the visit</span>
              <span className="block font-medium">{formatAddress(visitAddress)}</span>
              {!visitAddress.houseNumber && <span className="block text-sm text-amber-700">No house number, so check it is the right house.</span>}
            </span>
          </p>
          {busy === "visit" ? (
            <p className="mt-2 flex items-center gap-2 text-sm text-zinc-600">
              <Spinner /> Looking up the roof
            </p>
          ) : (
            !found && (
              <button type="button" onClick={() => void look({ visitAddress: true }, "visit")} disabled={busy !== null} className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">
                <Icon name="refresh" /> Try again
              </button>
            )
          )}
        </div>
      )}
      <button
        type="button"
        onClick={usePosition}
        disabled={busy !== null}
        className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-4 py-3 text-base font-semibold disabled:opacity-40 ${visitAddress ? "text-ink ring-1 ring-inset ring-zinc-300" : "bg-ink text-white"}`}
      >
        {busy === "position" ? <Spinner /> : <Icon name="pin" />} {visitAddress ? "Use my position at the house instead" : "Use my position at the house"}
      </button>
      {/* Only a visit created without an address is asked for one here. */}
      {!visitAddress && (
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
      )}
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
              Building {roof.distanceM} m from {"latitude" in found.asked ? "your position" : "the address"}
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

function ManualEntry({ visitId, keys, measurements, onSaved }: { visitId: string; keys: MeasureKey[]; measurements: Measurement[]; onSaved: (result: SaveMeasurementResult) => void }) {
  const earlier = (key: MeasureKey) => measurements.find((entry) => entry.key === key)?.value ?? "";
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(keys.map((key) => [key, earlier(key)])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = keys.filter((key) => (values[key] ?? "").trim() !== "" && (values[key] ?? "").trim() !== earlier(key));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      let last: SaveMeasurementResult | null = null;
      for (const key of changed) last = await saveMeasurement(visitId, { method: "manual", key, value: values[key]!.trim() });
      if (last) onSaved(last);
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
        if (changed.length > 0) void save();
      }}
    >
      {keys.map((key, index) => {
        const spec = FACT_KEYS[key];
        const options = "values" in spec ? spec.values : null;
        const unit = measureUnit(key) === "m2" ? "m²" : measureUnit(key);
        const set = (value: string) => setValues((current) => ({ ...current, [key]: value }));
        return (
          <label key={key} className="block">
            <span className="text-sm font-medium text-zinc-700">
              {MEASURE_TARGETS[key].label}
              {unit ? ` in ${unit}` : ""}
            </span>
            {options ? (
              <select value={values[key] ?? ""} onChange={(event) => set(event.target.value)} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base">
                <option value="">Choose</option>
                {options.map((option) => (
                  <option key={option} value={option}>
                    {ORIENTATION_TEXT(option)}
                  </option>
                ))}
              </select>
            ) : (
              <input value={values[key] ?? ""} onChange={(event) => set(event.target.value)} inputMode="decimal" autoFocus={index === 0} className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2.5 text-base" />
            )}
          </label>
        );
      })}
      <p className="text-sm text-zinc-500">A typed value replaces an earlier measurement of the same thing.</p>
      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p>}
      <button type="submit" disabled={busy || changed.length === 0} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-ink px-4 py-3 text-base font-semibold text-white disabled:opacity-40">
        {busy ? <Spinner /> : <Icon name="check" />} Save to the checklist
      </button>
    </form>
  );
}
