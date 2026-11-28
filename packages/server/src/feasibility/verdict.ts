/**
 * The on-site feasibility verdict: can the consultant quote before leaving the house?
 *
 * Code only, no AI, like the risk flags: the same facts always give the same verdict, and every point names
 * the facts it rests on. Three topics are judged: the meter cabinet, the heat pump placement and the PV size
 * the roof fits. Each topic lists its inputs. Confidence is the share of inputs that are known, weighted by
 * how strong their sources are, so a verdict built on one guessed sentence reads as "low".
 *
 * A status means:
 *   ok       fine as it is
 *   caution  works, but adds work or cost that belongs in the quote, or needs a check
 *   blocker  do not give a firm quote before this is cleared
 *   unknown  an input the topic cannot do without was not captured
 *
 * An answer a person set by hand on the checklist beats the facts, as everywhere else.
 *
 * The numbers below are provisional rules of thumb, to confirm with a Reonic expert. The two shared with the
 * risk flags (main fuse, passage width) come from config.pipeline.risk, the others from config.feasibility. An admin can change all of them in the app.
 */
import type {
  Answer,
  Evidence,
  Fact,
  FactKey,
  Feasibility,
  FeasibilityGap,
  FeasibilityPoint,
  FeasibilityPointStatus,
  FeasibilityTopic,
  FeasibilityTopicId,
  FlatChecklist,
  FlatItem,
  PhotoRecord,
  PvEstimate,
} from "@onsite/shared";
import type { Config } from "../config";
import { currentFacts, isFromPoorPhoto, optionRange, sourceRank, toEvidence, unique } from "../pipeline/evidence";

/** The rules of thumb, used when the caller passes none. An admin can change them in the app (config.feasibility). */
export const DEFAULT_FEASIBILITY_LIMITS: Config["feasibility"] = {
  kwpPerM2Min: 0.16,
  kwpPerM2Max: 0.21,
  obstructionLossPct: 15,
  neighbourBlockM: 3,
  passageBlockWidthCm: 60,
  passageMinHeightCm: 185,
  scaffoldingMinClearanceCm: 100,
};
/** kWp per m2 of usable roof, as shipped. */
export const KWP_PER_M2 = { min: DEFAULT_FEASIBILITY_LIMITS.kwpPerM2Min, max: DEFAULT_FEASIBILITY_LIMITS.kwpPerM2Max };
/** Used when the risk thresholds are not configured. */
const DEFAULT_MAIN_FUSE_MIN_AMPS = 50;
const DEFAULT_PASSAGE_MIN_WIDTH_CM = 80;
const DEFAULT_NEIGHBOUR_CHECK_M = 10;

export type FeasibilityInput = {
  flat: FlatChecklist;
  facts: Fact[];
  answers: Answer[];
  photos: PhotoRecord[];
  thresholds: Config["pipeline"]["risk"];
  /** Leave out for the shipped rules of thumb. */
  limits?: Config["feasibility"];
};

const list = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const words = (value: string) => value.replaceAll("_", " ");
const trimNumber = (value: number) => String(Math.round(value * 10) / 10);

/** Everything the topic rules read, built once per verdict. */
function reader(input: FeasibilityInput) {
  const current = currentFacts(input.facts);
  const photosById = new Map(input.photos.map((photo) => [photo.photoId, photo]));
  const factsById = new Map(current.map((fact) => [fact.factId, fact]));
  const answersByKey = new Map(input.answers.map((answer) => [answer.type === "Image" ? `${answer.itemId}:${answer.partId}` : answer.itemId, answer]));

  const facts = (key: FactKey, value?: string) => current.filter((fact) => fact.key === key && (value === undefined || fact.value === value));
  const rank = (fact: Fact) => sourceRank(fact, photosById);
  /** The most trusted fact of a key. */
  const best = (key: FactKey): Fact | null => [...facts(key)].sort((a, b) => rank(b) - rank(a))[0] ?? null;
  /** The smallest number among the facts of a key, with the facts that say it. */
  const lowest = (key: FactKey): { value: number; facts: Fact[] } | null => {
    const numbers = facts(key).filter((fact) => Number.isFinite(Number(fact.value)));
    if (numbers.length === 0) return null;
    const value = Math.min(...numbers.map((fact) => Number(fact.value)));
    return { value, facts: numbers.filter((fact) => Number(fact.value) === value) };
  };
  /** How much one fact can carry: its own confidence, lowered for a guess, a poor photo or a web page. */
  const strength = (fact: Fact): number => {
    const weak = fact.source.type === "web" || isFromPoorPhoto(fact, photosById) || (fact.source.type === "transcript" && fact.source.certainty === "guessed");
    return fact.confidence * (weak ? 0.6 : 1);
  };
  const strongest = (evidence: Fact[]): number => (evidence.length ? Math.max(...evidence.map(strength)) : 0);

  const item = (title: RegExp, type: FlatItem["type"]): FlatItem | undefined => input.flat.items.find((candidate) => candidate.type === type && title.test(candidate.title));
  /** The chosen option of a Radio item, found by its title. Null when nothing is chosen or the item is hidden. */
  const choice = (title: RegExp): { text: string; human: boolean; evidence: Fact[]; confidence: number } | null => {
    const answer = answersByKey.get(item(title, "Radio")?.itemId ?? "");
    if (answer?.type !== "Radio" || !answer.value || answer.status === "hidden") return null;
    return {
      text: answer.value.text.trim(),
      human: answer.source === "human",
      evidence: answer.evidenceFactIds.flatMap((id) => factsById.get(id) ?? []),
      confidence: answer.source === "human" ? 1 : answer.confidence,
    };
  };
  /** Only an answer a person set by hand: an AI answer says nothing the facts do not say already. */
  const humanChoice = (title: RegExp) => {
    const chosen = choice(title);
    return chosen?.human ? chosen : null;
  };
  /** The photos sorted into the slots of an Image item, found by its title. */
  const slotPhotos = (title: RegExp): string[] => {
    const found = item(title, "Image");
    if (!found) return [];
    return unique(input.flat.slots.filter((slot) => slot.itemId === found.itemId).flatMap((slot) => {
      const answer = answersByKey.get(slot.slotId);
      return answer?.type === "Image" && answer.status !== "hidden" ? answer.value.photoIds : [];
    }));
  };
  const gap = (text: string, title: RegExp, type: FlatItem["type"]): FeasibilityGap => {
    const itemId = item(title, type)?.itemId;
    return { text, ...(itemId ? { itemId } : {}) };
  };

  return { facts, best, lowest, strength, strongest, choice, humanChoice, slotPhotos, gap, thresholds: input.thresholds, limits: input.limits ?? DEFAULT_FEASIBILITY_LIMITS, neighbourCheckM: input.thresholds.neighbourDistanceM ?? DEFAULT_NEIGHBOUR_CHECK_M };
}
type Reader = ReturnType<typeof reader>;

/** Collects the points, inputs and gaps of one topic while its rules run. */
function topicBuilder(topic: FeasibilityTopicId) {
  const points: FeasibilityPoint[] = [];
  const missing: FeasibilityGap[] = [];
  const inputs: { name: string; core: boolean; strength: number | null }[] = [];
  return {
    point(status: FeasibilityPointStatus, text: string, evidence: Fact[] | Evidence[] = []) {
      const shown = evidence.map((entry) => ("factId" in entry && "key" in entry ? toEvidence(entry) : (entry as Evidence)));
      points.push({ status, text, evidence: shown });
    },
    /** `strength` null means the input is not known. A core input is one the topic cannot be judged without. */
    input(name: string, strength: number | null, options: { core?: boolean; gap?: FeasibilityGap } = {}) {
      inputs.push({ name, core: options.core ?? false, strength });
      if (strength === null && options.gap) missing.push(options.gap);
    },
    build(headline: (status: FeasibilityPointStatus, cautions: number) => string, extra: Partial<FeasibilityTopic> = {}): FeasibilityTopic {
      const known = inputs.filter((entry) => entry.strength !== null);
      const coreOpen = inputs.some((entry) => entry.core && entry.strength === null);
      const has = (status: FeasibilityPointStatus) => points.some((entry) => entry.status === status);
      const status: FeasibilityPointStatus = has("blocker") ? "blocker" : coreOpen ? "unknown" : has("caution") ? "caution" : "ok";
      const confidence = inputs.length ? known.reduce((sum, entry) => sum + (entry.strength ?? 0), 0) / inputs.length : 0;
      const order: FeasibilityPointStatus[] = ["blocker", "caution", "unknown", "ok"];
      return {
        topic,
        status,
        headline: headline(status, points.filter((entry) => entry.status === "caution").length),
        confidence: Math.round(Math.min(1, confidence) * 100) / 100,
        basis: `${known.length} of ${plural(inputs.length, "input")} known`,
        points: [...points].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)),
        missing,
        ...extra,
      };
    },
  };
}

function notPlanned(topic: FeasibilityTopicId, headline: string, evidence: Fact[], read: Reader): FeasibilityTopic {
  return {
    topic,
    status: "not_planned",
    headline,
    confidence: Math.round(read.strongest(evidence) * 100) / 100,
    basis: "As said during the visit",
    points: [{ status: "ok", text: `${headline}, as said during the visit.`, evidence: evidence.map(toEvidence) }],
    missing: [],
  };
}

/** What is planned that draws a lot of current. */
function plannedLoads(read: Reader): { names: string[]; evidence: Fact[] } {
  const heatPump = read.facts("heat_pump_planned", "yes");
  const wallbox = read.facts("wallbox_planned", "yes");
  return { names: [...(heatPump.length ? ["a heat pump"] : []), ...(wallbox.length ? ["a wallbox"] : [])], evidence: [...heatPump, ...wallbox] };
}

// ---------------------------------------------------------------------------------------------------------
// Meter cabinet: is an upgrade needed?
// ---------------------------------------------------------------------------------------------------------

function meterCabinet(read: Reader): FeasibilityTopic {
  const topic = topicBuilder("meter_cabinet");
  let upgrade = false;

  const signs: [string, Fact[]][] = [
    ["a wooden board", read.facts("meter_cabinet_wooden_board", "yes")],
    ["screw-in fuses", read.facts("screw_fuses_present", "yes")],
    ["no free meter space", read.facts("meter_cabinet_free_space", "no")],
  ];
  const found = signs.filter(([, evidence]) => evidence.length > 0);
  const foundFacts = found.flatMap(([, evidence]) => evidence);
  const clear: [string, Fact[]][] = [
    ["no wooden board", read.facts("meter_cabinet_wooden_board", "no")],
    ["no screw-in fuses", read.facts("screw_fuses_present", "no")],
    ["a free meter space", read.facts("meter_cabinet_free_space", "yes")],
  ];
  const cleared = clear.filter(([, evidence]) => evidence.length > 0);
  const statedYes = read.facts("meter_cabinet_replacement_needed", "yes");
  const statedNo = read.facts("meter_cabinet_replacement_needed", "no");
  const byHand = read.humanChoice(/meter cabinet replacement/i);
  const cabinetGap = read.gap("Photograph the open meter cabinet.", /meter cabinet/i, "Image");

  if (byHand && /^(yes|no)$/i.test(byHand.text)) {
    upgrade = /^yes$/i.test(byHand.text);
    if (upgrade) topic.point("caution", "Meter cabinet replacement was confirmed on the checklist: put a new cabinet in the quote.", [...byHand.evidence, ...foundFacts]);
    else {
      topic.point("ok", "No meter cabinet replacement, as set on the checklist.", byHand.evidence);
      if (found.length > 0) topic.point("caution", `The cabinet still shows ${list(found.map(([name]) => name))}: check that it really can stay.`, foundFacts);
    }
    topic.input("cabinet condition", 1, { core: true });
  } else if (found.length > 0 || statedYes.length > 0) {
    upgrade = true;
    const text = found.length > 0 ? `Old meter cabinet with ${list(found.map(([name]) => name))}: put a new cabinet in the quote.` : "The meter cabinet has to be replaced, as said during the visit: put a new cabinet in the quote.";
    topic.point("caution", text, [...foundFacts, ...statedYes]);
    topic.input("cabinet condition", read.strongest([...foundFacts, ...statedYes]), { core: true });
  } else if (cleared.length > 0 || statedNo.length > 0) {
    const evidence = [...cleared.flatMap(([, facts]) => facts), ...statedNo];
    const text = cleared.length > 0 ? `The meter cabinet can stay: it has ${list(cleared.map(([name]) => name))}.` : "The meter cabinet can stay, as said during the visit.";
    topic.point("ok", text, evidence);
    // One good sign alone is thin: all three, or a clear statement, make it solid.
    const coverage = statedNo.length > 0 ? 1 : 0.4 + 0.2 * cleared.length;
    topic.input("cabinet condition", read.strongest(evidence) * coverage, { core: true });
    if (cleared.length < clear.length && statedNo.length === 0) topic.point("unknown", `Not checked yet: ${list(clear.filter(([, evidence]) => evidence.length === 0).map(([name]) => name.replace(/^(no|a) /, "")))}.`);
  } else {
    topic.input("cabinet condition", null, { core: true, gap: cabinetGap });
  }

  // Main fuse
  const loads = plannedLoads(read);
  const rating = read.lowest("main_fuse_rating_a");
  const limit = read.thresholds.mainFuseMinAmps ?? DEFAULT_MAIN_FUSE_MIN_AMPS;
  const fuseGap = read.gap("Open the service connection box and photograph the main fuse rating.", /service connection box/i, "Image");
  if (rating) {
    if (loads.names.length > 0 && rating.value < limit) {
      topic.point("caution", `Main fuse 3 x ${rating.value} A is below ${limit} A with ${list(loads.names)} planned: ask the grid operator for a stronger connection.`, [...rating.facts, ...loads.evidence]);
    } else topic.point("ok", `Main fuse 3 x ${rating.value} A${loads.names.length > 0 ? `, enough for ${list(loads.names)}` : ""}.`, rating.facts);
    topic.input("main fuse", read.strongest(rating.facts));
  } else {
    if (loads.names.length > 0) topic.point("unknown", `Main fuse rating not read yet, and ${list(loads.names)} ${loads.names.length > 1 ? "are" : "is"} planned.`, [...read.facts("service_box_cover", "closed"), ...loads.evidence]);
    topic.input("main fuse", null, { gap: fuseGap });
  }

  // Meters
  const merging = read.facts("meters_need_merging", "yes");
  const change = read.facts("meter_change_needed", "yes");
  const separate = read.facts("separate_heat_pump_meter_wanted", "yes");
  const count = read.best("active_meter_count");
  if (merging.length > 0) topic.point("caution", `${count ? `${count.value} active meters` : "The meters"} have to be merged into one: add it to the quote and the grid registration.`, [...merging, ...(count ? [count] : [])]);
  if (change.length > 0) topic.point("caution", "The meter has to be changed: register it with the grid operator.", change);
  if (separate.length > 0) topic.point("caution", "A separate meter for the heat pump is wanted: the cabinet needs a second meter space.", separate);
  const meterFacts = [...merging, ...change, ...separate, ...read.facts("meters_need_merging", "no"), ...read.facts("meter_change_needed", "no"), ...(count ? [count] : [])];
  if (meterFacts.length > 0 && merging.length + change.length + separate.length === 0) topic.point("ok", count ? `${plural(Number(count.value), "active meter")}, nothing to merge or change.` : "No meter has to be merged or changed.", meterFacts);
  topic.input("meters", meterFacts.length > 0 ? read.strongest(meterFacts) : null, { gap: read.gap("Ask how many meters are active and if they have to be merged.", /meters need merging/i, "Radio") });

  return topic.build((status, cautions) => {
    if (status === "unknown") return "Cannot tell yet";
    if (upgrade) return "Upgrade needed";
    return cautions > 0 ? `Cabinet can stay, ${plural(cautions, "point")} to quote` : "No upgrade needed";
  });
}

// ---------------------------------------------------------------------------------------------------------
// Heat pump: is the placement OK?
// ---------------------------------------------------------------------------------------------------------

function heatPump(read: Reader): FeasibilityTopic {
  const wanted = read.facts("heat_pump_planned", "yes");
  const declined = read.facts("heat_pump_planned", "no");
  if (wanted.length === 0 && declined.length > 0) return notPlanned("heat_pump", "No heat pump planned", declined, read);
  const topic = topicBuilder("heat_pump");

  // Distance to the neighbours: a measured number, or the option chosen on the checklist.
  const measured = read.lowest("hp_neighbour_distance_m");
  const chosen = read.choice(/neighbou?r/i);
  const range = chosen ? optionRange(chosen.text) : null;
  if (measured && !chosen?.human) {
    const metres = `about ${trimNumber(measured.value)} m`;
    if (measured.value < read.limits.neighbourBlockM) topic.point("blocker", `The outdoor unit stands only ${metres} from the neighbour: get a noise calculation, or pick another spot, before a firm quote.`, measured.facts);
    else if (measured.value < read.neighbourCheckM) topic.point("caution", `The outdoor unit stands ${metres} from the neighbour: check the noise limits and plan a quiet unit.`, measured.facts);
    else topic.point("ok", `The outdoor unit stands ${metres} from the nearest neighbour: noise is not a concern.`, measured.facts);
    topic.input("distance to neighbours", read.strongest(measured.facts), { core: true });
  } else if (chosen && range) {
    const close = range.max <= read.neighbourCheckM;
    topic.point(close ? "caution" : "ok", close ? `Distance to the neighbours is "${chosen.text}": check the noise limits and plan a quiet unit.` : `Distance to the neighbours is "${chosen.text}": noise is not a concern.`, chosen.evidence);
    topic.input("distance to neighbours", chosen.confidence, { core: true });
  } else {
    topic.input("distance to neighbours", null, { core: true, gap: read.gap("Measure the distance from the outdoor unit to the nearest neighbouring building.", /neighbou?r/i, "Radio") });
  }

  // Where the outdoor unit goes
  const outdoor = read.best("hp_outdoor_location");
  const outdoorPhotos = read.slotPhotos(/heat pump location outdoors/i);
  if (outdoor) {
    topic.point("ok", `Outdoor unit: ${outdoor.value}.`, [outdoor]);
    topic.input("outdoor location", read.strength(outdoor));
  } else if (outdoorPhotos.length > 0) {
    topic.point("ok", "The outdoor location is photographed.", outdoorPhotos.map((photoId): Evidence => ({ type: "photo", photoId })));
    topic.input("outdoor location", 0.7);
  } else {
    topic.input("outdoor location", null, { gap: read.gap("Photograph where the outdoor unit will stand.", /heat pump location outdoors/i, "Image") });
  }
  const indoor = read.best("hp_indoor_location");
  if (indoor) topic.point("ok", `Indoor unit: ${indoor.value}.`, [indoor]);

  // The way in
  const width = read.lowest("narrowest_passage_width_cm");
  const height = read.lowest("lowest_passage_height_cm");
  const stairs = read.facts("steep_stairs", "yes");
  const widthLimit = read.thresholds.passageMinWidthCm ?? DEFAULT_PASSAGE_MIN_WIDTH_CM;
  if (width) {
    if (width.value < read.limits.passageBlockWidthCm) topic.point("blocker", `The narrowest passage is ${width.value} cm: a standard indoor unit does not get through. Clear another way in or another room before a firm quote.`, width.facts);
    else if (width.value < widthLimit) topic.point("caution", `The narrowest passage is ${width.value} cm, below ${widthLimit} cm: pick an indoor unit that fits, or plan delivery in parts.`, width.facts);
    else topic.point("ok", `The way in is wide enough: ${width.value} cm at the narrowest point.`, width.facts);
  }
  if (height && height.value < read.limits.passageMinHeightCm) topic.point("caution", `The lowest passage is ${height.value} cm: a tall tank has to be tilted or delivered in parts.`, height.facts);
  else if (height) topic.point("ok", `Headroom on the way in is ${height.value} cm.`, height.facts);
  if (stairs.length > 0) topic.point("caution", "The way in has steep stairs: plan two people or a stair climber for the indoor unit.", stairs);
  topic.input("way in", width ? read.strongest(width.facts) : null, { core: true, gap: read.gap("Measure the narrowest and lowest passage on the way to the installation room.", /narrowest/i, "Freetext") });

  // Hot water
  const supply = read.facts("hot_water_supply");
  const tankSeen = read.facts("hot_water_tank_visible", "yes");
  const tank = [...supply.filter((fact) => fact.value === "storage_tank"), ...tankSeen];
  if (tank.length > 0) topic.point("ok", "There is a hot water tank already.", tank);
  else if (supply.length > 0) topic.point("caution", "No hot water tank: add a tank to the quote and find room for it.", supply);
  topic.input("hot water", tank.length > 0 || supply.length > 0 ? read.strongest(tank.length > 0 ? tank : supply) : null, { gap: read.gap("Ask how hot water is made today.", /hot water supplied/i, "Checkbox") });

  // The heating it replaces, which sizes the new one
  const fuel = read.best("heating_fuel");
  const output = read.best("heating_output_kw");
  const year = read.best("heating_year");
  const brand = read.best("heating_brand");
  const heating = [fuel, output, year, brand].filter((fact): fact is Fact => fact !== null);
  if (fuel || output) {
    const what = [output ? `${output.value} kW` : "", fuel ? words(fuel.value) : "", "heating"].filter(Boolean).join(" ");
    topic.point("ok", `Replaces a ${what}${brand ? ` by ${brand.value}` : ""}${year ? ` from ${year.value}` : ""}${output ? ", which sizes the heat pump" : ""}.`, heating);
  }
  topic.input("current heating", fuel || output ? read.strongest(heating) * (output ? 1 : 0.6) : null, { gap: read.gap("Photograph the nameplate of the current heating system.", /current heating/i, "Image") });

  return topic.build((status, cautions) => {
    if (status === "blocker") return "Placement not OK yet";
    if (status === "unknown") return "Placement not fully checked";
    return cautions > 0 ? `Placement OK, ${plural(cautions, "point")} to check` : "Placement OK";
  });
}

// ---------------------------------------------------------------------------------------------------------
// PV: roughly what size fits the roof?
// ---------------------------------------------------------------------------------------------------------

const STANDARD_ROOFS = new Set(["clay_tile", "concrete_tile"]);
const ORIENTATION: Record<string, string> = {
  south: "south",
  south_east: "south-east",
  south_west: "south-west",
  east: "east",
  west: "west",
  east_west: "east and west",
  north: "north",
  flat: "a flat roof",
};

function pv(read: Reader): FeasibilityTopic {
  const desired = read.best("pv_desired_size_kwp");
  const declined = read.facts("pv_planned", "no");
  if (declined.length > 0 && read.facts("pv_planned", "yes").length === 0 && !desired) return notPlanned("pv", "No PV system planned", declined, read);
  const topic = topicBuilder("pv");
  const desiredKwp = desired && Number(desired.value) > 0 ? Number(desired.value) : undefined;

  // Size: usable area times what a square metre carries.
  const area = read.best("roof_usable_area_m2");
  const obstructions = read.facts("roof_obstruction");
  let estimate: PvEstimate | undefined;
  if (area && Number(area.value) > 0) {
    const areaM2 = Number(area.value);
    const minKwp = Math.floor(areaM2 * read.limits.kwpPerM2Min * (obstructions.length > 0 ? 1 - read.limits.obstructionLossPct / 100 : 1) * 2) / 2;
    const maxKwp = Math.round(areaM2 * read.limits.kwpPerM2Max * 2) / 2;
    estimate = { minKwp, maxKwp, areaM2, ...(desiredKwp ? { desiredKwp } : {}) };
    const fits = `The roof fits about ${minKwp} to ${maxKwp} kWp on ${trimNumber(areaM2)} m² of usable area`;
    if (desiredKwp && desiredKwp > maxKwp) topic.point("caution", `${fits}: less than the ${desiredKwp} kWp the customer wishes.`, [area, desired!]);
    else if (desiredKwp) topic.point("ok", `${fits}: the wished ${desiredKwp} kWp ${desiredKwp > minKwp ? "should fit" : "fits"}.`, [area, desired!]);
    else topic.point("ok", `${fits}.`, [area]);
    topic.input("roof area", read.strength(area), { core: true });
  } else {
    if (desiredKwp) topic.point("unknown", `The customer wishes ${desiredKwp} kWp, but the roof area was not measured, so it is open if that fits.`, [desired!]);
    topic.input("roof area", null, { core: true, gap: read.gap("Measure the roof faces to cover (length and width), or say the usable area out loud.", /roof surfaces/i, "Image") });
  }
  if (obstructions.length > 0) topic.point("caution", `On the roof: ${list(unique(obstructions.map((fact) => fact.value.replace(/\.$/, ""))))}. Leave room for it in the layout.`, obstructions);

  // Roof covering
  const asbestos = read.facts("roof_material", "fibre_cement");
  const material = read.best("roof_material");
  const tile = read.best("tile_type");
  if (asbestos.length > 0) {
    topic.point("blocker", "The roof is fibre cement and may contain asbestos: no PV before it is tested or the roof is renewed.", asbestos);
  } else if (material) {
    const name = `${words(material.value)} roof${tile && tile.value !== "other" ? ` (${words(tile.value)})` : ""}`;
    if (STANDARD_ROOFS.has(material.value)) topic.point("ok", `${name.charAt(0).toUpperCase()}${name.slice(1)}: standard mounting.`, [material, ...(tile ? [tile] : [])]);
    else topic.point("caution", `${name.charAt(0).toUpperCase()}${name.slice(1)}: needs its own mounting system, so price it in.`, [material]);
  } else if (tile) topic.point("ok", `Tiled roof (${words(tile.value)}): standard mounting.`, [tile]);
  const covering = asbestos.length > 0 ? asbestos : [material, tile].filter((fact): fact is Fact => fact !== null);
  topic.input("roof covering", covering.length > 0 ? read.strongest(covering) : null, { gap: read.gap("Photograph a roof tile up close.", /roof tile/i, "Image") });

  // Pitch and orientation
  const pitch = read.best("roof_pitch_deg");
  const faces = read.facts("roof_orientation");
  if (pitch) {
    const degrees = Number(pitch.value);
    if (degrees > 60) topic.point("caution", `Roof pitch ${pitch.value}°: very steep, which makes mounting slower and the yield lower.`, [pitch]);
    else if (degrees < 10) topic.point("caution", `Roof pitch ${pitch.value}°: nearly flat, so the modules need raised mounting.`, [pitch]);
    else topic.point("ok", `Roof pitch ${pitch.value}°.`, [pitch]);
  }
  if (faces.length > 0) {
    const names = unique(faces.map((fact) => ORIENTATION[fact.value] ?? words(fact.value)));
    if (faces.every((fact) => fact.value === "north")) topic.point("caution", "The roof to cover faces north: the yield is much lower, so check that PV pays off.", faces);
    else topic.point("ok", `The roof to cover faces ${list(names)}.`, faces);
  }
  const shape = [...(pitch ? [pitch] : []), ...faces];
  topic.input("pitch and orientation", shape.length > 0 ? read.strongest(shape) * (pitch && faces.length > 0 ? 1 : 0.7) : null, { gap: read.gap("Note the roof pitch and which way the roof faces.", /roof pitch/i, "Freetext") });

  // Scaffolding
  const scaffoldByHand = read.humanChoice(/scaffolding be put up/i);
  const scaffoldNo = read.facts("scaffolding_possible", "no");
  const scaffoldYes = read.facts("scaffolding_possible", "yes");
  const clearance = read.lowest("scaffolding_clearance_cm");
  const noScaffold = scaffoldByHand ? /^no$/i.test(scaffoldByHand.text) : scaffoldNo.length > 0;
  const scaffoldKnown = scaffoldByHand !== null || scaffoldNo.length + scaffoldYes.length > 0 || clearance !== null;
  if (noScaffold) topic.point("caution", "Scaffolding cannot be put up: plan a lift or another way onto the roof, and price it in.", scaffoldByHand ? scaffoldByHand.evidence : scaffoldNo);
  else if (clearance && clearance.value < read.limits.scaffoldingMinClearanceCm) topic.point("caution", `Only ${clearance.value} cm free for the scaffolding: check with the scaffolder.`, clearance.facts);
  else if (scaffoldKnown) topic.point("ok", `Scaffolding can be put up${clearance ? `, with ${clearance.value} cm free` : ""}.`, [...scaffoldYes, ...(clearance?.facts ?? [])]);
  topic.input("scaffolding", scaffoldKnown ? (scaffoldByHand ? 1 : read.strongest([...scaffoldNo, ...scaffoldYes, ...(clearance?.facts ?? [])])) : null, {
    gap: read.gap("Check that scaffolding can be put up.", /scaffolding be put up/i, "Radio"),
  });

  // Heritage protection
  const listedByHand = read.humanChoice(/listed/i);
  const listedYes = read.facts("building_listed", "yes");
  const listedNo = read.facts("building_listed", "no");
  const oldFacade = [...read.facts("facade_style", "half_timbered"), ...read.facts("facade_style", "historic")];
  const listed = listedByHand ? /^yes$/i.test(listedByHand.text) : listedYes.length > 0;
  const listedKnown = listedByHand !== null || listedYes.length + listedNo.length > 0;
  if (listed) topic.point("blocker", "The building is listed: PV needs a permit from the heritage office before a firm quote.", listedByHand ? listedByHand.evidence : listedYes);
  else if (oldFacade.length > 0) topic.point("caution", `The facade looks ${oldFacade.some((fact) => fact.value === "half_timbered") ? "half-timbered" : "historic"}${listedKnown ? ", although the building was said not to be listed" : " and heritage protection was not asked"}: confirm it before the quote.`, [...oldFacade, ...listedNo]);
  else if (listedKnown) topic.point("ok", "The building is not listed.", listedByHand ? listedByHand.evidence : listedNo);
  topic.input("heritage protection", listedKnown ? (listedByHand ? 1 : read.strongest([...listedYes, ...listedNo])) : null, { gap: read.gap("Ask if the building is listed.", /listed/i, "Radio") });

  // An existing system changes the layout and the registration.
  const existing = read.facts("existing_pv", "yes");
  if (existing.length > 0) {
    const details = read.best("existing_pv_details");
    topic.point("caution", `There is already a PV system${details ? ` (${details.value.replace(/\.$/, "")})` : ""}: plan and register the new one around it.`, [...existing, ...(details ? [details] : [])]);
  }

  return topic.build(
    (status) => {
      if (estimate) return `Roof fits about ${estimate.minKwp} to ${estimate.maxKwp} kWp`;
      if (status === "blocker") return "Not quotable yet";
      return desiredKwp ? `${desiredKwp} kWp wished, roof not measured` : "Roof not measured yet";
    },
    estimate ? { pvEstimate: estimate } : {},
  );
}

// ---------------------------------------------------------------------------------------------------------

const TOPIC_NAME: Record<FeasibilityTopicId, string> = { meter_cabinet: "the meter cabinet", heat_pump: "the heat pump placement", pv: "the PV size" };

/** The verdict of a visit, or null while nothing is known about it. */
export function feasibilityVerdict(input: FeasibilityInput): Feasibility | null {
  if (currentFacts(input.facts).length === 0 && input.answers.length === 0) return null;
  const read = reader(input);
  const topics = [meterCabinet(read), heatPump(read), pv(read)];
  const blockers = topics.flatMap((topic) => topic.points.filter((point) => point.status === "blocker").map((point) => ({ ...point, topic: topic.topic })));
  const open = topics.filter((topic) => topic.status === "unknown");
  const extras = topics.filter((topic) => topic.status !== "not_planned").reduce((sum, topic) => sum + topic.points.filter((point) => point.status === "caution").length, 0);

  if (blockers.length > 0) return { overall: "blocked", headline: `Do not quote yet: ${plural(blockers.length, "blocker")} to clear first`, topics, blockers };
  if (open.length > 0) return { overall: "incomplete", headline: `Not enough to quote yet: ${list(open.map((topic) => TOPIC_NAME[topic.topic]))} ${open.length > 1 ? "are" : "is"} still open`, topics, blockers };
  if (extras > 0) return { overall: "conditions", headline: `Ready to quote, with ${plural(extras, "point")} to put in the quote`, topics, blockers };
  return { overall: "ready", headline: "Ready to quote", topics, blockers };
}
