#!/usr/bin/env bash
# Puts a container image live on one Cloud Run service. Run by .github/workflows/deploy.yml, not by hand.
#
# The new version first starts next to the live one without any traffic and has to answer its health check,
# including "ClickHouse is reachable". Only then does traffic move to it. A version that does not start, or
# cannot reach its database, never serves a user, and the live version simply keeps running.
#
# Only the image changes. Settings and keys stay as scripts/deploy.sh last set them.
# Usage: scripts/ci-deploy.sh <service> <image>     with GCP_PROJECT_ID and GCP_REGION in the environment
set -euo pipefail
SERVICE="$1"
IMAGE="$2"
: "${GCP_PROJECT_ID:?}" "${GCP_REGION:?}"
RUN=(--project "$GCP_PROJECT_ID" --region "$GCP_REGION")

if ! gcloud run services describe "$SERVICE" "${RUN[@]}" >/dev/null 2>&1; then
  # A service is created with its settings and keys by scripts/deploy.sh. Without them it could not start.
  echo "::warning::$SERVICE does not exist yet, so nothing was deployed to it. Create it once with scripts/deploy.sh."
  echo "deployed=false" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
fi

gcloud run deploy "$SERVICE" "${RUN[@]}" --image "$IMAGE" --no-traffic --tag candidate --quiet
CANDIDATE="$(gcloud run services describe "$SERVICE" "${RUN[@]}" --format json | jq -r '.status.traffic[] | select(.tag == "candidate") | .url')"
[ -n "$CANDIDATE" ] || { echo "::error::The new version has no address to check."; exit 1; }

healthy=""
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS --max-time 20 "$CANDIDATE/api/health" | jq -e '.ok == true and .clickhouseReachable == true' >/dev/null; then healthy=1; break; fi
  echo "Health check $attempt of 10 did not pass yet"
  sleep 6
done
if [ -z "$healthy" ]; then
  echo "::error::The new version of $SERVICE did not pass its health check. Traffic stays on the version that was live."
  exit 1
fi

gcloud run services update-traffic "$SERVICE" "${RUN[@]}" --to-latest --quiet
gcloud run services update-traffic "$SERVICE" "${RUN[@]}" --remove-tags candidate --quiet
URL="$(gcloud run services describe "$SERVICE" "${RUN[@]}" --format 'value(status.url)')"
echo "deployed=true" >> "${GITHUB_OUTPUT:-/dev/null}"
echo "### $SERVICE is live" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "$URL" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
