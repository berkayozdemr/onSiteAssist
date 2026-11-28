/** Small fetch helper for the backend. All paths start with /api. In development Vite proxies them to :8787. */
import {
  ItemUpdateSchema,
  OutreachReplySchema,
  StartRunResultSchema,
  UploadPhotosResultSchema,
  UploadTranscriptResultSchema,
  VisitDetailSchema,
  VisitSummarySchema,
  type CreateVisitBody,
  type HumanEdit,
  type OutreachBody,
} from "@onsite/shared";
import type { z } from "zod";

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
    throw new ApiError(response.status, message);
  }
  return schema.parse(body);
}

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

export function uploadPhotos(visitId: string, files: File[]) {
  const form = new FormData();
  for (const file of files) form.append("photos", file, file.name);
  return api(`${visitPath(visitId)}/photos`, UploadPhotosResultSchema, { method: "POST", body: form });
}

export const uploadTranscript = (visitId: string, transcript: unknown) => api(`${visitPath(visitId)}/transcript`, UploadTranscriptResultSchema, json("POST", transcript));

export const photoUrl = (visitId: string, photoId: string) => `/api/photos/${encodeURIComponent(photoId)}?visitId=${encodeURIComponent(visitId)}`;
export const eventsUrl = (visitId: string, runId: string) => `${visitPath(visitId)}/events?runId=${encodeURIComponent(runId)}`;

/** Drafts or sends the SMS to the homeowner. See OutreachBodySchema for the three ways to call it. */
export const outreach = (visitId: string, body: OutreachBody) => api(`${visitPath(visitId)}/outreach`, OutreachReplySchema, json("POST", body));
