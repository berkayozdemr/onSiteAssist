/**
 * The routes of the measuring tool. Shapes are in @onsite/shared (measure.ts).
 *   POST /api/visits/:id/photos/:photoId/measure   where are the reference object and the distance (a proposal)
 *   POST /api/visits/:id/measurements              save one measurement: marked in a photo, or typed in
 *   POST /api/visits/:id/roof-data                 look up the roof of the building, and save it with save: true
 */
import { MeasureProposalBodySchema, RoofLookupBodySchema, SaveMeasurementBodySchema, type MeasureProposal, type RoofLookupResult, type SaveMeasurementResult } from "@onsite/shared";
import type { Context, Handler } from "hono";
import type { Config } from "../config";
import { HttpError } from "../errors";
import type { Partners } from "../partners";
import { photoAspect, proposeMeasurement } from "./propose";
import { createRoofDataClient, type RoofDataClient } from "./roofData";
import { draftFromBody, draftsFromRoof, saveMeasurements } from "./save";

type Deps = { config: Config; partners: Partners; roofData?: RoofDataClient };

const fail = (c: Context, error: unknown) => {
  if (error instanceof HttpError) return c.json({ error: error.status === 404 ? "not_found" : error.status === 400 ? "bad_request" : "unavailable", message: error.message }, error.status);
  throw error;
};

export function createMeasureRoutes(deps: Deps): { propose: Handler; save: Handler; roofData: Handler } {
  const { store } = deps.partners;
  const roofClient = deps.roofData ?? createRoofDataClient(deps.config.maps);

  const photoOf = async (visitId: string, photoId: string) => {
    const photo = await store.getPhoto(photoId);
    if (!photo || photo.visitId !== visitId) throw new HttpError(404, "Photo not found in this visit.");
    return photo;
  };

  const propose: Handler = async (c) => {
    try {
      const body = MeasureProposalBodySchema.safeParse(await c.req.json().catch(() => ({})));
      if (!body.success) throw new HttpError(400, "The request is not valid.");
      const photo = await photoOf(c.req.param("id")!, c.req.param("photoId")!);
      return c.json((await proposeMeasurement(deps.partners, photo, body.data.key)) satisfies MeasureProposal);
    } catch (error) {
      return fail(c, error);
    }
  };

  const save: Handler = async (c) => {
    try {
      const visitId = c.req.param("id")!;
      if (!(await store.getVisit(visitId))) throw new HttpError(404, "Visit not found.");
      const body = SaveMeasurementBodySchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new HttpError(400, "The measurement is not valid.");
      const aspect = body.data.method === "photo_reference" ? await photoAspect(deps.partners, await photoOf(visitId, body.data.photoId)) : 1;
      const result = await saveMeasurements(deps, visitId, [draftFromBody(body.data, aspect)]);
      return c.json(result satisfies SaveMeasurementResult, 201);
    } catch (error) {
      return fail(c, error);
    }
  };

  const roofData: Handler = async (c) => {
    try {
      const visitId = c.req.param("id")!;
      const visit = await store.getVisit(visitId);
      if (!visit) throw new HttpError(404, "Visit not found.");
      const body = RoofLookupBodySchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) throw new HttpError(400, "Send a position or an address.");
      const { latitude, longitude, address, visitAddress } = body.data;
      if (visitAddress && !visit.address && (latitude === undefined || longitude === undefined)) throw new HttpError(400, "This visit has no address. Use the phone's position, or type the address.");
      // The position stored with the visit's address needs no geocoding: it was picked from the address search.
      const position =
        latitude !== undefined && longitude !== undefined ? { latitude, longitude }
        : visitAddress && visit.address ? { latitude: visit.address.latitude, longitude: visit.address.longitude }
        : address ? await roofClient.geocode(address)
        : null;
      if (!position) throw new HttpError(400, "Send a position or an address.");
      const roof = await roofClient.lookup(position);
      const saved = body.data.save ? await saveMeasurements(deps, visitId, draftsFromRoof(roof)) : null;
      return c.json({ roof, saved } satisfies RoofLookupResult, saved ? 201 : 200);
    } catch (error) {
      return fail(c, error);
    }
  };

  return { propose, save, roofData };
}
