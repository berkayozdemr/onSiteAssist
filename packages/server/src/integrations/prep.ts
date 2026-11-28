/**
 * Sends the pre-visit questions by itself for appointments that come from a CRM, when the integration has
 * that switched on. The CRM knows the date, so the date decides when the homeowner hears from us:
 *
 *   - `prepDaysBefore` not set: as soon as the appointment comes in.
 *   - `prepDaysBefore` = 3:     three days before the appointment (at once when it is nearer than that).
 *                               An appointment without a date waits until the CRM sends one.
 *   - Never at night: between 20:00 and 08:00 in Germany the questions wait for the morning.
 *   - Never twice: a visit that has prep questions, sent or not, is left alone. A moved appointment moves the
 *     questions only while they have not gone out.
 *   - Never for an appointment that is over, a visit that is done, or a customer without a phone number.
 *
 * What is due is found in two ways: when the CRM sends the appointment (`consider`), and by a look over all
 * coming appointments every ten minutes (`sweep`). The sweep needs the server to be awake. On Cloud Run a
 * copy sleeps between requests, so questions that came due in a quiet hour go out with the next request.
 * Two server copies could find the same visit in the same second and both send. Each copy therefore waits a
 * random moment first and looks again right before it sends.
 */
import type { Config } from "../config";
import { log } from "../log";
import { prepRequests, startPrevisit } from "../outreach/previsit";
import type { Partners } from "../partners";
import type { IntegrationRow, VisitRow } from "../partners/clickhouse";
import type { IntegrationDirectory } from "./directory";
import { isCrmVisit } from "./resource";

type Deps = { config: Config; partners: Partners };

const DAY_MS = 24 * 60 * 60 * 1000;
const SWEEP_MS = 10 * 60 * 1000;
const QUIET_FROM_HOUR = 20;
const QUIET_UNTIL_HOUR = 8;
const ZONE = "Europe/Berlin";

/** The day of the appointment as people in Germany, Austria and Switzerland would say it: 2026-12-03. */
const localDay = (time: number | string) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(time));
const localHour = (time: number) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date(time)));
const isQuietHour = (time: number) => localHour(time) >= QUIET_FROM_HOUR || localHour(time) < QUIET_UNTIL_HOUR;

/** "now": send. "later": the date or the night says wait. "never": nothing to send for this visit by itself. */
export function prepTiming(integration: Pick<IntegrationRow, "autoPrep" | "prepDaysBefore">, visit: Pick<VisitRow, "homeownerPhone" | "appointmentAt">, now: number): "now" | "later" | "never" {
  if (!integration.autoPrep || !visit.homeownerPhone) return "never";
  const appointment = visit.appointmentAt ? Date.parse(visit.appointmentAt) : null;
  if (appointment !== null && appointment < now) return "never";
  const daysBefore = integration.prepDaysBefore ?? null;
  if (daysBefore !== null) {
    // Without a date there is nothing to count back from. The CRM will send the appointment again once it has one.
    if (appointment === null) return "later";
    // Counted in calendar days, so "3 days before" means the morning three days ahead, not the same hour.
    if (localDay(now) < localDay(appointment - daysBefore * DAY_MS)) return "later";
  }
  return isQuietHour(now) ? "later" : "now";
}

export type AutoPrep = ReturnType<typeof createAutoPrep>;

export function createAutoPrep(deps: Deps & { directory: Pick<IntegrationDirectory, "list">; now?: () => number; jitterMs?: number }) {
  const { store } = deps.partners;
  const now = deps.now ?? Date.now;
  /** Visits that are being started right now, or that are known to have their questions. */
  const starting = new Set<string>();
  const settled = new Set<string>();

  /** Starts the questions unless the visit has some already. True when this call sent the first one. */
  const start = async (visit: VisitRow): Promise<boolean> => {
    const { visitId } = visit;
    if (settled.has(visitId) || starting.has(visitId)) return false;
    starting.add(visitId);
    try {
      if (prepRequests(await store.listOutreach(visitId)).length > 0 || (await store.latestClosure(visitId).catch(() => null))?.status === "done") {
        settled.add(visitId);
        return false;
      }
      const result = await startPrevisit(deps, visitId, { visitDate: visit.appointmentAt ? localDay(visit.appointmentAt) : undefined, language: visit.customer?.language ?? null });
      settled.add(visitId);
      log.info("Pre-visit prep started for an appointment from the CRM", { event: "previsit_auto", visitId, started: result.started });
      return result.started;
    } catch (error) {
      // The questions are stored and marked as failed, or there was nothing to ask. Either way the consultant
      // sees it on the visit and can send them by hand; trying again every ten minutes would not help.
      settled.add(visitId);
      log.warn("Pre-visit prep could not be started for an appointment from the CRM", { event: "previsit_auto_failed", visitId, reason: error instanceof Error ? error.message : String(error) });
      return false;
    } finally {
      starting.delete(visitId);
    }
  };

  return {
    /** Called when the CRM sent an appointment. Starts the questions when they are due, in the background. */
    consider: async (integration: IntegrationRow, visit: VisitRow): Promise<"started" | "scheduled" | "off"> => {
      const timing = prepTiming(integration, visit, now());
      if (timing === "never") return "off";
      if (settled.has(visit.visitId)) return "off";
      if (prepRequests(await store.listOutreach(visit.visitId).catch(() => [])).length > 0) {
        settled.add(visit.visitId);
        return "off";
      }
      if (timing === "later") return "scheduled";
      void start(visit);
      return "started";
    },

    /** Looks over all coming appointments and starts what is due. Returns how many were started. */
    sweep: async (): Promise<number> => {
      const integrations = new Map((await deps.directory.list()).filter((integration) => integration.autoPrep).map((integration) => [integration.integrationId, integration]));
      if (integrations.size === 0) return 0;
      const due = (await store.listVisits()).filter((visit) => {
        const integration = isCrmVisit(visit) ? integrations.get(visit.integrationId) : undefined;
        return integration !== undefined && !settled.has(visit.visitId) && prepTiming(integration, visit, now()) === "now";
      });
      if (due.length === 0) return 0;
      // Another server copy may have found the same visits at the same moment.
      if (deps.jitterMs) await new Promise((done) => setTimeout(done, Math.random() * deps.jitterMs!));
      let started = 0;
      for (const visit of due) if (await start(visit)) started += 1;
      return started;
    },

    /** Runs the sweep every ten minutes for as long as the server lives. */
    startTimer(): void {
      const tick = () => void this.sweep().catch((error) => log.warn("The look for due pre-visit questions failed", { event: "previsit_sweep_failed", error }));
      setTimeout(tick, 30_000).unref();
      setInterval(tick, SWEEP_MS).unref();
    },
  };
}
