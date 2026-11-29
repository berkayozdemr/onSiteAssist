/**
 * All settings in one place, read from environment variables. See .env.example for what each one means.
 * Nothing else in the server reads process.env.
 *
 * Many of these are only the starting values: an admin can change them in the app (Admin page), and the saved
 * value is then written over the one here while the server runs (settings.ts). So read a value from the config
 * at the moment it is needed, and do not keep a copy.
 */
import { DEFAULT_CONFIDENCE_THRESHOLD, HOMEOWNER_LANGUAGES, MessageChannelSchema, type MessageChannel, type MessageTone, type MustHaveOverrides, type PhotoStrictness } from "@onsite/shared";
import { createHmac } from "node:crypto";
import { z } from "zod";

const optional = z.preprocess((value) => (value === "" ? undefined : value), z.string().optional());
const optionalNumber = z.preprocess((value) => (value === "" || value === undefined ? undefined : Number(value)), z.number().optional());
const numberOr = (fallback: number) => optionalNumber.transform((value) => value ?? fallback);

const EnvSchema = z.object({
  PORT: numberOr(8787),
  PUBLIC_BASE_URL: optional,
  NODE_ENV: optional,
  ACCESS_CODE: optional,
  ALLOW_OPEN_ACCESS: optional,
  ADMIN_ACCESS_CODE: optional,
  LOGIN_HINT: optional,
  DEMO_MODE: optional,
  DEMO_MESSAGES_PER_DAY: optional,
  DEMO_VISIT_REUSE_MINUTES: optionalNumber,
  ADMIN_PHONES: optional,
  LOGIN_PHONE_ALLOWLIST: optional,
  LOG_LEVEL: z.preprocess((value) => (value === "" ? undefined : String(value).toLowerCase()), z.enum(["debug", "info", "warning", "error"]).optional()),
  LOG_FORMAT: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["json", "text"]).optional()),
  /** Set by Cloud Run. */
  K_SERVICE: optional,
  K_REVISION: optional,

  GEMINI_API_KEY: optional,
  GEMINI_MODEL_FAST: optional,
  GEMINI_MODEL_STRONG: optional,
  GEMINI_MODEL_IMAGE: optional,
  GEMINI_PHOTO_TIER: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["fast", "strong"]).optional()),
  GEMINI_TRANSCRIPT_TIER: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["fast", "strong"]).optional()),
  GEMINI_FILL_TIER: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["fast", "strong"]).optional()),
  GEMINI_PRICE_FAST_INPUT: optionalNumber,
  GEMINI_PRICE_FAST_OUTPUT: optionalNumber,
  GEMINI_PRICE_STRONG_INPUT: optionalNumber,
  GEMINI_PRICE_STRONG_OUTPUT: optionalNumber,
  GEMINI_TRANSCRIPT_PARTS: optionalNumber,
  GEMINI_TRANSCRIPT_THINKING: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["low", "medium", "high"]).optional()),
  GEMINI_CONCURRENCY_PER_VISIT: numberOr(8),
  GEMINI_CONCURRENCY_TOTAL: numberOr(24),

  CLICKHOUSE_URL: optional,
  CLICKHOUSE_USER: optional,
  CLICKHOUSE_PASSWORD: optional,
  CLICKHOUSE_DATABASE: optional,

  GCP_PROJECT_ID: optional,
  GCP_REGION: optional,
  GCS_BUCKET: optional,
  LOCAL_PHOTO_DIR: optional,

  VONAGE_API_KEY: optional,
  VONAGE_API_SECRET: optional,
  VONAGE_FROM: optional,
  VONAGE_SIGNATURE_SECRET: optional,
  VONAGE_WEBHOOK_TOKEN: optional,
  ALLOW_UNSIGNED_WEBHOOKS: optional,
  VONAGE_SIGNATURE_METHOD: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["md5hash", "md5", "sha1", "sha256", "sha512"]).optional()),
  OUTREACH_TTL_DAYS: numberOr(3),
  HOMEOWNER_CONTACT: optional,
  COMPANY_NAME: optional,
  HOMEOWNER_LANGUAGE: z.preprocess((value) => (value === "" || value === undefined ? undefined : String(value).toLowerCase()), z.enum(HOMEOWNER_LANGUAGES.map((language) => language.value) as [string, ...string[]]).optional()),
  HOMEOWNER_CHANNEL: z.preprocess((value) => (value === "" ? undefined : value), MessageChannelSchema.optional()),
  DAILY_COST_LIMIT_USD: optionalNumber,
  VISIT_COST_LIMIT_USD: optionalNumber,
  VONAGE_WHATSAPP_FROM: optional,
  VONAGE_MESSAGES_URL: optional,

  GRADIUM_API_KEY: optional,
  GRADIUM_VOICE_ID: optional,
  GRADIUM_BASE_URL: optional,
  GRADIUM_LANGUAGE: optional,

  TAVILY_API_KEY: optional,
  GOOGLE_MAPS_API_KEY: optional,
  ADDRESS_SEARCH_URL: optional,

  CONFIDENCE_THRESHOLD: numberOr(DEFAULT_CONFIDENCE_THRESHOLD),
  RISK_MAIN_FUSE_MIN_AMPS: numberOr(50),
  RISK_PASSAGE_MIN_WIDTH_CM: numberOr(80),
});

const price = (input: number | undefined, output: number | undefined) =>
  input !== undefined && output !== undefined && Number.isFinite(input) && Number.isFinite(output) ? { input, output } : null;

export type Config = ReturnType<typeof loadConfig>;

const phoneList = (value: string | undefined) => (value ?? "").split(/[,;\n]/).map((phone) => phone.trim()).filter(Boolean);

/**
 * The secret word in the address Vonage calls: /webhooks/vonage/inbound?token=<this>. Vonage only signs SMS
 * webhooks after its support switches that on, so the address itself carries the proof. Without a token of its
 * own it is worked out from the API secret, so there is nothing more to store. scripts/deploy.sh prints the
 * finished addresses.
 */
const webhookTokenOf = (given: string | undefined, apiSecret: string | undefined): string | undefined =>
  given?.trim() || (apiSecret ? createHmac("sha256", apiSecret).update("vonage-webhook-token").digest("base64url").slice(0, 16) : undefined);

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const e = EnvSchema.parse(env);
  /**
   * How a Vonage webhook proves where it comes from. A webhook with neither a valid signature nor the token is
   * turned down. Only outside production, and only when asked for in words, are unproven webhooks let in.
   */
  const webhookProof = {
    signatureSecret: e.VONAGE_SIGNATURE_SECRET,
    webhookToken: webhookTokenOf(e.VONAGE_WEBHOOK_TOKEN, e.VONAGE_API_SECRET),
    allowUnsigned: e.ALLOW_UNSIGNED_WEBHOOKS === "true" && e.NODE_ENV !== "production",
  };
  return {
    port: e.PORT,
    publicBaseUrl: e.PUBLIC_BASE_URL ?? `http://localhost:${e.PORT}`,
    isProduction: e.NODE_ENV === "production",
    /** The shared code people enter to use the app, as an installer. Empty leaves the app open. See auth.ts. */
    accessCode: e.ACCESS_CODE,
    /** Production refuses to serve without a sign-in unless this says so in words. Development is always open. */
    allowOpenAccess: e.ALLOW_OPEN_ACCESS === "true",
    /**
     * Demo mode, for a public demonstration: nobody signs in and everybody may look at everything, with a
     * banner that says so. What an open app must not allow is switched off: changing users, settings and CRM
     * integrations, and more than `demoMessagesPerDay` messages to phones a day. Off unless DEMO_MODE is "true".
     */
    demoMode: e.DEMO_MODE === "true",
    demoMessagesPerDay: Math.max(0, Math.floor(Number(e.DEMO_MESSAGES_PER_DAY ?? "") || 30)),
    /**
     * "Try a demo visit" hands out the demo visit made within this many minutes instead of making, and paying
     * for, a new one (visits/demo.ts). 0 makes a new visit on every tap.
     */
    demoVisitReuseMinutes: Number.isFinite(e.DEMO_VISIT_REUSE_MINUTES) ? Math.max(0, e.DEMO_VISIT_REUSE_MINUTES!) : 10,
    /** A second shared code that signs in as an admin. Empty means admins sign in by SMS only. */
    adminAccessCode: e.ADMIN_ACCESS_CODE,
    /** One line shown on the sign-in page, for example where a visitor finds the access code. Never the code itself. */
    loginHint: e.LOGIN_HINT?.trim().replace(/^(["'])(.*)\1$/, "$2").trim().slice(0, 200) || null,
    /** Phone numbers that are always admins. Separated by commas. See users.ts. */
    adminPhones: phoneList(e.ADMIN_PHONES),
    /** Phone numbers that may sign in as installers without a row in the users table. Separated by commas. */
    loginPhones: phoneList(e.LOGIN_PHONE_ALLOWLIST),
    log: {
      /** One JSON object per line for Cloud Logging, or short text for a terminal. */
      format: e.LOG_FORMAT ?? (e.NODE_ENV === "production" ? ("json" as const) : ("text" as const)),
      level: e.LOG_LEVEL ?? ("info" as const),
      service: e.K_SERVICE,
      revision: e.K_REVISION,
    },
    gemini: {
      apiKey: e.GEMINI_API_KEY,
      /** Model names are only written here. "fast" reads photos and camera frames, "strong" reads the transcript and fills. */
      models: {
        fast: e.GEMINI_MODEL_FAST ?? "gemini-3.8-flash",
        strong: e.GEMINI_MODEL_STRONG ?? "gemini-4-neon",
        image: e.GEMINI_MODEL_IMAGE ?? "gemini-3-pro-image",
      },
      /**
       * Which model looks at the photos (step 2) and sorts them into slots (step 3). "strong" is the best
       * quality. "fast" costs a fraction and scored the same on the 48 challenge photos.
       */
      photoTier: e.GEMINI_PHOTO_TIER ?? ("strong" as const),
      /** Which model reads the conversation (step 4) and which one fills the items from the facts (step 5). */
      transcriptTier: e.GEMINI_TRANSCRIPT_TIER ?? ("strong" as const),
      fillTier: e.GEMINI_FILL_TIER ?? ("strong" as const),
      /**
       * The most parts a meeting transcript is read in, side by side (pipeline/04-transcript.ts). 1 reads it in
       * one call. With 3, the step was about 10 seconds shorter on eval visits 01 to 10 and scored the same
       * (94.6 % of checks against 94.1 %).
       */
      transcriptParts: Number.isFinite(e.GEMINI_TRANSCRIPT_PARTS) ? Math.min(6, Math.max(1, Math.round(e.GEMINI_TRANSCRIPT_PARTS!))) : 3,
      /** How much the model thinks before it writes the facts of step 4. Both models refuse "minimal". */
      transcriptThinking: e.GEMINI_TRANSCRIPT_THINKING ?? ("low" as const),
      concurrencyPerVisit: e.GEMINI_CONCURRENCY_PER_VISIT,
      concurrencyTotal: e.GEMINI_CONCURRENCY_TOTAL,
    },
    /**
     * USD per million tokens per model tier, for the cost column of the ops page. There is no default on
     * purpose: a made-up price would show a made-up cost. Without a price the page shows tokens only.
     */
    prices: {
      fast: price(e.GEMINI_PRICE_FAST_INPUT, e.GEMINI_PRICE_FAST_OUTPUT),
      strong: price(e.GEMINI_PRICE_STRONG_INPUT, e.GEMINI_PRICE_STRONG_OUTPUT),
    },
    clickhouse: {
      url: e.CLICKHOUSE_URL,
      user: e.CLICKHOUSE_USER ?? "default",
      password: e.CLICKHOUSE_PASSWORD,
      database: e.CLICKHOUSE_DATABASE ?? "site_visit_copilot",
    },
    storage: {
      projectId: e.GCP_PROJECT_ID,
      bucket: e.GCS_BUCKET,
      localDir: e.LOCAL_PHOTO_DIR ?? ".data/photos",
    },
    vonage: {
      apiKey: e.VONAGE_API_KEY,
      apiSecret: e.VONAGE_API_SECRET,
      from: e.VONAGE_FROM,
      ...webhookProof,
      /** How Vonage signs webhooks. Must match the account setting. md5hash is Vonage's default. */
      signatureMethod: e.VONAGE_SIGNATURE_METHOD ?? "md5hash",
    },
    /** The company's name as homeowners see it. Null: messages say "your energy consultant". */
    company: { name: e.COMPANY_NAME?.trim().replace(/^(["'])(.*)\1$/, "$2").trim() || null },
    outreach: {
      ttlDays: e.OUTREACH_TTL_DAYS,
      /** The language the first message goes out in. The homeowner's own language takes over once they write. */
      language: e.HOMEOWNER_LANGUAGE ?? "en",
      tone: "friendly" as MessageTone,
      /** One house rule for everything written to homeowners, for example "always say Sie". */
      note: null as string | null,
      channel: (e.HOMEOWNER_CHANNEL ?? "whatsapp_then_sms") as MessageChannel,
      /** How the homeowner can reach the company back: a phone number, an email address or both. Shown in every first message and on the homeowner page. */
      /** Quotes around the value are dropped: .env needs them for a value with spaces, and the deploy script passes them on. */
      contact: e.HOMEOWNER_CONTACT?.trim().replace(/^(["'])(.*)\1$/, "$2").trim() || null,
    },
    /**
     * WhatsApp through the Vonage Messages API. It uses the same key and secret as SMS. Without a sender number
     * WhatsApp is off and every request goes out by SMS, as before.
     */
    whatsapp: {
      apiKey: e.VONAGE_API_KEY,
      apiSecret: e.VONAGE_API_SECRET,
      /** The WhatsApp number messages come from. In the sandbox that is Vonage's shared number. */
      from: e.VONAGE_WHATSAPP_FROM,
      /** The sandbox by default. A real WhatsApp Business number uses https://api.nexmo.com/v1/messages. */
      messagesUrl: e.VONAGE_MESSAGES_URL ?? "https://messages-sandbox.nexmo.com/v1/messages",
      /** Messages webhooks carry a JWT signed with the account's signature secret. */
      ...webhookProof,
    },
    /** Pre-visit prep: how many questions at most, and how long they stay open when no visit date is given. */
    previsit: { maxQuestions: 6, openDays: 14 },
    photos: { strictness: "normal" as PhotoStrictness },
    /** How many open items the guide shows at once. */
    guide: { topN: 3 },
    /** Must-haves an admin switched on or off for the leave-site gate. Empty: as the checklist says. */
    leaveGate: { mustHaves: {} as MustHaveOverrides },
    /**
     * Rules of thumb behind the feasibility verdict (feasibility/verdict.ts). Provisional, to confirm with an
     * expert, which is why an admin can change them in the app.
     */
    feasibility: {
      /** kWp per m2 of usable roof. A 440 Wp module covers about 2 m2; edge distances and gaps take the rest. */
      kwpPerM2Min: 0.16,
      kwpPerM2Max: 0.21,
      /** Things on the roof (dormer, chimney, skylight) lower the careful end of the estimate by this share. */
      obstructionLossPct: 15,
      /** Below this distance to the neighbour (m) a noise calculation is needed before a firm quote. */
      neighbourBlockM: 3,
      /** Below this width (cm) a standard indoor unit does not get through at all. */
      passageBlockWidthCm: 60,
      /** Below this height (cm) a tall tank has to be tilted or delivered in parts. */
      passageMinHeightCm: 185,
      /** Scaffolding needs about this much free width (cm). */
      scaffoldingMinClearanceCm: 100,
    },
    /** USD. New Gemini calls are refused once today's spend, or one visit's spend, is above. Null: no limit. Needs prices. */
    costLimits: { dailyUsd: (e.DAILY_COST_LIMIT_USD ?? null) as number | null, visitUsd: (e.VISIT_COST_LIMIT_USD ?? null) as number | null },
    gradium: {
      apiKey: e.GRADIUM_API_KEY,
      /** A voice from Gradium's library. The default is "Emma", the English voice used in Gradium's own examples. */
      voiceId: e.GRADIUM_VOICE_ID ?? "YTpq7expH9539ERJ",
      baseUrl: e.GRADIUM_BASE_URL ?? "https://api.gradium.ai/api",
      language: e.GRADIUM_LANGUAGE ?? "en",
    },
    tavily: { apiKey: e.TAVILY_API_KEY },
    /** Google Maps Platform key with the Solar API (roof data) and, for address search, the Geocoding API. */
    maps: { apiKey: e.GOOGLE_MAPS_API_KEY },
    /**
     * The address search for new visits: a Photon server (OpenStreetMap data, no key). The default is komoot's
     * public one, which is free under fair use; point this at your own Photon for heavy use. "off" switches it off.
     */
    addressSearch: { url: e.ADDRESS_SEARCH_URL === "off" ? undefined : (e.ADDRESS_SEARCH_URL ?? "https://photon.komoot.io/api/") },
    pipeline: {
      confidenceThreshold: e.CONFIDENCE_THRESHOLD,
      /**
       * Provisional thresholds, to confirm with a Reonic expert. A main fuse below 50 A flags the common 3 x 35 A
       * connection once a heat pump or wallbox is planned; a passage below 80 cm flags tight access.
       */
      risk: {
        mainFuseMinAmps: e.RISK_MAIN_FUSE_MIN_AMPS as number | undefined,
        passageMinWidthCm: e.RISK_PASSAGE_MIN_WIDTH_CM as number | undefined,
        /** Below this distance to the neighbour (m) the outdoor unit's noise needs a closer look. */
        neighbourDistanceM: 10 as number | undefined,
      } as { mainFuseMinAmps: number | undefined; passageMinWidthCm: number | undefined; neighbourDistanceM?: number },
    },
  };
}

/** Which partners have a key. Shown by GET /api/health, never the keys themselves. */
export function configuredPartners(config: Config): Record<string, boolean> {
  return {
    gemini: Boolean(config.gemini.apiKey),
    clickhouse: Boolean(config.clickhouse.url && config.clickhouse.password),
    storage: Boolean(config.storage.bucket),
    vonage: Boolean(config.vonage.apiKey && config.vonage.apiSecret),
    whatsapp: Boolean(config.whatsapp.apiKey && config.whatsapp.apiSecret && config.whatsapp.from),
    gradium: Boolean(config.gradium.apiKey),
    tavily: Boolean(config.tavily.apiKey),
    roofData: Boolean(config.maps.apiKey),
    addressSearch: Boolean(config.addressSearch.url),
  };
}
