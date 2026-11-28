# Test visits and eval runner

How we know the pipeline works: five fictional site visits where the right answers were decided **before**
anything was run, and a runner that scores the pipeline's output against them, check by check.

Everything here runs on plain Node 22.18 or newer. There is nothing to install.

```bash
node eval/validate.ts                              # are the visits consistent? (no model calls)
node eval/run.ts --source oracle                   # self-test: the perfect answer must score 100 %
node eval/run.ts --source empty                    # the floor: nothing filled
node eval/run.ts --api http://localhost:8787       # the real pipeline, through the server
node eval/run.ts --api https://<deployed> --clickhouse --pipeline-version v0.3
node --test eval/test/*.test.ts                    # tests of the scorer itself
```

## The visits

| Visit | Checklist | What it is | What is planted |
| --- | --- | --- | --- |
| `visit-01` | example | Easy modern house. PV and heat pump, photos and conversation agree. | Solar thermal on the roof (info flag). Meter photo and power of attorney each belong in two blocks. Almost everything should be `filled`. |
| `visit-02` | example | Old half-timbered farmhouse, full of risks. | **Asbestos**: corrugated fibre cement roof, "Eternit" in the talk. **Old meter cabinet**: wooden board, screw fuses, Ferraris meter. Service connection box sealed and dark, so the main fuse is unknown. **Blurry** nameplate photo. No hot water tank. Outdoor unit 3 m from the neighbour. 68 cm cellar door. "Not listed, I think". Date of birth unknown. All seven risk flags must fire. |
| `visit-03` | example | Two rented flats. Built around conflicts and gaps. | **Hot water conflict**: "a small heater under the sink" against a photo of a storage tank. **Tile conflict**: "Frankfurt pans" against a beaver tail close-up. **Missing house connection box photo** (locked room). Meter photo with **flash glare**. House photo with a **finger and sun flare**. Timeline changes from "as soon as possible" to "four to six months". A tenant's balcony panel counts as existing PV. Door width is only the owner's guess. |
| `visit-04` | conditional | PV extension, battery and heat pump. Three speakers. | **Heat pump dropped mid-conversation** after the partner objects. Both heat pump blocks must be `hidden`, not `missing`. The boiler and wallbox photos must end up unsorted. Heat pump risk flags must **not** fire. Existing PV and existing wallbox flags must. |
| `visit-05` | conditional | Same photos and transcript as visit-01. | Counterpart to visit-04: the heat pump is wanted, so its blocks must show and be filled, while the battery and wallbox segments are hidden. |

Each visit folder holds:

- `photos/` with neutral file names (`IMG_2224.jpg`), so nothing can be read off a file name
- `transcript.json` in Reonic's format (`meetingName`, `segments` with `timeSeconds`, `speaker`, `text`)
- `expected.json`, the answers decided in advance (format below)
- `visit.json`, for people: the house profile, who each speaker is, the planted cases, and for every photo what it
  shows and where it came from

`visit-05` has no inputs of its own. Its `visit.json` points at the photos and transcript of `visit-01`.

### Where the photos come from

41 photo files in total: 37 are from the 48 example photos Reonic provided, re-encoded as JPEG quality 85. Four were
generated with Gemini (`gemini-3-pro-image`), one request each, by `generate-images.ts`:

| File | Used as |
| --- | --- |
| `generated/nameplate-gas-boiler.jpg` | visit-01, nameplate of the heating |
| `generated/nameplate-oil-boiler.jpg` | visit-02, after a local motion blur: the planted blurry photo |
| `generated/meter-2-8-0.jpg` | visit-04, feed-in reading, edited from the provided 1.8.0 meter photo |
| `generated/power-of-attorney.jpg` | visit-01, power of attorney with an obviously fake IBAN |

The hackathon Google account can be closed for unusual request volume. `generate-images.ts` therefore lists every
image by hand, never regenerates a file that exists, and stops after six requests. The whole test set cost four
image requests. Reonic's photos are for this hackathon only, so do not reuse them elsewhere.

### The conditional checklist

Reonic's example checklist has no `conditionalAction` rules, so `checklists/conditional.en.json` adds them. It is
the example checklist plus one products question, two new segments and ten rules that cover every kind the types
file allows:

| Rule | Level | Kind |
| --- | --- | --- |
| Block "Heat pump" shows when product "Heat pump" is ticked | block | show, filled |
| Block "Step 1 - Grid operator registration" (heat pump) shows when "Heat pump" is ticked | block | show, filled |
| Segment "PV: Battery storage" shows when "Battery storage" is ticked | segment | show, filled |
| Segment "PV: Wallbox" shows when "Wallbox" is ticked | segment | show, filled |
| "Details of the existing system" shows when existing PV is "Yes" | item | show, filled |
| "Photos of the solar thermal system" shows when solar thermal is "Yes" | item | show, filled |
| "Planned cable route to the wallbox" shows while power supply "Yes" is not selected | item | show, not filled |
| "If meters are merged: both meter numbers" hides when merging is "No" | item | hide, filled |
| "Scaffolding area" hides when scaffolding is "No" | item | hide, filled |
| "Photo of meter 2.8.0" hides while existing PV "Yes" is not selected | item | hide, not filled |

## expected.json

Keyed by Reonic item id and part id, never by title, because titles repeat in the checklist.

```jsonc
{
  "visitId": "visit-03",
  "checklist": "../../checklists/example.en.json",
  "items": {
    "b4da743f-...": {                       // Checkbox "How is hot water supplied?"
      "type": "Checkbox", "title": "How is hot water supplied?",
      "status": "conflict",                 // one status, or a list when several are right
      "value": { "partIds": ["9bf40ee2-..."], "texts": ["Hot water storage tank"] },   // the pre-selected side
      "evidence": { "photos": ["IMG_3329.jpg"], "segments": [29], "quotes": ["Oh, we just have a small heater under the sink. In each flat."] },
      "case": "hot_water_conflict"
    },
    "d9a11fbf-...": { "type": "Radio", "status": "filled", "value": { "partId": "...", "text": "Frankfurt pan tile" }, "acceptPartIds": ["<Pantile>"] },
    "4de79312-...": { "type": "Freetext", "status": "filled", "keyFacts": [["80"], ["1.95", "195"]] },
    "148134d0-...": { "type": "Checkbox", "mustExclude": [{ "partId": "...", "text": "No distracting reflections" }] },
    "2dd18f63-...": { "type": "Image", "parts": { "d9ccf6b2-...": { "title": "Service connection box", "status": "missing", "photos": [], "alsoOk": [] } } }
  },
  "flags": {
    "required": [{ "ruleId": "possible_asbestos", "level": "high", "evidence": { "photos": ["IMG_2224.jpg"], "segments": [22, 23] } }],
    "optional": ["weak_main_fuse"],                 // may fire, is neither rewarded nor punished
    "forbidden": [{ "ruleId": "no_hot_water_tank" }] // must not fire
  },
  "unsortedPhotos": ["IMG_4447.jpg"],   // their slots are hidden, so they must not be sorted anywhere
  "badPhotos": [{ "file": "IMG_3318.jpg", "problem": "glare" }],
  "notScored": [{ "itemId": "...", "title": "Other customer wishes" }]   // no single right answer
}
```

Transcript segments are 0-based indexes into `segments[]`. Signatures are always expected as `needs_human`.

## What is scored

The runner reads the pipeline's Output JSON (`packages/shared/schemas.ts`) and turns every comparison into one
row: expected, actual, correct, and why not.

| Metric | One row per | Right when |
| --- | --- | --- |
| `status` | item, and photo slot | The status is the expected one (or one of the accepted ones). |
| `value` | Radio, Checkbox, Freetext item | Radio: same part id. Checkbox: same set of part ids, or the must-tick and must-not-tick options hold. Freetext: every key fact appears. Items expected `missing` or `hidden` must have no value. |
| `slot` | expected photo, and misplaced photo | The photo sits in its slot. A photo in a slot where it was neither expected nor acceptable is a miss. |
| `flag` | planted risk, forbidden flag, false alarm | The flag fired with the right level. An unexpected flag is a miss. |
| `evidence` | item or flag with planted evidence | A cited photo or transcript segment (one segment of tolerance) is one we planted. A conflict must cite both sides. |
| `photo_quality` | planted bad photo | The photo is marked unusable, or kept out of the slots, or its slot is `needs_human`. |

The summary groups these rows by metric, by item type, by visit, and for status checks by the status that was
expected, so "how many planted conflicts came out as conflict" is one number. Each **planted case** passes only
when all of its rows pass. A visit that crashes counts as all wrong.

Free text is checked by code, which is strict. `--judge` sends all free-text misses of a run to Gemini in one
request and accepts the ones that state the facts in other words.

Two reference points come with the harness: the oracle scores 711 of 711, the empty output between 6 % and 32 %
per visit (signatures and truly missing items are right by accident). A real pipeline has to be judged against
that floor.

## Sources

| Flag | What it does |
| --- | --- |
| `--source oracle` | Builds the perfect Output from `expected.json`. Also a worked example of the Output format. |
| `--source empty` | Everything missing, no flags. |
| `--outputs <dir>` | Scores `<dir>/<visitId>.json` files that already exist. |
| `--api <url>` | Creates a visit on a running server, uploads photos and transcript, starts a run, polls the export. Visits run side by side (`--concurrency`, default 3). |
| `--module <file>` | Calls `runVisit({ testVisit, checklist, transcript, photos })` exported by a local file. |

The server routes were still stubs when this was written. The request bodies in `src/sources.ts` (`runThroughApi`)
follow architecture section 9 and are the one place to adjust when the routes land.

## Results

Every run writes `eval/results/<runId>/report.md`, `results.json` and the raw outputs (git-ignored).
With `--clickhouse` the same rows go to the tables from `packages/server/db/schema.sql`, using the server's
`CLICKHOUSE_*` variables:

- `eval_runs`: one row per test visit of a run, with the summary as JSON
- `eval_item_results`: one row per check (`metric`, `expected`, `actual`, `correct`, `error_type`)

```sql
-- accuracy per pipeline version and metric
SELECT r.pipeline_version, i.metric, round(avg(i.correct) * 100, 1) AS accuracy, count() AS checks
FROM site_visit_copilot.eval_item_results AS i
INNER JOIN (SELECT DISTINCT eval_run_id, pipeline_version FROM site_visit_copilot.eval_runs) AS r USING (eval_run_id)
GROUP BY r.pipeline_version, i.metric ORDER BY r.pipeline_version, i.metric;

-- the misses of the latest run
SELECT test_visit, metric, expected, actual, error_type
FROM site_visit_copilot.eval_item_results
WHERE eval_run_id = (SELECT argMax(eval_run_id, started_at) FROM site_visit_copilot.eval_runs) AND NOT correct;
```

## Known limits

- Five visits and 41 photos are a smoke test, not a benchmark. The photos are AI-generated, like Reonic's.
- The visits were written by the same team that builds the pipeline. They cover the cases we thought of.
- Photos of one visit come from different example houses, so a visit is coherent in facts, not in every wall colour.
- The "Photo quality check" checkbox and a few free-text items have a softer ground truth than the Radio items.
- The ClickHouse write and the `--api` source have not been run against a live server yet.
