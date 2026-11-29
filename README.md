# Site Visit Copilot

A phone and tablet web app for energy consultants. It turns one site visit, which is a pile of unsorted photos plus the conversation transcript, into a filled Reonic checklist. Every answer shows the photo or the sentence it came from, and every gap can be closed before the consultant leaves the house.

Today the consultant fills about 64 items at a desk from memory, so gaps and risks are found when closing them means a second trip. Site Visit Copilot fills the checklist on site and closes the gaps before the consultant leaves.

Built for the Reonic track at Big Berlin Hack, November 2026.

## Try it

**https://site-visit-copilot-xb7tutvdia-ey.a.run.app**

No sign-in is needed. **Sign-in is switched off on this deployment for the convenience of the jury** (`DEMO_MODE=true`). The app shows a "Demo mode" line while it is off.

1. Open the link on a phone, a tablet or a laptop.
2. Tap **Try a demo visit**. The app makes a visit from bundled test data (9 photos and a transcript of an old farmhouse) and fills the checklist in about two minutes. Nothing has to be uploaded.
3. Look around: every answer opens its evidence, and the **Ops**, **Evals** and **Admin** pages are open too.

**Try the message to the homeowner on your own phone.** On an open photo slot choose **Ask homeowner**. Then either:

- type your own mobile number under **Send to** and send. The message with the link to the guided camera goes to that number, or
- choose **Show the link**. Nothing is sent. The app shows the homeowner's link as a QR code to scan, with a button to copy it. This always works.

The demo runs on trial accounts, so a message does not reach every phone. WhatsApp only reaches phones that joined our Vonage sandbox: send the join phrase to the sandbox number on WhatsApp first, both are in our submission form. SMS only reaches numbers registered with our Vonage trial account. If nothing arrives, use **Show the link**.

What demo mode changes, and how sign-in comes back:

- Every visitor is an admin and sees every visit. The deployment holds test data only.
- Users, settings and integrations can be read but not changed.
- Messages are limited to 30 a day for the whole demo, and model spend to a daily limit.
- **Try a demo visit** runs the real pipeline on test data. A demo visit made in the last 10 minutes is opened again instead of paying for a new run (`DEMO_VISIT_REUSE_MINUTES`). The meter cabinet photo is left out on purpose, so the guided camera has an open slot to show.
- Remove `DEMO_MODE` from `.env` and deploy again, and the app is behind the sign-in by SMS code or access code as before. The sign-in code is untouched, and the switch is off unless it is set.

| | |
| --- | --- |
| Docs for the jury | [docs/README.md](docs/README.md) is the index of everything below |
| License | [MIT](LICENSE) for the code. The Reonic example data is not ours, see [NOTICE.md](NOTICE.md) |

## Contents

1. [What it does](#what-it-does)
2. [Feature tour](#feature-tour)
3. [Architecture](#architecture)
4. [Scalability and production](#scalability-and-production)
5. [Setup](#setup)
6. [Environment variables](#environment-variables)
7. [Partner setup](#partner-setup)
8. [Deploy to Cloud Run](#deploy-to-cloud-run)
9. [Tests and evals](#tests-and-evals)
10. [Repo layout](#repo-layout)
11. [Documentation](#documentation)
12. [Known limitations](#known-limitations)

## What it does

1. The consultant uploads all photos at once, unsorted, and the transcript of the conversation.
2. An eight-step pipeline reads each photo and the transcript once, turns them into small facts, and fills the checklist from those facts. It takes about two minutes for a full visit.
3. Every answer has a status that code decides, not the model: filled, needs a look, missing, conflict or hidden.
4. Every answer links to its evidence: the photo, or the exact quote with its time in the conversation.
5. Fixed rules raise risk flags for the planner, each with evidence and a guidance link.
6. A guide lists what is still open, most important first. A guided camera takes the missing photos. What cannot be closed on site goes to the homeowner by WhatsApp or SMS.
7. A final check stops the consultant from leaving with must-haves open, and the filled checklist is exported as JSON in Reonic's format.

On our own test set of 20 visits with planted traps the pipeline gets 98.3 % of 2,353 checks right. See [Tests and evals](#tests-and-evals) for how that number was made and what it does not prove.

## Feature tour

### The checklist, with evidence for every answer

| The visit list | The filled checklist | Where an answer comes from |
| --- | --- | --- |
| <img src="docs/screenshots/tour/visit-list.jpg" width="240" alt="The visit list with one visit and the button to load the sample visit"> | <img src="docs/screenshots/tour/checklist.jpg" width="420" alt="The filled checklist with status badges, a conflict and the risk flags"> | <img src="docs/screenshots/tour/evidence.jpg" width="240" alt="The evidence drawer showing a photo and the highlighted quote from the conversation"> |

- **Bulk upload.** Photos go in unsorted. The pipeline sorts them into the checklist's photo slots and puts bad or irrelevant ones aside.
- **Status set by code.** An answer below the confidence threshold becomes "needs a look". A photo that says one thing while the homeowner says another becomes a conflict with both sides shown.
- **Risk flags.** Nine fixed rules, for example possible asbestos, old meter cabinet, weak main fuse and tight access. They fire from facts, so they fire every time.
- **A human edit always wins.** A corrected answer is never overwritten by a later run.

It also works on a tablet:

<img src="docs/screenshots/tour/tablet.jpg" width="620" alt="The checklist on a tablet in landscape">

### Closing gaps on site

| The guide | Guided camera | Final check |
| --- | --- | --- |
| <img src="docs/screenshots/tour/guide.jpg" width="200" alt="The guide at the bottom of the checklist with the three most important open items"> | <img src="docs/screenshots/tour/homeowner-camera.jpg" width="200" alt="The guided camera with an outline and the hint that the photo is sharp and bright"> | <img src="docs/screenshots/tour/final-check.jpg" width="200" alt="The final check listing the must-have items still open"> |

- **The guide** sits at the bottom of the checklist. It shows the three open items that matter most and what to do for each.
- **Guided camera.** An outline shows what to photograph. The app checks brightness and sharpness on the phone, Gemini gives a short hint about once a second, and the hint can be read aloud.
- **Voice notes.** The consultant says an answer instead of typing it.
- **Final check.** Lists the must-haves still open. Leaving anyway needs a reason, which is stored.

### Measuring without a tape, and a first verdict

| Measure in a photo | Roof from aerial data | Feasibility verdict |
| --- | --- | --- |
| <img src="docs/screenshots/tour/measure-photo.jpg" width="230" alt="Measuring a distance in a photo with a folding rule as the known length"> | <img src="docs/screenshots/tour/roof-data.jpg" width="230" alt="Roof area, pitch, direction and module count from the Google Solar API"> | <img src="docs/screenshots/tour/verdict.jpg" width="230" alt="The feasibility verdict: meter cabinet upgrade, heat pump placement and PV size"> |

- **Measure in a photo.** A folding rule in the picture gives the scale. Gemini proposes both lines, the consultant drags them into place, and code works out the distance and how sure it is.
- **Roof from aerial data.** The Google Solar API returns roof area, pitch, direction and how many modules fit, for the visit's address or the phone's position.
- **Feasibility verdict.** Fixed rules answer three questions on site: is a meter cabinet upgrade needed, is the heat pump placement fine, what PV size fits. Each with confidence, evidence and what is still to capture.

### The homeowner helps, before and after the visit

| Questions before the visit | Works offline |
| --- | --- |
| <img src="docs/screenshots/tour/previsit.jpg" width="230" alt="The pre-visit card showing which questions the homeowner has answered"> | <img src="docs/screenshots/tour/offline.jpg" width="230" alt="The checklist offline with answers and photos waiting on the phone"> |

- **WhatsApp chatbot with SMS fallback.** The homeowner is asked for the few things only they can give. The bot checks each photo against the photo slot, says what to do differently when it is not usable, and answers in the homeowner's language.
- **Send it to any number, or show the link.** The consultant can change the number a message goes to, or open the homeowner's link as a QR code without sending anything.
- **Pre-visit prep.** The bot asks the simple questions days before the appointment, so the visit starts with part of the checklist filled.
- **Offline mode.** In a basement without signal the consultant keeps working. Answers, photos and voice notes wait on the phone and are sent when the signal is back.

### For the company: CRM, admin, operations, accuracy

| Admin | Operations | Accuracy |
| --- | --- | --- |
| <img src="docs/screenshots/tour/admin.jpg" width="300" alt="The admin page with users, roles and the homeowner contact line"> | <img src="docs/screenshots/tour/ops.jpg" width="230" alt="The ops page with runs, step timings, tokens and cost per visit"> | <img src="docs/screenshots/tour/evals.jpg" width="230" alt="The accuracy page with scores before and after per test set"> |

- **CRM integration.** A CRM pushes appointments in with an API key and gets signed webhooks back when a visit is completed. See [docs/integration-api.md](docs/integration-api.md).
- **Users and roles.** Sign-in by SMS code. Admins see everything, installers and consultants see their own visits.
- **Admin settings.** Company name, message tone, risk thresholds, model names and cost limits can be changed in the app without a deploy.
- **Ops page.** Runs, failures, step timings, and tokens and cost per visit and per model.
- **Accuracy page.** The eval results, before and after the last round of fixes.

## Architecture

Three parts: the app on the phone, one server that runs the pipeline, and the partner services the server calls. The phone never talks to a partner, so every key stays on the server.

```mermaid
flowchart LR
  subgraph Phone["Consultant phone or tablet (PWA)"]
    UI["Checklist<br/>status, evidence, edit"]
    CAM["Guided camera<br/>and measuring"]
    MIC["Voice notes"]
    OFF["Offline queue"]
  end

  subgraph Server["Server on Cloud Run (Hono, Node 22)"]
    API["HTTP API<br/>and live progress"]
    PIPE["Pipeline<br/>steps 1 to 8"]
    RULES["Risk flags and<br/>feasibility rules (code)"]
    INT["Integration API<br/>and webhooks"]
  end

  subgraph Partners["Partner services"]
    GEM["Gemini<br/>vision and text"]
    CH[("ClickHouse<br/>all data, evals, cost")]
    GCS[("Cloud Storage<br/>photo files")]
    VON["Vonage<br/>WhatsApp, SMS, Verify"]
    GRA["Gradium<br/>speech in and out"]
    TAV["Tavily<br/>web lookups"]
    SOL["Google Solar API<br/>roof data"]
  end

  HO["Homeowner phone"]
  CRM["CRM, for example Reonic"]

  UI --> API
  CAM --> API
  MIC --> API
  OFF --> API
  API --> PIPE
  PIPE --> RULES
  PIPE --> GEM
  PIPE --> CH
  API --> GCS
  API --> GRA
  API --> VON
  API --> SOL
  RULES --> TAV
  VON <--> HO
  HO -->|"upload link"| API
  CRM -->|"appointments"| INT
  INT -->|"signed webhooks"| CRM
```

The pipeline is eight small steps with typed inputs and outputs. Only four of them call a model.

```mermaid
flowchart LR
  S1["1 Flatten<br/>checklist<br/>(code)"] --> S2["2 Look at<br/>each photo<br/>(Gemini vision)"]
  S2 --> S3["3 Match photos<br/>to slots<br/>(Gemini + rules)"]
  S1 --> S4["4 Understand<br/>transcript<br/>(Gemini)"]
  S3 --> S5["5 Fill items<br/>from facts<br/>(Gemini)"]
  S4 --> S5
  S5 --> S6["6 Cross-check<br/>sources<br/>(code)"]
  S6 --> S7["7 Risk flags<br/>(code)"]
  S7 --> S8["8 Output JSON<br/>(code)"]
```

The design rules that matter most:

1. **Facts in the middle.** Steps 2 and 4 turn photos and transcript into small facts (`key = value`) with exactly one source each. Steps 5 to 7 only read facts and never see a raw photo or raw transcript text. That is the evidence chain.
2. **Code decides what code can decide.** Status, show and hide rules, quote checking, confidence of a measurement, risk flags and the feasibility verdict use no model.
3. **Nothing from the model is trusted unchecked.** Every reply is checked against a Zod schema, every fact key against a fixed vocabulary, and every quote against the transcript.
4. **Rows are only added.** A changed answer is a new row with a higher version, so the history of every answer is kept.
5. **The server remembers nothing.** All state is in ClickHouse and Cloud Storage, so Cloud Run can start more copies.

The full design is in [docs/architecture.md](docs/architecture.md), and the pipeline and prompts are explained in [docs/pipeline.md](docs/pipeline.md).

## Scalability and production

The app was designed to serve many site visits at the same time, and it runs as a deployed service today.

**Why it scales.** The server remembers nothing between requests. All state is in ClickHouse and Cloud Storage and carries a visit id, so any server copy can answer any request and Cloud Run adds copies under load.

| | |
| --- | --- |
| Hosting | Stateless container on Google Cloud Run, autoscaling from 1 to 5 copies, one always warm |
| Data | ClickHouse for every row, a bucket for photos. Rows are only added, so writers never block each other |
| Many visits at once | Each run has its own id. One run per visit is enforced across copies. Live progress is read from stored rows, so it works on any copy |
| Model load | A cap on parallel Gemini calls per visit and in total, retries with a growing wait, and cost limits per day and per visit |
| Recovery | Every step is safe to repeat, so a run that stopped is started again |

**In place for production.** Sign-in with a one-time code by SMS, roles, and visits that only their owner sees. Keys in Secret Manager. Rate limits and upload limits. Structured logs without personal data, a dashboard, an uptime check, email alerts and an ops page with cost per visit. A CRM integration API with signed webhooks. CI on every pull request, and a security scan by Aikido that shows [0 open issues](docs/aikido-report.md).

**Built, but not switched on.** A run queue (Cloud Tasks), deleting visits with a retention period, staging with deploy on merge, and nightly backups were written, tested and merged, then taken out of `main` again. They need rights on the Google Cloud project that the hackathon account does not give. They are in the git history (pull requests 43 and 48) and come back in a project the team owns.

What we did not do is a load test at high volume. The details, the honest gaps and the path to a real rollout are in [docs/scalability.md](docs/scalability.md).

## Setup

You need Node 22.18 or newer and pnpm 10. `corepack enable` gives you the right pnpm.

```bash
git clone https://github.com/berkayozdemr/onSiteAssist.git
cd onSiteAssist
corepack enable
pnpm install
cp .env.example .env      # fill in the keys you have
pnpm dev                  # server on http://localhost:8787, web app on http://localhost:5173
```

Open http://localhost:5173 and choose **Load the sample visit**.

**The app starts without any key.** With no ClickHouse settings it keeps its data in memory, photos go to `.data/photos`, and no sign-in is asked. Without a Gemini key, starting a run on the sample visit plays back stored results, so you can click through the whole app at once. To run the real pipeline on your own photos you need at least `GEMINI_API_KEY`. `GET /api/health` shows which partners have a key.

| Command | What it does |
| --- | --- |
| `pnpm dev` | Server and web app with reload. The web app passes `/api` on to the server. |
| `pnpm typecheck` | Type check all packages. |
| `pnpm test` | Unit tests (Vitest). |
| `pnpm build` | Build the web app and bundle the server. |
| `pnpm start` | Run the built server, which also serves the built web app. |
| `./scripts/deploy.sh` | Deploy to Cloud Run. |
| `./scripts/setup-monitoring.sh` | Create or update the dashboard, alerts and uptime check in Google Cloud. |

### ClickHouse

1. Create a service in [ClickHouse Cloud](https://clickhouse.cloud). The free trial is enough.
2. Open the SQL console and run `packages/server/db/schema.sql`. Every statement is safe to run again. The file creates the database `site_visit_copilot` and its tables.
3. Put the address (`https://<host>:8443`), user and password into `.env` as `CLICKHOUSE_URL`, `CLICKHOUSE_USER` and `CLICKHOUSE_PASSWORD`.

The tables are described in [docs/data-model.md](docs/data-model.md).

## Environment variables

Every setting is in [.env.example](.env.example) with a comment. Only the server reads them. The most important ones:

| Variable | Needed for | Notes |
| --- | --- | --- |
| `GEMINI_API_KEY` | The pipeline, camera hints, chatbot | From [Google AI Studio](https://aistudio.google.com/apikey). Model names are set with `GEMINI_MODEL_FAST` and `GEMINI_MODEL_STRONG`. |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_DATABASE` | Keeping data | Empty: data is kept in memory and lost on restart. |
| `GCS_BUCKET`, `GCP_PROJECT_ID`, `GCP_REGION` | Photo files when deployed | Empty: photos are stored under `LOCAL_PHOTO_DIR`. |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_FROM` | SMS to the homeowner, sign-in by SMS code | |
| `VONAGE_WHATSAPP_FROM` | The WhatsApp chatbot | Empty: every request goes out by SMS. |
| `VONAGE_SIGNATURE_SECRET` | Checking Vonage's own signature on webhooks | Optional. Without it a webhook must carry the token in its address, which `scripts/deploy.sh` prints. A webhook with neither gets 401. |
| `GRADIUM_API_KEY` | Voice notes and spoken camera hints | |
| `TAVILY_API_KEY` | Guidance links on risk flags, nameplate lookup | Optional. |
| `GOOGLE_MAPS_API_KEY` | Roof data | Optional. A Maps Platform key with the Solar API and the Geocoding API switched on. |
| `ACCESS_CODE`, `ADMIN_ACCESS_CODE` | Shared sign-in codes | In production the server refuses every request when no sign-in is set up. |
| `ADMIN_PHONES`, `LOGIN_PHONE_ALLOWLIST` | Sign-in by SMS code | Numbers with country code, separated by commas. |
| `DEMO_MODE` | Switching sign-in off for a demo | `true` makes every visitor an admin who cannot change users, settings or integrations. Off unless set. The cost limits are not checked in demo mode. `DEMO_MESSAGES_PER_DAY` (30) limits messages. `DEMO_VISIT_REUSE_MINUTES` (10) is how long **Try a demo visit** opens the last demo visit again instead of starting a new run. |
| `LOGIN_HINT` | One line on the sign-in page | For example where a visitor finds the access code. Never the code itself. |
| `PUBLIC_BASE_URL` | Links in messages, webhook addresses | The deploy script sets it. |

Keys live only in `.env`, which git ignores, and in Secret Manager when deployed. Never commit a key.

## Partner setup

Without a key a feature answers with a clear error and the rest of the app keeps working. Vonage, Gradium, Tavily and the Google Solar API are called with plain `fetch`, so there is no SDK to keep up to date.

| Partner | What to do |
| --- | --- |
| **Gemini** | Create a key and set `GEMINI_API_KEY`. The defaults are `gemini-3.8-flash` (fast) and `gemini-4-neon` (strong). Set the `GEMINI_PRICE_*` values so the ops page can show cost. |
| **ClickHouse** | See [ClickHouse](#clickhouse) above. |
| **Vonage SMS** | Set the key, secret and sender. In the Vonage dashboard set the number's inbound webhook to `<address>/webhooks/vonage/inbound?token=<token>` and the delivery receipt webhook to `<address>/webhooks/vonage/status?token=<token>`. `scripts/deploy.sh` prints both addresses with the token. Without the token or a valid signature a webhook gets 401. On a trial account the homeowner's number must be on the account's test number list. |
| **Vonage WhatsApp** | For a demo use the Messages sandbox: join it with your phone, copy the sandbox number into `VONAGE_WHATSAPP_FROM`, and enter the same two webhook addresses on the sandbox page. A real WhatsApp Business number needs `VONAGE_MESSAGES_URL=https://api.nexmo.com/v1/messages` and an approved template for the first message. |
| **Vonage Verify** | Used for sign-in by SMS code. It works with the same key and secret once `ADMIN_PHONES` or `LOGIN_PHONE_ALLOWLIST` has a number. |
| **Gradium** | Set `GRADIUM_API_KEY`. Voice notes must be WAV or Ogg Opus. The web app records WAV on every phone. |
| **Tavily** | Set `TAVILY_API_KEY`. Open `GET /api/rule-sources` once after a deploy to look up and save the guidance link of each risk rule. |
| **Google Solar API** | Run the two commands below and put the key into `.env` as `GOOGLE_MAPS_API_KEY`. |

```bash
gcloud services enable solar.googleapis.com geocoding-backend.googleapis.com apikeys.googleapis.com --project "$GCP_PROJECT_ID"
gcloud services api-keys create --project "$GCP_PROJECT_ID" --display-name "site-visit-copilot roof data" \
  --api-target=service=solar.googleapis.com --api-target=service=geocoding-backend.googleapis.com
```

When the roof lookup finds nothing, `./scripts/check-roof-data.sh` asks Google with the key in `.env` and prints the answer, so it is clear whether the key, the Solar API or the spot is the problem. Google only knows a building whose centre is within about 50 m of the point asked for, so the server also asks 40 m around an address point before it gives up. The server log has one line per failed lookup (`roof_data_failed`) with Google's reason.

The address search for new visits uses a public [Photon](https://photon.komoot.io) server (OpenStreetMap data) and needs no key.

What each partner is used for, with links to the code, is in [docs/stack.md](docs/stack.md).

## Deploy to Cloud Run

The server and the built web app ship as one container (`Dockerfile`).

1. Create the ClickHouse tables (see above) and a Cloud Storage bucket for the photos.
2. Fill `.env`, including `GCP_PROJECT_ID`, `GCS_BUCKET` and at least one way to sign in.
3. Run `gcloud auth login`, then `./scripts/deploy.sh`.

The script puts every key into Secret Manager and mounts it into the service as a secret. Only settings that are not secret become plain environment variables. At the end it prints the HTTPS address and the two Vonage webhook addresses.

Cloud Run is set to keep the CPU on and one copy warm, because a pipeline run continues after the request that started it has returned.

For monitoring run `./scripts/setup-monitoring.sh you@example.com`. It creates log-based metrics, a dashboard, an uptime check and five email alerts. The runbook is [docs/runbook.md](docs/runbook.md).

## Tests and evals

| What | Command | Needs |
| --- | --- | --- |
| Unit tests: 490 tests in 38 files | `pnpm test` | nothing |
| Type check | `pnpm typecheck` | nothing |
| Tests of the eval scorer: 42 tests | `cd eval && node --test test/*.test.ts` | nothing |
| Check the test visits are well formed | `node eval/validate.ts` | nothing |
| Self-test of the scorer: the perfect answer must score 100 % | `node eval/run.ts --source oracle` | nothing |
| The floor: an empty answer | `node eval/run.ts --source empty` | nothing |
| **The real pipeline on all 20 test visits** | `node eval/run.ts --api http://localhost:8787` | a running server with `GEMINI_API_KEY` |
| 80 hard photos, one by one | `pnpm --filter @onsite/server photo-eval` | `GEMINI_API_KEY` |
| 36 scripted WhatsApp conversations | `pnpm --filter @onsite/server chat-eval` | `GEMINI_API_KEY` |

CI runs the type check, the unit tests and a build on every pull request (`.github/workflows/ci.yml`).

**Latest results**, 28 November 2026, with `gemini-4-neon` for photos and `gemini-3.8-flash` for the chat:

| Test set | Result |
| --- | --- |
| 20 full visits with planted traps | 2,314 of 2,353 checks right, 98.3 % |
| Risk flags in those visits | 117 of 119 checks |
| Photos in the right slot | 139 of 149, the weakest metric |
| 80 hard photos (blur, glare, finger, look-alikes) | 80 of 80 right, no invented detail |
| 36 WhatsApp conversations | 34 of 36 right |
| For comparison: an empty answer on the first 15 visits | 29 % |

These numbers come from one run each, on test visits our own team wrote, with generated photos. They are a regression set, not a benchmark. The method, the full results and the known failures are in [docs/evaluation.md](docs/evaluation.md).

## Repo layout

```text
packages/
  shared/                  the contracts every part builds against
    checklist.types.ts     Reonic's checklist format, unchanged
    schemas.ts             Zod: PhotoRecord, Fact, Answer, Flag, Output, progress events
    factKeys.ts            the fixed fact vocabulary
    api.ts, partnerApi.ts, integrationApi.ts, ...   request and reply shapes per route group
    fixtures/              the example checklist and one sample visit
  server/
    src/index.ts           every route
    src/config.ts          every setting, read from environment variables
    src/pipeline/          01-flatten ... 08-output, run.ts, status.ts, visibility.ts
    src/prompts/           one file per Gemini prompt
    src/partners/          gemini, clickhouse, storage, gradium, vonage, tavily
    src/outreach/          homeowner loop: WhatsApp chatbot, SMS fallback, pre-visit prep
    src/camera/            live camera hint
    src/voice/             voice notes and spoken hints
    src/measure/           measuring in a photo, roof data
    src/feasibility/       the on-site verdict, code only
    src/integrations/      the API for a CRM, webhooks, OpenAPI file
    src/auth.ts, users.ts, settings.ts, visits/access.ts   sign-in, roles, admin settings, who sees a visit
    db/schema.sql          the ClickHouse tables
  web/
    src/pages/             VisitList, Checklist, Camera, LeaveCheck, HomeownerUpload, Admin, Ops, EvalDashboard
    src/components/        ItemCard, EvidenceList, GuideDock, MeasureTool, FeasibilityPanel, ...
    src/camera/            overlay, brightness, blur, torch
    src/offline/           the queue that keeps work on the phone without signal
eval/                      20 test visits, 80 hard photos, the scorer and the reports
ops/monitoring/            dashboard and alert definitions
scripts/                   deploy.sh, setup-monitoring.sh, check-roof-data.sh
docs/                      everything for the jury
```

## Documentation

| Document | What is in it |
| --- | --- |
| [docs/README.md](docs/README.md) | Index, and a suggested reading order for the jury |
| [docs/architecture.md](docs/architecture.md) | The full design: system, pipeline, camera, homeowner loop, cost |
| [docs/scalability.md](docs/scalability.md) | Why it scales, what is in place for production, and what is built but not switched on |
| [docs/pipeline.md](docs/pipeline.md) | The eight steps one by one, every prompt, and how model replies are checked |
| [docs/stack.md](docs/stack.md) | Every partner API, framework, library and tool, and where it is used |
| [docs/api.md](docs/api.md) | The internal REST API, the inbound webhooks, sign-in and limits |
| [docs/integration-api.md](docs/integration-api.md) | The API for a CRM, with OpenAPI file and outgoing webhooks |
| [docs/data-model.md](docs/data-model.md) | The contracts and the ClickHouse tables |
| [docs/evaluation.md](docs/evaluation.md) | Eval method, results and known failures |
| [docs/aikido-report.md](docs/aikido-report.md) | The Aikido result: 0 open issues, with the audit report |
| [docs/security-scan.md](docs/security-scan.md) | The Aikido scan and what was done about each finding |
| [docs/open-source-audit.md](docs/open-source-audit.md) | The check of the git history for secrets before the repo went public |
| [docs/runbook.md](docs/runbook.md) | Monitoring, logs and alerts |
| [docs/limitations.md](docs/limitations.md) | What is not done, and what a real rollout still needs |
| [eval/README.md](eval/README.md), [eval/EDGE_CASES.md](eval/EDGE_CASES.md) | The test visits and every planted case |

## Known limitations

The short list. The full one, with the effort each gap needs, is in [docs/limitations.md](docs/limitations.md).

- The test photos are generated, not taken in real houses, and every eval was run once.
- A pipeline run lives inside the server process. A deploy or a crash stops it, and it has to be started again by hand.
- The rate limit is kept per server copy. "One run per visit" and "a link works once" hold across copies, through a claim in the bucket (`packages/server/src/partners/locks.ts`).
- Photos, transcripts and phone numbers are stored without a retention period or a way to delete a visit.
- The app's own texts are in English. The chatbot answers in the homeowner's language, tested with German and Turkish.
- The two risk thresholds (main fuse, passage width) are provisional and need a Reonic expert to confirm them.
- The live address stops working when the hackathon Google account is closed.

## License

The code is under the [MIT License](LICENSE). The checklist format, the example checklist, the example photos and the example transcripts come from Reonic and are not covered by it. See [NOTICE.md](NOTICE.md).
