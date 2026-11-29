/**
 * Vonage SMS: send a question with an upload link to the homeowner, and read the webhooks.
 * Owner: partners thread. Sending always needs a human tap in the app. The server never texts on its own.
 *
 * Uses the Vonage SMS API (https://developer.vonage.com/en/api/sms) with plain fetch:
 *   send      POST https://rest.nexmo.com/sms/json, form-encoded, basic auth with key and secret
 *   inbound   Vonage calls our webhook with msisdn, to, messageId, text, message-timestamp
 *   status    Vonage calls our webhook with messageId, status, err-code (the delivery receipt)
 * A normal SMS cannot carry a photo in Germany, so the SMS carries a link to our upload page instead.
 *
 * A webhook must prove that it comes from Vonage, in one of two ways:
 *   - the secret token in the address Vonage was given (?token=..., see webhookToken in config.ts), or
 *   - a valid `sig` over its parameters, made with VONAGE_SIGNATURE_SECRET. Vonage only signs SMS webhooks after
 *     its support has switched that on for the account, which is why the token exists.
 * A webhook with neither is turned down. There is no setting that lets unproven webhooks into production.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Config } from "../config";

export type InboundSms = { from: string; to: string; text: string; messageId: string; receivedAt: string };
export type SmsStatus = {
  messageId: string;
  to: string;
  status: "submitted" | "delivered" | "failed" | "expired" | "rejected" | "unknown";
  /** Vonage's err-code of the delivery receipt, when it is not 0. */
  errorCode?: string;
};

export interface VonageClient {
  /** `statusCallbackUrl` is where Vonage posts the delivery receipt for this one message. */
  sendSms(input: { to: string; text: string; statusCallbackUrl?: string }): Promise<{ messageId: string }>;
  /**
   * Parses POST /webhooks/vonage/inbound. `body` is the webhook's parameters as one flat object (query string,
   * form or JSON, see webhookParams in outreach/routes.ts). Returns null when the signature check fails or a
   * required field is missing.
   */
  parseInbound(body: unknown, headers: Headers): InboundSms | null;
  /** Parses POST /webhooks/vonage/status, same rules. */
  parseStatus(body: unknown, headers: Headers): SmsStatus | null;
}

export class VonageError extends Error {
  constructor(
    message: string,
    /** Vonage's status code of the send call, for example "29" for a number that is not whitelisted on a trial account. */
    public code?: string,
  ) {
    super(message);
    this.name = "VonageError";
  }
}

/** Phone numbers as Vonage writes them: digits only, with country code, no plus (491701234567). */
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits.slice(1).replace(/\D/g, "");
  if (digits.startsWith("00")) return digits.slice(2);
  // A German national number such as 0170 1234567.
  if (digits.startsWith("0")) return `49${digits.slice(1)}`;
  return digits;
}

/** Characters of the basic SMS alphabet (GSM 7-bit). Anything else needs type=unicode or arrives garbled. */
const GSM_7BIT = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà^{}\\[~\]|€]*$/;

type SignatureMethod = Config["vonage"]["signatureMethod"];

/**
 * Vonage's signature over a set of parameters: sort by key, join as "&key=value" with "&" and "=" in values
 * replaced by "_", then either md5(string + secret) or an HMAC with the secret as key. Hex, lower case.
 */
export function signParams(params: Record<string, string>, secret: string, method: SignatureMethod): string {
  const base = Object.keys(params)
    .filter((key) => key !== "sig")
    .sort()
    .map((key) => `&${key}=${(params[key] ?? "").replace(/[&=]/g, "_")}`)
    .join("");
  return method === "md5hash" ? createHash("md5").update(base + secret).digest("hex") : createHmac(method, secret).update(base).digest("hex");
}

function flatParams(body: unknown): Record<string, string> | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === "string") out[key] = value;
    else if (typeof value === "number" || typeof value === "boolean") out[key] = String(value);
  }
  return out;
}

/** "2026-11-28 16:30:00" (UTC) to ISO. Falls back to now when Vonage sends nothing usable. */
function vonageTime(value: string | undefined): string {
  const date = value ? new Date(`${value.replace(" ", "T")}Z`) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

const DELIVERY_STATUS: Record<string, SmsStatus["status"]> = {
  accepted: "submitted",
  buffered: "submitted",
  delivered: "delivered",
  failed: "failed",
  expired: "expired",
  rejected: "rejected",
};

/** Compares two secrets without giving away, through timing, how much of a guess was right. */
export function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** True when the webhook was called at the address with our token in it. */
export function hasWebhookToken(config: { webhookToken?: string }, params: Record<string, unknown>): boolean {
  return Boolean(config.webhookToken) && typeof params.token === "string" && sameSecret(params.token, config.webhookToken!);
}

export function createVonageClient(config: Config["vonage"], fetchFn: typeof fetch = fetch): VonageClient {
  /** The parameters of a webhook that proved where it comes from, or null. */
  const verified = (body: unknown): Record<string, string> | null => {
    const params = flatParams(body);
    if (!params) return null;
    if (hasWebhookToken(config, params)) return params;
    if (config.signatureSecret && params.sig) {
      const { token: _token, ...signed } = params;
      const given = Buffer.from(params.sig.toLowerCase());
      const expected = Buffer.from(signParams(signed, config.signatureSecret, config.signatureMethod));
      return given.length === expected.length && timingSafeEqual(given, expected) ? params : null;
    }
    return !config.signatureSecret && config.allowUnsigned ? params : null;
  };

  return {
    sendSms: async ({ to, text, statusCallbackUrl }) => {
      if (!config.apiKey || !config.apiSecret) throw new VonageError("Vonage is not configured. Set VONAGE_API_KEY and VONAGE_API_SECRET.");
      if (!config.from) throw new VonageError("Vonage has no sender. Set VONAGE_FROM to the Vonage number or sender name.");
      const form = new URLSearchParams({ from: config.from, to: normalizePhone(to), text });
      if (!GSM_7BIT.test(text)) form.set("type", "unicode");
      // Vonage only accepts a public callback address of at most 100 characters.
      if (statusCallbackUrl && statusCallbackUrl.startsWith("https://") && statusCallbackUrl.length <= 100) form.set("callback", statusCallbackUrl);

      const response = await fetchFn("https://rest.nexmo.com/sms/json", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`,
        },
        body: form,
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new VonageError(`Vonage answered HTTP ${response.status}.`);
      const reply = (await response.json()) as { messages?: Record<string, string>[] };
      const messages = reply.messages ?? [];
      // A long text is split into several parts. Every part must be accepted; the first id stands for the SMS.
      const failed = messages.find((message) => message.status !== "0");
      const messageId = messages[0]?.["message-id"];
      if (failed || !messageId) {
        throw new VonageError(`Vonage did not accept the SMS: ${failed?.["error-text"] ?? "no message id in the reply"}.`, failed?.status);
      }
      return { messageId };
    },

    parseInbound: (body) => {
      const params = verified(body);
      if (!params) return null;
      const { msisdn, to, messageId, text } = params;
      if (!msisdn || !messageId || text === undefined) return null;
      return { from: normalizePhone(msisdn), to: to ?? "", text, messageId, receivedAt: vonageTime(params["message-timestamp"]) };
    },

    parseStatus: (body) => {
      const params = verified(body);
      if (!params) return null;
      const { msisdn, messageId, status } = params;
      if (!messageId || !status) return null;
      const errorCode = params["err-code"];
      return {
        messageId,
        to: msisdn ? normalizePhone(msisdn) : "",
        status: DELIVERY_STATUS[status.toLowerCase()] ?? "unknown",
        ...(errorCode && errorCode !== "0" ? { errorCode } : {}),
      };
    },
  };
}
