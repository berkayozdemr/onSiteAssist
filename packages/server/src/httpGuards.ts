/**
 * Guards in front of every API route: a size limit on request bodies, a rate limit per client, and the
 * usual security headers. The routes keep their own checks (file type, size per file, body shape); these
 * guards stop a request before its body is read into memory.
 *
 * The rate limit is counted in memory, so it holds per server copy. With several copies behind the load
 * balancer the real limit is that many times higher. That is enough to stop a runaway client or a script;
 * a shared limit would need Redis or Cloud Armor.
 */
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { log } from "./log";

const MB = 1024 * 1024;

/** The only routes that take a file. Everywhere else a multipart body gets the small limit of its kind. */
const UPLOAD_PATHS = [/^\/api\/visits\/[^/]+\/photos$/, /^\/api\/visits\/[^/]+\/voice-notes$/, /^\/api\/visits\/[^/]+\/items\/[^/]+\/parts\/[^/]+\/photos$/, /^\/api\/h\/[^/]+\/photo$/];

/**
 * The largest body a request may have, by where it goes. Cloud Run itself stops at 32 MB per request.
 * The Content-Type alone never raises a limit: a caller could set it on any route.
 */
export function maxBodyBytes(method: string, path: string, contentType: string): number {
  if (method === "GET" || method === "HEAD") return 0;
  if (path === "/api/camera/hint" || /^\/api\/h\/[^/]+\/hint$/.test(path)) return 1 * MB;
  if (path.startsWith("/webhooks/")) return 64 * 1024;
  if (contentType.includes("multipart/form-data") && UPLOAD_PATHS.some((pattern) => pattern.test(path))) return 32 * MB;
  // JSON: a transcript of a two hour meeting is about 100 kB, a checklist template about 40 kB.
  return 2 * MB;
}

export function bodySizeLimit(): MiddlewareHandler {
  return (c, next) => {
    const maxSize = maxBodyBytes(c.req.method, c.req.path, c.req.header("content-type") ?? "");
    if (maxSize === 0) return next();
    return bodyLimit({
      maxSize,
      onError: (ctx) => ctx.json({ error: "too_large", message: `The request is too large. The limit here is ${maxSize >= MB ? `${Math.round(maxSize / MB)} MB` : `${Math.round(maxSize / 1024)} kB`}.` }, 413),
    })(c, next);
  };
}

// ---------------------------------------------------------------------------------------------------------
// Rate limit
// ---------------------------------------------------------------------------------------------------------

export type RateRule = { name: string; perMinute: number };

/** Which limit a request falls under. The first match wins; the costly routes come first. */
export function rateRuleFor(method: string, path: string): RateRule | null {
  if (path === "/api/health" || method === "OPTIONS") return null;
  // Ten guesses a minute make a long code impossible to find by trying.
  // Asking for a code sends an SMS, which costs money and reaches a real person.
  if (path === "/api/auth/sms/request") return { name: "login_code", perMinute: 3 };
  if (path === "/api/auth/login" || path === "/api/auth/sms/check") return { name: "login", perMinute: 10 };
  // An SMS costs money and reaches a real person.
  if (method === "POST" && /^\/api\/visits\/[^/]+\/outreach$/.test(path)) return { name: "outreach", perMinute: 10 };
  // A run, a voice note and a nameplate check each start paid model calls.
  if (method === "POST" && /^\/api\/visits\/[^/]+\/(run|voice-notes|nameplate-check|transcript)$/.test(path)) return { name: "model", perMinute: 20 };
  if (method === "POST" && path === "/api/visits") return { name: "create_visit", perMinute: 20 };
  // The guided camera asks for a hint about once a second while it is open.
  if (path.startsWith("/api/camera/")) return { name: "camera", perMinute: 180 };
  // The homeowner's guided camera asks for a hint at most every two seconds while it is open.
  if (/^\/api\/h\/[^/]+\/hint$/.test(path)) return { name: "homeowner_camera", perMinute: 60 };
  // The homeowner's page is reached with a link token and no other check.
  if (path.startsWith("/api/h/")) return { name: "homeowner", perMinute: 30 };
  if (path.startsWith("/webhooks/")) return { name: "webhook", perMinute: 300 };
  // The address field asks while the installer types. The search behind it is a free service under fair use.
  if (path === "/api/address/search") return { name: "address", perMinute: 90 };
  // A CRM sends its appointments in batches, all from one address.
  if (path.startsWith("/api/integration/")) return { name: "integration", perMinute: 600 };
  // Photo thumbnails come in bursts when a checklist opens.
  if (method === "GET") return { name: "read", perMinute: 1200 };
  return { name: "write", perMinute: 240 };
}

/**
 * The caller's address, used as a counter key and never logged. Cloud Run appends the address it saw to
 * X-Forwarded-For, so the last entry is the real one. Everything before it was sent by the caller and could be
 * made up to get a fresh counter on every request.
 */
export function clientKey(c: Context): string {
  return c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
}

export function rateLimit(options: { now?: () => number; ruleFor?: typeof rateRuleFor } = {}): MiddlewareHandler {
  const now = options.now ?? Date.now;
  const ruleFor = options.ruleFor ?? rateRuleFor;
  const WINDOW_MS = 60_000;
  const counters = new Map<string, { windowStart: number; count: number }>();
  let lastSweep = now();

  return async (c, next) => {
    const rule = ruleFor(c.req.method, c.req.path);
    if (!rule) return next();
    const at = now();
    // Old counters are dropped once a minute, so the map cannot grow without end.
    if (at - lastSweep > WINDOW_MS) {
      for (const [key, counter] of counters) if (at - counter.windowStart >= WINDOW_MS) counters.delete(key);
      lastSweep = at;
    }
    const key = `${rule.name}|${clientKey(c)}`;
    let counter = counters.get(key);
    if (!counter || at - counter.windowStart >= WINDOW_MS) {
      counter = { windowStart: at, count: 0 };
      counters.set(key, counter);
    }
    counter.count += 1;
    if (counter.count > rule.perMinute) {
      const retryAfter = Math.max(1, Math.ceil((counter.windowStart + WINDOW_MS - at) / 1000));
      // One line when a client first goes over, not one per refused request.
      if (counter.count === rule.perMinute + 1) log.warn(`Rate limit reached for ${rule.name}`, { event: "rate_limited", rule: rule.name, perMinute: rule.perMinute });
      c.header("Retry-After", String(retryAfter));
      return c.json({ error: "rate_limited", message: `Too many requests. Try again in ${retryAfter} seconds.` }, 429);
    }
    return next();
  };
}

/** No sniffing, no framing by other sites, HTTPS only, and no referrer, so a homeowner link token never leaks to another site. */
export const securityHeaders = (): MiddlewareHandler => secureHeaders({ referrerPolicy: "no-referrer", xFrameOptions: "SAMEORIGIN" });
