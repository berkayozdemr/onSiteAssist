# Security scan

Aikido scanned `berkayozdemr/onSiteAssist` on 28 Nov 2026 (code, dependencies, secrets and the GitHub workflow). It
reported 6 grouped findings with 17 places in the code. No secrets were found in the repository. This page says what each
finding is, whether it is real, and what was done.

| # | Finding | Aikido severity | Verdict | What was done |
|---|---|---|---|---|
| 1 | Third-party GitHub Actions should be pinned (`ci.yml`) | High | Real | Fixed. All three actions are pinned to a commit. |
| 2 | `actions/checkout` keeps Git credentials (`ci.yml`) | Low | Real | Fixed. `persist-credentials: false`. |
| 3 | Possible SQL injection by string concatenation (3 places) | High | Not real | Nothing to change. Aikido's own review also marks all three as false positives. |
| 4 | Possible file inclusion by reading a file, TypeScript (10 places) | High | Not real | Nothing to change. Aikido's own review also marks all ten as false positives. |
| 5 | Possible file inclusion by reading a file, Python (`eval/authoring/build_visits.py`) | Medium | Not real | Nothing to change. |
| 6 | `react-router` 7.18.7, uncaught exception (AIKIDO-2026-887720) | Low | Does not reach us | Left open. See below. |

## The two that were real

**1. Actions pinned to a tag.** `uses: pnpm/action-setup@v4` runs whatever the `v4` tag points to today. If that
repository were taken over, the tag could be moved to code that reads our build. The workflow now names the exact commit
of each action, with the release in a comment. Our CI has no secrets and a read-only token, so the risk was small, but the
fix is free. To update an action later, change the commit and the comment together.

**2. Checkout keeps the token.** By default `actions/checkout` leaves the workflow's token in `.git/config`, where every
later step can read it. Our steps never push, so the token is no longer kept.

## Why the others are not real

**3. SQL injection.** The scanner flags any query built with a template string.
- `eval/src/clickhouse.ts` lines 79 and 80 put `config.database` into an `INSERT`. That value comes from our own
  environment, not from a request. The rows themselves go in the request body as JSON, not into the SQL text.
- `packages/server/src/partners/clickhouse.ts` line 222 puts a column name into a `WHERE`. The name is picked in code
  from a fixed list. The value a caller sends is passed as a bound parameter (`{value:String}`).

**4. File reads in TypeScript.** The scanner flags every `readFile` and `writeFile` whose path is a variable.
- `packages/server/src/partners/storage.ts` is the only one a request can reach. When writing, the path is built from our
  own ids with everything except letters, digits, `_` and `-` replaced. When reading, the resolved path must lie inside
  the photo folder or the call is refused. In production photos are in a bucket and this code does not run.
- `packages/server/src/visits/sample.ts` reads sample photos whose names are a fixed list in the code.
- The other seven are in `eval/` and `packages/server/scripts/`. These are tools a developer runs by hand on their own
  files. They are not part of the server.

**5. File reads in Python.** `eval/authoring/build_visits.py` builds the eval fixtures. A developer runs it by hand and
it reads files from the repository. It is not deployed.

## Left open

**6. react-router.** The flaw is in `createRequestHandler`, the part of react-router that answers requests on a server.
A badly encoded address makes it throw. We use react-router only in the browser, to switch pages; our server is Hono and
never loads it. So nothing an attacker sends can reach that code. The fix is in 8.5.1 only, and there is no fixed 7.x
release, so closing the finding means a major upgrade of the router. That is worth doing as normal maintenance, in its
own change with a full click-through of the app, not as a security fix.

## Second scan: Aikido's AI code analysis

Later the same day Aikido's AI analysis listed 10 more groups of findings. It read the code as it was at about
18:50 UTC, before the sign-in was merged, so every finding that starts with "Unauthenticated" describes a state that
no longer exists. Each one was checked against the code as it is now.

| Finding | Aikido severity | Verdict | What was done |
|---|---|---|---|
| Missing authentication for critical function (`index.ts`, 2 places) | Critical | Fixed before the scan was read, then hardened | Every `/api` route needs a sign-in since the access code and the SMS sign-in were merged. One real gap was left: with no sign-in configured the server ran open. In production it now refuses every request instead (503) until `ACCESS_CODE` or the SMS sign-in is set. `ALLOW_OPEN_ACCESS=true` is the only way to run open. |
| Missing rate limiting: forwarding headers bypass the per-client limit (`httpGuards.ts`) | Medium | Real | Fixed. The limit was keyed on the first entry of `X-Forwarded-For`, which the caller writes. Thirteen wrong sign-ins in a row with a changed header were all let through on the live service, where the limit is ten. It is now keyed on the last entry, which Cloud Run adds. |
| Uncontrolled resource consumption: Content-Type raises the body limit to 32 MB (`httpGuards.ts`) | Medium | Real | Fixed. A multipart Content-Type lifted the limit on any route, the webhooks included. Now only the four upload routes take a large body. |
| Uncontrolled resource consumption: slot photo stored before the visit is checked (`camera/routes.ts`) | Medium | Real | Fixed. The visit is looked up before the body is read. |
| Uncontrolled resource consumption: photo uploads, image decoding, voice notes, SSE (4 places) | High / Medium | Closed by the sign-in | These said "unauthenticated". All four routes need a sign-in now, and have a size limit per file and a rate limit per client. A signed-in consultant can still fill storage; a quota per visit would be the next step. |
| Improper access control: callers can change and run any visit (`photos/routes.ts`) | Medium | Closed | Strangers are kept out by the sign-in. A signed-in installer or consultant now reaches only the visits assigned to them or made by them, on every route under a visit and for its photos; anybody else gets 404. Admins see all (`visits/access.ts`). Visits from before the creator was stored stay open to everybody signed in. |
| Webhook authentication bypass: verifier accepts unsigned webhooks without a secret (`vonage.ts`) | Medium | Real, open | Vonage only signs webhooks after its support switches that on for the account, so the secret does not exist yet. With `VONAGE_SIGNATURE_SECRET` set the check is enforced. Until then the server logs a warning at startup. A forged inbound message can add a text to an open homeowner request; it cannot read data. |
| Webhook authentication bypass: replay of signed inbound events (`outreach/index.ts`) | Medium | Open | Follows from the one above. Needs a store of seen message ids. |
| Business logic bypass: one-time homeowner link used twice by concurrent requests (3 places, `outreach/index.ts`) | Medium | Real, open | Two requests at the same instant can both pass the "not used yet" check, because ClickHouse has no transactions. The result is a second photo on the same request, from somebody who already holds the link. Closing it needs a store with atomic writes. |
| Business logic bypass: run lock per server copy (`visits/routes.ts`) | Medium | Real, open | Known and listed under "Left": the lock is in memory, so two server copies could run the same visit twice. Costs one extra run. Needs a shared lock. |
| Business logic bypass: concurrent transcript writes (`transcript/route.ts`) | Medium | Open | Same cause. The later write wins, and the consultant sees which one. |
| Business logic bypass: guided slot uploads and attachment types (`pipeline/run.ts`) | Medium | Not real | A slot photo goes through the same check as every upload: it must decode as an image and stay under the size limit. |
| Improper input validation: transcript text reaches the prompts (2 places) | Medium | Accepted | This is prompt injection: a sentence in a transcript could try to steer the model. The model's reply must fit a fixed schema, every value shows its evidence and confidence, and a consultant confirms the checklist. The model has no tools and cannot act. |
| Log injection (`eval/src/report.ts`) | Low | Not real | The eval report is a file a developer writes on their own machine from their own data. |
| GitHub organization should enforce an IP allow list | Medium | Does not apply | An IP allow list is a GitHub Enterprise feature. This repository is on a personal account. |
| `react-router` 7.18.7 | Low | Does not reach us | Unchanged, see finding 6 above. |

## Third pass: the findings that were left

Six groups were still open after the second pass. Each one now has a fix in code, with tests in
`packages/server/src/hardening.test.ts`.

| Finding | What was done |
|---|---|
| Webhook authentication bypass: the verifier accepted unsigned webhooks (`partners/vonage.ts`) | A Vonage webhook is only taken when it proves where it comes from: a valid signature, or the token in the address Vonage was given (`?token=`, worked out from the API secret, printed by `scripts/deploy.sh`). Anything else gets 401. No setting opens this in production. A signed WhatsApp webhook must be HS256, issued in the last 15 minutes, and carry the hash of exactly its body. |
| Webhook authentication bypass: replay of inbound events (`outreach/index.ts`) | Every inbound message id is claimed once, for good, in a store all server copies share (`partners/locks.ts`). The same SMS or WhatsApp message delivered again is left out. |
| Business logic bypass: one-time homeowner link, duplicate outreach (3 places, `outreach/index.ts`) | Everything that reads a homeowner's request and then changes it runs alone for that homeowner (`outreach/serial.ts`) and reads the request again inside the lock. Two uploads through one link: the second gets 410. Two taps on Send: one message. |
| Business logic bypass: run lock per server copy (`visits/routes.ts`) | A run claims `run/<visit>` in the shared store before it starts and gives it back when it ends. Two "run" requests at once, on one copy or on two, start one run. A copy that dies frees the visit after 20 minutes. |
| Business logic bypass: concurrent transcript writes (`transcript/route.ts`) | "No transcript yet" and the write are one step under a lock per visit. Voice notes and SMS replies take the same lock for their segment number. |
| Business logic bypass: guided slot uploads and attachment types (`pipeline/run.ts`) | A slot the checklist keeps for PDFs or videos takes no photo: not from the guided camera (422), not from the homeowner, and not in the run. |
| Uncontrolled resource consumption: voice notes (`voice/voiceNote.ts`) | Before the audio is read: the visit and the item exist, the upload is at most 10 MB, and the visit has fewer than 150 notes. One note per visit is worked on at a time. |
| Uncontrolled resource consumption: slot photos (`camera/routes.ts`) | Before the body is read: the visit exists, the slot is a photo slot of its checklist, the upload is not oversized, and the visit has fewer than 400 photos. |
| Improper input validation: transcript facts trusted without support (`pipeline/04-transcript.ts`) | Text people said is fenced in the prompt and cleaned of anything that could pose as a prompt line (`prompts/untrusted.ts`). Code takes no fact from text that talks to the model, and a number that its quote does not state is kept unsure, so a person confirms it. |
| Improper input validation: homeowner facts as evidence for unrelated items (`prompts/05-fill-items.ts`) | An answer that rests only on a message the homeowner sent from outside the visit never fills an item by itself. Its confidence is capped below the threshold, so a consultant confirms it. The item the homeowner was asked about is still answered directly. |
| Log injection (`eval/src/report.ts`) | Every value that goes to the terminal or into the report is made one plain line first: no control characters, no line breaks, no Markdown. |
| `react-router` 7.18.7 | Upgraded to `react-router` 8.5.3, which has the fix. The app was clicked through after the upgrade. |

One thing has to be done by hand after this is deployed: the two webhook addresses in the Vonage dashboard need the
token (see README, "Vonage"). Until then inbound SMS and WhatsApp messages are answered with 401.

## Fourth pass: what the retests still found

Aikido's retest closed nine findings after the third pass and kept four open, each with a reason. These are the fixes.

| Retest said | Fix |
| --- | --- |
| Voice notes: no limit on how long the recording plays or how large the transcription is, and no budget per account | The playing time is read from the file before anything is paid for (`voice/audioLength.ts`): WAV from the real bytes and the sample format, Ogg Opus by counting its packets. Over 120 seconds, or not measurable, is turned down. The Gradium reply is read as a stream and given up after 512 KB, the text stops at 4000 characters, and a note keeps 2000. Every signed-in person has one note at a time and 120 per hour, on all server copies together (`voice/quota.ts`). |
| Transcript facts: a real quote can be cited for a fact it does not say | A second, separate model call looks at every fact on its own: the claim, its quote, its line and the line before, and answers only yes or no (`pipeline/04-support.ts`). No: the fact is dropped. No answer: the fact stays unverified. An unverified fact fills no item at any threshold setting (`pipeline/status.ts`) and raises or removes no risk flag (`pipeline/07-risk-flags.ts`). |
| Homeowner facts: could still be cited for an unrelated item, or pass next to a fact from the visit | Code decides which fact may stand behind which item (`pipeline/05-fill-items.ts`). A homeowner's message counts only for an item the homeowner was asked about, or when a fact from the visit says the same thing. Otherwise it is taken out of the evidence. Where it counts it stays unsure until confirmed, also when a fact from the visit is cited next to it. |
| Outreach: the same "could not deliver" for a WhatsApp message could send the SMS fallback twice | A delivery report only counts for the attempt that is still the current one: the newest state of the request must carry that message id and channel. On top, the fallback for one WhatsApp message is claimed once, for good, before the SMS goes out (`outreach/index.ts`). |

## Also checked

`pnpm audit --prod` reports no known vulnerabilities in what the server and the web app ship. The full audit reports two
moderate ones in build-only tooling (`vite-plugin-pwa` > `workbox-build` > `glob` > `minimatch`), which never run in
production.

## Scanning again

Aikido rescans on every push to `main`. After this change, findings 1 and 2 should close on their own. Findings 3 to 5
are already ignored by Aikido's own review. Finding 6 closes with the router upgrade of the third pass. The AI findings do not close on a
normal scan: each one has its own "Retest" button in Aikido, which reads the code again.
