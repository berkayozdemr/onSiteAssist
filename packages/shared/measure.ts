/**
 * Measurements: distances taken from a photo, roof geometry from aerial data, and values typed in on site.
 *
 * A measurement is a fact with source type "measurement" (see MeasurementFactSourceSchema in schemas.ts), so it
 * fills checklist items, feeds risk flags and shows as evidence like every other fact. This file holds what
 * the measuring tool and its routes share: what can be measured, the reference objects, the arithmetic and
 * the request and reply shapes.
 *
 *   POST /api/visits/:id/photos/:photoId/measure   MeasureProposalBody in, MeasureProposal out (nothing is stored)
 *   POST /api/visits/:id/measurements              SaveMeasurementBody in, SaveMeasurementResult out
 *   POST /api/visits/:id/roof-data                 RoofLookupBody in, RoofLookupResult out
 *
 * How a distance is taken from a photo: the photo shows an object of known length (a folding rule, a sheet of
 * A4 paper) in the same plane as the distance. Both are marked with a line. The distance is the reference
 * length times the ratio of the two lines. This is only right when both lie in one plane that faces the
 * camera, so the result carries a tolerance, and the tolerance sets the confidence.
 */
import { z } from "zod";
import { FACT_KEYS, type FactKey } from "./factKeys";
import {
  ConfidenceSchema,
  FactIdSchema,
  FactKeySchema,
  MeasurementFactSourceSchema,
  MeasurementMethodSchema,
  PhotoIdSchema,
  PhotoLineSchema,
  RunIdSchema,
  TimestampSchema,
  type Fact,
  type MeasurementFactSource,
  type PhotoLine,
} from "./schemas";

// ---------------------------------------------------------------------------------------------------------
// What can be measured
// ---------------------------------------------------------------------------------------------------------

export type MeasureTarget = {
  /** Shown in the tool, for example "Narrowest passage, width". */
  label: string;
  /** True when the value is a distance that can be taken from a photo. */
  fromPhoto: boolean;
  /** True when the roof data lookup fills it. */
  fromRoofData: boolean;
  /** A hint for the consultant on what to mark. */
  hint?: string;
};

/** The fact keys the measuring tool can fill. Every one is a number, or the roof orientation. */
export const MEASURE_TARGETS = {
  narrowest_passage_width_cm: { label: "Narrowest passage, width", fromPhoto: true, fromRoofData: false, hint: "Mark the clear width of the door or passage, frame to frame." },
  lowest_passage_height_cm: { label: "Lowest passage, height", fromPhoto: true, fromRoofData: false, hint: "Mark the clear height, floor to the lowest point above." },
  scaffolding_clearance_cm: { label: "Scaffolding clearance", fromPhoto: true, fromRoofData: false, hint: "Mark the free width along the wall where the scaffolding stands." },
  hp_wall_clearance_cm: { label: "Free width for the outdoor unit", fromPhoto: true, fromRoofData: false, hint: "Mark the free width at the spot for the heat pump's outdoor unit." },
  hp_neighbour_distance_m: { label: "Outdoor unit to the neighbour", fromPhoto: true, fromRoofData: false, hint: "Mark from the outdoor unit's spot to the neighbouring building or fence." },
  cable_run_length_m: { label: "Cable run", fromPhoto: true, fromRoofData: false, hint: "Mark the cable route from the meter cabinet to the new device." },
  pipe_run_length_m: { label: "Pipe run", fromPhoto: true, fromRoofData: false, hint: "Mark the pipe route between the outdoor and the indoor unit." },
  roof_pitch_deg: { label: "Roof pitch", fromPhoto: false, fromRoofData: true },
  roof_orientation: { label: "Roof orientation", fromPhoto: false, fromRoofData: true },
  roof_area_m2: { label: "Roof area, whole roof", fromPhoto: false, fromRoofData: true },
  roof_usable_area_m2: { label: "Roof area usable for PV", fromPhoto: false, fromRoofData: true },
  pv_max_modules: { label: "Modules that fit", fromPhoto: false, fromRoofData: true },
  pv_max_kwp: { label: "Largest PV system that fits", fromPhoto: false, fromRoofData: true },
} as const satisfies Partial<Record<FactKey, MeasureTarget>>;

export type MeasureKey = keyof typeof MEASURE_TARGETS;
export const MEASURE_KEYS = Object.keys(MEASURE_TARGETS) as [MeasureKey, ...MeasureKey[]];
export const MeasureKeySchema = z.enum(MEASURE_KEYS);
export const PHOTO_MEASURE_KEYS = MEASURE_KEYS.filter((key) => MEASURE_TARGETS[key].fromPhoto);

export function isMeasureKey(key: string): key is MeasureKey {
  return key in MEASURE_TARGETS;
}

/**
 * Which measurements a checklist item takes, read from its title. Checklists differ per installer, so this
 * goes by words (English and German) and not by ids. Empty for an item that is not a measurement.
 * Wishes ("desired system size") are never a measurement.
 */
const ITEM_RULES: readonly { when: RegExp; keys: readonly MeasureKey[] }[] = [
  { when: /roof pitch|roof slope|dachneigung/, keys: ["roof_pitch_deg"] },
  { when: /roof (orientation|direction)|dachausrichtung/, keys: ["roof_orientation"] },
  { when: /usable roof|roof area usable|nutzbare dachfl/, keys: ["roof_usable_area_m2"] },
  { when: /roof area|roof size|dachfl[aä]che/, keys: ["roof_area_m2"] },
  { when: /(narrowest|lowest|dimensions).*passage|passage.*(width|height|dimensions)|durchgang/, keys: ["narrowest_passage_width_cm", "lowest_passage_height_cm"] },
  { when: /(how far|distance|abstand).*(neighbo|nachbar)/, keys: ["hp_neighbour_distance_m"] },
  { when: /scaffold.*(clearance|width|space)|ger[uü]st.*(breite|platz|abstand)/, keys: ["scaffolding_clearance_cm"] },
  { when: /cable (run|length|route)|kabel(weg|l[aä]nge)|leitungsl[aä]nge/, keys: ["cable_run_length_m"] },
  { when: /pipe (run|length|route)|rohr(weg|l[aä]nge)/, keys: ["pipe_run_length_m"] },
  { when: /(outdoor unit|au[sß]enger[aä]t).*(clearance|free width|space|platz|breite)/, keys: ["hp_wall_clearance_cm"] },
];

export function measureKeysForItem(title: string): MeasureKey[] {
  const text = title.toLowerCase();
  if (/desired|wish|wunsch|gew[uü]nscht/.test(text)) return [];
  const rule = ITEM_RULES.find((entry) => entry.when.test(text));
  return rule ? [...rule.keys] : [];
}

/** "cm", "m", "m2", "degrees", "kWp", "modules", or "" for the orientation. */
export function measureUnit(key: MeasureKey): string {
  const spec = FACT_KEYS[key];
  return "unit" in spec ? spec.unit : "";
}

// ---------------------------------------------------------------------------------------------------------
// Reference objects
// ---------------------------------------------------------------------------------------------------------

export type ReferenceObject = {
  label: string;
  /** Null for "custom": the consultant types the length. */
  lengthCm: number | null;
  /** How exactly the real object keeps this length, as a share (0.01 is one percent). */
  tolerance: number;
  /** What to mark, shown in the tool and given to the model. */
  mark: string;
};

/**
 * Objects of known length. The folding rule is the best one: every installer carries it, it is long, and it
 * can be laid right where the distance is. Door heights are standard but vary by a few centimetres.
 */
export const REFERENCE_OBJECTS = {
  folding_rule: { label: "Folding rule, fully open", lengthCm: 200, tolerance: 0.005, mark: "end to end of the open folding rule" },
  folding_rule_1m: { label: "Folding rule, half open (1 m)", lengthCm: 100, tolerance: 0.005, mark: "end to end of the half-open folding rule" },
  a4_long: { label: "A4 sheet, long edge", lengthCm: 29.7, tolerance: 0.005, mark: "the long edge of the A4 sheet" },
  bank_card: { label: "Bank card, long edge", lengthCm: 8.56, tolerance: 0.005, mark: "the long edge of the card" },
  door_leaf: { label: "Standard interior door, height", lengthCm: 198.5, tolerance: 0.03, mark: "bottom to top of the door leaf" },
  euro_pallet: { label: "Euro pallet, long side", lengthCm: 120, tolerance: 0.01, mark: "the long side of the pallet" },
  custom: { label: "Something else I know the length of", lengthCm: null, tolerance: 0.01, mark: "the object, end to end" },
} as const satisfies Record<string, ReferenceObject>;

export type ReferenceKind = keyof typeof REFERENCE_OBJECTS;
export const REFERENCE_KINDS = Object.keys(REFERENCE_OBJECTS) as [ReferenceKind, ...ReferenceKind[]];
export const ReferenceKindSchema = z.enum(REFERENCE_KINDS);

// ---------------------------------------------------------------------------------------------------------
// The arithmetic
// ---------------------------------------------------------------------------------------------------------

/** Length of a line as a share of the photo's diagonal. `aspect` is the photo's width divided by its height. */
export function lineLength(line: PhotoLine, aspect: number): number {
  const dx = (line.a.x - line.b.x) * aspect;
  const dy = line.a.y - line.b.y;
  return Math.hypot(dx, dy) / Math.hypot(aspect, 1);
}

/** How far off a marked point usually is, as a share of the diagonal. A person zooms in; the model does not. */
const PLACEMENT_ERROR = { human: 0.005, ai: 0.012 } as const;
/** Reference and distance are never perfectly in one plane facing the camera. This is the floor for that. */
const PLANE_ERROR = 0.04;
const MAX_TOLERANCE = 0.6;

export type PhotoMeasureInput = {
  reference: { kind: ReferenceKind; lengthCm: number; line: PhotoLine };
  line: PhotoLine;
  aspect: number;
  placedBy: "ai" | "human";
};
export type PhotoMeasureResult = { valueCm: number; tolerance: number; confidence: number };

/**
 * The marked distance in centimetres, with how far off it may be and the confidence that follows from it.
 * Returns null when a line has no length.
 *
 * The tolerance adds up, as independent errors: how exactly the two lines are placed (a short line in the
 * photo is hit less exactly), how exact the reference object is, and the plane error, which grows when the
 * distance is much longer than the reference because the scale then has to be carried further.
 */
export function measureFromPhoto(input: PhotoMeasureInput): PhotoMeasureResult | null {
  const referenceLength = lineLength(input.reference.line, input.aspect);
  const length = lineLength(input.line, input.aspect);
  if (referenceLength < 0.005 || length < 0.005 || !(input.reference.lengthCm > 0)) return null;

  const placement = PLACEMENT_ERROR[input.placedBy];
  const ratio = length / referenceLength;
  const plane = Math.min(0.25, PLANE_ERROR + 0.015 * Math.max(0, ratio - 1));
  const tolerance = Math.min(MAX_TOLERANCE, Math.hypot(placement / referenceLength, placement / length, REFERENCE_OBJECTS[input.reference.kind].tolerance, plane));
  return { valueCm: input.reference.lengthCm * ratio, tolerance, confidence: confidenceFromTolerance(tolerance) };
}

/** Plus or minus 4 percent is 0.9, 12 percent is 0.7 (the default line for "needs a look"), 20 percent is 0.5. */
export function confidenceFromTolerance(tolerance: number): number {
  return Math.round(Math.min(0.95, Math.max(0.2, 1 - 2.5 * tolerance)) * 100) / 100;
}

/** A length in centimetres as the fact value of `key`: whole centimetres, or metres with two decimals. */
export function lengthFactValue(key: MeasureKey, valueCm: number): string {
  if (measureUnit(key) === "m") {
    const metres = valueCm / 100;
    return String(Math.round(metres * (metres >= 10 ? 10 : 100)) / (metres >= 10 ? 10 : 100));
  }
  return String(Math.round(valueCm));
}

/** "82 cm", "4.35 m", "38 degrees", "south east". */
export function measureValueText(key: MeasureKey, value: string): string {
  const unit = measureUnit(key);
  if (!unit) return value.replaceAll("_", " ");
  return `${value} ${unit === "m2" ? "m²" : unit === "degrees" ? "°" : unit}`.replace(" °", "°");
}

/** "± 5 cm" for a value with a tolerance, or "" without one. */
export function toleranceText(key: MeasureKey, value: string, tolerance: number | null): string {
  const number = Number(value);
  if (tolerance === null || !Number.isFinite(number) || number === 0) return "";
  const delta = number * tolerance;
  const rounded = delta >= 10 ? Math.round(delta) : Math.round(delta * 10) / 10;
  return `± ${measureValueText(key, String(Math.max(rounded, measureUnit(key) === "cm" ? 1 : 0.1)))}`;
}

/** One sentence that says how a measurement was taken. Used as evidence text and in the prompt of step 5. */
export function measurementHow(source: MeasurementFactSource): string {
  const within = source.tolerance !== null ? `, within about ${Math.max(1, Math.round(source.tolerance * 100))} percent` : "";
  switch (source.method) {
    case "photo_reference":
      return `Measured in a photo against ${source.reference ? `${lowerFirst(source.reference.label)} (${source.reference.lengthCm} cm)` : "an object of known size"}${within}, checked by the consultant.`;
    case "roof_data":
      return `From aerial roof data for this building${within}.${source.note ? ` ${source.note}` : ""}`;
    case "manual":
      return "Entered by the consultant on site.";
  }
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

// ---------------------------------------------------------------------------------------------------------
// A measurement as the app shows it
// ---------------------------------------------------------------------------------------------------------

export const MeasurementSchema = z.object({
  factId: FactIdSchema,
  key: MeasureKeySchema,
  label: z.string(),
  /** The fact value: digits, or one of the orientation values. */
  value: z.string(),
  /** Value with its unit, ready to show. */
  text: z.string(),
  /** "± 5 cm", or "" when there is no tolerance. */
  toleranceText: z.string(),
  confidence: ConfidenceSchema,
  method: MeasurementMethodSchema,
  how: z.string(),
  source: MeasurementFactSourceSchema,
  createdAt: TimestampSchema,
});
export type Measurement = z.infer<typeof MeasurementSchema>;

/** The view of one measurement fact, or null when the fact is not a measurement. */
export function toMeasurement(fact: Fact): Measurement | null {
  if (fact.source.type !== "measurement" || !isMeasureKey(fact.key)) return null;
  return {
    factId: fact.factId,
    key: fact.key,
    label: MEASURE_TARGETS[fact.key].label,
    value: fact.value,
    text: measureValueText(fact.key, fact.value),
    toleranceText: toleranceText(fact.key, fact.value, fact.source.tolerance),
    confidence: fact.confidence,
    method: fact.source.method,
    how: measurementHow(fact.source),
    source: fact.source,
    createdAt: fact.createdAt,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------

export const MeasureProposalBodySchema = z.object({
  /** What the consultant wants to measure, when already chosen. */
  key: MeasureKeySchema.optional(),
});
export type MeasureProposalBody = z.infer<typeof MeasureProposalBodySchema>;

/** What the model found in the photo. Every part may be missing; the consultant can always place the lines by hand. */
export const MeasureProposalSchema = z.object({
  /** Width divided by height of the upright photo. */
  aspect: z.number().positive(),
  reference: z.object({ kind: ReferenceKindSchema, lengthCm: z.number().positive(), line: PhotoLineSchema }).nullable(),
  line: PhotoLineSchema.nullable(),
  /** The target that fits the photo best. */
  key: MeasureKeySchema.nullable(),
  /** One sentence for the consultant, for example "No object of known size is visible. Lay a folding rule next to the door." */
  note: z.string(),
  /** False when the model was not asked (no key configured) or failed. The tool then starts with default lines. */
  fromModel: z.boolean(),
});
export type MeasureProposal = z.infer<typeof MeasureProposalSchema>;

export const SaveMeasurementBodySchema = z.discriminatedUnion("method", [
  z.object({
    method: z.literal("photo_reference"),
    key: MeasureKeySchema,
    photoId: PhotoIdSchema,
    reference: z.object({ kind: ReferenceKindSchema, lengthCm: z.number().positive().max(100000), line: PhotoLineSchema }),
    line: PhotoLineSchema,
    placedBy: z.enum(["ai", "human"]),
  }),
  z.object({
    method: z.literal("manual"),
    key: MeasureKeySchema,
    /** A number in the unit of the key, or one of the orientation values. */
    value: z.string().trim().min(1).max(40),
  }),
]);
export type SaveMeasurementBody = z.infer<typeof SaveMeasurementBodySchema>;

export const SaveMeasurementResultSchema = z.object({
  measurements: z.array(MeasurementSchema),
  /** The partial run that brings the new values into the checklist. Null when it could not be started. */
  runId: RunIdSchema.nullable(),
});
export type SaveMeasurementResult = z.infer<typeof SaveMeasurementResultSchema>;

export const RoofOrientationSchema = z.enum(FACT_KEYS.roof_orientation.values);
export type RoofOrientation = z.infer<typeof RoofOrientationSchema>;

export const RoofLookupBodySchema = z.object({
  /** Where the consultant stands, from the phone. */
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  /** Or the address of the house. Used when no position is given. */
  address: z.string().trim().min(3).max(200).optional(),
  /** Or true: the position stored with the visit's address. Used when no position is given. */
  visitAddress: z.boolean().optional(),
  /** False (the default) only looks. True also stores the values as measurements. */
  save: z.boolean().optional(),
});
export type RoofLookupBody = z.infer<typeof RoofLookupBodySchema>;

export const RoofFaceSchema = z.object({
  areaM2: z.number(),
  pitchDeg: z.number(),
  /** Compass direction the face points to: 0 north, 90 east, 180 south, 270 west. */
  azimuthDeg: z.number(),
  orientation: RoofOrientationSchema,
});
export type RoofFace = z.infer<typeof RoofFaceSchema>;

/** What the aerial data says about one building. */
export const RoofDataSchema = z.object({
  /** Centre of the building the data is for. */
  latitude: z.number(),
  longitude: z.number(),
  /** Metres from the asked position to that centre. A large number means it may be the neighbour's house. */
  distanceM: z.number(),
  /** Opens the building on a map, so the consultant can check it is the right one. */
  mapUrl: z.url(),
  imageryYear: z.number().int().nullable(),
  imageryQuality: z.string().nullable(),
  roofAreaM2: z.number().nullable(),
  usableAreaM2: z.number().nullable(),
  maxModules: z.number().int().nullable(),
  moduleWatts: z.number().nullable(),
  maxKwp: z.number().nullable(),
  /** The face PV would go on first: the largest one that does not point north. */
  pitchDeg: z.number().nullable(),
  orientation: RoofOrientationSchema.nullable(),
  /** Largest first. */
  faces: z.array(RoofFaceSchema),
});
export type RoofData = z.infer<typeof RoofDataSchema>;

export const RoofLookupResultSchema = z.object({
  roof: RoofDataSchema,
  /** Set when `save` was true. */
  saved: SaveMeasurementResultSchema.nullable(),
});
export type RoofLookupResult = z.infer<typeof RoofLookupResultSchema>;
