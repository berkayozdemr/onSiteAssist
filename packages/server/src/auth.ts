/**
 * The shared access code. When ACCESS_CODE is set, every API route needs a signed-in browser, except:
 *   - /api/health                 the uptime check
 *   - /api/auth/*                 signing in and out
 *   - /api/h/*                    the homeowner's page, which is protected by its own link token
 *   - /webhooks/*                 Vonage, which is checked by its signature
 * Without ACCESS_CODE the app is open, as in local development.
 *
 * Signing in sets a cookie that holds an expiry time and an HMAC over it. The key of the HMAC is derived
 * from the code, so changing the code signs everybody out. The server keeps no session list.
 * A script can send the code itself in the X-Access-Code header instead.
 *
 * This is one code for everybody: it keeps strangers out, it does not tell consultants apart. Real accounts
 * are the next step (see "Production readiness" in the README).
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Handler, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { log } from "./log";

const COOKIE = "svc_session";
const SESSION_DAYS = 7;
const OPEN_PATHS = [/^\/api\/health$/, /^\/api\/auth\//, /^\/api\/h\//];

const sameText = (a: string, b: string): boolean => {
  // Hashing first gives both sides the same length, which timingSafeEqual needs.
  const [x, y] = [a, b].map((value) => createHash("sha256").update(value).digest());
  return timingSafeEqual(x!, y!);
};

export function createAuth(options: { accessCode?: string; secureCookie: boolean; now?: () => number }) {
  const code = options.accessCode?.trim() || undefined;
  const now = options.now ?? Date.now;
  const key = code ? createHash("sha256").update(`site-visit-copilot-session:${code}`).digest() : undefined;
  const sign = (expires: number) => createHmac("sha256", key!).update(String(expires)).digest("base64url");

  const newToken = (): string => {
    const expires = now() + SESSION_DAYS * 86_400_000;
    return `${expires}.${sign(expires)}`;
  };
  const validToken = (token: string | undefined): boolean => {
    if (!key || !token) return false;
    const [expiresText, signature] = token.split(".");
    const expires = Number(expiresText);
    if (!signature || !Number.isFinite(expires) || expires < now()) return false;
    return sameText(signature, sign(expires));
  };

  const signedIn = (c: Parameters<Handler>[0]): boolean => {
    if (!code) return true;
    const header = c.req.header("x-access-code");
    return (header !== undefined && sameText(header, code)) || validToken(getCookie(c, COOKIE));
  };

  const guard: MiddlewareHandler = async (c, next) => {
    if (!code || c.req.method === "OPTIONS" || OPEN_PATHS.some((pattern) => pattern.test(c.req.path)) || signedIn(c)) return next();
    return c.json({ error: "sign_in_required", message: "Enter the access code to continue." }, 401);
  };

  /** POST /api/auth/login. Body: { code }. */
  const login: Handler = async (c) => {
    if (!code) return c.json({ required: false, signedIn: true });
    const body = z.object({ code: z.string().max(200) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success || !sameText(body.data.code.trim(), code)) {
      log.warn("Sign-in with a wrong access code", { event: "login_failed" });
      return c.json({ error: "wrong_code", message: "That code is not right." }, 401);
    }
    setCookie(c, COOKIE, newToken(), { httpOnly: true, secure: options.secureCookie, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86_400 });
    log.info("Signed in", { event: "login" });
    return c.json({ required: true, signedIn: true });
  };

  /** GET /api/auth/session: does this app need a code, and is this browser signed in. */
  const session: Handler = (c) => c.json({ required: Boolean(code), signedIn: signedIn(c) });

  /** POST /api/auth/logout. */
  const logout: Handler = (c) => {
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ required: Boolean(code), signedIn: !code });
  };

  return { guard, login, session, logout, enabled: Boolean(code) };
}
