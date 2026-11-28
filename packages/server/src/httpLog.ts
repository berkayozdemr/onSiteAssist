/**
 * Request logging: gives every request an id, puts it and the Cloud trace into the log context, and writes
 * one `http_request` line when the reply is ready. The id goes back in the `X-Request-Id` header and in
 * every error body, so a person can quote it and we find the lines.
 */
import { newId } from "@onsite/shared";
import type { Context, ErrorHandler, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";
import { HttpError, NotImplementedError } from "./errors";
import { log, logContext, requestIdFrom, safePath, traceFromHeaders, withLogContext } from "./log";

/** Successful reads that happen all the time. They are logged at DEBUG, which production drops. */
const QUIET = [/^\/api\/photos\//, /^\/api\/health$/, /^\/health$/, /^\/api\/camera\/speech$/, /^\/api\/ops\//];

/** The route pattern, for example /api/visits/:id. Never the raw path, so the metric label stays a short fixed list. */
const matchedRoute = (c: Context): string => {
  try {
    const route = routePath(c);
    return route && route !== "*" && route !== "/*" && route !== "/api/*" ? route : "(unmatched)";
  } catch {
    return "(unmatched)";
  }
};

export function requestLogging(): MiddlewareHandler {
  return async (c, next) => {
    const path = c.req.path;
    // Files of the web app are not API traffic. Cloud Run's own request log already lists them.
    if (!path.startsWith("/api/") && !path.startsWith("/webhooks/")) return next();

    const requestId = requestIdFrom(c.req.raw.headers, () => newId("e").replace(/^e_/, "req_"));
    const visitId = /^\/api\/visits\/([\w-]{3,64})/.exec(path)?.[1];
    const context = { requestId, ...traceFromHeaders(c.req.raw.headers), ...(visitId ? { visitId } : {}) };

    return withLogContext(context, async () => {
      const started = performance.now();
      c.header("X-Request-Id", requestId);
      await next();
      const durationMs = Math.round(performance.now() - started);
      const status = c.res.status;
      const route = matchedRoute(c);
      const quiet = status < 400 && c.req.method === "GET" && QUIET.some((pattern) => pattern.test(path));
      const fields = {
        event: "http_request",
        method: c.req.method,
        route,
        status,
        /** "2xx", "4xx", "5xx": the label the request metric is split by. */
        statusClass: `${Math.floor(status / 100)}xx`,
        durationMs,
        httpRequest: {
          requestMethod: c.req.method,
          requestUrl: safePath(path),
          status,
          latency: `${(durationMs / 1000).toFixed(3)}s`,
          ...(c.res.headers.get("content-length") ? { responseSize: c.res.headers.get("content-length") } : {}),
        },
      };
      const message = `${c.req.method} ${route} ${status} ${durationMs}ms`;
      if (status >= 500) log.error(message, fields);
      else if (status >= 400 && status !== 404 && status !== 409) log.warn(message, fields);
      else if (quiet) log.debug(message, fields);
      else log.info(message, fields);
    });
  };
}

/** Turns anything a handler throws into a JSON reply, and logs what was not expected with its stack. */
export const errorHandler: ErrorHandler = (error, c) => {
  const requestId = logContext().requestId;
  if (error instanceof NotImplementedError) return c.json({ error: "not_implemented", message: error.message }, 501);
  if (error instanceof HttpError) return c.json({ error: "request_failed", message: error.message, requestId }, error.status);
  log.error(`Unhandled error in ${c.req.method} ${matchedRoute(c)}`, { event: "unhandled_error", method: c.req.method, route: matchedRoute(c), error });
  return c.json({ error: "internal_error", message: "Something went wrong.", requestId }, 500);
};
