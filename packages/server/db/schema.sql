-- Site Visit Copilot: ClickHouse tables.
--
-- Apply with:  clickhouse client --host <host> --secure --password <password> --multiquery < packages/server/db/schema.sql
-- or paste into the ClickHouse Cloud SQL console. Every statement is safe to run again.
--
-- Rules:
--   * Rows are only ever added. A changed answer is a new row with a higher `version`, read with
--     argMax(..., version) or ORDER BY version DESC LIMIT 1 BY item_id, part_id.
--   * Column names are the snake_case form of the fields in packages/shared/schemas.ts.
--   * Nested values are JSON text in String columns (value_json, source_json, evidence_json).
--   * Everything carries visit_id, so the server holds no state of its own.

CREATE DATABASE IF NOT EXISTS site_visit_copilot;

-- One row per visit.
CREATE TABLE IF NOT EXISTS site_visit_copilot.visits
(
    visit_id        String,
    checklist_json  String,
    homeowner_phone Nullable(String),
    created_at      DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY visit_id;

-- The name shown in the visit list. Added after the first version of the table.
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS name Nullable(String);

-- The house the visit is at: VisitAddress (street, house number, postal code, town, country, latitude, longitude)
-- as JSON. Null for a visit created without an address.
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS address_json Nullable(String);

-- Visits a CRM pushes in through the integration API (packages/server/src/integrations). A changed appointment
-- is a new row with a later updated_at; the row with the latest ifNull(updated_at, created_at) counts.
-- customer_json is { name, email, language }, assignee_json is { phone, name, role }. The server also adds these itself.
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS external_id Nullable(String);
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS integration_id Nullable(String);
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS customer_json Nullable(String);
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS appointment_at Nullable(DateTime64(3, 'UTC'));
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS assignee_json Nullable(String);
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS updated_at Nullable(DateTime64(3, 'UTC'));
-- Who made a visit in the app: a phone number in digits, or the name of the access code used. Only that person,
-- the assignee and the admins see the visit (packages/server/src/visits/access.ts).
ALTER TABLE site_visit_copilot.visits ADD COLUMN IF NOT EXISTS created_by Nullable(String);

-- PhotoRecord. A photo gets a second row once step 2 has analysed it; read the latest by analyzed_at.
CREATE TABLE IF NOT EXISTS site_visit_copilot.photos
(
    visit_id              String,
    photo_id              String,
    file_path             String,
    file_hash             String,
    mime_type             String,
    origin                LowCardinality(String),           -- upload, guided_camera, homeowner
    uploaded_at           DateTime64(3, 'UTC'),
    file_name             Nullable(String),
    category              LowCardinality(Nullable(String)),
    caption               Nullable(String),
    quality_json          Nullable(String),                 -- PhotoQuality
    quality_score         Nullable(Float32),                -- copy of quality.score, for sorting
    usable                Nullable(Bool),                   -- copy of quality.usable
    readable_text_json    String DEFAULT '[]',
    duplicate_of_photo_id Nullable(String),
    model                 Nullable(String),
    analyzed_at           Nullable(DateTime64(3, 'UTC')),
    inserted_at           DateTime64(3, 'UTC') DEFAULT now64(3),
    INDEX idx_file_hash file_hash TYPE bloom_filter GRANULARITY 4
)
ENGINE = MergeTree
ORDER BY (visit_id, photo_id, inserted_at);

-- TranscriptSegment. Voice notes and SMS replies are appended with the next free segment_index.
CREATE TABLE IF NOT EXISTS site_visit_copilot.transcript_segments
(
    visit_id      String,
    segment_index UInt32,
    speaker       String,
    speaker_role  LowCardinality(String),                   -- consultant, homeowner, other, unknown
    text          String,
    time_seconds  Nullable(Float64),
    origin        LowCardinality(String),                   -- meeting, voice_note, sms
    inserted_at   DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (visit_id, segment_index, inserted_at);

-- Fact. One small claim with exactly one source.
CREATE TABLE IF NOT EXISTS site_visit_copilot.facts
(
    visit_id    String,
    fact_id     String,
    key         LowCardinality(String),
    value       String,
    confidence  Float32,
    source_type LowCardinality(String),                     -- photo, transcript, web, measurement
    source_ref  String,                                     -- photo_id, segment_index or url
    quote       Nullable(String),                           -- transcript facts only
    source_json String,                                     -- the full FactSource
    supersedes  Nullable(String),
    run_id      Nullable(String),
    created_at  DateTime64(3, 'UTC')
)
ENGINE = MergeTree
ORDER BY (visit_id, fact_id);

-- Answer. One row per version. part_id is '' except for photo slots.
CREATE TABLE IF NOT EXISTS site_visit_copilot.answers
(
    visit_id          String,
    item_id           String,
    part_id           String DEFAULT '',
    version           UInt32,
    type              LowCardinality(String),               -- Radio, Checkbox, Freetext, Image, Signature
    value_json        Nullable(String),
    alternatives_json Nullable(String),
    status            LowCardinality(String),               -- filled, needs_human, missing, conflict, hidden
    confidence        Float32,
    evidence_fact_ids Array(String),
    source            LowCardinality(String),               -- ai, human
    note              Nullable(String),
    run_id            Nullable(String),
    created_at        DateTime64(3, 'UTC')
)
ENGINE = MergeTree
ORDER BY (visit_id, item_id, part_id, version);

-- Which photos step 3 put into which slot, per run.
CREATE TABLE IF NOT EXISTS site_visit_copilot.slot_assignments
(
    visit_id   String,
    run_id     String,
    item_id    String,
    part_id    String,
    photo_ids  Array(String),
    reason     Nullable(String),
    created_at DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (visit_id, item_id, part_id, created_at);

-- Flag. The flags of the latest run_id are the current ones.
CREATE TABLE IF NOT EXISTS site_visit_copilot.flags
(
    visit_id          String,
    run_id            String,
    rule_id           LowCardinality(String),
    level             LowCardinality(String),               -- high, medium, info
    text              String,
    evidence_json     String,
    evidence_fact_ids Array(String),
    source_url        Nullable(String),
    created_at        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (visit_id, created_at, rule_id);

-- ProgressEvent. The live stream reads these rows, so any server copy can serve it.
CREATE TABLE IF NOT EXISTS site_visit_copilot.progress_events
(
    visit_id   String,
    run_id     String,
    seq        UInt32,
    type       LowCardinality(String),
    step       LowCardinality(Nullable(String)),
    event_json String,                                      -- the full ProgressEvent
    at         DateTime64(3, 'UTC')
)
ENGINE = MergeTree
ORDER BY (visit_id, run_id, seq);

-- OutreachRequest. One row per status change; read the latest by updated_at.
CREATE TABLE IF NOT EXISTS site_visit_copilot.outreach
(
    visit_id          String,
    request_id        String,
    item_id           String,
    part_id           Nullable(String),
    token             String,
    message           String,
    status            LowCardinality(String),               -- draft, sent, delivered, answered, expired, failed
    homeowner_phone   Nullable(String),
    vonage_message_id Nullable(String),
    created_at        DateTime64(3, 'UTC'),
    expires_at        DateTime64(3, 'UTC'),
    updated_at        DateTime64(3, 'UTC') DEFAULT now64(3),
    INDEX idx_token token TYPE bloom_filter GRANULARITY 4
)
ENGINE = MergeTree
ORDER BY (visit_id, request_id, updated_at);

-- WhatsApp chatbot: the channel a request went out on (whatsapp or sms) and the chat state as JSON
-- (OutreachChat). The server also adds these two columns itself when it starts.
ALTER TABLE site_visit_copilot.outreach ADD COLUMN IF NOT EXISTS channel Nullable(String);
ALTER TABLE site_visit_copilot.outreach ADD COLUMN IF NOT EXISTS chat_json Nullable(String);
-- Pre-visit prep: the place of a request in the questions asked before the visit, as JSON (OutreachPrep).
-- Added by the server itself as well.
ALTER TABLE site_visit_copilot.outreach ADD COLUMN IF NOT EXISTS prep_json Nullable(String);

-- The people who may sign in with their phone, and their roles (users.ts). Rows are only added: the newest
-- row of a phone number counts, and removed = true takes the number out. The server also creates this table
-- itself when it starts.
CREATE TABLE IF NOT EXISTS site_visit_copilot.users
(
    phone      String,                                      -- digits only, with country code
    name       Nullable(String),
    role       LowCardinality(String),                      -- admin, installer, consultant
    removed    Bool DEFAULT false,
    updated_by Nullable(String),                            -- the admin's phone, or "admin-code"
    updated_at DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (phone, updated_at);

-- Lets a CRM name a user by email address when it assigns a visit. Nobody signs in with it.
ALTER TABLE site_visit_copilot.users ADD COLUMN IF NOT EXISTS email Nullable(String);

-- CRM integrations (integrations/directory.ts). Rows are only added: the newest row of an integration counts, and
-- revoked = true switches its key off. key_hash is the SHA-256 of the API key; the key itself is never stored.
-- webhook_secret is stored readable, because the server signs every webhook with it.
CREATE TABLE IF NOT EXISTS site_visit_copilot.integrations
(
    integration_id String,
    name           String,
    key_hash       String,
    key_prefix     String,                                  -- the first characters of the key, to tell keys apart
    webhook_url    Nullable(String),
    webhook_secret Nullable(String),
    events         Array(String),                           -- visit.completed, visit.reopened, visit.items_changed, visit.checklist_exported
    auto_prep      Bool DEFAULT false,                      -- send the pre-visit questions by itself
    prep_days_before Nullable(UInt8),                       -- that many days before the appointment; null = when it comes in
    create_users   Bool DEFAULT false,
    revoked        Bool DEFAULT false,
    created_at     DateTime64(3, 'UTC'),
    updated_by     Nullable(String),
    updated_at     DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (integration_id, updated_at);

-- One row per webhook after its last try, for the Admin page. Kept for 30 days.
CREATE TABLE IF NOT EXISTS site_visit_copilot.webhook_deliveries
(
    delivery_id    String,
    integration_id String,
    visit_id       Nullable(String),
    event          LowCardinality(String),
    ok             Bool,
    status         Nullable(UInt16),
    attempts       UInt8,
    error          Nullable(String),
    at             DateTime64(3, 'UTC')
)
ENGINE = MergeTree
ORDER BY (integration_id, at)
TTL toDateTime(at) + INTERVAL 30 DAY;

-- Settings an admin can change in the app (settings.ts). Rows are only added: the newest row of a key counts,
-- and the rows together are the record of who changed what. The server also creates this table itself when it starts.
CREATE TABLE IF NOT EXISTS site_visit_copilot.settings
(
    key        String,                                      -- a key of AppSettingsSchema (packages/shared/settingsApi.ts)
    value      String,                                      -- JSON, or {"$reset":true} for "back to the default"
    updated_by Nullable(String),
    updated_at DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (key, updated_at);

-- One row per Gemini call: tokens and cost per visit and per step.
CREATE TABLE IF NOT EXISTS site_visit_copilot.llm_calls
(
    visit_id      Nullable(String),
    run_id        Nullable(String),
    step          LowCardinality(String),
    model         LowCardinality(String),
    input_tokens  UInt32,
    output_tokens UInt32,
    duration_ms   UInt32,
    at            DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY at;

-- Cached web lookups: one guidance link per risk rule, and nameplate lookups.
CREATE TABLE IF NOT EXISTS site_visit_copilot.web_lookups
(
    cache_key    String,                                    -- "rule:<rule_id>" or "nameplate:<brand> <model>"
    query        String,
    results_json String,
    at           DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (cache_key, at);

-- Test harness: one row per eval run and one per scored item.
CREATE TABLE IF NOT EXISTS site_visit_copilot.eval_runs
(
    eval_run_id      String,
    pipeline_version String,
    test_visit       String,
    visit_id         String,
    started_at       DateTime64(3, 'UTC'),
    finished_at      Nullable(DateTime64(3, 'UTC')),
    summary_json     Nullable(String)
)
ENGINE = MergeTree
ORDER BY (started_at, eval_run_id);

CREATE TABLE IF NOT EXISTS site_visit_copilot.eval_item_results
(
    eval_run_id String,
    test_visit  String,
    item_id     String,
    part_id     String DEFAULT '',
    item_type   LowCardinality(String),
    metric      LowCardinality(String),                     -- value, status, slot, flag, evidence
    expected    String,
    actual      String,
    correct     Bool,
    error_type  LowCardinality(Nullable(String)),
    at          DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (eval_run_id, test_visit, item_id, part_id, metric);

-- The leave-site gate: one row each time a visit is marked done or opened again. The newest row counts.
-- override_reason is set when the consultant left with must-haves open; open_gaps_json lists those (LeaveGap[]).
-- The server also creates this table on start (NEWER_COLUMNS in partners/clickhouse.ts).
CREATE TABLE IF NOT EXISTS site_visit_copilot.visit_closures
(
    visit_id        String,
    status          LowCardinality(String),                 -- done, open
    override_reason Nullable(String),
    open_gaps_json  String DEFAULT '[]',
    at              DateTime64(3, 'UTC')
)
ENGINE = MergeTree
ORDER BY (visit_id, at);
