/**
 * Settings an admin can change in the app, without a new deploy. Which ones, and what a valid value is, is in
 * @onsite/shared (settingsApi.ts). This file ties each one to its place in the server config.
 *
 * How a value is found: the value an admin saved, else the server's own setting (.env, or the built-in
 * default). The saved values are written over the config object while the server runs, so the rest of the
 * server keeps reading `config.…` and always sees the value in use. Keys and secrets are not settings.
 *
 * Values live in the `settings` table as JSON. Rows are only added, the newest row of a key counts, and each
 * row says who saved it and when, so the table is also the record of who changed what. A setting put back to
 * its default is a row with the RESET marker. The table is read when the server starts and every 30 seconds
 * after that, so a change made on another server copy takes that long to arrive. When the table cannot be
 * read, the last copy stays in use.
 */
import {
  AppSettingsSchema,
  crossFieldProblems,
  mustHaveOptions,
  SaveSettingsBodySchema,
  SETTING_GROUPS,
  SETTING_KEYS,
  SETTING_LABELS,
  type AdminSettings,
  type AppSettings,
  type Checklist,
  type ClientSettings,
  type SettingChange,
  type SettingKey,
} from "@onsite/shared";
import { exampleChecklist } from "@onsite/shared/fixtures";
import type { Handler } from "hono";
import type { Config } from "./config";
import { log } from "./log";
import type { Partners } from "./partners";
import type { SettingRow } from "./partners/clickhouse";
import type { Identity, UserDirectory } from "./users";

type Deps = { config: Config; partners: Pick<Partners, "store"> & Partial<Pick<Partners, "gemini">> };

const REFRESH_MS = 30_000;
const HISTORY_ROWS = 30;
/** The stored value of a setting that was put back to its default. */
export const RESET = '{"$reset":true}';

// ---------------------------------------------------------------------------------------------------------
// Settings <-> config
// ---------------------------------------------------------------------------------------------------------

/** The settings as the config has them right now. */
export function readSettings(config: Config): AppSettings {
  const { outreach, feasibility, pipeline, gemini, prices } = config;
  return {
    companyName: config.company.name ?? "",
    homeownerContact: outreach.contact ?? "",
    language: outreach.language,
    tone: outreach.tone,
    messageNote: outreach.note ?? "",
    channel: outreach.channel,
    linkDays: outreach.ttlDays,
    prepMaxQuestions: config.previsit.maxQuestions,
    prepOpenDays: config.previsit.openDays,
    guideTopN: config.guide.topN,
    mustHaves: config.leaveGate.mustHaves,
    photoStrictness: config.photos.strictness,
    confidenceThreshold: pipeline.confidenceThreshold,
    pvKwpPerM2Min: feasibility.kwpPerM2Min,
    pvKwpPerM2Max: feasibility.kwpPerM2Max,
    obstructionLossPct: feasibility.obstructionLossPct,
    neighbourCheckM: pipeline.risk.neighbourDistanceM ?? 10,
    neighbourBlockM: feasibility.neighbourBlockM,
    passageMinWidthCm: pipeline.risk.passageMinWidthCm ?? 80,
    passageBlockWidthCm: feasibility.passageBlockWidthCm,
    passageMinHeightCm: feasibility.passageMinHeightCm,
    scaffoldingMinClearanceCm: feasibility.scaffoldingMinClearanceCm,
    mainFuseMinAmps: pipeline.risk.mainFuseMinAmps ?? 50,
    modelFast: gemini.models.fast,
    modelStrong: gemini.models.strong,
    photoModel: gemini.photoTier,
    priceFastInput: prices.fast?.input ?? null,
    priceFastOutput: prices.fast?.output ?? null,
    priceStrongInput: prices.strong?.input ?? null,
    priceStrongOutput: prices.strong?.output ?? null,
    dailyCostLimitUsd: config.costLimits.dailyUsd,
    visitCostLimitUsd: config.costLimits.visitUsd,
  };
}

const price = (input: number | null, output: number | null) => (input !== null && output !== null ? { input, output } : null);

/** Writes the settings into the config object, in place. Everything that holds the config sees the change. */
export function applySettings(config: Config, values: AppSettings): void {
  config.company.name = values.companyName || null;
  Object.assign(config.outreach, { contact: values.homeownerContact || null, language: values.language, tone: values.tone, note: values.messageNote || null, channel: values.channel, ttlDays: values.linkDays });
  Object.assign(config.previsit, { maxQuestions: values.prepMaxQuestions, openDays: values.prepOpenDays });
  config.guide.topN = values.guideTopN;
  config.leaveGate.mustHaves = values.mustHaves;
  config.photos.strictness = values.photoStrictness;
  config.pipeline.confidenceThreshold = values.confidenceThreshold;
  Object.assign(config.pipeline.risk, { mainFuseMinAmps: values.mainFuseMinAmps, passageMinWidthCm: values.passageMinWidthCm, neighbourDistanceM: values.neighbourCheckM });
  Object.assign(config.feasibility, {
    kwpPerM2Min: values.pvKwpPerM2Min,
    kwpPerM2Max: values.pvKwpPerM2Max,
    obstructionLossPct: values.obstructionLossPct,
    neighbourBlockM: values.neighbourBlockM,
    passageBlockWidthCm: values.passageBlockWidthCm,
    passageMinHeightCm: values.passageMinHeightCm,
    scaffoldingMinClearanceCm: values.scaffoldingMinClearanceCm,
  });
  Object.assign(config.gemini.models, { fast: values.modelFast, strong: values.modelStrong });
  config.gemini.photoTier = values.photoModel;
  config.prices.fast = price(values.priceFastInput, values.priceFastOutput);
  config.prices.strong = price(values.priceStrongInput, values.priceStrongOutput);
  Object.assign(config.costLimits, { dailyUsd: values.dailyCostLimitUsd, visitUsd: values.visitCostLimitUsd });
}

// ---------------------------------------------------------------------------------------------------------
// Stored rows
// ---------------------------------------------------------------------------------------------------------

const isKey = (key: string): key is SettingKey => (SETTING_KEYS as string[]).includes(key);
const fieldSchema = (key: SettingKey) => AppSettingsSchema.shape[key];

/** The value of a stored row, or undefined for a reset, an unknown key or a value that is no longer valid. */
function decode(row: SettingRow): { key: SettingKey; value: unknown } | undefined {
  if (!isKey(row.key) || row.value === RESET) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.value);
  } catch {
    // Rows from before the values were JSON hold the plain text.
    parsed = row.value;
  }
  let checked = fieldSchema(row.key).safeParse(parsed);
  if (!checked.success && typeof parsed !== "string") checked = fieldSchema(row.key).safeParse(row.value);
  return checked.success ? { key: row.key, value: checked.data } : undefined;
}

/** A value in a few words, for the history. */
function inWords(key: SettingKey, value: unknown): string {
  if (key === "mustHaves") {
    const flags = Object.values(value as Record<string, boolean>);
    const on = flags.filter(Boolean).length;
    return flags.length === 0 ? "As the checklist says" : `${on} added, ${flags.length - on} removed`;
  }
  if (value === null || value === "") return "Empty";
  const option = SETTING_GROUPS.flatMap((group) => group.fields).find((field) => field.key === key)?.options?.find((entry) => entry.value === value);
  return option?.label ?? String(value).slice(0, 120);
}

// ---------------------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------------------

export type SettingsService = ReturnType<typeof buildSettings>;

const services = new WeakMap<Config, SettingsService>();

/** One per config object: asking again for the same config gives the same service. */
export function createSettings(deps: Deps): SettingsService {
  const existing = services.get(deps.config);
  if (existing) return existing;
  const service = buildSettings(deps);
  services.set(deps.config, service);
  return service;
}

function buildSettings(deps: Deps) {
  const { config } = deps;
  const { store } = deps.partners;
  /** What counts with nothing saved. Read once, before anything is written over the config. */
  const defaults = readSettings(config);
  let saved: Partial<AppSettings> = {};
  let timer: NodeJS.Timeout | null = null;

  const use = (rows: SettingRow[]) => {
    const next: Record<string, unknown> = {};
    for (const row of rows) {
      const entry = decode(row);
      if (entry) next[entry.key] = entry.value;
    }
    const merged = AppSettingsSchema.safeParse({ ...defaults, ...next });
    if (!merged.success) return;
    saved = next as Partial<AppSettings>;
    applySettings(config, merged.data);
  };

  /** Reads the table and puts the saved values into the config. Keeps the last copy when the table cannot be read. */
  const refresh = async (): Promise<void> => {
    try {
      use(await store.listSettings());
    } catch (error) {
      log.warn("The settings table could not be read, using the last copy", { event: "settings_read_failed", error });
    }
  };

  return {
    defaults,
    refresh,
    values: (): AppSettings => readSettings(config),
    changed: (): SettingKey[] => SETTING_KEYS.filter((key) => key in saved),
    /** Reads the saved values now, and again every 30 seconds. Never blocks the start for longer than `waitMs`. */
    async start(waitMs = 3000): Promise<void> {
      if (timer) return;
      timer = setInterval(() => void refresh(), REFRESH_MS);
      timer.unref();
      await Promise.race([refresh(), new Promise((resolve) => setTimeout(resolve, waitMs).unref())]);
    },
    stop(): void {
      if (timer) clearInterval(timer);
      timer = null;
    },
    /**
     * Saves the values that differ from what is in use, and resets the keys in `reset`. Returns the problems by
     * key when something is not valid; nothing is saved then.
     */
    async save(input: { values: Record<string, unknown>; reset: string[] }, by: string | null): Promise<{ ok: true; saved: SettingKey[] } | { ok: false; fields: Record<string, string> }> {
      await refresh();
      const fields: Record<string, string> = {};
      const reset = input.reset.filter(isKey);
      const given: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(input.values)) {
        if (!isKey(key)) {
          fields[key] = "Unknown setting";
          continue;
        }
        if (reset.includes(key)) continue;
        const checked = fieldSchema(key).safeParse(value);
        if (checked.success) given[key] = checked.data;
        else fields[key] = checked.error.issues[0]?.message ?? "Not valid";
      }
      const before = readSettings(config);
      const after = { ...before, ...Object.fromEntries(reset.map((key) => [key, defaults[key]])), ...given } as AppSettings;
      if (Object.keys(fields).length === 0) Object.assign(fields, crossFieldProblems(after));

      // A model name that does not answer would stop every run, so a new one is tried before it is kept.
      if (Object.keys(fields).length === 0 && deps.partners.gemini?.probe && config.gemini.apiKey) {
        for (const key of ["modelFast", "modelStrong"] as const) {
          if (after[key] === before[key]) continue;
          await deps.partners.gemini.probe(after[key]).catch((error: unknown) => {
            log.warn("A model name was refused because the model did not answer", { event: "setting_model_refused", key, error });
            fields[key] = "This model did not answer";
          });
        }
      }
      if (Object.keys(fields).length > 0) return { ok: false, fields };

      const same = (key: SettingKey) => JSON.stringify(after[key]) === JSON.stringify(before[key]);
      const at = new Date().toISOString();
      const rows: SettingRow[] = [
        ...reset.filter((key) => key in saved).map((key) => ({ key, value: RESET, updatedBy: by, updatedAt: at })),
        ...(Object.keys(given) as SettingKey[]).filter((key) => !same(key)).map((key) => ({ key, value: JSON.stringify(given[key]), updatedBy: by, updatedAt: at })),
      ];
      if (rows.length > 0) {
        await store.insert("settings", rows);
        for (const row of rows) log.info("Setting changed", { event: "setting_saved", key: row.key, reset: row.value === RESET });
        await refresh();
      }
      return { ok: true, saved: rows.map((row) => row.key as SettingKey) };
    },
    /** The newest changes, for the Admin page. */
    async history(nameOf: (subject: string | null) => Promise<string>): Promise<SettingChange[]> {
      const rows = await store.listSettingChanges(HISTORY_ROWS).catch(() => [] as SettingRow[]);
      const changes: SettingChange[] = [];
      for (const row of rows) {
        if (!isKey(row.key)) continue;
        const entry = decode(row);
        changes.push({ key: row.key, label: SETTING_LABELS[row.key], value: row.value === RESET ? "Default" : entry ? inWords(entry.key, entry.value) : "Not valid", by: await nameOf(row.updatedBy), at: row.updatedAt });
      }
      return changes;
    },
  };
}

/** How the homeowner can reach the company, or null for no contact line. */
export async function homeownerContact(deps: { config: Config }): Promise<string | null> {
  return deps.config.outreach.contact;
}

/** What the app itself needs to know. */
export const clientSettings = (config: Config): ClientSettings => ({
  companyName: config.company.name ?? "",
  guideTopN: config.guide.topN,
  photoStrictness: config.photos.strictness,
  mustHaves: config.leaveGate.mustHaves,
});

// ---------------------------------------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------------------------------------

/** The settings screen for admins. Mounted under /api/admin, which only admins reach (auth.adminOnly). */
export function createSettingsRoutes(deps: Deps & { identify: (c: Parameters<Handler>[0]) => Promise<Identity | null>; users?: Pick<UserDirectory, "find"> }) {
  const settings = createSettings(deps);
  const options = mustHaveOptions(exampleChecklist as Checklist);

  /** Who saved a row, in words. Phone numbers are shown to admins only, and never logged. */
  const nameOf = async (subject: string | null): Promise<string> => {
    if (!subject || subject === "open") return "Admin";
    if (!/^\d{8,15}$/.test(subject)) return "Admin code";
    return (await deps.users?.find(subject).catch(() => null))?.name ?? `+${subject}`;
  };
  const current = async (): Promise<AdminSettings> => ({
    values: settings.values(),
    defaults: settings.defaults,
    changed: settings.changed(),
    mustHaveOptions: options,
    history: await settings.history(nameOf),
  });

  /** GET /api/admin/settings */
  const get: Handler = async (c) => {
    await settings.refresh();
    c.header("Cache-Control", "no-store");
    return c.json(await current());
  };

  /** PUT /api/admin/settings. Body: SaveSettingsBody. */
  const save: Handler = async (c) => {
    const body = SaveSettingsBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_settings", message: "The settings could not be read.", fields: {} }, 400);
    const result = await settings.save(body.data, (await deps.identify(c))?.subject ?? null);
    if (!result.ok) return c.json({ error: "bad_settings", message: "Some values are not valid.", fields: result.fields }, 400);
    c.header("Cache-Control", "no-store");
    return c.json(await current());
  };

  /** GET /api/app-settings: for every signed-in person. */
  const client: Handler = (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(clientSettings(deps.config));
  };

  return { get, save, client, settings };
}
