/**
 * Structured logging. In production every line is one JSON object on stdout, in the shape Cloud Logging
 * reads: `severity`, `message`, `time`, the trace of the request, and our own fields (requestId, visitId,
 * runId, step, durationMs, model, tokens). In development the same lines are printed as short text.
 *
 * The context (request, visit, run, step) travels with the async call chain, so a line logged deep inside
 * a pipeline step carries the ids of the request that started the run without passing them around.
 *
 * Nothing personal or secret may reach a log line. `redact` is applied to every line: values under keys such
 * as phone, token or apiKey are replaced, and phone numbers, email addresses, API keys and homeowner link
 * tokens are cut out of every string. Never log a transcript text, an SMS text, a name or a photo.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type Severity = "DEBUG" | "INFO" | "WARNING" | "ERROR" | "CRITICAL";
const RANK: Record<Severity, number> = { DEBUG: 0, INFO: 1, WARNING: 2, ERROR: 3, CRITICAL: 4 };

export type LogContext = {
  requestId?: string;
  /** Trace id of the request, from Cloud Run's X-Cloud-Trace-Context or a W3C traceparent header. */
  traceId?: string;
  spanId?: string;
  visitId?: string;
  runId?: string;
  step?: string;
};

export type LogFields = Record<string, unknown> & { error?: unknown };

type Settings = { json: boolean; minSeverity: Severity; projectId?: string; write: (line: string) => void };

const settings: Settings = { json: false, minSeverity: "WARNING", write: (line) => void process.stdout.write(`${line}\n`) };
const storage = new AsyncLocalStorage<LogContext>();

/** Called once at startup. Before that (and in tests) only warnings and errors are printed, as text. */
export function configureLogging(options: Partial<Settings>): void {
  Object.assign(settings, options);
}

/** Runs `fn` with extra context. Everything logged inside, also after an await, carries it. */
export function withLogContext<T>(extra: LogContext, fn: () => T): T {
  return storage.run({ ...storage.getStore(), ...extra }, fn);
}

export function logContext(): LogContext {
  return storage.getStore() ?? {};
}

// ---------------------------------------------------------------------------------------------------------
// Redaction
// ---------------------------------------------------------------------------------------------------------

/** Keys whose value is never logged. `inputTokens` and `outputTokens` are counts and stay. */
const SECRET_KEY = /phone|msisdn|password|secret|api_?key|authorization|cookie|(^|_)token$|Token$|^(text|quote|transcript|caption|speaker|homeowner.*)$/i;

const SCRUBS: Array<[RegExp, string]> = [
  [/AIza[\w-]{20,}/g, "[api-key]"],
  [/([?&](?:key|api_key|apikey|api-key|token|sig)=)[^&\s"']+/gi, "$1[redacted]"],
  [/(\bBearer |\bBasic )[\w+/=.-]{8,}/g, "$1[redacted]"],
  [/\/h\/[\w-]{6,}/g, "/h/[token]"],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]"],
  [/\+\d[\d\s()/-]{6,}\d/g, "[phone]"],
  [/(?<![\w.-])(?:00|0)?\d{9,15}(?![\w.-])/g, "[phone]"],
];

export function scrub(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SCRUBS) out = out.replace(pattern, replacement);
  return out;
}

/** A copy that is safe to log. Exported for tests. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrub(value.length > 2000 ? `${value.slice(0, 2000)}…` : value);
  if (value === null || typeof value !== "object") return typeof value === "bigint" ? String(value) : value;
  if (value instanceof Error) return { name: value.name, message: scrub(value.message) };
  if (value instanceof Uint8Array) return `[${value.byteLength} bytes]`;
  if (depth >= 4) return "[nested]";
  if (Array.isArray(value)) return value.slice(0, 20).map((entry) => redact(entry, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    out[key] = SECRET_KEY.test(key) ? "[redacted]" : redact(entry, depth + 1);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------------------------------------

function errorFields(error: unknown): Record<string, unknown> {
  if (error === undefined) return {};
  if (!(error instanceof Error)) return { error: { name: "NonError", message: scrub(String(error)) } };
  const status = (error as { status?: unknown }).status;
  const code = (error as { code?: unknown }).code;
  return {
    error: {
      name: error.name,
      message: scrub(error.message),
      ...(typeof status === "number" ? { status } : {}),
      ...(typeof code === "string" || typeof code === "number" ? { code } : {}),
      ...(error.cause !== undefined ? { cause: scrub(error.cause instanceof Error ? `${error.cause.name}: ${error.cause.message}` : String(error.cause)) } : {}),
    },
    // Cloud Error Reporting groups errors by this field.
    ...(error.stack ? { stack_trace: scrub(error.stack) } : {}),
  };
}

function write(severity: Severity, message: string, fields: LogFields = {}): void {
  if (RANK[severity] < RANK[settings.minSeverity]) return;
  const { error, ...rest } = fields;
  const { traceId, spanId, ...context } = logContext();
  const safe = redact(rest) as Record<string, unknown>;
  const failure = errorFields(error);

  if (!settings.json) {
    const extras = Object.entries({ ...context, ...safe })
      .filter(([key]) => key !== "httpRequest")
      .map(([key, value]) => `${key}=${typeof value === "object" ? JSON.stringify(value) : String(value)}`)
      .join(" ");
    const stack = typeof failure.stack_trace === "string" ? `\n${failure.stack_trace}` : failure.error ? ` ${JSON.stringify(failure.error)}` : "";
    settings.write(`${severity.padEnd(7)} ${scrub(message)}${extras ? `  ${extras}` : ""}${stack}`);
    return;
  }

  const entry: Record<string, unknown> = {
    severity,
    message: scrub(message),
    time: new Date().toISOString(),
    ...context,
    ...safe,
    ...failure,
  };
  if (traceId) {
    entry["logging.googleapis.com/trace"] = settings.projectId ? `projects/${settings.projectId}/traces/${traceId}` : traceId;
    if (spanId) entry["logging.googleapis.com/spanId"] = spanId;
  }
  if (error !== undefined && RANK[severity] >= RANK.ERROR) {
    entry["@type"] = "type.googleapis.com/google.devtools.clouderrorreporting.v1beta1.ReportedError";
  }
  let line: string;
  try {
    line = JSON.stringify(entry);
  } catch {
    line = JSON.stringify({ severity, message: scrub(message), time: entry.time, ...context, note: "Fields could not be serialised." });
  }
  settings.write(line);
}

/**
 * `event` names the kind of line and is what the log-based metrics filter on (http_request, gemini_call,
 * run_completed, run_failed and so on). See ops/monitoring.
 */
export const log = {
  debug: (message: string, fields?: LogFields) => write("DEBUG", message, fields),
  info: (message: string, fields?: LogFields) => write("INFO", message, fields),
  warn: (message: string, fields?: LogFields) => write("WARNING", message, fields),
  error: (message: string, fields?: LogFields) => write("ERROR", message, fields),
  critical: (message: string, fields?: LogFields) => write("CRITICAL", message, fields),
};

/**
 * Sends console.log, console.warn and console.error through the logger, so a stray console call in a module
 * or a library is still one redacted JSON line with the ids of its request.
 */
export function bridgeConsole(): void {
  const forward =
    (severity: Severity) =>
    (...args: unknown[]): void => {
      const error = args.find((arg): arg is Error => arg instanceof Error);
      const message = args
        .filter((arg) => arg !== error)
        .map((arg) => (typeof arg === "string" ? arg : JSON.stringify(redact(arg))))
        .join(" ");
      write(severity, message || error?.message || "", { event: "console", ...(error ? { error } : {}) });
    };
  console.log = forward("INFO");
  console.info = forward("INFO");
  console.warn = forward("WARNING");
  console.error = forward("ERROR");
}

// ---------------------------------------------------------------------------------------------------------
// Request ids and traces
// ---------------------------------------------------------------------------------------------------------

/** Reads the trace of a request from the headers Cloud Run sets. */
export function traceFromHeaders(headers: Headers): { traceId?: string; spanId?: string } {
  const cloud = /^([0-9a-f]{32})(?:\/(\d+))?/i.exec(headers.get("x-cloud-trace-context") ?? "");
  if (cloud?.[1]) {
    // Cloud Run gives the span as a decimal number. Cloud Logging wants 16 hex characters.
    const spanId = cloud[2] ? BigInt(cloud[2]).toString(16).padStart(16, "0") : undefined;
    return { traceId: cloud[1].toLowerCase(), ...(spanId ? { spanId } : {}) };
  }
  const w3c = /^[0-9a-f]{2}-([0-9a-f]{32})-([0-9a-f]{16})-/i.exec(headers.get("traceparent") ?? "");
  return w3c?.[1] && w3c[2] ? { traceId: w3c[1].toLowerCase(), spanId: w3c[2].toLowerCase() } : {};
}

/** A caller's own request id is kept when it is plain enough to be safe in a log line and a header. */
export function requestIdFrom(headers: Headers, make: () => string): string {
  const given = headers.get("x-request-id") ?? "";
  return /^[\w.-]{6,64}$/.test(given) ? given : make();
}

/** The path of a request for the logs: no query string, and no homeowner link token. */
export function safePath(path: string): string {
  return scrub(path.split("?")[0] ?? "");
}
