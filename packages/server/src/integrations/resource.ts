/** A visit as the CRM sees it: the same record in the reply to a PUT, in a GET and inside every webhook. */
import { SAMPLE_VISIT_ID, type IntegrationVisit } from "@onsite/shared";
import type { Config } from "../config";
import type { Partners } from "../partners";
import type { VisitRow } from "../partners/clickhouse";
import { loadVisit } from "../visits/routes";

type Deps = { config: Config; partners: Partners };

export const visitUrl = (config: Config, visitId: string) => `${config.publicBaseUrl.replace(/\/$/, "")}/visits/${encodeURIComponent(visitId)}`;
const plus = (phone: string) => (phone.startsWith("+") ? phone : `+${phone}`);

export async function integrationVisit(deps: Deps, visit: VisitRow): Promise<IntegrationVisit> {
  const detail = await loadVisit(deps, visit);
  const started = detail.photoCount > 0 || detail.segmentCount > 0 || detail.counts !== null;
  return {
    externalId: visit.externalId ?? "",
    visitId: visit.visitId,
    url: visitUrl(deps.config, visit.visitId),
    status: detail.closure ? "completed" : started ? "in_progress" : "scheduled",
    title: detail.name,
    customer: { name: visit.customer?.name ?? detail.name, phone: visit.homeownerPhone, email: visit.customer?.email ?? null, language: visit.customer?.language ?? null },
    address: visit.address ?? null,
    appointmentAt: visit.appointmentAt ?? null,
    installer: visit.assignee ? { ...visit.assignee, phone: plus(visit.assignee.phone) } : null,
    progress: detail.counts,
    completedAt: detail.closure?.at ?? null,
    createdAt: detail.createdAt,
    updatedAt: new Date(visit.updatedAt ?? visit.createdAt).toISOString(),
  };
}

/** The sample visit is nobody's appointment, whatever its row says. */
export const isCrmVisit = (visit: VisitRow): visit is VisitRow & { integrationId: string; externalId: string } =>
  Boolean(visit.integrationId && visit.externalId) && visit.visitId !== SAMPLE_VISIT_ID;
