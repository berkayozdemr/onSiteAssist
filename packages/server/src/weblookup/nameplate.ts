/**
 * Nameplate lookup: search the heating brand and model read from a nameplate photo, and check the fuel the web
 * names against what the photos and the talk say.
 * Owner: partners thread. See architecture section 3, "Web lookups (Tavily)".
 *
 * The rule that matters: a web source never fills an item on its own. So a web fact is only stored when a
 * photo or transcript fact about the same thing already exists. Then it either confirms that fact or
 * contradicts it, and step 6 turns a contradiction into a conflict ("gas" in the talk, an oil boiler on the
 * nameplate). With no other evidence the result is reported but nothing is stored.
 *
 * The fuel is read from the search results by counting words, in code. No model is involved, so the same
 * results always give the same answer. Only the fuel is checked: rated output in search snippets is too often
 * that of a sibling model to be used as evidence.
 */
import { FACT_KEYS, newId, type Fact, type NameplateCheck } from "@onsite/shared";
import type { Partners } from "../partners";
import type { WebResult } from "../partners/tavily";

type Fuel = (typeof FACT_KEYS.heating_fuel.values)[number];

/** German and English words that name a fuel on a product page or data sheet. */
const FUEL_WORDS: Partial<Record<Fuel, RegExp>> = {
  gas: /gas[- ]?brennwert|gasbrennwert|erdgas|flüssiggas|gastherme|gaskessel|gasheizung|gas[- ]heiz|gas boiler|gas[- ]fired|gas condensing|natural gas/i,
  oil: /öl[- ]?brennwert|ölbrennwert|heizöl|ölkessel|ölheizung|öl[- ]heiz|oil boiler|oil[- ]fired|heating oil/i,
  wood_pellets: /pellet/i,
  heat_pump: /wärmepumpe|heat pump/i,
  district_heating: /fernwärme|district heating/i,
  electric: /elektroheizung|nachtspeicher|elektro[- ]?heizkessel|electric boiler/i,
};

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "");

/**
 * The fuel the results agree on, or null. Only results that mention the model count, each result votes once
 * per fuel it names, and the winner must have at least two votes and clearly more than the runner-up.
 */
export function fuelFromResults(model: string, results: WebResult[]): { fuel: Fuel; confidence: number; source: WebResult } | null {
  const needle = squash(model);
  if (needle.length < 3) return null;
  const votes = new Map<Fuel, WebResult[]>();
  for (const result of results) {
    const text = `${result.title} ${result.content}`;
    if (!squash(text).includes(needle)) continue;
    for (const [fuel, words] of Object.entries(FUEL_WORDS) as [Fuel, RegExp][]) {
      if (words.test(text)) votes.set(fuel, [...(votes.get(fuel) ?? []), result]);
    }
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1].length - a[1].length);
  const [winner, runnerUp] = ranked;
  if (!winner || winner[1].length < 2 || winner[1].length < 2 * (runnerUp?.[1].length ?? 0)) return null;
  const source = winner[1][0];
  if (!source) return null;
  return { fuel: winner[0], confidence: Math.min(0.8, 0.5 + 0.1 * winner[1].length), source };
}

export const nameplateCacheKey = (brand: string, model: string) => `nameplate:${brand} ${model}`.toLowerCase().replace(/\s+/g, " ");

/** Search results for one brand and model, from the web_lookups table when it was searched before. */
async function searchNameplate(partners: Pick<Partners, "store" | "tavily">, brand: string, model: string): Promise<WebResult[]> {
  const cacheKey = nameplateCacheKey(brand, model);
  const saved = await partners.store.getWebLookup(cacheKey).catch(() => null);
  if (saved) {
    try {
      return JSON.parse(saved.resultsJson) as WebResult[];
    } catch {
      // A broken cache row is ignored and overwritten below.
    }
  }
  const query = `${brand} ${model} Heizung Datenblatt Brennstoff`;
  const results = await partners.tavily.search(query, { maxResults: 6 });
  await partners.store.insert("web_lookups", [{ cacheKey, query, resultsJson: JSON.stringify(results) }]).catch(() => undefined);
  return results;
}

const live = (facts: Fact[]) => {
  const outdated = new Set(facts.map((fact) => fact.supersedes).filter(Boolean));
  return facts.filter((fact) => !outdated.has(fact.factId));
};

/**
 * Runs the check for a visit. `facts` are the visit's facts (store.listFacts). Stores at most one web fact, and
 * only when other evidence for the fuel exists. Never throws: any failure gives verdict "unavailable".
 */
export async function checkNameplate(partners: Pick<Partners, "store" | "tavily">, visitId: string, facts: Fact[]): Promise<NameplateCheck> {
  const current = live(facts);
  const fromPhoto = (key: "heating_brand" | "heating_model") => current.findLast((fact) => fact.key === key && fact.source.type === "photo");
  const brandFact = fromPhoto("heating_brand");
  const modelFact = fromPhoto("heating_model");
  const brand = brandFact?.value ?? null;
  const model = modelFact?.value ?? null;
  const empty = { brand, model, webFuel: null, sourceUrl: null, fact: null };
  if (!brand || !model || !modelFact) return { verdict: "no_nameplate", ...empty };

  let results: WebResult[];
  try {
    results = await searchNameplate(partners, brand, model);
  } catch {
    return { verdict: "unavailable", ...empty };
  }
  const found = fuelFromResults(model, results);
  if (!found) return { verdict: "inconclusive", ...empty, sourceUrl: results[0]?.url ?? null };

  const result = { brand, model, webFuel: found.fuel, sourceUrl: found.source.url };
  const others = current.filter((fact) => fact.key === "heating_fuel" && fact.source.type !== "web");
  if (others.length === 0) return { verdict: "no_other_evidence", ...result, fact: null };
  const verdict = others.every((fact) => fact.value === found.fuel) ? "confirms" : "contradicts";

  // The same lookup may run again after a fix. The web fact is stored once.
  const existing = current.find(
    (fact) => fact.key === "heating_fuel" && fact.source.type === "web" && fact.source.url === found.source.url && fact.value === found.fuel,
  );
  if (existing) return { verdict, ...result, fact: existing };

  const fact: Fact = {
    factId: newId("f"),
    visitId,
    key: "heating_fuel",
    value: found.fuel,
    confidence: found.confidence,
    source: {
      type: "web",
      url: found.source.url,
      title: found.source.title,
      ...(modelFact.source.type === "photo" ? { fromPhotoId: modelFact.source.photoId } : {}),
    },
    supersedes: null,
    createdAt: new Date().toISOString(),
  };
  try {
    await partners.store.insert("facts", [fact]);
  } catch {
    return { verdict: "unavailable", ...result, fact: null };
  }
  return { verdict, ...result, fact };
}
