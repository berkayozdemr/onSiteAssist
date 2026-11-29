/**
 * Prompt for step 2: look at one photo. Fast model, one call per photo, thinking off.
 * The reply is deliberately small: one category, one caption, quality flags, a few facts, readable text.
 */
import { FACT_KEY_LIST, FACT_KEYS, PhotoCategorySchema, ReadableTextSchema, factVocabularyForPrompt, type FactGroup, type FactKey } from "@onsite/shared";
import { z } from "zod";

/** Things a camera can see. Wishes and customer data only come from the conversation. */
export const PHOTO_FACT_GROUPS = ["building", "roof", "electrical", "heating", "heat_pump_site"] as const satisfies readonly FactGroup[];

/**
 * Keys in those groups that a photo cannot prove (plans, statements, counts across the house).
 * They are left out of the prompt and dropped if the model emits them anyway.
 */
const NOT_FROM_A_PHOTO: readonly FactKey[] = [
  "ownership",
  "building_listed",
  "scaffolding_possible",
  "meter_cabinet_replacement_needed",
  "active_meter_count",
  "meters_need_merging",
  "meter_change_needed",
  "separate_heat_pump_meter_wanted",
  "grid_fee_module",
  "control_box_connection",
  "hp_indoor_location",
  "hp_outdoor_location",
  "hp_neighbour_distance_m",
  // Sizes and distances are never guessed from a photo. They come from the measuring tool (shared/measure.ts).
  "roof_usable_area_m2",
  "roof_orientation",
  "roof_area_m2",
  "pv_max_modules",
  "pv_max_kwp",
  "cable_run_length_m",
  "pipe_run_length_m",
  "hp_wall_clearance_cm",
];

export const PHOTO_FACT_KEYS: FactKey[] = FACT_KEY_LIST.filter(
  (key) => (PHOTO_FACT_GROUPS as readonly FactGroup[]).includes(FACT_KEYS[key].group) && !NOT_FROM_A_PHOTO.includes(key),
);

const CATEGORY_GUIDE: Record<z.infer<typeof PhotoCategorySchema>, string> = {
  meter_cabinet: "an open meter cabinet or meter board as a whole: meters, fuses and wiring visible together",
  meter: "a close-up of one electricity meter, where the display or counter is the subject",
  service_connection_box: "the house service connection box (where the grid cable enters, with the main fuses), open or closed",
  fuse_box: "a distribution board or fuse box without a meter",
  roof_surface: "a roof surface as a whole, seen from outside, from above or from a window",
  roof_tile: "a close-up of the roof covering where single tiles or sheets can be identified",
  house_exterior: "the house as a whole from outside, where the building rather than one roof side is the subject",
  scaffolding_area: "the ground strip along a house wall where scaffolding would stand",
  heating_system: "the current heating system: boiler, burner, wall-mounted heater, with or without its room",
  heating_nameplate: "a close-up of the nameplate or type label of a heating system",
  hot_water_tank: "a hot water storage tank or a water heater as the main subject",
  solar_thermal: "solar thermal collectors (smooth dark glass panels with pipes), usually on a roof",
  existing_pv: "an existing PV system: modules with a visible cell grid, on a roof or balcony",
  inverter: "a PV inverter or battery storage",
  wallbox: "an EV charging wallbox",
  hp_indoor_location: "an indoor room or free floor area where a heat pump indoor unit could stand, when no heating system is the main subject",
  hp_outdoor_location: "an outdoor spot next to the house where a heat pump outdoor unit could stand",
  wall_penetration_inside: "an inside wall with a marked or existing hole for pipes going outside",
  wall_penetration_outside: "an outside wall with a marked or existing hole for pipes going inside",
  passage: "a doorway, stairs, corridor or narrow path on the way to the installation room",
  document: "a paper document or form, or a photo of a screen, a monitor or a printed picture, whatever that screen or picture shows",
  other: "anything else",
};

export const photoVisionSystem = [
  "You look at one photo taken during a site visit to a German home, before installing a PV system, a heat pump or a wallbox.",
  "Describe only what is visible in this photo. Never guess what is outside the frame, and never invent text you cannot read.",
  "",
  "category: pick the one that fits the main subject best.",
  ...Object.entries(CATEGORY_GUIDE).map(([name, text]) => `- ${name}: ${text}`),
  "",
  "caption: one sentence in English naming the subject and the details an installer cares about (for example: meters on a wooden board, screw-in fuses, corrugated sheets, a pencil cross on the wall, free floor space next to the boiler, which register a meter display shows).",
  "",
  "quality: judge the photo as evidence for its subject.",
  "- blur: the subject is out of focus or motion-blurred. Ignore blur in the background.",
  "- glare: flash reflection or sunlight washes out part of the subject.",
  "- dark: too dark to make out details of the subject.",
  "- finger: a finger or hand covers part of the frame.",
  "- partlyHidden: the subject is cut off by the frame edge or covered by an object, so an important part is missing.",
  "- usable: false when an installer could not rely on this photo, for example the meter display cannot be read or the subject is mostly hidden. A small flaw that leaves the subject clear is still usable.",
  "- score: 0 to 1. 0.9 for a clear photo, around 0.5 for a flawed but usable one, below 0.4 when not usable.",
  "- note: when there is a flaw, one short sentence for the person who has to retake the photo, for example \"Flash glare hides the meter display.\" Otherwise an empty string.",
  "",
  "readableText: text you can actually read that matters: a meter number, a meter reading with its register, a fuse rating, a nameplate. Copy it exactly. Leave the list empty when nothing is readable.",
  "",
  "facts: small claims this photo proves, using only the keys below. Emit a fact only when the photo clearly shows it. A fact you are unsure about is worse than no fact.",
  "Value format: yes or no for yes/no keys, exactly one of the listed values for choices, plain digits without a unit for numbers, short English text otherwise.",
  "Use each key at most once, except roof_obstruction and the keys ending in _note.",
  "A part of the photo you cannot make out proves nothing. When the subject is a dark shape, blurred or mostly covered, emit no facts about its material, age, condition, cover or free space, and do not describe such details in the caption. Say what is wrong in the quality note instead.",
  "A photo of a screen or of a printed picture proves nothing about the house: emit no facts from it.",
  "Absence is hard to prove with one photo. Say no (no existing PV, no solar thermal, no wallbox, no tank) only when the photo shows the whole place where the thing would be and it is clearly not there. One roof side without modules does not prove the house has no PV, and a boiler close-up does not prove there is no tank: emit nothing then.",
  "main_fuse_rating_a comes only from the main fuses themselves or their label, in the service connection box or at the main switch of the meter cabinet. The current printed on a meter (for example 5(60) A or 10(100) A) and the rating of a single circuit breaker are not the main fuse.",
  "",
  factVocabularyForPrompt(PHOTO_FACT_GROUPS)
    .split("\n")
    .filter((line) => PHOTO_FACT_KEYS.includes(line.slice(0, line.indexOf(" ")) as FactKey))
    .join("\n"),
].join("\n");

/**
 * `screenPhotosAllowed` is for the demo visit only. There the "house" is a picture on a laptop, so a photo of
 * that screen is judged by what it shows. The rule in the system text stays as it is for every real visit.
 */
export function photoVisionPrompt(options: { screenPhotosAllowed?: boolean } = {}): string {
  if (!options.screenPhotosAllowed) return "Analyse this photo and reply with JSON.";
  return [
    "Analyse this photo and reply with JSON.",
    "This visit is a demonstration at a desk. When the photo shows a screen, a monitor or a printed picture, that is expected here and is not a flaw: judge the picture it displays as if the camera had been pointed at the real thing.",
    "Pick the category of what the picture shows (never document for that reason), describe that subject in the caption without mentioning the screen, and emit the facts the picture clearly shows.",
    "Being a photo of a screen does not make it unusable and does not lower the score. Ignore the edge of the screen, its pixel pattern and its surroundings. Report blur, glare, dark and a hidden subject only when they keep an installer from making out the subject itself.",
  ].join("\n");
}

export const PhotoVisionReplySchema = z.object({
  category: PhotoCategorySchema,
  /** How sure the model is about the category. Low values send the photo to the strong model. */
  categoryConfidence: z.number().min(0).max(1),
  caption: z.string(),
  quality: z.object({
    blur: z.boolean(),
    glare: z.boolean(),
    dark: z.boolean(),
    finger: z.boolean(),
    partlyHidden: z.boolean(),
    usable: z.boolean(),
    score: z.number().min(0).max(1),
    note: z.string(),
  }),
  readableText: z.array(ReadableTextSchema),
  facts: z.array(z.object({ key: z.enum(PHOTO_FACT_KEYS as [FactKey, ...FactKey[]]), value: z.string(), confidence: z.number().min(0).max(1) })),
});
export type PhotoVisionReply = z.infer<typeof PhotoVisionReplySchema>;
