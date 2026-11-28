/**
 * Deleting customer data: one visit on request (the right to erasure), everything of one homeowner, and the
 * daily sweep that removes visits older than the retention period. The policy is in docs/data-protection.md.
 *
 * A visit is deleted completely: its photo files, then every row in every table. Files go first. If the rows
 * went first and the files failed, nothing would be left to find the files by.
 *
 * Logs name the visit id and counts only, never a phone number or a name.
 */
import { SAMPLE_VISIT_ID } from "@onsite/shared";
import type { Handler } from "hono";
import { z } from "zod";
import type { Config } from "../config";
import { log } from "../log";
import type { Partners } from "../partners";

type Deps = { config: Pick<Config, "retentionDays">; partners: Pick<Partners, "store" | "storage"> };

const DAY_MS = 24 * 60 * 60 * 1000;
const digits = (phone: string | null | undefined) => (phone ?? "").replace(/\D/g, "");

/** Deletes one visit and everything that belongs to it. False when there is no such visit. */
export async function eraseVisit(deps: Deps, visitId: string, reason: "request" | "retention"): Promise<boolean> {
  if (!(await deps.partners.store.getVisit(visitId))) return false;
  await deps.partners.storage.removeVisit(visitId);
  await deps.partners.store.deleteVisit(visitId);
  log.info("Visit deleted", { event: "visit_erased", visitId, reason });
  return true;
}

/** Deletes every visit of one homeowner, found by phone number. Returns how many visits were deleted. */
export async function eraseHomeowner(deps: Deps, phone: string): Promise<number> {
  const wanted = digits(phone);
  if (wanted.length < 6) return 0;
  const { store } = deps.partners;
  const [visits, requests] = await Promise.all([store.listVisits(), store.findOutreach({ homeownerPhone: phone }).catch(() => [])]);
  const visitIds = new Set([...visits.filter((visit) => digits(visit.homeownerPhone) === wanted).map((visit) => visit.visitId), ...requests.map((request) => request.visitId)]);
  let erased = 0;
  for (const visitId of visitIds) if (await eraseVisit(deps, visitId, "request")) erased += 1;
  return erased;
}

/**
 * Deletes the visits that are older than the retention period. Does nothing without DATA_RETENTION_DAYS.
 * The sample visit is not customer data and stays. One visit that fails does not stop the others.
 */
export async function sweepExpired(deps: Deps, now = Date.now()): Promise<{ retentionDays: number | null; erased: number; failed: number }> {
  const { retentionDays } = deps.config;
  if (!retentionDays) return { retentionDays: null, erased: 0, failed: 0 };
  const cutoff = now - retentionDays * DAY_MS;
  const expired = (await deps.partners.store.listVisits()).filter((visit) => visit.visitId !== SAMPLE_VISIT_ID && Date.parse(visit.createdAt) < cutoff);
  let erased = 0;
  let failed = 0;
  for (const visit of expired) {
    try {
      if (await eraseVisit(deps, visit.visitId, "retention")) erased += 1;
    } catch (error) {
      failed += 1;
      log.error("A visit past its retention period could not be deleted", { event: "retention_failed", visitId: visit.visitId, error });
    }
  }
  log.info(`Retention sweep: ${erased} deleted, ${failed} failed`, { event: "retention_sweep", retentionDays, erased, failed });
  return { retentionDays, erased, failed };
}

const EraseHomeownerSchema = z.object({ phone: z.string().min(6).max(40) });

export function createPrivacyRoutes(deps: Deps): { eraseVisit: Handler; eraseHomeowner: Handler; sweep: Handler } {
  return {
    /** DELETE /api/admin/visits/:id. Admins only. */
    eraseVisit: async (c) =>
      (await eraseVisit(deps, c.req.param("id")!, "request")) ? c.json({ erased: 1 }) : c.json({ error: "not_found", message: "Visit not found." }, 404),
    /** POST /api/admin/erase-homeowner { phone }. Admins only. Deletes every visit of that phone number. */
    eraseHomeowner: async (c) => {
      const body = EraseHomeownerSchema.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ error: "bad_request", message: "A phone number is needed." }, 400);
      return c.json({ erased: await eraseHomeowner(deps, body.data.phone) });
    },
    /** POST /internal/retention/sweep. Called once a day by Cloud Scheduler. A failure answers 500, so the scheduler tries again. */
    sweep: async (c) => {
      const result = await sweepExpired(deps);
      return c.json(result, result.failed > 0 ? 500 : 200);
    },
  };
}
