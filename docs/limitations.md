# Limitations

What Site Visit Copilot does not do yet, and what a real rollout at Reonic would still need. Written for the jury, so that nothing has to be found by reading the code.

## What it is today

A working hackathon build: deployed, behind a sign-in, with monitoring, tests and an eval. Good enough for a pilot where a person reviews what the app flags. Not ready to run without review.

## What is in place

So the gaps below can be read against it.

| Area | What |
| --- | --- |
| Access | Sign-in by SMS code or shared code. In production the server refuses every request when no sign-in is set up. Roles, and a visit is seen only by its installer, its creator and the admins |
| Keys | Only in Secret Manager and a git-ignored `.env`. The web app never sees one |
| Limits | Body size caps before a body is read, rate limits per client, file type and size checks per route, cost limits per day and per visit |
| Failures | Gemini calls time out, and retry rate-limit and busy errors. A failed run is stored, shown and can be started again, since every step is safe to repeat. Clean shutdown on SIGTERM |
| Logging | One JSON line per event with request id, visit, run, step, duration, model and tokens. Phone numbers, emails, keys and link tokens are removed from every line |
| Monitoring | Dashboard, uptime check and five email alerts, defined in code. An ops page with runs, failures, timings and cost. See [runbook.md](runbook.md) |
| CI | Type check, 460 tests and a build on every pull request, with pinned actions |
| Security scan | Aikido, every finding answered in [security-scan.md](security-scan.md) |

Why the app scales, and the four pieces that are built but not switched on, are in [scalability.md](scalability.md).

## Accuracy

| Limitation | Why it matters |
| --- | --- |
| All test photos are generated, both Reonic's examples and ours | Real photos from real basements will fail in ways we did not test |
| Every eval was run once | A difference of one or two checks is noise |
| The team wrote its own test visits | They cover the cases we thought of |
| Photo slots are the weakest step: 93.3 % | A photo in the wrong slot shows as a missing photo elsewhere |
| Conflicts are right in 9 of 11 planted cases | Some real contradictions are missed, and some synonyms are reported as conflicts |
| The chatbot refused 2 of 14 good photos | A homeowner who is asked twice may stop answering |
| The two risk thresholds are provisional | 50 A for the main fuse and 80 cm for the passage are our guesses. A Reonic expert has to confirm them. An admin can change both in the app |
| The feasibility verdict is a first opinion from fixed rules | The planner confirms it. It is not a structural or electrical assessment |
| Measuring in a photo depends on the reference lying in the same plane as the distance | The app shows the tolerance and holds back a measurement that is too uncertain, but it cannot see a tilted folding rule |

Details in [evaluation.md](evaluation.md#known-failures).

## Product

- The app's own texts are in English. Only the messages to homeowners follow their language.
- One consultant works on a visit at a time. Two people editing the same item at the same moment are not merged, the later answer wins.
- Signatures are never filled. A signature item always needs the person.
- The live transcript of the conversation is not made by the app. It takes the transcript Reonic already produces. Only voice notes are transcribed, by Gradium.
- Offline mode keeps answers, photos and voice notes on the phone. A pipeline run and the camera hints need a connection.
- The address search and the roof lookup cover Germany, Austria and Switzerland. Roof data exists only where Google has imagery.
- The export is JSON in the shape of Reonic's checklist. It is not yet written back into Reonic itself. The integration API and its webhooks are the place where that would connect.

## Operations

| Gap | Why it matters | Effort |
| --- | --- | --- |
| A run lives inside the server process | A deploy or a crash stops a running pipeline. It shows as stalled and has to be started again by hand. Needs a job queue such as Cloud Tasks | 1 day |
| The rate limit is kept in memory per server copy | With several copies the rate limit is looser than written. Needs a shared counter. "One run per visit" does not have this gap any more: a run claims the visit in a store all copies share (`partners/locks.ts`) | 2 hours |
| Outgoing webhooks are sent from memory | A webhook that was waiting when a copy stopped is lost. A CRM that must not miss anything should also poll | half a day |
| Pre-visit questions that come due are picked up by a look every ten minutes | That look needs a server copy that is awake | covered by keeping one copy warm |
| ClickHouse has no transactions | Two requests at the same instant can both pass a "not used yet" check, for example on a homeowner link | half a day |
| No retention period and no way to delete a visit | Photos, transcripts and phone numbers are personal data. Needed for GDPR | 1 day |
| No companies | Visits belong to a person. Every user of one installation belongs to the same company | days |
| Everybody on the shared access code counts as one person | They see each other's visits. Sign-in by SMS code does not have this problem | use SMS sign-in |
| Visits made before the creator was stored are seen by every signed-in user | Old data only | a one-time cleanup |

## Security

The Aikido scan and every finding are in [security-scan.md](security-scan.md). What is knowingly open:

- **Vonage webhooks** must prove where they come from: Vonage's signature (with `VONAGE_SIGNATURE_SECRET`), or a token in the address Vonage is given. Vonage signs SMS webhooks only on request, so the SMS side rests on the token. The token is part of an address, so it shows up in Google's own request log of the service, which project members can read.
- **Prompt injection.** A sentence in a transcript or a homeowner's message could try to steer the model. What limits the damage: the model has no tools, its reply must fit a fixed schema, every fact needs a real quote, every answer shows its evidence, and a consultant confirms the checklist. This lowers the risk and does not remove it.
- **A signed-in user can fill storage.** There is a size limit per file and a rate limit, but no quota per visit.
- **SMS sign-in** was not tried against a paid Vonage account. A trial account only sends to its own test numbers.

## The hackathon setup

- The live address runs on a Google account provided for the hackathon. It stops working when that account is closed.
- The public demo runs with `DEMO_MODE=true`: sign-in is off so the jury can try the app, every visitor is an admin who sees every visit, and admin writes are blocked. That is only acceptable because the deployment holds test data. It must be switched off before real customer data goes in.
- The WhatsApp chatbot runs on the Vonage Messages sandbox, which only reaches phones that joined it. Any other number gets the SMS. A real rollout needs a WhatsApp Business number and an approved template for the first message.
- The model names (`gemini-4-neon`, `gemini-3.8-flash`) are the ones the hackathon key could reach on 28 November 2026. They are settings, not code.
- The example checklist, photos and transcripts come from Reonic and are for this hackathon. See [NOTICE.md](../NOTICE.md).
