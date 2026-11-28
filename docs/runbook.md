# Runbook

What to look at when something is wrong, and what each alert means. The service is `site-visit-copilot` on Cloud Run, project `berlinhack26ber-4066`, region `europe-west3`.

## Where to look

| What | Where |
| --- | --- |
| Runs, failures, step timings, tokens and cost per visit | `/ops` in the app (admins only) |
| Who may sign in, and the homeowner contact line | `/admin` in the app (admins only). An admin who is locked out adds their number to `ADMIN_PHONES` and deploys |
| Requests, latency, Gemini failures, memory, latest errors | Cloud Monitoring, dashboard "Site Visit Copilot" |
| Every log line | Cloud Logging, `resource.labels.service_name="site-visit-copilot"` |
| Is it up | `/api/health`, and the uptime check "Site Visit Copilot health" |

## Reading the logs

Every line is one JSON object. The fields to filter on:

| Field | Meaning |
| --- | --- |
| `jsonPayload.event` | The kind of line: `http_request`, `unhandled_error`, `run_started`, `step_completed`, `run_completed`, `run_failed`, `gemini_call`, `gemini_retry`, `rate_limited`, `webhook_failed`, `shutdown`, `console` |
| `jsonPayload.requestId` | One request. Also in the `X-Request-Id` header and in every error body the app shows |
| `jsonPayload.visitId`, `jsonPayload.runId`, `jsonPayload.step` | The visit, the run and the pipeline step a line belongs to |
| `jsonPayload.durationMs`, `model`, `inputTokens`, `outputTokens` | Timing and usage |
| `jsonPayload.errorKind` | Why a Gemini call failed: `timeout`, `rate_limit`, `unavailable`, `schema`, `not_configured`, `other` |

Useful queries:

```text
jsonPayload.runId="r_..."                                    everything one run did
jsonPayload.requestId="req_..."                              everything one request did
jsonPayload.event="run_failed"                               failed runs, with step and stack trace
jsonPayload.event="gemini_call" jsonPayload.outcome="error"  Gemini calls that failed after their retries
severity>=ERROR                                              all errors
```

A request started by a phone carries Cloud Run's trace, so "Show entries for this trace" in Cloud Logging lists its lines together with Cloud Run's own request line.

Logs never contain phone numbers, names, transcript or SMS text, photos or keys. The logger removes them (`packages/server/src/log.ts`). If you add a log line, log ids and counts, not content.

## Alerts

| Alert | Fires when | First steps |
| --- | --- | --- |
| Service is down | `/api/health` fails from more than one region for 5 minutes, or reports ClickHouse as unreachable | Open `/api/health`. `clickhouseReachable: false`: check the ClickHouse Cloud service, it may be idle or stopped. No answer at all: check the latest Cloud Run revision and its logs |
| Server errors (5xx) | More than 5 server errors in 5 minutes | Filter on `jsonPayload.event="unhandled_error"` and read the stack trace |
| Slow API requests | p95 above 5 seconds for 10 minutes | Dashboard tile "Slowest routes". Usually ClickHouse or the photo bucket |
| Gemini failures and timeouts | More than 5 failed calls in 5 minutes, more than 2 timeouts in 10 minutes, or more than 20 retries in 5 minutes | `errorKind` says why. `rate_limit`: lower `GEMINI_CONCURRENCY_TOTAL`. `timeout`, `unavailable`: Google's side, runs can be started again. `schema`: a prompt or model change |
| Pipeline run failed | Any run ends with `run_failed` | Filter on `jsonPayload.event="run_failed"`. The consultant can start the run again; every step is safe to repeat |

A full run whose server copy stopped is picked up again by the run queue: look for `run_resumed` with the same `runId`. After three attempts, or without a queue, it shows as "stalled" on `/ops` after ten minutes and can be started again from the app. A `shutdown` line with `activeRuns` above 0 marks the moment.

## Deploys, the run queue and the nightly jobs

How deploying works is in [deployment.md](deployment.md). Deleting data and backups are in [data-protection.md](data-protection.md).

| Symptom | Where to look | First steps |
| --- | --- | --- |
| A merge did not go live | Actions page, workflow "Deploy" | The failed job says why. "did not pass its health check": the new version could not start or reach ClickHouse; the old one is still live. Read the new revision's logs in Cloud Run. |
| A bad version is live | Cloud Run console, Revisions | Send 100 % of traffic to the previous revision, then fix with a pull request. The next merge deploys the latest again. |
| Runs start but nothing happens | `jsonPayload.event="run_queued"` without a later `run_completed`; Cloud Tasks console, queue `site-visit-runs` | Tasks waiting: the queue is paused or at its limit. Tasks failing with 403: `internal_call_refused` in the logs, so `TASKS_SERVICE_ACCOUNT` or `PUBLIC_BASE_URL` on the service does not match the queue's setup. Run `./scripts/setup-run-queue.sh` and `./scripts/deploy.sh production --settings-only` again. |
| `run_queue_failed` in the logs | The line's error | Cloud Tasks refused the task, usually a missing permission. Runs still work, inside the process. Run `./scripts/setup-run-queue.sh` again. |
| Old visits are not deleted | `jsonPayload.event="retention_sweep"`; Cloud Scheduler console, job `site-visit-retention` | No line at all: the job is not set up or is failing. `retentionDays` missing: `DATA_RETENTION_DAYS` is not set. `retention_failed`: the error names the visit and the cause. |
| The nightly backup failed | Actions page, workflow "Backup" | Usually the ClickHouse password changed (deploy once, so Secret Manager has the new one) or the service was asleep (run it again). |

## Changing the monitoring

The log-based metrics, the dashboard, the alert policies and the uptime check are defined in `scripts/setup-monitoring.sh` and `ops/monitoring/`. Change them there and run the script again. It updates in place.

```bash
./scripts/setup-monitoring.sh                 # alerts go to the logged-in gcloud account
./scripts/setup-monitoring.sh team@example.com
```
