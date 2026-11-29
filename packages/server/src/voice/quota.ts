/**
 * How much paid speech work one signed-in person may start.
 *
 * A voice note costs a transcription and model calls. The limit per address (httpGuards.ts) and the limit per
 * visit (voiceNote.ts) do not stop one account from spreading notes over many visits and addresses, so the
 * account itself has a budget. It is kept with shared claims (partners/locks.ts), so it holds on all server
 * copies together:
 *
 *   one at a time     a person's next note waits until their last one is done.
 *   an hourly budget  VOICE_NOTES_PER_HOUR notes per person and clock hour. Each note takes one numbered place
 *                     of that hour. When all places are taken, the next note is turned down with 429.
 *
 * People who share the access code are one person here, so they share one budget.
 */
import { HttpError } from "../errors";
import type { Locks } from "../partners/locks";
import { LockBusyError, withLock } from "../partners/locks";

/** A consultant on a visit speaks a few dozen notes at most. */
export const VOICE_NOTES_PER_HOUR = 120;

const HOUR_MS = 60 * 60_000;
/** Where the search for a free place starts, per person and hour. Only saves lookups, the claims decide. */
const nextPlace = new Map<string, number>();

async function takePlace(locks: Locks, who: string, now: number): Promise<boolean> {
  const hour = `${who}/${Math.floor(now / HOUR_MS)}`;
  for (const key of nextPlace.keys()) if (!key.endsWith(`/${Math.floor(now / HOUR_MS)}`)) nextPlace.delete(key);
  for (let place = nextPlace.get(hour) ?? 0; place < VOICE_NOTES_PER_HOUR; place++) {
    if (await locks.claim(`voice-budget/${hour}/${place}`)) {
      nextPlace.set(hour, place + 1);
      return true;
    }
  }
  nextPlace.set(hour, VOICE_NOTES_PER_HOUR);
  return false;
}

/** Runs one voice note for `who` inside their budget. Throws 429 when they have one running or the hour is used up. */
export async function withinVoiceBudget<T>(locks: Locks, who: string, work: () => Promise<T>, now: () => number = Date.now): Promise<T> {
  try {
    return await withLock(locks, `voice-user/${who}`, { ttlMs: 2 * 60_000 }, async () => {
      if (!(await takePlace(locks, who, now()))) throw new HttpError(429, `You have reached the limit of ${VOICE_NOTES_PER_HOUR} voice notes per hour. Type the answer, or try again later.`);
      return work();
    });
  } catch (error) {
    if (error instanceof LockBusyError) throw new HttpError(429, "Your last voice note is still being worked on. Try again in a moment.");
    throw error;
  }
}
