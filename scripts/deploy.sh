#!/usr/bin/env bash
# Deploys the container to Cloud Run on the Google hackathon account.
#
# Needs: gcloud installed and logged in (gcloud auth login), and a filled .env in the repo root.
# Usage: ./scripts/deploy.sh
#
# The keys in .env are stored in Secret Manager and mounted into the service as secrets. The other settings
# are passed as environment variables through a temporary file that is deleted afterwards. Nothing is
# written to the repo or printed.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "No .env found. Copy .env.example to .env and fill it in."; exit 1; }
set -a; . ./.env; set +a

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID in .env}"
REGION="${GCP_REGION:-europe-west3}"
SERVICE="${CLOUD_RUN_SERVICE:-site-visit-copilot}"

# Keys go to Secret Manager and reach the container as secrets. Everything else is a plain environment variable.
SECRET_KEYS="GEMINI_API_KEY CLICKHOUSE_PASSWORD VONAGE_API_SECRET VONAGE_SIGNATURE_SECRET VONAGE_WEBHOOK_TOKEN GRADIUM_API_KEY TAVILY_API_KEY GOOGLE_MAPS_API_KEY ACCESS_CODE LOGIN_PHONE_ALLOWLIST ADMIN_ACCESS_CODE ADMIN_PHONES"
is_secret() { case " $SECRET_KEYS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

ENV_FILE="$(mktemp)"
ERR_FILE="$(mktemp)"
trap 'rm -f "$ENV_FILE" "$ERR_FILE"' EXIT
# Every non-empty KEY=value line of .env that is not a key becomes a YAML entry. PORT and NODE_ENV are set by the container.
grep -E '^[A-Z0-9_]+=.+' .env | grep -vE '^(PORT|NODE_ENV|PUBLIC_BASE_URL|LOCAL_PHOTO_DIR)=' | while IFS='=' read -r key value; do
  is_secret "$key" && continue
  printf '%s: "%s"\n' "$key" "$(printf '%s' "$value" | sed 's/\\/\\\\/g; s/"/\\"/g')"
done > "$ENV_FILE"

# --- Secret Manager: one secret per key, named svc-<key in lower case with dashes>. A new version is added
# only when the value in .env differs from the stored one. Values go through stdin and are never printed.
gcloud services enable secretmanager.googleapis.com --project "$GCP_PROJECT_ID" >/dev/null
RUNTIME_SA="$(gcloud run services describe "$SERVICE" --project "$GCP_PROJECT_ID" --region "$REGION" --format 'value(spec.template.spec.serviceAccountName)' 2>/dev/null || true)"
[ -n "$RUNTIME_SA" ] || RUNTIME_SA="$(gcloud projects describe "$GCP_PROJECT_ID" --format 'value(projectNumber)')-compute@developer.gserviceaccount.com"

SECRET_FLAGS=""
SECRET_NAMES=""
for key in $SECRET_KEYS; do
  value="$(printenv "$key" || true)"
  [ -n "$value" ] || continue
  name="svc-$(printf '%s' "$key" | tr 'A-Z_' 'a-z-')"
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

deploy() {
  gcloud run deploy "$SERVICE" \
    --project "$GCP_PROJECT_ID" --region "$REGION" \
    --source . \
    --allow-unauthenticated \
    --port 8080 --memory 1Gi --cpu 1 \
    --min-instances 1 --max-instances 5 \
    --no-cpu-throttling \
    --timeout 600 \
    --env-vars-file "$ENV_FILE" ${SECRET_FLAGS:+--set-secrets "$SECRET_FLAGS"} "$@"
}

# The pipeline runs inside the server process after the request returns, so the CPU must stay on
# (--no-cpu-throttling) and one copy stays warm (--min-instances 1). See architecture section 2.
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

echo "Deployed: $URL"
echo "Health:   $URL/api/health"
# The server only takes a Vonage webhook that is signed or was called at an address with this token in it
# (packages/server/src/partners/vonage.ts). The token is VONAGE_WEBHOOK_TOKEN, or, without one, worked out from
# the API secret exactly as the server does it. It is shown here, on your own screen, because it has to be pasted
# into the Vonage dashboard. Treat the two addresses like a password.
WEBHOOK_TOKEN="${VONAGE_WEBHOOK_TOKEN:-}"
if [ -z "$WEBHOOK_TOKEN" ] && [ -n "${VONAGE_API_SECRET:-}" ]; then
  WEBHOOK_TOKEN="$(printf '%s' vonage-webhook-token | openssl dgst -sha256 -hmac "$VONAGE_API_SECRET" -binary | openssl base64 -A | tr '+/' '-_' | tr -d '=' | cut -c1-16)"
fi
if [ -n "$WEBHOOK_TOKEN" ]; then
  echo "Vonage inbound webhook: $URL/webhooks/vonage/inbound?token=$WEBHOOK_TOKEN"
  echo "Vonage status webhook:  $URL/webhooks/vonage/status?token=$WEBHOOK_TOKEN"
  echo "Enter these two addresses in the Vonage dashboard: on the number (inbound SMS and delivery receipts) and on"
  echo "the Messages sandbox page for WhatsApp (inbound and status). Without the token the server answers 401."
else
  echo "Vonage is not set up (no VONAGE_API_SECRET), so there are no webhook addresses."
fi
