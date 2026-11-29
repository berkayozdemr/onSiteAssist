# APIs, frameworks and tools

Everything Site Visit Copilot is built with, what each part is used for, and where it is in the code. Versions are the ones installed from `pnpm-lock.yaml` on 28 November 2026.

## Partner services

The server is the only part that talks to a partner. The phone never sees a key.

| Partner | Used for | How it is called | Code |
| --- | --- | --- | --- |
| **Google Gemini** | Reading each photo, matching photos to photo slots, understanding the transcript, filling items, live camera hints, proposing measurement lines in a photo, the homeowner chatbot, turning spoken or written answers into facts, generating test images | Google Gen AI SDK (`@google/genai`), structured JSON replies checked against Zod schemas | `packages/server/src/partners/gemini.ts`, prompts in `packages/server/src/prompts/` |
| **ClickHouse Cloud** | All storage: visits, photos, transcript segments, facts, versioned answers, flags, progress events, users, settings, integrations, one row per Gemini call for cost, and the eval results | Official client (`@clickhouse/client`) over HTTPS, values passed as bound parameters | `packages/server/src/partners/clickhouse.ts`, `packages/server/db/schema.sql` |
| **Vonage SMS API** | The fallback message to the homeowner, and inbound replies | Plain `fetch` to `rest.nexmo.com/sms/json`, inbound and status webhooks | `packages/server/src/partners/vonage.ts` |
| **Vonage Messages API** | The WhatsApp chatbot: text out, text, photos and voice messages in | Plain `fetch`, sandbox or a WhatsApp Business number | `packages/server/src/partners/vonageMessages.ts`, `packages/server/src/outreach/` |
| **Vonage Verify v2** | Sign-in with a six-digit code by SMS | Plain `fetch` to `api.nexmo.com/v2/verify` | `packages/server/src/partners/vonageVerify.ts`, `packages/server/src/auth.ts` |
| **Gradium** | Speech to text for the consultant's voice notes and the homeowner's voice messages. Text to speech for spoken camera hints | Plain `fetch` to Gradium's REST endpoints | `packages/server/src/partners/gradium.ts`, `packages/server/src/voice/` |
| **Tavily** | A guidance link for each risk rule, looked up once and cached. Nameplate lookup: searching the heating model read from a photo to confirm the fuel type | Plain `fetch` to `api.tavily.com/search` | `packages/server/src/partners/tavily.ts`, `packages/server/src/weblookup/` |
| **Aikido** | Security scan of code, dependencies, secrets and the CI workflow | Connected to the GitHub repository | Results in [security-scan.md](security-scan.md) |

Which model does what:

| Setting | Default | Used for |
| --- | --- | --- |
| `GEMINI_MODEL_STRONG` | `gemini-4-neon` | The transcript (step 4), filling items (step 5), measurement proposals, and photos while `GEMINI_PHOTO_TIER=strong` |
| `GEMINI_MODEL_FAST` | `gemini-3.8-flash` | Camera hints, the chatbot, short text to facts, spoken answers, and photos while `GEMINI_PHOTO_TIER=fast` |
| `GEMINI_MODEL_IMAGE` | `gemini-3-pro-image` | Only `eval/generate-images.ts`, to make test photos. Never used by the app |

## Other external services

| Service | Used for | Code |
| --- | --- | --- |
| **Google Cloud Run** | Runs the one container (server plus built web app) | `Dockerfile`, `scripts/deploy.sh` |
| **Google Cloud Storage** | Photo files when deployed (`@google-cloud/storage`). Locally photos are files under `.data/photos` | `packages/server/src/partners/storage.ts` |
| **Google Secret Manager** | Every key, mounted into the service as a secret | `scripts/deploy.sh` |
| **Google Cloud Logging and Monitoring** | Structured logs, log-based metrics, dashboard, uptime check, alerts | `packages/server/src/log.ts`, `scripts/setup-monitoring.sh`, `ops/monitoring/` |
| **Google Solar API** | Roof area, pitch, direction and module count for a building | `packages/server/src/measure/roofData.ts` |
| **Google Geocoding API** | Finding the building when the consultant types an address in the roof lookup | `packages/server/src/measure/roofData.ts` |
| **Photon** (komoot, OpenStreetMap data) | Address search for new visits in Germany, Austria and Switzerland. Needs no key | `packages/server/src/address/search.ts` |
| **GitHub Actions** | Type check, tests and a build on every pull request | `.github/workflows/ci.yml` |

## Server

| Library | Version | License | Used for |
| --- | --- | --- | --- |
| [Node.js](https://nodejs.org) | 22 | MIT | Runtime |
| [TypeScript](https://www.typescriptlang.org) | 5.9 | Apache-2.0 | Language for all three packages, strict mode |
| [Hono](https://hono.dev) with `@hono/node-server` | 4.13, 2.1 | MIT | HTTP routes, body limits, Server-Sent Events for live progress, serving the built web app |
| [Zod](https://zod.dev) | 4.6 | MIT | Every contract: request bodies, model replies, the output JSON. Shared by server and web app |
| [@google/genai](https://www.npmjs.com/package/@google/genai) | 3.6 | Apache-2.0 | Gemini |
| [@clickhouse/client](https://www.npmjs.com/package/@clickhouse/client) | 1.25 | Apache-2.0 | ClickHouse |
| [@google-cloud/storage](https://www.npmjs.com/package/@google-cloud/storage) | 9.0 | Apache-2.0 | Photo bucket |
| [sharp](https://sharp.pixelplumbing.com) | 0.35 | Apache-2.0 | Shrinking photos before they go to the model, and the local checks for blur, darkness and near-duplicates |
| [tsx](https://tsx.is), [tsup](https://tsup.egoist.dev) | 4.23, 9.0 | MIT | Running the server with reload, bundling it for the container |

Sign-in cookies, webhook signatures, API key hashes and rate limits use Node's own `crypto` and plain code. There is no auth library and no ORM.

## Web app

| Library | Version | License | Used for |
| --- | --- | --- | --- |
| [React](https://react.dev) and React DOM | 19.3 | MIT | The app |
| [React Router](https://reactrouter.com) | 7.18 | MIT | Switching pages in the browser |
| [Vite](https://vite.dev) with `@vitejs/plugin-react` | 8.4 | MIT | Dev server and build |
| [Tailwind CSS](https://tailwindcss.com) | 4.3 | MIT | Styling |
| [vite-plugin-pwa](https://vite-pwa-org.netlify.app) | 2.0 | MIT | Makes the app installable and keeps it on the phone for use without signal |
| [Geist](https://vercel.com/font) (`@fontsource-variable/geist`) | 5.3 | OFL-1.1 | The font, shipped with the app |
| [qrcode-generator](https://www.npmjs.com/package/qrcode-generator) | 2.0 | MIT | The QR code of the homeowner's link, drawn in the browser |

Browser features the app uses directly, without a library: the camera (`getUserMedia`, torch), IndexedDB for the offline queue, Web Audio for recording voice notes as WAV, and geolocation for the roof lookup.

## Tests and evals

| Tool | Used for |
| --- | --- |
| [Vitest](https://vitest.dev) 4.1 (MIT) | 490 unit tests across server, web app and shared contracts |
| Node's built-in test runner | 42 tests of the eval scorer. The eval folder has no dependencies at all and runs TypeScript directly on Node 22.18 or newer |
| `eval/run.ts` | The eval runner: scores the pipeline's output against the answer key of each test visit |
| Python 3 with Pillow | Only `eval/authoring/build_visits.py`, a tool that builds the test visits from their specs. Not needed to run anything |

## Development tools

| Tool | Used for |
| --- | --- |
| [pnpm](https://pnpm.io) 10 workspaces | Three packages: `@onsite/shared`, `@onsite/server`, `@onsite/web` |
| Docker | One multi-stage image, `node:22-slim` |
| gcloud CLI | Deploy and monitoring scripts |
| Claude Code | Used to write code and docs during the hackathon |

## Our own APIs

| API | For | Documentation |
| --- | --- | --- |
| Internal REST API | The web app | [api.md](api.md) |
| Integration API v1 | A CRM | [integration-api.md](integration-api.md), OpenAPI 3.1 at `/api/integration/v1/openapi.json` |
| Outgoing webhooks | A CRM | [integration-api.md](integration-api.md#webhooks) |
| Inbound webhooks | Vonage | [api.md](api.md#inbound-webhooks) |
