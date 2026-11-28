import { AddressSearchReplySchema, VisitSummarySchema, formatAddress } from "@onsite/shared";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { fromRow, toRow } from "../partners/clickhouseRows";
import { prepGreeting } from "../outreach/previsit";
import { fakeDeps, fakeFetch, jsonResponse } from "../testing/fakes";
import { createVisitRoutes } from "../visits/routes";
import { addressSearchRoute, createAddressSearch, toSuggestions } from "./search";

const feature = (properties: Record<string, string>, coordinates: [number, number]) => ({ type: "Feature", properties, geometry: { type: "Point", coordinates } });
const de = { country: "Deutschland", countrycode: "DE" };

/** Shaped like a real reply of photon.komoot.io for "Lindenweg 4 Buchholz", plus the cases that must be dropped. */
const PHOTON_REPLY = {
  type: "FeatureCollection",
  features: [
    feature({ type: "house", housenumber: "4", street: "Lindenweg", district: "Seppensen", city: "Buchholz in der Nordheide", postcode: "21244", ...de }, [9.849509, 53.2861611]),
    // A shop in the same building: the same address a second time.
    feature({ type: "house", name: "Bäckerei", housenumber: "4", street: "Lindenweg", district: "Seppensen", city: "Buchholz in der Nordheide", postcode: "21244", ...de }, [9.8495, 53.2861]),
    feature({ type: "street", name: "Hauptstraße", district: "Herdern", city: "Freiburg im Breisgau", postcode: "79104", ...de }, [7.8651183, 48.0068539]),
    feature({ type: "house", housenumber: "10", street: "Bahnhofstrasse", district: "Altstadt", city: "Zürich", postcode: "8001", country: "Schweiz", countrycode: "CH" }, [8.5400375, 47.3681254]),
    // Inside the box around the three countries, and not in one of them.
    feature({ type: "house", housenumber: "1", street: "Rue de la Gare", city: "Strasbourg", postcode: "67000", country: "Frankreich", countrycode: "FR" }, [7.73, 48.58]),
    // Nothing to write on a letter.
    feature({ type: "house", housenumber: "7", city: "Irgendwo", ...de }, [10, 50]),
  ],
};

describe("address suggestions", () => {
  it("keeps houses and streets in Germany, Austria and Switzerland, every address once", () => {
    const suggestions = toSuggestions(PHOTON_REPLY);
    expect(suggestions.map(formatAddress)).toEqual(["Lindenweg 4, 21244 Buchholz in der Nordheide", "Hauptstraße, 79104 Freiburg im Breisgau", "Bahnhofstrasse 10, 8001 Zürich, Schweiz"]);
    expect(suggestions[0]).toMatchObject({ street: "Lindenweg", houseNumber: "4", postalCode: "21244", countryCode: "DE", latitude: 53.2861611, longitude: 9.849509, district: "Seppensen" });
    expect(suggestions[1]!.houseNumber).toBeNull();
    expect(toSuggestions({ unexpected: true })).toEqual([]);
    expect(toSuggestions(null)).toEqual([]);
  });

  it("asks Photon for German-language hits in the three countries, and remembers the answer", async () => {
    const photon = fakeFetch(() => jsonResponse(PHOTON_REPLY));
    const search = createAddressSearch({ url: "https://photon.example/api/" }, photon.fetchFn);
    expect(await search.search("  Lindenweg   4 Buch ")).toHaveLength(3);
    const url = new URL(photon.calls[0]!.url);
    expect(url.origin + url.pathname).toBe("https://photon.example/api/");
    expect(url.searchParams.get("q")).toBe("Lindenweg 4 Buch");
    expect(url.searchParams.get("lang")).toBe("de");
    expect(url.searchParams.getAll("layer")).toEqual(["house", "street"]);
    expect(url.searchParams.get("bbox")).toBe("5.8,45.7,17.2,55.1");
    await search.search("lindenweg 4 buch");
    expect(photon.calls).toHaveLength(1);
    // Two letters are not worth a request.
    expect(await search.search("Li")).toEqual([]);
    expect(photon.calls).toHaveLength(1);
  });

  it("answers the route with suggestions, and says so when the search is down or off", async () => {
    const app = (search: ReturnType<typeof createAddressSearch>) => new Hono().get("/api/address/search", addressSearchRoute({ config: fakeDeps().config, search }));
    const ok = await app(createAddressSearch({ url: "https://photon.example/api/" }, fakeFetch(() => jsonResponse(PHOTON_REPLY)).fetchFn)).request("/api/address/search?q=Lindenweg%204");
    expect(AddressSearchReplySchema.parse(await ok.json()).suggestions).toHaveLength(3);
    const down = await app(createAddressSearch({ url: "https://photon.example/api/" }, fakeFetch(() => new Response("busy", { status: 503 })).fetchFn)).request("/api/address/search?q=Lindenweg%204");
    expect(down.status).toBe(502);
    const off = await app(createAddressSearch({ url: undefined })).request("/api/address/search?q=Lindenweg%204");
    expect(off.status).toBe(503);
    expect(fakeDeps().config.addressSearch.url).toBe("https://photon.komoot.io/api/");
    expect(fakeDeps({ env: { ADDRESS_SEARCH_URL: "off" } }).config.addressSearch.url).toBeUndefined();
  });
});

describe("a visit with an address", () => {
  const address = { street: "Lindenweg", houseNumber: "4", postalCode: "21244", city: "Buchholz in der Nordheide", countryCode: "DE" as const, latitude: 53.2861611, longitude: 9.849509 };

  it("stores the address, names the visit after it, and still takes a visit without one", async () => {
    const deps = fakeDeps();
    const routes = createVisitRoutes(deps);
    const app = new Hono().post("/api/visits", routes.create);
    const post = (body: unknown) => app.request("/api/visits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const created = VisitSummarySchema.parse(await (await post({ address })).json());
    expect(created).toMatchObject({ name: "Lindenweg 4, Buchholz in der Nordheide", address });
    expect((await deps.store.getVisit(created.visitId))?.address).toEqual(address);

    expect(VisitSummarySchema.parse(await (await post({ name: "Familie Schmidt", address })).json()).name).toBe("Familie Schmidt");
    const plain = VisitSummarySchema.parse(await (await post({ name: "No address" })).json());
    expect(plain.address).toBeNull();
    expect((await post({ address: { ...address, countryCode: "FR" } })).status).toBe(400);
  });

  it("round-trips through the ClickHouse row, and reads a row from before the column as no address", () => {
    const visit = { visitId: "v_1", name: null, checklistJson: "{}", homeownerPhone: null, address, createdAt: "2026-11-28T16:00:00.000Z" };
    expect(fromRow.visit(toRow.visits(visit))).toMatchObject(visit);
    const { address_json: _dropped, ...older } = toRow.visits(visit);
    expect(fromRow.visit(older).address).toBeNull();
    expect(fromRow.visit({ ...older, address_json: "not json" }).address).toBeNull();
  });

  it("names the house in the pre-visit greeting", () => {
    expect(prepGreeting(3, "2026-12-01", "Lindenweg 4, Buchholz")).toMatch(/the visit on Tuesday,? 1 December at Lindenweg 4, Buchholz is quick/);
    expect(prepGreeting(3)).toContain("the upcoming visit is quick");
  });
});
