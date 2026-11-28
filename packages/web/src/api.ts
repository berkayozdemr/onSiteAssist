/** Small fetch helper for the backend. All paths start with /api. In development Vite proxies them to :8787. */
import {
  ItemUpdateSchema,
  MeasureProposalSchema,
  RoofLookupResultSchema,
  SaveMeasurementResultSchema,
  OpsSummarySchema,
  OutreachReplySchema,
  StartRunResultSchema,
  UploadPhotosResultSchema,
  UploadTranscriptResultSchema,
  VisitDetailSchema,
  VisitSummarySchema,
  type CreateVisitBody,
  type HumanEdit,
  type MeasureKey,
  type RoofLookupBody,
  type SaveMeasurementBody,
  type OutreachBody,
} from "@onsite/shared";
import { z } from "zod";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the API and checks the reply against a schema from @onsite/shared. */
export async function api<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check the connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "message" in body ? String(body.message) : response.statusText;
    // The session ran out, or the code was changed. AccessGate listens and shows the sign-in form again.
    if (response.status === 401 && body && typeof body === "object" && "error" in body && body.error === "sign_in_required") {
      window.dispatchEvent(new Event(SIGN_IN_REQUIRED_EVENT));
    }
    throw new ApiError(response.status, message);
  }
  return schema.parse(body);
}

export const SIGN_IN_REQUIRED_EVENT = "svc:sign-in-required";
const SessionSchema = z.object({ required: z.boolean(), signedIn: z.boolean(), smsLogin: z.boolean().default(false), codeLogin: z.boolean().default(true) });
export type Session = z.infer<typeof SessionSchema>;
const ChallengeSchema = z.object({ challenge: z.string(), expiresInSeconds: z.number() });
export const getSession = () => api("/api/auth/session", SessionSchema);
export const signIn = (code: string) => api("/api/auth/login", SessionSchema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
export const signOut = () => api("/api/auth/logout", SessionSchema, { method: "POST" });
/** AccessGate sends this when the sign-in state changes. `detail` is true when there is a session to sign out of. */
export const SESSION_CHANGED_EVENT = "svc:session-changed";
/** Sends a sign-in code by SMS. The reply is the same for a number that is not on the list. */
export const requestSmsCode = (phone: string) =>
  api("/api/auth/sms/request", ChallengeSchema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
export const checkSmsCode = (challenge: string, code: string) =>
  api("/api/auth/sms/check", SessionSchema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ challenge, code }) });

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const visitPath = (visitId: string) => `/api/visits/${encodeURIComponent(visitId)}`;

export const listVisits = () => api("/api/visits", VisitSummarySchema.array());
export const createVisit = (body: CreateVisitBody) => api("/api/visits", VisitSummarySchema, json("POST", body));
export const getVisit = (visitId: string) => api(visitPath(visitId), VisitDetailSchema);
export const startRun = (visitId: string) => api(`${visitPath(visitId)}/run`, StartRunResultSchema, { method: "POST" });
export const editItem = (visitId: string, itemId: string, edit: HumanEdit) =>
  api(`${visitPath(visitId)}/items/${encodeURIComponent(itemId)}`, ItemUpdateSchema, json("PATCH", edit));
export const removeSlotPhoto = (visitId: string, itemId: string, partId: string, photoId: string) =>
  api(`${visitPath(visitId)}/items/${encodeURIComponent(itemId)}/parts/${encodeURIComponent(partId)}/photos/${encodeURIComponent(photoId)}`, ItemUpdateSchema, {
    method: "DELETE",
  });

/** Bulk upload. When every file of a batch is turned down the server answers 400 with the reasons, which is still a result. */
export async function uploadPhotos(visitId: string, files: File[]) {
  const form = new FormData();
  for (const file of files) form.append("photos", file, file.name);
  let response: Response;
  try {
    response = await fetch(`${visitPath(visitId)}/photos`, { method: "POST", body: form });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check the connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  const result = UploadPhotosResultSchema.safeParse(body);
  if (result.success) return result.data;
  throw new ApiError(response.status, body && typeof body === "object" && "message" in body ? String(body.message) : "The upload failed. Try again.");
}

export const uploadTranscript = (visitId: string, transcript: unknown) => api(`${visitPath(visitId)}/transcript`, UploadTranscriptResultSchema, json("POST", transcript));

/** A photo, or with `width` a thumbnail of that many pixels. `visitId` is kept in the signature for callers; the route needs only the photo id. */
export const photoUrl = (_visitId: string, photoId: string, width?: number) => `/api/photos/${encodeURIComponent(photoId)}${width ? `?w=${width}` : ""}`;
export const eventsUrl = (visitId: string, runId: string) => `${visitPath(visitId)}/events?runId=${encodeURIComponent(runId)}`;

/** Drafts or sends the SMS to the homeowner. See OutreachBodySchema for the three ways to call it. */
export const outreach = (visitId: string, body: OutreachBody) => api(`${visitPath(visitId)}/outreach`, OutreachReplySchema, json("POST", body));

/** The ops page: runs, failures, step timings, tokens and cost over the last `hours`. */
export const getOpsSummary = (hours: number) => api(`/api/ops/summary?hours=${hours}`, OpsSummarySchema);

/** Asks where the reference object and the distance are in a photo. Nothing is stored. */
export const proposeMeasurement = (visitId: string, photoId: string, key?: MeasureKey) =>
  api(`${visitPath(visitId)}/photos/${encodeURIComponent(photoId)}/measure`, MeasureProposalSchema, json("POST", key ? { key } : {}));
/** Saves one measurement: marked in a photo, or typed in. */
export const saveMeasurement = (visitId: string, body: SaveMeasurementBody) => api(`${visitPath(visitId)}/measurements`, SaveMeasurementResultSchema, json("POST", body));
/** Looks up the roof of the building at a position or address. With `save: true` the values are stored. */
export const lookupRoof = (visitId: string, body: RoofLookupBody) => api(`${visitPath(visitId)}/roof-data`, RoofLookupResultSchema, json("POST", body));
