#!/usr/bin/env bash
# Creates the ClickHouse database and tables from packages/server/db/schema.sql.
# The database name comes from CLICKHOUSE_DATABASE in the env file, so staging gets its own set of tables.
# Every statement is "create if missing", so this is safe to run again and never touches existing rows.
#
# Needs: Node 22 and the CLICKHOUSE_* values in the env file.
# Usage: ./scripts/apply-schema.sh [production|staging]
set -euo pipefail
. "$(dirname "$0")/_common.sh" "$@"
: "${CLICKHOUSE_URL:?Set CLICKHOUSE_URL in $ENV_PATH}" "${CLICKHOUSE_PASSWORD:?Set CLICKHOUSE_PASSWORD in $ENV_PATH}"
export CLICKHOUSE_URL CLICKHOUSE_PASSWORD CLICKHOUSE_USER="${CLICKHOUSE_USER:-default}" CLICKHOUSE_DATABASE="${CLICKHOUSE_DATABASE:-site_visit_copilot}"

# The password travels in a request header, read from the environment. It is never on a command line.
node --input-type=module -e '
import { readFileSync } from "node:fs";
const { CLICKHOUSE_URL: url, CLICKHOUSE_USER: user, CLICKHOUSE_PASSWORD: password, CLICKHOUSE_DATABASE: database } = process.env;
if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error("CLICKHOUSE_DATABASE may only hold letters, digits and _.");
const statements = readFileSync("packages/server/db/schema.sql", "utf8")
  .replace(/--.*$/gm, "")
  .replaceAll(/\bsite_visit_copilot\b/g, database)
  .split(";").map((statement) => statement.trim()).filter(Boolean);
for (const statement of statements) {
  const response = await fetch(url, { method: "POST", headers: { "X-ClickHouse-User": user, "X-ClickHouse-Key": password }, body: statement });
  if (!response.ok) throw new Error(`ClickHouse answered ${response.status} for: ${statement.slice(0, 80)}...\n${await response.text()}`);
}
console.log(`${statements.length} statements applied to database ${database}`);
'
