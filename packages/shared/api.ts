/**
 * What the visit routes answer with. Used by the server (packages/server/src/visits) and the checklist app.
 *
 *   POST  /api/visits                      CreateVisitBody in, VisitSummary out
 *   POST  /api/demo-visit                  demo mode only: VisitSummary out, 201 new or 200 a recent one again
 *   GET   /api/address/search?q=           AddressSearchReply out (address.ts)
 *   GET   /api/visits                      VisitSummary[]
 *   GET   /api/visits/:id                  VisitDetail
 *   POST  /api/visits/:id/photos           multipart field "photos" (many files), UploadPhotosResult out
 *   POST  /api/visits/:id/transcript       Transcript in (Reonic's format), UploadTranscriptResult out
 *   POST  /api/visits/:id/run              StartRunResult out, returns at once
 *   GET   /api/visits/:id/events           Server-Sent Events, one ProgressEvent per message, id = seq
 *   PATCH /api/visits/:id/items/:itemId    HumanEdit in, ItemUpdate out
 *   DELETE /api/visits/:id/items/:itemId/parts/:partId/photos/:photoId    ItemUpdate out
 *   POST  /api/visits/:id/finish           FinishVisitBody in, VisitClosure out, 409 FinishRefused while must-haves are open
 *   POST  /api/visits/:id/reopen           VisitClosure out
 */
import { z } from "zod";
import { VisitAddressSchema } from "./address";
import { MeasurementSchema } from "./measure";
import { FeasibilitySchema } from "./feasibility";
import { VisitClosureSchema } from "./leaveGate";
import { VisitAssigneeSchema } from "./usersApi";
import {
  ItemStatusSchema,
  OutputItemSchema,
  OutputSchema,
  OutreachRequestSchema,
  PhotoRecordSchema,
  RunIdSchema,
  SpeakerRoleSchema,
  TextOriginSchema,
  TimestampSchema,
  VisitIdSchema,
} from "./schemas";

/** The fixed id of the built-in sample visit. `POST /api/visits { sample: true }` creates it once. */
export const SAMPLE_VISIT_ID = "v_sample";

export const CreateVisitBodySchema = z.object({
  /** Shown in the visit list, for example the customer's name or the address. */
  name: z.string().trim().max(120).optional(),
  homeownerPhone: z.string().trim().max(40).optional(),
  /** The house the visit is at, as picked from the address search (see address.ts). */
  address: VisitAddressSchema.optional(),
  /** True loads the sample visit (photos, transcript and facts from the shared fixtures) instead of an empty one. */
  sample: z.boolean().optional(),
  /** A checklist template in Reonic's format. Left out, the example checklist is used. */
  checklist: z.unknown().optional(),
});
export type CreateVisitBody = z.infer<typeof CreateVisitBodySchema>;

/** The latest pipeline run of a visit, worked out from its stored progress events. */
export const RunStateSchema = z.object({
  runId: RunIdSchema,
  status: z.enum(["running", "completed", "failed"]),
  error: z.string().optional(),
});
export type RunState = z.infer<typeof RunStateSchema>;

/** How many items and photo slots have each status. Hidden ones are counted under `hidden` only. */
export const StatusCountsSchema = z.record(ItemStatusSchema, z.number().int());
export type StatusCounts = z.infer<typeof StatusCountsSchema>;

export const VisitSummarySchema = z.object({
  visitId: VisitIdSchema,
  name: z.string(),
  /** Null or absent for a visit created without an address. */
  address: VisitAddressSchema.nullable().optional(),
  createdAt: TimestampSchema,
  isSample: z.boolean(),
  /** True for a visit made with "Try a demo visit" (demo mode only): bundled test photos and transcript, a real run. */
  isDemo: z.boolean().optional(),
  photoCount: z.number().int(),
  segmentCount: z.number().int(),
  /** Null until a run has written answers. */
  counts: StatusCountsSchema.nullable(),
  flagCounts: z.object({ high: z.number().int(), medium: z.number().int(), info: z.number().int() }),
  run: RunStateSchema.nullable(),
  /** Set once the visit was marked done on the final check (see leaveGate.ts). Null or absent while it is open. */
  closure: VisitClosureSchema.nullable().optional(),
  /** When the installer is expected at the house. Set for a visit that came from the CRM (integrationApi.ts). */
  appointmentAt: TimestampSchema.nullable().optional(),
  /** The user the CRM assigned the visit to. */
  assignee: VisitAssigneeSchema.nullable().optional(),
  /** True when the person who asked is the assignee. */
  assignedToMe: z.boolean().optional(),
  /** True for a visit a CRM pushed in. Its address, customer and appointment are kept up to date from there. */
  fromCrm: z.boolean().optional(),
});
export type VisitSummary = z.infer<typeof VisitSummarySchema>;

/** A transcript segment as the evidence view needs it. */
export const SegmentViewSchema = z.object({
  segmentIndex: z.number().int(),
  speaker: z.string(),
  speakerRole: SpeakerRoleSchema,
  text: z.string(),
  timeSeconds: z.number().nullable(),
  origin: TextOriginSchema,
});
export type SegmentView = z.infer<typeof SegmentViewSchema>;

export const VisitDetailSchema = VisitSummarySchema.extend({
  /** The checklist template, in Reonic's format (`Checklist` in checklist.types.ts). */
  checklist: z.unknown(),
  /** The filled checklist. Null until a run has written answers. */
  output: OutputSchema.nullable(),
  photos: z.array(PhotoRecordSchema),
  segments: z.array(SegmentViewSchema),
  /** Needed to ask the homeowner by SMS. */
  homeownerPhone: z.string().nullable(),
  /** The current state of every homeowner request of the visit, newest first. */
  outreach: z.array(OutreachRequestSchema),
  /** The current measurements of the visit, newest first. See measure.ts. */
  measurements: z.array(MeasurementSchema).optional(),
  /** The on-site feasibility verdict. Null until facts or answers exist. Only on `GET /api/visits/:id`. */
  feasibility: FeasibilitySchema.nullable().optional(),
});
export type VisitDetail = z.infer<typeof VisitDetailSchema>;

export const UploadPhotosResultSchema = z.object({
  photos: z.array(PhotoRecordSchema),
  /** Files that were not stored, with the reason. */
  rejected: z.array(z.object({ fileName: z.string(), reason: z.string() })),
});
export type UploadPhotosResult = z.infer<typeof UploadPhotosResultSchema>;

export const UploadTranscriptResultSchema = z.object({ segmentCount: z.number().int() });
export type UploadTranscriptResult = z.infer<typeof UploadTranscriptResultSchema>;

export const StartRunResultSchema = z.object({ visitId: VisitIdSchema, runId: RunIdSchema });
export type StartRunResult = z.infer<typeof StartRunResultSchema>;

/** The new state of one item after a human edit. */
export const ItemUpdateSchema = z.object({
  itemId: z.string(),
  item: OutputItemSchema,
  /** The partial run that re-checks flags and show/hide after the edit, when one could be started. */
  runId: RunIdSchema.nullable().optional(),
});
export type ItemUpdate = z.infer<typeof ItemUpdateSchema>;
