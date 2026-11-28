/**
 * One guidance link per risk rule, found with Tavily and then saved.
 * Owner: partners thread. See architecture section 3, "Web lookups (Tavily)".
 *
 * Step 7 calls `ruleSourceUrl(partners, ruleId)` to fill Flag.sourceUrl. The lookup order is: this server
 * copy's memory, the web_lookups table, then one Tavily search whose result is saved. So Tavily is asked once
 * per topic, not once per visit. Every function here returns null instead of throwing: a flag without a link is
 * still a flag.
 */
import type { FlagRuleId, RuleSource, RuleSourceTopic } from "@onsite/shared";
import type { Partners } from "../partners";
import type { WebResult } from "../partners/tavily";

type Topic = {
  /** German, because the rules and the guidance are German. */
  query: string;
  /** Official and trade sources are tried first. Without a hit there, the search runs again unrestricted. */
  domains: string[];
  /** A link that is known to be right. Used when Tavily is not configured or finds nothing. */
  fallback?: { url: string; title: string };
};

export const RULE_SOURCE_TOPICS: Record<RuleSourceTopic, Topic> = {
  possible_asbestos: {
    query: "Asbestzement Wellplatten Dach Photovoltaik Montage verboten Überdeckungsverbot TRGS 519",
    domains: ["baua.de", "umweltbundesamt.de", "bgbau.de", "dguv.de"],
  },
  old_meter_cabinet: {
    query: "Zählerschrank erneuern Photovoltaik Wärmepumpe Anforderungen VDE-AR-N 4100 Zählerplatz TAB",
    domains: ["vde.com", "bdew.de", "elektro.net", "verbraucherzentrale.de"],
  },
  weak_main_fuse: {
    query: "Hausanschluss Hauptsicherung zu klein Wärmepumpe Wallbox Leistungserhöhung Netzbetreiber",
    domains: ["verbraucherzentrale.de", "bdew.de", "adac.de", "waermepumpe.de"],
  },
  no_hot_water_tank: {
    query: "Wärmepumpe Warmwasser Speicher nötig bisher Durchlauferhitzer Kombitherme Umstellung",
    domains: ["verbraucherzentrale.de", "waermepumpe.de", "co2online.de"],
  },
  heat_pump_near_neighbours: {
    query: "Luftwärmepumpe Außeneinheit Abstand Nachbar Lärm TA Lärm Immissionsrichtwerte",
    domains: ["umweltbundesamt.de", "waermepumpe.de", "verbraucherzentrale.de"],
  },
  existing_pv_or_solar_thermal: {
    query: "bestehende Photovoltaikanlage erweitern Anmeldung Marktstammdatenregister Netzbetreiber",
    domains: ["marktstammdatenregister.de", "bundesnetzagentur.de", "verbraucherzentrale.de"],
  },
  existing_wallbox: {
    query: "bestehende Wallbox § 14a EnWG steuerbare Verbrauchseinrichtung Bestandsschutz",
    domains: ["bundesnetzagentur.de", "adac.de", "verbraucherzentrale.de"],
  },
  tight_access: {
    query: "Wärmepumpe Inneneinheit Einbringung Aufstellraum Mindestmaße Türbreite Planung",
    domains: ["waermepumpe.de", "verbraucherzentrale.de", "co2online.de"],
  },
  possible_listed_building: {
    query: "Photovoltaik Denkmalschutz Genehmigung denkmalgeschütztes Gebäude Solaranlage",
    domains: ["verbraucherzentrale.de", "umweltbundesamt.de", "energiewechsel.de"],
  },
  grid_fee_14a: {
    query: "§ 14a EnWG steuerbare Verbrauchseinrichtungen Netzentgelt Modul 1 Modul 2",
    domains: ["bundesnetzagentur.de", "gesetze-im-internet.de"],
    fallback: { url: "https://www.gesetze-im-internet.de/enwg_2005/__14a.html", title: "§ 14a EnWG, Gesetze im Internet" },
  },
};

export const ruleCacheKey = (topic: RuleSourceTopic) => `rule:${topic}`;

/** Per server copy. A miss is remembered for ten minutes so a missing key does not mean a search per flag. */
const memory = new Map<RuleSourceTopic, { source: RuleSource | null; at: number }>();
const MISS_TTL_MS = 10 * 60 * 1000;

function fromSaved(topic: RuleSourceTopic, resultsJson: string): RuleSource | null {
  try {
    const best = (JSON.parse(resultsJson) as WebResult[])[0];
    return best && /^https?:\/\//.test(best.url) ? { topic, url: best.url, title: best.title } : null;
  } catch {
    return null;
  }
}

export async function getRuleSource(partners: Pick<Partners, "store" | "tavily">, topic: RuleSourceTopic): Promise<RuleSource | null> {
  const remembered = memory.get(topic);
  if (remembered && (remembered.source || Date.now() - remembered.at < MISS_TTL_MS)) return remembered.source;

  const spec = RULE_SOURCE_TOPICS[topic];
  let source: RuleSource | null = null;
  try {
    const saved = await partners.store.getWebLookup(ruleCacheKey(topic));
    source = saved ? fromSaved(topic, saved.resultsJson) : null;
  } catch {
    // The table is a cache. Without it we simply search.
  }
  if (!source) {
    try {
      let results = await partners.tavily.search(spec.query, { maxResults: 3, includeDomains: spec.domains });
      if (results.length === 0) results = await partners.tavily.search(spec.query, { maxResults: 3 });
      const best = results[0];
      if (best) {
        source = { topic, url: best.url, title: best.title };
        await partners.store
          .insert("web_lookups", [{ cacheKey: ruleCacheKey(topic), query: spec.query, resultsJson: JSON.stringify(results) }])
          .catch(() => undefined);
      }
    } catch {
      // Tavily is an extra. No key or no network means no link.
    }
  }
  source ??= spec.fallback ? { topic, ...spec.fallback } : null;
  memory.set(topic, { source, at: Date.now() });
  return source;
}

/** For step 7: the link to put on a flag, or undefined. */
export async function ruleSourceUrl(partners: Pick<Partners, "store" | "tavily">, ruleId: FlagRuleId): Promise<string | undefined> {
  return (await getRuleSource(partners, ruleId))?.url;
}

/** All topics that have a link. Looks up the missing ones, so calling this once after a deploy fills the cache. */
export async function listRuleSources(partners: Pick<Partners, "store" | "tavily">): Promise<RuleSource[]> {
  const topics = Object.keys(RULE_SOURCE_TOPICS) as RuleSourceTopic[];
  const sources = await Promise.all(topics.map((topic) => getRuleSource(partners, topic)));
  return sources.filter((source): source is RuleSource => source !== null);
}

export function clearRuleSourceMemory(): void {
  memory.clear();
}
