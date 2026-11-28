#!/usr/bin/env bash
# Creates or updates a monthly budget for the Google project, with email alerts at 50 %, 90 % and 100 % of
# the amount, and one more when the forecast for the month goes over it.
#
# A budget only warns. It never switches anything off. What actually caps the bill is MAX_INSTANCES in
# scripts/deploy.sh and the run queue's limit on parallel runs. Gemini is billed on the key's own account
# (Google AI Studio) unless that key belongs to this project: set a spend limit there too.
#
# The emails go to the billing account's admins, and to the alert email of scripts/setup-monitoring.sh when
# that has run.
#
# Needs: gcloud logged in as someone who may manage budgets on the billing account (Billing Account Costs
#        Manager or Administrator). On a sponsored hackathon account you may not have that. The script then
#        says so and changes nothing.
# Usage: ./scripts/setup-budget.sh 150        the amount, in the billing account's currency
# Cost: nothing.
set -euo pipefail
. "$(dirname "$0")/_common.sh" production
AMOUNT="${1:-${MONTHLY_BUDGET:-}}"
[[ "$AMOUNT" =~ ^[0-9]+$ ]] || { echo "Usage: ./scripts/setup-budget.sh <monthly amount, a whole number>"; exit 1; }
NAME="Site Visit Copilot monthly budget"

ACCOUNT="$(gcloud billing projects describe "$PROJECT" --format 'value(billingAccountName)' 2>/dev/null | sed 's#billingAccounts/##')"
[ -n "$ACCOUNT" ] || { echo "Could not read the billing account of $PROJECT. You need billing access for this. Nothing was changed."; exit 1; }
gcloud services enable billingbudgets.googleapis.com --project "$PROJECT" >/dev/null

FLAGS=(--billing-account "$ACCOUNT" --display-name "$NAME" --budget-amount "$AMOUNT" --filter-projects "projects/$PROJECT"
  --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0 --threshold-rule percent=1.0,basis=forecasted-spend)
# Also to the email channel the monitoring alerts use, when there is one.
CHANNEL="$(gcloud beta monitoring channels list --quiet --project "$PROJECT" --filter 'type="email"' --format 'value(name)' 2>/dev/null | head -n1 || true)"
[ -z "$CHANNEL" ] || FLAGS+=(--notifications-rule-monitoring-notification-channels "$CHANNEL")

EXISTING="$(gcloud billing budgets list --billing-account "$ACCOUNT" --filter "displayName=\"$NAME\"" --format 'value(name)' 2>/dev/null | head -n1 || true)"
if [ -n "$EXISTING" ]; then
  gcloud billing budgets update "$EXISTING" "${FLAGS[@]}" >/dev/null
  echo "Budget updated: $AMOUNT a month for $PROJECT"
else
  gcloud billing budgets create "${FLAGS[@]}" >/dev/null
  echo "Budget created: $AMOUNT a month for $PROJECT"
fi
echo "Alerts at 50 %, 90 % and 100 %, and when the month is forecast to go over."
