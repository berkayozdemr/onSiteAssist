# Shared by the setup scripts. Not run on its own: `. scripts/_common.sh "$@"`.
# Picks production or staging from the first argument, loads that env file and names the Cloud Run service.
cd "$(dirname "${BASH_SOURCE[0]}")/.."

TARGET="${1:-production}"
# A "#" here is a pasted comment that the shell did not strip (zsh does not, by default).
case "$TARGET" in "#"*) TARGET="production" ;; esac
case "$TARGET" in
  production) ENV_PATH=".env"; SUFFIX="" ;;
  staging)    ENV_PATH=".env.staging"; SUFFIX="-staging" ;;
  *) echo "The first argument is production or staging, not \"$TARGET\"."; exit 1 ;;
esac
[ -f "$ENV_PATH" ] || { echo "No $ENV_PATH found."; exit 1; }
set -a; . "./$ENV_PATH"; set +a

: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID in $ENV_PATH}"
PROJECT="$GCP_PROJECT_ID"
REGION="${GCP_REGION:-europe-west3}"
BASE_SERVICE="${CLOUD_RUN_SERVICE:-site-visit-copilot}"
SERVICE="$BASE_SERVICE$SUFFIX"

project_number() { gcloud projects describe "$PROJECT" --format 'value(projectNumber)'; }

# The Google account the service runs as: the one on the deployed service, or the project's default.
runtime_account() {
  local account
  account="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(spec.template.spec.serviceAccountName)' 2>/dev/null || true)"
  echo "${account:-$(project_number)-compute@developer.gserviceaccount.com}"
}

service_url() { gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)' 2>/dev/null || true; }

# set_env KEY VALUE: writes KEY=VALUE into the env file, replacing an earlier line for the same key.
set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp)"
  grep -vE "^$key=" "$ENV_PATH" > "$tmp" || true
  printf '%s=%s\n' "$key" "$value" >> "$tmp"
  cat "$tmp" > "$ENV_PATH"
  rm -f "$tmp"
}
