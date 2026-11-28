#!/usr/bin/env bash
# Copies every table of the ClickHouse database into a storage bucket, one compressed file per table, plus
# the statements that create the tables. Runs every night from .github/workflows/backup.yml, and by hand:
#
#   ./scripts/backup-clickhouse.sh [production|staging]
#
# This is a second copy next to ClickHouse Cloud's own backups, kept in our own Google project for 30 days
# (the bucket deletes older files by itself). Restoring is described in docs/data-protection.md.
#
# Needs: gcloud logged in, curl, and BACKUP_BUCKET plus the CLICKHOUSE_* values, from the environment (the
# nightly workflow) or from the env file. scripts/setup-backups.sh creates the bucket.
set -euo pipefail
if [ -z "${CI:-}" ]; then . "$(dirname "$0")/_common.sh" "$@"; fi
: "${CLICKHOUSE_URL:?}" "${CLICKHOUSE_PASSWORD:?}" "${BACKUP_BUCKET:?Set BACKUP_BUCKET. scripts/setup-backups.sh creates the bucket and names it.}"
USER_NAME="${CLICKHOUSE_USER:-default}"
DATABASE="${CLICKHOUSE_DATABASE:-site_visit_copilot}"
[[ "$DATABASE" =~ ^[A-Za-z0-9_]+$ ]] || { echo "CLICKHOUSE_DATABASE may only hold letters, digits and _."; exit 1; }
STAMP="$(date -u +%Y-%m-%dT%H%MZ)"
TARGET_PATH="gs://$BACKUP_BUCKET/$DATABASE/$STAMP"

# The password goes to curl through a config on stdin, so it is not on a command line or in the process list.
ch() { # ch QUERY [extra curl args]: runs one query against the database
  local query="$1"; shift
  printf 'header = "X-ClickHouse-Key: %s"\n' "$(printf '%s' "$CLICKHOUSE_PASSWORD" | sed 's/\\/\\\\/g; s/"/\\"/g')" | curl -sS --fail-with-body --config - \
    -H "X-ClickHouse-User: $USER_NAME" "$@" --get --data-urlencode "database=$DATABASE" --data-urlencode "query=$query" "$CLICKHOUSE_URL"
}

TABLES="$(ch "SHOW TABLES")"
[ -n "$TABLES" ] || { echo "Database $DATABASE has no tables. Nothing was backed up."; exit 1; }
total=0
for table in $TABLES; do
  [[ "$table" =~ ^[A-Za-z0-9_]+$ ]] || continue
  rows="$(ch "SELECT count() FROM $table")"
  ch "SHOW CREATE TABLE $table FORMAT TSVRaw" | gcloud storage cp - "$TARGET_PATH/$table.sql" --quiet
  # ClickHouse's own binary format, compressed by the server on the way out. It restores exactly, types included.
  ch "SELECT * FROM $table FORMAT Native" -H "Accept-Encoding: gzip" --data-urlencode "enable_http_compression=1" \
    | gcloud storage cp - "$TARGET_PATH/$table.native.gz" --quiet
  echo "$table: $rows rows"
  total=$((total + rows))
done
echo "Backup of $DATABASE written to $TARGET_PATH ($total rows)"
