/**
 * Who may use the app, and what they may see. Used by the sign-in routes and by /api/admin/users.
 *   admin       everything, including the ops page, the test visits and the user list
 *   installer   the visits
 *   consultant  the visits (the same rights as an installer today; the label is for the user list)
 */
import { z } from "zod";

export const RoleSchema = z.enum(["admin", "installer", "consultant"]);
export type Role = z.infer<typeof RoleSchema>;

export const UserSchema = z.object({
  /** With a plus and the country code: +491701234567. */
  phone: z.string(),
  name: z.string().nullable(),
  /** Lets a CRM name this person by email address when it assigns a visit (integrationApi.ts). Nobody signs in with it. */
  email: z.string().nullable().optional(),
  role: RoleSchema,
  /** Listed in ADMIN_PHONES on the server. Always an admin, and not removable from the app. */
  pinned: z.boolean(),
  /** The person who asked. */
  self: z.boolean(),
});
export type User = z.infer<typeof UserSchema>;

/** The user a visit is assigned to. `phone` has a plus and the country code. */
export const VisitAssigneeSchema = z.object({ phone: z.string(), name: z.string().nullable(), role: RoleSchema });
export type VisitAssignee = z.infer<typeof VisitAssigneeSchema>;

/** Reply of GET, PUT and DELETE /api/admin/users. */
export const UsersReplySchema = z.object({ users: UserSchema.array() });
export type UsersReply = z.infer<typeof UsersReplySchema>;

/** Body of PUT /api/admin/users: adds the number, or changes its name and role. */
export const SaveUserBodySchema = z.object({
  phone: z.string().min(6).max(40),
  name: z.string().trim().max(80).nullish(),
  /** Left out, the stored address is kept. Empty or null clears it. */
  email: z.union([z.email().max(200), z.literal("")]).nullish(),
  role: RoleSchema,
});
export type SaveUserBody = z.infer<typeof SaveUserBodySchema>;

/** Reply of GET and PUT /api/admin/settings: what an admin can change in the app. */
export const AdminSettingsSchema = z.object({
  /** How the homeowner can reach the company back: a phone number, an email address or both. Empty leaves the line out. */
  homeownerContact: z.string(),
  /** The server's HOMEOWNER_CONTACT setting, which counts until an admin saves a value. */
  homeownerContactDefault: z.string().nullable(),
});
export type AdminSettings = z.infer<typeof AdminSettingsSchema>;

/** Body of PUT /api/admin/settings. */
export const SaveSettingsBodySchema = z.object({ homeownerContact: z.string().trim().max(200).regex(/^[^\r\n]*$/) });
export type SaveSettingsBody = z.infer<typeof SaveSettingsBodySchema>;
