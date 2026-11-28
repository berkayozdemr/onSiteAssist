/**
 * Who may see and change which visit.
 *   admin                    every visit
 *   installer, consultant    the visits a CRM assigned to them, and the visits they made themselves
 * Two kinds of visit are open to everybody who is signed in: the sample visit, and visits from before the
 * creator was stored (no creator, no assignee, not from a CRM). A visit from a CRM that names no installer we
 * know is seen by admins only, until the CRM sends one.
 *
 * People who sign in with the shared access code are one person to the server (subject "code"): they see the
 * visits made with that code, and never the ones of somebody who signed in by phone.
 *
 * A visit somebody may not see answers 404, the same as a visit that does not exist, so ids cannot be probed.
 */
import { SAMPLE_VISIT_ID } from "@onsite/shared";
import type { Context, MiddlewareHandler } from "hono";
import { log } from "../log";
import type { ClickHouseStore, VisitRow } from "../partners/clickhouse";
import type { Identity } from "../users";

type VisitOwnership = Pick<VisitRow, "visitId" | "createdBy" | "assignee" | "integrationId">;

export function mayAccessVisit(who: Identity | null, visit: VisitOwnership): boolean {
  if (!who) return false;
  if (who.role === "admin" || visit.visitId === SAMPLE_VISIT_ID) return true;
  if (visit.assignee?.phone === who.subject || (visit.createdBy && visit.createdBy === who.subject)) return true;
  return !visit.createdBy && !visit.assignee && !visit.integrationId;
}

export function createVisitAccess(deps: { store: Pick<ClickHouseStore, "getVisit" | "getPhoto">; identify: (c: Context) => Promise<Identity | null> }) {
  const refuse = (c: Context, visitId: string, what: string) => {
    log.warn("A visit was asked for by somebody it does not belong to", { event: "visit_access_refused", visitId, method: c.req.method, route: c.req.routePath });
    return c.json({ error: "not_found", message: `${what} not found.` }, 404);
  };
  /** A visit that does not exist is left to the route, which answers 404 in its own words. */
  const allowed = async (c: Context, visitId: string): Promise<boolean> => {
    const visit = await deps.store.getVisit(visitId);
    return !visit || mayAccessVisit(await deps.identify(c), visit);
  };

  /** For every route under /api/visits/:id. */
  const visit: MiddlewareHandler = async (c, next) => {
    const visitId = c.req.param("id");
    if (!visitId || c.req.method === "OPTIONS" || (await allowed(c, visitId))) return next();
    return refuse(c, visitId, "Visit");
  };

  /** For /api/photos/:photoId: a photo belongs to its visit. */
  const photo: MiddlewareHandler = async (c, next) => {
    const row = c.req.method === "OPTIONS" ? null : await deps.store.getPhoto(c.req.param("photoId") ?? "");
    if (!row || (await allowed(c, row.visitId))) return next();
    return refuse(c, row.visitId, "Photo");
  };

  return { visit, photo };
}
