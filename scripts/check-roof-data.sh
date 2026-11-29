#!/usr/bin/env bash
# Asks Google for the roof of one known house with the key in .env, and prints what Google answers.
# Use it when "Measure by location" finds nothing: it shows whether the key, the Solar API or the
# Geocoding API is the problem. The key is never printed.
#
# Usage: ./scripts/check-roof-data.sh            a house in Berlin
#        ./scripts/check-roof-data.sh 48.1372 11.5756
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { echo "No .env found."; exit 1; }
set -a; . ./.env; set +a
: "${GOOGLE_MAPS_API_KEY:?GOOGLE_MAPS_API_KEY is empty in .env}"

LAT="${1:-52.45722}"
LNG="${2:-13.29076}"
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

show() { # label, http status
  if [ "$2" = "200" ]; then echo "  $1: OK"; else echo "  $1: HTTP $2"; grep -E '"(status|message|reason|error_message)"' "$OUT" | sed 's/^ */    /' | head -5; fi
}

echo "Solar API at $LAT,$LNG"
CODE="$(curl -sS -o "$OUT" -w '%{http_code}' -G "https://solar.googleapis.com/v1/buildingInsights:findClosest" \
  --data-urlencode "location.latitude=$LAT" --data-urlencode "location.longitude=$LNG" \
  --data-urlencode "requiredQuality=BASE" --data-urlencode "experiments=EXPANDED_COVERAGE" --data-urlencode "key=$GOOGLE_MAPS_API_KEY")"
show "widest coverage (BASE with EXPANDED_COVERAGE)" "$CODE"
CODE="$(curl -sS -o "$OUT" -w '%{http_code}' -G "https://solar.googleapis.com/v1/buildingInsights:findClosest" \
  --data-urlencode "location.latitude=$LAT" --data-urlencode "location.longitude=$LNG" \
  --data-urlencode "requiredQuality=LOW" --data-urlencode "key=$GOOGLE_MAPS_API_KEY")"
show "plain request (LOW)" "$CODE"
[ "$CODE" = "200" ] && grep -E '"(imageryQuality|maxArrayPanelsCount)"' "$OUT" | sed 's/^ */    /' | head -2

echo "Geocoding API (only needed when an address is typed into the roof lookup)"
CODE="$(curl -sS -o "$OUT" -w '%{http_code}' -G "https://maps.googleapis.com/maps/api/geocode/json" \
  --data-urlencode "address=Unter den Linden 77, Berlin" --data-urlencode "region=de" --data-urlencode "key=$GOOGLE_MAPS_API_KEY")"
if grep -q '"status" *: *"OK"' "$OUT"; then echo "  OK"; else echo "  HTTP $CODE"; grep -E '"(status|error_message)"' "$OUT" | sed 's/^ */    /'; fi

echo
echo "404 NOT_FOUND on both Solar lines means Google has no building within 50 m of that point."
echo "PERMISSION_DENIED or API_KEY_SERVICE_BLOCKED means the API is not enabled, or the key's API restrictions leave it out."
