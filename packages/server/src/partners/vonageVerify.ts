/**
 * Vonage Verify: sends a one-time code by SMS and checks what the person typed. Used for signing in (auth.ts).
 *
 * Uses Verify v2 (https://developer.vonage.com/en/api/verify.v2) with plain fetch and the same key and secret
 * as the SMS API (basic auth):
 *   start   POST https://api.nexmo.com/v2/verify            { brand, workflow: [{ channel: "sms", to }] }  ->  202 { request_id }
 *   check   POST https://api.nexmo.com/v2/verify/:requestId { code }                                       ->  200 { status: "completed" }
 * Vonage makes the code, keeps it, counts wrong tries and lets the request run out. We never see the code
 * before the person types it, and we never store it.
 *
 * A phone number is never logged here, and no error message carries one.
 */
import type { Config } from "../config";
import { normalizePhone, VonageError } from "./vonage";

export type CodeCheck = "ok" | "wrong" | "expired";

export interface VerifyClient {
  readonly configured: boolean;
  /** Sends a code to `to`. Throws a VonageError when Vonage refuses. */
  start(input: { to: string }): Promise<{ requestId: string }>;
  /** "wrong" can be tried again. "expired" means this request is over (timed out, or too many wrong tries). */
  check(input: { requestId: string; code: string }): Promise<CodeCheck>;
}

const HOST = "https://api.nexmo.com";
/** Shown in the SMS: "Your Visit Copilot verification code is: 123456". Vonage allows 16 characters at most. */
const BRAND = "Visit Copilot";
/** How long a code is good for. */
export const CODE_LIFETIME_SECONDS = 300;

export function createVerifyClient(config: Config["vonage"], fetchFn: typeof fetch = fetch): VerifyClient {
  const configured = Boolean(config.apiKey && config.apiSecret);
  const post = (path: string, body: unknown) =>
    fetchFn(`${HOST}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Basic ${Buffer.from(`${config.apiKey}:${config.apiSecret}`).toString("base64")}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  /** Vonage's own short name of an error ("Invalid Code", "Conflict"). Never the detail, which can hold the number. */
  const titleOf = async (response: Response): Promise<string> => {
    const reply = (await response.json().catch(() => null)) as { title?: unknown } | null;
    return typeof reply?.title === "string" ? reply.title.slice(0, 80) : "no reason given";
  };

  return {
    configured,

    start: async ({ to }) => {
      if (!configured) throw new VonageError("Vonage is not configured. Set VONAGE_API_KEY and VONAGE_API_SECRET.");
      const response = await post("/v2/verify", {
        brand: BRAND,
        code_length: 6,
        channel_timeout: CODE_LIFETIME_SECONDS,
        workflow: [{ channel: "sms", to: normalizePhone(to) }],
      });
      if (!response.ok) throw new VonageError(`Vonage did not send the code: HTTP ${response.status}, ${await titleOf(response)}.`, String(response.status));
      const reply = (await response.json().catch(() => null)) as { request_id?: unknown } | null;
      if (typeof reply?.request_id !== "string" || !/^[\w-]{8,64}$/.test(reply.request_id)) throw new VonageError("Vonage sent no request id for the code.");
      return { requestId: reply.request_id };
    },

    check: async ({ requestId, code }) => {
      if (!configured) throw new VonageError("Vonage is not configured. Set VONAGE_API_KEY and VONAGE_API_SECRET.");
      const response = await post(`/v2/verify/${encodeURIComponent(requestId)}`, { code });
      if (response.ok) {
        const reply = (await response.json().catch(() => null)) as { status?: unknown } | null;
        return reply?.status === "completed" ? "ok" : "wrong";
      }
      // 400: the code does not match. 404: the request ran out or was used. 410: wrong too many times.
      if (response.status === 400) return "wrong";
      if (response.status === 404 || response.status === 410) return "expired";
      throw new VonageError(`Vonage could not check the code: HTTP ${response.status}, ${await titleOf(response)}.`, String(response.status));
    },
  };
}
