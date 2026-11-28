/**
 * Small helpers for working with facts as evidence. Code only. Used by steps 5 to 8.
 * Nothing here calls a model: it ranks sources, compares values and maps a fact value to a checklist option.
 */
import { currentFacts } from "./04-transcript";
import { CROSS_CHECK_KEYS, FACT_KEYS, factLabel, measurementHow, type Evidence, type Fact, type FactKey, type FactKeySpec, type MeasurementFactSource, type PhotoRecord } from "@onsite/shared";

/** Facts that are still valid. One copy of the rule, owned by the transcript step that writes `supersedes`. */
export { currentFacts };

export function specOf(key: FactKey): FactKeySpec {
  return FACT_KEYS[key];
}

/** A fact turned into the readable evidence shape of the output JSON. */
export function toEvidence(fact: Fact): Evidence {
  const label = { factId: fact.factId, fact: factLabel(fact) };
  switch (fact.source.type) {
    case "photo":
      return { type: "photo", photoId: fact.source.photoId, ...label };
    case "transcript":
      return { type: "transcript", segment: fact.source.segmentIndex, quote: fact.source.quote, speakerRole: fact.source.speakerRole, ...label };
    case "web":
      return { type: "web", url: fact.source.url, ...(fact.source.title ? { title: fact.source.title } : {}), ...label };
    case "measurement":
      return measurementEvidence(fact.source, label);
  }
}

/** A measurement as evidence: how it was taken, and the photo with its two lines when there is one. */
export function measurementEvidence(source: MeasurementFactSource, label: { factId: string; fact: string }): Evidence {
  return {
    type: "measurement",
    method: source.method,
    how: measurementHow(source),
    ...(source.photoId ? { photoId: source.photoId } : {}),
    ...(source.reference ? { reference: source.reference.line } : {}),
    ...(source.line ? { line: source.line } : {}),
    ...(source.url ? { url: source.url } : {}),
    ...label,
  };
}

export function evidenceFor(factIds: string[], factsById: Map<string, Fact>): Evidence[] {
  return factIds.flatMap((id) => {
    const fact = factsById.get(id);
    return fact ? [toEvidence(fact)] : [];
  });
}

/** True when the fact comes from a photo that step 2 marked as not usable. */
export function isFromPoorPhoto(fact: Fact, photosById: Map<string, PhotoRecord>): boolean {
  if (fact.source.type !== "photo") return false;
  return photosById.get(fact.source.photoId)?.quality?.usable === false;
}

/**
 * How much a source is trusted when two disagree. Higher wins.
 *   4    the consultant measured it
 *   4    the consultant typed the value into the measuring tool
 *   3.2  a distance the consultant marked in a photo, or roof data for the building
 *   3    a usable photo
 *   2.x  somebody stated it (the consultant a little above the homeowner)
 *   1.5  a poor photo
 *   1    a spoken guess
 *   0    a web page, which can confirm or contradict but never wins
 * The fact's own confidence only breaks ties.
 */
export function sourceRank(fact: Fact, photosById: Map<string, PhotoRecord>): number {
  const tieBreak = fact.confidence * 0.1;
  const source = fact.source;
  if (source.type === "web") return 0;
  if (source.type === "measurement") return (source.method === "manual" ? 4 : 3.2) + tieBreak;
  if (source.type === "photo") return (isFromPoorPhoto(fact, photosById) ? 1.5 : 3) + tieBreak;
  if (source.certainty === "guessed") return 1 + tieBreak;
  const consultant = source.speakerRole === "consultant";
  if (source.certainty === "measured") return (consultant ? 4 : 2.6) + tieBreak;
  return (consultant ? 2.5 : 2) + tieBreak;
}

/** Same value? Numbers may differ by 2 percent, so "48213" and "48213.0" or 71 and 72 cm of a rough reading still agree. */
export function sameValue(key: FactKey, a: string, b: string, tolerance = 0.02): boolean {
  if (specOf(key).kind === "number") {
    const x = Number(a);
    const y = Number(b);
    if (Number.isFinite(x) && Number.isFinite(y)) return Math.abs(x - y) <= Math.max(0.02, tolerance) * Math.max(Math.abs(x), Math.abs(y));
  }
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * How far two numbers may be apart and still agree. A distance taken from a photo carries its own tolerance,
 * so "82 cm, within 8 percent" does not contradict a consultant who said 80.
 */
export function toleranceOf(fact: Fact): number {
  return fact.source.type === "measurement" ? (fact.source.tolerance ?? 0.02) : 0.02;
}

/** "frankfurt_pan" becomes "frankfurt pan", "35" for main_fuse_rating_a becomes "35 A". */
export function readableValue(key: FactKey, value: string): string {
  const spec = specOf(key);
  if (spec.kind === "number") return spec.unit ? `${value} ${spec.unit}` : value;
  return value.replaceAll("_", " ");
}

export function readableKey(key: FactKey): string {
  return key.replaceAll("_", " ").replace(/ (a|cm|m|kwh|kwp|kw|deg)$/, "");
}

// ---------------------------------------------------------------------------------------------------------
// Sides of a disagreement
// ---------------------------------------------------------------------------------------------------------

/** One side of a disagreement: the value or values a group of facts supports. */
export type Side = { values: string[]; facts: Fact[]; rank: number };
/** Sources disagree on `key`. `sides` is sorted best first, so sides[0] is the one to pre-select. */
export type KeyConflict = { key: FactKey; sides: Side[] };

/** Keys where several different values can all be true, so different values are not a conflict by themselves. */
const MULTI_VALUE_KEYS: ReadonlySet<FactKey> = new Set(["hot_water_supply"]);

/** Keys whose values can be compared across sources. Free text cannot, a house can have two meter numbers. */
export function isComparable(key: FactKey): boolean {
  return specOf(key).kind !== "text";
}

/** Keys that tell something about another key. A visible tank is evidence about how hot water is made. */
export function conflictKeyOf(key: FactKey): FactKey {
  return key === "hot_water_tank_visible" ? "hot_water_supply" : key;
}

function makeSide(values: string[], facts: Fact[], photosById: Map<string, PhotoRecord>): Side {
  return { values, facts, rank: Math.max(...facts.map((fact) => sourceRank(fact, photosById))) };
}

/**
 * Compares everything the current facts say about one key. Returns null when the sources agree.
 *
 * Normal keys: every distinct value is a side, whoever said it.
 * hot_water_supply: a house can have a tank and an instantaneous heater, so two values are fine. It is a
 * conflict only when a photo shows something the conversation does not mention, for example a visible tank
 * while the homeowner only talks about a heater under the sink.
 */
export function conflictForKey(key: FactKey, facts: Fact[], photosById: Map<string, PhotoRecord>): KeyConflict | null {
  if (!isComparable(key)) return null;
  const sides: Side[] = [];

  if (MULTI_VALUE_KEYS.has(key)) {
    const seen = facts.filter((fact) => fact.source.type === "photo" && (fact.key === key || (fact.key === "hot_water_tank_visible" && fact.value === "yes")));
    const said = facts.filter((fact) => fact.source.type === "transcript" && fact.key === key);
    const seenValues = unique(seen.map((fact) => (fact.key === key ? fact.value : "storage_tank")));
    const saidValues = unique(said.map((fact) => fact.value));
    if (seenValues.length === 0 || saidValues.length === 0) return null;
    if (seenValues.every((value) => saidValues.includes(value))) return null;
    sides.push(makeSide(seenValues, seen, photosById), makeSide(saidValues, said, photosById));
  } else {
    for (const fact of facts) {
      if (fact.key !== key) continue;
      const side = sides.find((candidate) => sameValue(key, candidate.values[0]!, fact.value, Math.max(toleranceOf(fact), ...candidate.facts.map(toleranceOf))));
      if (side) side.facts.push(fact);
      else sides.push({ values: [fact.value], facts: [fact], rank: 0 });
    }
    if (sides.length < 2) return null;
    for (const side of sides) side.rank = Math.max(...side.facts.map((fact) => sourceRank(fact, photosById)));
  }

  sides.sort((a, b) => b.rank - a.rank);
  return { key, sides };
}

function describeSide(key: FactKey, side: Side): string {
  const best = side.facts[0]!;
  const value = side.values.map((v) => readableValue(key, v)).join(" and ");
  const implied = best.key !== key ? ` (${factLabel(best).replaceAll("_", " ")})` : "";
  switch (best.source.type) {
    case "photo":
      return `a photo shows ${value}${implied}`;
    case "web":
      return `a web source says ${value}`;
    case "measurement":
      return best.source.method === "manual" ? `the consultant entered ${value}` : best.source.method === "roof_data" ? `aerial roof data says ${value}` : `a measurement in a photo gives ${value}`;
    case "transcript": {
      const who = best.source.speakerRole === "consultant" || best.source.speakerRole === "homeowner" ? `the ${best.source.speakerRole}` : "someone";
      const how = best.source.certainty === "measured" ? "measured" : best.source.certainty === "guessed" ? "guessed" : "said";
      return `${who} ${how} ${value}`;
    }
  }
}

/** One sentence that names every side and says which one is pre-selected and why. */
export function conflictNote(conflict: KeyConflict, photosById: Map<string, PhotoRecord>): string {
  const { key, sides } = conflict;
  const ordered = sides.map((side) => ({ ...side, facts: [...side.facts].sort((a, b) => sourceRank(b, photosById) - sourceRank(a, photosById)) }));
  const [preferred, ...others] = ordered as [Side, ...Side[]];
  const best = preferred.facts[0]!;
  const reason =
    best.source.type === "photo"
      ? isFromPoorPhoto(best, photosById)
        ? "but the photo is poor, so please check"
        : "because a photo usually beats a spoken statement"
      : (best.source.type === "transcript" && best.source.certainty === "measured") || best.source.type === "measurement"
        ? "because it was measured on site"
        : "because it is the more certain statement";
  const text = `Sources disagree on ${readableKey(key)}: ${describeSide(key, preferred)}, but ${others.map((side) => describeSide(key, side)).join(", and ")}.`;
  return `${capitalise(text)} Pre-selected: ${preferred.values.map((v) => readableValue(key, v)).join(" and ")}, ${reason}.`;
}

/** Every disagreement on the keys that are always compared, even when no checklist item asks for them. */
export function keyConflicts(facts: Fact[], photos: PhotoRecord[]): KeyConflict[] {
  const current = currentFacts(facts);
  const photosById = new Map(photos.map((photo) => [photo.photoId, photo]));
  return CROSS_CHECK_KEYS.flatMap((key) => conflictForKey(key, current, photosById) ?? []);
}

// ---------------------------------------------------------------------------------------------------------
// Mapping a fact value to a checklist option, without a model
// ---------------------------------------------------------------------------------------------------------

type Option = { partId: string; text: string };

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim().split(" ").filter(Boolean);

/** Reads "< 5 kWp", "5-7 kWp", "Detached (> 50 m)" as a number range. The upper end is not included. */
export function optionRange(text: string): { min: number; max: number } | null {
  const between = /(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/.exec(text);
  if (between) return { min: Number(between[1]), max: Number(between[2]) };
  const below = /(?:<|under|below|less than)\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (below) return { min: Number.NEGATIVE_INFINITY, max: Number(below[1]) };
  const above = /(?:>|over|above|more than)\s*(\d+(?:\.\d+)?)/i.exec(text);
  if (above) return { min: Number(above[1]), max: Number.POSITIVE_INFINITY };
  return null;
}

/**
 * Finds the option a fact value means: "beaver_tail" is "Beaver tail", "yes" is "Yes", 10.8 kWp is "10-15 kWp".
 * Returns null unless exactly one option fits, so a wrong guess is never pre-selected.
 */
export function matchOption(options: Option[], key: FactKey, value: string): Option | null {
  const spec = specOf(key);
  if (spec.kind === "number") {
    const number = Number(value);
    const hits = options.filter((option) => {
      const range = optionRange(option.text);
      return range !== null && number >= range.min && number < range.max;
    });
    return hits.length === 1 ? hits[0]! : null;
  }
  const wanted = words(value);
  if (wanted.length === 0) return null;
  const exact = options.filter((option) => words(option.text).join(" ") === wanted.join(" "));
  if (exact.length === 1) return exact[0]!;
  if (spec.kind === "boolean") return null;
  const partial = options.filter((option) => {
    const have = words(option.text);
    return wanted.every((word) => have.includes(word));
  });
  return partial.length === 1 ? partial[0]! : null;
}

export function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
