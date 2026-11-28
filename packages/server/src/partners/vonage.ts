/**
 * Vonage SMS: send a question with an upload link to the homeowner, and read the webhooks.
 * Owner: partners thread. Sending always needs a human tap in the app. The server never texts on its own.
 */
import type { Config } from "../config";
import { NotImplementedError } from "../errors";

export type InboundSms = { from: string; to: string; text: string; messageId: string; receivedAt: string };
export type SmsStatus = { messageId: string; to: string; status: "submitted" | "delivered" | "failed" | "expired" | "rejected" | "unknown" };

export interface VonageClient {
  sendSms(input: { to: string; text: string }): Promise<{ messageId: string }>;
  /** Parses the body of POST /webhooks/vonage/inbound. Returns null when the signature check fails. */
  parseInbound(body: unknown, headers: Headers): InboundSms | null;
  /** Parses the body of POST /webhooks/vonage/status. */
  parseStatus(body: unknown, headers: Headers): SmsStatus | null;
}

export function createVonageClient(_config: Config["vonage"]): VonageClient {
  const stub = (name: string) => (): never => {
    throw new NotImplementedError(`partners/vonage.${name}`);
  };
  return {
    sendSms: async () => stub("sendSms")(),
    parseInbound: stub("parseInbound"),
    parseStatus: stub("parseStatus"),
  };
}
