# Scalability and production

Site Visit Copilot was designed from the first day to serve many site visits at the same time, and it runs today as a deployed service, not as a demo on a laptop. This page says what makes it scale, what is in place for production, and what the remaining steps are. It separates what is live on `main` from what is built but not switched on.

## Built to serve many visits at once

The one rule behind it: **the server remembers nothing between requests.** Every piece of state lives in ClickHouse or Cloud Storage and carries a `visit_id`. Any server copy can therefore answer any request, and Cloud Run can add copies when traffic grows.

| Design choice | Why it scales | Where |
| --- | --- | --- |
| Stateless server on Cloud Run | Cloud Run starts more copies under load (1 to 5 today, a setting) and removes them when it is quiet | `scripts/deploy.sh`, `Dockerfile` |
| All data in ClickHouse | A column store made for far more rows than this app writes. Rows are only added, so writers never block each other | `packages/server/db/schema.sql` |
| Photos in a bucket | Copies do not share a disk. A bucket is shared by all | `partners/storage.ts` |
| Every run has its own run id | Runs for different visits never touch the same rows | `pipeline/run.ts` |
| One run per visit, across copies | A run claims its visit with an object in the bucket that only one caller can create. Two copies cannot run the same visit twice | `partners/locks.ts` |
| Live progress is stored as rows | The progress stream works whichever copy the phone is connected to | `progress_events` |
| Shared cap on Gemini calls | 8 parallel calls per visit and 24 in total per copy, so one visit with 48 photos cannot starve the others | `partners/gemini.ts` |
| Retry with a growing wait | "Too many requests" and "model busy" are retried, not failed | `partners/gemini.ts` |
| Every step is safe to repeat | Photo results are cached by file hash and answers are versioned rows, so a run that stopped halfway is simply started again | `pipeline/` |
| Each input is read once | A visit costs roughly 60 to 70 model calls however often the checklist is edited afterwards. A fix on site re-runs one segment, not the visit | [pipeline.md](pipeline.md#partial-runs) |
| Webhooks look everything up | A reply from a homeowner is matched to its visit through stored rows, not through server memory | `outreach/` |
| Cost limits | New model calls are refused once a day's or a visit's spend reaches its limit | `budget.ts` |

What we measured: the eval runner sends several full visits through the deployed API side by side, and they finish independently. What we did not do: a load test with hundreds of visits at once. The first limit a real rollout meets is the Gemini quota, not the server.

## In place for production

All of this is on `main` and running on the live service.

| Area | What |
| --- | --- |
| Hosting | One container on Google Cloud Run in Frankfurt, autoscaling from 1 to 5 copies, one copy always warm |
| Access | Sign-in with a one-time code by SMS (Vonage Verify) or a shared code. In production the server refuses every request when no sign-in is set up. The jury demo runs with `DEMO_MODE=true`, which switches sign-in off on purpose, see [limitations.md](limitations.md) |
| Roles and ownership | Admin, installer and consultant. A visit is seen only by its installer, its creator and the admins |
| Secrets | Every key is in Google Secret Manager and mounted into the service. None is in the image, the repository or the browser |
| Limits | Request bodies are capped before they are read. Rate limits per client, tightest on SMS and on routes that start model calls. File type and size are checked per route |
| Monitoring | Structured logs without personal data, log-based metrics, a dashboard, an uptime check and five email alerts, all defined in code. See [runbook.md](runbook.md) |
| Operations page | `/ops` shows runs, failure rate, step timings, and tokens and cost per visit and per model |
| Failure handling | Timeouts and retries on model calls. A failed run is stored, shown in the app and can be started again. Clean shutdown on SIGTERM |
| CRM integration | A versioned API with API keys, an OpenAPI file and signed webhooks, so the app fits into an existing system. See [integration-api.md](integration-api.md) |
| Settings without a deploy | Company name, message tone, risk thresholds, model names and cost limits are changed in the app by an admin |
| Quality gates | Type check, 469 tests and a build on every pull request. An eval set of 20 visits. An Aikido security scan with every finding answered in [security-scan.md](security-scan.md) |

## Built, but not switched on

Four more pieces were written, tested and merged during the hackathon, and then taken out of `main` again. The reason is not the code: they need rights on the Google Cloud project (creating service accounts and granting roles) that the account provided for the hackathon does not give. They are in the git history and can be brought back in a Google Cloud project the team owns.

| Piece | What it does | Where in the history |
| --- | --- | --- |
| **Run queue** | A full pipeline run becomes a task in Google Cloud Tasks. A deploy or a crash no longer loses a run: the queue calls again, up to three times, and the run continues under the same run id | Commit `cae2c2c`, pull request 43 |
| **Deleting a visit and a retention period** | A visit is deleted completely after a set number of days: its photos and its rows in every table. A nightly job does it | Commit `cae2c2c`, pull request 43 |
| **Staging and deploy on merge** | A merge to `main` is checked, built once, put on a staging service with its own data, then on production. A new version must answer the health check before it gets traffic. No Google key is stored in GitHub | Commit `9d4149f`, pull requests 43 and 48 |
| **Backups and a budget** | A nightly ClickHouse backup to a bucket, kept for 30 days, and a monthly budget with email alerts | Commit `9d4149f`, pull request 43 |

They were removed by the two revert commits `55d18c3` and `c5e10ff`. To read the full write-up as it was:

```bash
git show 3de600a:docs/deployment.md
git show 3de600a:docs/data-protection.md
```

To bring them back, revert the two reverts in a project where you are an owner, then run the one-time setup scripts that `docs/deployment.md` lists:

```bash
git revert c5e10ff 55d18c3
```

Code on `main` has moved on since, so expect small conflicts in `README.md`, `scripts/deploy.sh` and `pipeline/run.ts`.

## The path to a real rollout

In the order we would do it.

1. **Move to a Google Cloud project the team owns.** Every script reads the project from `.env`, so this is a new project id, a new bucket and one deploy.
2. **Bring back the four pieces above.** With owner rights the setup scripts run as written.
3. **A WhatsApp Business number** in place of the Vonage sandbox, and a paid Vonage account so SMS reaches any number.
4. **A shared rate limit.** Today it is counted per server copy.
5. **Companies.** Today a visit belongs to a person. Several installer companies on one installation need a company on every visit and user.
6. **Real photos in the eval set**, and a load test at the volume expected.

The full list of gaps, with the effort each one needs, is in [limitations.md](limitations.md).
