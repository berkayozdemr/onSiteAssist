/**
 * The integration API a CRM calls: create or change a visit under the CRM's own id, read it back, and fetch
 * the filled checklist. See @onsite/shared (integrationApi.ts) for the shapes and docs/integration-api.md for
 * the story.
 *
 * Every call carries an API key (`Authorization: Bearer <key>`, or `X-API-Key`). The key says which
 * integration is calling; an integration only ever sees its own visits.
 *
 * A PUT is safe to repeat. The visit id is worked out from the integration and the external id, so the same
 * appointment always lands on the same visit, also when two requests arrive at the same moment, and a PUT
 * that changes nothing writes nothing.
 */
import { createHash } from "node:crypto";
import {
  ExternalIdSchema,
  IntegrationVisitBodySchema,
  addressStreetLine,
  type Checklist,
  type IntegrationAddress,
  type IntegrationInstaller,
  type IntegrationVisit,
  type IntegrationWarning,
  type VisitAddress,
  type VisitAssignee,
} from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import type { Context, Handler, MiddlewareHandler } from "hono";
import { createAddressSearch, type AddressSearch } from "../address/search";
import type { Config } from "../config";
import { log } from "../log";
import type { Partners } from "../partners";
import type { IntegrationRow, VisitRow } from "../partners/clickhouse";
import { normalizePhone } from "../partners/vonage";
import { loadOutput } from "../pipeline/run";
import type { UserDirectory } from "../users";
import type { IntegrationDirectory } from "./directory";
import { integrationDocsPage, openApiDocument } from "./openapi";
import type { AutoPrep } from "./prep";
import { integrationVisit, isCrmVisit } from "./resource";

type Deps = {
  config: Config;
  partners: Partners;
  directory: Pick<IntegrationDirectory, "findByKey">;
  users: Pick<UserDirectory, "find" | "findByEmail" | "save">;
  /** Looks up the position of an address the CRM sent without one. */
  addressSearch?: AddressSearch;
  /** Sends the questions to the homeowner by the appointment date. Left out, nothing is sent by itself. */
  prep?: Pick<AutoPrep, "consider">;
};

const INTEGRATION = "integration";
const integrationOf = (c: Context): IntegrationRow => c.get(INTEGRATION as never) as IntegrationRow;
const fail = (c: Context, status: 400 | 401 | 404 | 409 | 422, error: string, message: string, details?: unknown) => c.json({ error, message, ...(details ? { details } : {}) }, status);

/** The same appointment of the same integration is always the same visit. */
export const crmVisitId = (integrationId: string, externalId: string): string => `v_${createHash("sha256").update(`${integrationId}\n${externalId}`).digest("hex").slice(0, 24)}`;

const sameText = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
const sameAddress = (a: IntegrationAddress, b: VisitAddress) =>
  sameText(a.street, b.street) && sameText(a.houseNumber, b.houseNumber) && sameText(a.postalCode, b.postalCode) && sameText(a.city, b.city) && a.countryCode === b.countryCode;

/** JSON with the keys in order and nothing for null, so two records with the same content give the same text. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).filter(([, entry]) => entry !== null && entry !== undefined).sort(([x], [y]) => x.localeCompare(y)))
      : inner,
  );

export function createIntegrationRoutes(deps: Deps) {
  const { store } = deps.partners;
  const addressSearch = deps.addressSearch ?? createAddressSearch(deps.config.addressSearch);
  /** Lets a request through when it carries the key of an integration. */
  const requireKey: MiddlewareHandler = async (c, next) => {
    const bearer = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    const key = bearer ?? c.req.header("x-api-key") ?? "";
    const integration = key ? await deps.directory.findByKey(key) : null;
    if (!integration) {
      c.header("WWW-Authenticate", 'Bearer realm="integration"');
      return fail(c, 401, "invalid_api_key", "Send the integration's API key as: Authorization: Bearer <key>.");
    }
    c.set(INTEGRATION as never, integration as never);
    c.header("Cache-Control", "no-store");
    return next();
  };

  /** The address with its position: the CRM's own, the one already stored, or looked up. Null when it cannot be found. */
  const locate = async (address: IntegrationAddress, known: VisitAddress | null | undefined): Promise<VisitAddress | null> => {
    const base = { street: address.street, houseNumber: address.houseNumber ?? null, postalCode: address.postalCode ?? null, city: address.city, countryCode: address.countryCode };
    if (typeof address.latitude === "number" && typeof address.longitude === "number") return { ...base, latitude: address.latitude, longitude: address.longitude };
    if (known && sameAddress(address, known)) return { ...base, latitude: known.latitude, longitude: known.longitude };
    try {
      const hits = (await addressSearch.search([addressStreetLine(base), base.postalCode, base.city].filter(Boolean).join(" "))).filter((hit) => hit.countryCode === base.countryCode);
      // The right town, and the house itself when the search knows it. A hit in another postal code is another street of that name.
      const inTown = hits.filter((hit) => (base.postalCode ? hit.postalCode === base.postalCode : sameText(hit.city, base.city)));
      const hit = inTown.find((candidate) => sameText(candidate.houseNumber, base.houseNumber)) ?? inTown[0];
      return hit ? { ...base, latitude: hit.latitude, longitude: hit.longitude } : null;
    } catch {
      return null;
    }
  };

  /** The user the CRM means. A person the app does not know is added when the integration allows it and there is a phone number. */
  const assign = async (installer: IntegrationInstaller, integration: IntegrationRow): Promise<VisitAssignee | null> => {
    const phone = installer.phone ? normalizePhone(installer.phone) : "";
    const found = (phone ? await deps.users.find(phone) : null) ?? (installer.email ? await deps.users.findByEmail(installer.email) : null);
    if (found) {
      // The CRM knows an email address we did not have yet: keep it, so the next appointment may name the person by it.
      if (!found.email && installer.email && !found.pinned) await deps.users.save({ ...found, email: installer.email }, `integration:${integration.integrationId}`).catch(() => undefined);
      return { phone: found.phone, name: found.name ?? installer.name?.trim() ?? null, role: found.role };
    }
    if (!integration.createUsers || !/^\d{8,15}$/.test(phone)) return null;
    const user = { phone, name: installer.name?.trim() || null, email: installer.email ?? null, role: installer.role ?? ("installer" as const) };
    await deps.users.save(user, `integration:${integration.integrationId}`);
    log.info("User added by an integration", { event: "user_saved", role: user.role, isNew: true, integrationId: integration.integrationId });
    return { phone: user.phone, name: user.name, role: user.role };
  };

  const hasWork = async (visitId: string) => {
    const [photos, segments, answers] = await Promise.all([store.listPhotos(visitId), store.listSegments(visitId), store.latestAnswers(visitId)]);
    return photos.length + segments.length + answers.length > 0;
  };

  /** PUT /api/integration/v1/visits/:externalId */
  const upsert: Handler = async (c) => {
    const integration = integrationOf(c);
    const externalId = ExternalIdSchema.safeParse(c.req.param("externalId"));
    if (!externalId.success) return fail(c, 400, "bad_external_id", "The external id may be 1 to 128 characters: letters, digits and . _ ~ : -");
    const body = IntegrationVisitBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) {
      return fail(c, 422, "invalid_visit", "The visit is not valid. See details for the fields.", body.error.issues.map((issue) => ({ field: issue.path.join("."), problem: issue.message })));
    }
    const input = body.data;
    const visitId = crmVisitId(integration.integrationId, externalId.data);
    const before = await store.getVisit(visitId);
    const warnings: IntegrationWarning[] = [];

    let checklistJson = before?.checklistJson ?? JSON.stringify(exampleChecklist);
    if (input.checklist !== undefined && input.checklist !== null) {
      if (!Array.isArray((input.checklist as Checklist).blocks)) return fail(c, 422, "invalid_checklist", "The checklist has no blocks. Send a template in Reonic's checklist format.");
      const sent = JSON.stringify(input.checklist);
      // Answers and photos hang on the items of the checklist they were given for.
      if (before && sent !== before.checklistJson && (await hasWork(visitId))) {
        return fail(c, 409, "checklist_locked", "This visit already has photos or answers, so its checklist can no longer be replaced.");
      }
      checklistJson = sent;
    }

    const address = input.address ? await locate(input.address, before?.address) : null;
    if (input.address && !address) warnings.push("address_not_located");
    const assignee = input.installer ? await assign(input.installer, integration) : null;
    if (input.installer && !assignee) warnings.push("installer_not_found");

    const now = new Date().toISOString();
    // An address that could not be located has no position to store. It is kept in the title, so the installer still reads it.
    const lostAddress = input.address && !address ? `, ${addressStreetLine({ ...input.address, houseNumber: input.address.houseNumber ?? null, postalCode: null })}, ${input.address.city}` : "";
    const visit: VisitRow = {
      visitId,
      name: `${input.title || input.customer.name}${lostAddress}`.slice(0, 160),
      checklistJson,
      homeownerPhone: input.customer.phone?.trim() || null,
      address,
      createdAt: before?.createdAt ?? now,
      externalId: externalId.data,
      integrationId: integration.integrationId,
      customer: { name: input.customer.name, email: input.customer.email ?? null, language: input.customer.language?.toLowerCase() ?? null },
      appointmentAt: input.appointmentAt ? new Date(input.appointmentAt).toISOString() : null,
      assignee,
      updatedAt: now,
      // Nobody in the app made it. Who sees it is decided by the assignee alone (visits/access.ts).
      createdBy: null,
    };
    const comparable = (row: VisitRow) => canonical({ ...row, updatedAt: null, createdAt: null, appointmentAt: row.appointmentAt ? Date.parse(row.appointmentAt) : null });
    const unchanged = before !== null && comparable(before) === comparable(visit);
    if (!unchanged) await store.insert("visits", [visit]);
    const stored = unchanged ? before : visit;
    if (!before) log.info("Visit created by an integration", { event: "integration_visit_created", visitId, integrationId: integration.integrationId });

    const previsitPrep = (await deps.prep?.consider(integration, stored)) ?? "off";
    if (integration.autoPrep && !stored.homeownerPhone) warnings.push("previsit_needs_customer_phone");
    const reply: IntegrationVisit = { ...(await integrationVisit(deps, stored)), warnings, previsitPrep };
    return c.json(reply, before ? 200 : 201);
  };

  const find = async (c: Context): Promise<VisitRow | null> => {
    const externalId = ExternalIdSchema.safeParse(c.req.param("externalId"));
    if (!externalId.success) return null;
    const visit = await store.getVisit(crmVisitId(integrationOf(c).integrationId, externalId.data));
    return visit && isCrmVisit(visit) && visit.integrationId === integrationOf(c).integrationId ? visit : null;
  };
  const noVisit = (c: Context) => fail(c, 404, "not_found", "There is no visit with this external id.");

  /** GET /api/integration/v1/visits/:externalId */
  const get: Handler = async (c) => {
    const visit = await find(c);
    return visit ? c.json((await integrationVisit(deps, visit)) satisfies IntegrationVisit) : noVisit(c);
  };

  /** GET /api/integration/v1/visits/:externalId/export. The filled checklist as it is now, also before the visit is done. */
  const exportChecklist: Handler = async (c) => {
    const visit = await find(c);
    return visit ? c.json(await loadOutput(deps, visit.visitId)) : noVisit(c);
  };

  /** GET /api/integration/v1/openapi.json. No key: the description holds nothing secret. */
  const openApi: Handler = (c) => c.json(openApiDocument(deps.config.publicBaseUrl));
  /** GET /api/integration/v1/docs */
  const docs: Handler = (c) => {
    // The page carries its own small style block and nothing else, so nothing may be loaded into it.
    c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");
    return c.html(integrationDocsPage(deps.config.publicBaseUrl));
  };

  return { requireKey, upsert, get, exportChecklist, openApi, docs };
}
