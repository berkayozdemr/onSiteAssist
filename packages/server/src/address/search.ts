/**
 * The address search behind the "new visit" form: what the installer has typed so far in, a few matching
 * addresses in Germany, Austria and Switzerland out, each with its position.
 *
 * It asks a Photon server (https://photon.komoot.io, OpenStreetMap data). That needs no key, knows German
 * house numbers well, and its results may be stored, which the visit does. The browser never talks to Photon:
 * the request goes through this server, so Photon sees neither the installer's device nor who is signed in.
 *
 *   GET /api/address/search?q=Lindenweg 4 Buch   AddressSearchReply out
 */
import { ADDRESS_COUNTRIES, type AddressCountry, type AddressSearchReply, type AddressSuggestion } from "@onsite/shared";
import type { Handler } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import { HttpError } from "../errors";

/** Germany, Austria and Switzerland in one box: west, south, east, north. Hits from the rim (France, Czechia) are dropped by country. */
const DACH_BOX = "5.8,45.7,17.2,55.1";
/** The middle of Germany. Hits nearer to it rank a little higher, so Germany wins a tie. */
const BIAS = { lat: "51.2", lon: "10.4", zoom: "5" };
const MAX_SUGGESTIONS = 6;
const MIN_QUERY = 3;
const MAX_QUERY = 120;
const CACHE_MS = 10 * 60_000;

const text = z.string().optional();
const PhotonSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z
        .object({ type: text, name: text, street: text, housenumber: text, postcode: text, city: text, district: text, locality: text, county: text, countrycode: text })
        .partial(),
    }),
  ),
});

const clean = (value: string | undefined): string | null => value?.trim() || null;
const isCountry = (value: string | null): value is AddressCountry => (ADDRESS_COUNTRIES as readonly string[]).includes(value ?? "");

/** Turns Photon's reply into suggestions: houses and streets in the three countries, every address once. Exported for tests. */
export function toSuggestions(raw: unknown, limit = MAX_SUGGESTIONS): AddressSuggestion[] {
  const parsed = PhotonSchema.safeParse(raw);
  if (!parsed.success) return [];
  const seen = new Set<string>();
  const suggestions: AddressSuggestion[] = [];
  for (const { geometry, properties: p } of parsed.data.features) {
    // A house carries its street in `street`. A street is its own `name`.
    const street = clean(p.type === "street" ? p.name : p.street);
    const houseNumber = p.type === "street" ? null : clean(p.housenumber);
    const city = clean(p.city) ?? clean(p.district) ?? clean(p.county);
    const countryCode = clean(p.countrycode)?.toUpperCase() ?? null;
    if (!street || !city || !isCountry(countryCode)) continue;
    const postalCode = clean(p.postcode);
    // A shop and the building it is in are two hits with one address.
    const key = [street, houseNumber, postalCode, city].join("|").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const district = clean(p.district);
    suggestions.push({
      street,
      houseNumber,
      postalCode,
      city,
      countryCode,
      latitude: geometry.coordinates[1],
      longitude: geometry.coordinates[0],
      district: district && district !== city ? district : null,
    });
    if (suggestions.length >= limit) break;
  }
  return suggestions;
}

export interface AddressSearch {
  readonly configured: boolean;
  /** Addresses that match what was typed, best first. An empty list when nothing matches. */
  search(query: string): Promise<AddressSuggestion[]>;
}

export function createAddressSearch(config: Config["addressSearch"], fetchFn: typeof fetch = fetch): AddressSearch {
  const cache = new Map<string, { at: number; suggestions: AddressSuggestion[] }>();

  return {
    configured: Boolean(config.url),

    async search(query) {
      if (!config.url) throw new HttpError(503, "The address search is switched off on this server.");
      const q = query.trim().replace(/\s+/g, " ").slice(0, MAX_QUERY);
      if (q.length < MIN_QUERY) return [];
      const cacheKey = q.toLowerCase();
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.at < CACHE_MS) return cached.suggestions;

      const url = new URL(config.url);
      url.searchParams.set("q", q);
      url.searchParams.set("lang", "de");
      // More than are shown: some are dropped as doubles or as hits outside the three countries.
      url.searchParams.set("limit", String(MAX_SUGGESTIONS * 2));
      url.searchParams.set("bbox", DACH_BOX);
      url.searchParams.append("layer", "house");
      url.searchParams.append("layer", "street");
      for (const [name, value] of Object.entries(BIAS)) url.searchParams.set(name, value);

      let response: Response;
      try {
        response = await fetchFn(url, { headers: { "User-Agent": "site-visit-copilot", Accept: "application/json" }, signal: AbortSignal.timeout(6000) });
      } catch {
        throw new HttpError(502, "The address search did not answer. Try again in a moment.");
      }
      if (!response.ok) throw new HttpError(502, "The address search is not available right now.");
      const suggestions = toSuggestions(await response.json().catch(() => null));
      if (cache.size > 500) cache.clear();
      cache.set(cacheKey, { at: Date.now(), suggestions });
      return suggestions;
    },
  };
}

export function addressSearchRoute(deps: { config: Config; search?: AddressSearch }): Handler {
  const search = deps.search ?? createAddressSearch(deps.config.addressSearch);
  return async (c) => {
    try {
      return c.json({ suggestions: await search.search(c.req.query("q") ?? "") } satisfies AddressSearchReply);
    } catch (error) {
      if (error instanceof HttpError) return c.json({ error: "unavailable", message: error.message }, error.status);
      throw error;
    }
  };
}
