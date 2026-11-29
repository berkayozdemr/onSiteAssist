/**
 * One thing at a time per homeowner.
 *
 * A homeowner's request is open until it is answered, and a link works once. Both are "read the state, then
 * write the new one", which two requests at the same instant could both pass: two uploads through one link, a
 * double tap on Send, the same webhook delivered twice. So everything that reads and then changes a homeowner's
 * requests runs inside `oneAtATime`, a lock shared by all server copies (partners/locks.ts), and reads the
 * request again once it holds the lock. The second caller then sees what the first one wrote: the link is used,
 * the message is sent.
 *
 * `firstDelivery` is the other half: Vonage sends a webhook again when the answer was slow, and a recorded
 * webhook could be sent again by somebody else. Each message id is handled once, for good.
 */
import { HttpError } from "../errors";
import { LockBusyError, withLock } from "../partners/locks";
import { normalizePhone } from "../partners/vonage";
import type { Partners } from "../partners";

type Deps = { partners: Pick<Partners, "locks"> };

/** Checking a photo with the model can take a while. A copy that dies gives the lock up after this long. */
const LOCK_TTL_MS = 3 * 60_000;

/** `who` is the homeowner's phone number when there is one, and the visit otherwise. */
export const homeownerKey = (input: { homeownerPhone?: string | null; visitId: string }) =>
  `homeowner/${input.homeownerPhone ? normalizePhone(input.homeownerPhone) : input.visitId}`;

/**
 * Runs `work` alone for this homeowner. `work` must read the request again itself. When somebody else is still
 * busy after `waitMs`, a person gets 409 and can try again.
 */
export async function oneAtATime<T>(deps: Deps, key: string, work: () => Promise<T>, waitMs = 45_000): Promise<T> {
  try {
    return await withLock(deps.partners.locks, key, { ttlMs: LOCK_TTL_MS, waitMs }, work);
  } catch (error) {
    if (error instanceof LockBusyError) throw new HttpError(409, "Another answer is being handled right now. Please try again in a moment.");
    throw error;
  }
}

/** True the first time a webhook with this message id arrives, on any server copy. False ever after. */
export const firstDelivery = (deps: Deps, kind: "sms" | "whatsapp", messageId: string): Promise<boolean> => deps.partners.locks.claim(`inbound-${kind}/${messageId}`);
