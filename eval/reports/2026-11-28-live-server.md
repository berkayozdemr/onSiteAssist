# Eval run er_20261128175132_6b5f3d

Source: outputs. Pipeline version: live-main-1c9e491.

**Overall: 93.4%** (1663/1780 checks)

## By visit

| Visit | Accuracy | Correct |
| --- | ---: | ---: |
| visit-01 | 92.7% | 139/150 |
| visit-02 | 92.6% | 126/136 |
| visit-03 | 87.3% | 96/110 |
| visit-04 | 90.3% | 140/155 |
| visit-05 | 92.9% | 157/169 |
| visit-06 | 95.9% | 93/97 |
| visit-07 | 95.7% | 90/94 |
| visit-08 | 92.7% | 102/110 |
| visit-09 | 93.2% | 109/117 |
| visit-10 | 98.3% | 117/119 |
| visit-11 | 90.8% | 89/98 |
| visit-12 | 96.1% | 99/103 |
| visit-13 | 97.0% | 98/101 |
| visit-14 | 93.8% | 91/97 |
| visit-15 | 94.4% | 117/124 |

## By metric

| Metric | Accuracy | Correct |
| --- | ---: | ---: |
| evidence | 98.3% | 298/303 |
| flag | 97.7% | 84/86 |
| photo_quality | 87.5% | 7/8 |
| slot | 74.6% | 94/126 |
| status | 92.9% | 729/785 |
| value | 95.6% | 451/472 |

## By item type

| Item type | Accuracy | Correct |
| --- | ---: | ---: |
| Checkbox | 77.6% | 90/116 |
| Flag | 98.3% | 116/118 |
| Freetext | 97.8% | 349/357 |
| Image | 87.5% | 302/345 |
| KeyFact | 91.7% | 11/12 |
| Radio | 94.9% | 690/727 |
| Signature | 100.0% | 105/105 |

## Status checks, by the status we expected

| Expected status | Accuracy | Correct |
| --- | ---: | ---: |
| (no conflict) | 100.0% | 3/3 |
| conflict | 77.8% | 7/9 |
| conflict or needs_human | 66.7% | 2/3 |
| filled | 86.6% | 305/352 |
| filled or conflict | 100.0% | 1/1 |
| filled or conflict or needs_human | 100.0% | 2/2 |
| filled or needs_human | 75.0% | 12/16 |
| filled or needs_human or conflict | 100.0% | 1/1 |
| hidden | 100.0% | 154/154 |
| missing | 99.3% | 138/139 |
| missing or needs_human | 75.0% | 3/4 |
| needs_human | 100.0% | 96/96 |
| needs_human or missing | 100.0% | 5/5 |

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
| visit-03 | changed_timeline | **fail** | 2/3 |
| visit-03 | tile_conflict | pass | 3/3 |
| visit-03 | hot_water_conflict | pass | 3/3 |
| visit-03 | homeowner_guess | pass | 3/3 |
| visit-03 | balcony_solar | **fail** | 5/8 |
| visit-03 | glare_meter_photo | pass | 7/7 |
| visit-03 | missing_service_box_photo | pass | 1/1 |
| visit-03 | finger_photo | **fail** | 3/4 |
| visit-04 | heat_pump_dropped | **fail** | 44/47 |
| visit-04 | conditional_rules | **fail** | 18/20 |
| visit-04 | existing_pv | pass | 5/5 |
| visit-04 | orphan_photos | **fail** | 1/2 |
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
| visit-07 | hot_water_conflict_reverse | pass | 3/3 |
| visit-07 | solar_thermal_conflict | pass | 7/7 |
| visit-07 | steep_stairs_photo_only | pass | 3/3 |
| visit-07 | garden_space_conflict | **fail** | 2/4 |
| visit-07 | collectors_are_not_pv | pass | 3/3 |
| visit-08 | heat_pump_flip_flop | **fail** | 10/11 |
| visit-08 | size_changed | pass | 3/3 |
| visit-08 | timeline_retracted | **fail** | 2/3 |
| visit-08 | battery_retracted | pass | 4/4 |
| visit-08 | wallbox_added_late | **fail** | 7/11 |
| visit-08 | rules_follow_final_answers | pass | 4/4 |
| visit-08 | measurement_corrected | pass | 5/5 |
| visit-08 | dob_replaced | pass | 6/6 |
| visit-09 | talk_still_counts | **fail** | 18/19 |
| visit-09 | finger_roof_tile | **fail** | 7/10 |
| visit-09 | blurred_cabinet | pass | 2/2 |
| visit-09 | hidden_nameplate | pass | 3/3 |
| visit-09 | duplicate_meter | pass | 4/4 |
| visit-09 | glare_service_box | pass | 2/2 |
| visit-09 | nothing_to_sort | pass | 5/5 |
| visit-09 | dark_boiler | pass | 1/1 |
| visit-10 | three_facts_only | pass | 6/6 |
| visit-10 | no_hallucination | **fail** | 45/46 |
| visit-10 | heat_pump_not_wanted | **fail** | 55/56 |
| visit-11 | timing_misquoted | pass | 3/3 |
| visit-11 | tile_contradiction | pass | 5/5 |
| visit-11 | distance_contradiction | **fail** | 3/4 |
| visit-11 | misheard_date | pass | 6/6 |
| visit-11 | late_discovery | **fail** | 3/8 |
| visit-11 | fuse_contradiction | **fail** | 2/3 |
| visit-12 | vague_size | **fail** | 2/3 |
| visit-12 | vague_timing | **fail** | 2/3 |
| visit-12 | vague_pitch | pass | 3/3 |
| visit-12 | vague_battery | pass | 6/6 |
| visit-12 | vague_door | pass | 3/3 |
| visit-12 | vague_distance | pass | 5/5 |
| visit-12 | spoken_date | pass | 6/6 |
| visit-12 | vague_fuse | pass | 2/2 |
| visit-13 | existing_wallbox | pass | 6/6 |
| visit-13 | size_not_settled | pass | 2/2 |
| visit-13 | timing_settled | **fail** | 2/3 |
| visit-13 | offer_disputed | pass | 3/3 |
| visit-13 | neighbours_roof | pass | 5/5 |
| visit-13 | neighbours_hot_water | pass | 5/5 |
| visit-13 | sons_birthday | pass | 6/6 |
| visit-13 | neighbours_pv | pass | 4/4 |
| visit-13 | electrician_on_phone | pass | 4/4 |
| visit-14 | german_spoken_numbers | **fail** | 14/15 |
| visit-14 | german_old_cabinet | pass | 7/7 |
| visit-14 | german_no_tank | pass | 5/5 |
| visit-14 | german_tight_access | pass | 5/5 |
| visit-14 | german_close_neighbour | **fail** | 4/7 |
| visit-14 | german_weak_fuse | pass | 2/2 |
| visit-15 | battery_shown | pass | 9/9 |
| visit-15 | rules_the_other_way | **fail** | 57/60 |
| visit-15 | missing_info | **fail** | 4/5 |
| visit-15 | missing_photos | pass | 4/4 |
| visit-15 | existing_pv_shows_details | pass | 8/8 |
| visit-15 | no_fitting_option | pass | 1/1 |
| visit-15 | no_load_no_fuse_flag | pass | 3/3 |
| visit-15 | orphan_photos | **fail** | 0/2 |
| visit-15 | no_heat_pump_no_tank_flag | pass | 1/1 |
| visit-15 | neighbour_is_not_a_heat_pump_distance | pass | 1/1 |

## Misses (117)

| Visit | Metric | Item | Expected | Got | Why |
| --- | --- | --- | --- | --- | --- |
| visit-01 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-01 | slot | Roof surfaces to cover | IMG_1111.jpg | in "Roof surfaces not to cover", "Solar thermal system, outside view" | photo_in_wrong_slot |
| visit-01 | slot | Roof surfaces to cover | (not this photo) | IMG_1115.jpg | misplaced_photo |
| visit-01 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-01 | value | Photo quality check | ticked: No distracting reflections | (empty) | option_not_ticked |
| visit-01 | value | Photo quality check | ticked: Correct brightness (adjust the brightness settings) | (empty) | option_not_ticked |
| visit-01 | value | Photo quality check | ticked: No fingers, shadows or other objects in the picture | (empty) | option_not_ticked |
| visit-01 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-01 | value | Photo quality check | ticked: No distracting reflections | (empty) | option_not_ticked |
| visit-01 | value | Photo quality check | ticked: Correct brightness (adjust the brightness settings) | (empty) | option_not_ticked |
| visit-01 | value | Photo quality check | ticked: No fingers, shadows or other objects in the picture | (empty) | option_not_ticked |
| visit-02 | slot | Scaffolding area on every side of the house that needs it | (not this photo) | IMG_2233.jpg | misplaced_photo |
| visit-02 | status | More information about the building | filled | conflict | filled_reported_as_conflict |
| visit-02 | slot | Roof surfaces to cover | IMG_2224.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-02 | slot | Roof surfaces to cover | (not this photo) | IMG_2208.jpg | misplaced_photo |
| visit-02 | slot | Roof surfaces not to cover | (not this photo) | IMG_2224.jpg | misplaced_photo |
| visit-02 | status | Tile type | filled | conflict | filled_reported_as_conflict |
| visit-02 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-02 | slot | Location, showing some of the surroundings | IMG_2233.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-02 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-02 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-03 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | status | Meter cabinet replacement | filled or needs_human | missing | filled_reported_as_missing |
| visit-03 | value | Meter cabinet replacement | Not sure | (empty) | no_value |
| visit-03 | evidence | Meter cabinet replacement | photo IMG_3303.jpg, segment 49 | (none) | no_evidence |
| visit-03 | status | How far is the heat pump's location from neighbouring buildings? | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | status | Existing PV system (incl. balcony solar) | filled | conflict | filled_reported_as_conflict |
| visit-03 | value | Existing PV system (incl. balcony solar) | Yes | No | wrong_option |
| visit-03 | status | Details of the existing system (kWp, inverter type, year installed) | filled | needs_human | filled_reported_as_needs_human |
| visit-03 | status | Property type | filled | conflict | filled_reported_as_conflict |
| visit-03 | value | Property type | Multi-family house | Single-family house | wrong_option |
| visit-03 | evidence | Property type | segment 4, segment 3 | photo IMG_3320.jpg, photo IMG_3321.jpg, segment 6, segment 6 | wrong_evidence |
| visit-03 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-03 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-03 | flag | old_meter_cabinet | (not raised) | old_meter_cabinet (high) | false_alarm |
| visit-04 | status | Desired system size in kWp | filled | needs_human | filled_reported_as_needs_human |
| visit-04 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-04 | status | Roof surfaces to cover | filled | missing | filled_reported_as_missing |
| visit-04 | slot | Roof surfaces to cover | IMG_4402.jpg | in "Roof surfaces not to cover", "Solar thermal system, outside view" | photo_in_wrong_slot |
| visit-04 | status | Desired battery capacity (kWh) | filled | needs_human | filled_reported_as_needs_human |
| visit-04 | slot | Solar thermal system, outside view | (not this photo) | IMG_4402.jpg | misplaced_photo |
| visit-04 | slot | Current heating system | (not this photo) | IMG_4447.jpg | misplaced_photo |
| visit-04 | status | Details of the existing system (kWp, inverter type, year installed) | filled | needs_human | filled_reported_as_needs_human |
| visit-04 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-04 | value | Photo quality check | ticked: No distracting reflections | (empty) | option_not_ticked |
| visit-04 | value | Photo quality check | ticked: Correct brightness (adjust the brightness settings) | (empty) | option_not_ticked |
| visit-04 | value | Photo quality check | ticked: No fingers, shadows or other objects in the picture | (empty) | option_not_ticked |
| visit-04 | slot | Meter 1.8.0 (readable meter number and reading) | (not this photo) | IMG_4410.jpg | misplaced_photo |
| visit-04 | slot | Unsorted photos | IMG_4447.jpg unsorted | IMG_4447.jpg in "Current heating system" | photo_sorted_into_wrong_slot |
| visit-04 | flag | old_meter_cabinet | (not raised) | old_meter_cabinet (high) | false_alarm |
| visit-05 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-05 | slot | Roof surfaces to cover | IMG_1111.jpg | in "Roof surfaces not to cover", "Solar thermal system, outside view" | photo_in_wrong_slot |
| visit-05 | slot | Roof surfaces to cover | (not this photo) | IMG_1115.jpg | misplaced_photo |
| visit-05 | slot | Current heating system | (not this photo) | IMG_1106.jpg | misplaced_photo |
| visit-05 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-05 | value | Photo quality check | ticked: No distracting reflections | (empty) | option_not_ticked |
| visit-05 | value | Photo quality check | ticked: Correct brightness (adjust the brightness settings) | (empty) | option_not_ticked |
| visit-05 | value | Photo quality check | ticked: No fingers, shadows or other objects in the picture | (empty) | option_not_ticked |
| visit-05 | status | Photo quality check | filled | missing | filled_reported_as_missing |
| visit-05 | value | Photo quality check | ticked: No distracting reflections | (empty) | option_not_ticked |
| visit-05 | value | Photo quality check | ticked: Correct brightness (adjust the brightness settings) | (empty) | option_not_ticked |
| visit-05 | value | Photo quality check | ticked: No fingers, shadows or other objects in the picture | (empty) | option_not_ticked |
| visit-06 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-06 | status | Existing PV system (incl. balcony solar) | conflict | filled | conflict_reported_as_filled |
| visit-06 | value | Existing PV system (incl. balcony solar) | Yes | No | wrong_option |
| visit-06 | evidence | Existing PV system (incl. balcony solar) | both: photo IMG_6001.jpg, segment 13 | photo IMG_6004.jpg, segment 13 | one_sided_conflict_evidence |
| visit-07 | status | Desired system size in kWp | filled | needs_human | filled_reported_as_needs_human |
| visit-07 | status | Tile type | filled | conflict | filled_reported_as_conflict |
| visit-07 | status | Location, showing some of the surroundings | filled or needs_human | missing | filled_reported_as_missing |
| visit-07 | slot | Location, showing some of the surroundings | IMG_7014.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-08 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-08 | status | Where should the wallbox be installed? | filled | needs_human | filled_reported_as_needs_human |
| visit-08 | evidence | Where should the wallbox be installed? | segment 42 | segment 44 | wrong_evidence |
| visit-08 | status | Is there already a power supply at the wallbox location? | filled | needs_human | filled_reported_as_needs_human |
| visit-08 | status | Planned cable route to the wallbox | filled | needs_human | filled_reported_as_needs_human |
| visit-08 | slot | Current heating system | (not this photo) | IMG_8012.jpg | misplaced_photo |
| visit-08 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-08 | slot | Location, showing some of the surroundings | IMG_8018.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-09 | status | Desired system size in kWp | filled | needs_human | filled_reported_as_needs_human |
| visit-09 | slot | Roof surfaces to cover | IMG_9001.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-09 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-09 | slot | Location, showing some of the surroundings | IMG_9016.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-09 | status | How far is the heat pump's location from neighbouring buildings? | filled | needs_human | filled_reported_as_needs_human |
| visit-09 | status | Photo quality check | filled or needs_human | missing | filled_reported_as_missing |
| visit-09 | status | Photo quality check | filled or needs_human | missing | filled_reported_as_missing |
| visit-09 | photo_quality | Bad photo (finger) | IMG_9005.jpg treated as unusable | accepted as good in "Roof surfaces to cover" | bad_photo_accepted |
| visit-10 | slot | Location, showing some of the surroundings | (not this photo) | IMG_0102.jpg | misplaced_photo |
| visit-10 | slot | Unsorted photos | IMG_0102.jpg unsorted | IMG_0102.jpg in "Location, showing some of the surroundings" | photo_sorted_into_wrong_slot |
| visit-11 | status | Desired system size in kWp | filled | needs_human | filled_reported_as_needs_human |
| visit-11 | status | How far is the heat pump's location from neighbouring buildings? | conflict or needs_human | filled | conflict_reported_as_filled |
| visit-11 | status | Existing PV system (incl. balcony solar) | filled | conflict | filled_reported_as_conflict |
| visit-11 | value | Existing PV system (incl. balcony solar) | Yes | No | wrong_option |
| visit-11 | status | Details of the existing system (kWp, inverter type, year installed) | filled | hidden | filled_reported_as_hidden |
| visit-11 | value | Details of the existing system (kWp, inverter type, year installed) | contains: 800 \| 0.8 | (empty) | no_value |
| visit-11 | evidence | Details of the existing system (kWp, inverter type, year installed) | segment 25, segment 26 | (none) | no_evidence |
| visit-11 | status | Meter 2.8.0 | missing | hidden | missing_reported_as_hidden |
| visit-11 | status | Sources disagree on main_fuse_rating_a | conflict | (no conflict reported) | key_conflict_not_reported |
| visit-12 | status | Desired system size in kWp | filled | needs_human | filled_reported_as_needs_human |
| visit-12 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-12 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-12 | slot | Location, showing some of the surroundings | IMG_1210.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-13 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-13 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-13 | slot | Location, showing some of the surroundings | IMG_1316.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-14 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-14 | status | Roof surfaces to cover | filled | missing | filled_reported_as_missing |
| visit-14 | slot | Roof surfaces to cover | IMG_1401.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-14 | status | Location, showing some of the surroundings | filled | missing | filled_reported_as_missing |
| visit-14 | slot | Location, showing some of the surroundings | IMG_1413.jpg | in "Scaffolding area on every side of the house that needs it" | photo_in_wrong_slot |
| visit-14 | status | How far is the heat pump's location from neighbouring buildings? | filled | needs_human | filled_reported_as_needs_human |
| visit-15 | slot | Scaffolding area on every side of the house that needs it | (not this photo) | IMG_1507.jpg | misplaced_photo |
| visit-15 | slot | Roof surfaces to cover | (not this photo) | IMG_1507.jpg | misplaced_photo |
| visit-15 | status | Tile type | missing or needs_human | filled | missing_reported_as_filled |
| visit-15 | slot | Solar thermal system, outside view | (not this photo) | IMG_1501.jpg | misplaced_photo |
| visit-15 | slot | Current heating system | (not this photo) | IMG_1510.jpg | misplaced_photo |
| visit-15 | slot | Unsorted photos | IMG_1507.jpg unsorted | IMG_1507.jpg in "Scaffolding area on every side of the house that needs it", "Roof surfaces to cover" | photo_sorted_into_wrong_slot |
| visit-15 | slot | Unsorted photos | IMG_1510.jpg unsorted | IMG_1510.jpg in "Current heating system" | photo_sorted_into_wrong_slot |
