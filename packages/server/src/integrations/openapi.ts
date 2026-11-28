/**
 * The OpenAPI description of the integration API and a short page for the developer who connects a CRM.
 * The request and reply shapes are generated from the Zod schemas in @onsite/shared, so the description
 * cannot drift away from what the server checks.
 */
import { IntegrationVisitBodySchema, IntegrationVisitSchema, OutputSchema, WebhookEnvelopeSchema } from "@onsite/shared";
import { z } from "zod";

const BASE_PATH = "/api/integration/v1";
const jsonSchema = (schema: z.ZodType, io: "input" | "output" = "output") => {
  const { $schema: _draft, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as Record<string, unknown>;
  return rest;
};

const ERROR = { type: "object", required: ["error", "message"], properties: { error: { type: "string", description: "A fixed word for the kind of problem." }, message: { type: "string", description: "A sentence for a person." }, details: {} } };
const jsonBody = (ref: string, description: string) => ({ description, content: { "application/json": { schema: { $ref: `#/components/schemas/${ref}` } } } });
const problem = (description: string) => jsonBody("Error", description);
const EXTERNAL_ID = { name: "externalId", in: "path", required: true, description: "Your own id of the appointment. 1 to 128 characters: letters, digits and . _ ~ : -", schema: { type: "string", pattern: "^[A-Za-z0-9._~:-]{1,128}$" } };

export const EXAMPLE_VISIT = {
  customer: { name: "Familie Schneider", phone: "+49 170 1234567", email: "schneider@example.com", language: "de" },
  address: { street: "Lindenweg", houseNumber: "4", postalCode: "21244", city: "Buchholz in der Nordheide", countryCode: "DE", latitude: 53.3264, longitude: 9.8722 },
  appointmentAt: "2026-12-03T09:00:00+01:00",
  installer: { phone: "+49 151 2345678", email: "max@installer.example", name: "Max Weber", role: "installer" },
};

export function openApiDocument(publicBaseUrl: string) {
  const unauthorized = { "401": problem("The API key is missing, unknown or revoked.") };
  return {
    openapi: "3.1.0",
    info: {
      title: "Site Visit Copilot: integration API",
      version: "1.0.0",
      description:
        "Lets a CRM push its appointments in as visits, read them back, and fetch the filled checklist. The customer, the address and the appointment come from the CRM, so the installer finds the visit ready on their phone. Webhooks tell the CRM when a visit is completed and when answers change.",
    },
    servers: [{ url: `${publicBaseUrl.replace(/\/$/, "")}${BASE_PATH}` }],
    security: [{ apiKey: [] }],
    paths: {
      "/visits/{externalId}": {
        parameters: [EXTERNAL_ID],
        put: {
          operationId: "putVisit",
          summary: "Create or change a visit",
          description:
            "Send the whole appointment every time. The first call for an external id creates the visit (201), every later call changes it (200). Repeating a call is safe: it never makes a second visit. A field you leave out is cleared, except the checklist, which is kept. The checklist can be replaced until the visit has its first photo or answer.",
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/VisitInput" }, example: EXAMPLE_VISIT } } },
          responses: {
            "200": jsonBody("Visit", "The visit was there already. It now has the values you sent."),
            "201": jsonBody("Visit", "The visit was created."),
            ...unauthorized,
            "409": problem("checklist_locked: the visit already has photos or answers, so its checklist can no longer be replaced."),
            "422": problem("The body is not valid. `details` lists the fields."),
            "429": problem("Too many requests. `Retry-After` says how many seconds to wait."),
          },
        },
        get: {
          operationId: "getVisit",
          summary: "Read a visit",
          responses: { "200": jsonBody("Visit", "The visit."), ...unauthorized, "404": problem("There is no visit with this external id.") },
        },
      },
      "/visits/{externalId}/export": {
        parameters: [EXTERNAL_ID],
        get: {
          operationId: "exportChecklist",
          summary: "Fetch the filled checklist",
          description: "The checklist as it is now: every item with its value, status and evidence, and the risk flags. Also works before the visit is completed.",
          responses: { "200": jsonBody("Checklist", "The filled checklist."), ...unauthorized, "404": problem("There is no visit with this external id.") },
        },
      },
    },
    webhooks: {
      visitEvent: {
        post: {
          operationId: "receiveWebhook",
          summary: "A visit was completed or reopened, items changed, or the checklist was exported",
          description:
            "Sent to the integration's webhook address. Check `X-OnSite-Signature` (t=<unix seconds>,v1=<hex>): v1 is the HMAC-SHA256 of `<t>.<raw body>` with the webhook secret. Answer with any 2xx within ten seconds. A webhook that is not accepted is tried twice more; `X-OnSite-Delivery` and `id` stay the same on a retry.",
          security: [],
          parameters: [
            { name: "X-OnSite-Event", in: "header", required: true, schema: { type: "string" } },
            { name: "X-OnSite-Delivery", in: "header", required: true, schema: { type: "string" } },
            { name: "X-OnSite-Signature", in: "header", required: true, schema: { type: "string" } },
          ],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/WebhookEvent" } } } },
          responses: { "2XX": { description: "Received." } },
        },
      },
    },
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer", description: "The integration's API key, made on the Admin page. `X-API-Key: <key>` works as well." } },
      schemas: {
        VisitInput: jsonSchema(IntegrationVisitBodySchema, "input"),
        Visit: jsonSchema(IntegrationVisitSchema),
        Checklist: jsonSchema(OutputSchema),
        WebhookEvent: jsonSchema(WebhookEnvelopeSchema),
        Error: ERROR,
      },
    },
  };
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

/** The docs page: one HTML file with its own style and no script. The longer text is docs/integration-api.md. */
export function integrationDocsPage(publicBaseUrl: string): string {
  const base = `${publicBaseUrl.replace(/\/$/, "")}${BASE_PATH}`;
  const code = (text: string) => `<pre><code>${escapeHtml(text)}</code></pre>`;
  const curl = `curl -X PUT ${base}/visits/appointment-4711 \\
  -H "Authorization: Bearer $API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(EXAMPLE_VISIT, null, 2)}'`;
  const verify = `import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody is the request body exactly as it arrived, before any JSON parsing.
function isFromSiteVisitCopilot(rawBody, signatureHeader, secret) {
  const { t, v1 } = Object.fromEntries(signatureHeader.split(",").map((part) => part.split("=")));
  if (!t || !v1 || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false; // older than five minutes
  const expected = createHmac("sha256", secret).update(t + "." + rawBody).digest();
  const given = Buffer.from(v1, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Integration API · Site Visit Copilot</title>
<style>
  :root { color-scheme: light dark; --ink: #18181b; --soft: #52525b; --line: #e4e4e7; --code: #f4f4f5; --paper: #fff; }
  @media (prefers-color-scheme: dark) { :root { --ink: #f4f4f5; --soft: #a1a1aa; --line: #3f3f46; --code: #27272a; --paper: #18181b; } }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.6 system-ui, sans-serif; }
  main { max-width: 46rem; margin: 0 auto; padding: 2rem 1rem 4rem; }
  h1 { font-size: 1.7rem; line-height: 1.25; margin: 0 0 .5rem; }
  h2 { font-size: 1.15rem; margin: 2.2rem 0 .5rem; padding-top: 1.2rem; border-top: 1px solid var(--line); }
  p, li { color: var(--soft); } strong, th { color: var(--ink); }
  code { font: .875em ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--code); padding: .1em .35em; border-radius: .3em; }
  pre { background: var(--code); padding: .9rem 1rem; border-radius: .6rem; overflow-x: auto; } pre code { background: none; padding: 0; }
  table { width: 100%; border-collapse: collapse; font-size: .92rem; } th, td { text-align: left; vertical-align: top; padding: .45rem .6rem .45rem 0; border-bottom: 1px solid var(--line); } td { color: var(--soft); }
  .scroll { overflow-x: auto; } a { color: inherit; }
</style>
</head>
<body>
<main>
<h1>Integration API</h1>
<p>Your CRM already knows the customer, the address and the appointment when it sends an installer. Push the appointment in here and the installer finds the visit ready on their phone. When the visit is done, the filled checklist comes back to you.</p>
<p>The full description is the <a href="${BASE_PATH}/openapi.json">OpenAPI file</a>. Base address: <code>${escapeHtml(base)}</code></p>

<h2>1. Get a key</h2>
<p>An admin opens <strong>Admin</strong> in the app, adds an integration under <strong>CRM integrations</strong> and copies the API key. It is shown once. Send it with every call: <code>Authorization: Bearer &lt;key&gt;</code></p>

<h2>2. Push an appointment</h2>
<p>One call creates the visit or changes it. The id in the address is your own id of the appointment, so sending the same appointment again never makes a second visit.</p>
${code(curl)}
<div class="scroll"><table>
<tr><th>Field</th><th>What it does</th></tr>
<tr><td><code>customer</code></td><td>Name (needed), phone, email and language. The phone number is what the assistant writes to before the visit.</td></tr>
<tr><td><code>address</code></td><td>Street, house number, postal code, town and country (DE, AT or CH). Send <code>latitude</code> and <code>longitude</code> when you have them; without them the address is looked up.</td></tr>
<tr><td><code>appointmentAt</code></td><td>When the installer is expected, with a time zone.</td></tr>
<tr><td><code>installer</code></td><td>Phone or email of the person who goes. Matched to a user of the app, by phone first.</td></tr>
<tr><td><code>checklist</code></td><td>A checklist template in Reonic's format. Left out, the standard checklist is used.</td></tr>
</table></div>
<p>The reply holds <code>visitId</code>, the <code>url</code> of the visit in the app, its <code>status</code> (<code>scheduled</code>, <code>in_progress</code>, <code>completed</code>) and <code>warnings</code>, for example <code>installer_not_found</code>. A warning never stops the visit from being saved.</p>

<h2>3. Read it back</h2>
<p><code>GET /visits/{externalId}</code> gives the visit with its progress. <code>GET /visits/{externalId}/export</code> gives the filled checklist: every item with its value, status and evidence, and the risk flags.</p>

<h2>4. Webhooks</h2>
<p>Give the integration a webhook address on the Admin page and pick the events. Each is a POST with a JSON body: <code>id</code>, <code>type</code>, <code>createdAt</code>, <code>integrationId</code> and <code>data</code>.</p>
<div class="scroll"><table>
<tr><th>Event</th><th>When</th><th><code>data</code></th></tr>
<tr><td><code>visit.completed</code></td><td>The visit was marked done.</td><td><code>visit</code>, <code>completedAt</code>, <code>overrideReason</code>, <code>openGaps</code></td></tr>
<tr><td><code>visit.checklist_exported</code></td><td>Right after it.</td><td><code>visit</code>, <code>checklist</code> (the whole filled checklist)</td></tr>
<tr><td><code>visit.items_changed</code></td><td>Answers changed. Changes of a few seconds come together.</td><td><code>visit</code>, <code>items</code> (the changed items as they are now)</td></tr>
<tr><td><code>visit.reopened</code></td><td>"Done" was taken back.</td><td><code>visit</code></td></tr>
</table></div>
<p>Answer with any 2xx within ten seconds. Otherwise the webhook is tried twice more. A retry carries the same <code>X-OnSite-Delivery</code> id, so you can drop doubles. Check the signature before you trust a webhook:</p>
${code(verify)}

<h2>Errors and limits</h2>
<p>Errors are JSON with <code>error</code> (a fixed word) and <code>message</code> (a sentence). <code>401</code> the key is wrong, <code>404</code> no such visit, <code>409</code> the checklist can no longer be replaced, <code>422</code> the body is not valid (<code>details</code> lists the fields), <code>429</code> too many requests (600 calls a minute; wait as <code>Retry-After</code> says).</p>
</main>
</body>
</html>`;
}
