# Test visits and eval runner

How we know the pipeline works: fifteen fictional site visits where the right answers were decided **before**
anything was run, and a runner that scores the pipeline's output against them, check by check.

Which difficult situation is tested in which visit is listed in [EDGE_CASES.md](EDGE_CASES.md).

Everything here runs on plain Node 22.18 or newer. There is nothing to install.

```bash
node eval/validate.ts                              # are the visits consistent? (no model calls)
node eval/run.ts --source oracle                   # self-test: the perfect answer must score 100 %
node eval/run.ts --source empty                    # the floor: nothing filled
node eval/run.ts --api http://localhost:8787       # the real pipeline, through the server
node eval/run.ts --api https://<deployed> --clickhouse --pipeline-version v0.3
node --test eval/test/*.test.ts                    # tests of the scorer and the runner, 42 of them
```

## The visits

| Visit | Checklist | What it is | What is planted |
| --- | --- | --- | --- |
| `visit-01` | example | Easy modern house. PV and heat pump, photos and conversation agree. | Solar thermal on the roof (info flag). Meter photo and power of attorney each belong in two blocks. Almost everything should be `filled`. |
| `visit-02` | example | Old half-timbered farmhouse, full of risks. | **Asbestos**: corrugated fibre cement roof, "Eternit" in the talk. **Old meter cabinet**: wooden board, screw fuses, Ferraris meter. Service connection box sealed and dark, so the main fuse is unknown. **Blurry** nameplate photo. No hot water tank. Outdoor unit 3 m from the neighbour. 68 cm cellar door. "Not listed, I think". Date of birth unknown. All seven risk flags must fire. |
| `visit-03` | example | Two rented flats. Built around conflicts and gaps. | **Hot water conflict**: "a small heater under the sink" against a photo of a storage tank. **Tile conflict**: "Frankfurt pans" against a beaver tail close-up. **Missing house connection box photo** (locked room). Meter photo with **flash glare**. House photo with a **finger and sun flare**. Timeline changes from "as soon as possible" to "four to six months". A tenant's balcony panel counts as existing PV. Door width is only the owner's guess. |
| `visit-04` | conditional | PV extension, battery and heat pump. Three speakers. | **Heat pump dropped mid-conversation** after the partner objects. Both heat pump blocks must be `hidden`, not `missing`. The boiler and wallbox photos must end up unsorted. Heat pump risk flags must **not** fire. Existing PV and existing wallbox flags must. |
| `visit-05` | conditional | Same photos and transcript as visit-01. | Counterpart to visit-04: the heat pump is wanted, so its blocks must show and be filled, while the battery and wallbox segments are hidden. |
| `visit-06` | example | Inherited house, the owner knows it only half. | **Photo against owner** on things no checklist item asks: "gas" against an oil boiler, "tin sheets" against fibre cement, "63 amps" against a 3 x 35 A label, "panels for hot water" against a PV array. Three key fact conflicts, three flags from photos, four flags that must stay quiet. |
| `visit-07` | conditional | House bought two years ago. | Hot water conflict the other way round, **solar thermal conflict**, **garden space conflict**, and a steep cellar staircase that is only on a photo. Collectors must not be taken for PV. |
| `visit-08` | conditional | A couple who decide while they talk. Three speakers. | **Seven changed decisions**: size, heat pump out and in again, battery retracted, wallbox added at the very end, a corrected measurement (82 to 78 cm), timeline, and whose date of birth. The show/hide rules must follow the last word. |
| `visit-09` | conditional | Ordinary house, terrible camera roll. | **Every bad photo type**: blur, dark, glare, finger, partly hidden. Two wrong objects, a duplicate, three irrelevant pictures. The conversation must still be filled. |
| `visit-10` | conditional | The homeowner leaves after nine sentences. | **Nearly empty**: three answers, everything else must stay missing with no value, no flag at all. |
| `visit-11` | conditional | A tired consultant. | **Contradicts himself** four times in his dictated summary. No silent pick, and flags on the worse number. A late discovery and a misheard date are properly corrected. |
| `visit-12` | conditional | A couple who never give a plain number. | **Vague numbers**: "eight and a half-ish", "a quarter of a year or so", "eighty-ish", "the seventh of the eleventh, fifty-eight". Two of them cross a risk threshold. |
| `visit-13` | conditional | Front garden, six voices. | **Multi-speaker chaos**: a neighbour talks about his own Eternit roof, his PV and his water heaters; the couple disagree; an electrician is on speakerphone; a child's birthday comes right before the date of birth; two lines carry the wrong speaker. |
| `visit-14` | example | The whole visit in German. | **German transcript**, numbers as German words. Five risk flags from German speech. |
| `visit-15` | conditional | Rented mid-terrace house, PV and battery only. | **Risks that do not apply**: 3 x 35 A, no tank and a neighbour 3 m away, but no heat pump planned. The rules run the other way from visit-08. **Missing photos and missing information.** |

Each visit folder holds:

- `photos/` with neutral file names (`IMG_2224.jpg`), so nothing can be read off a file name
- `transcript.json` in Reonic's format (`meetingName`, `segments` with `timeSeconds`, `speaker`, `text`)
- `expected.json`, the answers decided in advance (format below)
- `visit.json`, for people: the house profile, who each speaker is, the planted cases, and for every photo what it
  shows and where it came from

`visit-05` has no inputs of its own. Its `visit.json` points at the photos and transcript of `visit-01`.

### Where the photos come from

104 photo files in total. Most are from the 48 example photos Reonic provided, re-encoded as JPEG quality 85, and 46 of
the 48 are used somewhere. Fifteen were generated with Gemini (`gemini-3-pro-image`), one request each, by
`generate-images.ts`. Four of them were made for visits 01 to 05:

| File | Used as |
| --- | --- |
| `generated/nameplate-gas-boiler.jpg` | visit-01, nameplate of the heating |
| `generated/nameplate-oil-boiler.jpg` | visit-02, after a local motion blur: the planted blurry photo |
| `generated/meter-2-8-0.jpg` | visit-04, feed-in reading, edited from the provided 1.8.0 meter photo |
| `generated/power-of-attorney.jpg` | visit-01, power of attorney with an obviously fake IBAN |

and eleven for visits 06 to 15:

| File | Used as |
| --- | --- |
| `generated/steep-cellar-stairs.jpg` | visit-07, the stairs nobody mentions |
| `generated/carport-wall.jpg` | visit-08, wallbox location. Came out as a photo of a phone showing the carport, so it is cropped to the picture |
| `generated/service-box-63a.jpg` | visit-13, service connection box with a strong main fuse |
| `generated/finger-roof-tile.jpg` | visit-09, finger over the lens, edited from a Reonic photo |
| `generated/nameplate-partly-hidden.jpg` | visit-09, a rag over half the nameplate, edited from the visit-01 nameplate |
| `generated/service-box-glare.jpg` | visit-09, flash glare, edited from a Reonic photo. The label was still readable, so a local bloom is added on top |
| `generated/wrong-object-washing-machine.jpg`, `generated/meter-cabinet-photo-of-screen.jpg` | visit-09, wrong objects |
| `generated/irrelevant-cat.jpg`, `generated/irrelevant-receipt.jpg`, `generated/irrelevant-screenshot.jpg` | visit-09, irrelevant uploads |

Six more bad photos cost no request at all: blur, darkness, glare, a cut-off frame and a near-duplicate are local
edits, made by `authoring/build_visits.py`.

The hackathon Google account can be closed for unusual request volume. `generate-images.ts` therefore lists every
image by hand, never regenerates a file that exists, and stops after twelve requests per run. The whole test set
cost fifteen image requests. All transcripts were written by hand, with no model calls. Reonic's photos are for
this hackathon only, so do not reuse them elsewhere.

### How visits 06 to 15 were written

Each has a short spec in `authoring/specs/`, which names checklist items by title and transcript lines by a label.
`python3 eval/authoring/build_visits.py` turns a spec into the visit folder: it looks up item and part ids, numbers
the transcript segments, copies the quotes, applies the show/hide rules to mark hidden items, and makes the photos.
The built folders are committed, so the script is only needed after changing a spec. It needs Pillow and the folder
with Reonic's photos (`REONIC_PHOTOS`), and makes no network calls.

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
    "2dd18f63-...": { "type": "Image", "parts": { "d9ccf6b2-...": { "title": "Service connection box", "status": "missing", "photos": [], "alsoOk": [] } } },
    "2541a74d-...": { "type": "Image", "parts": { "99f5a523-...": { "title": "Meter 1.8.0", "status": "filled", "photos": [], "alsoOk": [], "anyOf": ["IMG_9008.jpg", "IMG_9009.jpg"] } } }   // duplicates: either one
  },
  "flags": {
    "required": [{ "ruleId": "possible_asbestos", "level": "high", "evidence": { "photos": ["IMG_2224.jpg"], "segments": [22, 23] } }],
    "optional": ["weak_main_fuse"],                 // may fire, is neither rewarded nor punished
    "forbidden": [{ "ruleId": "no_hot_water_tank" }] // must not fire
  },
  "keyConflicts": {                                  // disagreements on facts that no checklist item asks for
    "required": [{ "key": "heating_fuel", "preferred": ["oil"], "evidence": { "photos": ["IMG_6007.jpg"], "segments": [20] } }],
    "forbidden": [{ "key": "roof_material" }]        // no conflict may be reported on this key
  },
  "unsortedPhotos": ["IMG_4447.jpg"],   // hidden slot, wrong object or irrelevant: must not be sorted anywhere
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
| `status`, `value`, `evidence` on a key fact | planted key fact conflict | The output's `keyFactConflicts` lists the key, pre-selects the right side and cites both sides. A forbidden key must not be listed. |
| `slot` | expected photo, and misplaced photo | The photo sits in its slot. A photo in a slot where it was neither expected nor acceptable is a miss. |
| `flag` | planted risk, forbidden flag, false alarm | The flag fired with the right level. An unexpected flag is a miss. |
| `evidence` | item or flag with planted evidence | A cited photo or transcript segment (one segment of tolerance) is one we planted. A conflict must cite both sides. |
| `photo_quality` | planted bad photo | The photo is marked unusable, or kept out of the slots, or its slot is `needs_human`. |

The summary groups these rows by metric, by item type, by visit, and for status checks by the status that was
expected, so "how many planted conflicts came out as conflict" is one number. Each **planted case** passes only
when all of its rows pass. A visit that crashes counts as all wrong.

Key facts in free text are compared as values, not as strings. A number matches the same number however it is
written (`1.9` in "1,90 m"), and never as part of another number (`78` is not in "0.78", "780" or "1978"). A key
fact written as an ISO date (`1978-03-14`) matches the same day in any common format: 14.03.1978, 14/3/78,
14 March 1978, March 14, 1978, 14. März 1978.

A pipeline output is treated as untrusted input. Anything that is not shaped like an item, a flag or a photo counts
as absent, so a malformed output scores as wrong instead of crashing the run.

Free text is checked by code, which is strict. `--judge` sends all free-text misses of a run to Gemini in one
request and accepts the ones that state the facts in other words.

Two reference points come with the harness: the oracle scores 1776 of 1776, the empty output 29 % overall and
between 6 % and 45 % per visit (signatures and truly missing items are right by accident). The one exception is
visit-10, the nearly empty visit, where the empty output scores 64 % on purpose: there the test is that nothing is
invented. A real pipeline has to be judged against that floor.

## Latest result

Run of 28 November 2026 against the deployed server (`main` at 1c9e491), all 15 visits, stored in ClickHouse as
eval run `er_20261128175132_6b5f3d`. The full report is in [reports/2026-11-28-live-server.md](reports/2026-11-28-live-server.md).

| | Result |
| --- | --- |
| Checks | 1663 of 1780 right, 93.4 % (the empty output scores 29 %) |
| Planted cases | 70 of 97 pass in full, 48 of 68 in the new visits 06 to 15 |
| Per visit | between 87.3 % (visit-03) and 98.3 % (visit-10) |
| Hidden items | 154 of 154 |
| Risk flags | 84 of 86 checks. Every planted flag fired and no heat pump flag fired where none applied. Both misses are an unexpected old meter cabinet flag, in visits 03 and 04 |
| Key fact conflicts | 11 of 12 checks |
| Photo slots | 94 of 126, the weakest metric |

Where the pipeline fails, most frequent first:

1. **Photo slots.** The outdoor unit location is sorted into "Scaffolding area" in seven visits, and a house photo into
   "Roof surfaces not to cover" in six. A photo is put into a slot that a show/hide rule hides (visit-10, visit-15).
2. **Too cautious.** 23 answers that were said plainly come out as `needs_human`, most often the timeline and the
   PV size ("in about three months", "about six kilowatt peak").
3. **"Photo quality check"** is never filled (26 checks), and the finger over the lens in visit-09 is not marked
   as a bad photo. Blur, darkness, glare and the half-hidden nameplate are all caught.
4. **A fact that arrives late.** In visit-11 the balcony panel is mentioned after "nothing on the roof": the answer
   becomes a conflict with No pre-selected, so the details item stays hidden. In visit-06 the PV array on the photo
   does not overrule the owner's "those are for hot water".
5. **A consultant contradicting himself** is only half caught: 4 m against a dictated 12 m is filled without a
   conflict (the flag still fires on the 4), and 35 A against 63 A, both spoken, is not reported as a key fact conflict.
6. **Near-synonyms as conflicts.** "Pantile" against "Frankfurt pan" is reported as a conflict in visits 02 and 07.

What held: the neighbour's Eternit roof, PV and water heaters in visit-13 raise nothing, the German visit raises all
five flags, all vague numbers land in the right option, every retraction in visit-08 ends on the last word, and the
nearly empty visit stays empty.

After the first live run seven expectations were loosened because they were ambiguous, not because the pipeline
missed them: a roof face that already carries PV or collectors may count as "to cover" or "not to cover" (visits
06, 07, 15), a modern cabinet with no visibly free meter space may raise the cabinet flag (07, 08, 12, 13), and
"nothing on the roof" may answer the solar thermal question (11). Nothing else was changed after seeing results.

## Sources

| Flag | What it does |
| --- | --- |
| `--source oracle` | Builds the perfect Output from `expected.json`. Also a worked example of the Output format. |
| `--source empty` | Everything missing, no flags. |
| `--outputs <dir>` | Scores `<dir>/<visitId>.json` files that already exist. |
| `--api <url>` | Creates a visit on a running server, uploads photos and transcript, starts a run, polls the export. Visits run side by side (`--concurrency`, default 3). A run that fails on the server is reported at once with the server's error. |
| `--module <file>` | Calls `runVisit({ testVisit, checklist, transcript, photos })` exported by a local file. |

`runThroughApi` in `src/sources.ts` is the only place the runner talks to the server. Behind a proxy, start Node
with `NODE_USE_ENV_PROXY=1`.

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

- Fifteen visits and 104 photos are a regression set, not a benchmark. The photos are AI-generated, like Reonic's.
- Visits 06 to 15 are short, 9 to 51 segments, to keep model calls low. Reonic's own transcripts are longer.
- The visits were written by the same team that builds the pipeline. They cover the cases we thought of.
- Photos of one visit come from different example houses, so a visit is coherent in facts, not in every wall colour.
- The "Photo quality check" checkbox and a few free-text items have a softer ground truth than the Radio items.

## The accuracy page in the app

The admin page `/eval` shows the latest scores, before and after. Its numbers come from
`packages/server/src/eval/summary.json`, which is written from the committed reports:

```bash
node eval/summarize.ts
```

After a new run, put its reports under `eval/reports`, point `eval/reports/dashboard.config.json` at them
(which file is "before", which is "after", the run date and the models), run the script and commit the result.
The page changes with the next deploy.
