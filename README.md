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
    src/outreach/          homeowner SMS loop, and text replies turned into facts
    src/voice/             consultant voice notes and spoken camera hints
    src/weblookup/         guidance link per risk rule, nameplate lookup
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
| `Fact` | One small claim (`key = value`) with exactly one source: a photo, a transcript segment with an exact quote, or a web page. | Steps 2 and 4 |
| `FACT_KEYS` | The only keys a fact may use, with the kind and allowed values of each. | `factKeys.ts` |
| `FlatChecklist` | Flat items and photo slots, with the show/hide rule chain per item. | Step 1 |
| `Answer` | One versioned answer per item, or per photo slot for Image items. Points at facts by id. | Steps 5 and 6, human edits |
| `Flag` | One risk flag with level, text and evidence. | Step 7 |
| `Output` | The filled checklist plus flags. This is what `GET /api/visits/:id/export` returns. | Step 8 |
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

## Deploy

The server and the built web app ship as one container on Google Cloud Run (`Dockerfile`).

1. Create the tables: run `packages/server/db/schema.sql` in the ClickHouse Cloud SQL console.
2. Fill `.env`, including `GCP_PROJECT_ID`.
3. `gcloud auth login` with the hackathon account, then `./scripts/deploy.sh`.

Live during the hackathon: https://site-visit-copilot-xb7tutvdia-ey.a.run.app (health: `/api/health`).

The script prints the HTTPS address and the two Vonage webhook addresses. Cloud Run is set to keep the CPU on and one copy warm, because a pipeline run continues after the request that started it has returned.

## Partner setup

| Partner | What to set | Notes |
| --- | --- | --- |
| Vonage | `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_FROM` | In the Vonage dashboard, set the number's inbound SMS webhook to `<address>/webhooks/vonage/inbound` and the delivery receipt webhook to `<address>/webhooks/vonage/status`. GET, POST form and POST JSON all work. On a trial account the homeowner's number must be on the account's test number list. |
| Gradium | `GRADIUM_API_KEY` | Voice notes must be WAV or Ogg Opus. The web helper `packages/web/src/voice/recordWav.ts` records WAV on every phone. |
| Tavily | `TAVILY_API_KEY` | Optional. Open `GET /api/rule-sources` once after a deploy to look up and save the guidance link of each risk rule. |

Vonage, Gradium and Tavily are called with plain `fetch`, so there is no SDK to keep up to date. Without a key the feature answers with a clear error and the rest of the app keeps working.

## Keys

Keys live only in `.env` (git-ignored) and in the Cloud Run service's environment. Never commit a key, and never paste one into a chat, an issue or a doc. The web app never sees a key because the phone only talks to our server.

## Known limitations

- No login. Anyone with the address can open the app.
- English only, one consultant per visit.
- The live address stops working when the hackathon Google account is deleted.
