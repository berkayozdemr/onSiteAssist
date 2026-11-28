/**
 * The settings an admin can change in the app, without a new deploy.
 *
 * One schema (`AppSettingsSchema`) says what a valid value is. The server checks every save against it and
 * the Admin page draws its form from `SETTING_GROUPS`, so a new setting is added in this file and wired to
 * its place in the server config (packages/server/src/settings.ts). Until an admin saves a value, the
 * server's own setting counts (.env, or the built-in default). Keys and secrets are never settings.
 */
import { z } from "zod";
import type { Checklist } from "./checklist.types";

const line = (max: number) => z.string({ error: "Enter text" }).trim().max(max, `At most ${max} characters`).regex(/^[^\r\n]*$/, "One line only");
const range = (min: number, max: number) => `Between ${min} and ${max}`;
const whole = (min: number, max: number) => z.number({ error: range(min, max) }).int("A whole number").min(min, range(min, max)).max(max, range(min, max));
const between = (min: number, max: number) => z.number({ error: range(min, max) }).min(min, range(min, max)).max(max, range(min, max));
/** A price or a limit in USD. Null means "not set". */
const usd = (max: number) => z.number({ error: range(0, max) }).min(0, range(0, max)).max(max, range(0, max)).nullable();
const modelName = z.string().trim().regex(/^[a-z0-9][a-z0-9.\-_]{2,79}$/i, "A model name like gemini-3.8-flash");

export const HOMEOWNER_LANGUAGES = [
  { value: "en", label: "English" },
  { value: "de", label: "German" },
  { value: "fr", label: "French" },
  { value: "es", label: "Spanish" },
  { value: "it", label: "Italian" },
  { value: "nl", label: "Dutch" },
  { value: "pl", label: "Polish" },
  { value: "tr", label: "Turkish" },
] as const;

export const MessageToneSchema = z.enum(["friendly", "formal", "short"]);
export type MessageTone = z.infer<typeof MessageToneSchema>;
/** whatsapp_then_sms: WhatsApp first, SMS when it does not get through. The other two use one channel only. */
export const MessageChannelSchema = z.enum(["whatsapp_then_sms", "whatsapp", "sms"]);
export type MessageChannel = z.infer<typeof MessageChannelSchema>;
export const PhotoStrictnessSchema = z.enum(["lenient", "normal", "strict"]);
export type PhotoStrictness = z.infer<typeof PhotoStrictnessSchema>;

/**
 * What a strictness level means. `factor` scales the sharpness and brightness a photo needs (guided camera
 * and the server's own check), `attempts` is how many photos a homeowner is asked for before one is passed on
 * as it is.
 */
export const PHOTO_STRICTNESS: Record<PhotoStrictness, { factor: number; attempts: number }> = {
  lenient: { factor: 0.7, attempts: 2 },
  normal: { factor: 1, attempts: 3 },
  strict: { factor: 1.3, attempts: 4 },
};

/** Must-haves an admin switched on or off. Key: "<itemId>" or "<itemId>:<partId>" for a photo slot. Absent: as the checklist says. */
export const MustHaveOverridesSchema = z.record(z.string().min(1).max(200), z.boolean()).refine((value) => Object.keys(value).length <= 1000, "Too many entries");
export type MustHaveOverrides = z.infer<typeof MustHaveOverridesSchema>;

export const AppSettingsSchema = z.object({
  // --- company
  companyName: line(60),
  homeownerContact: line(200),
  // --- homeowner messages
  language: z.enum(HOMEOWNER_LANGUAGES.map((language) => language.value) as [string, ...string[]]),
  tone: MessageToneSchema,
  messageNote: line(300),
  channel: MessageChannelSchema,
  linkDays: whole(1, 30),
  // --- pre-visit questions
  prepMaxQuestions: whole(1, 10),
  prepOpenDays: whole(1, 60),
  // --- checklist
  guideTopN: whole(1, 8),
  mustHaves: MustHaveOverridesSchema,
  // --- photos and answers
  photoStrictness: PhotoStrictnessSchema,
  confidenceThreshold: between(0.3, 0.95),
  // --- feasibility
  pvKwpPerM2Min: between(0.05, 0.4),
  pvKwpPerM2Max: between(0.05, 0.4),
  obstructionLossPct: between(0, 50),
  neighbourCheckM: between(1, 50),
  neighbourBlockM: between(0, 50),
  passageMinWidthCm: between(40, 200),
  passageBlockWidthCm: between(30, 200),
  passageMinHeightCm: between(120, 250),
  scaffoldingMinClearanceCm: between(30, 300),
  mainFuseMinAmps: between(16, 200),
  // --- AI and cost
  modelFast: modelName,
  modelStrong: modelName,
  photoModel: z.enum(["fast", "strong"]),
  priceFastInput: usd(1000),
  priceFastOutput: usd(1000),
  priceStrongInput: usd(1000),
  priceStrongOutput: usd(1000),
  dailyCostLimitUsd: usd(100_000),
  visitCostLimitUsd: usd(10_000),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;
export type SettingKey = keyof AppSettings;
export const SETTING_KEYS = Object.keys(AppSettingsSchema.shape) as SettingKey[];

/** Rules that span two settings. Returns the key to show the message at. */
export function crossFieldProblems(values: AppSettings): Partial<Record<SettingKey, string>> {
  const problems: Partial<Record<SettingKey, string>> = {};
  if (values.pvKwpPerM2Min > values.pvKwpPerM2Max) problems.pvKwpPerM2Max = "Must be at least the low end";
  if (values.neighbourBlockM > values.neighbourCheckM) problems.neighbourBlockM = "Must not be above the check distance";
  if (values.passageBlockWidthCm > values.passageMinWidthCm) problems.passageBlockWidthCm = "Must not be above the tight width";
  for (const [input, output] of [["priceFastInput", "priceFastOutput"], ["priceStrongInput", "priceStrongOutput"]] as const) {
    if ((values[input] === null) !== (values[output] === null)) problems[values[input] === null ? input : output] = "Set both prices or neither";
  }
  return problems;
}

// ---------------------------------------------------------------------------------------------------------
// How the Admin page draws them
// ---------------------------------------------------------------------------------------------------------

export type SettingField = {
  key: SettingKey;
  label: string;
  kind: "text" | "number" | "select" | "must_haves";
  unit?: string;
  step?: number;
  options?: readonly { value: string; label: string }[];
  placeholder?: string;
  /** A wide field takes the whole row. */
  wide?: boolean;
};
export type SettingGroup = { id: string; title: string; fields: SettingField[] };

const text = (key: SettingKey, label: string, placeholder?: string, wide = false): SettingField => ({ key, label, kind: "text", ...(placeholder ? { placeholder } : {}), wide });
const number = (key: SettingKey, label: string, unit?: string, step = 1): SettingField => ({ key, label, kind: "number", ...(unit ? { unit } : {}), step });
const select = (key: SettingKey, label: string, options: SettingField["options"]): SettingField => ({ key, label, kind: "select", options });

export const SETTING_GROUPS: SettingGroup[] = [
  {
    id: "company",
    title: "Company",
    fields: [text("companyName", "Company name", "Shown to homeowners"), text("homeownerContact", "Support contact", "Phone number or email")],
  },
  {
    id: "messages",
    title: "Homeowner messages",
    fields: [
      select("language", "Default language", HOMEOWNER_LANGUAGES),
      select("tone", "Tone", [
        { value: "friendly", label: "Friendly" },
        { value: "formal", label: "Formal" },
        { value: "short", label: "Short" },
      ]),
      select("channel", "Channel", [
        { value: "whatsapp_then_sms", label: "WhatsApp, then SMS" },
        { value: "whatsapp", label: "WhatsApp only" },
        { value: "sms", label: "SMS only" },
      ]),
      number("linkDays", "Link valid", "days"),
      text("messageNote", "Writing rule", "For example: always say Sie", true),
    ],
  },
  {
    id: "previsit",
    title: "Pre-visit questions",
    fields: [number("prepMaxQuestions", "Questions at most"), number("prepOpenDays", "Open for", "days")],
  },
  {
    id: "checklist",
    title: "Checklist",
    fields: [number("guideTopN", "Guide shows", "items"), { key: "mustHaves", label: "Must-haves before leaving", kind: "must_haves", wide: true }],
  },
  {
    id: "photos",
    title: "Photos and answers",
    fields: [
      select("photoStrictness", "Photo quality", [
        { value: "lenient", label: "Lenient" },
        { value: "normal", label: "Normal" },
        { value: "strict", label: "Strict" },
      ]),
      number("confidenceThreshold", "Auto-fill from confidence", undefined, 0.05),
    ],
  },
  {
    id: "feasibility",
    title: "Feasibility limits",
    fields: [
      number("pvKwpPerM2Min", "PV per roof area, low", "kWp/m²", 0.01),
      number("pvKwpPerM2Max", "PV per roof area, high", "kWp/m²", 0.01),
      number("obstructionLossPct", "Loss from roof obstacles", "%"),
      number("mainFuseMinAmps", "Main fuse at least", "A"),
      number("neighbourCheckM", "Neighbour: check noise below", "m", 0.5),
      number("neighbourBlockM", "Neighbour: blocker below", "m", 0.5),
      number("passageMinWidthCm", "Passage: tight below", "cm"),
      number("passageBlockWidthCm", "Passage: blocker below", "cm"),
      number("passageMinHeightCm", "Passage height at least", "cm"),
      number("scaffoldingMinClearanceCm", "Scaffolding space at least", "cm"),
    ],
  },
  {
    id: "ai",
    title: "AI and cost",
    fields: [
      text("modelFast", "Fast model"),
      text("modelStrong", "Strong model"),
      number("priceFastInput", "Fast: input", "$/M tokens", 0.01),
      number("priceFastOutput", "Fast: output", "$/M tokens", 0.01),
      number("priceStrongInput", "Strong: input", "$/M tokens", 0.01),
      number("priceStrongOutput", "Strong: output", "$/M tokens", 0.01),
      number("dailyCostLimitUsd", "Daily limit", "$", 1),
      number("visitCostLimitUsd", "Limit per visit", "$", 0.5),
      select("photoModel", "Photos read by", [
        { value: "strong", label: "Strong model" },
        { value: "fast", label: "Fast model" },
      ]),
    ],
  },
];

export const SETTING_LABELS = Object.fromEntries(SETTING_GROUPS.flatMap((group) => group.fields.map((field) => [field.key, field.label]))) as Record<SettingKey, string>;

// ---------------------------------------------------------------------------------------------------------
// Must-haves
// ---------------------------------------------------------------------------------------------------------

/** One thing on the standard checklist that can be a must-have: an answer or a photo slot. */
export const MustHaveOptionSchema = z.object({
  key: z.string(),
  title: z.string(),
  /** For example "Electrical · Meter cabinet". */
  where: z.string(),
  kind: z.enum(["photo", "answer"]),
  /** What the checklist itself says. */
  required: z.boolean(),
});
export type MustHaveOption = z.infer<typeof MustHaveOptionSchema>;

/** Everything on a checklist that the leave-site gate can ask for, in checklist order. */
export function mustHaveOptions(checklist: Checklist): MustHaveOption[] {
  const options: MustHaveOption[] = [];
  for (const block of checklist.blocks ?? []) {
    for (const segment of block.segments ?? []) {
      const where = block.name === segment.name ? block.name : `${block.name} · ${segment.name}`;
      for (const item of segment.items ?? []) {
        if (item.type === "Image") {
          for (const part of item.parts) options.push({ key: `${item.id}:${part.id}`, title: part.title && part.title !== item.title ? `${item.title}: ${part.title}` : item.title, where, kind: "photo", required: part.required });
        } else if (item.type === "Checkbox") {
          options.push({ key: item.id, title: item.title, where, kind: "answer", required: item.parts.some((part) => part.required) });
        } else if (item.type === "Radio" || item.type === "Freetext") {
          options.push({ key: item.id, title: item.title, where, kind: "answer", required: item.required });
        }
      }
    }
  }
  return options;
}

// ---------------------------------------------------------------------------------------------------------
// The routes
// ---------------------------------------------------------------------------------------------------------

/** One saved change, for the history on the Admin page. */
export const SettingChangeSchema = z.object({
  key: z.string(),
  label: z.string(),
  /** The new value in words. "Default" when the setting was reset. */
  value: z.string(),
  /** The admin's name, or their number, or "Admin code". */
  by: z.string(),
  at: z.string(),
});
export type SettingChange = z.infer<typeof SettingChangeSchema>;

/** Reply of GET and PUT /api/admin/settings. */
export const AdminSettingsSchema = z.object({
  values: AppSettingsSchema,
  /** What counts when nothing is saved: the server's own settings. */
  defaults: AppSettingsSchema,
  /** The keys an admin has saved a value for. */
  changed: z.array(z.string()),
  mustHaveOptions: z.array(MustHaveOptionSchema),
  history: z.array(SettingChangeSchema),
});
export type AdminSettings = z.infer<typeof AdminSettingsSchema>;

/** Body of PUT /api/admin/settings: the values to change, and the keys to put back to the default. */
export const SaveSettingsBodySchema = z.object({
  values: z.record(z.string(), z.unknown()).default({}),
  reset: z.array(z.string()).max(100).default([]),
});
export type SaveSettingsBody = { values?: Partial<AppSettings>; reset?: SettingKey[] };

/** The 400 answer of PUT /api/admin/settings. */
export const SettingsRefusedSchema = z.object({ error: z.literal("bad_settings"), message: z.string(), fields: z.record(z.string(), z.string()) });

/** Reply of GET /api/app-settings: the settings the app itself needs. Every signed-in person may read them. */
export const ClientSettingsSchema = z.object({
  companyName: z.string(),
  guideTopN: z.number(),
  photoStrictness: PhotoStrictnessSchema,
  mustHaves: MustHaveOverridesSchema,
});
export type ClientSettings = z.infer<typeof ClientSettingsSchema>;
export const DEFAULT_CLIENT_SETTINGS: ClientSettings = { companyName: "", guideTopN: 3, photoStrictness: "normal", mustHaves: {} };
