/**
 * Request and reply shapes of the partner routes: the homeowner loop (Vonage), voice notes and camera speech
 * (Gradium) and the web lookups (Tavily). Kept in their own file so schemas.ts stays the core contract.
 */
import { z } from "zod";
import { FactSchema, FlagRuleIdSchema, OutreachRequestSchema, TimestampSchema } from "./schemas";

// --- homeowner loop

/**
 * Body of `POST /api/visits/:id/outreach`.
 *   { itemId, partId? }                 drafts the message and returns it. Nothing is sent.
 *   { requestId, send: true, message? } sends a draft, with the consultant's edited text when given.
 *   { itemId, partId?, send: true }     drafts and sends in one call.
 * With `send`, `phone` sends this one request to another number than the visit's homeowner phone, for example to
 * try the message on your own phone. Replies from that number then belong to this request.
 * `open: true` in place of `send` opens the request's link without sending a message, so the link can be handed
 * over another way (shown, copied, scanned as a QR code).
 */
export const OutreachBodySchema = z.object({
  itemId: z.string().optional(),
  partId: z.string().nullable().optional(),
  requestId: z.string().optional(),
  message: z.string().min(1).max(600).optional(),
  send: z.boolean().optional(),
  phone: z.string().trim().min(6).max(40).optional(),
  open: z.boolean().optional(),
});
export type OutreachBody = z.infer<typeof OutreachBodySchema>;

export const OutreachReplySchema = z.object({
  request: OutreachRequestSchema,
  /** The link the message carries. It is added when the message is sent, by WhatsApp or SMS. */
  uploadUrl: z.string(),
});
export type OutreachReply = z.infer<typeof OutreachReplySchema>;

/** Reply of `GET /api/h/:token`: all the homeowner page needs. It never shows other visit data. */
export const HomeownerRequestViewSchema = z.object({
  /** photo: the homeowner should take a photo. text: a short written answer is enough. */
  kind: z.enum(["photo", "text"]),
  /** The question as it was sent. */
  question: z.string(),
  itemTitle: z.string(),
  itemDescription: z.string(),
  /** For photo requests: what to photograph. */
  slotTitle: z.string().nullable(),
  slotDescription: z.string().nullable(),
  /** For Radio and Checkbox items: the options to choose from. */
  options: z.array(z.string()),
  expiresAt: TimestampSchema,
  /** For photo requests: what was wrong with the last photo the homeowner sent, if one was turned down. */
  problem: z.string().nullable().optional(),
  /** How the homeowner can reach the company: a phone number, an email address or both. Null when none is set. */
  contact: z.string().nullable().optional(),
  /** The company's name, when one is set in the settings. */
  company: z.string().nullable().optional(),
  /** How strict the guided camera is about sharpness and light. */
  photoStrictness: z.enum(["lenient", "normal", "strict"]).optional(),
});
export type HomeownerRequestView = z.infer<typeof HomeownerRequestViewSchema>;

/**
 * Reply of `POST /api/h/:token/photo` and `POST /api/h/:token/answer`.
 * ok false only happens for a photo: it did not show what was asked for. `guidance` says what to do
 * differently, and the link stays open for another try.
 */
export const HomeownerAnswerReplySchema = z.object({ ok: z.boolean(), guidance: z.string().optional() });
export type HomeownerAnswerReply = z.infer<typeof HomeownerAnswerReplySchema>;

/**
 * Body of `POST /api/visits/:id/previsit`: starts the pre-visit prep. The bot asks the homeowner, before the
 * visit, for the photos and answers they can give alone, so the visit starts with part of the checklist filled.
 */
export const PrevisitBodySchema = z.object({
  /** The day of the visit (YYYY-MM-DD). Named in the first message, and the questions stay open until then. */
  visitDate: z.iso.date().optional(),
  /**
   * True answers at once with 202 and an empty list, and picks and sends the questions afterwards. The page that
   * creates a visit uses it, so creating does not wait for the model and the message. The visit shows the
   * questions as soon as they exist.
   */
  background: z.boolean().optional(),
});
export type PrevisitBody = z.infer<typeof PrevisitBodySchema>;

/** Reply of `POST /api/visits/:id/previsit`: the prep questions in the order they are asked. */
export const PrevisitReplySchema = z.object({
  requests: z.array(OutreachRequestSchema),
  /** False when the prep was already running and nothing new was sent. */
  started: z.boolean(),
});
export type PrevisitReply = z.infer<typeof PrevisitReplySchema>;

// --- voice

/** Reply of `POST /api/visits/:id/voice-notes`. */
export const VoiceNoteReplySchema = z.object({
  /** What Gradium heard. */
  text: z.string(),
  /** The transcript segment the note was stored as. */
  segmentIndex: z.number().int().min(0),
  /** Facts taken from the note, each with source type transcript and origin voice_note. */
  facts: z.array(FactSchema),
  /** True when a partial pipeline run was started for the new facts. */
  runStarted: z.boolean(),
  /**
   * Set when the note was spoken on an item and answered it: the item, and the answer in words (the option's
   * text, or the text that was set). Null when the words did not clearly answer the item.
   */
  applied: z.object({ itemId: z.string(), answer: z.string() }).nullable().optional(),
});
export type VoiceNoteReply = z.infer<typeof VoiceNoteReplySchema>;

// --- web lookups

/** A topic with a guidance link: every risk rule, plus the § 14a rules the checklist asks about. */
export const RuleSourceTopicSchema = z.union([FlagRuleIdSchema, z.literal("grid_fee_14a")]);
export type RuleSourceTopic = z.infer<typeof RuleSourceTopicSchema>;

export const RuleSourceSchema = z.object({ topic: RuleSourceTopicSchema, url: z.url(), title: z.string() });
export type RuleSource = z.infer<typeof RuleSourceSchema>;

/** Reply of `GET /api/rule-sources`. Topics without a link are left out. */
export const RuleSourcesReplySchema = z.object({ sources: z.array(RuleSourceSchema) });

/**
 * Reply of `POST /api/visits/:id/nameplate-check`.
 *   confirms           the web says the same fuel as the photos or the talk. A web fact was stored.
 *   contradicts        the web says another fuel. A web fact was stored, so step 6 can raise a conflict.
 *   no_other_evidence  the web names a fuel but nothing else does. Nothing is stored: a web source never fills alone.
 *   inconclusive       the search did not clearly name a fuel.
 *   no_nameplate       no photo gave a readable heating brand and model.
 *   unavailable        Tavily is not configured or failed.
 */
export const NameplateCheckSchema = z.object({
  verdict: z.enum(["confirms", "contradicts", "no_other_evidence", "inconclusive", "no_nameplate", "unavailable"]),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  webFuel: z.string().nullable(),
  /** The best matching page, usually the data sheet or product page. */
  sourceUrl: z.string().nullable(),
  fact: FactSchema.nullable(),
});
export type NameplateCheck = z.infer<typeof NameplateCheckSchema>;
