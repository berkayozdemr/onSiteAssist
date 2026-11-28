#!/usr/bin/env bash
# Deploys the container to Cloud Run on the Google hackathon account.
#
# Needs: gcloud installed and logged in (gcloud auth login), and a filled .env in the repo root.
# Usage: ./scripts/deploy.sh
#
# The keys in .env are passed to Cloud Run as environment variables through a temporary file that is deleted
# afterwards. They are never written to the repo or printed.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "No .env found. Copy .env.example to .env and fill it in."; exit 1; }
set -a; . ./.env; set +a

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID in .env}"
REGION="${GCP_REGION:-europe-west3}"
SERVICE="${CLOUD_RUN_SERVICE:-site-visit-copilot}"

ENV_FILE="$(mktemp)"
trap 'rm -f "$ENV_FILE"' EXIT
# Every non-empty KEY=value line of .env becomes a YAML entry. PORT and NODE_ENV are set by the container.
grep -E '^[A-Z0-9_]+=.+' .env | grep -vE '^(PORT|NODE_ENV|PUBLIC_BASE_URL|LOCAL_PHOTO_DIR)=' | while IFS='=' read -r key value; do
  printf '%s: "%s"\n' "$key" "$(printf '%s' "$value" | sed 's/\\/\\\\/g; s/"/\\"/g')"
done > "$ENV_FILE"

deploy() {
  gcloud run deploy "$SERVICE" \
    --project "$GCP_PROJECT_ID" --region "$REGION" \
    --source . \
    --allow-unauthenticated \
    --port 8080 --memory 1Gi --cpu 1 \
    --min-instances 1 --max-instances 5 \
    --no-cpu-throttling \
    --timeout 600 \
    --env-vars-file "$ENV_FILE" "$@"
}

# The pipeline runs inside the server process after the request returns, so the CPU must stay on
# (--no-cpu-throttling) and one copy stays warm (--min-instances 1). See architecture section 2.
deploy

URL="$(gcloud run services describe "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --format 'value(status.url)')"
# Second pass so SMS links and Vonage webhooks know the public address.
gcloud run services update "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --update-env-vars "PUBLIC_BASE_URL=$URL" >/dev/null

echo "Deployed: $URL"
echo "Health:   $URL/api/health"
echo "Vonage inbound webhook: $URL/webhooks/vonage/inbound"
echo "Vonage status webhook:  $URL/webhooks/vonage/status"
