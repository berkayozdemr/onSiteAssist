/**
 * Turns measurements into facts and brings them into the checklist.
 *
 * A measurement is a fact with source type "measurement". A new measurement of the same thing replaces the
 * earlier one (`supersedes`), so the consultant can simply measure again. Facts from photos and from the
 * conversation stay as they are: when they disagree with a measurement, step 6 shows the conflict.
 */
import {
  FACT_KEYS,
  MEASURE_TARGETS,
  REFERENCE_OBJECTS,
  SAMPLE_VISIT_ID,
  confidenceFromTolerance,
  isValidFactValue,
  lengthFactValue,
  measureFromPhoto,
  measureUnit,
  newId,
  toMeasurement,
  type Fact,
  type Measurement,
  type MeasurementFactSource,
  type MeasureKey,
  type RoofData,
  type SaveMeasurementBody,
  type SaveMeasurementResult,
} from "@onsite/shared";
import type { Config } from "../config";
import { HttpError, NotImplementedError } from "../errors";
import { log } from "../log";
import type { Partners } from "../partners";
import { currentFacts } from "../pipeline/evidence";
import { RunInProgressError, startRun } from "../pipeline/run";

type Deps = { config: Config; partners: Partners };
export type MeasurementDraft = { key: MeasureKey; value: string; confidence: number; source: MeasurementFactSource };

/** Upper limits per unit. A value above is a typo or a wrong reference, never a house. */
const MAX_VALUE: Record<string, number> = { cm: 2000, m: 500, m2: 5000, degrees: 90, modules: 2000, kWp: 800 };

/** The current measurements of a visit, newest first. */
export function measurementsOf(facts: readonly Fact[]): Measurement[] {
  return currentFacts(facts)
    .flatMap((fact) => toMeasurement(fact) ?? [])
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** A value the consultant typed, as a fact value. "82,5" becomes "82.5". Throws HttpError 400 when it cannot be one. */
export function manualValue(key: MeasureKey, typed: string): string {
  const spec = FACT_KEYS[key];
  const value = spec.kind === "number" ? typed.trim().replace(",", ".") : typed.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!isValidFactValue(key, value)) throw new HttpError(400, spec.kind === "number" ? `Enter a number in ${measureUnit(key)}.` : "Pick one of the listed directions.");
  if (spec.kind === "number") checkRange(key, Number(value));
  return spec.kind === "number" ? String(Number(value)) : value;
}

function checkRange(key: MeasureKey, value: number): void {
  const max = MAX_VALUE[measureUnit(key)] ?? Number.POSITIVE_INFINITY;
  if (!(value > 0) || value > max) throw new HttpError(400, `${MEASURE_TARGETS[key].label}: ${value} ${measureUnit(key)} is not a plausible value.`);
}

/** The draft for a body of POST /measurements. `aspect` is the photo's width divided by its height. */
export function draftFromBody(body: SaveMeasurementBody, aspect: number): MeasurementDraft {
  if (body.method === "manual") {
    return { key: body.key, value: manualValue(body.key, body.value), confidence: 1, source: { type: "measurement", method: "manual", tolerance: null } };
  }
  if (!MEASURE_TARGETS[body.key].fromPhoto) throw new HttpError(400, `${MEASURE_TARGETS[body.key].label} cannot be measured in a photo.`);
  const known = REFERENCE_OBJECTS[body.reference.kind];
  // Only "custom" takes its length from the consultant. For the others the known length is used.
  const lengthCm = known.lengthCm ?? body.reference.lengthCm;
  const result = measureFromPhoto({ reference: { kind: body.reference.kind, lengthCm, line: body.reference.line }, line: body.line, aspect, placedBy: body.placedBy });
  if (!result) throw new HttpError(400, "One of the two lines is too short to measure with.");
  const value = lengthFactValue(body.key, result.valueCm);
  checkRange(body.key, Number(value));
  return {
    key: body.key,
    value,
    confidence: result.confidence,
    source: {
      type: "measurement",
      method: "photo_reference",
      tolerance: Math.round(result.tolerance * 1000) / 1000,
      photoId: body.photoId,
      reference: { kind: body.reference.kind, label: known.label, lengthCm, line: body.reference.line },
      line: body.line,
      placedBy: body.placedBy,
    },
  };
}

/** How exact aerial roof data is, by imagery quality. Unknown quality is treated as the coarsest. */
const ROOF_TOLERANCE: Record<string, number> = { HIGH: 0.06, MEDIUM: 0.1, LOW: 0.16, BASE: 0.2 };
/** Further away than this, the building found may be the neighbour's, so the values need a look. */
const ROOF_SURE_WITHIN_M = 30;

/** The drafts for everything the roof data knows. Values that are missing are left out. */
export function draftsFromRoof(roof: RoofData): MeasurementDraft[] {
  const tolerance = ROOF_TOLERANCE[roof.imageryQuality ?? ""] ?? 0.2;
  const confidence = Math.min(confidenceFromTolerance(tolerance), roof.distanceM > ROOF_SURE_WITHIN_M ? 0.6 : 1);
  const faces = roof.faces.length;
  const note = [
    roof.imageryYear ? `Aerial imagery from ${roof.imageryYear}` : "Aerial imagery",
    roof.imageryQuality ? `quality ${roof.imageryQuality.toLowerCase()}` : null,
    `${faces} roof ${faces === 1 ? "face" : "faces"}`,
    roof.distanceM > ROOF_SURE_WITHIN_M ? `building ${roof.distanceM} m from the given position, check that it is the right one` : null,
  ]
    .filter(Boolean)
    .join(", ");
  const source = (extra?: string): MeasurementFactSource => ({ type: "measurement", method: "roof_data", tolerance, url: roof.mapUrl, note: `${note}${extra ? `, ${extra}` : ""}.` });
  const modules = roof.moduleWatts ? `counted with ${roof.moduleWatts} W modules` : undefined;

  const drafts: (MeasurementDraft | null)[] = [
    roof.roofAreaM2 !== null ? { key: "roof_area_m2", value: String(Math.round(roof.roofAreaM2)), confidence, source: source() } : null,
    roof.usableAreaM2 !== null ? { key: "roof_usable_area_m2", value: String(Math.round(roof.usableAreaM2)), confidence, source: source() } : null,
    roof.maxModules !== null ? { key: "pv_max_modules", value: String(roof.maxModules), confidence, source: source(modules) } : null,
    roof.maxKwp !== null ? { key: "pv_max_kwp", value: String(roof.maxKwp), confidence, source: source(modules) } : null,
    roof.pitchDeg !== null && roof.orientation !== "flat" ? { key: "roof_pitch_deg", value: String(roof.pitchDeg), confidence, source: source("largest face that does not point north") } : null,
    roof.orientation !== null ? { key: "roof_orientation", value: roof.orientation, confidence, source: source() } : null,
  ];
  return drafts.filter((draft): draft is MeasurementDraft => draft !== null && isValidFactValue(draft.key, draft.value) && (FACT_KEYS[draft.key].kind !== "number" || Number(draft.value) > 0));
}

/** Stores the drafts as facts and starts the partial run that brings them into the checklist. */
export async function saveMeasurements(deps: Deps, visitId: string, drafts: MeasurementDraft[]): Promise<SaveMeasurementResult> {
  const { store } = deps.partners;
  if (drafts.length === 0) return { measurements: [], runId: null };
  const [existing, answers] = await Promise.all([store.listFacts(visitId), store.latestAnswers(visitId)]);
  const current = currentFacts(existing);
  const now = new Date().toISOString();

  const facts: Fact[] = drafts.map((draft) => ({
    factId: newId("f"),
    visitId,
    key: draft.key,
    value: draft.value,
    confidence: draft.confidence,
    source: draft.source,
    // Measuring the same thing again replaces the earlier measurement, whichever way it was taken.
    supersedes: current.findLast((fact) => fact.key === draft.key && fact.source.type === "measurement")?.factId ?? null,
    createdAt: now,
  }));
  await store.insert("facts", facts);
  log.info(`Stored ${facts.length} measurement(s)`, { event: "measurements_saved", visitId, keys: facts.map((fact) => fact.key), methods: [...new Set(drafts.map((draft) => draft.source.method))] });

  // Before the first run there is no checklist to update: the full run reads these facts with all the others.
  // The sample visit without a Gemini key has no real run to start.
  let runId: string | null = null;
  if (answers.length > 0 && !(visitId === SAMPLE_VISIT_ID && !deps.config.gemini.apiKey)) {
    try {
      runId = startRun(deps, { scope: "partial", visitId, trigger: { type: "new_facts", factIds: facts.map((fact) => fact.factId) } }).runId;
    } catch (error) {
      if (!(error instanceof RunInProgressError) && !(error instanceof NotImplementedError)) log.error("Could not start the run after a measurement", { event: "measure_run_failed", error });
    }
  }
  return { measurements: facts.flatMap((fact) => toMeasurement(fact) ?? []), runId };
}
