/**
 * HTTP server: API routes, Vonage webhooks, and the built web app from the same container.
 * Every route from architecture section 9 is registered here as a stub that answers 501 and names the
 * module that will fill it in. Replace `todo(...)` with the real handler in your module's branch.
 */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Handler } from "hono";
import { addressSearchRoute } from "./address/search";
import { createAuth } from "./auth";
import { createVerifyClient } from "./partners/vonageVerify";
import { cameraHintRoute, slotPhotoRoute } from "./camera/routes";
import { configuredPartners, loadConfig } from "./config";
import { bodySizeLimit, rateLimit, securityHeaders } from "./httpGuards";
import { errorHandler, requestLogging } from "./httpLog";
import { createIntegrationAdminRoutes } from "./integrations/adminRoutes";
import { createIntegrationDirectory } from "./integrations/directory";
import { setVisitEventHandler } from "./integrations/events";
import { createAutoPrep } from "./integrations/prep";
import { createIntegrationRoutes } from "./integrations/routes";
import { createWebhooks } from "./integrations/webhooks";
import { bridgeConsole, configureLogging, log, type Severity } from "./log";
import { createMeasureRoutes } from "./measure/routes";
import { evalSummaryRoute } from "./eval/routes";
import { opsSummaryRoute } from "./ops/routes";
import { createPartnerRoutes } from "./partnerRoutes";
import { createPartners } from "./partners";
import { servePhotoRoute, uploadPhotosRoute } from "./photos/routes";
import { pipelineRoutes } from "./pipeline/routes";
import { activeRunCount } from "./pipeline/run";
import { postTranscript } from "./transcript/route";
import { createSettings, createSettingsRoutes } from "./settings";
import { createUserDirectory, createUserRoutes } from "./users";
import { createVisitAccess } from "./visits/access";
import { createLeaveRoutes } from "./visits/leave";
import { createVisitRoutes } from "./visits/routes";

const config = loadConfig();
configureLogging({ json: config.log.format === "json", minSeverity: config.log.level.toUpperCase() as Severity, projectId: config.storage.projectId });
bridgeConsole();
const partners = createPartners(config);
// What an admin saved in the app is written over the config, now and every 30 seconds. See settings.ts.
await createSettings({ config, partners }).start();
const pipeline = pipelineRoutes({ config, partners });
// `auth` is made further down. It is only asked once a request comes in.
const visits = createVisitRoutes({ config, partners, identify: (c) => auth.identify(c) });
const leave = createLeaveRoutes({ config, partners });
const partnerRoutes = createPartnerRoutes({ config, partners }, (c) => auth.identify(c));
// Without the newer columns the server still works: inserts leave them out and the chat forgets its counters.
// The users table is among them: until it exists, only the numbers in ADMIN_PHONES and LOGIN_PHONE_ALLOWLIST sign in.
void partners.store.ensureColumns().catch((error) => log.warn("Newer table columns and tables could not be added", { event: "schema_update_failed", error }));

// The shared claims (partners/locks.ts) need to write and delete small objects in the photo bucket. Tried once at
// start, so a missing permission shows up here and not as runs and homeowner answers that are turned down.
void (async () => {
  const probe = `probe/${config.log.revision ?? "local"}-${process.pid}`;
  if (!(await partners.locks.claim(probe, 1))) throw new Error("The probe claim was not given.");
  await partners.locks.release(probe);
})().catch((error) =>
  log.critical("The shared claims do not work: runs, homeowner answers and inbound messages will be turned down. The service account needs to create and delete objects in GCS_BUCKET (roles/storage.objectUser).", { event: "locks_unavailable", error }),
);

export const app = new Hono();
app.use(securityHeaders());
app.use(requestLogging());
// Both guards sit behind the request log, so a refused request is still one log line.
app.use("/api/*", rateLimit(), bodySizeLimit());
app.use("/webhooks/*", rateLimit(), bodySizeLimit());

// --- signing in: a code by SMS, or the shared access code. Behind the rate limit, so guessing is slowed down.
const users = createUserDirectory({ store: partners.store, adminPhones: config.adminPhones, installerPhones: config.loginPhones });
const auth = createAuth({
  accessCode: config.accessCode,
  adminCode: config.adminAccessCode,
  loginHint: config.loginHint,
  demo: config.demoMode,
  sms: { verify: createVerifyClient(config.vonage), secret: config.vonage.apiSecret },
  users,
  secureCookie: config.isProduction,
  // In production a missing sign-in closes the API instead of opening it to everybody.
  failClosed: config.isProduction && !config.allowOpenAccess,
});
if (auth.locked) log.critical("No sign-in is configured, so the API is closed. Set ACCESS_CODE (or ALLOW_OPEN_ACCESS=true to run open on purpose).", { event: "sign_in_not_configured" });
if (config.vonage.apiKey && !config.vonage.signatureSecret) {
  // Not a gap: without a signature secret a webhook still has to carry the token in its address (partners/vonage.ts).
  log.info("VONAGE_SIGNATURE_SECRET is not set: Vonage webhooks are only taken at the address with the token in it.", { event: "webhook_token_only" });
}
if (config.vonage.allowUnsigned) log.warn("ALLOW_UNSIGNED_WEBHOOKS is on: webhooks are taken without proof. This setting does nothing in production.", { event: "webhook_unsigned" });
const userRoutes = createUserRoutes({ users, identify: auth.identify });
const settingsRoutes = createSettingsRoutes({ config, partners, identify: auth.identify, users });
// --- CRM integrations: appointments in with an API key, webhooks back out. Registered before the sign-in guard
// runs its own check, because a CRM has a key and no session (the guard lets /api/integration/v1/ through).
const integrationDirectory = createIntegrationDirectory({ store: partners.store });
const webhooks = createWebhooks({ directory: integrationDirectory, publicOnly: config.isProduction });
setVisitEventHandler(webhooks.onVisitEvent);
// The pre-visit questions for appointments from a CRM, sent by the appointment date.
const autoPrep = createAutoPrep({ config, partners, directory: integrationDirectory, jitterMs: 20_000 });
autoPrep.startTimer();
const integration = createIntegrationRoutes({ config, partners, directory: integrationDirectory, users, prep: autoPrep });
const integrationAdmin = createIntegrationAdminRoutes({ config, partners, directory: integrationDirectory, webhooks, identify: auth.identify });
app.use("/api/*", auth.guard);
// Only admins: the ops numbers, the test visits, the user list and the settings. Installers and consultants get 403.
for (const path of ["/api/ops/*", "/api/eval/*", "/api/admin/*"]) app.use(path, auth.adminOnly);
if (auth.demo) {
  log.warn("DEMO_MODE is on: nobody has to sign in. Users, settings and integrations cannot be changed, and messages to phones are capped per day.", { event: "demo_mode" });
  if (config.costLimits.dailyUsd === null) log.warn("DEMO_MODE is on without DAILY_COST_LIMIT_USD: anybody can start paid model calls without a cap.", { event: "demo_mode_no_cost_limit" });
  // An open app may be looked at by anybody, so nobody may change who signs in, how it behaves or where its data is sent.
  app.use("/api/admin/*", async (c, next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.method === "OPTIONS") return next();
    return c.json({ error: "demo_mode", message: "This is switched off in demo mode." }, 403);
  });
}
// A visit belongs to the person it is assigned to or who made it. Everybody else but an admin gets 404, on every
// route under the visit and for its photos. The homeowner's link (/api/h/) and the CRM routes have their own keys.
const visitAccess = createVisitAccess({ store: partners.store, identify: auth.identify });
app.use("/api/visits/:id", visitAccess.visit);
app.use("/api/visits/:id/*", visitAccess.visit);
app.use("/api/photos/:photoId", visitAccess.photo);
app.post("/api/auth/login", auth.login);
app.post("/api/auth/sms/request", auth.requestCode);
app.post("/api/auth/sms/check", auth.checkCode);
app.get("/api/auth/session", auth.session);
app.post("/api/auth/logout", auth.logout);
app.get("/api/app-settings", settingsRoutes.client);
app.onError(errorHandler);

const todo = (owner: string): Handler => (c) =>
  c.json({ error: "not_implemented", message: `${c.req.method} ${c.req.routePath} is not built yet.`, owner }, 501);

// --- health. The deploy check calls /api/health. Not /healthz: Cloud Run reserves that path and answers 404 itself.
app.get("/health", (c) => c.text("ok"));
app.get("/api/health", async (c) =>
  c.json({ ok: true, partners: configuredPartners(config), clickhouseReachable: await partners.store.ping().catch(() => false) }),
);

// --- visits
app.post("/api/visits", visits.create);
// Demo mode only (404 otherwise). Not under /api/visits/, where "demo" would be read as a visit id.
app.post("/api/demo-visit", visits.demo);
app.get("/api/visits", visits.list);
app.get("/api/address/search", addressSearchRoute({ config }));
app.get("/api/visits/:id", visits.get);
app.post("/api/visits/:id/photos", uploadPhotosRoute(partners));
app.post("/api/visits/:id/transcript", postTranscript({ partners }));
app.post("/api/visits/:id/voice-notes", partnerRoutes.voiceNote);
app.get("/api/photos/:photoId", servePhotoRoute(partners));

// --- pipeline
// The run goes through visits.run, which calls the pipeline's startRun and adds the sample visit's stand-in run.
app.post("/api/visits/:id/run", visits.run);
app.get("/api/visits/:id/events", visits.events);
app.get("/api/visits/:id/export", pipeline.exportOutput);

// --- fixing
app.patch("/api/visits/:id/items/:itemId", visits.editItem);
app.post("/api/visits/:id/items/:itemId/parts/:partId/photos", slotPhotoRoute({ config, partners }));
app.delete("/api/visits/:id/items/:itemId/parts/:partId/photos/:photoId", visits.removeSlotPhoto);
app.post("/api/visits/:id/finish", leave.finish);
app.post("/api/visits/:id/reopen", leave.reopen);
app.post("/api/camera/hint", cameraHintRoute({ partners }));
app.get("/api/camera/speech", partnerRoutes.cameraSpeech);

// --- measuring: distances from a photo, roof data, values typed in
const measure = createMeasureRoutes({ config, partners });
app.post("/api/visits/:id/photos/:photoId/measure", measure.propose);
app.post("/api/visits/:id/measurements", measure.save);
app.post("/api/visits/:id/roof-data", measure.roofData);

// --- homeowner loop
app.post("/api/visits/:id/outreach", partnerRoutes.outreach);
app.post("/api/visits/:id/previsit", partnerRoutes.previsit);
app.get("/api/h/:token", partnerRoutes.homeownerView);
app.post("/api/h/:token/photo", partnerRoutes.homeownerPhoto);
app.post("/api/h/:token/answer", partnerRoutes.homeownerAnswer);
app.post("/api/h/:token/hint", partnerRoutes.homeownerHint);
app.on(["GET", "POST"], "/webhooks/vonage/inbound", partnerRoutes.vonageInbound);
app.on(["GET", "POST"], "/webhooks/vonage/status", partnerRoutes.vonageStatus);

// --- web lookups
app.get("/api/rule-sources", partnerRoutes.ruleSources);
app.post("/api/visits/:id/nameplate-check", partnerRoutes.nameplateCheck);

// --- ops: runs, failures, step timings, tokens and cost
app.get("/api/ops/summary", opsSummaryRoute({ config, partners }));

// --- users: who may sign in, and with which role
app.get("/api/admin/users", userRoutes.list);
app.put("/api/admin/users", userRoutes.save);
app.delete("/api/admin/users/:phone", userRoutes.remove);
app.get("/api/admin/settings", settingsRoutes.get);
app.put("/api/admin/settings", settingsRoutes.save);

// --- CRM integrations (docs/integration-api.md)
app.get("/api/integration/v1/openapi.json", integration.openApi);
app.get("/api/integration/v1/docs", integration.docs);
app.use("/api/integration/v1/visits/*", integration.requireKey);
app.put("/api/integration/v1/visits/:externalId", integration.upsert);
app.get("/api/integration/v1/visits/:externalId", integration.get);
app.get("/api/integration/v1/visits/:externalId/export", integration.exportChecklist);
app.get("/api/admin/integrations", integrationAdmin.list);
app.post("/api/admin/integrations", integrationAdmin.create);
app.put("/api/admin/integrations/:id", integrationAdmin.save);
app.post("/api/admin/integrations/:id/rotate-key", integrationAdmin.rotateKey);
app.delete("/api/admin/integrations/:id", integrationAdmin.remove);
app.post("/api/admin/integrations/:id/test-webhook", integrationAdmin.testWebhook);

// --- evals: what the test runs in eval/ scored, written by `node eval/summarize.ts`
app.get("/api/eval/summary", evalSummaryRoute);

app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

// --- the built web app, when present (always in the container, optional in development)
const webDist = resolve(process.env.WEB_DIST ?? "packages/web/dist");
if (existsSync(webDist)) {
  // Hashed files under /assets never change, so they may be cached forever. Everything else (index.html,
  // the service worker, the manifest) must be checked on every load, or a phone keeps showing an old build.
  const cacheHeader = (path: string) => (path.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
  app.use("*", serveStatic({ root: webDist, onFound: (path, c) => c.header("Cache-Control", cacheHeader(path)) }));
  // A missing file is a 404, never the app page. An old page asking for a script that no longer exists
  // would otherwise get HTML back, fail to start and stay blank.
  app.get("*", (c, next) => (/\.[a-z0-9]+$/i.test(c.req.path) ? c.notFound() : next()));
  app.get("*", serveStatic({ root: webDist, path: "index.html", onFound: (_path, c) => c.header("Cache-Control", "no-cache") }));
}

const server = serve({ fetch: app.fetch, port: config.port, hostname: "0.0.0.0" }, (info) => {
  log.info(`Site Visit Copilot server on http://localhost:${info.port}`, { event: "server_started", port: info.port, revision: config.log.revision, signIn: auth.enabled ? (auth.smsLogin ? "sms" : "code") : "off", partners: configuredPartners(config) });
});

// A promise nobody caught is a bug, but not a reason to drop the runs that are in progress.
process.on("unhandledRejection", (reason) => log.error("Unhandled promise rejection", { event: "unhandled_rejection", error: reason }));
process.on("uncaughtException", (error) => {
  log.critical("Uncaught exception, the server stops", { event: "uncaught_exception", error });
  process.exit(1);
});
// Cloud Run sends SIGTERM about ten seconds before it stops a copy. Open requests may finish, new ones go elsewhere.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    const runs = activeRunCount();
    (runs > 0 ? log.warn : log.info)(`${signal} received, shutting down`, { event: "shutdown", signal, activeRuns: runs });
    // Webhooks that are being collected go out now instead of being lost with this copy.
    void webhooks.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  });
}
