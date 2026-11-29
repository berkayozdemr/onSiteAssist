/**
 * Claims that only one caller can win, shared by every server copy.
 *
 * ClickHouse has no transactions and no unique keys, so "read the state, then write the new state" can be done by
 * two requests at the same instant, on the same copy or on two. A claim closes that gap: it is an empty object in
 * the photo bucket, written with "only if it does not exist yet". Google Cloud Storage decides that in one step,
 * so exactly one caller gets it. Without a bucket (development, tests) the claims are kept in memory, which is
 * enough for one process.
 *
 * Two uses:
 *   claim(key)           for good. "This message id was handled", so a webhook sent twice is handled once.
 *   withLock(key, ...)   for the length of one piece of work, so two requests on the same thing run one after
 *                        the other and the second one reads what the first one wrote.
 * A lock has a lifetime. A copy that dies while holding one cannot block the others for longer than that.
 *
 * Keys are hashed before they become object names, so no token, phone number or message id is stored in a name.
 * When the bucket cannot be reached a claim fails with an error. It is never treated as won.
 */
import { createHash } from "node:crypto";
import { Storage } from "@google-cloud/storage";
import type { Config } from "../config";

export interface Locks {
  /** True for the one caller that gets the claim. With `ttlMs`, a claim older than that may be taken over. */
  claim(key: string, ttlMs?: number): Promise<boolean>;
  /** Gives a claim back. Safe to call for a claim that is gone. */
  release(key: string): Promise<void>;
}

export class LockBusyError extends Error {
  constructor(public key: string) {
    super("Somebody else is working on this right now.");
    this.name = "LockBusyError";
  }
}

const objectName = (key: string) => `locks/${key.split("/")[0]!.replace(/[^a-z0-9_-]/gi, "_").slice(0, 40)}/${createHash("sha256").update(key).digest("hex")}`;

export function createLocks(config: Config["storage"]): Locks {
  return config.bucket ? createBucketLocks(config.bucket, config.projectId) : createMemoryLocks();
}

export function createMemoryLocks(now: () => number = Date.now): Locks {
  const held = new Map<string, number>();
  return {
    claim: async (key, ttlMs) => {
      const since = held.get(key);
      if (since !== undefined && !(ttlMs !== undefined && now() - since >= ttlMs)) return false;
      held.set(key, now());
      return true;
    },
    release: async (key) => void held.delete(key),
  };
}

const httpCode = (error: unknown): number | undefined => (typeof error === "object" && error !== null && "code" in error && typeof error.code === "number" ? error.code : undefined);

function createBucketLocks(bucketName: string, projectId: string | undefined): Locks {
  const bucket = new Storage(projectId ? { projectId } : {}).bucket(bucketName);
  /** Writes the object only if there is none. 412 is the bucket saying "there is one". */
  const create = async (name: string): Promise<boolean> => {
    try {
      await bucket.file(name).save("", { resumable: false, contentType: "text/plain", preconditionOpts: { ifGenerationMatch: 0 } });
      return true;
    } catch (error) {
      if (httpCode(error) === 412) return false;
      throw error;
    }
  };
  return {
    claim: async (key, ttlMs) => {
      const name = objectName(key);
      if (await create(name)) return true;
      if (ttlMs === undefined) return false;
      const metadata = await bucket.file(name).getMetadata().then(([found]) => found, (error) => (httpCode(error) === 404 ? null : Promise.reject(error)));
      // Given back in the meantime.
      if (!metadata) return create(name);
      if (Date.now() - Date.parse(String(metadata.timeCreated)) < ttlMs) return false;
      // Too old: its holder is gone. Exactly the object that was looked at is removed, so of two copies that
      // both find it too old only one removes it, and the claim after that is again won by one.
      try {
        await bucket.file(name).delete({ ifGenerationMatch: Number(metadata.generation) });
      } catch (error) {
        if (httpCode(error) !== 404 && httpCode(error) !== 412) throw error;
      }
      return create(name);
    },
    release: async (key) => {
      await bucket.file(objectName(key)).delete({ ignoreNotFound: true });
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs `work` while holding the lock `key`, and gives the lock back afterwards. Waits up to `waitMs` for
 * somebody else to finish, then throws LockBusyError. `work` must read the state it depends on itself: what the
 * caller read before may be out of date by the time the lock is won.
 */
export async function withLock<T>(locks: Locks, key: string, options: { ttlMs: number; waitMs?: number }, work: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + (options.waitMs ?? 0);
  let pause = 100;
  while (!(await locks.claim(key, options.ttlMs))) {
    if (Date.now() + pause > deadline) throw new LockBusyError(key);
    await sleep(pause);
    pause = Math.min(pause * 2, 1000);
  }
  try {
    return await work();
  } finally {
    await locks.release(key).catch(() => undefined);
  }
}
