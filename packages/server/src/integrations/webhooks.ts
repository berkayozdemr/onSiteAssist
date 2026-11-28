/**
 * Webhooks back to the CRM. Four things are told, each only when the integration asked for it:
 *   visit.completed            the consultant marked the visit done on the final check
 *   visit.checklist_exported   sent right after it: the whole filled checklist, the same JSON as the export route
 *   visit.reopened             "done" was taken back
 *   visit.items_changed        answers changed (a run finished, somebody corrected an item). Changes of a few
 *                              seconds are sent together, with the items as they are now.
 *
 * Every webhook is a POST with a JSON body (WebhookEnvelope) and three headers:
 *   X-OnSite-Event       the event type
 *   X-OnSite-Delivery    the id of this message. A retry carries the same id, so the receiver can drop doubles.
 *   X-OnSite-Signature   t=<unix seconds>,v1=<HMAC-SHA256 of "<t>.<body>" with the integration's webhook secret, in hex>
 *
 * Any 2xx answer within ten seconds counts as received. Otherwise it is tried twice more, after 2 and after 10
 * seconds, and then given up. The last result of every webhook is stored for the Admin page. Webhooks are
 * sent from memory: one that was waiting when a server copy stopped is lost, so a CRM that must not miss
 * anything also reads GET /visits/:externalId.
 *
 * The address comes from an admin, but the request leaves from inside our network. So it must be https, is
 * not followed through redirects, and a name that points to a private or local address is refused.
 */
import { createHmac, randomUUID } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { type OutputItem, type WebhookEnvelope, type WebhookEvent } from "@onsite/shared";
import type { Config } from "../config";
import { log } from "../log";
import type { Partners } from "../partners";
import type { IntegrationRow, WebhookDeliveryRow } from "../partners/clickhouse";
import { loadOutput } from "../pipeline/run";
import type { IntegrationDirectory } from "./directory";
import type { VisitEvent } from "./events";
import { integrationVisit, isCrmVisit } from "./resource";

type Deps = { config: Config; partners: Partners };
type EventBody = WebhookEnvelope extends infer E ? (E extends { type: infer T; data: infer D } ? { type: T; data: D } : never) : never;

const TIMEOUT_MS = 10_000;

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  const ip = mapped ? mapped[1]! : address;
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (isIP(ip) === 6) {
    const lower = ip.toLowerCase();
    return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith("ff");
  }
  return true;
}

export function signWebhook(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

export type WebhookOptions = {
  directory: Pick<IntegrationDirectory, "get">;
  /** False lets a webhook go to a local or private address, for a test receiver in development. */
  publicOnly: boolean;
  fetchFn?: typeof fetch;
  /** The addresses a host name points to. */
  resolve?: (host: string) => Promise<string[]>;
  /** How long to wait before each try. */
  delaysMs?: number[];
  /** How long item changes of one visit are collected before they are sent. */
  collectMs?: number;
  now?: () => number;
};

export type Webhooks = ReturnType<typeof createWebhooks>;

export function createWebhooks(options: WebhookOptions) {
  const fetchFn = options.fetchFn ?? fetch;
  const resolve = options.resolve ?? (async (host: string) => (await dnsLookup(host, { all: true })).map((entry) => entry.address));
  const delaysMs = options.delaysMs ?? [0, 2_000, 10_000];
  const collectMs = options.collectMs ?? 3_000;
  const now = options.now ?? Date.now;
  const waiting = new Map<string, { timer: ReturnType<typeof setTimeout>; since: string; deps: Deps }>();
  const inFlight = new Set<Promise<unknown>>();

  const track = <T>(work: Promise<T>): Promise<T> => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work)).catch(() => undefined);
    return work;
  };

  /** Why this address may not be called, or null when it may. */
  const refusal = async (url: URL): Promise<string | null> => {
    if (!options.publicOnly) return null;
    if (url.protocol !== "https:") return "The webhook address must start with https://.";
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) ? [host] : await resolve(host).catch(() => []);
    if (addresses.length === 0) return "The webhook address could not be found.";
    return addresses.some(isPrivateAddress) ? "The webhook address points into a private network." : null;
  };

  /** Sends one webhook, with retries, and stores how it went. Never throws. `tries` caps the number of tries. */
  const send = async (deps: { partners: Pick<Partners, "store"> }, integration: IntegrationRow, event: EventBody, visitId: string | null, tries = delaysMs.length): Promise<WebhookDeliveryRow> => {
    const deliveryId = `whd_${randomUUID()}`;
    const envelope = { id: deliveryId, createdAt: new Date(now()).toISOString(), integrationId: integration.integrationId, ...event } as WebhookEnvelope;
    const body = JSON.stringify(envelope);
    let status: number | null = null;
    let error: string | null = null;
    let attempts = 0;
    let ok = false;

    let url: URL | null = null;
    try {
      url = new URL(integration.webhookUrl ?? "");
      error = await refusal(url);
    } catch {
      error = "The webhook address is not valid.";
    }
    if (url && !error) {
      for (const delay of delaysMs.slice(0, Math.max(1, tries))) {
        if (delay > 0) await new Promise((done) => setTimeout(done, delay));
        attempts += 1;
        try {
          const headers: Record<string, string> = { "Content-Type": "application/json", "User-Agent": "site-visit-copilot-webhooks/1", "X-OnSite-Event": event.type, "X-OnSite-Delivery": deliveryId };
          if (integration.webhookSecret) headers["X-OnSite-Signature"] = signWebhook(integration.webhookSecret, Math.floor(now() / 1000), body);
          const response = await fetchFn(url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
          status = response.status;
          ok = response.status >= 200 && response.status < 300;
          error = ok ? null : `The address answered ${response.status}.`;
          // An answer in the 400s says the receiver does not want this message. Asking again changes nothing.
          if (ok || (status >= 400 && status < 500 && status !== 408 && status !== 429)) break;
        } catch (cause) {
          status = null;
          error = cause instanceof Error && cause.name === "TimeoutError" ? "The address did not answer within ten seconds." : "The address could not be reached.";
        }
      }
    }

    const delivery: WebhookDeliveryRow = { deliveryId, integrationId: integration.integrationId, visitId, event: event.type, ok, status, attempts, error, at: new Date(now()).toISOString() };
    (ok ? log.info : log.warn)(`Webhook ${event.type} ${ok ? "delivered" : "not delivered"}`, { event: "webhook_sent", webhookEvent: event.type, integrationId: integration.integrationId, ok, status, attempts, ...(visitId ? { visitId } : {}) });
    await deps.partners.store.insert("webhook_deliveries", [delivery]).catch((cause) => log.warn("A webhook result could not be stored", { event: "webhook_log_failed", error: cause }));
    return delivery;
  };

  /** The integration of a visit, when it wants at least one of these events. */
  const listener = async (deps: Deps, visitId: string, wanted: WebhookEvent[]) => {
    const visit = await deps.partners.store.getVisit(visitId);
    if (!visit || !isCrmVisit(visit)) return null;
    const integration = await options.directory.get(visit.integrationId);
    if (!integration?.webhookUrl || !wanted.some((event) => integration.events.includes(event))) return null;
    return { visit, integration, wants: (event: WebhookEvent) => integration.events.includes(event) };
  };

  const handle = async (deps: Deps, event: VisitEvent): Promise<void> => {
    if (event.type === "completed") {
      const to = await listener(deps, event.visitId, ["visit.completed", "visit.checklist_exported"]);
      if (!to) return;
      const visit = await integrationVisit(deps, to.visit);
      const { closure } = event;
      if (to.wants("visit.completed")) await send(deps, to.integration, { type: "visit.completed", data: { visit, completedAt: closure.at, overrideReason: closure.overrideReason, openGaps: closure.openGaps } }, event.visitId);
      if (to.wants("visit.checklist_exported")) await send(deps, to.integration, { type: "visit.checklist_exported", data: { visit, checklist: await loadOutput(deps, event.visitId) } }, event.visitId);
    } else if (event.type === "reopened") {
      const to = await listener(deps, event.visitId, ["visit.reopened"]);
      if (to) await send(deps, to.integration, { type: "visit.reopened", data: { visit: await integrationVisit(deps, to.visit) } }, event.visitId);
    } else {
      const to = await listener(deps, event.visitId, ["visit.items_changed"]);
      if (!to) return;
      const [answers, output] = await Promise.all([deps.partners.store.latestAnswers(event.visitId), loadOutput(deps, event.visitId)]);
      const changed = new Set(answers.filter((answer) => answer.createdAt >= event.since).map((answer) => answer.itemId));
      const items: Record<string, OutputItem> = Object.fromEntries([...changed].flatMap((itemId) => (output.items[itemId] ? [[itemId, output.items[itemId]]] : [])));
      if (Object.keys(items).length > 0) await send(deps, to.integration, { type: "visit.items_changed", data: { visit: await integrationVisit(deps, to.visit), items } }, event.visitId);
    }
  };

  const run = (deps: Deps, event: VisitEvent) =>
    track(handle(deps, event).catch((error) => log.warn("A webhook could not be put together", { event: "webhook_failed", visitId: event.visitId, error })));

  return {
    send,
    /** The handler for events.ts. Returns at once; the sending goes on in the background. */
    onVisitEvent: (deps: Deps, event: VisitEvent): void => {
      if (event.type !== "items_changed") return void run(deps, event);
      // A run writes many answers and an edit starts a run: collect what happens to one visit for a moment.
      const known = waiting.get(event.visitId);
      if (known) clearTimeout(known.timer);
      const since = known && known.since < event.since ? known.since : event.since;
      const timer = setTimeout(() => {
        waiting.delete(event.visitId);
        void run(deps, { type: "items_changed", visitId: event.visitId, since });
      }, collectMs);
      timer.unref?.();
      waiting.set(event.visitId, { timer, since, deps });
    },
    /** For tests and for shutting down: sends what is being collected now and waits until nothing is on its way. */
    flush: async (): Promise<void> => {
      for (const [visitId, entry] of [...waiting]) {
        clearTimeout(entry.timer);
        waiting.delete(visitId);
        void run(entry.deps, { type: "items_changed", visitId, since: entry.since });
      }
      while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
    },
  };
}
