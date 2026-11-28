/**
 * The people who may sign in with their phone, and their roles. Three sources, in this order:
 *   1. ADMIN_PHONES            always an admin. The way back in when the table is empty or wrong, so the app
 *                              cannot change or remove these.
 *   2. the `users` table       added, changed and removed by an admin on the Users page. Rows are only added;
 *                              the newest row of a number counts, and a removed number stays removed.
 *   3. LOGIN_PHONE_ALLOWLIST   the list from before there were users. Each number is an installer.
 *
 * The table is read at most every 30 seconds per server copy, so a change made on another copy takes that long
 * to arrive. When ClickHouse cannot be read, the last good copy is used, and without one the two lists above.
 *
 * Phone numbers are stored (they are the account), but never logged.
 */
import { SaveUserBodySchema, type Role, type User, type UsersReply } from "@onsite/shared";
import type { Handler } from "hono";
import { log } from "./log";
import type { ClickHouseStore, UserRow } from "./partners/clickhouse";
import { normalizePhone } from "./partners/vonage";

export type KnownUser = { phone: string; name: string | null; email: string | null; role: Role; pinned: boolean };
/** Who is behind a request. `subject` is the phone number in digits, or the way in for people without one. */
export type Identity = { role: Role; subject: string; name: string | null };

export type UserDirectory = ReturnType<typeof createUserDirectory>;

const CACHE_MS = 30_000;
const validPhone = (phone: string) => /^\d{8,15}$/.test(phone);
const clean = (phones: string[] | undefined) => new Set((phones ?? []).map(normalizePhone).filter(validPhone));

export function createUserDirectory(options: { store?: Pick<ClickHouseStore, "listUsers" | "insert">; adminPhones?: string[]; installerPhones?: string[]; now?: () => number }) {
  const now = options.now ?? Date.now;
  const admins = clean(options.adminPhones);
  const installers = clean(options.installerPhones);
  let cache: { at: number; rows: Map<string, UserRow> } | null = null;

  const stored = async (): Promise<Map<string, UserRow>> => {
    if (!options.store) return new Map();
    if (cache && now() - cache.at < CACHE_MS) return cache.rows;
    try {
      cache = { at: now(), rows: new Map((await options.store.listUsers()).map((row) => [row.phone, row])) };
    } catch (error) {
      log.warn("The users table could not be read, using the last copy", { event: "users_read_failed", error });
      // Do not ask again on every request while the database is down.
      cache = { at: now(), rows: cache?.rows ?? new Map() };
    }
    return cache.rows;
  };

  const resolve = (phone: string, row: UserRow | undefined): KnownUser | null => {
    const email = row && !row.removed ? (row.email ?? null) : null;
    if (admins.has(phone)) return { phone, name: row?.name ?? null, email, role: "admin", pinned: true };
    if (row) return row.removed ? null : { phone, name: row.name, email, role: row.role, pinned: false };
    return installers.has(phone) ? { phone, name: null, email: null, role: "installer", pinned: false } : null;
  };

  const write = async (row: UserRow) => {
    if (!options.store) throw new Error("There is no store to keep users in.");
    await options.store.insert("users", [row]);
    cache = null;
  };

  return {
    /** How many numbers the two settings list. SMS sign-in is on only with at least one. */
    listedInSettings: admins.size + installers.size,
    /** Takes a number in any spelling. */
    find: async (phone: string): Promise<KnownUser | null> => {
      const digits = normalizePhone(phone);
      return validPhone(digits) ? resolve(digits, (await stored()).get(digits)) : null;
    },
    /** The user with this email address, for a CRM that names people that way. Upper and lower case count as the same. */
    findByEmail: async (email: string): Promise<KnownUser | null> => {
      const wanted = email.trim().toLowerCase();
      if (!wanted) return null;
      const rows = await stored();
      for (const [phone, row] of rows) {
        if (row.email?.toLowerCase() !== wanted) continue;
        const user = resolve(phone, row);
        if (user) return user;
      }
      return null;
    },
    /** Admins first, then by name, then the ones without a name by number. */
    list: async (): Promise<KnownUser[]> => {
      const rows = await stored();
      return [...new Set([...admins, ...rows.keys(), ...installers])]
        .map((phone) => resolve(phone, rows.get(phone)))
        .filter((user): user is KnownUser => user !== null)
        .sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin") || Number(a.name === null) - Number(b.name === null) || (a.name ?? "").localeCompare(b.name ?? "") || a.phone.localeCompare(b.phone));
    },
    save: (user: { phone: string; name: string | null; email?: string | null; role: Role }, by: string) =>
      write({ phone: user.phone, name: user.name, email: user.email?.trim() || null, role: user.role, removed: false, updatedBy: by, updatedAt: new Date(now()).toISOString() }),
    remove: (user: KnownUser, by: string) => write({ phone: user.phone, name: user.name, role: user.role, removed: true, updatedBy: by, updatedAt: new Date(now()).toISOString() }),
  };
}

/** The user list for admins. Mounted under /api/admin, which only admins reach (auth.adminOnly). */
export function createUserRoutes(deps: { users: UserDirectory; identify: (c: Parameters<Handler>[0]) => Promise<Identity | null> }) {
  const { users } = deps;
  type Ctx = Parameters<Handler>[0];

  const reply = async (c: Ctx, status: 200 | 201 = 200) => {
    const me = (await deps.identify(c))?.subject;
    const body: UsersReply = { users: (await users.list()).map((user): User => ({ ...user, phone: `+${user.phone}`, self: user.phone === me })) };
    c.header("Cache-Control", "no-store");
    return c.json(body, status);
  };
  const refuse = (c: Ctx, error: string, message: string, status: 400 | 404 | 409 = 409) => c.json({ error, message }, status);
  const OWN = "You cannot change your own role or remove yourself. Ask another admin.";
  const PINNED = "This number is an admin in the server settings (ADMIN_PHONES). Change it there.";

  /** GET /api/admin/users */
  const list: Handler = (c) => reply(c);

  /** PUT /api/admin/users. Body: SaveUserBody. Adds the number, or changes its name and role. */
  const save: Handler = async (c) => {
    const body = SaveUserBodySchema.safeParse(await c.req.json().catch(() => null));
    const phone = body.success ? normalizePhone(body.data.phone) : "";
    if (!body.success || !validPhone(phone)) return refuse(c, "bad_user", "Enter the phone number with its country code, for example +49 170 1234567, and pick a role.", 400);
    const me = await deps.identify(c);
    const current = await users.find(phone);
    if (me?.subject === phone && current && current.role !== body.data.role) return refuse(c, "own_account", OWN);
    if (current?.pinned && body.data.role !== "admin") return refuse(c, "pinned", PINNED);
    // An older page does not send the email address at all. It is then kept as it is.
    const email = body.data.email === undefined ? (current?.email ?? null) : body.data.email || null;
    await users.save({ phone, name: body.data.name?.trim() || null, email, role: body.data.role }, me?.subject ?? "unknown");
    log.info(current ? "User changed" : "User added", { event: "user_saved", role: body.data.role, isNew: !current });
    return reply(c, current ? 200 : 201);
  };

  /** DELETE /api/admin/users/:phone. The person is signed out within half a minute. */
  const remove: Handler = async (c) => {
    const current = await users.find(c.req.param("phone") ?? "");
    if (!current) return refuse(c, "not_found", "There is no user with this number.", 404);
    const me = await deps.identify(c);
    if (me?.subject === current.phone) return refuse(c, "own_account", OWN);
    if (current.pinned) return refuse(c, "pinned", PINNED);
    await users.remove(current, me?.subject ?? "unknown");
    log.info("User removed", { event: "user_removed", role: current.role });
    return reply(c);
  };

  return { list, save, remove };
}
