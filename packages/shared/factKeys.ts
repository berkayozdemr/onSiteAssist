/**
 * The fixed fact vocabulary.
 *
 * A fact is one small claim about the house or the customer, for example `roof_material = fibre_cement`.
 * Step 2 (photos) and step 4 (transcript) may only emit facts whose key is listed here. Steps 5 to 7 only
 * read facts, so this list is the contract between "understanding the input" and "filling the checklist".
 *
 * How a value is written (always a string, see `Fact.value` in schemas.ts):
 *   boolean  "yes" or "no". If it cannot be told, emit no fact at all.
 *   enum     exactly one of `values`.
 *   number   digits with a dot as decimal separator and no unit, for example "35" or "10.8". The unit is `unit`.
 *   text     short free text in English, for example a meter number or a model name.
 *
 * To add a key: add it here, mention it in the PR description, and nothing else needs to change. Removing or
 * renaming a key breaks other modules, so ask in the project chat first.
 */

export type FactValueKind = "boolean" | "enum" | "number" | "text";

export type FactGroup = "wishes" | "building" | "roof" | "electrical" | "heating" | "heat_pump_site" | "customer";

export type FactKeySpec = {
  kind: FactValueKind;
  group: FactGroup;
  /** What the fact means. This text is also given to Gemini in the prompts. */
  description: string;
  /** Allowed values, for kind "enum" only. */
  values?: readonly string[];
  /** Unit of the number, for kind "number" only. */
  unit?: string;
};

const bool = (group: FactGroup, description: string) => ({ kind: "boolean", group, description }) as const;
const text = (group: FactGroup, description: string) => ({ kind: "text", group, description }) as const;
const num = (group: FactGroup, unit: string, description: string) =>
  ({ kind: "number", group, unit, description }) as const;
const oneOf = <const V extends readonly string[]>(group: FactGroup, values: V, description: string) =>
  ({ kind: "enum", group, values, description }) as const;

export const FACT_KEYS = {
  // --- wishes: what the customer wants. Mostly from the transcript.
  pv_planned: bool("wishes", "The customer wants a PV system."),
  heat_pump_planned: bool("wishes", "The customer wants a heat pump."),
  wallbox_planned: bool("wishes", "The customer wants a wallbox."),
  battery_planned: bool("wishes", "The customer wants a battery storage."),
  pv_desired_size_kwp: num("wishes", "kWp", "Desired or planned PV system size."),
  pv_size_as_much_as_possible: bool("wishes", "The customer wants as much PV as the roof allows."),
  smart_energy_management_wanted: bool("wishes", "The customer wants smart energy management."),
  project_timing_months: num("wishes", "months", "In how many months the project should be carried out. 0 means as soon as possible."),
  competing_offer_received: bool("wishes", "The customer has, or is getting, an offer from a competitor."),
  customer_wish_other: text("wishes", "Any other wish of the customer, one wish per fact."),

  // --- building
  property_type: oneOf(
    "building",
    ["single_family_house", "multi_family_house", "semi_detached_house", "apartment", "barn", "garage"],
    "Type of the property.",
  ),
  ownership: oneOf("building", ["owner_occupier", "owner_only", "not_owner"], "Whether the customer owns and lives in the building."),
  building_listed: bool("building", "The building is listed (heritage protection), as stated by someone."),
  facade_style: oneOf("building", ["half_timbered", "historic", "conventional"], "What the facade looks like. Used for the possible-listed-building flag."),
  scaffolding_possible: bool("building", "Scaffolding can be put up."),
  scaffolding_clearance_cm: num("building", "cm", "Free width where the scaffolding has to stand."),
  building_note: text("building", "Anything else about the building, one note per fact."),

  // --- roof
  roof_material: oneOf(
    "roof",
    ["clay_tile", "concrete_tile", "fibre_cement", "slate", "metal", "bitumen", "other"],
    "Roof covering material. Corrugated fibre cement (Eternit) is fibre_cement.",
  ),
  tile_type: oneOf("roof", ["beaver_tail", "flat_tile", "pantile", "frankfurt_pan", "other"], "Shape of the roof tile."),
  roof_pitch_deg: num("roof", "degrees", "Roof pitch."),
  roof_usable_area_m2: num("roof", "m2", "Total roof area that can carry PV modules, all faces to cover added up."),
  roof_orientation: oneOf("roof", ["south", "south_east", "south_west", "east", "west", "east_west", "north", "flat"], "Compass direction the main PV roof face points to."),
  roof_obstruction: text("roof", "Something on the roof that limits PV: dormer, chimney, skylight, shading. One per fact."),
  existing_pv: bool("roof", "There is already a PV system, including balcony solar."),
  existing_pv_details: text("roof", "Details of the existing PV system: kWp, inverter type, year."),
  solar_thermal_present: bool("roof", "There is a solar thermal system."),
  roof_area_m2: num("roof", "m2", "Area of the whole roof, all faces added up, measured along the slope."),
  pv_max_modules: num("roof", "modules", "How many standard PV modules fit on the roof, according to roof data."),
  pv_max_kwp: num("roof", "kWp", "The largest PV system that fits on the roof, according to roof data."),

  // --- electrical
  meter_cabinet_wooden_board: bool("electrical", "The meters are mounted on a wooden board, not in a modern cabinet."),
  screw_fuses_present: bool("electrical", "The cabinet has screw-in fuses (Diazed, Neozed)."),
  meter_cabinet_free_space: bool("electrical", "The cabinet has a free meter space."),
  meter_cabinet_replacement_needed: bool("electrical", "Someone states the meter cabinet has to be replaced."),
  meter_cabinet_number: text("electrical", "Number or label of the meter cabinet."),
  meter_number: text("electrical", "Meter number as printed on the meter."),
  meter_reading_kwh: num("electrical", "kWh", "Meter reading."),
  meter_register: oneOf("electrical", ["1.8.0", "2.8.0"], "OBIS register shown on the meter display: 1.8.0 is consumption, 2.8.0 is feed-in."),
  meter_location: text("electrical", "Where the meter is, for example basement or hallway."),
  active_meter_count: num("electrical", "meters", "How many meters are active."),
  meters_need_merging: bool("electrical", "Meters have to be merged into one."),
  meter_change_needed: bool("electrical", "The meter has to be changed."),
  separate_heat_pump_meter_wanted: bool("electrical", "A separate meter for the heat pump should be applied for."),
  main_fuse_rating_a: num("electrical", "A", "Rating of the main fuse per phase, for example 35 for 3 x 35 A."),
  service_box_cover: oneOf("electrical", ["open", "closed"], "Whether the service connection box was photographed open or closed."),
  existing_wallbox: bool("electrical", "There is already a wallbox."),
  cable_run_length_m: num("electrical", "m", "Length of the cable run from the meter cabinet to the new device (inverter, heat pump or wallbox)."),
  grid_fee_module: oneOf("electrical", ["module_1", "module_2"], "Chosen option for reduced grid fees under § 14a EnWG."),
  control_box_connection: oneOf("electrical", ["eebus", "relay_contact"], "How the device connects to the control box."),

  // --- heating
  heating_fuel: oneOf(
    "heating",
    ["gas", "oil", "electric", "district_heating", "wood_pellets", "heat_pump", "other"],
    "Fuel of the current heating system.",
  ),
  heating_brand: text("heating", "Brand of the current heating system, from the nameplate or the talk."),
  heating_model: text("heating", "Model of the current heating system, from the nameplate."),
  heating_year: num("heating", "year", "Year the current heating system was built."),
  heating_output_kw: num("heating", "kW", "Rated output of the current heating system."),
  hot_water_supply: oneOf(
    "heating",
    ["storage_tank", "instantaneous_heater", "combi_boiler"],
    "How hot water is made. A house can have more than one, so there can be several facts.",
  ),
  hot_water_tank_visible: bool("heating", "A hot water storage tank is visible in a photo."),
  hot_water_note: text("heating", "Anything else about hot water."),

  // --- heat_pump_site
  narrowest_passage_width_cm: num("heat_pump_site", "cm", "Width of the narrowest passage on the way to the installation room."),
  lowest_passage_height_cm: num("heat_pump_site", "cm", "Height of the lowest passage on the way to the installation room."),
  steep_stairs: bool("heat_pump_site", "The way in has steep or difficult stairs."),
  hp_indoor_location: text("heat_pump_site", "Where the indoor unit will go."),
  hp_outdoor_location: text("heat_pump_site", "Where the outdoor unit will go."),
  hp_neighbour_distance_m: num("heat_pump_site", "m", "Distance from the outdoor unit to the nearest neighbouring building."),
  hp_wall_clearance_cm: num("heat_pump_site", "cm", "Free width at the spot where the heat pump's outdoor unit will stand."),
  pipe_run_length_m: num("heat_pump_site", "m", "Length of the pipe run between the heat pump's outdoor and indoor unit."),
  wall_penetration_note: text("heat_pump_site", "Anything about the wall penetration, for example wall thickness."),
  indoor_note: text("heat_pump_site", "Anything else noticeable indoors."),
  outdoor_note: text("heat_pump_site", "Anything else about the outdoor area."),

  // --- customer
  customer_date_of_birth: text("customer", "Date of birth of the contract holder, as ISO date YYYY-MM-DD when possible."),
} as const satisfies Record<string, FactKeySpec>;

export type FactKey = keyof typeof FACT_KEYS;

/** All keys as a non-empty tuple, ready for `z.enum(FACT_KEY_LIST)`. */
export const FACT_KEY_LIST = Object.keys(FACT_KEYS) as [FactKey, ...FactKey[]];

/**
 * Facts that step 6 always compares across sources, even when no checklist item asks for them.
 * See architecture section 3, step 6.
 */
export const CROSS_CHECK_KEYS = ["heating_fuel", "roof_material", "main_fuse_rating_a", "hot_water_supply"] as const satisfies readonly FactKey[];

export const BOOLEAN_VALUES = ["yes", "no"] as const;

export function factKeySpec(key: FactKey): FactKeySpec {
  return FACT_KEYS[key];
}

/** True when `value` is written the way the key's kind requires. Use it to drop bad model output. */
export function isValidFactValue(key: FactKey, value: string): boolean {
  const spec: FactKeySpec = FACT_KEYS[key];
  switch (spec.kind) {
    case "boolean":
      return value === "yes" || value === "no";
    case "enum":
      return spec.values?.includes(value) ?? false;
    case "number":
      return /^-?\d+(\.\d+)?$/.test(value);
    case "text":
      return value.trim().length > 0;
  }
}

/** Short readable form used in the output JSON evidence, for example "tile_type = beaver_tail". */
export function factLabel(fact: { key: FactKey; value: string }): string {
  return `${fact.key} = ${fact.value}`;
}

/** The vocabulary as plain text for a Gemini prompt, one key per line. */
export function factVocabularyForPrompt(groups?: readonly FactGroup[]): string {
  return FACT_KEY_LIST.filter((key) => !groups || groups.includes(FACT_KEYS[key].group))
    .map((key) => {
      const spec: FactKeySpec = FACT_KEYS[key];
      const allowed =
        spec.kind === "boolean" ? "yes | no" : spec.kind === "enum" ? (spec.values ?? []).join(" | ") : spec.kind === "number" ? `number in ${spec.unit}` : "text";
      return `${key} (${allowed}): ${spec.description}`;
    })
    .join("\n");
}
