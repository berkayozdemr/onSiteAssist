/** Small fetch helper for the backend. All paths start with /api. In development Vite proxies them to :8787. */
import {
  type SaveSettingsBody,
  AddressSearchReplySchema,
  AdminSettingsSchema,
  IntegrationCreatedSchema,
  IntegrationsReplySchema,
  ItemUpdateSchema,
  WebhookDeliverySchema,
  MeasureProposalSchema,
  RoofLookupResultSchema,
  SaveMeasurementResultSchema,
  OpsSummarySchema,
  EvalSummarySchema,
  OutreachReplySchema,
  PrevisitReplySchema,
  StartRunResultSchema,
  UploadPhotosResultSchema,
  UploadTranscriptResultSchema,
  UsersReplySchema,
  RoleSchema,
  VisitClosureSchema,
  VisitDetailSchema,
  VisitSummarySchema,
  type CreateVisitBody,
  type HumanEdit,
  type MeasureKey,
  type RoofLookupBody,
  type SaveMeasurementBody,
  type OutreachBody,
  type SaveIntegrationBody,
  type SaveUserBody,
  type PrevisitBody,
} from "@onsite/shared";
import { z } from "zod";
import { reportNetwork } from "./offline/network";

/** A call with no signal of its own is given up after this long. On a dying signal a request can otherwise hang for minutes. */
const TIMEOUT_MS = 30_000;

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** For a form the server turned down: what is wrong, by field. */
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Calls the API and checks the reply against a schema from @onsite/shared. */
export async function api<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    // A TypeError is the browser saying the request never got through. A caller's own signal firing (a camera
    // hint that is no longer needed, or Gemini being slow) says nothing about the network.
    if (error instanceof TypeError || !init?.signal) reportNetwork(false);
    throw new ApiError(0, "Cannot reach the server. Check the connection and try again.");
  }
  reportNetwork(true);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body && typeof body === "object" && "message" in body ? String(body.message) : response.statusText;
    // The session ran out, or the code was changed. AccessGate listens and shows the sign-in form again.
    if (response.status === 401 && body && typeof body === "object" && "error" in body && body.error === "sign_in_required") {
      window.dispatchEvent(new Event(SIGN_IN_REQUIRED_EVENT));
    }
    const fields = body && typeof body === "object" && "fields" in body && body.fields && typeof body.fields === "object" ? (body.fields as Record<string, string>) : {};
    throw new ApiError(response.status, message, fields);
  }
  return schema.parse(body);
}

export const SIGN_IN_REQUIRED_EVENT = "svc:sign-in-required";
const SessionSchema = z.object({
  required: z.boolean(),
  signedIn: z.boolean(),
  smsLogin: z.boolean().default(false),
  codeLogin: z.boolean().default(true),
  /** What the signed-in person may see. Only an admin gets the ops page, the test visits and the admin page. */
  role: RoleSchema.nullable().default(null),
  name: z.string().nullable().default(null),
  /** A line the operator wants shown on the sign-in page (LOGIN_HINT). Only sent while nobody is signed in. */
  loginHint: z.string().nullable().default(null),
  /** True when the server runs in demo mode: no sign-in, and changes to users and settings are refused. */
  demo: z.boolean().default(false),
});
export type Session = z.infer<typeof SessionSchema>;
const ChallengeSchema = z.object({ challenge: z.string(), expiresInSeconds: z.number() });
export const getSession = () => api("/api/auth/session", SessionSchema);
export const signIn = (code: string) => api("/api/auth/login", SessionSchema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
export const signOut = () => api("/api/auth/logout", SessionSchema, { method: "POST" });
/** Sends a sign-in code by SMS. The reply is the same for a number that is not on the list. */
export const requestSmsCode = (phone: string) =>
  api("/api/auth/sms/request", ChallengeSchema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone }) });
export const checkSmsCode = (challenge: string, code: string) =>
  api("/api/auth/sms/check", SessionSchema, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ challenge, code }) });

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const visitPath = (visitId: string) => `/api/visits/${encodeURIComponent(visitId)}`;

export const listVisits = () => api("/api/visits", VisitSummarySchema.array());
export const createVisit = (body: CreateVisitBody) => api("/api/visits", VisitSummarySchema, json("POST", body));
/** Demo mode only: a visit with the bundled test photos and transcript, with its run already started. */
export const createDemoVisit = () => api("/api/demo-visit", VisitSummarySchema, { method: "POST" });
export const getVisit = (visitId: string) => api(visitPath(visitId), VisitDetailSchema);
export const startRun = (visitId: string) => api(`${visitPath(visitId)}/run`, StartRunResultSchema, { method: "POST" });
export const editItem = (visitId: string, itemId: string, edit: HumanEdit) =>
  api(`${visitPath(visitId)}/items/${encodeURIComponent(itemId)}`, ItemUpdateSchema, json("PATCH", edit));
export const removeSlotPhoto = (visitId: string, itemId: string, partId: string, photoId: string) =>
  api(`${visitPath(visitId)}/items/${encodeURIComponent(itemId)}/parts/${encodeURIComponent(partId)}/photos/${encodeURIComponent(photoId)}`, ItemUpdateSchema, {
    method: "DELETE",
  });

/** Marks the visit done. Without a reason the server answers 409 while a must-have photo or answer is open. */
export const finishVisit = (visitId: string, overrideReason?: string) => api(`${visitPath(visitId)}/finish`, VisitClosureSchema, json("POST", overrideReason ? { overrideReason } : {}));
export const reopenVisit = (visitId: string) => api(`${visitPath(visitId)}/reopen`, VisitClosureSchema, { method: "POST" });

/** Bulk upload. When every file of a batch is turned down the server answers 400 with the reasons, which is still a result. */
export async function uploadPhotos(visitId: string, files: File[], timeoutMs = 90_000) {
  const form = new FormData();
  for (const file of files) form.append("photos", file, file.name);
  let response: Response;
  try {
    response = await fetch(`${visitPath(visitId)}/photos`, { method: "POST", body: form, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    reportNetwork(false);
    throw new ApiError(0, "Cannot reach the server. Check the connection and try again.");
  }
  reportNetwork(true);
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

/** Starts the pre-visit prep: the assistant asks the homeowner a few questions before the visit. */
export const startPrevisit = (visitId: string, body: PrevisitBody) => api(`${visitPath(visitId)}/previsit`, PrevisitReplySchema, json("POST", body));

/** The ops page: runs, failures, step timings, tokens and cost over the last `hours`. */
export const getOpsSummary = (hours: number) => api(`/api/ops/summary?hours=${hours}`, OpsSummarySchema);
/** The accuracy page: what the test runs scored, before and after. */
export const getEvalSummary = () => api("/api/eval/summary", EvalSummarySchema);

/** Asks where the reference object and the distance are in a photo. Nothing is stored. */
export const proposeMeasurement = (visitId: string, photoId: string, key?: MeasureKey) =>
  api(`${visitPath(visitId)}/photos/${encodeURIComponent(photoId)}/measure`, MeasureProposalSchema, json("POST", key ? { key } : {}));
/** Saves one measurement: marked in a photo, or typed in. */
export const saveMeasurement = (visitId: string, body: SaveMeasurementBody) => api(`${visitPath(visitId)}/measurements`, SaveMeasurementResultSchema, json("POST", body));
/** Addresses in Germany, Austria and Switzerland that match what was typed. `signal` drops a search the next keystroke replaced. */
export const searchAddress = (query: string, signal?: AbortSignal) => api(`/api/address/search?q=${encodeURIComponent(query)}`, AddressSearchReplySchema, { signal });
/** Looks up the roof of the building at a position or address. With `save: true` the values are stored. */
export const lookupRoof = (visitId: string, body: RoofLookupBody) => api(`${visitPath(visitId)}/roof-data`, RoofLookupResultSchema, json("POST", body));
/** The admin page: who may sign in, and with which role. Every call answers with the new list. */
export const listUsers = () => api("/api/admin/users", UsersReplySchema);
export const saveUser = (user: SaveUserBody) => api("/api/admin/users", UsersReplySchema, json("PUT", user));
export const removeUser = (phone: string) => api(`/api/admin/users/${encodeURIComponent(phone)}`, UsersReplySchema, { method: "DELETE" });
/** The admin page: settings that can be changed without a deploy. */
export const getAdminSettings = () => api("/api/admin/settings", AdminSettingsSchema);
export const saveAdminSettings = (body: SaveSettingsBody) => api("/api/admin/settings", AdminSettingsSchema, json("PUT", body));

/** The admin page: CRM integrations, their API keys and webhooks. Every call but the test answers with the new list. */
export const listIntegrations = () => api("/api/admin/integrations", IntegrationsReplySchema);
/** The reply holds the API key. It cannot be read again later. */
export const createIntegration = (body: SaveIntegrationBody) => api("/api/admin/integrations", IntegrationCreatedSchema, json("POST", body));
export const saveIntegration = (integrationId: string, body: SaveIntegrationBody) => api(`/api/admin/integrations/${encodeURIComponent(integrationId)}`, IntegrationsReplySchema, json("PUT", body));
export const rotateIntegrationKey = (integrationId: string) => api(`/api/admin/integrations/${encodeURIComponent(integrationId)}/rotate-key`, IntegrationCreatedSchema, { method: "POST" });
export const removeIntegration = (integrationId: string) => api(`/api/admin/integrations/${encodeURIComponent(integrationId)}`, IntegrationsReplySchema, { method: "DELETE" });
/** Sends a test webhook now. Waits for the receiver, so it gets a longer timeout than other calls. */
export const testIntegrationWebhook = (integrationId: string) =>
  api(`/api/admin/integrations/${encodeURIComponent(integrationId)}/test-webhook`, WebhookDeliverySchema, { method: "POST", signal: AbortSignal.timeout(20_000) });
