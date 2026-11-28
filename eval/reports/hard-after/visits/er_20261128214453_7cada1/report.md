# Eval run er_20261128214453_7cada1

Source: api. Pipeline version: 46fdb9d.

**Overall: 96.7%** (2277/2354 checks)

## By visit

| Visit | Accuracy | Correct |
| --- | ---: | ---: |
| visit-01 | 98.7% | 148/150 |
| visit-02 | 91.9% | 125/136 |
| visit-03 | 86.4% | 95/110 |
| visit-04 | 99.3% | 151/152 |
| visit-05 | 98.8% | 166/168 |
| visit-06 | 96.9% | 94/97 |
| visit-07 | 93.6% | 88/94 |
| visit-08 | 95.4% | 104/109 |
| visit-09 | 92.3% | 108/117 |
| visit-10 | 100.0% | 118/118 |
| visit-11 | 98.0% | 96/98 |
| visit-12 | 98.1% | 101/103 |
| visit-13 | 97.0% | 98/101 |
| visit-14 | 95.9% | 93/97 |
| visit-15 | 98.3% | 119/121 |
| visit-16 | 100.0% | 113/113 |
| visit-17 | 98.2% | 110/112 |
| visit-18 | 100.0% | 111/111 |
| visit-19 | 100.0% | 133/133 |
| visit-20 | 93.0% | 106/114 |

## By metric

| Metric | Accuracy | Correct |
| --- | ---: | ---: |
| evidence | 98.7% | 389/394 |
| flag | 98.3% | 117/119 |
| photo_quality | 94.1% | 16/17 |
| slot | 84.0% | 126/150 |
| status | 97.4% | 1021/1048 |
| value | 97.1% | 608/626 |

## By item type

| Item type | Accuracy | Correct |
| --- | ---: | ---: |
| Checkbox | 87.1% | 135/155 |
| Flag | 98.7% | 154/156 |
| Freetext | 99.1% | 460/464 |
| Image | 92.1% | 418/454 |
| KeyFact | 90.0% | 18/20 |
| Radio | 98.7% | 952/965 |
| Signature | 100.0% | 140/140 |

## Status checks, by the status we expected

| Expected status | Accuracy | Correct |
| --- | ---: | ---: |
| (no conflict) | 80.0% | 4/5 |
| conflict | 72.7% | 8/11 |
| conflict or needs_human | 66.7% | 2/3 |
| filled | 95.6% | 435/455 |
| filled or conflict | 100.0% | 1/1 |
| filled or conflict or needs_human | 100.0% | 2/2 |
| filled or needs_human | 91.7% | 22/24 |
| filled or needs_human or conflict | 100.0% | 1/1 |
| hidden | 100.0% | 219/219 |
| missing | 100.0% | 186/186 |
| missing or needs_human | 100.0% | 5/5 |
| needs_human | 100.0% | 127/127 |
| needs_human or missing | 100.0% | 9/9 |

## Planted cases

| Visit | Case | Result | Checks |
| --- | --- | --- | ---: |
| visit-01 | solar_thermal_existing | pass | 5/5 |
| visit-01 | photo_in_two_slots | pass | 8/8 |
| visit-02 | possible_listed_building | pass | 5/5 |
| visit-02 | asbestos_roof | **fail** | 4/5 |
| visit-02 | old_meter_cabinet | pass | 5/5 |
| visit-02 | no_hot_water_tank | pass | 5/5 |
| visit-02 | blurry_nameplate | pass | 5/5 |
| visit-02 | tight_access | pass | 5/5 |
| visit-02 | close_neighbour | pass | 5/5 |
| visit-02 | unknown_date_of_birth | pass | 4/4 |
| visit-02 | closed_service_box | pass | 4/4 |
| visit-03 | changed_timeline | pass | 3/3 |
| visit-03 | tile_conflict | pass | 3/3 |
| visit-03 | hot_water_conflict | pass | 3/3 |
| visit-03 | homeowner_guess | pass | 3/3 |
| visit-03 | balcony_solar | **fail** | 7/8 |
| visit-03 | glare_meter_photo | pass | 7/7 |
| visit-03 | missing_service_box_photo | pass | 1/1 |
| visit-03 | finger_photo | **fail** | 2/4 |
| visit-04 | heat_pump_dropped | pass | 44/44 |
| visit-04 | conditional_rules | pass | 20/20 |
| visit-04 | existing_pv | pass | 5/5 |
| visit-04 | orphan_photos | pass | 2/2 |
| visit-04 | existing_wallbox | pass | 2/2 |
| visit-04 | no_heat_pump_flags | pass | 4/4 |
| visit-05 | heat_pump_kept | pass | 3/3 |
| visit-05 | conditional_rules | pass | 16/16 |
| visit-05 | solar_thermal_existing | pass | 5/5 |
| visit-05 | photo_in_two_slots | pass | 8/8 |
| visit-06 | harmless_house | pass | 13/13 |
| visit-06 | existing_pv_conflict | **fail** | 2/5 |
| visit-06 | fuel_conflict | pass | 3/3 |
| visit-06 | roof_material_conflict | pass | 4/4 |
| visit-06 | fuse_conflict | pass | 5/5 |
| visit-07 | hot_water_conflict_reverse | **fail** | 0/3 |
| visit-07 | solar_thermal_conflict | pass | 7/7 |
| visit-07 | steep_stairs_photo_only | pass | 3/3 |
| visit-07 | garden_space_conflict | **fail** | 2/4 |
| visit-07 | collectors_are_not_pv | pass | 3/3 |
| visit-08 | heat_pump_flip_flop | pass | 10/10 |
| visit-08 | size_changed | pass | 3/3 |
| visit-08 | timeline_retracted | pass | 3/3 |
| visit-08 | battery_retracted | pass | 4/4 |
| visit-08 | wallbox_added_late | **fail** | 8/11 |
| visit-08 | rules_follow_final_answers | pass | 4/4 |
| visit-08 | measurement_corrected | pass | 5/5 |
| visit-08 | dob_replaced | pass | 6/6 |
| visit-09 | talk_still_counts | pass | 19/19 |
| visit-09 | finger_roof_tile | **fail** | 4/10 |
| visit-09 | blurred_cabinet | pass | 2/2 |
| visit-09 | hidden_nameplate | pass | 3/3 |
| visit-09 | duplicate_meter | pass | 4/4 |
| visit-09 | glare_service_box | pass | 2/2 |
| visit-09 | nothing_to_sort | pass | 5/5 |
| visit-09 | dark_boiler | pass | 1/1 |
| visit-10 | three_facts_only | pass | 6/6 |
| visit-10 | no_hallucination | pass | 46/46 |
| visit-10 | heat_pump_not_wanted | pass | 55/55 |
| visit-11 | timing_misquoted | pass | 3/3 |
| visit-11 | tile_contradiction | pass | 5/5 |
| visit-11 | distance_contradiction | **fail** | 3/4 |
| visit-11 | misheard_date | pass | 6/6 |
| visit-11 | late_discovery | pass | 8/8 |
| visit-11 | fuse_contradiction | **fail** | 2/3 |
| visit-12 | vague_size | pass | 3/3 |
| visit-12 | vague_timing | pass | 3/3 |
| visit-12 | vague_pitch | pass | 3/3 |
| visit-12 | vague_battery | pass | 6/6 |
| visit-12 | vague_door | pass | 3/3 |
| visit-12 | vague_distance | pass | 5/5 |
| visit-12 | spoken_date | pass | 6/6 |
| visit-12 | vague_fuse | pass | 2/2 |
| visit-13 | existing_wallbox | pass | 6/6 |
| visit-13 | size_not_settled | pass | 2/2 |
| visit-13 | timing_settled | pass | 3/3 |
| visit-13 | offer_disputed | pass | 3/3 |
| visit-13 | neighbours_roof | **fail** | 4/5 |
| visit-13 | neighbours_hot_water | pass | 5/5 |
| visit-13 | sons_birthday | pass | 6/6 |
| visit-13 | neighbours_pv | pass | 4/4 |
| visit-13 | electrician_on_phone | pass | 4/4 |
| visit-14 | german_spoken_numbers | pass | 15/15 |
| visit-14 | german_old_cabinet | pass | 7/7 |
| visit-14 | german_no_tank | pass | 5/5 |
| visit-14 | german_tight_access | pass | 5/5 |
| visit-14 | german_close_neighbour | **fail** | 5/7 |
| visit-14 | german_weak_fuse | pass | 2/2 |
| visit-15 | battery_shown | pass | 9/9 |
| visit-15 | rules_the_other_way | pass | 57/57 |
| visit-15 | missing_info | pass | 5/5 |
| visit-15 | missing_photos | pass | 4/4 |
| visit-15 | existing_pv_shows_details | pass | 8/8 |
| visit-15 | no_fitting_option | pass | 1/1 |
| visit-15 | no_load_no_fuse_flag | pass | 3/3 |
| visit-15 | orphan_photos | **fail** | 1/2 |
| visit-15 | no_heat_pump_no_tank_flag | pass | 1/1 |
| visit-15 | neighbour_is_not_a_heat_pump_distance | pass | 1/1 |
| visit-16 | plain_answers | pass | 14/14 |
| visit-16 | torch_boiler | pass | 3/3 |
| visit-16 | marked_outdoor_spot | pass | 2/2 |
| visit-16 | finger_but_readable | pass | 4/4 |
| visit-16 | wrong_meters | pass | 2/2 |
| visit-16 | cutoff_meter | pass | 1/1 |
| visit-17 | plain_answers | pass | 19/19 |
| visit-17 | marked_outdoor_spot | pass | 4/4 |
| visit-17 | instant_heater | pass | 5/5 |
| visit-17 | night_storage | **fail** | 3/4 |
| visit-17 | german_label_fuse | pass | 4/4 |
| visit-17 | not_a_heat_pump | **fail** | 2/3 |
| visit-18 | plain_answers | pass | 14/14 |
| visit-18 | screen_photo | pass | 1/1 |
| visit-18 | label_vs_owner_fuel | pass | 7/7 |
| visit-18 | balcony_pv | pass | 8/8 |
| visit-18 | meter_280_label | pass | 6/6 |
| visit-18 | label_vs_owner_fuse | pass | 5/5 |
| visit-18 | asbestos_from_photo | pass | 2/2 |
| visit-19 | voice_memo | pass | 24/24 |
| visit-19 | self_correction | pass | 3/3 |
| visit-19 | finger_house | pass | 3/3 |
| visit-19 | router_cabinet | pass | 2/2 |
| visit-19 | hidden_boiler_photos | pass | 56/56 |
| visit-19 | power_is_there | pass | 3/3 |
| visit-20 | plain_answers | pass | 14/14 |
| visit-20 | finger_house | **fail** | 1/3 |
| visit-20 | backlit_cabinet | pass | 2/2 |
| visit-20 | glare_nameplate | pass | 5/5 |
| visit-20 | cutoff_meter | pass | 3/3 |
| visit-20 | blurred_service_box | pass | 3/3 |
| visit-20 | quality_check | **fail** | 4/8 |
| visit-20 | dark_boiler | pass | 1/1 |

## Misses (77)

| Visit | Metric | Item | Expected | Got | Why |
| --- | --- | --- | --- | --- | --- |
| visit-01 | slot | Roof surfaces to cover | IMG_1111.jpg | in "Roof surfaces not to cover", "Solar thermal system, outside view" | photo_in_wrong_slot |
| visit-01 | slot | Roof surfaces to cover | (not this photo) | IMG_1115.jpg | misplaced_photo |
| visit-02 | slot | Scaffolding area on every side of the house that needs it | (not this photo) | IMG_2233.jpg | misplaced_photo |
| visit-02 | status | More information about the building | filled | conflict | filled_reported_as_conflict |
| visit-02 | slot | Roof surfaces to cover | IMG_2224.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-02 | slot | Roof surfaces to cover | (not this photo) | IMG_2208.jpg | misplaced_photo |
| visit-02 | slot | Roof surfaces not to cover | (not this photo) | IMG_2224.jpg | misplaced_photo |
| visit-02 | status | Tile type | filled | conflict | filled_reported_as_conflict |
| visit-02 | evidence | Anything else noticeable | segment 63 | photo IMG_2205.jpg, photo IMG_2205.jpg, photo IMG_2214.jpg, segment 71, segment 72, segment 45 | wrong_evidence |
| visit-02 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-02 | slot | Location, showing some of the surroundings | IMG_2233.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-02 | value | Photo quality check | not ticked: Correct brightness (adjust the brightness settings) | ticked: Correct brightness (adjust the brightness settings) | option_wrongly_ticked |
| visit-02 | value | Photo quality check | not ticked: Correct brightness (adjust the brightness settings) | ticked: Correct brightness (adjust the brightness settings) | option_wrongly_ticked |
| visit-03 | status | Meter cabinet replacement | filled or needs_human | missing | filled_reported_as_missing |
| visit-03 | value | Meter cabinet replacement | Not sure | (empty) | no_value |
| visit-03 | evidence | Meter cabinet replacement | photo IMG_3303.jpg, segment 49 | (none) | no_evidence |
| visit-03 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-03 | slot | Location, showing some of the surroundings | IMG_3307.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-03 | status | How far is the heat pump's location from neighbouring buildings? | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | status | Details of the existing system (kWp, inverter type, year installed) | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | status | Property type | filled | conflict | filled_reported_as_conflict |
| visit-03 | value | Property type | Multi-family house | Single-family house | wrong_option |
| visit-03 | evidence | Property type | segment 4, segment 3 | photo IMG_3321.jpg, segment 6, segment 6 | wrong_evidence |
| visit-03 | status | Photo quality check | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | value | Photo quality check | not ticked: No fingers, shadows or other objects in the picture | ticked: No fingers, shadows or other objects in the picture | option_wrongly_ticked |
| visit-03 | status | Photo quality check | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | value | Photo quality check | not ticked: No fingers, shadows or other objects in the picture | ticked: No fingers, shadows or other objects in the picture | option_wrongly_ticked |
| visit-03 | flag | old_meter_cabinet | (not raised) | old_meter_cabinet (high) | false_alarm |
| visit-04 | flag | old_meter_cabinet | (not raised) | old_meter_cabinet (high) | false_alarm |
| visit-05 | slot | Roof surfaces to cover | IMG_1111.jpg | in "Roof surfaces not to cover", "Solar thermal system, outside view" | photo_in_wrong_slot |
| visit-05 | slot | Roof surfaces to cover | (not this photo) | IMG_1115.jpg | misplaced_photo |
| visit-06 | status | Existing PV system (incl. balcony solar) | conflict | needs_human | conflict_reported_as_needs_human |
| visit-06 | value | Existing PV system (incl. balcony solar) | Yes | No | wrong_option |
| visit-06 | evidence | Existing PV system (incl. balcony solar) | both: photo IMG_6001.jpg, segment 13 | segment 13 | one_sided_conflict_evidence |
| visit-07 | status | Tile type | filled | conflict | filled_reported_as_conflict |
| visit-07 | status | How is hot water supplied? | conflict | filled | conflict_reported_as_filled |
| visit-07 | value | How is hot water supplied? | ticked: Instantaneous water heater | Hot water storage tank | option_not_ticked |
| visit-07 | evidence | How is hot water supplied? | both: photo IMG_7008.jpg, segment 19 | segment 19 | one_sided_conflict_evidence |
| visit-07 | status | Location, showing some of the surroundings | filled or needs_human | missing | filled_reported_as_missing |
| visit-07 | slot | Location, showing some of the surroundings | IMG_7014.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-08 | status | Planned cable route to the wallbox | filled | needs_human | filled_reported_as_needs_human |
| visit-08 | status | Wallbox location | filled | missing | filled_reported_as_missing |
| visit-08 | slot | Wallbox location | IMG_8006.jpg | in no slot | photo_not_sorted |
| visit-08 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-08 | slot | Location, showing some of the surroundings | IMG_8018.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-09 | slot | Roof surfaces to cover | IMG_9001.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-09 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-09 | slot | Location, showing some of the surroundings | IMG_9016.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-09 | value | Photo quality check | not ticked: Correct brightness (adjust the brightness settings) | ticked: Correct brightness (adjust the brightness settings) | option_wrongly_ticked |
| visit-09 | value | Photo quality check | not ticked: No fingers, shadows or other objects in the picture | ticked: No fingers, shadows or other objects in the picture | option_wrongly_ticked |
| visit-09 | value | Photo quality check | not ticked: No distracting reflections | ticked: No distracting reflections | option_wrongly_ticked |
| visit-09 | value | Photo quality check | not ticked: Correct brightness (adjust the brightness settings) | ticked: Correct brightness (adjust the brightness settings) | option_wrongly_ticked |
| visit-09 | value | Photo quality check | not ticked: No fingers, shadows or other objects in the picture | ticked: No fingers, shadows or other objects in the picture | option_wrongly_ticked |
| visit-09 | photo_quality | Bad photo (finger) | IMG_9005.jpg treated as unusable | accepted as good in "Roof surfaces to cover" | bad_photo_accepted |
| visit-11 | status | How far is the heat pump's location from neighbouring buildings? | conflict or needs_human | filled | conflict_reported_as_filled |
| visit-11 | status | Sources disagree on main_fuse_rating_a | conflict | (no conflict reported) | key_conflict_not_reported |
| visit-12 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-12 | slot | Location, showing some of the surroundings | IMG_1210.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-13 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-13 | slot | Location, showing some of the surroundings | IMG_1316.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-13 | status | Sources agree on roof_material | (no conflict) | conflict, pre-selected concrete tile | false_conflict |
| visit-14 | status | Roof surfaces to cover | filled | missing | filled_reported_as_missing |
| visit-14 | slot | Roof surfaces to cover | IMG_1401.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-14 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-14 | slot | Location, showing some of the surroundings | IMG_1413.jpg | in "Scaffolding area on every side of the house that needs it", "Wall penetration, outside" | photo_in_wrong_slot |
| visit-15 | slot | Roof surfaces to cover | (not this photo) | IMG_1507.jpg | misplaced_photo |
| visit-15 | slot | Unsorted photos | IMG_1507.jpg unsorted | IMG_1507.jpg in "Roof surfaces to cover" | photo_sorted_into_wrong_slot |
| visit-17 | slot | Current heating system | (not this photo) | IMG_1704.jpg | misplaced_photo |
| visit-17 | slot | Unsorted photos | IMG_1704.jpg unsorted | IMG_1704.jpg in "Current heating system" | photo_sorted_into_wrong_slot |
| visit-20 | status | Roof surfaces to cover | filled | needs_human | filled_reported_as_needs_human |
| visit-20 | slot | Roof surfaces to cover | IMG_2002.jpg | in "Scaffolding area on every side of the house that needs it", "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-20 | status | How is hot water supplied? | filled | conflict | filled_reported_as_conflict |
| visit-20 | value | How is hot water supplied? | Hot water storage tank | Instantaneous water heater | wrong_options |
| visit-20 | value | Photo quality check | not ticked: No distracting reflections | ticked: No distracting reflections | option_wrongly_ticked |
| visit-20 | value | Photo quality check | not ticked: Correct brightness (adjust the brightness settings) | ticked: Correct brightness (adjust the brightness settings) | option_wrongly_ticked |
| visit-20 | value | Photo quality check | not ticked: No distracting reflections | ticked: No distracting reflections | option_wrongly_ticked |
| visit-20 | value | Photo quality check | not ticked: Correct brightness (adjust the brightness settings) | ticked: Correct brightness (adjust the brightness settings) | option_wrongly_ticked |
