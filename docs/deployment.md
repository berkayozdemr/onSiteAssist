# Deployment and scaling

How code and settings reach the live app, what staging is, how the app scales, and what it costs to keep running. Alerts and logs are in the [runbook](runbook.md). Customer data, backups and deletion are in [data-protection.md](data-protection.md).

## The short version

| I want to | Do this |
| --- | --- |
| Ship a code change | Merge the pull request into `main`. It is checked, built, put on staging, then on production. Nothing to run. |
| Change a setting or a key | Edit `.env`, then `./scripts/deploy.sh production --settings-only` |
| Try something risky first | It goes to staging by itself before production. Open the staging address and try it. |
| Take a bad version back | Cloud Run console, service `site-visit-copilot`, Revisions, pick the previous one, Manage traffic, 100 %. Then fix forward with a pull request. |
| Deploy by hand, as before | `git pull && ./scripts/deploy.sh` still works |

## How a merge becomes live

`.github/workflows/deploy.yml` runs on every push to `main`:

1. **check**: the same type check, tests and build as on a pull request.
2. **build**: one container image, pushed to Artifact Registry and named after the commit.
3. **staging**: that image goes on `site-visit-copilot-staging`.
4. **production**: the same image goes on `site-visit-copilot`.

On each service the new version first starts next to the live one **without traffic**. It must answer `/api/health` with "ok" and "ClickHouse reachable". Only then does traffic move over (`scripts/ci-deploy.sh`). A version that cannot start never serves a user, and the workflow fails with the live version untouched.

The workflow only swaps the image. Settings, keys and scaling stay as `scripts/deploy.sh` last set them.

**No Google key is stored in GitHub.** Google trusts this repository's `main` branch directly (Workload Identity Federation): GitHub signs a short-lived statement of which repository and branch a job runs for, and Google lets exactly that job act as the deploy account for a few minutes. A pull request branch or a fork gets nothing. The deploy account may push images and deploy Cloud Run revisions. It cannot read keys or data.

To make production wait for a person: repository Settings, Environments, `production`, add a required reviewer.

## One-time setup

Run these once, in this order, from the repo root with `gcloud` logged in as an owner of the project. Each script is safe to run again and says what it did.

| # | Command | What it sets up | Monthly cost |
| --- | --- | --- | --- |
| 1 | `./scripts/setup-ci-deploy.sh` | Image repository, deploy account, trust between GitHub and Google. Sets three repository variables (itself with the GitHub CLI, otherwise it prints them). | Cents (image storage) |
| 2 | `./scripts/setup-staging.sh` then `./scripts/deploy.sh staging` | `.env.staging`, the staging bucket, the staging database and tables, the staging service | Close to nothing while idle |
| 3 | `./scripts/setup-run-queue.sh production` then `./scripts/deploy.sh production --settings-only` | The run queue and the nightly retention job | Nothing at this volume |
| 4 | `./scripts/setup-run-queue.sh staging` then `./scripts/deploy.sh staging --settings-only` | The same for staging | Nothing |
| 5 | `./scripts/setup-budget.sh 150` | A budget of 150 a month with email alerts at 50 %, 90 %, 100 % and on forecast | Nothing |
| 6 | `./scripts/setup-backups.sh` | The backup bucket and account for the nightly ClickHouse backup | Cents (storage) |

Run step 1 once more after step 2: it can only let GitHub deploy to staging once the staging service exists. Step 3 needs the version with the run queue to be live first, so merge and deploy before it. Until step 1 has run, the deploy workflow only runs the checks. Until step 2 has run, it skips staging with a note and deploys production.

## Staging

A second copy of the app with its own data, for trying a change before real visits depend on it.

| | Production | Staging |
| --- | --- | --- |
| Cloud Run service | `site-visit-copilot` | `site-visit-copilot-staging` |
| Settings file | `.env` | `.env.staging` |
| ClickHouse database | `site_visit_copilot` | `site_visit_copilot_staging` |
| Photo bucket | `GCS_BUCKET` | `GCS_BUCKET` + `-staging` |
| Keys in Secret Manager | `svc-...` | `stg-...` |
| Copies | 1 to 5 | 0 to 2 |

`scripts/deploy.sh staging` refuses to run when `.env.staging` names production's database or bucket.

Things to know:

- Staging starts from a copy of `.env`, so it uses the same Gemini, Vonage and Gradium keys. **An SMS or WhatsApp message sent from staging is a real message.** Use your own number there.
- The first request after a quiet period takes a few seconds, because staging keeps no copy warm.
- The staging database lives in the same ClickHouse Cloud service as production. That costs nothing extra, and a heavy test on staging shares the database's capacity with production. A separate ClickHouse service is the next step when that matters.
- Vonage sends inbound messages to one address per number. They go to production. The homeowner chat on staging can send, and receives only when staging has its own number.

## Scaling

Cloud Run starts more copies of the container as requests come in and removes them when it is quiet. The limits are set in `scripts/deploy.sh` and can be overridden in the env file:

| Setting | Production | What it does |
| --- | --- | --- |
| `MIN_INSTANCES` | 1 | Copies kept warm. With 1 nobody waits for a cold start. |
| `MAX_INSTANCES` | 5 | The most copies. This is the hard cap on the Cloud Run bill and on the load the app can put on Gemini and ClickHouse. |
| `CONCURRENCY` | 40 | Requests one copy takes at a time before another copy is started. A starting value: watch the dashboard and adjust. |
| Run queue | 6 runs at a time, 3 attempts | How many full pipeline runs execute at once across all copies (`scripts/setup-run-queue.sh`). |
| `GEMINI_CONCURRENCY_TOTAL` | 24 | Parallel Gemini calls per copy. |

What limits growth, in the order you will meet it:

1. **Gemini quota and cost.** A visit costs about $0.50 in tokens. The run queue caps parallel runs, so a burst waits in the queue instead of running into rate limits. Raise the queue limit together with the Gemini quota.
2. **Vonage.** WhatsApp runs on the sandbox, which only reaches numbers that joined it. Real use needs a WhatsApp Business number and `VONAGE_MESSAGES_URL=https://api.nexmo.com/v1/messages`.
3. **Cloud Run copies.** 5 copies of 40 requests is 200 requests at once. Raise `MAX_INSTANCES` when the dashboard shows all copies busy.
4. **ClickHouse** handles far more rows than this app writes. Not the bottleneck.

Two limits still live in each copy's memory: the request rate limit, and "a partial run for this visit is in progress". With several copies they are looser than written. Full runs are checked against the stored progress, across copies.

## The run queue

A full pipeline run is minutes of Gemini calls. Without a queue it executes inside the server copy that received the request, after the request has returned, and is lost when that copy is replaced.

With `RUN_QUEUE` set, starting a run creates a task in Google Cloud Tasks. Cloud Tasks calls `POST /internal/tasks/run` and the run executes inside that call:

- Cloud Run does not remove a copy that is answering a request, so a deploy or scale-down waits for the run.
- When the copy dies anyway, Cloud Tasks gets no answer and calls again, up to 3 times. The run continues under the same run id and the app's live progress carries on. Steps are safe to repeat, and photos and transcript that were already read are not read again.
- A run that fails with an error (for example Gemini is down after its own retries) is stored as failed and shown in the app. It is not repeated by the queue. The consultant starts it again.
- When Cloud Tasks cannot be reached, the run executes in the process as before, and the log has `run_queue_failed`.

The `/internal` routes only accept calls that Google signed for the `svc-tasks` account and for this service's address. Anything else gets 401 or 403. Without `TASKS_SERVICE_ACCOUNT` they answer 404.

Partial runs (one new photo, one edit, a voice note) take seconds and still execute in the process.

## What it costs to keep running

Estimates from Google's list prices for Frankfurt on 28 Nov 2026. Check the [Cloud Run pricing page](https://cloud.google.com/run/pricing) before you rely on them.

| Item | Monthly | Note |
| --- | --- | --- |
| One warm production copy (1 CPU, 1 GiB, CPU always on) | about $60 | Already the case before this change. `MIN_INSTANCES=0` saves it and brings back cold starts of a few seconds. |
| Each further copy under load | about $60 if it ran all month | Capped at 5 copies, so about $300 at the very most. |
| Staging | close to $0 idle | Pays per second only while someone uses it. |
| Run queue, nightly job, budget, deploy pipeline | $0 | Inside the free tiers at this volume. GitHub Actions minutes are free for a public repository and count against the plan's minutes for a private one. |
| Images and backups | cents | Old images and backups older than 30 days are deleted automatically. |
| Gemini | about $0.50 per visit | The cost that grows with use. See `/ops`. |
| ClickHouse Cloud | by your plan | Not changed by any of this. |

## The Google project

Everything above lives in the project named by `GCP_PROJECT_ID`. The current one is the hackathon project, which Google will delete. To move to a company project: create it, set `GCP_PROJECT_ID` (and a new `GCS_BUCKET`) in `.env`, run `./scripts/deploy.sh`, then the one-time setup above and `./scripts/setup-monitoring.sh`. Every script reads the project from the env file, so nothing else changes. Photos in the old bucket need copying across (`gcloud storage rsync`).
