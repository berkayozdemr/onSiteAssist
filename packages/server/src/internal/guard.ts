/**
 * Guards the /internal routes: the run queue's worker and the retention sweep. They are called by Cloud Tasks
 * and Cloud Scheduler, never by a person, so the app's sign-in does not apply. Each call must carry an identity
 * token that Google signed for our tasks service account and for this server's address.
 *
 * Without a configured account the routes answer 404, as if they were not there.
 */
import type { MiddlewareHandler } from "hono";
import type { Config } from "../config";
import { log } from "../log";
import type { GoogleIdentity } from "./google";

export function internalOnly(deps: { config: Pick<Config, "internalCaller" | "publicBaseUrl">; google: GoogleIdentity }): MiddlewareHandler {
  const expected = deps.config.internalCaller?.toLowerCase();
  return async (c, next) => {
    if (!expected) return c.json({ error: "not_found" }, 404);
    const token = /^Bearer\s+(.+)$/i.exec(c.req.header("Authorization") ?? "")?.[1];
    if (!token) return c.json({ error: "unauthorized" }, 401);
    try {
      const caller = await deps.google.verifyIdToken(token, deps.config.publicBaseUrl);
      if (!caller.emailVerified || caller.email?.toLowerCase() !== expected) throw new Error("The token is for another account.");
    } catch (error) {
      log.warn("An internal call was refused", { event: "internal_call_refused", error });
      // 401 and 403 are not retried forever: the queue gives up after its few attempts.
      return c.json({ error: "forbidden" }, 403);
    }
    return next();
  };
}
