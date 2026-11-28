#!/usr/bin/env bash
# One-time setup of the nightly ClickHouse backup (.github/workflows/backup.yml).
#
# What it creates (found by name, so it is safe to run again):
#   - a private bucket for the backups that deletes files after 30 days by itself
#   - the account "svc-backup". It may write to that bucket and read the ClickHouse password from Secret
#     Manager, and nothing else. GitHub's nightly workflow acts as it, with no key stored in GitHub.
# and it sets the repository variables the workflow reads, or prints them when the GitHub CLI is missing.
#
# Run scripts/setup-ci-deploy.sh first: it creates the trust between GitHub and Google that this reuses.
#
# Needs: gcloud logged in as an owner of the project, and a deployed production service.
# Usage: ./scripts/setup-backups.sh
# Cost: storage only. A few cents a month until the data is in the gigabytes.
set -euo pipefail
. "$(dirname "$0")/_common.sh" production
: "${CLICKHOUSE_URL:?Set CLICKHOUSE_URL in .env}"

REPO_SLUG="${GITHUB_REPOSITORY:-$(git remote get-url origin | sed -E 's#(git@github\.com:|https://github\.com/)##; s#\.git$##')}"
BUCKET="${BACKUP_BUCKET:-$PROJECT-db-backups}"
BACKUP="svc-backup"
BACKUP_EMAIL="$BACKUP@$PROJECT.iam.gserviceaccount.com"
SECRET="svc-clickhouse-password"
NUMBER="$(project_number)"

gcloud iam workload-identity-pools describe github --project "$PROJECT" --location global >/dev/null 2>&1 \
  || { echo "Run ./scripts/setup-ci-deploy.sh first."; exit 1; }
gcloud secrets describe "$SECRET" --project "$PROJECT" >/dev/null 2>&1 \
  || { echo "The secret $SECRET does not exist yet. Run ./scripts/deploy.sh once first."; exit 1; }

if ! gcloud storage buckets describe "gs://$BUCKET" --project "$PROJECT" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://$BUCKET" --project "$PROJECT" --location "$REGION" --uniform-bucket-level-access --public-access-prevention >/dev/null
  echo "Bucket $BUCKET created"
fi
RULE="$(mktemp)"; trap 'rm -f "$RULE"' EXIT
echo '{ "rule": [ { "action": { "type": "Delete" }, "condition": { "age": 30 } } ] }' > "$RULE"
gcloud storage buckets update "gs://$BUCKET" --project "$PROJECT" --lifecycle-file "$RULE" >/dev/null

gcloud iam service-accounts describe "$BACKUP_EMAIL" --project "$PROJECT" >/dev/null 2>&1 \
  || gcloud iam service-accounts create "$BACKUP" --project "$PROJECT" --display-name "Nightly ClickHouse backup" >/dev/null
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --project "$PROJECT" --member "serviceAccount:$BACKUP_EMAIL" --role roles/storage.objectAdmin >/dev/null
gcloud secrets add-iam-policy-binding "$SECRET" --project "$PROJECT" --member "serviceAccount:$BACKUP_EMAIL" --role roles/secretmanager.secretAccessor --condition None >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$BACKUP_EMAIL" --project "$PROJECT" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO_SLUG" >/dev/null

set_env BACKUP_BUCKET "$BUCKET"
echo
if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh variable set GCP_BACKUP_SERVICE_ACCOUNT --repo "$REPO_SLUG" --body "$BACKUP_EMAIL"
  gh variable set BACKUP_BUCKET --repo "$REPO_SLUG" --body "$BUCKET"
  gh variable set CLICKHOUSE_URL --repo "$REPO_SLUG" --body "$CLICKHOUSE_URL"
  gh variable set CLICKHOUSE_USER --repo "$REPO_SLUG" --body "${CLICKHOUSE_USER:-default}"
  gh variable set CLICKHOUSE_DATABASE --repo "$REPO_SLUG" --body "${CLICKHOUSE_DATABASE:-site_visit_copilot}"
  echo "Done. The backup runs every night at 02:30 UTC. Start one now on the Actions page: Backup, Run workflow."
else
  echo "Almost done. Add these repository variables on GitHub (https://github.com/$REPO_SLUG/settings/variables/actions):"
  echo "  GCP_BACKUP_SERVICE_ACCOUNT  $BACKUP_EMAIL"
  echo "  BACKUP_BUCKET               $BUCKET"
  echo "  CLICKHOUSE_URL              $CLICKHOUSE_URL"
  echo "  CLICKHOUSE_USER             ${CLICKHOUSE_USER:-default}"
  echo "  CLICKHOUSE_DATABASE         ${CLICKHOUSE_DATABASE:-site_visit_copilot}"
fi
