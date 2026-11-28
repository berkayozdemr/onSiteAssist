/**
 * The "CRM integrations" part of the Admin page: make an integration and its API key, set where webhooks go
 * and which, switch the two automatic steps on or off, replace the key, and remove the integration.
 * Mounted under /api/admin, which only admins reach (auth.adminOnly).
 */
import { SaveIntegrationBodySchema, type Integration, type IntegrationCreated, type IntegrationsReply, type WebhookDelivery } from "@onsite/shared";
import type { Context, Handler } from "hono";
import type { Config } from "../config";
import { log } from "../log";
import type { Partners } from "../partners";
import type { IntegrationRow, WebhookDeliveryRow } from "../partners/clickhouse";
import type { Identity } from "../users";
import { cleanWebhookUrl, DEFAULT_EVENTS, type IntegrationDirectory, type IntegrationInput } from "./directory";
import type { Webhooks } from "./webhooks";

type Deps = { config: Config; partners: Pick<Partners, "store">; directory: IntegrationDirectory; webhooks: Pick<Webhooks, "send">; identify: (c: Context) => Promise<Identity | null> };

const RECENT_DELIVERIES = 5;
const deliveryView = ({ integrationId: _integrationId, ...delivery }: WebhookDeliveryRow): WebhookDelivery => delivery;

export function createIntegrationAdminRoutes(deps: Deps) {
  const { directory } = deps;
  const { store } = deps.partners;

  const listing = async (): Promise<IntegrationsReply> => {
    const [rows, deliveries] = await Promise.all([directory.list(), store.listWebhookDeliveries(RECENT_DELIVERIES).catch(() => [])]);
    return {
      integrations: rows.map((row): Integration => ({
        integrationId: row.integrationId,
        name: row.name,
        keyPrefix: row.keyPrefix,
        webhookUrl: row.webhookUrl,
        webhookSecret: row.webhookSecret,
        events: row.events,
        autoPrep: row.autoPrep,
        prepDaysBefore: row.prepDaysBefore ?? null,
        createUsers: row.createUsers,
        createdAt: row.createdAt,
        recentDeliveries: deliveries.filter((delivery) => delivery.integrationId === row.integrationId).map(deliveryView),
      })),
    };
  };
  const reply = async (c: Context, extra: object = {}, status: 200 | 201 = 200) => {
    c.header("Cache-Control", "no-store");
    return c.json({ ...(await listing()), ...extra }, status);
  };
  const refuse = (c: Context, error: string, message: string, status: 400 | 404 = 400) => c.json({ error, message }, status);
  const by = async (c: Context) => (await deps.identify(c))?.subject ?? null;
  const current = (c: Context): Promise<IntegrationRow | null> => directory.get(c.req.param("id") ?? "");
  const missing = (c: Context) => refuse(c, "not_found", "There is no integration with this id.", 404);

  /** The settings in a request body, checked. A string is the reason they were refused. */
  const read = async (c: Context, before?: IntegrationRow): Promise<IntegrationInput | string> => {
    const body = SaveIntegrationBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return "Give the integration a name of at most 80 characters.";
    const wanted = body.data.webhookUrl?.trim() || null;
    const webhookUrl = wanted ? cleanWebhookUrl(wanted, !deps.config.isProduction) : null;
    if (wanted && !webhookUrl) return "The webhook address must be a full address that starts with https://.";
    return {
      name: body.data.name,
      webhookUrl,
      events: body.data.events ?? before?.events ?? DEFAULT_EVENTS,
      autoPrep: body.data.autoPrep ?? before?.autoPrep ?? false,
      prepDaysBefore: body.data.prepDaysBefore === undefined ? (before?.prepDaysBefore ?? null) : body.data.prepDaysBefore,
      createUsers: body.data.createUsers ?? before?.createUsers ?? false,
    };
  };

  /** GET /api/admin/integrations */
  const list: Handler = (c) => reply(c);

  /** POST /api/admin/integrations. The reply is the only time the key can be read. */
  const create: Handler = async (c) => {
    const input = await read(c);
    if (typeof input === "string") return refuse(c, "bad_integration", input);
    const { integration, apiKey } = await directory.create(input, await by(c));
    log.info("Integration created", { event: "integration_saved", integrationId: integration.integrationId, isNew: true });
    return reply(c, { integrationId: integration.integrationId, apiKey } satisfies Omit<IntegrationCreated, "integrations">, 201);
  };

  /** PUT /api/admin/integrations/:id */
  const save: Handler = async (c) => {
    const before = await current(c);
    if (!before) return missing(c);
    const input = await read(c, before);
    if (typeof input === "string") return refuse(c, "bad_integration", input);
    await directory.update(before, input, await by(c));
    log.info("Integration changed", { event: "integration_saved", integrationId: before.integrationId, isNew: false });
    return reply(c);
  };

  /** POST /api/admin/integrations/:id/rotate-key. The old key stops working. */
  const rotateKey: Handler = async (c) => {
    const before = await current(c);
    if (!before) return missing(c);
    const apiKey = await directory.rotateKey(before, await by(c));
    log.info("Integration key replaced", { event: "integration_key_rotated", integrationId: before.integrationId });
    return reply(c, { integrationId: before.integrationId, apiKey } satisfies Omit<IntegrationCreated, "integrations">);
  };

  /** DELETE /api/admin/integrations/:id. The key stops working. The visits it created stay. */
  const remove: Handler = async (c) => {
    const before = await current(c);
    if (!before) return missing(c);
    await directory.revoke(before, await by(c));
    log.info("Integration removed", { event: "integration_revoked", integrationId: before.integrationId });
    return reply(c);
  };

  /** POST /api/admin/integrations/:id/test-webhook. Sends a "ping" now and answers with how it went. */
  const testWebhook: Handler = async (c) => {
    const integration = await current(c);
    if (!integration) return missing(c);
    if (!integration.webhookUrl) return refuse(c, "no_webhook", "Save a webhook address first.");
    const delivery = await deps.webhooks.send(deps, integration, { type: "ping", data: { message: "This is a test from Site Visit Copilot." } }, null, 1);
    c.header("Cache-Control", "no-store");
    return c.json(deliveryView(delivery));
  };

  return { list, create, save, rotateKey, remove, testWebhook };
}
