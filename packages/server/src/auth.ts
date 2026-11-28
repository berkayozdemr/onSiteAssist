/**
 * Signing in. Two ways, either or both:
 *   - A code by SMS (Vonage Verify). The person types their phone number, gets a six-digit code and types it.
 *     Only numbers on LOGIN_PHONE_ALLOWLIST get a code. On when that list and the Vonage keys are set.
 *   - The shared access code (ACCESS_CODE). One code for everybody, for people without a listed number.
 * When either is set, every API route needs a signed-in browser, except:
 *   - /api/health                 the uptime check
 *   - /api/auth/*                 signing in and out
 *   - /api/h/*                    the homeowner's page, which is protected by its own link token
 *   - /webhooks/*                 Vonage, which is checked by its signature
 * With neither the app is open, as in local development.
 *
 * Signing in sets a cookie that holds an expiry time and an HMAC over it. The key of the HMAC is derived
 * from the access code (or, without one, from the Vonage secret), so changing it signs everybody out. The
 * server keeps no session list. A script can send the access code itself in the X-Access-Code header instead.
 *
 * The SMS sign-in keeps no state on the server either. Asking for a code returns a signed "challenge" that
 * holds Vonage's request id; checking the code sends it back. So the two calls may land on different server
 * copies. A number that is not on the list gets the same reply and a challenge that can never succeed, so the
 * reply does not tell a stranger which numbers are listed. (A Vonage failure is reported, which does.)
 *
 * A phone number is never logged and never stored: the per-number limit counts under a hash of it.
 *
 * A session does not say who signed in. Real accounts are the next step (see "Production readiness" in the README).
 */
import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Handler, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { log } from "./log";
import { normalizePhone } from "./partners/vonage";
import { CODE_LIFETIME_SECONDS, type VerifyClient } from "./partners/vonageVerify";

const COOKIE = "svc_session";
const SESSION_DAYS = 7;
const OPEN_PATHS = [/^\/api\/health$/, /^\/api\/auth\//, /^\/api\/h\//];

const sameText = (a: string, b: string): boolean => {
  // Hashing first gives both sides the same length, which timingSafeEqual needs.
  const [x, y] = [a, b].map((value) => createHash("sha256").update(value).digest());
  return timingSafeEqual(x!, y!);
};

/** How many codes one number may ask for in ten minutes, and how many this server copy sends in an hour. */
const CODES_PER_NUMBER = 3;
const CODES_PER_HOUR = 40;

export type SmsLogin = {
  /** The numbers that may sign in, in any spelling. */
  phones: string[];
  verify: VerifyClient;
  /** Signs sessions and challenges when there is no access code. */
  secret?: string;
};

export function createAuth(options: { accessCode?: string; sms?: SmsLogin; secureCookie: boolean; now?: () => number }) {
  const code = options.accessCode?.trim() || undefined;
  const now = options.now ?? Date.now;
  const allowed = new Set((options.sms?.phones ?? []).map(normalizePhone).filter((phone) => phone.length >= 8));
  const verify = options.sms?.verify;
  const sms = Boolean(verify?.configured && allowed.size > 0 && (code || options.sms?.secret));
  const required = Boolean(code) || sms;
  const keySource = code ?? options.sms?.secret;
  const key = required && keySource ? createHash("sha256").update(`site-visit-copilot-session:${keySource}`).digest() : undefined;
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

  type Ctx = Parameters<Handler>[0];
  const signedIn = (c: Ctx): boolean => {
    if (!required) return true;
    const header = c.req.header("x-access-code");
    return (code !== undefined && header !== undefined && sameText(header, code)) || validToken(getCookie(c, COOKIE));
  };
  /** What the web app needs to draw the right form. */
  const state = (isSignedIn: boolean) => ({ required, signedIn: isSignedIn, smsLogin: sms, codeLogin: Boolean(code) });
  const startSession = (c: Ctx, method: "code" | "sms") => {
    setCookie(c, COOKIE, newToken(), { httpOnly: true, secure: options.secureCookie, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86_400 });
    log.info("Signed in", { event: "login", method });
    return c.json(state(true));
  };

  const guard: MiddlewareHandler = async (c, next) => {
    if (!required || c.req.method === "OPTIONS" || OPEN_PATHS.some((pattern) => pattern.test(c.req.path)) || signedIn(c)) return next();
    return c.json({ error: "sign_in_required", message: "Sign in to continue." }, 401);
  };

  /** POST /api/auth/login. Body: { code }. */
  const login: Handler = async (c) => {
    if (!required) return c.json(state(true));
    const body = z.object({ code: z.string().max(200) }).safeParse(await c.req.json().catch(() => null));
    if (!code || !body.success || !sameText(body.data.code.trim(), code)) {
      log.warn("Sign-in with a wrong access code", { event: "login_failed", method: "code" });
      return c.json({ error: "wrong_code", message: "That code is not right." }, 401);
    }
    return startSession(c, "code");
  };

  // --- code by SMS

  const signChallenge = (kind: "real" | "decoy", requestId: string, expires: number) =>
    createHmac("sha256", key!).update(`challenge:${kind}:${requestId}.${expires}`).digest("base64url");
  const newChallenge = (kind: "real" | "decoy", requestId: string): string => {
    const expires = now() + CODE_LIFETIME_SECONDS * 1000;
    return `${requestId}.${expires}.${signChallenge(kind, requestId, expires)}`;
  };
  /** The Vonage request id of a challenge we made, "decoy" for one that was never sent, null for anything else. */
  const readChallenge = (challenge: string): { requestId: string } | "decoy" | "expired" | null => {
    const [requestId, expiresText, signature] = challenge.split(".");
    const expires = Number(expiresText);
    if (!requestId || !signature || !Number.isFinite(expires)) return null;
    const real = sameText(signature, signChallenge("real", requestId, expires));
    const decoy = sameText(signature, signChallenge("decoy", requestId, expires));
    if (!real && !decoy) return null;
    if (expires < now()) return "expired";
    return real ? { requestId } : "decoy";
  };

  /** Times of the codes asked for, per hashed number and overall. Kept in memory, so the limits hold per server copy. */
  const askedByNumber = new Map<string, number[]>();
  let sentAt: number[] = [];
  const tooManyFor = (phone: string): boolean => {
    const at = now();
    const numberKey = createHash("sha256").update(`login-number:${phone}`).digest("base64url");
    if (askedByNumber.size > 5000) for (const [entry, times] of askedByNumber) if (times.every((time) => at - time > 600_000)) askedByNumber.delete(entry);
    const times = (askedByNumber.get(numberKey) ?? []).filter((time) => at - time <= 600_000);
    times.push(at);
    askedByNumber.set(numberKey, times);
    return times.length > CODES_PER_NUMBER;
  };

  /** POST /api/auth/sms/request. Body: { phone }. Replies { challenge } whether or not the number is listed. */
  const requestCode: Handler = async (c) => {
    if (!sms || !verify) return c.json({ error: "not_available", message: "Signing in by SMS is not set up here." }, 404);
    const body = z.object({ phone: z.string().min(6).max(40) }).safeParse(await c.req.json().catch(() => null));
    const phone = body.success ? normalizePhone(body.data.phone) : "";
    if (!/^\d{8,15}$/.test(phone)) return c.json({ error: "bad_phone", message: "Enter the phone number with its country code, for example +49 170 1234567." }, 400);
    if (tooManyFor(phone)) {
      log.warn("Too many sign-in codes asked for one number", { event: "login_code_refused", reason: "number_limit" });
      return c.json({ error: "rate_limited", message: "Too many codes for this number. Wait ten minutes and try again." }, 429);
    }
    if (!allowed.has(phone)) {
      log.warn("Sign-in code asked for a number that is not on the list", { event: "login_code_refused", reason: "not_listed" });
      return c.json({ challenge: newChallenge("decoy", randomUUID()), expiresInSeconds: CODE_LIFETIME_SECONDS });
    }
    sentAt = sentAt.filter((time) => now() - time <= 3_600_000);
    if (sentAt.length >= CODES_PER_HOUR) {
      log.error("The hourly limit of sign-in codes is reached", { event: "login_code_refused", reason: "hourly_limit" });
      return c.json({ error: "rate_limited", message: "Too many codes were sent in the last hour. Try again later." }, 429);
    }
    sentAt.push(now());
    try {
      const { requestId } = await verify.start({ to: phone });
      log.info("Sign-in code sent", { event: "login_code_sent" });
      return c.json({ challenge: newChallenge("real", requestId), expiresInSeconds: CODE_LIFETIME_SECONDS });
    } catch (error) {
      log.error("Vonage did not send a sign-in code", { event: "login_code_failed", error });
      return c.json({ error: "sms_failed", message: "The code could not be sent. Try again in a minute." }, 502);
    }
  };

  /** POST /api/auth/sms/check. Body: { challenge, code }. */
  const checkCode: Handler = async (c) => {
    if (!sms || !verify) return c.json({ error: "not_available", message: "Signing in by SMS is not set up here." }, 404);
    const body = z.object({ challenge: z.string().max(300), code: z.string().trim().regex(/^\d{4,10}$/) }).safeParse(await c.req.json().catch(() => null));
    const challenge = body.success ? readChallenge(body.data.challenge) : null;
    const wrong = () => {
      log.warn("Sign-in with a wrong SMS code", { event: "login_failed", method: "sms" });
      return c.json({ error: "wrong_code", message: "That code is not right." }, 401);
    };
    const over = () => c.json({ error: "code_expired", message: "That code is no longer good. Ask for a new one." }, 410);
    if (!body.success || challenge === null || challenge === "decoy") return wrong();
    if (challenge === "expired") return over();
    try {
      const result = await verify.check({ requestId: challenge.requestId, code: body.data.code });
      if (result === "ok") return startSession(c, "sms");
      return result === "expired" ? over() : wrong();
    } catch (error) {
      log.error("Vonage could not check a sign-in code", { event: "login_code_failed", error });
      return c.json({ error: "sms_failed", message: "The code could not be checked. Try again in a minute." }, 502);
    }
  };

  /** GET /api/auth/session: does this app need a sign-in, which ways are on, and is this browser signed in. */
  const session: Handler = (c) => c.json(state(signedIn(c)));

  /** POST /api/auth/logout. */
  const logout: Handler = (c) => {
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json(state(!required));
  };

  return { guard, login, requestCode, checkCode, session, logout, enabled: required, smsLogin: sms };
}
