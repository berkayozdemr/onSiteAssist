# Customer data: what is stored, for how long, backups and deletion

The app holds personal data of homeowners in the EU: photos of their home, what was said during the visit, and their phone number. This page says where it is, how long it stays, how it is deleted and how it is backed up.

This covers the technical side. It is not legal advice. The list at the end names what a company still has to settle with its data protection officer before real customers.

## What is stored, and where

| Data | Where | Region |
| --- | --- | --- |
| Visits, checklist answers, transcript text, extracted facts, homeowner phone number, homeowner chat | ClickHouse Cloud, tables with a `visit_id` | The region of the ClickHouse service. Check it is in the EU. |
| Photos | Google Cloud Storage bucket `GCS_BUCKET`, under `visits/<visit id>/` | Frankfurt (europe-west3) |
| Staff phone numbers, names and roles | ClickHouse, table `users` | as above |
| Keys | Google Secret Manager | Google-managed |
| Logs | Google Cloud Logging, 30 days | No phone numbers, names, message text or photos. The logger removes them (`packages/server/src/log.ts`). |

Other companies that receive personal data while the app works:

| Company | What it gets | Why |
| --- | --- | --- |
| Google (Gemini API) | Photos and transcript text | Reading photos, filling the checklist |
| Vonage | Homeowner and staff phone numbers, message text, photos sent on WhatsApp | SMS, WhatsApp, sign-in codes |
| Gradium | Voice recordings of the consultant | Speech to text |
| Google Maps Platform | The address | Roof data |
| Tavily | Device brand and model only | Nameplate lookups. No personal data. |

## How long data is kept

Set `DATA_RETENTION_DAYS` in `.env` and deploy. A visit is then deleted completely that many days after it was created: its photos, and its rows in every table. A nightly job at 03:00 Berlin time does it (`POST /internal/retention/sweep`, called by Cloud Scheduler, set up by `scripts/setup-run-queue.sh`).

**There is no default.** Until you set a number, nothing is deleted by age. How long you may or must keep a visit depends on your contracts and on tax and warranty rules, so it is a decision for the company. A common shape: keep the visit until the offer is closed, copy what you need into your own system of record, and delete here after 90 to 180 days.

The sample visit is not customer data and is never swept.

Each sweep logs `retention_sweep` with how many visits it deleted. A visit that could not be deleted logs `retention_failed` and is tried again the next night.

## Deleting on request

When a homeowner asks for their data to be deleted, an admin can delete it at once. Both calls need an admin session.

| What | Call |
| --- | --- |
| One visit | `DELETE /api/admin/visits/<visit id>` |
| Everything of one homeowner | `POST /api/admin/erase-homeowner` with `{ "phone": "+49..." }`. Deletes every visit with that homeowner phone number. |

From the browser, signed in as an admin, open the console on the app's page and run:

```js
await fetch("/api/admin/erase-homeowner", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: "+491701234567" }) }).then((r) => r.json())
```

The answer says how many visits were deleted. The log has one `visit_erased` line per visit with the visit id and the reason, and no personal data. A button for this in the app is not built yet.

What deletion does (`packages/server/src/privacy/erase.ts`): the photo files go first, then the rows in `photos`, `transcript_segments`, `facts`, `answers`, `slot_assignments`, `flags`, `progress_events`, `outreach`, `llm_calls`, `visit_closures` and `visits`. A new table with a `visit_id` column has to be added to `VISIT_TABLES` in `partners/clickhouse.ts`.

What stays for a while after a deletion, and for how long:

- **Backups.** Our nightly backups keep 30 days, and ClickHouse Cloud keeps its own backups for the period of your plan. A deleted visit is gone from them when they expire. If a backup is restored within that time, run the deletion again.
- **Deleted photo files.** Cloud Storage keeps a deleted file recoverable for 7 days by default (soft delete), then removes it.
- **ClickHouse.** Deleted rows are invisible at once and are physically removed when ClickHouse next merges the table's parts, usually within hours.
- **The other companies above** keep data by their own terms. Check each one's retention and switch off any use of your data for their training.

Staff are removed on the Admin page. The `users` table keeps the history of changes: to erase a former employee's number completely, delete their rows in the ClickHouse console (`DELETE FROM users WHERE phone = '...'`).

## Backups

| What | How | Kept |
| --- | --- | --- |
| ClickHouse, by ClickHouse Cloud | Automatic, managed by ClickHouse. See Backups on the service's page in the ClickHouse Cloud console for the schedule and how long your plan keeps them. | By plan |
| ClickHouse, our own copy | `.github/workflows/backup.yml`, every night at 02:30 UTC. One compressed file per table plus the table definitions, in the bucket `BACKUP_BUCKET` in our own Google project. Set up once with `scripts/setup-backups.sh`. By hand: `./scripts/backup-clickhouse.sh`. | 30 days |
| Photos | Cloud Storage stores every file redundantly. A file deleted by mistake can be restored for 7 days (soft delete). There is no second copy in another place. | 7 days after deletion |

A failed nightly backup shows as a failed "Backup" run on the repository's Actions page, and GitHub emails whoever last changed the workflow file.

### Restoring

The quickest way back after a mistake is ClickHouse Cloud's own restore, in the console: it brings the whole service back to a backup as a new service. Point `CLICKHOUSE_URL` at it and deploy.

To restore one table from our own backup into an empty table:

```bash
set -a; . ./.env; set +a
BACKUP=gs://$BACKUP_BUCKET/$CLICKHOUSE_DATABASE/2026-11-29T0230Z     # pick a folder: gcloud storage ls gs://$BACKUP_BUCKET/$CLICKHOUSE_DATABASE/
gcloud storage cat "$BACKUP/visits.native.gz" | curl --fail-with-body \
  -H "X-ClickHouse-User: $CLICKHOUSE_USER" -H "X-ClickHouse-Key: $CLICKHOUSE_PASSWORD" -H "Content-Encoding: gzip" \
  --data-binary @- "$CLICKHOUSE_URL/?database=$CLICKHOUSE_DATABASE&query=INSERT%20INTO%20visits%20FORMAT%20Native"
```

The `.sql` file next to each table holds its `CREATE TABLE` statement, for the case that the table itself is gone. Restoring into a table that still has rows adds the rows a second time. The app reads the latest row per key, so it keeps working, but restore into an empty table when you can.

Try a restore into the staging database once, before you need it.

## Still to settle before real customers

| Topic | What is needed |
| --- | --- |
| Contracts | A data processing agreement with Google Cloud, ClickHouse, Vonage and Gradium, and a check of where each one processes data. |
| Gemini | Use a paid tier or Vertex AI in an EU region under the Cloud data processing terms. Free-tier Gemini API traffic may be used to improve Google's products. |
| Telling the homeowner | A privacy notice on the homeowner page and in the first message: who processes what, why, for how long, and how to ask for deletion. |
| Retention period | Decide the number and set `DATA_RETENTION_DAYS`. |
| Who sees what | Every signed-in user sees every visit. Visits need to belong to a company or a user. |
| Records | An entry in the record of processing activities, and an assessment of whether photos of homes need a data protection impact assessment. |
