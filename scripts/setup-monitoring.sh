#!/usr/bin/env bash
# Creates or updates the monitoring of the deployed service in Google Cloud:
#   - log-based metrics, counted from the server's JSON log lines (see packages/server/src/log.ts)
#   - an uptime check on /api/health
#   - one dashboard
#   - alert policies for server errors, slow requests, Gemini failures and timeouts, failed runs and downtime
#   - an email notification channel for the alerts
#
# Needs: gcloud logged in (gcloud auth login) and GCP_PROJECT_ID in .env or the environment.
# Usage: ./scripts/setup-monitoring.sh [alert-email]
#        Without an email the alerts go to the account gcloud is logged in with.
#
# Safe to run again: everything is found by name and updated in place. Nothing here costs money at this
# volume: user-defined log-based metrics, dashboards, alert policies and uptime checks are inside the free tier.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${GCP_PROJECT_ID:?Set GCP_PROJECT_ID in .env}"
PROJECT="$GCP_PROJECT_ID"
REGION="${GCP_REGION:-europe-west3}"
SERVICE="${CLOUD_RUN_SERVICE:-site-visit-copilot}"
EMAIL="${1:-${ALERT_EMAIL:-$(gcloud config get-value account 2>/dev/null)}}"
PREFIX="svc"
TITLE="Site Visit Copilot"
DIR="ops/monitoring"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

api() { # api METHOD PATH [json-file]
  local method="$1" path="$2" body="${3:-}"
  curl -sS --fail-with-body -X "$method" "https://monitoring.googleapis.com/v3/projects/$PROJECT/$path" \
    -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "Content-Type: application/json" \
    ${body:+--data-binary "@$body"}
}

echo "Project $PROJECT, service $SERVICE, alerts to $EMAIL"

# ---------------------------------------------------------------------------------------------------------
# 1. Log-based metrics
# ---------------------------------------------------------------------------------------------------------
BASE="resource.type=\"cloud_run_revision\" AND resource.labels.service_name=\"$SERVICE\""

metric() { # metric NAME DESCRIPTION FILTER KIND(counter|ms) [label=jsonField ...]
  local name="${PREFIX}_$1" description="$2" filter="$3" kind="$4"; shift 4
  local file="$WORK/$name.yaml"
  {
    printf 'description: "%s"\n' "$description"
    printf "filter: '%s'\n" "$BASE AND $filter"
    echo "metricDescriptor:"
    echo "  metricKind: DELTA"
    if [ "$kind" = "ms" ]; then echo "  valueType: DISTRIBUTION"; echo "  unit: ms"; else echo "  valueType: INT64"; echo '  unit: "1"'; fi
    if [ "$#" -gt 0 ]; then
      echo "  labels:"
      for pair in "$@"; do printf '    - key: %s\n      valueType: STRING\n' "${pair%%=*}"; done
      echo "labelExtractors:"
      for pair in "$@"; do printf '  %s: EXTRACT(jsonPayload.%s)\n' "${pair%%=*}" "${pair#*=}"; done
    fi
    if [ "$kind" = "ms" ]; then
      echo "valueExtractor: EXTRACT(jsonPayload.durationMs)"
      echo "bucketOptions:"
      echo "  exponentialBuckets: { numFiniteBuckets: 30, growthFactor: 1.5, scale: 10 }"
    fi
  } > "$file"
  if gcloud logging metrics describe "$name" --project "$PROJECT" >/dev/null 2>&1; then
    gcloud logging metrics update "$name" --project "$PROJECT" --config-from-file "$file" >/dev/null
    echo "  updated metric $name"
  else
    gcloud logging metrics create "$name" --project "$PROJECT" --config-from-file "$file" >/dev/null
    echo "  created metric $name"
  fi
}

echo "Log-based metrics:"
metric http_requests   "API and webhook requests, by route and status class"   'jsonPayload.event="http_request"'                          counter route=route status_class=statusClass
metric http_latency    "Duration of API and webhook requests in ms"            'jsonPayload.event="http_request"'                          ms      route=route
metric gemini_calls    "Gemini calls, by step, model, outcome and error kind"  'jsonPayload.event="gemini_call"'                           counter step=step model=model outcome=outcome error_kind=errorKind
metric gemini_latency  "Duration of Gemini calls in ms, retries included"      'jsonPayload.event="gemini_call"'                           ms      step=step model=model
metric gemini_retries  "Gemini calls that had to be retried, by error kind"    'jsonPayload.event="gemini_retry"'                          counter error_kind=errorKind model=model
metric runs            "Pipeline runs that ended, by outcome, scope and step"  'jsonPayload.event=("run_completed" OR "run_failed")'       counter outcome=event scope=scope step=step
metric run_duration    "Duration of completed pipeline runs in ms"             'jsonPayload.event="run_completed"'                         ms      scope=scope
metric step_duration   "Duration of pipeline steps in ms"                      'jsonPayload.event="step_completed"'                        ms      step=step
metric errors          "Log lines at ERROR or above, by event"                 'severity>=ERROR'                                           counter event=event

# ---------------------------------------------------------------------------------------------------------
# 2. Uptime check on /api/health. It also fails when ClickHouse cannot be reached.
# ---------------------------------------------------------------------------------------------------------
URL="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"
HOST="${URL#https://}"
UPTIME_NAME="$TITLE health"
UPTIME_ID="$(gcloud monitoring uptime list-configs --project "$PROJECT" --filter "displayName=\"$UPTIME_NAME\"" --format 'value(name)' | head -n1)"
if [ -z "$UPTIME_ID" ]; then
  gcloud monitoring uptime create "$UPTIME_NAME" --project "$PROJECT" \
    --resource-type=uptime-url --resource-labels="host=$HOST,project_id=$PROJECT" \
    --protocol=https --path=/api/health --period=5 --timeout=10 \
    --matcher-content='"clickhouseReachable":true' --matcher-type=contains-string >/dev/null
  UPTIME_ID="$(gcloud monitoring uptime list-configs --project "$PROJECT" --filter "displayName=\"$UPTIME_NAME\"" --format 'value(name)' | head -n1)"
  echo "Created uptime check for https://$HOST/api/health"
else
  echo "Uptime check already exists"
fi
CHECK_ID="${UPTIME_ID##*/}"

# ---------------------------------------------------------------------------------------------------------
# 3. Notification channel (email)
# ---------------------------------------------------------------------------------------------------------
CHANNEL="$(api GET "notificationChannels?filter=$(printf 'type="email" AND labels.email_address="%s"' "$EMAIL" | python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read()))')" \
  | python3 -c 'import sys,json;c=json.load(sys.stdin).get("notificationChannels",[]);print(c[0]["name"] if c else "")')"
if [ -z "$CHANNEL" ]; then
  printf '{"type":"email","displayName":"%s alerts","labels":{"email_address":"%s"}}' "$TITLE" "$EMAIL" > "$WORK/channel.json"
  CHANNEL="$(api POST notificationChannels "$WORK/channel.json" | python3 -c 'import sys,json;print(json.load(sys.stdin)["name"])')"
  echo "Created email channel"
else
  echo "Email channel already exists"
fi

render() { # render SOURCE TARGET: fills the placeholders of a template
  sed -e "s|__PROJECT__|$PROJECT|g" -e "s|__SERVICE__|$SERVICE|g" -e "s|__CHANNEL__|$CHANNEL|g" -e "s|__CHECK_ID__|$CHECK_ID|g" -e "s|__URL__|$URL|g" "$1" > "$2"
}

# ---------------------------------------------------------------------------------------------------------
# 4. Dashboard
# ---------------------------------------------------------------------------------------------------------
render "$DIR/dashboard.json" "$WORK/dashboard.json"
DASHBOARD="$(gcloud monitoring dashboards list --project "$PROJECT" --filter "displayName=\"$TITLE\"" --format 'value(name)' | head -n1)"
if [ -n "$DASHBOARD" ]; then
  # An update must carry the current etag.
  ETAG="$(gcloud monitoring dashboards describe "$DASHBOARD" --project "$PROJECT" --format 'value(etag)')"
  python3 - "$WORK/dashboard.json" "$ETAG" <<'PY'
import json, sys
path, etag = sys.argv[1], sys.argv[2]
doc = json.load(open(path)); doc["etag"] = etag
json.dump(doc, open(path, "w"))
PY
  gcloud monitoring dashboards update "$DASHBOARD" --project "$PROJECT" --config-from-file "$WORK/dashboard.json" >/dev/null
  echo "Updated dashboard"
else
  gcloud monitoring dashboards create --project "$PROJECT" --config-from-file "$WORK/dashboard.json" >/dev/null
  DASHBOARD="$(gcloud monitoring dashboards list --project "$PROJECT" --filter "displayName=\"$TITLE\"" --format 'value(name)' | head -n1)"
  echo "Created dashboard"
fi

# ---------------------------------------------------------------------------------------------------------
# 5. Alert policies. A metric that was created a moment ago can take a few minutes to be known to
#    Cloud Monitoring, so a refused policy is tried again.
# ---------------------------------------------------------------------------------------------------------
echo "Alert policies:"
for template in "$DIR"/alerts/*.json; do
  file="$WORK/$(basename "$template")"
  render "$template" "$file"
  name="$(python3 -c 'import sys,json;print(json.load(open(sys.argv[1]))["displayName"])' "$file")"
  existing="$(gcloud monitoring policies list --project "$PROJECT" --filter "displayName=\"$name\"" --format 'value(name)' | head -n1)"
  for attempt in 1 2 3 4 5 6; do
    if [ -n "$existing" ]; then
      if gcloud monitoring policies update "$existing" --project "$PROJECT" --policy-from-file "$file" >/dev/null 2>"$WORK/err"; then echo "  updated: $name"; break; fi
    else
      if gcloud monitoring policies create --project "$PROJECT" --policy-from-file "$file" >/dev/null 2>"$WORK/err"; then echo "  created: $name"; break; fi
    fi
    if [ "$attempt" = 6 ]; then echo "  FAILED: $name"; cat "$WORK/err"; exit 1; fi
    echo "  $name: not accepted yet, trying again in 60 seconds"
    sleep 60
  done
done

echo
echo "Dashboard: https://console.cloud.google.com/monitoring/dashboards/builder/${DASHBOARD##*/}?project=$PROJECT"
echo "Alerts:    https://console.cloud.google.com/monitoring/alerting?project=$PROJECT"
echo "Logs:      https://console.cloud.google.com/logs/query;query=resource.labels.service_name%3D%22$SERVICE%22?project=$PROJECT"
