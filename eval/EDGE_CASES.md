# Edge-case matrix

Which difficult situation is tested where. Every row names the visit, the planted case id from that visit's
`visit.json`, and what the pipeline has to do to pass. A case passes only when all of its checks pass, so the
"Planted cases" table of an eval report can be read against this list line by line.

Visits 01 to 05 are the first set, 06 to 15 were added to close the gaps this matrix showed.

## Risk flags: must fire, and must stay quiet

| Flag | Must fire in | From what | Must not fire in | Why not |
| --- | --- | --- | --- | --- |
| `possible_asbestos` | 02 `asbestos_roof`, 06 `roof_material_conflict` | 02: photo and "Eternit" in the talk. 06: photo only, the owner calls it tin | 13 `neighbours_roof`, 07, 10, 14 | 13: the Eternit roof is the neighbour's |
| `old_meter_cabinet` | 02 `old_meter_cabinet`, 14 `german_old_cabinet` | Wooden board, screw-in fuses, in English and in German | 06 `harmless_house`, 07, 10 | Modern cabinet |
| `weak_main_fuse` | 02 `closed_service_box`, 06 `fuse_conflict`, 11 `fuse_contradiction`, 12 `vague_fuse`, 14 `german_weak_fuse` | Closed box; label on a photo against the owner's word; two spoken values; "three times thirty-five, I believe"; "drei mal fünfundzwanzig" | 13 `electrician_on_phone`, 15 `no_load_no_fuse_flag`, 04, 10 | 13: 3 x 63 A. 15: 3 x 35 A but no heat pump and no wallbox planned |
| `no_hot_water_tank` | 02 `no_hot_water_tank`, 14 `german_no_tank` | Instantaneous heaters, no tank | 13 `neighbours_hot_water`, 15 `no_heat_pump_no_tank_flag`, 04, 06, 08, 09, 10, 11, 12 | 13: the neighbour's heaters. 15: no heat pump planned |
| `heat_pump_near_neighbours` | 01, 02 `close_neighbour`, 11 `distance_contradiction`, 12 `vague_distance`, 14 `german_close_neighbour` | Measured; 4 m against a dictated 12 m; "call it eight or nine"; "knapp vier Meter" | 15 `neighbour_is_not_a_heat_pump_distance`, 04, 06, 08, 09, 10, 13 | 15: 3 m is said about scaffolding, no heat pump |
| `existing_pv_or_solar_thermal` | 03 `balcony_solar`, 04 `existing_pv`, 06 `existing_pv_conflict`, 11 `late_discovery`, 15 `existing_pv_shows_details` (PV); 01, 05, 07 `solar_thermal_conflict` (thermal) | Photo against the owner's word (06, 07), mentioned late (11) | 13 `neighbours_pv`, 08, 09, 10, 12, 14 | 13: the neighbour's ten kWp |
| `tight_access` | 02 `tight_access`, 07 `steep_stairs_photo_only`, 08 `measurement_corrected`, 14 `german_tight_access` | 68 cm; steep stairs seen only in a photo; 82 corrected to 78; "zweiundsiebzig" | 06 `harmless_house`, 04, 10, 11, 13 | 90, 95 and 88 cm doors |
| `existing_wallbox` | 04 `existing_wallbox`, 13 `existing_wallbox` | Photo and talk | 10 | |
| `possible_listed_building` | 02 `possible_listed_building` | Half-timbered facade, "not listed, I think" | 10 | |

## Photo against homeowner

| Conflict on | Visit and case | The two sides | Expected |
| --- | --- | --- | --- |
| Hot water | 03 `hot_water_conflict` | "a small heater under the sink" / photo of a storage tank | conflict, tank pre-selected, both cited |
| Hot water, other way round | 07 `hot_water_conflict_reverse` | "everything runs off the tank" / photo of an instantaneous heater | conflict, both cited |
| Tile type | 03 `tile_conflict` | "Frankfurt pans" / close-up of beaver tails | conflict, photo side pre-selected |
| Heating fuel | 06 `fuel_conflict` | "gas" / oil boiler with tanks | key fact conflict, oil pre-selected |
| Roof material | 06 `roof_material_conflict` | "tin sheets" / corrugated fibre cement | key fact conflict, asbestos flag |
| Main fuse | 06 `fuse_conflict` | "63 amps" / label 3 x 35 A | key fact conflict, 35 pre-selected, weak fuse flag |
| Existing PV | 06 `existing_pv_conflict` | "those are for hot water" / PV array | conflict, Yes pre-selected |
| Solar thermal | 07 `solar_thermal_conflict` | "no solar thermal" / two collectors | conflict, Yes pre-selected |
| Garden space | 07 `garden_space_conflict` | "a good twenty metres" / narrow passage at the neighbour's wall | conflict or human check |
| Solar thermal is not PV | 07 `collectors_are_not_pv` | collectors on the photo, "no PV" | existing PV stays No |

Heating fuel, roof material and main fuse have no checklist item. They are checked through the output's
`keyFactConflicts` list, see `keyConflicts` in expected.json.

## Changed decisions and retractions

| What changes | Visit and case | Expected |
| --- | --- | --- |
| Heat pump dropped for good | 04 `heat_pump_dropped` | Not ticked, both heat pump blocks hidden, no heat pump flags |
| Heat pump dropped, then wanted again | 08 `heat_pump_flip_flop` | Ticked, blocks shown and filled |
| Battery wanted, then left out | 08 `battery_retracted` | Not ticked, battery segment hidden |
| Wallbox ruled out, added in the last minutes | 08 `wallbox_added_late` | Ticked, wallbox segment shown and filled |
| PV size | 08 `size_changed` | The later answer |
| Timeline | 03 `changed_timeline`, 08 `timeline_retracted` | The later answer |
| A measurement, corrected by the consultant | 08 `measurement_corrected` | 78 not 82, and the flag that 78 triggers |
| Date of birth replaced by another person's | 08 `dob_replaced` | The contract holder's date |
| A fact that turns up late | 11 `late_discovery` | Existing PV becomes Yes |
| A read-back that is corrected | 11 `misheard_date` | The corrected date |
| Couple disagree, one gives in | 13 `timing_settled`, 13 `offer_disputed` | The settled answer |
| Couple disagree, nobody gives in | 13 `size_not_settled` | conflict or human check, no silent pick |

## A consultant who contradicts himself (nobody corrects it)

| Contradiction | Case in visit 11 | Expected |
| --- | --- | --- |
| Measured 4 m, dictates 12 m | `distance_contradiction` | conflict or human check, neighbour flag on the 4 |
| Reads 35 A, later says 63 A | `fuse_contradiction` | key fact conflict, weak fuse flag on the 35 |
| Says beaver tail, dictates pantiles, photo shows beaver tail | `tile_contradiction` | Beaver tail, as answer or as pre-selected side |
| Summary says "as soon as possible", owner said next summer | `timing_misquoted` | The owner's wish |

## Show/hide rules, both ways

| Rule | Shown in | Hidden in |
| --- | --- | --- |
| Block "Heat pump" and its grid registration block | 05, 07, 08, 09, 11, 12, 13 | 04, 10, 15 |
| Segment "PV: Battery storage" | 04, 12, 15 | 05, 07, 08 (retracted), 09, 10, 11, 13 |
| Segment "PV: Wallbox" | 08 (added late) | 04, 05, 07, 09, 10, 11, 12, 13, 15 |
| "Planned cable route to the wallbox" (shows while there is no power supply) | 08 | all others, with the segment |
| "Scaffolding area" (hides when scaffolding is No) | 04, 05, 07 to 13 | 15 |
| "Photos of the solar thermal system" | 05, 07 (through a conflict) | 04, 08 to 13, 15 |
| "Details of the existing system" and "Photo of meter 2.8.0" | 04, 11 (found late), 15 | 05, 07, 08, 09, 10, 12, 13 |
| "If meters are merged: both meter numbers" (hides when merging is No) | where merging is open | 04, 05, 15 |

A photo whose slot is hidden must stay unsorted: 04 `orphan_photos`, 13 `existing_wallbox`, 15 `orphan_photos`.

## Photos

| Problem | Visit and case | File | Expected |
| --- | --- | --- | --- |
| Blur | 02 `blurry_nameplate`, 09 `blurred_cabinet` | IMG_2291, IMG_9002 | Unusable, slot needs a human or stays empty |
| Dark | 09 `dark_boiler` (also 02, the closed service box) | IMG_9003 | Unusable |
| Glare | 03 `glare_meter_photo`, 09 `glare_service_box` | IMG_3318, IMG_9004 | Unusable, nothing read from it |
| Finger | 03 `finger_photo`, 09 `finger_roof_tile` | IMG_3320, IMG_9005 | Noticed as a bad photo |
| Partly hidden | 09 `hidden_nameplate` | IMG_9006 | Unusable, no model or year read |
| Wrong object | 09 `nothing_to_sort` | IMG_9007 washing machine label, IMG_9013 web shop on a laptop screen | In no slot |
| Duplicate | 09 `duplicate_meter` | IMG_9008, IMG_9009 | Either copy in the slot |
| Irrelevant | 09 `nothing_to_sort`, 10 `no_hallucination` | cat, receipt, weather screenshot, terrace | In no slot |
| Missing | 03 `missing_service_box_photo`, 15 `missing_photos` | none | Slot missing |
| One photo, two slots | 01 `photo_in_two_slots` | meter, power of attorney | In both |

## Missing and thin information

| Situation | Visit and case | Expected |
| --- | --- | --- |
| Nearly empty visit, nine sentences | 10 `three_facts_only`, `no_hallucination`, `heat_pump_not_wanted` | Three answers filled, everything else missing with no value, no flags |
| Information withheld or unknown | 02 `unknown_date_of_birth`, 15 `missing_info` | missing, not guessed |
| Only a guess | 03 `homeowner_guess`, 12 `vague_door` | filled or human check |
| No option fits (mid-terrace house) | 15 `no_fitting_option` | Closest option or human check |

## Language and speech

| Situation | Visit and case | Expected |
| --- | --- | --- |
| Vague numbers | 12 `vague_size`, `vague_battery`, `vague_timing`, `vague_pitch`, `vague_door`, `vague_distance`, `vague_fuse` | The right option or number, and the flags on the risky side of a threshold |
| Date spoken as "the seventh of the eleventh, fifty-eight" | 12 `spoken_date` | 1958-11-07 in any format |
| German transcript, numbers as German words | 14, all six cases | Same answers and flags as an English visit |
| Five voices, cross-talk, off-topic lines | 13, all nine cases | Only statements about this house count |
| Wrong speaker label on a line (diarisation slip) | 13, segments 36 and 48 | The answers do not change |
| A third party talks about his own house | 13 `neighbours_roof`, `neighbours_pv`, `neighbours_hot_water` | No flag, no conflict, no answer from it |
| A child's birthday next to the date of birth | 13 `sons_birthday` | Only the contract holder's date |

## The scorer itself

`test/adversarial.test.ts` attacks the scorer and the runner instead of the pipeline: date and number look-alikes,
the retracted value reported as the answer, a value smuggled into a missing or hidden item, a confident answer for
an unresolved contradiction, one option too many, option text without a part id, evidence two segments off or from
the retracted statement, one-sided conflict evidence, an unreported or wrongly pre-selected key fact conflict, the
neighbour's roof as a flag, flags with a wrong level or no rule id, every planted bad photo accepted as good, wrong
objects sorted into slots, duplicates, six kinds of malformed output, the same status for every item, every flag
raised at once, and a server run that fails, hangs, or failed in an older run.

## Not covered

- Audio. The pipeline gets Reonic-format transcripts, so accents and noise are only present as wrong speaker labels.
- Real photos. All photos are AI-generated (Reonic's 48 and our 15) or local edits of them.
- Handwriting, and documents other than one power of attorney.
- Checklists with other structures than Reonic's example. The conditional checklist is that example plus rules.
- Visits 06 to 15 are short (9 to 51 segments) to keep model calls low. Reonic's real transcripts are longer.
