/**
 * Homeowner loop: draft an SMS for an open item, send it on a human tap, and feed the reply into the fix loop.
 * Owner: partners thread. See architecture section 5.
 */
import type { OutreachRequest } from "@onsite/shared";
import { NotImplementedError } from "../errors";
import type { Partners } from "../partners";
import type { InboundSms } from "../partners/vonage";

/** Writes the SMS text with Gemini and stores a draft request with a one-time token. Sends nothing. */
export async function draftOutreach(_partners: Partners, _input: { visitId: string; itemId: string; partId: string | null }): Promise<OutreachRequest> {
  throw new NotImplementedError("outreach.draftOutreach");
}

/** Sends a drafted request through Vonage. Only ever called from a human tap. */
export async function sendOutreach(_partners: Partners, _requestId: string, _message?: string): Promise<OutreachRequest> {
  throw new NotImplementedError("outreach.sendOutreach");
}

/** Looks up the open request for a token. Null when unknown, answered or expired. */
export async function findByToken(_partners: Partners, _token: string): Promise<OutreachRequest | null> {
  throw new NotImplementedError("outreach.findByToken");
}

/** Matches an SMS reply to the latest open request of that phone number and stores it as a transcript segment. */
export async function handleInboundSms(_partners: Partners, _sms: InboundSms): Promise<void> {
  throw new NotImplementedError("outreach.handleInboundSms");
}
