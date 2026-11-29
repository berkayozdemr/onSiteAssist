/**
 * Step 7: risk flags. Code only, no AI, so a flag fires every time and not most of the time.
 * One rule per FlagRuleId, see architecture section 3, "Risk flag rules". The two open thresholds come from
 * config.pipeline.risk and switch the numeric part of their rule off while undefined.
 *
 * The rules lean to the safe side: one fact that points at a risk is enough, also when another source says
 * the opposite or the photo is poor. A planner would rather check a flag than be surprised on site.
 */
import type { Answer, Fact, FactKey, Flag, FlagLevel, FlagRuleId, FlatChecklist } from "@onsite/shared";
import type { Config } from "../config";
import { UNVERIFIED_MAX_CONFIDENCE } from "../prompts/untrusted";
import { currentFacts, optionRange, toEvidence, unique } from "./evidence";

/** Below this distance to the neighbour the outdoor unit's noise needs a closer look. Used when the threshold is not configured. */
const DEFAULT_NEIGHBOUR_DISTANCE_M = 10;

type RuleInput = {
  /** Current facts with this key, optionally with this value only. */
  facts: (key: FactKey, value?: string) => Fact[];
  /** The smallest number among the facts of a key, with the facts that say it. */
  lowest: (key: FactKey) => { value: number; facts: Fact[] } | null;
  flat: FlatChecklist;
  answers: Answer[];
  factsById: Map<string, Fact>;
  thresholds: Config["pipeline"]["risk"];
};
type RuleResult = { text: string; evidence: Fact[] } | null;
type Rule = { ruleId: FlagRuleId; level: FlagLevel; check: (input: RuleInput) => RuleResult };

const list = (parts: string[]) => (parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

/** What is planned that draws a lot of current. */
function plannedLoads({ facts }: RuleInput): { names: string[]; evidence: Fact[] } {
  const heatPump = facts("heat_pump_planned", "yes");
  const wallbox = facts("wallbox_planned", "yes");
  return { names: [...(heatPump.length ? ["a heat pump"] : []), ...(wallbox.length ? ["a wallbox"] : [])], evidence: [...heatPump, ...wallbox] };
}

export const RISK_RULES: Rule[] = [
  {
    ruleId: "possible_asbestos",
    level: "high",
    check: ({ facts }) => {
      const evidence = facts("roof_material", "fibre_cement");
      if (evidence.length === 0) return null;
      return { text: "Possible asbestos: the roof is corrugated fibre cement (Eternit). Have it checked before anyone works on the roof.", evidence };
    },
  },
  {
    ruleId: "old_meter_cabinet",
    level: "high",
    check: ({ facts }) => {
      const signs: [string, Fact[]][] = [
        ["on a wooden board", facts("meter_cabinet_wooden_board", "yes")],
        ["with screw-in fuses", facts("screw_fuses_present", "yes")],
        ["with no free meter space", facts("meter_cabinet_free_space", "no")],
      ];
      const stated = facts("meter_cabinet_replacement_needed", "yes");
      const found = signs.filter(([, evidence]) => evidence.length > 0);
      if (found.length === 0 && stated.length === 0) return null;
      const text = found.length > 0 ? `Old meter cabinet ${list(found.map(([name]) => name))}: replacement likely needed.` : "Meter cabinet has to be replaced, as stated during the visit.";
      return { text, evidence: [...found.flatMap(([, evidence]) => evidence), ...stated] };
    },
  },
  {
    ruleId: "weak_main_fuse",
    level: "medium",
    check: (input) => {
      const planned = plannedLoads(input);
      if (planned.names.length === 0) return null;
      const what = `${list(planned.names)} ${planned.names.length > 1 ? "are" : "is"} planned`;
      const rating = input.lowest("main_fuse_rating_a");
      if (rating) {
        const limit = input.thresholds.mainFuseMinAmps;
        if (limit === undefined || rating.value >= limit) return null;
        return { text: `Weak main fuse: ${rating.value} A is below ${limit} A, and ${what}.`, evidence: [...rating.facts, ...planned.evidence] };
      }
      const closed = input.facts("service_box_cover", "closed");
      if (closed.length === 0) return null;
      return { text: `Main fuse rating unknown: the service connection box was photographed closed, and ${what}.`, evidence: [...closed, ...planned.evidence] };
    },
  },
  {
    ruleId: "no_hot_water_tank",
    level: "medium",
    check: ({ facts }) => {
      const heatPump = facts("heat_pump_planned", "yes");
      const supply = facts("hot_water_supply");
      const hasTank = supply.some((fact) => fact.value === "storage_tank") || facts("hot_water_tank_visible", "yes").length > 0;
      if (heatPump.length === 0 || supply.length === 0 || hasTank) return null;
      const how = unique(supply.map((fact) => (fact.value === "combi_boiler" ? "a combi boiler" : "an instantaneous heater")));
      return { text: `No hot water tank: hot water comes from ${list(how)}, so the heat pump will likely need a new tank.`, evidence: [...supply, ...heatPump] };
    },
  },
  {
    ruleId: "heat_pump_near_neighbours",
    level: "medium",
    check: (input) => {
      const limit = input.thresholds.neighbourDistanceM ?? DEFAULT_NEIGHBOUR_DISTANCE_M;
      const measured = input.lowest("hp_neighbour_distance_m");
      if (measured && measured.value < limit) {
        return { text: `Heat pump close to neighbours: about ${measured.value} m to the nearest building. Check the noise limits.`, evidence: measured.facts };
      }
      // The same rule on the checklist answer, so it also fires when a person picked the option by hand.
      for (const answer of input.answers) {
        if (answer.type !== "Radio" || !answer.value || answer.status === "hidden") continue;
        const item = input.flat.items.find((candidate) => candidate.itemId === answer.itemId);
        const range = optionRange(answer.value.text);
        if (!item || !/neighbou?r/i.test(item.title) || !range || range.max > limit) continue;
        return {
          text: `Heat pump close to neighbours: the distance is given as "${answer.value.text.trim()}". Check the noise limits.`,
          evidence: answer.evidenceFactIds.flatMap((id) => input.factsById.get(id) ?? []),
        };
      }
      return null;
    },
  },
  {
    ruleId: "existing_pv_or_solar_thermal",
    level: "info",
    check: ({ facts }) => {
      const pv = facts("existing_pv", "yes");
      const thermal = facts("solar_thermal_present", "yes");
      if (pv.length === 0 && thermal.length === 0) return null;
      const what = list([...(pv.length ? ["a PV system"] : []), ...(thermal.length ? ["a solar thermal system"] : [])]);
      return { text: `Existing system: there is already ${what}. It changes the roof layout and the grid registration.`, evidence: [...pv, ...thermal, ...(pv.length ? facts("existing_pv_details") : [])] };
    },
  },
  {
    ruleId: "existing_wallbox",
    level: "info",
    check: ({ facts }) => {
      const evidence = facts("existing_wallbox", "yes");
      return evidence.length > 0 ? { text: "Existing wallbox: plan the new system around it and count it in the load.", evidence } : null;
    },
  },
  {
    ruleId: "tight_access",
    level: "medium",
    check: (input) => {
      const limit = input.thresholds.passageMinWidthCm;
      const width = input.lowest("narrowest_passage_width_cm");
      const narrow = width && limit !== undefined && width.value < limit ? width : null;
      const stairs = input.facts("steep_stairs", "yes");
      if (!narrow && stairs.length === 0) return null;
      const reasons = [...(narrow ? [`the narrowest passage is ${narrow.value} cm, below ${limit} cm`] : []), ...(stairs.length ? ["the way in has steep stairs"] : [])];
      return { text: `Tight access: ${list(reasons)}. Check that the indoor unit can be brought in.`, evidence: [...(narrow?.facts ?? []), ...stairs] };
    },
  },
  {
    ruleId: "possible_listed_building",
    level: "medium",
    check: ({ facts }) => {
      const facade = [...facts("facade_style", "half_timbered"), ...facts("facade_style", "historic")];
      // Nothing to flag when someone already said the building is listed: then it is known, not a surprise.
      if (facade.length === 0 || facts("building_listed", "yes").length > 0) return null;
      const style = facade.some((fact) => fact.value === "half_timbered") ? "half-timbered" : "historic";
      const said = facts("building_listed", "no");
      return {
        text: `Possible listed building: the facade looks ${style}, but ${said.length > 0 ? "the building was said not to be listed" : "heritage protection was not confirmed"}. Check before planning PV.`,
        evidence: [...facade, ...said],
      };
    },
  },
];

export function riskFlags(input: { flat: FlatChecklist; facts: Fact[]; answers: Answer[]; thresholds: Config["pipeline"]["risk"] }): Flag[] {
  // A spoken fact that code could not verify (prompts/untrusted.ts) waits for a person. Until then it neither
  // raises a flag nor takes one away.
  const current = currentFacts(input.facts).filter((fact) => !(fact.source.type === "transcript" && fact.confidence <= UNVERIFIED_MAX_CONFIDENCE));
  const ruleInput: RuleInput = {
    facts: (key, value) => current.filter((fact) => fact.key === key && (value === undefined || fact.value === value)),
    lowest: (key) => {
      const numbers = current.filter((fact) => fact.key === key && Number.isFinite(Number(fact.value)));
      if (numbers.length === 0) return null;
      const value = Math.min(...numbers.map((fact) => Number(fact.value)));
      return { value, facts: numbers.filter((fact) => Number(fact.value) === value) };
    },
    flat: input.flat,
    answers: input.answers,
    factsById: new Map(current.map((fact) => [fact.factId, fact])),
    thresholds: input.thresholds,
  };

  return RISK_RULES.flatMap((rule) => {
    const result = rule.check(ruleInput);
    if (!result) return [];
    const evidence = unique(result.evidence);
    return [{ ruleId: rule.ruleId, level: rule.level, text: result.text, evidence: evidence.map(toEvidence), evidenceFactIds: evidence.map((fact) => fact.factId) }];
  });
}
