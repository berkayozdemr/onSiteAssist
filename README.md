# Site Visit Copilot

A phone or tablet web app that turns one site visit (a pile of unsorted photos plus the conversation transcript) into a filled Reonic checklist. Every answer shows its evidence, and every gap can be fixed on the spot with a guided camera.

Built for the Reonic track at Big Berlin Hack. The full design is in [docs/architecture.md](docs/architecture.md).

**Status: foundation only.** The contracts, the skeleton and the deploy setup exist. Every pipeline step, partner client and page is a typed stub that its module fills in. See [CONTRIBUTING.md](CONTRIBUTING.md) for who builds what.

## Setup

Needs Node 22 or newer and pnpm 10 (`corepack enable` gives you the right pnpm).

```bash
pnpm install
cp .env.example .env      # then fill in the keys you have; the server boots without any
pnpm dev                  # server on :8787, web app on :5173 (proxies /api to the server)
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Server and web app with reload. |
| `pnpm typecheck` | Type check all packages. |
| `pnpm test` | Unit tests (Vitest). |
| `pnpm build` | Build the web app and bundle the server. |
| `pnpm start` | Run the built server, which also serves the built web app. |
| `./scripts/deploy.sh` | Deploy to Cloud Run. See "Deploy" below. |
| `./scripts/setup-monitoring.sh` | Create or update the dashboard, alerts and uptime check in Google Cloud. |

`GET /api/health` shows which partners have a key configured. Routes that are not built yet answer `501` and name the module that owns them.

## Repo layout

```text
packages/
  shared/                  the contracts every module builds against
    checklist.types.ts     from Reonic, unchanged
    schemas.ts             Zod: PhotoRecord, Fact, Answer, Flag, Output, progress events
    factKeys.ts            the fixed fact vocabulary
    flat.ts                the flattened checklist (step 1 output)
    fixtures/              example checklist and one sample visit: photos, facts, output, progress
  server/
    src/index.ts           routes (all of architecture section 9, as 501 stubs)
    src/config.ts          every setting, read from environment variables
    src/pipeline/          01-flatten ... 08-output, run.ts, visibility.ts, status.ts, types.ts
    src/prompts/           one file per Gemini prompt
    src/partners/          gemini, clickhouse, storage, gradium, vonage, tavily
    src/camera/hint.ts     live camera hint
    src/outreach/          homeowner loop: WhatsApp chatbot with SMS fallback, replies turned into facts,
                           and the pre-visit prep (previsit.ts): the bot asks before the visit
    src/voice/             consultant voice notes and spoken camera hints
    src/weblookup/         guidance link per risk rule, nameplate lookup
    src/measure/           measuring tool: Gemini proposal for a photo, roof data, measurements stored as facts
    src/partnerRoutes.ts   route handlers of the partners module
    db/schema.sql          ClickHouse tables
  web/
    src/pages/             VisitList, Checklist, Camera, HomeownerUpload, EvalDashboard
    src/components/        StatusBadge so far
    src/camera/            overlay, brightness, blur, torch
eval/                      test visits and the eval runner (own branch, no dependencies)
```

## The contracts

Everything is imported from `@onsite/shared`. The sample data is in `@onsite/shared/fixtures`.

```ts
import { FactSchema, OutputSchema, type Fact, type Output } from "@onsite/shared";
import { exampleChecklist, sampleFacts, sampleOutput, samplePhotos, sampleProgress } from "@onsite/shared/fixtures";
```

| Contract | What it is | Produced by |
| --- | --- | --- |
| `PhotoRecord` | One photo: file, category, caption, quality, readable text. | Upload, then step 2 |
| `Fact` | One small claim (`key = value`) with exactly one source: a photo, a transcript segment with an exact quote, a web page, or a measurement taken on site. | Steps 2 and 4 |
| `FACT_KEYS` | The only keys a fact may use, with the kind and allowed values of each. | `factKeys.ts` |
| `FlatChecklist` | Flat items and photo slots, with the show/hide rule chain per item. | Step 1 |
| `Answer` | One versioned answer per item, or per photo slot for Image items. Points at facts by id. | Steps 5 and 6, human edits |
| `Flag` | One risk flag with level, text and evidence. | Step 7 |
| `Output` | The filled checklist plus flags. This is what `GET /api/visits/:id/export` returns. | Step 8 |
| `Feasibility` | The on-site verdict: is a meter cabinet upgrade needed, is the heat pump placement OK, what PV size fits the roof, and any blockers. Each with confidence, evidence and what is still to capture. Part of `GET /api/visits/:id`, never stored. | `feasibility/verdict.ts`, code only |
| `ProgressEvent` | One line of live progress, stored as a row and streamed over Server-Sent Events. | `run.ts` |

Five rules hold everywhere:

1. Items and parts are identified by their Reonic ids, never by title, because titles and block names repeat.
2. A fact has exactly one source. Answers and flags point at facts. That is the evidence chain.
3. Steps 5 to 7 only read facts. They never see a raw photo or raw transcript text.
4. Status (`filled`, `needs_human`, `missing`, `conflict`, `hidden`) is set by code, never by the model.
5. Rows are only ever added. A changed answer is a new row with a higher `version`, and a human answer always wins.

Fact values are always strings: `yes` or `no` for booleans, one of the listed values for enums, plain digits for numbers (the unit is fixed per key), short English text otherwise. `isValidFactValue` checks this.

## Pipeline

Eight steps, one file each, in `packages/server/src/pipeline/`. The header of each file says what the step does.

| Step | File | Uses |
| --- | --- | --- |
| 1 Flatten checklist | `01-flatten.ts` | code |
| 2 Look at each photo | `02-photo-vision.ts` | Gemini vision, fast model, in parallel |
| 3 Match photos to slots | `03-slot-matching.ts` | Gemini text plus code rules |
| 4 Understand transcript | `04-transcript.ts` | Gemini text, strong model, one call |
| 5 Fill items | `05-fill-items.ts` | Gemini text, one call per segment |
| 6 Cross-check sources | `06-cross-check.ts` | code, Gemini for unclear cases |
| 7 Risk flags | `07-risk-flags.ts` | code |
| 8 Output JSON | `08-output.ts` | code |

`run.ts` is the single entry point for the API, the fix loop and the eval runner.

## Measurements

The consultant can take sizes without a tape measure or a second trip. Every measurement is a fact with source type `measurement`, so it fills items, feeds risk flags and shows as evidence like any other fact. The contracts and the arithmetic are in `packages/shared/measure.ts`, the server side in `packages/server/src/measure/`, the app side in `MeasureTool.tsx` and `MeasureSheet.tsx`. There is no separate measurements card: a checklist item that takes a measurement (found by its title, `measureKeysForItem`) shows the ways to fill it right at the field: Take photo, Type, Voice and, for the roof, Measure by location.

| Way | How it works | Needs |
| --- | --- | --- |
| In a photo | The photo shows an object of known length (best: an open 2 m folding rule) in the same plane as the distance. Gemini proposes both lines, the consultant checks and drags them, and the distance follows from the ratio. | Gemini for the proposal. Without it the lines are placed by hand. |
| Roof from aerial data | The Google Solar API returns roof area, the area modules fit on, how many fit, and pitch and direction per roof face, for the building at the phone's position or at an address. | `GOOGLE_MAPS_API_KEY` |
| Typed in | A value from a tape or a laser. Counts as measured by the consultant. | nothing |

The confidence is worked out by code, not by the model: it follows from the tolerance (how long the two lines are in the photo, how exact the reference is, how far the scale has to be carried). Below the threshold the item becomes `needs_human`. A value from the conversation that lies inside the tolerance agrees with the measurement; outside it, step 6 shows a conflict. Measuring the same thing again replaces the earlier measurement.

To switch the roof lookup on, enable the Solar API (and the Geocoding API for address search), create a key and put it in `.env`:

```bash
gcloud services enable solar.googleapis.com geocoding-backend.googleapis.com apikeys.googleapis.com --project "$GCP_PROJECT_ID"
gcloud services api-keys create --project "$GCP_PROJECT_ID" --display-name "site-visit-copilot roof data" \
  --api-target=service=solar.googleapis.com --api-target=service=geocoding-backend.googleapis.com
# copy keyString from the output into .env as GOOGLE_MAPS_API_KEY, then ./scripts/deploy.sh
```
## The address of a visit

The "new visit" form has an address field. The installer types, picks one of the matching addresses in Germany, Austria or Switzerland, and the visit stores it the German way (street, house number, postal code, town) with its position. The field is optional, and visits without an address work as before.

- The search is `GET /api/address/search?q=`, which asks a [Photon](https://photon.komoot.io) server (OpenStreetMap data). It needs no key and its results may be stored. The browser never talks to Photon itself. `ADDRESS_SEARCH_URL` points it at another Photon server, or switches it off with `off`.
- "Measure by location" looks the roof up at the stored position as soon as it opens, with no address to type and no geocoding. The phone's position is still there as the other way.
- The first message of the pre-visit prep names the street and town, so the homeowner knows which appointment it is about.

## Visits from the CRM

Reonic's CRM already has the customer, the address and the appointment when it sends an installer, so it can push the appointment in and the visit is ready when the installer opens the app. The address field above is the fallback for a visit the CRM does not know. The full story is in [docs/integration-api.md](docs/integration-api.md).

- An admin makes an integration on the Admin page and gets its API key once. Only a hash of the key is stored.
- `PUT /api/integration/v1/visits/{externalId}` creates or changes a visit: customer, address with position, appointment time, installer (by phone or email, matched to a user) and checklist template. The external id is the CRM's own, and repeating a call never makes a second visit.
- Webhooks tell the CRM when a visit is completed, when answers change, and send the filled checklist. Each is signed.
- The pre-visit questions can go out by themselves, timed by the appointment date: at once, or a set number of days before. Never at night, once per visit.
- The OpenAPI file is at `/api/integration/v1/openapi.json` and a short page for developers at `/api/integration/v1/docs`.

## The guide

Every visit has a guide at the bottom of the checklist (`packages/web/src/components/GuideDock.tsx`). It shows how many items are still open, the three that matter most with what to do for each, and the button to the final check. The order is required before optional, then a conflict, a missing answer, an unsure answer, then checklist order (`packages/web/src/lib/coach.ts`). A photo row opens the guided camera; any other row jumps to the item.

## Deploy

The server and the built web app ship as one container on Google Cloud Run (`Dockerfile`). The full guide, with staging, scaling and costs, is [docs/deployment.md](docs/deployment.md).

**First deploy**

1. Fill `.env`, including `GCP_PROJECT_ID`.
2. Create the tables: `./scripts/apply-schema.sh` (or paste `packages/server/db/schema.sql` into the ClickHouse Cloud SQL console).
3. `gcloud auth login`, then `./scripts/deploy.sh`.

The script prints the HTTPS address and the two Vonage webhook addresses.

**After that**

| Change | How it goes live |
| --- | --- |
| Code | Merge into `main`. `.github/workflows/deploy.yml` checks it, builds one image, puts it on staging and then on production. A new version gets traffic only after its health check passes. Needs the one-time `./scripts/setup-ci-deploy.sh`; there is no Google key in GitHub. |
| A setting or a key | Edit `.env`, then `./scripts/deploy.sh production --settings-only` |
| Staging | `./scripts/setup-staging.sh` once, then `./scripts/deploy.sh staging`. Its own service, database and photo bucket. |

Live during the hackathon: https://site-visit-copilot-xb7tutvdia-ey.a.run.app (health: `/api/health`).

Cloud Run keeps the CPU on and one copy warm. Full pipeline runs go through a Cloud Tasks queue when `RUN_QUEUE` is set (`./scripts/setup-run-queue.sh`), so a run survives a deploy or a copy that stops. Partial runs and the homeowner chat continue inside the process after their request has returned.

## Partner setup

| Partner | What to set | Notes |
| --- | --- | --- |
| Vonage | `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_FROM` | In the Vonage dashboard, set the number's inbound SMS webhook to `<address>/webhooks/vonage/inbound` and the delivery receipt webhook to `<address>/webhooks/vonage/status`. GET, POST form and POST JSON all work. On a trial account the homeowner's number must be on the account's test number list. |
| Vonage WhatsApp | `VONAGE_WHATSAPP_FROM` (and the Vonage key and secret) | The homeowner is asked on WhatsApp first and a small chatbot looks after the chat (`src/outreach/chat.ts`): it checks each photo against the photo slot with Gemini, says what to do differently when it is not good, and leads back politely when the reply is about something else. The link in the message opens the guided camera, which takes the photo by itself when the target fits the outline. For the demo it runs on the Vonage Messages sandbox: on the sandbox page of the dashboard, join with your phone, copy the sandbox number into `VONAGE_WHATSAPP_FROM`, and enter the same inbound and status webhook addresses as for SMS. Only numbers that joined the sandbox can be reached; any other number, or any WhatsApp failure, gets the SMS instead. A real WhatsApp Business number needs `VONAGE_MESSAGES_URL=https://api.nexmo.com/v1/messages` and an approved template for the first message. Set `HOMEOWNER_CONTACT` (a phone number, an email address or both) so the first WhatsApp message, the SMS and the homeowner page tell the homeowner how to reach you back. |
| Gradium | `GRADIUM_API_KEY` | Voice notes must be WAV or Ogg Opus. The web helper `packages/web/src/voice/recordWav.ts` records WAV on every phone. |
| Tavily | `TAVILY_API_KEY` | Optional. Open `GET /api/rule-sources` once after a deploy to look up and save the guidance link of each risk rule. |

Vonage, Gradium and Tavily are called with plain `fetch`, so there is no SDK to keep up to date. Without a key the feature answers with a clear error and the rest of the app keeps working.

## Keys

Keys live only in `.env` (git-ignored) and in Secret Manager, where the deploy script puts them. Never commit a key, and never paste one into a chat, an issue or a doc. The web app never sees a key because the phone only talks to our server.

## Production readiness

What is in place, and what a real rollout still needs. The runbook is in [docs/runbook.md](docs/runbook.md). The security scan and what was done about each finding is in [docs/security-scan.md](docs/security-scan.md).

**Done**

| Area | What |
| --- | --- |
| Logging | One JSON line per event in Cloud Logging's format, with severity, request id, trace, visit, run, step, duration, model and tokens. Errors carry stack traces. Phone numbers, emails, keys and homeowner link tokens are removed from every line (`packages/server/src/log.ts`). |
| Monitoring | Log-based metrics, a Cloud Monitoring dashboard, an uptime check on `/api/health`, and email alerts for server errors, slow requests, Gemini failures and timeouts, failed runs and downtime. All defined in `scripts/setup-monitoring.sh` and `ops/monitoring/`. |
| Ops page | `/ops` shows runs, failure rate, step timings, recent runs with their error, and tokens and cost per visit and per model, from ClickHouse. Cost uses the `GEMINI_PRICE_*` settings: $0.75 in and $3.75 out per million tokens for `gemini-3.8-flash` (through 31 Dec 2026, then $1.50 and $7.50), $3.00 in and $15.00 out for `gemini-4-neon`. Source: [Gemini Developer API pricing](https://ai.google.dev/gemini-api/docs/pricing), paid tier, standard, read on 28 Nov 2026. |
| Access | In production the server refuses every request when no sign-in is set up, so a forgotten setting cannot open it. Two ways to sign in (`packages/server/src/auth.ts`). **Code by SMS:** with the Vonage keys set and at least one number in `ADMIN_PHONES` or `LOGIN_PHONE_ALLOWLIST`, a user types their phone number and gets a six-digit code from [Vonage Verify](https://developer.vonage.com/en/api/verify.v2); only numbers of known users get one, a number may ask three times in ten minutes, and a client three times a minute. **Shared code:** `ACCESS_CODE` signs in as an installer, for people without a listed number; `ADMIN_ACCESS_CODE`, when set, signs in as an admin. Either way the browser stays signed in for seven days with a signed, HTTP-only cookie. Checking a code is limited to ten tries a minute. The homeowner's upload link, the health check and the Vonage webhooks stay open. Phone numbers are never logged. |
| Users and roles | Users are a phone number, a name and a role (`packages/server/src/users.ts`, table `users`). An **admin** sees everything. **Installers** and **consultants** see the visits only: the Ops, Evals and Admin links are hidden for them, and `/api/ops/*`, `/api/eval/*` and `/api/admin/*` answer 403. Numbers in `ADMIN_PHONES` are always admins and cannot be changed in the app. Admins add, change and remove the other users on the **Admin** page (`/admin`). The role is looked up on every request, so a change or a removal counts within half a minute, also for a browser that is signed in. The same page holds the homeowner contact line (`settings` table, `HOMEOWNER_CONTACT` until an admin saves one). |
| Keys | `./scripts/deploy.sh` stores the keys in Secret Manager and mounts them into the service as secrets. Only settings that are not secret are plain environment variables. |
| Limits | Request bodies are capped before they are read (2 MB JSON, 32 MB uploads, 1 MB camera frames, 64 kB webhooks). Requests are rate limited per client, tightest on SMS and on routes that start model calls. Files are checked for type and size per route. |
| Failures | Gemini calls time out after 180 seconds and retry rate-limit and busy errors with a growing wait. A failed run is stored, shown in the app and can be started again, since every step is safe to repeat. The server shuts down cleanly on SIGTERM. |
| Headers | No sniffing, no framing by other sites, HTTPS only, no referrer. |
| CI | Type check, tests and a build on every pull request (`.github/workflows/ci.yml`). |
| Deploying | Every merge to `main` is checked, built once and put on staging, then on production (`.github/workflows/deploy.yml`). A new version must pass its health check before it gets traffic. GitHub holds no Google key: Google trusts the repository's `main` branch directly (Workload Identity Federation, `scripts/setup-ci-deploy.sh`). |
| Staging | A second service with its own database, photo bucket and keys (`scripts/setup-staging.sh`). The deploy script refuses a staging setup that points at production's data. |
| Scaling and cost | One warm copy, at most five, 40 requests per copy, all settable in `.env`. The run queue caps parallel pipeline runs. A monthly budget with email alerts (`scripts/setup-budget.sh`). See [docs/deployment.md](docs/deployment.md). |
| Run queue | Full runs go through Cloud Tasks (`packages/server/src/pipeline/queue.ts`). A run whose server copy stops is picked up again under the same run id, and the app's live progress carries on. Falls back to running in the process when the queue cannot be reached. |
| Customer data | A visit can be deleted completely, on request or automatically after `DATA_RETENTION_DAYS` (`packages/server/src/privacy/erase.ts`). ClickHouse is copied to our own bucket every night and kept 30 days (`.github/workflows/backup.yml`). Policy and restore steps: [docs/data-protection.md](docs/data-protection.md). |

**Left**

| Gap | Why it matters | Effort |
| --- | --- | --- |
| Every user sees every visit | There are users and roles now, but a visit does not belong to anyone: every installer sees all of them, and the shared access code is still one code for everybody without a listed number. Real customer data needs visits scoped to a user or a company. | days |
| Vonage webhook signatures are off | The check is built (`partners/vonage.ts`) and switches on when `VONAGE_SIGNATURE_SECRET` is set. Until then anyone can post a fake SMS reply. | 10 minutes, needs the secret from the Vonage dashboard |
| The rate limit and "a partial run is in progress" live in server memory | Both hold per server copy. Cloud Run may start up to five copies, so the rate limit is looser than written and two partial runs for one visit can overlap. Full runs are checked against the stored progress. Needs a row in the store. | 2 hours |
| Partial runs die with their server copy | A run for one photo or one edit takes seconds and still executes inside the process. A deploy in that moment stops it; the next edit or run picks the change up. Could go through the run queue too. | half a day |
| Deleting a visit has no button | An admin deletes a visit or a homeowner's data with an API call ([docs/data-protection.md](docs/data-protection.md)). The app has no button for it yet. | 2 hours |
| Data protection paperwork | Contracts with the processors, a privacy notice for the homeowner, a decided retention period. Listed in [docs/data-protection.md](docs/data-protection.md). | not code |
| The Google project is the hackathon's | It will be deleted. Moving to a company project is a change of `GCP_PROJECT_ID` and the setup scripts again ([docs/deployment.md](docs/deployment.md)). | 1 hour |
| Security scan | No dependency or code scan has run yet. | 20 minutes with Aikido |

## Known limitations

- Users have a role, but visits are not scoped to a user: every signed-in user sees every visit. The shared access code is one code for everybody without a listed number. Without `ACCESS_CODE`, `ADMIN_ACCESS_CODE` and a listed phone number anyone with the address can open the app, as an admin.
- SMS sign-in is not tried against the real Vonage account yet. A Vonage trial account only sends to its own test numbers.
- English only, one consultant per visit.
- The live address stops working when the hackathon Google account is deleted.
