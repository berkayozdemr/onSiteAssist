#!/usr/bin/env bash
# One-time setup of the staging environment: a second copy of the app to try changes on before production.
#
# Staging is its own Cloud Run service with its own data, so nothing done there can touch a real visit:
#   - service   site-visit-copilot-staging, with its own address
#   - database  <production database>_staging, in the same ClickHouse Cloud service
#   - photos    <production bucket>-staging
#   - keys      its own copies in Secret Manager (stg-...), from .env.staging
#
# What this script does:
#   1. writes .env.staging as a copy of .env with the database and the bucket changed
#   2. creates the photo bucket
#   3. creates the database and its tables
# Then it tells you the one command that deploys staging.
#
# Staging uses the same Gemini, Vonage and Gradium keys as production unless you change them in .env.staging,
# so a message sent from staging is a real message. Give staging its own ACCESS_CODE if others should not get in.
#
# Cost: staging runs no copy while nobody uses it, so it costs close to nothing when idle. Using it costs
# the same per visit as production (Gemini). The database shares the ClickHouse service, which adds no fee.
#
# Needs: gcloud logged in, Node 22, and a working .env.
# Usage: ./scripts/setup-staging.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "No .env found. Staging is made from the production settings."; exit 1; }

value_of() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true; }
if [ ! -f .env.staging ]; then
  PROD_DB="$(value_of CLICKHOUSE_DATABASE)"; PROD_BUCKET="$(value_of GCS_BUCKET)"
  [ -n "$PROD_BUCKET" ] || { echo "GCS_BUCKET is empty in .env. Set the production photo bucket first."; exit 1; }
  # Left out: where production's data goes, and the settings that are set up per environment.
  grep -vE '^(CLICKHOUSE_DATABASE|GCS_BUCKET|PUBLIC_BASE_URL|RUN_QUEUE|RUN_QUEUE_LOCATION|TASKS_SERVICE_ACCOUNT|DATA_RETENTION_DAYS|MIN_INSTANCES|MAX_INSTANCES|MONTHLY_BUDGET)=' .env > .env.staging
  {
    echo
    echo "# --- Staging: its own data. Written by scripts/setup-staging.sh."
    echo "CLICKHOUSE_DATABASE=${PROD_DB:-site_visit_copilot}_staging"
    echo "GCS_BUCKET=$PROD_BUCKET-staging"
  } >> .env.staging
  chmod 600 .env.staging
  echo ".env.staging written (git-ignored, like .env)"
else
  echo ".env.staging exists and is kept as it is"
fi

. scripts/_common.sh staging
: "${GCS_BUCKET:?Set GCS_BUCKET in .env.staging}"
[ "$GCS_BUCKET" != "$(value_of GCS_BUCKET)" ] || { echo ".env.staging names the production bucket. Change GCS_BUCKET there."; exit 1; }
[ "${CLICKHOUSE_DATABASE:-}" != "$(value_of CLICKHOUSE_DATABASE)" ] || { echo ".env.staging names the production database. Change CLICKHOUSE_DATABASE there."; exit 1; }

if ! gcloud storage buckets describe "gs://$GCS_BUCKET" --project "$PROJECT" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://$GCS_BUCKET" --project "$PROJECT" --location "$REGION" --uniform-bucket-level-access --public-access-prevention >/dev/null
  echo "Bucket $GCS_BUCKET created"
fi
gcloud storage buckets add-iam-policy-binding "gs://$GCS_BUCKET" --project "$PROJECT" --member "serviceAccount:$(runtime_account)" --role roles/storage.objectAdmin >/dev/null

./scripts/apply-schema.sh staging

echo
echo "Staging is ready to deploy:"
echo "  ./scripts/deploy.sh staging"
echo "After that, every merge to main goes to staging first and to production only when staging is healthy."
