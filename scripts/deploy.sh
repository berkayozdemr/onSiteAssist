#!/usr/bin/env bash
# Deploys the container to Cloud Run, with all its settings and keys.
#
# Needs: gcloud installed and logged in (gcloud auth login), and a filled env file in the repo root.
# Usage: ./scripts/deploy.sh             production, from .env
#        ./scripts/deploy.sh staging     the staging copy, from .env.staging (scripts/setup-staging.sh makes it)
#        ./scripts/deploy.sh production --settings-only
#                                        changes settings and keys and keeps the code that is live now, without
#                                        building. Use this once merges to main deploy by themselves.
#
# Code reaches production by itself on every merge to main (.github/workflows/deploy.yml). That path only
# swaps the container image. This script is for the first deploy and for every change to a setting or a key.
#
# The keys in the env file are stored in Secret Manager and mounted into the service as secrets. The other
# settings are passed as environment variables through a temporary file that is deleted afterwards. Nothing
# is written to the repo or printed.
set -euo pipefail
cd "$(dirname "$0")/.."

TARGET="${1:-production}"
# A "#" here is a pasted comment that the shell did not strip (zsh does not, by default).
case "$TARGET" in "#"*) TARGET="production" ;; esac
SETTINGS_ONLY=""
[ "${2:-}" = "--settings-only" ] && SETTINGS_ONLY=1
case "$TARGET" in
  production) ENV_PATH=".env"; SUFFIX=""; SECRET_PREFIX="svc" ;;
  staging)    ENV_PATH=".env.staging"; SUFFIX="-staging"; SECRET_PREFIX="stg" ;;
  *) echo "Usage: ./scripts/deploy.sh [production|staging]"; exit 1 ;;
esac

[ -f "$ENV_PATH" ] || { echo "No $ENV_PATH found. $([ "$TARGET" = staging ] && echo "Run ./scripts/setup-staging.sh first." || echo "Copy .env.example to .env and fill it in.")"; exit 1; }
if [ "$TARGET" = staging ] && [ -f .env ]; then
  # Staging must never write into production's data. The two values that decide where data goes have to differ.
  same() { [ -n "$(grep -E "^$1=.+" .env || true)" ] && [ "$(grep -E "^$1=" .env | tail -n1)" = "$(grep -E "^$1=" "$ENV_PATH" | tail -n1)" ]; }
  if same CLICKHOUSE_DATABASE || same GCS_BUCKET; then
    echo "$ENV_PATH uses the same CLICKHOUSE_DATABASE or GCS_BUCKET as .env. Staging needs its own. Nothing was deployed."; exit 1
  fi
fi
set -a; . "./$ENV_PATH"; set +a

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID in $ENV_PATH}"
REGION="${GCP_REGION:-europe-west3}"
SERVICE="${CLOUD_RUN_SERVICE:-site-visit-copilot}$SUFFIX"

# --- Scaling. Each value can be set in the env file.
#   MIN_INSTANCES   copies kept warm. 1 in production, so nobody waits for a cold start. 0 in staging, which
#                   then costs nothing while nobody uses it.
#   MAX_INSTANCES   the most copies Cloud Run may start. This caps the bill and the load on Gemini and ClickHouse.
#   CONCURRENCY     requests one copy handles at a time before Cloud Run adds a copy. The server is one Node
#                   process on one CPU that mostly waits for Gemini and ClickHouse; the open live-progress
#                   streams count as requests too. 40 is a starting value: raise it when the dashboard shows
#                   copies being added while their CPU is idle, lower it when requests get slow under load.
if [ "$TARGET" = staging ]; then
  MIN_INSTANCES="${MIN_INSTANCES:-0}"; MAX_INSTANCES="${MAX_INSTANCES:-2}"
else
  MIN_INSTANCES="${MIN_INSTANCES:-1}"; MAX_INSTANCES="${MAX_INSTANCES:-5}"
fi
CONCURRENCY="${CONCURRENCY:-40}"

# Keys go to Secret Manager and reach the container as secrets. Everything else is a plain environment variable.
SECRET_KEYS="GEMINI_API_KEY CLICKHOUSE_PASSWORD VONAGE_API_SECRET VONAGE_SIGNATURE_SECRET GRADIUM_API_KEY TAVILY_API_KEY GOOGLE_MAPS_API_KEY ACCESS_CODE LOGIN_PHONE_ALLOWLIST ADMIN_ACCESS_CODE ADMIN_PHONES"
is_secret() { case " $SECRET_KEYS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

ENV_FILE="$(mktemp)"
ERR_FILE="$(mktemp)"
trap 'rm -f "$ENV_FILE" "$ERR_FILE"' EXIT
# Every non-empty KEY=value line of the env file that is not a key becomes a YAML entry. PORT and NODE_ENV are
# set by the container, and the scaling values above are for this script only.
grep -E '^[A-Z0-9_]+=.+' "$ENV_PATH" | grep -vE '^(PORT|NODE_ENV|PUBLIC_BASE_URL|LOCAL_PHOTO_DIR|MIN_INSTANCES|MAX_INSTANCES|CONCURRENCY|CLOUD_RUN_SERVICE|MONTHLY_BUDGET)=' | while IFS='=' read -r key value; do
  is_secret "$key" && continue
  printf '%s: "%s"\n' "$key" "$(printf '%s' "$value" | sed 's/\\/\\\\/g; s/"/\\"/g')"
done > "$ENV_FILE"

# --- Secret Manager: one secret per key, named svc-<key in lower case with dashes> (stg-... for staging). A new
# version is added only when the value in the env file differs from the stored one. Values go through stdin and are never printed.
gcloud services enable secretmanager.googleapis.com --project "$GCP_PROJECT_ID" >/dev/null
RUNTIME_SA="$(gcloud run services describe "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --format 'value(spec.template.spec.serviceAccountName)' 2>/dev/null || true)"
[ -n "$RUNTIME_SA" ] || RUNTIME_SA="$(gcloud projects describe "$GCP_PROJECT_ID" --format 'value(projectNumber)')-compute@developer.gserviceaccount.com"

SECRET_FLAGS=""
SECRET_NAMES=""
for key in $SECRET_KEYS; do
  value="$(printenv "$key" || true)"
  [ -n "$value" ] || continue
  name="$SECRET_PREFIX-$(printf '%s' "$key" | tr 'A-Z_' 'a-z-')"
  if ! gcloud secrets describe "$name" --project "$GCP_PROJECT_ID" >/dev/null 2>&1; then
    gcloud secrets create "$name" --project "$GCP_PROJECT_ID" --replication-policy automatic >/dev/null
    echo "Secret $name created"
  fi
  if [ "$(gcloud secrets versions access latest --secret "$name" --project "$GCP_PROJECT_ID" 2>/dev/null || true)" != "$value" ]; then
    printf '%s' "$value" | gcloud secrets versions add "$name" --project "$GCP_PROJECT_ID" --data-file=- >/dev/null
    echo "Secret $name has a new version"
  fi
  gcloud secrets add-iam-policy-binding "$name" --project "$GCP_PROJECT_ID" \
    --member "serviceAccount:$RUNTIME_SA" --role roles/secretmanager.secretAccessor --condition None >/dev/null
  SECRET_FLAGS="${SECRET_FLAGS:+$SECRET_FLAGS,}$key=$name:latest"
  SECRET_NAMES="${SECRET_NAMES:+$SECRET_NAMES,}$key"
done
unset value

# The public address is known once the service exists, so it goes in with the first pass. Without it the new
# version would not know its own address for a moment, and the run queue and SMS links need it.
KNOWN_URL="$(gcloud run services describe "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --format 'value(status.url)' 2>/dev/null || true)"
[ -z "$KNOWN_URL" ] || printf 'PUBLIC_BASE_URL: "%s"\n' "$KNOWN_URL" >> "$ENV_FILE"

# What to run: the code in this folder, built by Cloud Build, or with --settings-only the image that is live now.
SOURCE_FLAGS=(--source .)
if [ -n "$SETTINGS_ONLY" ]; then
  IMAGE="$(gcloud run services describe "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --format 'value(spec.template.spec.containers[0].image)' 2>/dev/null || true)"
  [ -n "$IMAGE" ] || { echo "$SERVICE is not deployed yet, so there is no live code to keep. Run without --settings-only."; exit 1; }
  SOURCE_FLAGS=(--image "$IMAGE")
fi

deploy() {
  gcloud run deploy "$SERVICE" \
    --project "$GCP_PROJECT_ID" --region "$REGION" \
    "${SOURCE_FLAGS[@]}" \
    --allow-unauthenticated \
    --port 8080 --memory 1Gi --cpu 1 \
    --min-instances "$MIN_INSTANCES" --max-instances "$MAX_INSTANCES" --concurrency "$CONCURRENCY" \
    --no-cpu-throttling --cpu-boost \
    --timeout 600 \
    --env-vars-file "$ENV_FILE" ${SECRET_FLAGS:+--set-secrets "$SECRET_FLAGS"} "$@"
}

# Partial runs and the homeowner chat keep working after the request has returned, so the CPU must stay on
# (--no-cpu-throttling). Full runs go through the run queue when RUN_QUEUE is set (scripts/setup-run-queue.sh).
# --cpu-boost gives a starting copy extra CPU, so a cold start is shorter.
if ! deploy 2> >(tee "$ERR_FILE" >&2); then
  # The first deploy after the move to Secret Manager: Cloud Run will not turn a plain variable into a secret
  # in one step. The plain copies are removed on a revision that gets no traffic, then the deploy runs again
  # and traffic goes to the new revision. The live revision keeps serving the whole time.
  if [ -n "$SECRET_NAMES" ] && grep -qi "different type" "$ERR_FILE"; then
    echo "Moving the keys from plain variables to secrets..."
    gcloud run services update "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --no-traffic --remove-env-vars "$SECRET_NAMES" >/dev/null
    deploy
  else
    exit 1
  fi
fi
# Always send traffic to the newest revision, also when an earlier attempt stopped half way.
gcloud run services update-traffic "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --to-latest >/dev/null

URL="$(gcloud run services describe "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --format 'value(status.url)')"
# Second pass so SMS links and Vonage webhooks know the public address.
gcloud run services update "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --update-env-vars "PUBLIC_BASE_URL=$URL" >/dev/null

echo "Deployed $TARGET: $URL ($MIN_INSTANCES to $MAX_INSTANCES copies, $CONCURRENCY requests per copy)"
echo "Health:   $URL/api/health"
echo "Vonage inbound webhook: $URL/webhooks/vonage/inbound"
echo "Vonage status webhook:  $URL/webhooks/vonage/status"
echo "WhatsApp: enter the same two addresses on the Messages sandbox page of the Vonage dashboard (inbound and status)."
