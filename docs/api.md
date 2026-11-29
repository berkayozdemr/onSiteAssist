# Internal REST API

The API the web app uses. It is one Hono server (`packages/server/src/index.ts`). Every request and reply shape is a Zod schema in `packages/shared`, named in the tables below, so the schema file is the exact reference for the fields.

A CRM does not use this API. It has its own, versioned one: see [integration-api.md](integration-api.md).

## Basics

| | |
| --- | --- |
| Base address | The server itself, for example `http://localhost:8787` |
| Format | JSON in and out, UTF-8. File uploads are `multipart/form-data` |
| Errors | `{ "error": "<fixed word>", "message": "<a sentence for a person>" }` with a fitting status. Every reply carries `X-Request-Id`, and the same id is in the logs |
| Ids | Opaque strings with a readable prefix: `v_` visit, `p_` photo, `f_` fact, `r_` run |
| Times | ISO 8601 in UTC |
| Health | `GET /api/health` answers `{ ok, partners, clickhouseReachable }`. `partners` says which partners have a key. No sign-in needed |

## Signing in

In production the server refuses every request when no way to sign in is set up, so a forgotten setting cannot leave it open. Locally, with nothing set, the app is open and everybody is an admin.

`DEMO_MODE=true` switches sign-in off on purpose, for a demo with test data. Every visitor is an admin, `GET /api/auth/session` carries `demo: true`, and every write under `/api/admin/*` answers 403 `demo_mode`. Messages to homeowners are limited to `DEMO_MESSAGES_PER_DAY` (30) over all visitors, then the answer is 429. The switch is off unless it is set.

In demo mode `POST /api/demo-visit` (no body) makes a visit from the bundled test data, nine photos and a transcript, starts a full run and answers with the visit summary: 201 for a new visit, 200 when a demo visit from the last `DEMO_VISIT_REUSE_MINUTES` (10) is handed out again. The cost limits are not checked in demo mode. Outside demo mode it answers 404.

| Route | Body | Does |
| --- | --- | --- |
| `GET /api/auth/session` | | Says whether a sign-in is needed, which ways are on, and who is signed in with which role. While nobody is signed in it also carries `loginHint`, the line the operator set with `LOGIN_HINT` |
| `POST /api/auth/login` | `{ code }` | Signs in with the shared access code (`ACCESS_CODE` as an installer, `ADMIN_ACCESS_CODE` as an admin) |
| `POST /api/auth/sms/request` | `{ phone }` | Sends a six-digit code by SMS through Vonage Verify. The reply is the same whether or not the number is known, so the route does not reveal who is a user |
| `POST /api/auth/sms/check` | `{ challenge, code }` | Checks the code and signs in |
| `POST /api/auth/logout` | | Signs out |

Signing in sets a signed, HTTP-only cookie that is good for seven days. The server keeps no session list. The role is not in the cookie: it is looked up on every request, so a removed user is out and a changed role counts within half a minute.

Routes that need no sign-in, each with its own protection:

| Routes | Protected by |
| --- | --- |
| `/api/health`, `/api/auth/*` | Nothing to protect, rate limited |
| `/api/h/:token/*` | The random token in the homeowner's link, which expires |
| `/api/integration/v1/*` | An API key per integration |
| `/webhooks/vonage/*` | Vonage's signature, or the token in the address (`?token=`). Neither: 401 |

### Roles

| Role | Sees |
| --- | --- |
| `admin` | Everything |
| `installer`, `consultant` | Their own visits: the ones assigned to them and the ones they made. `/api/ops/*`, `/api/eval/*` and `/api/admin/*` answer 403 |

A visit that is not yours answers 404 on every route under it, and so do its photos (`packages/server/src/visits/access.ts`).

## Visits

Shapes in `packages/shared/api.ts`.

| Route | In | Out |
| --- | --- | --- |
| `POST /api/visits` | `CreateVisitBody`: optional `name`, `homeownerPhone`, `address`, `checklist` (a template in Reonic's format), or `sample: true` for the built-in sample visit | `VisitSummary` |
| `GET /api/visits` | | `VisitSummary[]` |
| `GET /api/visits/:id` | | `VisitDetail`: the checklist template, the filled output, photos, transcript segments, homeowner requests, measurements and the feasibility verdict |
| `GET /api/address/search?q=` | | `AddressSearchReply`: matching addresses in Germany, Austria and Switzerland |
| `POST /api/visits/:id/photos` | Multipart, field `photos`, many files | `UploadPhotosResult`: the stored photos and the rejected files with the reason |
| `POST /api/visits/:id/transcript` | `Transcript` in Reonic's format (`meetingName`, `segments` with `timeSeconds`, `speaker`, `text`) | `UploadTranscriptResult` |
| `GET /api/photos/:photoId` | Optional `?w=<pixels>` for a thumbnail | The image |

## Pipeline

| Route | In | Out |
| --- | --- | --- |
| `POST /api/visits/:id/run` | | `StartRunResult` (`visitId`, `runId`) with status 202. Returns at once, the run continues on the server. 409 `run_in_progress` while a run for the visit is in progress, 409 `budget_reached` when a cost limit is hit (never in demo mode) |
| `GET /api/visits/:id/events` | | Server-Sent Events. One `ProgressEvent` per message, with the event's sequence number as its id, so a phone that reconnects continues where it stopped |
| `GET /api/visits/:id/export` | | `Output`: the filled checklist plus flags. See [data-model.md](data-model.md#the-output-json) |

Progress events are `run_started`, `step_started`, `step_progress`, `step_completed`, and `run_completed` or `run_failed`. They are stored as rows, so the stream works whichever server copy the phone is connected to.

## Fixing on site

| Route | In | Out |
| --- | --- | --- |
| `PATCH /api/visits/:id/items/:itemId` | `HumanEdit`: `{ type: "Radio", partId }`, `{ type: "Checkbox", partIds }` or `{ type: "Freetext", text }`. Also used to confirm one side of a conflict | `ItemUpdate`: the item as it is now, and the id of the partial run that re-checks flags and show and hide rules |
| `POST /api/visits/:id/items/:itemId/parts/:partId/photos` | Multipart, one photo for a photo slot (from the guided camera) | `SlotPhotoUploadResult`. Starts a partial run |
| `DELETE /api/visits/:id/items/:itemId/parts/:partId/photos/:photoId` | | `ItemUpdate` |
| `POST /api/visits/:id/voice-notes` | Multipart, field `audio` (WAV or Ogg Opus, at most 10 MB and 120 seconds), optional field `itemId`. 429 when the person has a note running or has used the 120 notes of the hour | `VoiceNoteReply`: the text Gradium heard and what was done with it |
| `POST /api/camera/hint` | Multipart, one small frame and the slot | `CameraHint`: "ok" or one hint from a fixed list |
| `GET /api/camera/speech?hint=<code>` | A hint code, or `text` | The hint as speech (WAV), from Gradium |
| `POST /api/visits/:id/finish` | `FinishVisitBody` | `VisitClosure`. 409 with `FinishRefused` and the list of gaps while must-haves are open and no reason is given |
| `POST /api/visits/:id/reopen` | | `VisitClosure` |

## Measuring

Shapes in `packages/shared/measure.ts`.

| Route | In | Out |
| --- | --- | --- |
| `POST /api/visits/:id/photos/:photoId/measure` | `MeasureProposalBody` | `MeasureProposal`: where Gemini sees the reference object and the distance. Nothing is saved |
| `POST /api/visits/:id/measurements` | `SaveMeasurementBody`: a distance marked in a photo, or a typed value | `SaveMeasurementResult`. The measurement is stored as a fact and a partial run starts |
| `POST /api/visits/:id/roof-data` | `RoofLookupBody`: a position or an address, and `save: true` to keep the result | `RoofLookupResult`: roof area, usable area, module count, and pitch and direction per roof face |

## Homeowner loop

Shapes in `packages/shared/partnerApi.ts`.

| Route | In | Out |
| --- | --- | --- |
| `POST /api/visits/:id/outreach` | `OutreachBody`. `{ itemId, partId? }` drafts the message and sends nothing. `{ requestId, send: true, message? }` sends a draft, with the consultant's edited text when given, to the visit's homeowner number or to `phone` when given. `{ requestId, open: true }` sends nothing and opens the homeowner's link, so it can be shown as a QR code | `OutreachReply` |
| `POST /api/visits/:id/previsit` | `PrevisitBody` | `PrevisitReply`. Starts the pre-visit prep: the bot asks the homeowner a few questions before the visit |
| `GET /api/h/:token` | | `HomeownerRequestView`: all the homeowner's page needs. It never shows other data of the visit |
| `POST /api/h/:token/photo` | Multipart, field `photo` | `HomeownerAnswerReply`: `ok`, and `guidance` when the photo does not show what was asked for. The link stays open for another try |
| `POST /api/h/:token/answer` | `{ text }` | `HomeownerAnswerReply` |
| `POST /api/h/:token/hint` | Multipart, field `frame` | `CameraHint`, for the homeowner's guided camera |

## Web lookups

| Route | Out |
| --- | --- |
| `GET /api/rule-sources` | `RuleSourcesReply`: the guidance link of each risk rule. The first call after a deploy looks them up with Tavily and saves them |
| `POST /api/visits/:id/nameplate-check` | `NameplateCheck`: what a web search says about the heating model read from the nameplate |

## Admin, ops and evals

Admins only.

| Route | In | Out |
| --- | --- | --- |
| `GET /api/admin/users` | | `UsersReply` |
| `PUT /api/admin/users` | `SaveUserBody`: phone, name, role | `UsersReply` |
| `DELETE /api/admin/users/:phone` | | |
| `GET /api/admin/settings` | | `AdminSettings`: every setting with its value, its default and the last changes |
| `PUT /api/admin/settings` | `SaveSettingsBody` | `AdminSettings`, or `SettingsRefused` with the fields that are not valid |
| `GET /api/app-settings` | | `ClientSettings`: the few settings the web app needs. For every signed-in user |
| `GET`, `POST /api/admin/integrations` | `SaveIntegrationBody` | `IntegrationsReply`, `IntegrationCreated` (the API key, shown once) |
| `PUT`, `DELETE /api/admin/integrations/:id` | `SaveIntegrationBody` | |
| `POST /api/admin/integrations/:id/rotate-key` | | A new key. The old one stops working |
| `GET /api/ops/summary` | `?hours=` | `OpsSummary`: runs, failure rate, step timings, recent runs, tokens and cost per visit and per model |
| `GET /api/eval/summary` | | `EvalSummary`: the numbers of the accuracy page |

## Inbound webhooks

| Route | From | Does |
| --- | --- | --- |
| `GET` or `POST /webhooks/vonage/inbound` | Vonage, for an SMS or a WhatsApp message from a homeowner | Finds the open request by the sender's number, hands the message to the chatbot, stores text as transcript sentences and photos as photos, and starts a partial run |
| `GET` or `POST /webhooks/vonage/status` | Vonage, delivery receipt | Updates the state of the request. A WhatsApp message that cannot be delivered is sent again as an SMS |

Both accept a query string, a form body and a JSON body, because Vonage can be set to any of the three. A webhook is only taken with a valid signature (`VONAGE_SIGNATURE_SECRET`) or with the token in its address, which `scripts/deploy.sh` prints. Every message id is handled once, so a webhook sent again changes nothing.

Outgoing webhooks to a CRM are described in [integration-api.md](integration-api.md#webhooks).

## Limits

Applied before a request reaches its route (`packages/server/src/httpGuards.ts`).

**Body size**, checked before the body is read:

| Kind | Limit |
| --- | --- |
| JSON | 2 MB |
| Photo and audio uploads | 32 MB per request |
| Camera hint frames | 1 MB |
| Webhooks | 64 kB |

**Rate limit**, per client and minute. Over the limit the answer is 429 with `Retry-After`.

| Routes | Per minute |
| --- | --- |
| Asking for a sign-in code by SMS | 3 |
| Checking a code | 10 |
| Sending a message to a homeowner | 10 |
| Starting a run, a voice note, a transcript, a nameplate check | 20 |
| Creating a visit | 20 |
| The homeowner's page | 30, and 60 for its camera hints |
| Address search | 90 |
| Camera hints | 180 |
| Other writes | 240 |
| Vonage webhooks | 300 |
| Integration API | 600 |
| Other reads | 1200 |

The rate limit is counted in memory per server copy. See [limitations.md](limitations.md).

**Headers** on every reply: no content sniffing, no framing by other sites, HTTPS only, no referrer.
