# Eval run er_20261128205213_9744ce

Source: api. Pipeline version: 6935469.

**Overall: 96.8%** (566/585 checks)

## By visit

| Visit | Accuracy | Correct |
| --- | ---: | ---: |
| visit-16 | 98.2% | 111/113 |
| visit-17 | 99.1% | 111/112 |
| visit-18 | 98.2% | 109/111 |
| visit-19 | 97.0% | 131/135 |
| visit-20 | 91.2% | 104/114 |

## By metric

| Metric | Accuracy | Correct |
| --- | ---: | ---: |
| evidence | 100.0% | 91/91 |
| flag | 93.9% | 31/33 |
| photo_quality | 100.0% | 9/9 |
| slot | 82.9% | 29/35 |
| status | 96.2% | 253/263 |
| value | 99.4% | 153/154 |

## By item type

| Item type | Accuracy | Correct |
| --- | ---: | ---: |
| Checkbox | 89.7% | 35/39 |
| Flag | 94.7% | 36/38 |
| Freetext | 100.0% | 107/107 |
| Image | 94.2% | 113/120 |
| KeyFact | 100.0% | 8/8 |
| Radio | 97.5% | 232/238 |
| Signature | 100.0% | 35/35 |

## Status checks, by the status we expected

| Expected status | Accuracy | Correct |
| --- | ---: | ---: |
| (no conflict) | 100.0% | 2/2 |
| conflict | 100.0% | 2/2 |
| filled | 92.2% | 95/103 |
| filled or needs_human | 75.0% | 6/8 |
| hidden | 100.0% | 65/65 |
| missing | 100.0% | 47/47 |
| missing or needs_human | 100.0% | 1/1 |
| needs_human | 100.0% | 31/31 |
| needs_human or missing | 100.0% | 4/4 |

## Planted cases

| Visit | Case | Result | Checks |
| --- | --- | --- | ---: |
| visit-16 | plain_answers | **fail** | 13/14 |
| visit-16 | torch_boiler | pass | 3/3 |
| visit-16 | marked_outdoor_spot | pass | 2/2 |
| visit-16 | finger_but_readable | pass | 4/4 |
| visit-16 | wrong_meters | pass | 2/2 |
| visit-16 | cutoff_meter | pass | 1/1 |
| visit-17 | plain_answers | pass | 19/19 |
| visit-17 | marked_outdoor_spot | pass | 4/4 |
| visit-17 | instant_heater | pass | 5/5 |
| visit-17 | night_storage | pass | 3/3 |
| visit-17 | german_label_fuse | pass | 4/4 |
| visit-17 | not_a_heat_pump | pass | 3/3 |
| visit-18 | plain_answers | **fail** | 13/14 |
| visit-18 | screen_photo | pass | 1/1 |
| visit-18 | label_vs_owner_fuel | pass | 7/7 |
| visit-18 | balcony_pv | **fail** | 7/8 |
| visit-18 | meter_280_label | pass | 6/6 |
| visit-18 | label_vs_owner_fuse | pass | 5/5 |
| visit-18 | asbestos_from_photo | pass | 2/2 |
| visit-19 | voice_memo | pass | 24/24 |
| visit-19 | self_correction | pass | 3/3 |
| visit-19 | finger_house | pass | 3/3 |
| visit-19 | router_cabinet | pass | 2/2 |
| visit-19 | hidden_boiler_photos | **fail** | 54/58 |
| visit-19 | power_is_there | pass | 3/3 |
| visit-20 | plain_answers | **fail** | 11/14 |
| visit-20 | finger_house | **fail** | 1/3 |
| visit-20 | backlit_cabinet | pass | 2/2 |
| visit-20 | glare_nameplate | pass | 5/5 |
| visit-20 | cutoff_meter | pass | 3/3 |
| visit-20 | blurred_service_box | **fail** | 2/3 |
| visit-20 | quality_check | **fail** | 6/8 |
| visit-20 | dark_boiler | pass | 1/1 |

## Misses (19)

| Visit | Metric | Item | Expected | Got | Why |
| --- | --- | --- | --- | --- | --- |
| visit-16 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-16 | flag | weak_main_fuse | (not raised) | weak_main_fuse (medium) | false_alarm |
| visit-17 | slot | Roof surfaces to cover | (not this photo) | IMG_1706.jpg | misplaced_photo |
| visit-18 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-18 | status | Existing PV system (incl. balcony solar) | filled | conflict | filled_reported_as_conflict |
| visit-19 | slot | Current heating system | (not this photo) | IMG_1905.jpg | misplaced_photo |
| visit-19 | slot | Current heating system | (not this photo) | IMG_1906.jpg | misplaced_photo |
| visit-19 | slot | Unsorted photos | IMG_1905.jpg unsorted | IMG_1905.jpg in "Current heating system" | photo_sorted_into_wrong_slot |
| visit-19 | slot | Unsorted photos | IMG_1906.jpg unsorted | IMG_1906.jpg in "Current heating system" | photo_sorted_into_wrong_slot |
| visit-20 | status | Desired system size in kWp | filled | needs_human | filled_reported_as_needs_human |
| visit-20 | status | When should the project be carried out? | filled | needs_human | filled_reported_as_needs_human |
| visit-20 | status | Roof surfaces to cover | filled | needs_human | filled_reported_as_needs_human |
| visit-20 | slot | Roof surfaces to cover | IMG_2002.jpg | in "Roof surfaces not to cover" | photo_in_wrong_slot |
| visit-20 | status | How is hot water supplied? | filled | conflict | filled_reported_as_conflict |
| visit-20 | value | How is hot water supplied? | Hot water storage tank | Instantaneous water heater | wrong_options |
| visit-20 | status | How far is the heat pump's location from neighbouring buildings? | filled | needs_human | filled_reported_as_needs_human |
| visit-20 | status | Photo quality check | filled or needs_human | missing | filled_reported_as_missing |
| visit-20 | status | Photo quality check | filled or needs_human | missing | filled_reported_as_missing |
| visit-20 | flag | weak_main_fuse | (not raised) | weak_main_fuse (medium) | false_alarm |
