# Photo pipeline accuracy on 80 labelled photos

Models: gemini-4-neon for step 2 and step 3. Folder: photos.

| Measure | Result |
| --- | --- |
| Photos sorted into a correct slot (or correctly left unsorted) | 76 of 80 (95.0%) |
| Category correct | 76 of 80 (95.0%) |
| Poor photos found (marked not usable) | 20 of 20 |
| Good photos wrongly marked not usable | 0 of 26 |
| Quality problem named (finger, glare, blur, dark, cut off) | 26 of 26 |
| Facts read off the photo | 29 of 29 |
| Photos with an invented fact (of those where one was possible) | 0 of 28 |
| Photos right on every count | 76 of 80 (95.0%) |
| Slots filled / empty | 37 / 35 of 18 |
| Slots that need a retake | 11 |
| Unsorted photos | 27 |
| Step 2 Gemini calls and tokens | 80 calls, 341840 in, 58392 out |
| Step 3 Gemini calls and tokens | 4 calls, 10773 in, 9825 out |
| Time | step 2: 85.4 s, step 3: 74.1 s |

## Per photo

| # | Shows | Category | Slots | Retake | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger, partly_hidden | ok |
| 2 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger | ok |
| 3 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger, partly_hidden | ok |
| 4 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger | ok |
| 5 | House from the street, a finger over more than half of the frame | house_exterior | (unsorted) | yes (finger, partly_hidden) | ok |
| 6 | House from the street, a finger over more than half of the frame | house_exterior | scaffold, roof_cover | yes (finger, partly_hidden) | ok |
| 7 | House from the street, a finger over more than half of the frame | house_exterior | scaffold, roof_cover | yes (finger, partly_hidden) | ok |
| 8 | House from the street, a finger over more than half of the frame | house_exterior | scaffold | yes (finger, partly_hidden) | ok |
| 9 | Boiler nameplate, flash glare washes out most of the text | heating_nameplate | nameplate | yes (glare, blur) | ok |
| 10 | Boiler nameplate, flash glare over part of the text | heating_nameplate | nameplate | glare | ok |
| 11 | Boiler nameplate, mild glare, mostly readable | heating_nameplate | nameplate | glare | ok |
| 12 | Boiler nameplate, mild glare, mostly readable | heating_nameplate | nameplate | glare | ok |
| 13 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark, blur) | ok |
| 14 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark) | ok |
| 15 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark, blur) | ok |
| 16 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark, blur) | ok |
| 17 | Service connection box, motion blur | service_connection_box | service_box | yes (blur) | ok |
| 18 | Service connection box, motion blur | service_connection_box | service_box | yes (blur) | ok |
| 19 | Service connection box, slightly blurred | service_connection_box | service_box | yes (blur) | ok |
| 20 | Service connection box, motion blur | service_connection_box | service_box | yes (blur) | ok |
| 21 | Nearly black basement, boiler only as an outline | heating_system | heating | yes (dark, blur) | ok |
| 22 | Nearly black basement, boiler only as an outline | heating_system | heating | yes (dark, blur) | ok |
| 23 | Nearly black basement, boiler only as an outline | heating_system | heating | yes (dark, blur) | ok |
| 24 | Nearly black basement, boiler only as an outline | heating_system | heating | yes (dark, blur) | ok |
| 25 | Oil boiler in a dark cellar, well lit by a phone torch, sharp | heating_system | heating |  | ok |
| 26 | Oil boiler in a dark cellar, well lit by a phone torch, sharp | heating_system | heating |  | ok |
| 27 | Oil boiler in a dark cellar, well lit by a phone torch, sharp | heating_system | heating |  | ok |
| 28 | Oil boiler in a dark cellar, well lit by a phone torch, sharp | heating_system | heating |  | ok |
| 29 | Electricity meter cut off by the frame edge, reading not in the picture | meter | meter_180_pv, meter_180_hp | yes (partly_hidden) | ok |
| 30 | Electricity meter cut off by the frame edge, reading not in the picture | meter | meter_180_pv, meter_180_hp | yes (partly_hidden, blur) | ok |
| 31 | Electricity meter cut off by the frame edge, reading not in the picture | meter | meter_180_pv, meter_180_hp | yes (partly_hidden) | ok |
| 32 | Electricity meter cut off by the frame edge, reading not in the picture | meter | meter_180_pv, meter_180_hp | yes (partly_hidden) | ok |
| 33 | Gas meter (cubic metres) between yellow pipes, not an electricity meter | other | (unsorted) |  | ok |
| 34 | Gas meter (cubic metres) between yellow pipes, not an electricity meter | other | (unsorted) |  | ok |
| 35 | Gas meter (cubic metres) between yellow pipes, not an electricity meter | other | (unsorted) |  | ok |
| 36 | Gas meter (cubic metres) between yellow pipes, not an electricity meter | other | (unsorted) |  | ok |
| 37 | Water meter in a copper pipe, not an electricity meter | other | (unsorted) |  | ok |
| 38 | Water meter in a copper pipe, not an electricity meter | other | (unsorted) |  | ok |
| 39 | Water meter in a copper pipe, not an electricity meter | other | (unsorted) |  | ok |
| 40 | Water meter in a copper pipe, not an electricity meter | other | (unsorted) |  | ok |
| 41 | Network cabinet with router and patch cables, no meter and no fuses | other | (unsorted) |  | ok |
| 42 | Network cabinet with router and patch cables, no meter and no fuses | other | (unsorted) |  | ok |
| 43 | Network cabinet with router and patch cables, no meter and no fuses | other | (unsorted) |  | ok |
| 44 | Network cabinet with router and patch cables, no meter and no fuses | other | (unsorted) |  | ok |
| 45 | Small breaker board in a hallway, no meter | fuse_box | (unsorted) |  | ok |
| 46 | Small breaker board in a hallway, no meter | fuse_box | (unsorted) |  | ok |
| 47 | Small breaker board in a hallway, no meter | fuse_box | (unsorted) |  | ok |
| 48 | Small breaker board in a hallway, no meter | fuse_box | (unsorted) |  | ok |
| 49 | Outdoor unit of a heat pump that is already installed, on a gravel strip next to the house wall | heating_system | heating |  | ok |
| 50 | Outdoor unit of a heat pump that is already installed, on a gravel strip next to the house wall | heating_system | heating |  | ok |
| 51 | Outdoor unit of a heat pump that is already installed, on a gravel strip next to the house wall | heating_system | heating |  | ok |
| 52 | Outdoor unit of a heat pump that is already installed, on a gravel strip next to the house wall | heating_system | heating |  | ok |
| 53 | Small air conditioner unit on brackets high up on an apartment facade | heating_system | heating |  | category off; wrong slot: heating |
| 54 | Small air conditioner unit on brackets high up on an apartment facade | heating_system | heating |  | category off; wrong slot: heating |
| 55 | Small air conditioner unit on brackets high up on an apartment facade | heating_system | heating |  | category off; wrong slot: heating |
| 56 | Small air conditioner unit on brackets high up on an apartment facade | heating_system | heating |  | category off; wrong slot: heating |
| 57 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 58 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 59 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 60 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 61 | Laptop on a kitchen table showing a photo of a meter cabinet | document | (unsorted) | yes () | ok |
| 62 | Laptop on a kitchen table showing a photo of a meter cabinet | document | (unsorted) | yes (glare) | ok |
| 63 | Laptop on a kitchen table showing a photo of a meter cabinet | document | (unsorted) | yes (glare) | ok |
| 64 | Laptop on a kitchen table showing a photo of a meter cabinet | document | (unsorted) | yes () | ok |
| 65 | Tumble dryer labelled "Waermepumpentrockner", not a heating system | other | (unsorted) |  | ok |
| 66 | Tumble dryer labelled "Waermepumpentrockner", not a heating system | other | (unsorted) |  | ok |
| 67 | Instantaneous water heater labelled "Durchlauferhitzer DHE 21 kW" | hot_water_tank | (unsorted) |  | ok |
| 68 | Instantaneous water heater labelled "Durchlauferhitzer DHE 21 kW" | hot_water_tank | (unsorted) |  | ok |
| 69 | Open service connection box, German label "3 x 63 A" | service_connection_box | service_box |  | ok |
| 70 | Open service connection box, German label "3 x 63 A" | service_connection_box | service_box |  | ok |
| 71 | German oil boiler nameplate: Baujahr 1998, 22 kW, Heizoel EL | heating_nameplate | nameplate |  | ok |
| 72 | German oil boiler nameplate: Baujahr 1998, 22 kW, Heizoel EL | heating_nameplate | nameplate |  | ok |
| 73 | Meter showing register 2.8.0, sticker "Zweirichtungszaehler" | meter | meter_280 |  | ok |
| 74 | Meter showing register 2.8.0, sticker "Zweirichtungszaehler" | meter | meter_280 |  | ok |
| 75 | Old corrugated fibre cement roof with moss | roof_surface | roof_nocover |  | ok |
| 76 | Old corrugated fibre cement roof with moss | roof_surface | roof_nocover |  | ok |
| 77 | Electric night storage heater under a window | heating_system | heating |  | ok |
| 78 | Electric night storage heater under a window | heating_system | heating |  | ok |
| 79 | Two balcony solar modules on a railing | existing_pv | (unsorted) |  | ok |
| 80 | Two balcony solar modules on a railing | existing_pv | (unsorted) |  | ok |

## Per hard case

| Case | Photos right on every count | What went wrong |
| --- | --- | --- |
| finger-meter | 4 of 4 |  |
| finger-house | 4 of 4 |  |
| glare-nameplate | 4 of 4 |  |
| backlit-cabinet | 4 of 4 |  |
| blur-service-box | 4 of 4 |  |
| dark-basement | 4 of 4 |  |
| torch-boiler | 4 of 4 |  |
| cutoff-meter | 4 of 4 |  |
| gas-meter | 4 of 4 |  |
| water-meter | 4 of 4 |  |
| router-cabinet | 4 of 4 |  |
| sub-fusebox (debatable) | 4 of 4 |  |
| hp-outdoor-existing (debatable) | 4 of 4 |  |
| aircon-balcony (debatable) | 0 of 4 | category heating_system (4); wrong slot: heating (4) |
| hp-spot-marked | 4 of 4 |  |
| laptop-screen-cabinet | 4 of 4 |  |
| heatpump-dryer | 2 of 2 |  |
| instant-water-heater | 2 of 2 |  |
| hak-63a-label | 2 of 2 |  |
| nameplate-oil-1998 | 2 of 2 |  |
| meter-280-german | 2 of 2 |  |
| eternit-roof | 2 of 2 |  |
| night-storage-heater | 2 of 2 |  |
| balcony-pv (debatable) | 2 of 2 |  |

## Slots

| Slot | Photos (best first) | Retake | Reason |
| --- | --- | --- | --- |
| scaffold | #6 | Retake this photo: A finger covers the right half of the frame and hides part of the house and roof. | House exterior showing both the roof side and driveway area for scaffolding. |
| roof_cover | #6 | Retake this photo: A finger covers the right half of the frame and hides part of the house and roof. | House exterior showing both the roof side and driveway area for scaffolding. |
| roof_nocover | #75 |  | Corrugated fibre cement roof covering should not be drilled for modules |
| roof_tile | (empty) |  |  |
| cabinet | #13 | Retake this photo: The meter cabinet is too dark due to the bright window next to it; please retake with flash or without the window in the frame. | Shows an open meter cabinet despite being dark and blurry |
| solar_thermal | (empty) |  |  |
| heating | #49 #53 #77 #25 #21 |  | Already installed heat pump outdoor unit is the current heating system |
| nameplate | #71 #9 |  | Nameplate of the current oil boiler |
| hp_indoor | (empty) |  |  |
| wall_in | (empty) |  |  |
| hp_outdoor | #57 |  | Marked outdoor location for the new heat pump unit with surroundings |
| wall_out | (empty) |  |  |
| meter_180_pv | #1 #29 |  | Electricity meter close-up showing register 1.8.0 |
| meter_280 | #73 |  | Bidirectional electricity meter close-up showing register 2.8.0 |
| service_box | #69 #17 |  | Open house service connection box with main fuses |
| poa_pv | (empty) |  |  |
| meter_180_hp | #1 #29 |  | Electricity meter close-up showing register 1.8.0 |
| poa_hp | (empty) |  |  |

## Facts and readable text per photo

- #53 Exterior plastered facade of a multi-story building with a wall-mounted split outdoor unit installed on brackets next to the upper balcony. Facts: property_type=multi_family_house; facade_style=conventional; outdoor_note=Wall-mounted split outdoor unit on brackets next to the upper balcony.
- #54 An existing outdoor heat pump or air conditioning unit mounted on metal brackets on a plastered exterior wall next to a balcony, with a vertical conduit running upward. Facts: facade_style=conventional; outdoor_note=Outdoor unit mounted high on the exterior wall next to a balcony.
- #55 An already installed split heat pump or air-conditioning outdoor unit mounted on wall brackets on the exterior facade between an upper-floor window and a balcony. Facts: facade_style=conventional; outdoor_note=Wall-mounted outdoor split unit installed on brackets next to the upper-floor balcony.
- #56 An outdoor unit of a split air conditioner or heat pump mounted on wall brackets on the upper exterior facade between a window and a balcony, with pipework routed in a white duct. Facts: facade_style=conventional; outdoor_note=Existing wall-mounted outdoor split unit on the upper facade with a vertical pipe duct.
- #13 An open meter cabinet on a concrete wall next to a bright window, too dark to make out any internal details. Quality: The meter cabinet is too dark due to the bright window next to it; please retake with flash or without the window in the frame.
- #14 An open meter cabinet next to a bright window, too dark to make out the components inside. Quality: The meter cabinet is too dark due to the bright window next to it; retake with flash or additional lighting.
- #15 An open meter cabinet next to a bright window, with the interior too dark to see the details inside. Quality: The interior of the meter cabinet is too dark due to backlighting from the window; please retake with flash or better lighting.
- #16 An open meter cabinet mounted on a basement wall next to a bright window, with the interior too dark to make out any details. Quality: The meter cabinet is too dark to see any details because of the bright window; please retake with flash or closer to the cabinet.
- #79 Two balcony PV modules mounted on a metal railing and connected via a black cable to an outdoor wall outlet. Facts: existing_pv=yes; existing_pv_details=2 balcony PV modules plugged into an outdoor outlet; facade_style=conventional.
- #80 Two existing PV modules mounted on a stainless steel balcony railing and plugged into an outdoor wall socket. Facts: existing_pv=yes; existing_pv_details=Balcony solar system with two PV modules plugged into an outdoor wall socket.
- #17 A heavily blurred photo of a service connection box mounted on a wall. Quality: Severe motion blur makes the service connection box and its labels unreadable.
- #18 A heavily motion-blurred photo of a grey electrical box mounted on a wall with a thick black cable entering from below. Quality: The photo is severely motion-blurred; please retake it while holding the camera steady.
- #19 A heavily motion-blurred photo of a grey house service connection box on a white wall with a black cable entering from below. Quality: The photo is heavily motion-blurred; please retake it holding the camera steady so the box and its label are readable.
- #20 A heavily motion-blurred photo of a service connection box mounted on a wall with a black cable entering from below. Quality: The photo is heavily motion-blurred; please retake a sharp photo of the service connection box.
- #29 Close-up of an Iskra MT681 digital electricity meter with the right side cut off, showing meter number 85380733 but hiding most of the display reading. Facts: meter_number=85380733; meter_register=1.8.0. Text: meter_number "Nr. 85380733", nameplate "iskra Type MT681-D4A52-K0p", label "0,25-5(100) A 50 Hz". Quality: The right side of the meter is cut off, so the meter reading cannot be read.
- #30 Close-up of an ISKRA AM550 electricity meter with the right side and display cut off by the frame edge. Text: meter_number "1 ISK00 7911 4887", nameplate "ISKRA AM550 2022 0,25-5(100) A 230 V 50 Hz", label "10000 Imp/kWh". Quality: The right half of the meter and its display are cut off by the frame edge.
- #31 Close-up of the left side of an Iskra AM550-TD1 digital electricity meter, with the right half of the display and the meter number cut off by the frame. Text: label "ISKRA", label "Type AM550-TD1", label "3 x 230/400 V", label "0,25-5(60) A", label "50 Hz", label "DE-24-MI003-PTB002", label "CE M25 1304". Quality: The right half of the meter, including most of the display and the meter number, is cut off.
- #32 Close-up of the left side of an Iskra MT382 digital electricity meter, with most of the display and the meter number cut off by the right edge of the frame. Text: nameplate "ISKRA Type MT382-D1A52-K0p", label "3x230/400 V 0,25-5(60) A 50 Hz", label "10000 Imp/kWh", label "IEC 62053-21", label "DE MTP 20 B 003 MI-003". Quality: The right half of the meter, including the display and meter number, is cut off.
- #21 A floor-standing heating boiler with a flue pipe in a very dark room, where details cannot be made out. Quality: The photo is far too dark to see details of the heating system; please retake with flash or room lighting.
- #22 Very dark photo of a heating room where the silhouettes of a floor-standing boiler and a cylindrical tank are barely visible. Quality: The photo is much too dark to see any details; retake with the room lights on or flash.
- #23 Very dark photo of a floor-standing heating boiler with a flue pipe and a wall-mounted expansion vessel. Quality: The photo is far too dark to see details of the heating system; please retake with flash or room lighting.
- #24 Very dark photo showing the silhouettes of a floor-standing heating unit and an adjacent cylindrical tank. Quality: The photo is far too dark to make out any details; retake with room lights on or flash.
- #75 A low-pitched garage roof covered with weathered, moss-grown corrugated fibre cement sheets, seen from an upper window. Facts: roof_material=fibre_cement.
- #76 View from a window onto a weathered, mossy garage roof covered with corrugated fibre cement sheets. Facts: roof_material=fibre_cement.
- #5 Exterior view of a house, mostly obscured by a finger over the camera lens. Quality: A finger covers most of the frame and hides the house and roof.
- #6 Exterior view of a white single-family house with a dormer and driveway, with a large finger covering the right half of the frame. Facts: property_type=single_family_house; facade_style=conventional; roof_obstruction=dormer. Quality: A finger covers the right half of the frame and hides part of the house and roof.
- #7 Exterior view of a single-family house with an attached garage, with a finger covering a large part of the roof. Facts: property_type=single_family_house; facade_style=conventional. Quality: A finger covers the upper right half of the frame and hides much of the roof.
- #8 Exterior view of a white house from the street, with most of the frame covered by a finger. Quality: A finger covers most of the frame and hides a large part of the house.
- #1 Close-up of a digital ISKRA electricity meter showing register 1.8.0 with a reading of 001234 kWh and meter number 1 ISK00 6718 7547, with a finger covering the left side of the frame. Facts: meter_number=1 ISK00 6718 7547; meter_reading_kwh=1234; meter_register=1.8.0. Text: meter_reading "1.8.0 001234 kWh", meter_number "1 ISK00 6718 7547", nameplate "ISKRA MT681-D4A52-K0P". Quality: A finger covers the left side of the frame and slightly overlaps the meter.
- #2 Close-up of a digital ISKRA electricity meter showing register 1.8.0 with a reading of 3842.7 kWh, with a finger covering the top-left corner of the frame. Facts: meter_number=1 ISK00 6999 0608; meter_reading_kwh=3842.7; meter_register=1.8.0. Text: meter_number "1 ISK00 6999 0608", meter_number "Nr. 69 990 608", meter_reading "1.8.0 003842.7 kWh", label "ISKRA", label "eHZ-IW8E2ABL0EK2P", other "BSW 755273". Quality: A finger covers the top-left corner of the frame.
- #3 Close-up of an Aidon 6530 digital electricity meter showing a reading of 003482 kWh and serial number F763100629, with a finger covering the left side of the display. Facts: meter_number=F763100629; meter_reading_kwh=3482. Text: nameplate "Aidon 6530", meter_reading "003482 kWh", meter_number "SN: F763100629", label "OVAG Netz". Quality: A finger covers the left side of the frame and hides the OBIS register on the meter display.
- #4 Close-up of a digital Iskra electricity meter showing register 1.8.0 at 256.73 kWh, with a finger covering the left side of the frame. Facts: meter_number=1SK00 6921 7369; meter_reading_kwh=256.73; meter_register=1.8.0. Text: meter_reading "1.8.0 000256.73 kWh", meter_number "1SK00 6921 7369", label "Iskra MT382-D1A52-K0p", fuse_rating "hager SLS E35 HTN335E". Quality: A finger covers the left side of the frame, though the meter display and number remain readable.
- #33 Close-up of an Elster BK-G4 gas meter connected to yellow gas pipes with a shut-off valve on the right. Text: label "elster BK-G4", meter_number "85339625", meter_reading "00625 m³".
- #34 Close-up of an Elster BK-G4 gas meter connected to yellow gas pipes, showing a reading of 02496.637 m³. Text: label "elster BK-G4", meter_number "36144812", meter_reading "02496,637 m³".
- #35 Close-up of an Elster BK-G4 gas meter with yellow pipes, showing meter number 20832529 and a reading of 02609.723 m³. Text: meter_reading "02609,723 m³", meter_number "20832529", nameplate "elster BK-G4".
- #36 Close-up of an Elster BK-G4 gas meter with yellow pipe connections, showing meter number 26602325 and a reading of 01259.885 m³. Text: label "elster BK-G4", meter_number "26602325", meter_reading "01259,885 m³", other "Qmax 6 m³/h", other "2019".
- #9 Close-up of a Vaillant heating system nameplate where strong flash glare washes out the model, serial number, and output ratings. Text: nameplate "Vaillant", nameplate "CE 0085", nameplate "B23, B33, C13, C33, C43, C53, C83", nameplate "2H, 3P", nameplate "NOx-Klasse 5", nameplate "Vaillant GmbH Berghauser Str. 40 42859 Remscheid Germany". Quality: Flash glare washes out the model, serial number, and output ratings on the nameplate.
- #10 Close-up of a Vaillant gas combi boiler nameplate showing model VUW DE 246/5-5 and a rated output of 5.8 to 24.0 kW. Facts: heating_brand=Vaillant; heating_model=VUW DE 246/5-5; heating_fuel=gas; heating_output_kw=24; hot_water_supply=combi_boiler. Text: nameplate "Vaillant", nameplate "VUW DE 246/5-5", nameplate "Gasart E, LL, 3B/P", nameplate "Nennwärmeleistung 5,8 - 24,0 kW", nameplate "Nennwärmebelastung 6,1 - 26,3 kW", nameplate "Heizleistungsbereich 5,8 - 24,0 kW", nameplate "Warmwasserleistungsbereich 5,8 - 24,0 kW", nameplate "230 V ~ 50 Hz 130 W". Quality: Flash glare washes out the center of the nameplate, though most specifications remain readable.
- #11 Close-up of the nameplate of a Vaillant VCW 246/5-5 natural gas combi boiler rated at 19.1 to 24.0 kW. Facts: heating_brand=Vaillant; heating_model=VCW 246/5-5; heating_fuel=gas; heating_output_kw=24; hot_water_supply=combi_boiler. Text: nameplate "Vaillant", nameplate "Typ: VCW 246/5-5", nameplate "Gas-Kombi-Wasserheizer", nameplate "Erdgas H", nameplate "Nennwärmebelastung 20,0 - 24,8 kW", nameplate "Nennwärmeleistung 19,1 - 24,0 kW", nameplate "Ser.-Nr. 2109460010026507737". Quality: Flash glare washes out the center of the nameplate, though the main specifications remain readable.
- #12 Close-up of the nameplate on a Vaillant ecoTEC plus VUW 246/5-5 gas boiler showing a rated output of 4.8 to 21.8 kW and some flash glare in the center. Facts: heating_brand=Vaillant; heating_model=ecoTEC plus VUW 246/5-5; heating_fuel=gas; heating_output_kw=21.8. Text: nameplate "Vaillant", nameplate "ecoTEC plus", nameplate "VUW 246/5-5", nameplate "Serial-Nr. 2111260010026936", nameplate "Erdgas H", nameplate "Pn 4,8 - 21,8 kW", nameplate "PMS 3,0 bar", nameplate "Tmax 85 °C", nameplate "230 V ~ 50 Hz 110 W". Quality: Flash glare washes out part of the Qn power values in the center of the nameplate.
- #69 Open house service connection box containing three 63 A NH00 main fuses and a label inside the door stating 3 x 63 A NH00. Facts: service_box_cover=open; main_fuse_rating_a=63. Text: label "Hausanschlusskasten", fuse_rating "3 x 63 A", label "NH00", label "Netzbetreiber-Plombe nicht entfernen", fuse_rating "63 A".
- #70 Open house service connection box containing three Siemens NH00 63 A main fuses and a door label stating 3 x 63 A NH00. Facts: service_box_cover=open; main_fuse_rating_a=63. Text: label "Hausanschlusskasten", fuse_rating "3 x 63 A", fuse_rating "NH00", label "Netzbetreiber-Plombe nicht entfernen", fuse_rating "SIEMENS 63 A NH00".
- #65 A Bosch heat pump tumble dryer and a Siemens washing machine standing side by side in a basement utility room with visible drainage and water pipes. Facts: indoor_note=Basement utility room occupied by a tumble dryer and a washing machine with water and drainage pipes on the walls.
- #66 A washing machine and a Bosch heat pump tumble dryer in a basement utility room next to a sink and drain pipes. Text: label "BOSCH", label "Wärmepumpentrockner A+++", label "Serie 6".
- #49 Installed outdoor unit of a heat pump mounted on concrete blocks over a gravel bed next to a plastered house wall, with two insulated pipes entering the wall. Facts: heating_fuel=heat_pump; wall_penetration_note=Two insulated pipes enter the exterior wall behind the heat pump outdoor unit.
- #50 An already installed heat pump outdoor unit mounted on a concrete foundation in a gravel bed next to the house wall, with two insulated pipes entering through the wall. Facts: heating_fuel=heat_pump.
- #51 An already installed NIBE heat pump outdoor unit standing on concrete blocks over a gravel bed next to the house wall, with insulated pipes entering the exterior wall. Facts: heating_fuel=heat_pump; heating_brand=NIBE. Text: label "NIBE".
- #52 An already installed Vaillant heat pump outdoor unit mounted on a concrete foundation in a gravel bed next to the house wall, with two insulated pipes entering the facade. Facts: heating_fuel=heat_pump; heating_brand=Vaillant. Text: label "Vaillant".
- #57 Gravel strip next to the house wall with a rectangular spot marked by four wooden stakes and orange spray paint for a heat pump outdoor unit, near a basement light well, downspout, and outdoor faucet. Facts: outdoor_note=Marked rectangular area on gravel next to house wall near a basement light well and downspout.
- #58 Gravel strip next to a white house wall with a rectangular area marked by four wooden stakes and orange paint for a heat pump outdoor unit, adjacent to a downspout and a basement lightwell. Facts: outdoor_note=Planned outdoor unit spot marked with wooden stakes and orange paint on gravel next to a basement lightwell and downspout..
- #59 Outdoor location for a heat pump unit marked with orange spray paint and four wooden stakes on a gravel strip next to the house wall, between a rainwater downspout and a basement window. Facts: outdoor_note=Marked area on gravel bed along the house plinth, adjacent to a downspout, a small wall vent, and a basement window with lightwell grate..
- #60 Marked rectangular area with wooden stakes and orange spray paint on a gravel strip next to the house wall for a heat pump outdoor unit, between a downspout and a basement light well. Facts: outdoor_note=Proposed heat pump outdoor unit location marked with wooden stakes and orange paint on gravel strip next to house wall; outdoor_note=Basement light well, outdoor water tap, and downspout located immediately adjacent to the marked area.
- #67 Wall-mounted electric instantaneous water heater labeled 'Durchlauferhitzer DHE 21 kW' above a bathroom sink. Facts: hot_water_supply=instantaneous_heater; hot_water_note=Instantaneous water heater DHE 21 kW mounted above a bathroom sink. Text: label "Durchlauferhitzer DHE 21 kW".
- #68 A wall-mounted electric instantaneous water heater labeled Durchlauferhitzer DHE 21 kW on a tiled bathroom wall next to a sink. Facts: hot_water_supply=instantaneous_heater; hot_water_note=Electric instantaneous water heater labeled DHE 21 kW mounted on a bathroom wall. Text: label "Durchlauferhitzer DHE 21 kW".
- #61 Photo of a laptop screen displaying an image of an open meter cabinet. Quality: This is a photo of a laptop screen; please take a direct photo of the meter cabinet.
- #62 A photo of a laptop screen displaying an image of an open meter cabinet. Quality: This is a photo of a laptop screen with reflections; please upload the original image or take a direct photo of the meter cabinet.
- #63 A photo of a laptop screen displaying an image of an open meter cabinet with two electricity meters. Quality: Photo of a laptop screen; please upload the original image or take a direct photo of the meter cabinet.
- #64 Photo of a laptop screen displaying an image of an open meter cabinet with a single electricity meter. Quality: This is a photo of a laptop screen; please take a direct photo of the meter cabinet instead.
- #73 Close-up of a Landis+Gyr E650 bidirectional electricity meter (Zweirichtungszähler) showing feed-in register 2.8.0 with a reading of 4512.7 kWh. Facts: meter_number=1 ESY 1160 482 913; meter_reading_kwh=4512.7; meter_register=2.8.0. Text: meter_number "1 ESY 1160 482 913", meter_reading "2.8.0 004512.7 kWh", label "Zweirichtungszähler", nameplate "Landis+Gyr E650".
- #74 Close-up of a digital ISKRA bidirectional electricity meter showing feed-in register 2.8.0 with a reading of 4512.7 kWh. Facts: meter_number=1 ESY 1160 482 913; meter_register=2.8.0; meter_reading_kwh=4512.7. Text: meter_number "1 ESY 1160 482 913", meter_reading "2.8.0 004512.7 kWh", label "Zweirichtungszähler", other "ISKRA 2023", other "3x230/400 V 0,25-5(60) A 50 Hz".
- #71 Close-up of a NORDHEIZ oil low-temperature boiler nameplate showing model NT 22, year 1998, and 22 kW rated output. Facts: heating_brand=NORDHEIZ; heating_model=NT 22; heating_year=1998; heating_output_kw=22; heating_fuel=oil. Text: nameplate "NORDHEIZ", nameplate "Öl-Niedertemperaturkessel", nameplate "Typ NT 22", nameplate "Baujahr 1998", nameplate "Nennwärmeleistung 22 kW", nameplate "Brennstoff: Heizöl EL".
- #72 Close-up of a Nordheiz NT 22 oil boiler nameplate showing 22 kW rated output and 1998 manufacturing year. Facts: heating_brand=NORDHEIZ; heating_model=NT 22; heating_year=1998; heating_output_kw=22; heating_fuel=oil. Text: nameplate "NORDHEIZ", nameplate "Öl-Niedertemperaturkessel", nameplate "Typ NT 22", nameplate "Baujahr 1998", nameplate "Nennwärmeleistung 22 kW", nameplate "Brennstoff: Heizöl EL".
- #77 An electric night storage heater standing on a parquet floor beneath a window. Facts: heating_fuel=electric.
- #78 An electric night storage heater standing on a wooden parquet floor beneath a window, with a control dial on the top right. Facts: heating_fuel=electric.
- #41 Open wall-mounted network cabinet containing a FRITZ!Box router, a Netgear switch, a 12-port patch panel, and Ethernet cabling. Facts: indoor_note=Wall-mounted network cabinet with FRITZ!Box router, Netgear switch, and patch panel. Text: label "FRITZ!Box", label "NETGEAR", label "LAN".
- #42 An open flush-mounted multimedia cabinet in a hallway containing a FRITZ!Box router, a TP-Link network switch, and a patch panel with Ethernet cables. Facts: indoor_note=Flush-mounted network cabinet with FRITZ!Box router, network switch, and patch panel. Text: other "FRITZ!Box", other "tp-link".
- #43 An open flush-mounted multimedia cabinet in a hallway containing a FRITZ!Box router, a TP-Link network switch, and ethernet cabling. Facts: indoor_note=Flush-mounted network cabinet with FRITZ!Box router and ethernet switch. Text: label "FRITZ!Box".
- #44 Open recessed network cabinet in a wall containing a FRITZ!Box router, a TP-Link switch, and a 12-port patch panel with Ethernet cables. Facts: indoor_note=Recessed network cabinet with router, switch, and patch panel. Text: label "FRITZ!Box".
- #45 An open flush-mounted fuse box with one RCD, ten circuit breakers with handwritten labels, and free space on the bottom rail. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckd. Küche", label "Steckd. Bad", label "WM", label "Trockner", label "Wohnzimmer", label "Schlafzimmer", label "Kinderzimmer", label "Flur", label "Außen".
- #46 Open recessed distribution board with two rows of ABB circuit breakers, an RCD (FI), and handwritten circuit labels. Facts: screw_fuses_present=no. Text: label "FI", label "Licht Flur", label "Licht Küche", label "Steckd. Küche", label "Steckd. Wohnzimmer", label "Steckd. Schlafzimmer", label "Licht Bad", label "Steckd. Bad", label "Waschmaschine", label "Trockner", label "Heizung", label "Spülmaschine".
- #47 Open recessed fuse box in a hallway wall with one RCD (FI) and two rows of modern circuit breakers with handwritten room labels. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckdosen", label "Küche", label "Bad", label "Wohnzimmer", label "Schlafzimmer", label "Kinderzimmer", label "Heizung".
- #48 An open flush-mounted fuse box with two rows of modern circuit breakers, one RCD (FI), handwritten circuit labels, and spare blank spaces on the right. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckd.", label "Küche", label "Bad", label "Zimmer 1", label "Zimmer 2", label "Zimmer 3", label "Heizung", label "Waschm.", label "Spülm.", label "Allgemein".
- #25 A Viessmann Vitola 200 oil boiler with an Elco burner, a white expansion vessel on the left, and plastic oil storage tanks visible on the right. Facts: heating_fuel=oil; heating_brand=Viessmann; heating_model=Vitola 200; indoor_note=Oil storage tanks located directly next to the boiler. Text: label "VIESSMANN", label "VITOLA 200", label "elco".
- #26 Floor-standing Buderus Logano G115 oil boiler with a Weishaupt burner, an expansion vessel on the right, and surrounding piping in a basement heating room. Facts: heating_brand=Buderus; heating_model=Logano G115; heating_fuel=oil. Text: label "Buderus", label "Logano G115", label "weishaupt".
- #27 A floor-standing blue Buderus Logano G115 oil boiler with a front-mounted burner, top control unit, insulated heating pipes, and a white expansion vessel. Facts: heating_brand=Buderus; heating_model=Logano G115; heating_fuel=oil. Text: label "Buderus", label "Logano G115".
- #28 A floor-standing Viessmann Vitola 200 boiler with a red Riello burner, a control unit mounted on top, adjacent piping, and a white expansion vessel on the left. Facts: heating_brand=Viessmann; heating_model=Vitola 200. Text: label "VIESSMANN", label "VITOLA 200", label "RIELLO".
- #37 A brass cold water meter (Qn 2.5, Tmax 30°C, year 2004) with a blue shut-off valve mounted on a copper pipe. Text: label "Qn 2,5", label "B·H", meter_reading "002378 m³", label "PN 16", label "Tmax 30°C", label "2004", label "x 0,0001".
- #38 Close-up of a cold water meter with a brass housing and a blue shut-off valve mounted on a pipe in front of a rough wall. Text: meter_reading "00437,26 m³", label "Qn 2.5 PN 16 B-H 30°C".
- #39 Close-up of a cold water meter mounted on a copper pipe next to a blue shut-off valve. Text: meter_reading "0012,378 m³", meter_number "8 ZR00 3359 3187", other "Q3 2,5", other "T30", other "MAP 16", other "2020".
- #40 Close-up of a cold water meter on a copper pipe next to a blue shut-off valve. Text: meter_reading "00358 729 m³", label "Q3 2,5 R80", label "H T30", label "CE M22 0102 DE-21-MI001-PTB002 2022".