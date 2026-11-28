/**
 * Settings an admin can change in the app, without a new deploy. One so far:
 *   homeownerContact   how the homeowner can reach the company back. Until an admin saves a value, the
 *                      HOMEOWNER_CONTACT setting of the server counts. Saved empty, the line is left out.
 *
 * Values live in the `settings` table. Rows are only added, the newest row of a key counts. The table is read
 * at most every 30 seconds per server copy; when it cannot be read, the last copy or the server setting is used.
 */
import { SaveSettingsBodySchema, type AdminSettings } from "@onsite/shared";
import type { Handler } from "hono";
import type { Config } from "./config";
import { log } from "./log";
import type { Partners } from "./partners";
import type { ClickHouseStore } from "./partners/clickhouse";
import type { Identity } from "./users";

type Deps = { config: Config; partners: Pick<Partners, "store"> };
const CACHE_MS = 30_000;
const cache = new WeakMap<ClickHouseStore, { at: number; values: Map<string, string> }>();

async function stored(store: ClickHouseStore): Promise<Map<string, string>> {
  const known = cache.get(store);
  if (known && Date.now() - known.at < CACHE_MS) return known.values;
  let values = known?.values ?? new Map<string, string>();
  try {
    values = new Map((await store.listSettings()).map((row) => [row.key, row.value]));
  } catch (error) {
    log.warn("The settings table could not be read, using the last copy", { event: "settings_read_failed", error });
  }
  cache.set(store, { at: Date.now(), values });
  return values;
}

/** How the homeowner can reach the company, or null for no contact line. */
export async function homeownerContact(deps: Deps): Promise<string | null> {
  const saved = (await stored(deps.partners.store)).get("homeownerContact");
  return saved === undefined ? deps.config.outreach.contact : saved.trim() || null;
}

/** The settings screen for admins. Mounted under /api/admin, which only admins reach (auth.adminOnly). */
export function createSettingsRoutes(deps: Deps & { identify: (c: Parameters<Handler>[0]) => Promise<Identity | null> }) {
  const { store } = deps.partners;
  const current = async (): Promise<AdminSettings> => ({ homeownerContact: (await homeownerContact(deps)) ?? "", homeownerContactDefault: deps.config.outreach.contact });

  /** GET /api/admin/settings */
  const get: Handler = async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await current());
  };

  /** PUT /api/admin/settings. Body: SaveSettingsBody. */
  const save: Handler = async (c) => {
    const body = SaveSettingsBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_settings", message: "The contact line can be 200 characters at most, on one line." }, 400);
    const by = (await deps.identify(c))?.subject ?? null;
    await store.insert("settings", [{ key: "homeownerContact", value: body.data.homeownerContact, updatedBy: by, updatedAt: new Date().toISOString() }]);
    cache.delete(store);
    log.info("Setting changed", { event: "setting_saved", key: "homeownerContact", empty: body.data.homeownerContact === "" });
    c.header("Cache-Control", "no-store");
    return c.json(await current());
  };

  return { get, save };
}
