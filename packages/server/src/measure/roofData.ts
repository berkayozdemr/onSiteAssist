/**
 * Roof data for one building from the Google Solar API: roof area, the area modules fit on, how many fit,
 * and pitch and direction of every roof face. The consultant stands at the house, so the phone's position
 * is enough to find it; an address works too when the Geocoding API is enabled for the same key.
 *
 * The API is read with a loose schema: every field may be missing, and what is missing stays null.
 */
import type { RoofData, RoofFace, RoofOrientation } from "@onsite/shared";
import { z } from "zod";
import type { Config } from "../config";
import { HttpError } from "../errors";
import { log } from "../log";

const SOLAR_URL = "https://solar.googleapis.com/v1/buildingInsights:findClosest";
const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";
/** A face flatter than this counts as a flat roof. */
const FLAT_BELOW_DEG = 5;
/** Slivers (dormer cheeks, porch roofs) are left out of the list of faces. */
const MIN_FACE_M2 = 4;

const num = z.number().optional();
const LatLng = z.object({ latitude: z.number(), longitude: z.number() });
const Stats = z.object({ areaMeters2: num, groundAreaMeters2: num }).partial();
const BuildingInsightsSchema = z.object({
  center: LatLng.optional(),
  imageryDate: z.object({ year: num }).partial().optional(),
  imageryQuality: z.string().optional(),
  solarPotential: z
    .object({
      maxArrayPanelsCount: num,
      maxArrayAreaMeters2: num,
      panelCapacityWatts: num,
      wholeRoofStats: Stats.optional(),
      roofSegmentStats: z.array(z.object({ pitchDegrees: num, azimuthDegrees: num, stats: Stats.optional() })).optional(),
    })
    .optional(),
});

export type Position = { latitude: number; longitude: number };

export interface RoofDataClient {
  readonly configured: boolean;
  /** The building closest to the position. Throws HttpError 404 when there is none nearby. */
  lookup(position: Position): Promise<RoofData>;
  /** An address as a position. Throws HttpError 404 when it is not found. */
  geocode(address: string): Promise<Position>;
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/** Compass direction of a roof face. 0 is north, 90 east, 180 south, 270 west. */
export function orientationOf(azimuthDeg: number, pitchDeg: number): RoofOrientation {
  if (pitchDeg < FLAT_BELOW_DEG) return "flat";
  const azimuth = ((azimuthDeg % 360) + 360) % 360;
  if (azimuth >= 157.5 && azimuth < 202.5) return "south";
  if (azimuth >= 112.5 && azimuth < 157.5) return "south_east";
  if (azimuth >= 202.5 && azimuth < 247.5) return "south_west";
  if (azimuth >= 45 && azimuth < 112.5) return "east";
  if (azimuth >= 247.5 && azimuth < 315) return "west";
  return "north";
}

/** Metres between two positions. Exact enough for "is this the house I am standing at". */
export function distanceMetres(a: Position, b: Position): number {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  const y = (b.latitude - a.latitude) * rad;
  return Math.hypot(x, y) * 6_371_000;
}

/** Turns the API reply into RoofData. Exported for tests. */
export function toRoofData(raw: unknown, asked: Position): RoofData {
  const data = BuildingInsightsSchema.parse(raw);
  const potential = data.solarPotential;
  const center = data.center ?? asked;

  const faces: RoofFace[] = (potential?.roofSegmentStats ?? [])
    .flatMap((segment) => {
      const areaM2 = segment.stats?.areaMeters2;
      if (areaM2 === undefined || areaM2 < MIN_FACE_M2 || segment.pitchDegrees === undefined) return [];
      const azimuthDeg = segment.azimuthDegrees ?? 0;
      return [{ areaM2: round1(areaM2), pitchDeg: Math.round(segment.pitchDegrees), azimuthDeg: Math.round(azimuthDeg), orientation: orientationOf(azimuthDeg, segment.pitchDegrees) }];
    })
    .sort((a, b) => b.areaM2 - a.areaM2);

  // The face PV goes on first: the largest one that does not point north. Two similar faces to the east and
  // to the west make an east-west roof.
  const main = faces.find((face) => face.orientation !== "north") ?? faces[0] ?? null;
  const opposite = main && (main.orientation === "east" || main.orientation === "west") ? faces.find((face) => face.orientation === (main.orientation === "east" ? "west" : "east")) : undefined;
  const orientation: RoofOrientation | null = main ? (opposite && opposite.areaM2 >= 0.6 * main.areaM2 ? "east_west" : main.orientation) : null;

  const modules = potential?.maxArrayPanelsCount;
  const watts = potential?.panelCapacityWatts;
  return {
    latitude: center.latitude,
    longitude: center.longitude,
    distanceM: Math.round(distanceMetres(asked, center)),
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${center.latitude.toFixed(6)},${center.longitude.toFixed(6)}`,
    imageryYear: data.imageryDate?.year ?? null,
    imageryQuality: data.imageryQuality ?? null,
    roofAreaM2: potential?.wholeRoofStats?.areaMeters2 !== undefined ? round1(potential.wholeRoofStats.areaMeters2) : null,
    usableAreaM2: potential?.maxArrayAreaMeters2 !== undefined ? round1(potential.maxArrayAreaMeters2) : null,
    maxModules: modules !== undefined ? Math.round(modules) : null,
    moduleWatts: watts ?? null,
    maxKwp: modules !== undefined && watts !== undefined ? round1((modules * watts) / 1000) : null,
    pitchDeg: main ? main.pitchDeg : null,
    orientation,
    faces,
  };
}

/** North and east steps in metres around a point that has no building within Google's reach. */
const NEARBY: readonly (readonly [number, number])[] = [[40, 0], [0, 40], [-40, 0], [0, -40]];

function offset(position: Position, northM: number, eastM: number): Position {
  const latitude = position.latitude + northM / 111_320;
  const longitude = position.longitude + eastM / (111_320 * Math.cos((position.latitude * Math.PI) / 180));
  return { latitude: Number(latitude.toFixed(7)), longitude: Number(longitude.toFixed(7)) };
}

const GoogleErrorSchema = z.object({ error: z.object({ status: z.string().optional(), message: z.string().optional(), details: z.array(z.object({ reason: z.string().optional() }).passthrough()).optional() }) });

/** What Google said went wrong, for the log. Never holds the key. */
function errorText(body: unknown): string {
  const parsed = GoogleErrorSchema.safeParse(body);
  if (!parsed.success) return "";
  const { status, message, details } = parsed.data.error;
  return [status, details?.find((detail) => detail.reason)?.reason, message].filter(Boolean).join(": ").slice(0, 300);
}

/** A line for the consultant when Google refuses the key or the project, or null when the reply is something else. */
function refusal(reply: { status: number; body: unknown }): string | null {
  const text = errorText(reply.body);
  if (/API_KEY_INVALID|API key not valid/.test(text)) return "The roof data key is not valid. Check GOOGLE_MAPS_API_KEY and deploy again.";
  if (/API_KEY_SERVICE_BLOCKED|SERVICE_DISABLED|has not been used|is disabled/.test(text)) return "The Solar API is not enabled for the roof data key. Enable it in the Google Cloud project and allow it in the key's API restrictions.";
  if (/BILLING/i.test(text)) return "The Google Cloud project of the roof data key has no billing account, which the Solar API needs.";
  if (reply.status === 401 || reply.status === 403) return "The roof data key was refused. Check that the Solar API is enabled for it.";
  if (reply.status === 429) return "The roof data quota is used up for now. Try again later, or type the values in.";
  return null;
}

export function createRoofDataClient(config: Config["maps"], fetchFn: typeof fetch = fetch): RoofDataClient {
  const key = config.apiKey;
  const cache = new Map<string, { at: number; roof: RoofData }>();

  const getJson = async (url: string): Promise<{ status: number; body: unknown }> => {
    let response: Response;
    try {
      response = await fetchFn(url, { signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new HttpError(502, "The roof data service did not answer. Try again in a moment.");
    }
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const requireKey = (): string => {
    if (!key) throw new HttpError(503, "Roof data is not set up on this server (GOOGLE_MAPS_API_KEY is missing).");
    return key;
  };

  const remember = (cacheKey: string, roof: RoofData) => {
    if (cache.size > 200) cache.clear();
    cache.set(cacheKey, { at: Date.now(), roof });
  };

  return {
    configured: Boolean(key),

    async lookup(position) {
      const apiKey = requireKey();
      const cacheKey = `${position.latitude.toFixed(5)},${position.longitude.toFixed(5)}`;
      const cached = cache.get(cacheKey);
      if (cached && Date.now() - cached.at < 10 * 60_000) return cached.roof;

      const url = (at: Position, quality: string, expanded: boolean) =>
        `${SOLAR_URL}?location.latitude=${at.latitude}&location.longitude=${at.longitude}&requiredQuality=${quality}${expanded ? "&experiments=EXPANDED_COVERAGE" : ""}&key=${encodeURIComponent(apiKey)}`;
      /** One point: the widest coverage first, then the plain request, which is what a server without the experiment knows. */
      const ask = async (at: Position) => {
        const wide = await getJson(url(at, "BASE", true));
        if (wide.status === 200 || refusal(wide) !== null) return wide;
        const plain = await getJson(url(at, "LOW", false));
        return plain.status === 200 || wide.status === 404 ? plain : wide;
      };

      let reply = await ask(position);
      if (reply.status === 404) {
        // Google only answers for a building whose centre is within about 50 m. An address point often sits at the
        // street or the front door, so the four points 40 m around it are asked too, and the nearest building wins.
        const around = await Promise.all(NEARBY.map(([north, east]) => ask(offset(position, north, east))));
        const hits = around.flatMap((entry) => (entry.status === 200 ? [toRoofData(entry.body, position)] : [])).sort((x, y) => x.distanceM - y.distanceM);
        if (hits[0]) {
          remember(cacheKey, hits[0]);
          return hits[0];
        }
        reply = around.find((entry) => entry.status !== 404) ?? reply;
      }
      if (reply.status !== 200) log.warn("Solar API gave no roof", { event: "roof_data_failed", status: reply.status, reason: errorText(reply.body), at: `${position.latitude.toFixed(4)},${position.longitude.toFixed(4)}` });
      if (reply.status === 404) throw new HttpError(404, "No building with roof data within 50 m of this point. Use the full address with house number or stand at the house, or type the values in.");
      const refused = refusal(reply);
      if (refused) throw new HttpError(503, refused);
      if (reply.status !== 200) throw new HttpError(502, "The roof data service returned an error. Try again in a moment.");

      const roof = toRoofData(reply.body, position);
      remember(cacheKey, roof);
      return roof;
    },

    async geocode(address) {
      const apiKey = requireKey();
      const reply = await getJson(`${GEOCODE_URL}?address=${encodeURIComponent(address)}&region=de&key=${encodeURIComponent(apiKey)}`);
      const parsed = z
        .object({
          status: z.string(),
          error_message: z.string().optional(),
          results: z.array(z.object({ types: z.array(z.string()).optional(), geometry: z.object({ location: z.object({ lat: z.number(), lng: z.number() }), location_type: z.string().optional() }) })).optional(),
        })
        .safeParse(reply.body);
      if (!parsed.success || reply.status !== 200) {
        log.warn("Geocoding API gave no position", { event: "roof_geocode_failed", status: reply.status, reason: errorText(reply.body) });
        throw new HttpError(502, "The address search returned an error. Use the phone's position instead.");
      }
      if (parsed.data.status === "REQUEST_DENIED") {
        log.warn("Geocoding API refused the key", { event: "roof_geocode_failed", status: reply.status, reason: parsed.data.error_message ?? "no reason given" });
        throw new HttpError(503, "Address search is not enabled for the roof data key (Geocoding API). Use the phone's position instead.");
      }
      const result = parsed.data.results?.[0];
      if (!result) throw new HttpError(404, "This address was not found.");
      // A town or a street without a number is a point in the middle of it, not a house.
      const types = result.types ?? [];
      const exact = result.geometry.location_type === "ROOFTOP" || result.geometry.location_type === "RANGE_INTERPOLATED" || types.some((type) => type === "street_address" || type === "premise" || type === "subpremise");
      if (result.geometry.location_type !== undefined && !exact) throw new HttpError(400, "Type the full address with street and house number, so the right roof is found.");
      return { latitude: result.geometry.location.lat, longitude: result.geometry.location.lng };
    },
  };
}
