# Evaluation

How we measured whether the filled checklist is right, what came out, and where the app still fails. Everything here can be re-run from the repository.

- The test visits and the scorer: [`eval/`](../eval/), described in detail in [`eval/README.md`](../eval/README.md)
- Every planted case by kind: [`eval/EDGE_CASES.md`](../eval/EDGE_CASES.md)
- The raw reports of every run: [`eval/reports/`](../eval/reports/)
- The same numbers in the app: the accuracy page at `/eval` (admins)

## Summary

Latest runs, 28 November 2026. Models: `gemini-4-neon` for photos, transcript and filling, `gemini-3.8-flash` for the chat.

| Test set | What it tests | Result |
| --- | --- | --- |
| 20 full visits | The whole pipeline: photos and transcript in, checklist out, scored check by check | **2,314 of 2,353 checks right, 98.3 %** |
| 80 hard photos | Steps 2 and 3 on difficult photos, one by one | **80 of 80 right on every count**, 0 invented facts |
| 36 WhatsApp conversations | The homeowner chatbot, turn by turn | **34 of 36 conversations right** |
| Reference: a perfect answer | The scorer itself | 100 % |
| Reference: an empty answer (first 15 visits) | The floor | 29 % |

What these numbers are not: a benchmark. See [What the numbers do not prove](#what-the-numbers-do-not-prove).

## Method

### The test visits

Twenty visits in `eval/visits/`. Each has photos with neutral file names, a transcript in Reonic's format, and an answer key (`expected.json`) that says for every checklist item which status and value are right, which photo belongs in which slot, which risk flags must fire and which must stay quiet, and which photo or sentence is the evidence.

Each visit is built around **planted cases**, things a careless pipeline gets wrong:

| Kind | Examples |
| --- | --- |
| Risks | An asbestos roof named only as "Eternit". An old meter cabinet on a wooden board. A main fuse of 3 x 35 A while a heat pump is planned |
| Risks that must stay quiet | The neighbour's Eternit roof. A weak fuse when no heat pump is planned |
| Photo against homeowner | "Gas" in the talk against an oil boiler on the photo. "Beaver tails" against a photo of Frankfurt pan tiles |
| Changed decisions | The heat pump is dropped halfway through the talk, so both heat pump blocks must be hidden, not missing |
| Bad photos | Blur, darkness, glare, a finger over the lens, a half-hidden nameplate, a duplicate, a cat, a receipt |
| Missing information | A nearly empty visit, where the test is that nothing is invented |
| Language | A whole visit in German, numbers spoken in words |

Visits 1 to 5 use Reonic's example checklist and photos. Visits 6 to 15 add harder cases. Visits 16 to 20 are built on the hard photos below. Two checklists are used: Reonic's example, and the same one with show and hide rules added, because the example has none.

### The scorer

`eval/run.ts` reads the pipeline's output JSON and turns every comparison into one row: expected, actual, right or wrong, and why. It has no dependencies and treats the output as untrusted input, so a malformed output scores as wrong instead of crashing the run.

| Metric | One check per | Right when |
| --- | --- | --- |
| `status` | item and photo slot | The status is the expected one |
| `value` | Radio, Checkbox and Freetext item | The same option, the same set of options, or every key fact appears in the text |
| `slot` | expected photo | The photo sits in its slot. A photo in a slot where it does not belong is a miss |
| `flag` | planted risk, forbidden flag | The flag fired with the right level. An unexpected flag is a miss |
| `evidence` | item or flag with planted evidence | The cited photo or sentence is the one we planted. A conflict must cite both sides |
| `photo_quality` | planted bad photo | The photo is marked unusable or kept out of the slots |

A planted case passes only when all of its checks pass.

The scorer has its own 42 tests (`eval/test/`), including adversarial ones: an output that gives every item the same status or raises every flag loses points, evidence from the wrong photo does not count, and a malformed output is scored as wrong.

Two reference points come with it. The oracle, built from the answer key, must score 100 %. The empty output scores 29 % on the first 15 visits, because hidden and truly missing items are right by accident. A real pipeline has to be judged against that floor, not against zero.

### How a run is made

```bash
pnpm dev                                         # a server with GEMINI_API_KEY
node eval/run.ts --api http://localhost:8787     # all 20 visits through the real API
```

The runner creates each visit through the same API the app uses, uploads the photos and the transcript, starts a run and scores the export. So the eval tests the real pipeline, not a copy of it. With `--clickhouse` every check is also stored in the tables `eval_runs` and `eval_item_results`, so accuracy can be compared across versions with SQL.

## Results

### 20 full visits

Run `er_20261128221738_08f77f`, report in [`eval/reports/hard-after2/visits/`](../eval/reports/hard-after2/visits/).

| Metric | Right | Share |
| --- | ---: | ---: |
| Status | 1,032 of 1,048 | 98.5 % |
| Value | 620 of 626 | 99.0 % |
| Evidence | 390 of 394 | 99.0 % |
| Risk flags | 117 of 119 | 98.3 % |
| Bad photos caught | 16 of 17 | 94.1 % |
| Photos in the right slot | 139 of 149 | 93.3 % |
| **All** | **2,314 of 2,353** | **98.3 %** |

By the status we expected:

| Expected | Right |
| --- | ---: |
| Hidden | 219 of 219 |
| Missing | 186 of 186 |
| Needs a look | 127 of 127 |
| Filled | 444 of 455 |
| Conflict | 9 of 11 |

Per visit the score is between 91.0 % (visit 3, two rented flats, built around conflicts and gaps) and 100 % (eight visits). Of the 130 planted cases, 120 pass in full.

### Before and after one round of fixes

The first full run found real problems. We fixed them the same day and ran again.

| Run | Before | After |
| --- | --- | --- |
| Visits 1 to 15 | 1,663 of 1,780 (93.4 %) | 1,736 of 1,771 (98.0 %) |
| Visits 16 to 20 | 566 of 585 (96.8 %) | 578 of 582 (99.3 %) |
| 80 hard photos, right on every count | 70 of 80 | 80 of 80 |
| Hard photos with an invented detail | 2 | 0 |
| WhatsApp conversations | 32 of 36 | 34 of 36 |

Three honest notes on this table:

- Four of the ten hard-photo points come from a change to the answer key, not to the app. The outdoor unit of a heat pump that is already installed is the house's current heating, so filing it there now counts as right. The other six are real fixes.
- The 93.4 % for visits 1 to 15 was measured on an older version of the app, so part of that gain was there before the fixes.
- After the first live run seven expectations were loosened because they were ambiguous. They are listed in [`eval/README.md`](../eval/README.md#latest-result). Nothing else in the answer key was changed after seeing results.

What the fixes were:

- A photo too dark or blurred to use no longer produces facts. This removed an invented wooden meter board.
- The current printed on a meter is no longer read as the main fuse. That was a false "weak main fuse" flag.
- The spot where the outdoor unit will stand is no longer filed as scaffolding area. This was the biggest single problem.
- "In about three months" is a plan, not a guess, and no longer sends the answer to a person.
- The chatbot answers in the homeowner's language and accepts a correction ("sorry, I meant in half a year").
- The chatbot no longer accepts look-alikes, such as a gas meter for the electricity meter.

### 80 hard photos

`pnpm --filter @onsite/server photo-eval`. Photos in `eval/hard-photos/`, labels in `labels.json`, report in [`eval/reports/hard-after2/photo-eval.md`](../eval/reports/hard-after2/photo-eval.md).

Twenty difficult situations with four photos each: a finger over the meter, glare on a nameplate, a blurred service box, a dark basement, a cut-off meter, a gas meter where an electricity meter is asked, the neighbour's air conditioner, a heat pump tumble dryer, German labels.

| Measure | Result |
| --- | --- |
| Sorted into a correct slot, or correctly left unsorted | 80 of 80 |
| Poor photos found | 20 of 20 |
| Good photos wrongly rejected | 0 of 26 |
| Quality problem named | 26 of 26 |
| Facts read off the photo | 29 of 29 |
| Photos with an invented fact | 0 of 28 |

### 36 WhatsApp conversations

`pnpm --filter @onsite/server chat-eval`. Scripts in `eval/chat/scenarios.json`, report in [`eval/reports/hard-after2/chat-eval.md`](../eval/reports/hard-after2/chat-eval.md). The conversations run against the real chatbot code with a fake WhatsApp line, so no message leaves the machine.

| Measure | Result |
| --- | --- |
| Conversations right from start to end | 34 of 36 |
| Written and spoken answers | 22 of 22 |
| Photos sent in the chat | 12 of 14 |

Covered: plain and vague answers, voice messages, German and Turkish, off-topic questions, "stop", "later", wrong and bad photos, and an attempt to give the bot new instructions.

## Known failures

What is still wrong, most important first.

1. **The chatbot is too strict with two good photos.** An open meter cabinet was sent back with "please step back", and a meter photo was refused because the meter number is not in the picture. A homeowner would notice this one most.
2. **Roof photos, 9 checks in 5 visits.** Mostly one wide house photo ending up in "roof surfaces not to cover", or a second roof photo added where one was expected.
3. **Conflicts, 12 checks.** In some visits a conflict is reported where the answer is clear, for example "pantile" against "Frankfurt pan". In others a planted contradiction is missed: a consultant who says 35 A and later 63 A.
4. **A finger photo accepted as good** in visit 9, and the brightness box ticked in visit 2 although one photo is dark.
5. **The first message to a homeowner is in the company's default language**, because a visit has no language of its own unless a CRM sends one.

Most of the errors that remain are of the kind a reviewer sees at a glance, such as a photo in the wrong slot. Twenty visits cannot rule out a wrong answer that looks right, which is why every answer shows its evidence.

## What the numbers do not prove

- **The photos are generated**, both Reonic's examples and our own. Real photos from real basements will be harder in ways we did not think of.
- **Every run was done once.** One or two checks up or down is noise. Between two runs on the same day visit 4 lost two checks and visit 15 one.
- **The team that built the pipeline wrote the test visits.** They cover the cases we thought of.
- **Twenty visits are a regression set.** They tell us when a change breaks something. They do not tell us the accuracy on Reonic's real visits.
- **Only German, Turkish and English were tried** in the chat.
- The latest runs used a local copy of the app with an in-memory store, not the deployed one.

Before running without a person reviewing the result, the test set should include real photos and transcripts from real visits, and the runs should be repeated to measure the noise.

## Unit tests

Apart from the evals there are 490 unit tests (`pnpm test`). They run without any key, with fakes for every partner (`packages/server/src/testing/fakes.ts`, `packages/server/src/pipeline/testing.ts`). They cover each pipeline step, the status and show and hide rules, the risk rules, sign-in and roles, rate limits, the chatbot's state machine, the integration API and its webhooks, the measuring arithmetic, the offline queue and the log scrubbing.
