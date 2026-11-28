/**
 * The integration API: how a CRM (Reonic's own, or any other) pushes visits in and hears back about them.
 *
 * For the CRM, with an API key in `Authorization: Bearer <key>`:
 *   PUT  /api/integration/v1/visits/:externalId          IntegrationVisitBody in, IntegrationVisit out (201 new, 200 changed)
 *   GET  /api/integration/v1/visits/:externalId          IntegrationVisit out
 *   GET  /api/integration/v1/visits/:externalId/export   the filled checklist (Output in schemas.ts)
 *   GET  /api/integration/v1/openapi.json                the OpenAPI description, no key needed
 *   GET  /api/integration/v1/docs                        a short page for developers, no key needed
 *
 * For admins, on the Admin page:
 *   GET    /api/admin/integrations                       IntegrationsReply
 *   POST   /api/admin/integrations                       SaveIntegrationBody in, IntegrationCreated out (the key is shown once)
 *   PUT    /api/admin/integrations/:id                   SaveIntegrationBody in, IntegrationsReply out
 *   POST   /api/admin/integrations/:id/rotate-key        IntegrationCreated out
 *   DELETE /api/admin/integrations/:id                   IntegrationsReply out
 *   POST   /api/admin/integrations/:id/test-webhook      WebhookDelivery out
 *
 * Back to the CRM, as a POST to the integration's webhook address: WebhookEnvelope, signed (see docs/integration-api.md).
 */
import { z } from "zod";
import { AddressCountrySchema, VisitAddressSchema } from "./address";
import { StatusCountsSchema } from "./api";
import { LeaveGapSchema } from "./leaveGate";
import { OutputItemSchema, OutputSchema, TimestampSchema, VisitIdSchema } from "./schemas";
import { VisitAssigneeSchema } from "./usersApi";

/** The CRM's own id of the appointment. It goes into the address of the request, so only characters that need no escaping. */
export const ExternalIdSchema = z.string().regex(/^[A-Za-z0-9._~:-]{1,128}$/);

/** The roles a CRM may give somebody. Admins are only made on the Admin page. */
export const IntegrationRoleSchema = z.enum(["installer", "consultant"]);

export const IntegrationCustomerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  /** Any spelling with the country code. Needed for the questions to the homeowner. */
  phone: z.string().trim().max(40).nullish(),
  email: z.email().max(200).nullish(),
  /** Two letters, for example "de". The assistant writes to the homeowner in this language. */
  language: z.string().trim().regex(/^[A-Za-z]{2}(-[A-Za-z]{2})?$/).nullish(),
});
export type IntegrationCustomer = z.infer<typeof IntegrationCustomerSchema>;

/** The address as the CRM has it. Without the position the server looks the address up itself. */
export const IntegrationAddressSchema = z.object({
  street: z.string().trim().min(1).max(120),
  houseNumber: z.string().trim().min(1).max(20).nullish(),
  postalCode: z.string().trim().min(1).max(12).nullish(),
  city: z.string().trim().min(1).max(120),
  countryCode: AddressCountrySchema.default("DE"),
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
});
export type IntegrationAddress = z.infer<typeof IntegrationAddressSchema>;

/** Who goes to the house. Matched to a user of the app by phone number first, then by email address. */
export const IntegrationInstallerSchema = z
  .object({
    phone: z.string().trim().max(40).nullish(),
    email: z.email().max(200).nullish(),
    name: z.string().trim().max(80).nullish(),
    /** Only used when the person is added as a new user. Left out: installer. */
    role: IntegrationRoleSchema.nullish(),
  })
  .refine((installer) => Boolean(installer.phone || installer.email), { message: "Give the installer's phone or email." });
export type IntegrationInstaller = z.infer<typeof IntegrationInstallerSchema>;

/** Body of PUT /api/integration/v1/visits/:externalId. The whole appointment, every time: a field left out is cleared. */
export const IntegrationVisitBodySchema = z.object({
  customer: IntegrationCustomerSchema,
  address: IntegrationAddressSchema.nullish(),
  /** When the installer is expected, with a time zone: 2026-12-03T09:00:00+01:00. */
  appointmentAt: z.iso.datetime({ offset: true }).nullish(),
  installer: IntegrationInstallerSchema.nullish(),
  /** A checklist template in Reonic's format. Left out, the standard checklist is used. */
  checklist: z.unknown().optional(),
  /** Shown in the visit list. Left out, the customer's name is shown. */
  title: z.string().trim().max(120).nullish(),
});
export type IntegrationVisitBody = z.infer<typeof IntegrationVisitBodySchema>;

export const IntegrationVisitStatusSchema = z.enum(["scheduled", "in_progress", "completed"]);

/** What went differently from what the CRM asked for. The visit was still saved. */
export const IntegrationWarningSchema = z.enum(["installer_not_found", "address_not_located", "previsit_needs_customer_phone"]);
export type IntegrationWarning = z.infer<typeof IntegrationWarningSchema>;

/** A visit as the CRM sees it. */
export const IntegrationVisitSchema = z.object({
  externalId: ExternalIdSchema,
  visitId: VisitIdSchema,
  /** The visit in the app, for the installer. */
  url: z.string(),
  status: IntegrationVisitStatusSchema,
  title: z.string(),
  customer: z.object({ name: z.string(), phone: z.string().nullable(), email: z.string().nullable(), language: z.string().nullable() }),
  address: VisitAddressSchema.nullable(),
  appointmentAt: TimestampSchema.nullable(),
  installer: VisitAssigneeSchema.nullable(),
  /** How many checklist items have each status. Null until the checklist was filled once. */
  progress: StatusCountsSchema.nullable(),
  completedAt: TimestampSchema.nullable(),
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
  /** Only in the reply to a PUT. */
  warnings: z.array(IntegrationWarningSchema).optional(),
  /**
   * Only in the reply to a PUT. "started": the questions to the homeowner went out with this call. "scheduled":
   * they go out later, by the appointment date or after the night. "off": nothing will be sent by itself.
   */
  previsitPrep: z.enum(["started", "scheduled", "off"]).optional(),
});
export type IntegrationVisit = z.infer<typeof IntegrationVisitSchema>;

// ---------------------------------------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------------------------------------

export const WEBHOOK_EVENTS = ["visit.completed", "visit.reopened", "visit.items_changed", "visit.checklist_exported"] as const;
export const WebhookEventSchema = z.enum(WEBHOOK_EVENTS);
export type WebhookEvent = z.infer<typeof WebhookEventSchema>;

export const WebhookEnvelopeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("visit.completed"), data: z.object({ visit: IntegrationVisitSchema, completedAt: TimestampSchema, overrideReason: z.string().nullable(), openGaps: z.array(LeaveGapSchema) }) }),
  z.object({ type: z.literal("visit.reopened"), data: z.object({ visit: IntegrationVisitSchema }) }),
  z.object({ type: z.literal("visit.items_changed"), data: z.object({ visit: IntegrationVisitSchema, items: z.record(z.string(), OutputItemSchema) }) }),
  z.object({ type: z.literal("visit.checklist_exported"), data: z.object({ visit: IntegrationVisitSchema, checklist: OutputSchema }) }),
  z.object({ type: z.literal("ping"), data: z.object({ message: z.string() }) }),
]).and(z.object({ id: z.string(), createdAt: TimestampSchema, integrationId: z.string() }));
export type WebhookEnvelope = z.infer<typeof WebhookEnvelopeSchema>;

/** One webhook that was sent, or given up on. */
export const WebhookDeliverySchema = z.object({
  deliveryId: z.string(),
  event: z.string(),
  visitId: z.string().nullable(),
  ok: z.boolean(),
  /** The HTTP status of the last try. Null when the address did not answer at all. */
  status: z.number().int().nullable(),
  attempts: z.number().int(),
  error: z.string().nullable(),
  at: TimestampSchema,
});
export type WebhookDelivery = z.infer<typeof WebhookDeliverySchema>;

// ---------------------------------------------------------------------------------------------------------
// Admin page
// ---------------------------------------------------------------------------------------------------------

export const IntegrationSchema = z.object({
  integrationId: z.string(),
  name: z.string(),
  /** The first characters of the key, to tell keys apart. The key itself is not stored. */
  keyPrefix: z.string(),
  webhookUrl: z.string().nullable(),
  /** Signs every webhook, so the CRM can check where it came from. */
  webhookSecret: z.string().nullable(),
  events: z.array(WebhookEventSchema),
  /** Send the questions to the homeowner by itself for an appointment that has the customer's phone number. */
  autoPrep: z.boolean(),
  /** How many days before the appointment the questions go out. Null: as soon as the appointment comes in. */
  prepDaysBefore: z.number().int().min(1).max(30).nullable(),
  /** Add an installer the CRM names and the app does not know yet as a user. */
  createUsers: z.boolean(),
  createdAt: TimestampSchema,
  recentDeliveries: z.array(WebhookDeliverySchema),
});
export type Integration = z.infer<typeof IntegrationSchema>;

export const IntegrationsReplySchema = z.object({ integrations: z.array(IntegrationSchema) });
export type IntegrationsReply = z.infer<typeof IntegrationsReplySchema>;

export const SaveIntegrationBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  webhookUrl: z.string().trim().max(500).nullish(),
  events: z.array(WebhookEventSchema).optional(),
  autoPrep: z.boolean().optional(),
  prepDaysBefore: z.number().int().min(1).max(30).nullish(),
  createUsers: z.boolean().optional(),
});
export type SaveIntegrationBody = z.infer<typeof SaveIntegrationBodySchema>;

/** Reply of creating an integration or rotating its key. This is the only time the key is readable. */
export const IntegrationCreatedSchema = IntegrationsReplySchema.extend({ integrationId: z.string(), apiKey: z.string() });
export type IntegrationCreated = z.infer<typeof IntegrationCreatedSchema>;
