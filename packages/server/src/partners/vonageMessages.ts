/**
 * WhatsApp through the Vonage Messages API: send a text, read the inbound and status webhooks, and fetch a
 * photo the homeowner sent in the chat. The SMS client (vonage.ts) is separate and stays the fallback.
 *
 *   send      POST <messagesUrl>, JSON, basic auth with key and secret. The reply carries message_uuid.
 *   inbound   Vonage posts JSON: channel, message_uuid, from, to, timestamp, message_type, text or image.url
 *   status    Vonage posts JSON: message_uuid, to, status (submitted, delivered, read, rejected, undeliverable)
 *
 * The default address is the Messages sandbox. There only numbers that joined the sandbox can be written to,
 * and the sender is Vonage's shared sandbox number. A real WhatsApp Business number uses
 * https://api.nexmo.com/v1/messages and needs an approved template to start a conversation.
 *
 * Messages webhooks carry "Authorization: Bearer <JWT>", signed (HS256) with the account's signature secret.
 * A webhook is taken when that token is valid (right signature, issued in the last minutes, carrying the hash of
 * this very body), or when it was called at the address with our own token in it (see partners/vonage.ts).
 * Anything else is turned down.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Config } from "../config";
import { hasWebhookToken, normalizePhone, VonageError } from "./vonage";

export type InboundWhatsApp = {
  messageId: string;
  /** Digits only, with country code. */
  from: string;
  receivedAt: string;
  /** The text of a text message, or the caption of a photo. Empty for anything else. */
  text: string;
  /** Set when the message is a photo. */
  imageUrl: string | null;
  /** Set when the message is a voice message or another audio file. */
  audioUrl: string | null;
  /** What Vonage called the message: text, image, audio, video, file, sticker, location, ... */
  messageType: string;
};

export type WhatsAppStatus = { messageId: string; status: "submitted" | "delivered" | "failed" | "unknown" };

export interface WhatsAppClient {
  /** False without a sender number or keys. Then every request goes out by SMS. */
  readonly enabled: boolean;
  sendText(input: { to: string; text: string }): Promise<{ messageId: string }>;
  /** True when a webhook body is in the Messages API shape (and not an SMS webhook). */
  isMessagesWebhook(body: unknown): boolean;
  /** Null when the signature check fails or a required field is missing. `rawBody` is the body as it was sent. */
  parseInbound(body: unknown, headers: Headers, rawBody?: string): InboundWhatsApp | null;
  parseStatus(body: unknown, headers: Headers, rawBody?: string): WhatsAppStatus | null;
  /** Fetches a photo or a voice message from an inbound message. Only from Vonage's own hosts. */
  downloadMedia(url: string, kind?: "image" | "audio"): Promise<{ mimeType: string; data: Uint8Array }>;
}

const MAX_MEDIA_BYTES = 15 * 1024 * 1024;
/** WhatsApp's own limit for a text message is 4096 characters. */
const MAX_TEXT = 4000;

const record = (value: unknown): Record<string, unknown> | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);
const string = (value: unknown): string => (typeof value === "string" ? value : "");

/** Media links are only followed to Vonage, so a forged webhook cannot make the server fetch another address. */
export function isVonageMediaUrl(url: string): boolean {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && /(^|\.)(nexmo\.com|vonage\.com)$/i.test(hostname);
  } catch {
    return false;
  }
}

const base64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

/** A token like the one Vonage sends with a webhook. Exported for tests. */
export function signWebhookJwt(secret: string, rawBody: string, now = Date.now()): string {
  const head = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat: Math.floor(now / 1000), payload_hash: createHash("sha256").update(rawBody).digest("hex") }));
  return `${head}.${payload}.${createHmac("sha256", secret).update(`${head}.${payload}`).digest("base64url")}`;
}

/** A signed webhook older than this is turned down, so a recorded one cannot be sent again later. */
export const MAX_WEBHOOK_AGE_SECONDS = 15 * 60;

/**
 * The token must be HS256, signed with our secret, issued within the last minutes, and carry the hash of exactly
 * this body. A token for another body, or an old one, is not accepted.
 */
function validJwt(token: string, secret: string, rawBody: string | undefined, now = Date.now()): boolean {
  const [head, payload, signature] = token.split(".");
  if (!head || !payload || !signature) return false;
  const expected = createHmac("sha256", secret).update(`${head}.${payload}`).digest();
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  try {
    const header = JSON.parse(Buffer.from(head, "base64url").toString("utf8")) as { alg?: unknown };
    if (header.alg !== "HS256") return false;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { payload_hash?: unknown; iat?: unknown };
    if (typeof claims.iat !== "number" || Math.abs(now / 1000 - claims.iat) > MAX_WEBHOOK_AGE_SECONDS) return false;
    if (rawBody === undefined || typeof claims.payload_hash !== "string") return false;
    return claims.payload_hash.toLowerCase() === createHash("sha256").update(rawBody).digest("hex");
  } catch {
    return false;
  }
}

const STATUS: Record<string, WhatsAppStatus["status"]> = {
  submitted: "submitted",
  delivered: "delivered",
  read: "delivered",
  rejected: "failed",
  undeliverable: "failed",
  failed: "failed",
};

export function createWhatsAppClient(config: Config["whatsapp"], fetchFn: typeof fetch = fetch): WhatsAppClient {
  const basicAuth = () => `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`;

  const verified = (body: unknown, headers: Headers, rawBody: string | undefined): Record<string, unknown> | null => {
    const params = record(body);
    if (!params) return null;
    // Proof, in this order: the token in the address, or Vonage's signed token over this very body.
    if (hasWebhookToken(config, params)) return params;
    const token = /^Bearer\s+(.+)$/i.exec(headers.get("authorization") ?? "")?.[1];
    if (config.signatureSecret && token) return validJwt(token, config.signatureSecret, rawBody) ? params : null;
    return !config.signatureSecret && config.allowUnsigned ? params : null;
  };

  return {
    enabled: Boolean(config.apiKey && config.apiSecret && config.from),

    sendText: async ({ to, text }) => {
      if (!config.apiKey || !config.apiSecret) throw new VonageError("Vonage is not configured. Set VONAGE_API_KEY and VONAGE_API_SECRET.");
      if (!config.from) throw new VonageError("WhatsApp has no sender. Set VONAGE_WHATSAPP_FROM.");
      const response = await fetchFn(config.messagesUrl, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", authorization: basicAuth() },
        body: JSON.stringify({ channel: "whatsapp", message_type: "text", from: normalizePhone(config.from), to: normalizePhone(to), text: text.slice(0, MAX_TEXT) }),
        signal: AbortSignal.timeout(15_000),
      });
      const reply = record(await response.json().catch(() => null));
      const messageId = string(reply?.message_uuid);
      if (!response.ok || !messageId) {
        // Vonage's error text can name the number, so only its title is passed on.
        throw new VonageError(`Vonage did not accept the WhatsApp message: ${string(reply?.title) || `HTTP ${response.status}`}.`, String(response.status));
      }
      return { messageId };
    },

    isMessagesWebhook: (body) => {
      const params = record(body);
      return Boolean(params && typeof params.message_uuid === "string");
    },

    parseInbound: (body, headers, rawBody) => {
      const params = verified(body, headers, rawBody);
      if (!params) return null;
      const messageId = string(params.message_uuid);
      const from = string(params.from);
      if (!messageId || !from || (params.channel !== undefined && params.channel !== "whatsapp")) return null;
      const messageType = string(params.message_type) || "text";
      const image = messageType === "image" ? record(params.image) : null;
      const audio = messageType === "audio" ? record(params.audio) : null;
      const date = new Date(string(params.timestamp));
      return {
        messageId,
        from: normalizePhone(from),
        receivedAt: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
        text: (messageType === "text" ? string(params.text) : string(image?.caption)).trim(),
        imageUrl: image ? string(image.url) || null : null,
        audioUrl: audio ? string(audio.url) || null : null,
        messageType,
      };
    },

    parseStatus: (body, headers, rawBody) => {
      const params = verified(body, headers, rawBody);
      if (!params) return null;
      const messageId = string(params.message_uuid);
      const status = string(params.status).toLowerCase();
      if (!messageId || !status) return null;
      return { messageId, status: STATUS[status] ?? "unknown" };
    },

    downloadMedia: async (url, kind = "image") => {
      if (!isVonageMediaUrl(url)) throw new VonageError("The media link does not point to Vonage.");
      const get = (headers?: Record<string, string>) => fetchFn(url, { headers, redirect: "follow", signal: AbortSignal.timeout(20_000) });
      let response = await get();
      // Some media links want the account's credentials. They only ever go to a Vonage host (checked above).
      if ((response.status === 401 || response.status === 403) && config.apiKey && config.apiSecret) response = await get({ authorization: basicAuth() });
      if (!response.ok) throw new VonageError(`The photo could not be fetched from Vonage: HTTP ${response.status}.`);
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.length === 0) throw new VonageError("The photo from Vonage is empty.");
      if (data.length > MAX_MEDIA_BYTES) throw new VonageError("The photo from Vonage is too large.");
      const type = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (kind === "audio") return { mimeType: type.startsWith("audio/") || type === "application/ogg" ? type : sniffAudioType(data), data };
      return { mimeType: type.startsWith("image/") ? type : sniffImageType(data), data };
    },
  };
}

/** The image type from the first bytes, for a download that came without a usable content type. */
function sniffImageType(data: Uint8Array): string {
  if (data[0] === 0x89 && data[1] === 0x50) return "image/png";
  if (data[0] === 0x52 && data[1] === 0x49 && data[8] === 0x57) return "image/webp";
  return "image/jpeg";
}

/** WhatsApp voice messages are Ogg Opus ("OggS" at the start). Anything else is named so the caller can turn it down. */
function sniffAudioType(data: Uint8Array): string {
  if (data[0] === 0x4f && data[1] === 0x67 && data[2] === 0x67 && data[3] === 0x53) return "audio/ogg";
  if (data[0] === 0x52 && data[1] === 0x49 && data[8] === 0x57) return "audio/wav";
  return "application/octet-stream";
}
