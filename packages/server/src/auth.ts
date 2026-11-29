/**
 * Signing in, and who may see what. Two ways in, either or both:
 *   - A code by SMS (Vonage Verify). The person types their phone number, gets a six-digit code and types it.
 *     Only numbers of known users get a code (users.ts). The user's role comes from there. On when the Vonage
 *     keys are set and ADMIN_PHONES or LOGIN_PHONE_ALLOWLIST lists at least one number.
 *   - A shared code, for people without a listed number. ACCESS_CODE signs in as an installer. ADMIN_ACCESS_CODE,
 *     when set, signs in as an admin.
 * When either is set, every API route needs a signed-in browser, except:
 *   - /api/health                 the uptime check
 *   - /api/auth/*                 signing in and out
 *   - /api/h/*                    the homeowner's page, which is protected by its own link token
 *   - /api/integration/v1/*       the API for a CRM, which is protected by an API key per integration (integrations/routes.ts)
 *   - /webhooks/*                 Vonage, which is checked by its signature
 * With neither the app is open and everybody is an admin, as in local development.
 *
 * Roles: an admin sees everything. Installers and consultants see the visits, but not the ops page, the test
 * visits or the user list: `adminOnly` answers 403 on those routes.
 *
 * Signing in sets a cookie that holds an expiry time, who signed in (the phone number, encrypted, or which
 * shared code) and an HMAC over both. The keys are derived from the two codes and the Vonage secret, so
 * changing any of them signs everybody out. The server keeps no session list. The role is not in the cookie:
 * it is looked up on every request, so a changed role or a removed user takes effect within half a minute.
 * A script can send a shared code itself in the X-Access-Code header instead.
 *
 * The SMS sign-in keeps no state on the server either. Asking for a code returns a signed "challenge" that
 * holds Vonage's request id and the encrypted number; checking the code sends it back. So the two calls may
 * land on different server copies. A number that is not known gets the same reply and a challenge that can
 * never succeed, so the reply does not tell a stranger which numbers are listed. (A Vonage failure is
 * reported, which does.)
 *
 * A phone number is never logged: the per-number limit counts under a hash of it.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { Role } from "@onsite/shared";
import type { Handler, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { log } from "./log";
import { normalizePhone } from "./partners/vonage";
import { CODE_LIFETIME_SECONDS, type VerifyClient } from "./partners/vonageVerify";
import { createUserDirectory, type Identity, type UserDirectory } from "./users";

const COOKIE = "svc_session";
const SESSION_DAYS = 7;
const OPEN_PATHS = [/^\/api\/health$/, /^\/api\/auth\//, /^\/api\/h\//, /^\/api\/integration\/v1\//];

const sameText = (a: string, b: string): boolean => {
  // Hashing first gives both sides the same length, which timingSafeEqual needs.
  const [x, y] = [a, b].map((value) => createHash("sha256").update(value).digest());
  return timingSafeEqual(x!, y!);
};

/** How many codes one number may ask for in ten minutes, and how many this server copy sends in an hour. */
const CODES_PER_NUMBER = 3;
const CODES_PER_HOUR = 40;

/** The roles the shared codes sign in as. */
const CODE_SUBJECT = "code";
const ADMIN_CODE_SUBJECT = "admin-code";

export type SmsLogin = {
  /** Numbers that may sign in as installers, in any spelling. Used when no `users` directory is passed. */
  phones?: string[];
  verify: VerifyClient;
  /** Goes into the keys that sign sessions and challenges. */
  secret?: string;
};

type Ctx = Parameters<Handler>[0];

export function createAuth(options: { accessCode?: string; adminCode?: string; loginHint?: string | null; demo?: boolean; sms?: SmsLogin; users?: UserDirectory; secureCookie: boolean; failClosed?: boolean; now?: () => number }) {
  const code = options.accessCode?.trim() || undefined;
  const adminCode = options.adminCode?.trim() || undefined;
  const now = options.now ?? Date.now;
  const users = options.users ?? createUserDirectory({ installerPhones: options.sms?.phones });
  const verify = options.sms?.verify;
  const secret = options.sms?.secret;
  const sms = Boolean(verify?.configured && users.listedInSettings > 0 && (code || adminCode || secret));
  const configured = Boolean(code || adminCode) || sms;
  /**
   * No way to sign in is set up, and the server may not run open (production). Then nobody gets in: every
   * guarded route answers 503 until ACCESS_CODE or the SMS sign-in is configured. A forgotten setting must
   * not publish customer data.
   */
  /**
   * Demo mode (DEMO_MODE=true): the operator has switched the sign-in off on purpose, for a public demonstration.
   * Nobody is asked to sign in and everybody may look at everything. index.ts refuses the changes an open app
   * must not allow. The codes and the SMS sign-in stay configured and count again once the setting is removed.
   */
  const demo = Boolean(options.demo);
  const locked = !demo && !configured && Boolean(options.failClosed);
  const required = !demo && (configured || locked);
  const derive = (purpose: string) => createHash("sha256").update(`site-visit-copilot-${purpose}:${JSON.stringify([code ?? null, adminCode ?? null, secret ?? null])}`).digest();
  const key = required ? derive("session") : undefined;
  const sealKey = derive("seal");

  /** Encrypts a short text, so a phone number is not readable in a cookie or a challenge. */
  const seal = (text: string): string => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", sealKey, iv);
    return Buffer.concat([iv, cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
  };
  const unseal = (sealed: string): string | null => {
    try {
      const bytes = Buffer.from(sealed, "base64url");
      const decipher = createDecipheriv("aes-256-gcm", sealKey, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(bytes.length - 16));
      return Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  };

  const sign = (expires: number, sealedSubject: string) => createHmac("sha256", key!).update(`session:${expires}:${sealedSubject}`).digest("base64url");
  const newToken = (subject: string): string => {
    const expires = now() + SESSION_DAYS * 86_400_000;
    const sealed = seal(subject);
    return `${expires}.${sealed}.${sign(expires, sealed)}`;
  };
  /** Who a session cookie belongs to, or null when it is not ours, changed or run out. */
  const subjectOf = (token: string | undefined): string | null => {
    if (!key || !token) return null;
    const [expiresText, sealed, signature] = token.split(".");
    const expires = Number(expiresText);
    if (!sealed || !signature || !Number.isFinite(expires) || expires < now()) return null;
    return sameText(signature, sign(expires, sealed)) ? unseal(sealed) : null;
  };

  /** The role is looked up now, not read from the cookie: a removed user is out, a changed role counts. */
  const identityOf = async (subject: string): Promise<Identity | null> => {
    if (subject === CODE_SUBJECT) return code ? { role: "installer", subject, name: null } : null;
    if (subject === ADMIN_CODE_SUBJECT) return adminCode ? { role: "admin", subject, name: null } : null;
    const user = await users.find(subject);
    return user ? { role: user.role, subject: user.phone, name: user.name } : null;
  };
  const whichCode = (given: string): string | null =>
    code !== undefined && sameText(given, code) ? CODE_SUBJECT : adminCode !== undefined && sameText(given, adminCode) ? ADMIN_CODE_SUBJECT : null;

  const found = new WeakMap<Request, Promise<Identity | null>>();
  /** Who is behind this request. Null when a sign-in is needed and there is none. Looked up once per request. */
  const identify = (c: Ctx): Promise<Identity | null> => {
    const known = found.get(c.req.raw);
    if (known) return known;
    const lookUp = async (): Promise<Identity | null> => {
      if (!required) return { role: "admin", subject: demo ? "demo" : "open", name: null };
      if (locked) return null;
      const header = c.req.header("x-access-code");
      const subject = (header !== undefined ? whichCode(header) : null) ?? subjectOf(getCookie(c, COOKIE));
      return subject ? identityOf(subject) : null;
    };
    const result = lookUp();
    found.set(c.req.raw, result);
    return result;
  };

  /** What the web app needs to draw the right form, and the right menu once signed in. */
  const state = (who: Identity | null) => ({ required, signedIn: who !== null, smsLogin: sms, codeLogin: Boolean(code || adminCode), role: who?.role ?? null, name: who?.name ?? null, ...(who === null && options.loginHint ? { loginHint: options.loginHint } : {}), ...(demo ? { demo: true } : {}) });
  const startSession = (c: Ctx, method: "code" | "sms", who: Identity) => {
    setCookie(c, COOKIE, newToken(who.subject), { httpOnly: true, secure: options.secureCookie, sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86_400 });
    log.info("Signed in", { event: "login", method, role: who.role });
    return c.json(state(who));
  };

  const guard: MiddlewareHandler = async (c, next) => {
    if (!required || c.req.method === "OPTIONS" || OPEN_PATHS.some((pattern) => pattern.test(c.req.path)) || (await identify(c))) return next();
    if (locked) return c.json({ error: "sign_in_not_configured", message: "This server has no sign-in set up, so it is closed. Set ACCESS_CODE and deploy again." }, 503);
    return c.json({ error: "sign_in_required", message: "Sign in to continue." }, 401);
  };

  /** For the routes only an admin may use. Sits behind `guard`, so a missing sign-in was already answered with 401. */
  const adminOnly: MiddlewareHandler = async (c, next) => {
    if (c.req.method === "OPTIONS" || (await identify(c))?.role === "admin") return next();
    log.warn("A page for admins was asked for without the role", { event: "admin_only_refused", path: c.req.path });
    return c.json({ error: "admins_only", message: "This page is for admins only." }, 403);
  };

  /** POST /api/auth/login. Body: { code }. */
  const login: Handler = async (c) => {
    if (!required) return c.json(state(await identify(c)));
    const body = z.object({ code: z.string().max(200) }).safeParse(await c.req.json().catch(() => null));
    const who = body.success ? await identityOf(whichCode(body.data.code.trim()) ?? "") : null;
    if (!who) {
      log.warn("Sign-in with a wrong access code", { event: "login_failed", method: "code" });
      return c.json({ error: "wrong_code", message: "That code is not right." }, 401);
    }
    return startSession(c, "code", who);
  };

  // --- code by SMS

  const signChallenge = (kind: "real" | "decoy", requestId: string, expires: number, sealedPhone: string) =>
    createHmac("sha256", key!).update(`challenge:${kind}:${requestId}.${expires}.${sealedPhone}`).digest("base64url");
  const newChallenge = (kind: "real" | "decoy", requestId: string, phone: string): string => {
    const expires = now() + CODE_LIFETIME_SECONDS * 1000;
    const sealed = seal(phone);
    return `${requestId}.${expires}.${sealed}.${signChallenge(kind, requestId, expires, sealed)}`;
  };
  /** The Vonage request id and the number of a challenge we made, "decoy" for one that was never sent, null for anything else. */
  const readChallenge = (challenge: string): { requestId: string; phone: string } | "decoy" | "expired" | null => {
    const [requestId, expiresText, sealed, signature] = challenge.split(".");
    const expires = Number(expiresText);
    if (!requestId || !sealed || !signature || !Number.isFinite(expires)) return null;
    const real = sameText(signature, signChallenge("real", requestId, expires, sealed));
    const decoy = sameText(signature, signChallenge("decoy", requestId, expires, sealed));
    if (!real && !decoy) return null;
    if (expires < now()) return "expired";
    const phone = real ? unseal(sealed) : null;
    return phone ? { requestId, phone } : "decoy";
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
    if (!(await users.find(phone))) {
      log.warn("Sign-in code asked for a number that is not a user", { event: "login_code_refused", reason: "not_listed" });
      return c.json({ challenge: newChallenge("decoy", randomUUID(), phone), expiresInSeconds: CODE_LIFETIME_SECONDS });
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
      return c.json({ challenge: newChallenge("real", requestId, phone), expiresInSeconds: CODE_LIFETIME_SECONDS });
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
      if (result !== "ok") return result === "expired" ? over() : wrong();
      // The user may have been removed in the five minutes since the code was sent.
      const who = await identityOf(challenge.phone);
      return who ? startSession(c, "sms", who) : wrong();
    } catch (error) {
      log.error("Vonage could not check a sign-in code", { event: "login_code_failed", error });
      return c.json({ error: "sms_failed", message: "The code could not be checked. Try again in a minute." }, 502);
    }
  };

  /** GET /api/auth/session: does this app need a sign-in, which ways are on, is this browser signed in, and with which role. */
  const session: Handler = async (c) => c.json(state(await identify(c)));

  /** POST /api/auth/logout. */
  const logout: Handler = (c) => {
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json(state(required ? null : { role: "admin", subject: "open", name: null }));
  };

  return { guard, adminOnly, identify, login, requestCode, checkCode, session, logout, enabled: required, smsLogin: sms, locked, demo };
}
