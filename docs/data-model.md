# Data model

Two layers: the **contracts** in `packages/shared` that every part of the code builds against, and the **ClickHouse tables** in `packages/server/db/schema.sql` that store them.

## The evidence chain

```mermaid
flowchart LR
  P["PhotoRecord"] --> F["Fact<br/>key = value<br/>exactly one source"]
  T["TranscriptSegment"] --> F
  W["Web page"] --> F
  M["Measurement"] --> F
  F --> A["Answer<br/>versioned, points at facts"]
  F --> FL["Flag<br/>points at facts"]
  A --> O["Output<br/>the filled checklist"]
  FL --> O
```

Every answer and every flag points at facts, and every fact has exactly one source: a photo, a transcript segment with an exact quote, a web page, or a measurement taken on site. That is why the app can always show where an answer comes from.

## Contracts

All are Zod schemas in `packages/shared/schemas.ts` unless another file is named. The TypeScript types are derived from them, so the server, the web app and the eval runner cannot drift apart.

| Contract | What it is | Written by |
| --- | --- | --- |
| `Checklist` | Reonic's checklist template: blocks, segments, items, parts, show and hide rules. `checklist.types.ts`, from Reonic, unchanged | Reonic |
| `FlatChecklist` | The same checklist as flat lists of items and photo slots, each with its chain of show and hide rules. `flat.ts` | Step 1 |
| `PhotoRecord` | One photo: file, origin (`upload`, `guided_camera`, `homeowner`), category, caption, quality with issues (`blur`, `dark`, `glare`, `finger`, `partly_hidden`), readable text such as a meter number | Upload, then step 2 |
| `TranscriptSegment` | One sentence of the conversation: index, speaker, speaker role, text, time, origin (`meeting`, `voice_note`, `sms`) | Upload, voice notes, homeowner replies |
| `Fact` | One small claim: `key`, `value`, `confidence`, one `source`, and `supersedes` when a later statement replaces an earlier one | Steps 2 and 4, web lookups, measurements |
| `FACT_KEYS` | The only 68 keys a fact may use, in seven groups (wishes, building, roof, electrical, heating, heat pump site, customer), with the kind (`boolean`, `enum`, `number`, `text`), the allowed values and the unit of each. `factKeys.ts` | Fixed in code |
| `Answer` | One versioned answer per item, or per photo slot for Image items: value, status, confidence, the fact ids it rests on, source (`ai` or `human`), and the other side when sources disagree | Steps 5 and 6, human edits |
| `Flag` | One risk flag: rule id, level (`high`, `medium`, `info`), one sentence for the planner, evidence, optional guidance link | Step 7 |
| `Output` | The filled checklist plus flags, keyed by Reonic's item ids. This is what the export returns | Step 8 |
| `ProgressEvent` | One line of live progress of a run | `pipeline/run.ts` |
| `Measurement` | A distance marked in a photo, roof data, or a typed value, with its tolerance. `measure.ts` | The measuring tool |
| `Feasibility` | The on-site verdict on meter cabinet, heat pump placement and PV size. Worked out on every read, never stored. `feasibility.ts` | `feasibility/verdict.ts` |
| `OutreachRequest` | One question to the homeowner and its state | The homeowner loop |
| `VisitClosure` | The visit was marked done, with the reason when must-haves were open. `leaveGate.ts` | The final check |

### Status

The status of an item or photo slot is set by code in `pipeline/status.ts`, never by the model.

| Status | Rule |
| --- | --- |
| `filled` | Has a value, has evidence, confidence at or above the threshold (0.7 by default), and the sources agree |
| `needs_human` | Has a value but low confidence, or the only photo is poor, or the item is a signature |
| `missing` | Visible, and no fact supports any value, or a photo slot has no photo |
| `conflict` | Two sources support different values. Both sides are kept, one is pre-selected |
| `hidden` | A show or hide rule of the checklist hides it. Never reported as missing |

### Fact values

Fact values are always strings: `yes` or `no` for booleans, one of the listed values for enums, plain digits for numbers (the unit is fixed per key), short English text otherwise. `isValidFactValue` checks this, and a fact that fails is dropped before it is stored.

### Five rules that hold everywhere

1. Items and parts are identified by their Reonic ids, never by title, because titles repeat.
2. A fact has exactly one source. Answers and flags point at facts.
3. Steps 5 to 7 only read facts. They never see a raw photo or raw transcript text.
4. Status is set by code, never by the model.
5. Rows are only ever added. A changed answer is a new row with a higher `version`, and a human answer always wins.

### The output JSON

`GET /api/visits/:id/export` returns the `Output`. A shortened example:

```json
{
  "visitId": "v_sample",
  "runId": "r_...",
  "generatedAt": "2026-11-28T16:30:00.000Z",
  "items": {
    "<Reonic item id>": {
      "type": "Radio",
      "title": "Tile type",
      "status": "conflict",
      "confidence": 0.9,
      "source": "ai",
      "value": { "partId": "<part id>", "text": "Frankfurt pan tile" },
      "evidence": [
        { "type": "photo", "photoId": "p_03", "fact": "tile_type = frankfurt_pan" }
      ],
      "alternatives": [
        { "value": { "partId": "<part id>", "text": "Beaver tail" },
          "evidence": [ { "type": "transcript", "segment": 212, "speakerRole": "homeowner", "quote": "They're beaver tails, I think." } ] }
      ]
    },
    "<Reonic item id>": {
      "type": "Image",
      "title": "Photos of the meter cabinet",
      "parts": { "<part id>": { "title": "Open meter cabinet", "status": "filled", "photoIds": ["p_05"], "source": "ai" } }
    }
  },
  "flags": [
    { "ruleId": "old_meter_cabinet", "level": "high", "text": "Old meter cabinet on a wooden board ...", "evidence": [ "..." ] }
  ],
  "keyFactConflicts": []
}
```

`keyFactConflicts` lists disagreements between sources on four key facts (heating fuel, roof material, main fuse rating, hot water supply), also when no checklist item asks for them.

A complete example is `packages/shared/fixtures/sample.output.json`. The exact shape is `OutputSchema`.

## ClickHouse tables

Database `site_visit_copilot`. All tables use the `MergeTree` engine.

Rules of the schema:

- **Rows are only added.** The current state is the newest row: the highest `version` of an answer, the latest `updated_at` of a user or a setting. Older rows are the audit trail.
- Column names are the snake_case form of the contract fields.
- Nested values are JSON text in `String` columns (`value_json`, `source_json`, `evidence_json`).
- Everything carries `visit_id`, so the server holds no state of its own.
- The server adds newer tables and columns itself when it starts, so an older database keeps working.

| Table | One row per | Holds |
| --- | --- | --- |
| `visits` | visit, and per change for a visit from a CRM | Checklist template, name, address, homeowner phone, creator, and for CRM visits the external id, customer, appointment and assignee |
| `photos` | photo, and a second one once it is analysed | File path and hash, origin, category, caption, quality, readable text, which photo it duplicates |
| `transcript_segments` | sentence | Speaker, role, text, time, origin |
| `facts` | fact | Key, value, confidence, source type and reference, quote, what it supersedes |
| `answers` | version of an answer | Value, alternatives, status, confidence, fact ids, source, note, run |
| `slot_assignments` | photo slot, per run | Item, part, the photos put into it, reason |
| `flags` | flag, per run | Rule, level, text, evidence |
| `progress_events` | progress line of a run | Step, state, message. The live stream reads these rows, so any server copy can serve it |
| `outreach` | status change of a homeowner request | Item, channel, message, link token, chat state, pre-visit state |
| `visit_closures` | time a visit was marked done or opened again | Who, when, the reason for leaving with gaps, the open gaps |
| `users` | change of a user | Phone, name, role, email, removed |
| `settings` | change of a setting | Key, value, who changed it and when |
| `integrations` | change of a CRM integration | Name, SHA-256 of the API key, webhook address and secret, events, switches |
| `webhook_deliveries` | webhook sent | Event, result, kept for 30 days |
| `llm_calls` | Gemini call | Visit, run, step, model, tokens in and out, duration. The source of the cost numbers on the ops page |
| `web_lookups` | cached web lookup | Guidance link per risk rule, nameplate lookups |
| `eval_runs`, `eval_item_results` | eval run per test visit, and scored check | Pipeline version, summary, and per check the expected and actual value |

What is personal data: `visits` (customer name, address, phone), `transcript_segments`, `photos`, `outreach` (messages) and `users` (phone, email). Logs never contain any of it. There is no retention period yet, see [limitations.md](limitations.md).

Without `CLICKHOUSE_URL` the server uses an in-memory store with the same interface (`partners/memoryStore.ts`), which is what the unit tests and a first local start use.
