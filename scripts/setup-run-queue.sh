#!/usr/bin/env bash
# One-time setup of the run queue and the daily retention sweep, for production or staging.
#
# The run queue (Google Cloud Tasks) carries full pipeline runs, so a run survives a deploy or a server copy
# that stops: Cloud Tasks calls the server again and the run continues. See packages/server/src/pipeline/queue.ts.
# The retention sweep (Google Cloud Scheduler) calls the server once a night to delete visits that are older
# than DATA_RETENTION_DAYS. Without that setting the call does nothing. See docs/data-protection.md.
#
# What it creates (found by name, so it is safe to run again):
#   - the account "svc-tasks". Cloud Tasks and Cloud Scheduler sign their calls as it, and the server only
#     accepts calls with that signature.
#   - the queue: at most 6 runs at a time, 3 attempts per run
#   - the nightly job, 03:00 Berlin time
# and it adds RUN_QUEUE and TASKS_SERVICE_ACCOUNT to the env file.
#
# Needs: gcloud logged in, and the service deployed (the queue needs its address).
# Usage: ./scripts/setup-run-queue.sh [production|staging]
# Cost: nothing at this volume. The first million task calls a month and three scheduler jobs are free.
set -euo pipefail
. "$(dirname "$0")/_common.sh" "$@"

URL="$(service_url)"
[ -n "$URL" ] || { echo "$SERVICE is not deployed yet. Run ./scripts/deploy.sh $TARGET first."; exit 1; }
QUEUE="site-visit-runs$SUFFIX"
JOB="site-visit-retention$SUFFIX"
TASKS="svc-tasks"
TASKS_EMAIL="$TASKS@$PROJECT.iam.gserviceaccount.com"
RUNTIME="$(runtime_account)"

echo "Project $PROJECT, service $SERVICE at $URL"
gcloud services enable cloudtasks.googleapis.com cloudscheduler.googleapis.com --project "$PROJECT" >/dev/null

# --- 1. The account the calls are signed as
gcloud iam service-accounts describe "$TASKS_EMAIL" --project "$PROJECT" >/dev/null 2>&1 \
  || gcloud iam service-accounts create "$TASKS" --project "$PROJECT" --display-name "Run queue and retention sweep" >/dev/null
# The server creates tasks that are signed as this account, which needs permission to "act as" it.
gcloud iam service-accounts add-iam-policy-binding "$TASKS_EMAIL" --project "$PROJECT" --member "serviceAccount:$RUNTIME" --role roles/iam.serviceAccountUser >/dev/null

# --- 2. The queue. Its limits are also the cap on how many runs call Gemini at the same time.
QUEUE_FLAGS=(--project "$PROJECT" --location "$REGION" --max-concurrent-dispatches 6 --max-dispatches-per-second 2 --max-attempts 3 --min-backoff 10s --max-backoff 120s)
if gcloud tasks queues describe "$QUEUE" --project "$PROJECT" --location "$REGION" >/dev/null 2>&1; then
  gcloud tasks queues update "$QUEUE" "${QUEUE_FLAGS[@]}" >/dev/null
else
  gcloud tasks queues create "$QUEUE" "${QUEUE_FLAGS[@]}" >/dev/null
  echo "Queue $QUEUE created"
fi
gcloud tasks queues add-iam-policy-binding "$QUEUE" --project "$PROJECT" --location "$REGION" --member "serviceAccount:$RUNTIME" --role roles/cloudtasks.enqueuer >/dev/null

# --- 3. The nightly retention sweep
JOB_FLAGS=(--project "$PROJECT" --location "$REGION" --schedule "0 3 * * *" --time-zone "Europe/Berlin" --uri "$URL/internal/retention/sweep" --http-method POST
  --oidc-service-account-email "$TASKS_EMAIL" --oidc-token-audience "$URL" --attempt-deadline 600s)
if gcloud scheduler jobs describe "$JOB" --project "$PROJECT" --location "$REGION" >/dev/null 2>&1; then
  gcloud scheduler jobs update http "$JOB" "${JOB_FLAGS[@]}" >/dev/null
else
  gcloud scheduler jobs create http "$JOB" "${JOB_FLAGS[@]}" >/dev/null
  echo "Nightly job $JOB created"
fi

# --- 4. Tell the server
set_env RUN_QUEUE "$QUEUE"
set_env TASKS_SERVICE_ACCOUNT "$TASKS_EMAIL"
echo
echo "RUN_QUEUE and TASKS_SERVICE_ACCOUNT are now in $ENV_PATH. Switch them on with:"
echo "  ./scripts/deploy.sh $TARGET --settings-only"
echo "Then /api/health shows \"runQueue\": true, and a started run logs \"run_queued\"."
