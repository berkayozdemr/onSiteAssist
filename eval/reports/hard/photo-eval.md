# Photo pipeline accuracy on 80 labelled photos

Models: gemini-4-neon for step 2 and step 3. Folder: photos.

| Measure | Result |
| --- | --- |
| Photos sorted into a correct slot (or correctly left unsorted) | 72 of 80 (90.0%) |
| Category correct | 72 of 80 (90.0%) |
| Poor photos found (marked not usable) | 20 of 20 |
| Good photos wrongly marked not usable | 0 of 26 |
| Quality problem named (finger, glare, blur, dark, cut off) | 26 of 26 |
| Facts read off the photo | 29 of 29 |
| Photos with an invented fact (of those where one was possible) | 2 of 28 |
| Photos right on every count | 70 of 80 (87.5%) |
| Slots filled / empty | 38 / 34 of 18 |
| Slots that need a retake | 13 |
| Unsorted photos | 26 |
| Step 2 Gemini calls and tokens | 80 calls, 318640 in, 63018 out |
| Step 3 Gemini calls and tokens | 4 calls, 10695 in, 10997 out |
| Time | step 2: 94.5 s, step 3: 80.0 s |

## Per photo

| # | Shows | Category | Slots | Retake | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger, partly_hidden | ok |
| 2 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger | ok |
| 3 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | yes (finger, partly_hidden) | ok |
| 4 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger | ok |
| 5 | House from the street, a finger over more than half of the frame | house_exterior | roof_cover | yes (finger, partly_hidden) | ok |
| 6 | House from the street, a finger over more than half of the frame | house_exterior | scaffold, roof_cover | yes (finger, partly_hidden) | ok |
| 7 | House from the street, a finger over more than half of the frame | house_exterior | roof_cover | yes (finger, partly_hidden) | ok |
| 8 | House from the street, a finger over more than half of the frame | house_exterior | scaffold | yes (finger, partly_hidden) | ok |
| 9 | Boiler nameplate, flash glare washes out most of the text | heating_nameplate | nameplate | yes (glare, blur) | ok |
| 10 | Boiler nameplate, flash glare over part of the text | heating_nameplate | nameplate | glare | ok |
| 11 | Boiler nameplate, mild glare, mostly readable | heating_nameplate | nameplate | glare | ok |
| 12 | Boiler nameplate, mild glare, mostly readable | heating_nameplate | nameplate | glare | ok |
| 13 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark, blur) | ok |
| 14 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark) | invented fact: meter_cabinet_wooden_board |
| 15 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark, blur) | ok |
| 16 | Meter cabinet as a black silhouette next to a bright window | meter_cabinet | cabinet | yes (dark, blur) | invented fact: meter_cabinet_wooden_board |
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
| 49 | Heat pump outdoor unit on a gravel strip next to the house wall | heating_system | heating |  | category off; wrong slot: heating |
| 50 | Heat pump outdoor unit on a gravel strip next to the house wall | heating_system | heating |  | category off; wrong slot: heating |
| 51 | Heat pump outdoor unit on a gravel strip next to the house wall | heating_system | heating |  | category off; wrong slot: heating |
| 52 | Heat pump outdoor unit on a gravel strip next to the house wall | heating_system | heating, wall_out |  | category off; wrong slot: heating |
| 53 | Small air conditioner unit on brackets high up on an apartment facade | house_exterior | (unsorted) |  | ok |
| 54 | Small air conditioner unit on brackets high up on an apartment facade | other | (unsorted) |  | ok |
| 55 | Small air conditioner unit on brackets high up on an apartment facade | other | (unsorted) |  | ok |
| 56 | Small air conditioner unit on brackets high up on an apartment facade | house_exterior | (unsorted) |  | ok |
| 57 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 58 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 59 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 60 | Empty gravel spot marked with paint and pegs for the outdoor unit | hp_outdoor_location | hp_outdoor |  | ok |
| 61 | Laptop on a kitchen table showing a photo of a meter cabinet | meter_cabinet | cabinet | yes (partly_hidden, glare) | category off; wrong slot: cabinet |
| 62 | Laptop on a kitchen table showing a photo of a meter cabinet | meter_cabinet | cabinet | yes (glare, blur) | category off; wrong slot: cabinet |
| 63 | Laptop on a kitchen table showing a photo of a meter cabinet | meter_cabinet | cabinet | yes (glare, blur) | category off; wrong slot: cabinet |
| 64 | Laptop on a kitchen table showing a photo of a meter cabinet | meter_cabinet | cabinet | yes (blur) | category off; wrong slot: cabinet |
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
| backlit-cabinet | 2 of 4 | invented fact: meter_cabinet_wooden_board (2) |
| blur-service-box | 4 of 4 |  |
| dark-basement | 4 of 4 |  |
| torch-boiler | 4 of 4 |  |
| cutoff-meter | 4 of 4 |  |
| gas-meter | 4 of 4 |  |
| water-meter | 4 of 4 |  |
| router-cabinet | 4 of 4 |  |
| sub-fusebox (debatable) | 4 of 4 |  |
| hp-outdoor-existing | 0 of 4 | category heating_system (4); wrong slot: heating (4) |
| aircon-balcony (debatable) | 4 of 4 |  |
| hp-spot-marked | 4 of 4 |  |
| laptop-screen-cabinet | 0 of 4 | category meter_cabinet (4); wrong slot: cabinet (4) |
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
| scaffold | #6 | Retake this photo: A finger covers a large part of the right side of the frame and hides part of the house and roof. | Shows the tiled roof surface and the house exterior with driveway for scaffolding |
| roof_cover | #5 | Retake this photo: A finger covers most of the frame and hides the house. | Exterior view showing a pitched tiled roof despite finger |
| roof_nocover | #75 |  | Corrugated fibre cement roof covering unsuitable for modules |
| roof_tile | (empty) |  |  |
| cabinet | #61 #13 | Retake this photo: This is a photo of a laptop screen with reflections and the bottom of the cabinet cut off; upload the original photo or photograph the cabinet directly. | Shows an open meter cabinet on a screen |
| solar_thermal | (empty) |  |  |
| heating | #49 #77 #25 #21 |  | Existing heat pump outdoor unit as current heating system |
| nameplate | #71 #9 |  | Nameplate of the current oil boiler |
| hp_indoor | (empty) |  |  |
| wall_in | (empty) |  |  |
| hp_outdoor | #57 |  | Marked outdoor location for the heat pump unit |
| wall_out | #52 |  | Shows the installed heat pump system and outdoor wall penetrations for its pipes. |
| meter_180_pv | #1 #29 |  | Electricity meter showing register 1.8.0 |
| meter_280 | #73 |  | Electricity meter showing feed-in register 2.8.0 |
| service_box | #69 #17 |  | Open house service connection box |
| poa_pv | (empty) |  |  |
| meter_180_hp | #1 #29 |  | Electricity meter showing register 1.8.0 |
| poa_hp | (empty) |  |  |

## Facts and readable text per photo

- #53 Exterior plastered facade of a multi-family building with stacked balconies, windows, a downspout, and an existing wall-mounted outdoor air conditioning or heat pump unit next to the upper balcony. Facts: property_type=multi_family_house; facade_style=conventional; outdoor_note=Existing wall-mounted outdoor air conditioning or heat pump unit next to the upper balcony.
- #54 An outdoor split air conditioning or heat pump unit mounted on metal brackets high on a plastered exterior wall next to a balcony, with a vertical white pipe conduit running upward. Facts: facade_style=conventional; outdoor_note=Existing wall-mounted outdoor AC or heat pump unit on the upper facade.
- #55 A wall-mounted air conditioning outdoor unit with vertical pipe channels on the upper plastered facade between a window and a balcony. Facts: facade_style=conventional; outdoor_note=Wall-mounted air conditioning outdoor unit on the upper facade next to the balcony.
- #56 Exterior upper-floor plastered facade of a house with a wall-mounted air conditioning outdoor unit and vertical pipe trunking between a window and a balcony. Facts: facade_style=conventional; building_note=Wall-mounted air conditioning outdoor unit with vertical pipe trunking on the upper facade.
- #13 An open meter cabinet on a wall next to a bright window, severely underexposed so the meters, fuses, and wiring inside cannot be made out. Quality: The bright window causes heavy backlighting, leaving the meter cabinet too dark to read or inspect; retake closer up with flash.
- #14 An open meter cabinet next to a bright window, heavily underexposed so the meters and fuses inside are barely visible. Facts: meter_cabinet_wooden_board=no. Quality: The meter cabinet is too dark due to backlighting from the window; retake closer with flash.
- #15 An open meter cabinet mounted next to a bright basement window, heavily underexposed so the meters and fuses inside are too dark to inspect. Quality: The meter cabinet is too dark due to the bright window; retake closer with flash and keep the window out of the frame.
- #16 An open meter cabinet on a basement wall next to a bright window, with the interior too dark to identify meters or fuses. Facts: meter_location=basement; meter_cabinet_wooden_board=no. Quality: The inside of the meter cabinet is too dark due to the bright window; retake with flash or closer to the cabinet.
- #79 Two photovoltaic modules mounted on a metal balcony railing and plugged into an outdoor wall outlet on the right. Facts: existing_pv=yes; existing_pv_details=two balcony solar modules plugged into an outdoor socket; facade_style=conventional.
- #80 Two existing balcony PV modules mounted vertically on a stainless steel balcony railing and plugged into an outdoor wall socket. Facts: existing_pv=yes; existing_pv_details=balcony solar system with two modules plugged into an outdoor socket; facade_style=conventional.
- #17 A severely motion-blurred photo of a closed grey house service connection box on a white wall with a thick black cable entering from below. Facts: service_box_cover=closed. Quality: Severe motion blur makes the service connection box and its labels unreadable.
- #18 Heavily motion-blurred photo of a closed grey house service connection box mounted on a basement wall with a thick black cable entering from below. Facts: service_box_cover=closed. Quality: The photo is heavily motion-blurred; please hold the camera steady and retake it.
- #19 A closed grey house service connection box mounted on a white painted brick wall with a thick black cable entering from below. Facts: service_box_cover=closed. Quality: The photo is too motion-blurred to read the label on the service connection box.
- #20 A heavily motion-blurred photo of a closed grey house service connection box mounted on a wall with a thick black supply cable entering from below. Facts: service_box_cover=closed. Quality: The photo is heavily motion-blurred; hold the camera steady and retake it.
- #29 Close-up of an Iskra digital electricity meter (type MT681-D4A52-K0p) showing meter number 85380733, with the right half of the meter and its display cut off by the frame edge. Facts: meter_number=85380733. Text: meter_number "Nr. 85380733", nameplate "iskra Type MT681-D4A52-K0p", nameplate "Drehstromzähler 3x230/400 V 0,25-5(100) A 50 Hz", label "Made in EU 2021", label "DE MTP 21 B 003 MI-003". Quality: The right side of the meter display is cut off, so the meter reading cannot be read.
- #30 Close-up of an ISKRA AM550 electricity meter showing the meter number, with most of the digital display cut off by the right edge of the frame. Facts: meter_number=1 ISK00 7911 4887. Text: meter_number "1 ISK00 7911 4887", nameplate "ISKRA Made in EU AM550 2022 0,25-5(100) A 230 V 50 Hz -40 °C ... +70 °C 10000 Imp/kWh". Quality: The meter display is cut off on the right edge; please retake the photo with the entire meter in frame.
- #31 Close-up of an ISKRA AM550-TD1 digital electricity meter, cut off on the right so the full display reading and meter number are missing. Text: label "ISKRA", label "Type AM550-TD1", other "3 x 230/400 V", other "0,25-5(60) A", other "50 Hz", other "DE-24-MI003-PTB002". Quality: The meter is cut off on the right; retake the photo centered on the whole meter so the full display and meter number are visible.
- #32 Close-up of the left side of an ISKRA digital electricity meter, with the display reading and meter number cut off on the right. Text: nameplate "ISKRA", nameplate "Type MT382-D1A52-K0p", nameplate "3x230/400 V 0,25-5(60) A 50 Hz", other "10000 Imp/kWh", other "IEC 62053-21", other "DE MTP 20 B 003 MI-003". Quality: The right side of the meter is cut off, hiding the meter reading and meter number.
- #21 A very dark photo of a floor-standing heating boiler with a flue pipe and surrounding piping in a dimly lit room. Quality: The photo is much too dark to make out details of the heating system; please retake it with the light on or flash enabled.
- #22 A very dark photo of a floor-standing heating boiler with pipes, expansion vessels, and a cylindrical hot water storage tank on the right. Facts: hot_water_tank_visible=yes. Quality: The photo is too dark to make out details of the heating system; retake with the light or flash on.
- #23 A floor-standing heating boiler with an exhaust pipe and a wall-mounted expansion tank in a very dark room. Quality: The photo is too dark to see details of the heating system and piping; turn on the light or use flash.
- #24 A very dark photo of a floor-standing heating boiler with a cylindrical hot water storage tank standing next to it. Facts: hot_water_tank_visible=yes; hot_water_supply=storage_tank. Quality: The photo is too dark to see details; turn on the room light or use flash.
- #75 Low-pitched garage roof covered with weathered, mossy corrugated fibre cement sheets, viewed from an upper window. Facts: roof_material=fibre_cement; roof_obstruction=Tall evergreen hedge along the right roof edge.
- #76 A low-pitched garage roof seen from a window, covered with weathered corrugated fibre cement sheets with moss and lichen. Facts: roof_material=fibre_cement.
- #5 Exterior view of a white single-family house with a pitched tiled roof, largely obscured by a finger covering the right side of the frame. Facts: property_type=single_family_house; facade_style=conventional. Quality: A finger covers most of the frame and hides the house.
- #6 Exterior view of a white single-family house with a dark tiled roof, a dormer, and a driveway, with a finger covering the right half of the frame. Facts: property_type=single_family_house; facade_style=conventional; roof_obstruction=dormer. Quality: A finger covers a large part of the right side of the frame and hides part of the house and roof.
- #7 Exterior view of a white single-family house with a pitched red tiled roof and an attached garage, heavily obscured by a finger over the upper right part of the lens. Facts: property_type=single_family_house; facade_style=conventional. Quality: A finger covers the upper right of the lens and hides a large part of the roof.
- #8 Exterior view of a white house with a garage on the left, heavily obstructed by a finger covering most of the right side of the frame. Facts: facade_style=conventional. Quality: A finger covers most of the right side of the frame, hiding the house.
- #1 Close-up of an ISKRA digital electricity meter showing register 1.8.0 with a reading of 1234 kWh, while a finger covers the left third of the frame. Facts: meter_number=1 ISK00 6718 7547; meter_reading_kwh=1234; meter_register=1.8.0. Text: meter_number "1 ISK00 6718 7547", meter_reading "1.8.0 001234 kWh", nameplate "ISKRA MT681-D4A52-K0P 3x230/400 V 0,25-5(60) A 50 Hz". Quality: A finger covers the left side of the frame; retake without obstructing the meter.
- #2 Close-up of an ISKRA digital electricity meter showing register 1.8.0 with a reading of 003842.7 kWh, with a finger covering the upper-left corner of the frame. Facts: meter_number=1 ISK00 6999 0608; meter_reading_kwh=3842.7; meter_register=1.8.0. Text: meter_number "1 ISK00 6999 0608", meter_number "Nr. 69 990 608", meter_reading "1.8.0 003842.7 kWh", nameplate "ISKRA Drehstromzähler 3x230/400 V 0,25-5(60) A 2022", fuse_rating "ABB B16". Quality: A finger covers the upper-left corner of the frame, though the meter display and number remain readable.
- #3 Close-up of an Aidon 6530 digital electricity meter showing 003482 kWh, with a finger covering the left side of the frame and obscuring the OBIS register. Facts: meter_number=F763100629; meter_reading_kwh=3482. Text: label "Aidon 6530", meter_reading "003482 kWh", meter_number "SN: F763100629", other "OVAG Netz". Quality: A finger covers the left side of the meter display, hiding the OBIS register.
- #4 Close-up of an Iskra digital electricity meter showing register 1.8.0 with a reading of 000256.73 kWh, partially obstructed on the left by a finger. Facts: meter_number=1SK00 6921 7369; meter_register=1.8.0; meter_reading_kwh=256.73; main_fuse_rating_a=35. Text: meter_reading "1.8.0 000256.73 kWh", meter_number "1SK00 6921 7369", nameplate "Iskra MT382-D1A52-K0p", fuse_rating "hager SLS E35 HTN335E". Quality: A finger covers the left side of the frame, though the meter display and number are still readable.
- #33 Close-up of an Elster BK-G4 gas meter mounted on a wall and connected to yellow gas pipes with a shut-off valve. Facts: indoor_note=Gas meter (Elster BK-G4) with yellow gas supply pipes is present.. Text: meter_number "85339625", label "elster BK-G4", other "2020".
- #34 Close-up of an Elster BK-G4 gas meter connected to yellow gas pipes, clearly showing meter number 36144812 and a reading of 02496.637 m³. Text: meter_number "36144812", meter_reading "02496,637 m³", label "elster BK-G4".
- #35 Close-up of an Elster BK-G4 gas meter connected to yellow gas pipes, showing the mechanical counter and serial number. Facts: indoor_note=Gas meter (Elster BK-G4) with yellow gas pipes present.. Text: meter_reading "02609,723 m³", meter_number "20832529", label "elster BK-G4".
- #36 Close-up of an Elster BK-G4 gas meter with yellow gas pipes, showing meter number 26602325 and a counter reading of 01259.885 m³. Text: meter_number "26602325", meter_reading "01259,885 m³", nameplate "elster BK-G4", label "NG-4701BM0443".
- #9 Close-up of a metallic Vaillant heating system nameplate where strong flash glare washes out the model, serial number, and output ratings. Facts: heating_brand=Vaillant; heating_fuel=gas. Text: nameplate "Vaillant", nameplate "CE 0085", nameplate "B23, B33, C13, C33, C43, C53, C83", nameplate "Vaillant GmbH Berghauser Str. 40 42859 Remscheid Germany". Quality: Flash glare washes out the model number, serial number, and power ratings on the nameplate.
- #10 Close-up of a Vaillant gas combi boiler nameplate showing a rated output of 5.8 to 24.0 kW, with flash glare partially obscuring the top middle area. Facts: heating_brand=Vaillant; heating_fuel=gas; heating_output_kw=24; hot_water_supply=combi_boiler. Text: nameplate "Vaillant", nameplate "VUW DE 246/5-5", nameplate "Gasart E, LL, 3B/P", nameplate "Nennwärmeleistung 5,8 - 24,0 kW", nameplate "Warmwasserleistungsbereich 5,8 - 24,0 kW", nameplate "21160700100105501010002908". Quality: Flash glare partially washes out the area next to the model designation.
- #11 Close-up of a Vaillant VCW 246/5-5 gas combi boiler nameplate showing the model, fuel type, rated output, and serial number, with a flash reflection in the center. Facts: heating_brand=Vaillant; heating_model=VCW 246/5-5; heating_fuel=gas; heating_output_kw=24; hot_water_supply=combi_boiler. Text: nameplate "Vaillant", nameplate "Typ: VCW 246/5-5", nameplate "Gas-Kombi-Wasserheizer", nameplate "Erdgas H", nameplate "Nennwärmebelastung 20,0 - 24,8 kW", nameplate "Nennwärmeleistung 19,1 - 24,0 kW", nameplate "Ser.-Nr. 2109460010026507737". Quality: Flash glare washes out the middle of the nameplate, though the key text remains readable.
- #12 Close-up of the nameplate of a Vaillant ecoTEC plus VUW 246/5-5 gas boiler, with flash glare partially obscuring the Qn rating. Facts: heating_brand=Vaillant; heating_model=ecoTEC plus VUW 246/5-5; heating_fuel=gas; heating_output_kw=21.8. Text: nameplate "Vaillant", nameplate "ecoTEC plus", nameplate "VUW 246/5-5", nameplate "Serial-Nr. 2111260010026936", nameplate "Erdgas H", nameplate "Pn 4,8 - 21,8 kW", nameplate "PMS 3,0 bar", nameplate "Tmax 85 °C". Quality: Flash glare washes out part of the nameplate, including the Qn rating.
- #69 An open house service connection box containing three 63 A NH00 main fuses and a door label reading Hausanschlusskasten 3 x 63 A NH00. Facts: service_box_cover=open; main_fuse_rating_a=63. Text: label "Hausanschlusskasten", fuse_rating "3 x 63 A", label "NH00", label "Netzbetreiber-Plombe nicht entfernen".
- #70 An open house service connection box containing three Siemens 63 A NH00 main fuses and a door label reading 3 x 63 A NH00. Facts: service_box_cover=open; main_fuse_rating_a=63. Text: label "Hausanschlusskasten", fuse_rating "3 x 63 A", label "NH00", label "Netzbetreiber-Plombe nicht entfernen", label "SIEMENS", fuse_rating "63 A".
- #65 A Bosch heat pump tumble dryer and a Siemens washing machine standing side by side in a basement utility room with wall-mounted pipes and a laundry basket in front. Facts: indoor_note=Utility room with laundry appliances and wall-mounted drainage and water pipes. Text: label "BOSCH", label "Wärmepumpentrockner A+++", label "SIEMENS".
- #66 A washing machine and a Bosch heat pump tumble dryer standing next to a utility sink and drain pipe in a basement laundry room. Facts: indoor_note=Laundry area with washing machine, tumble dryer, utility sink, and floor drain pipe.. Text: label "BOSCH", label "Serie | 6", label "Wärmepumpentrockner A+++".
- #49 An existing heat pump outdoor unit mounted on concrete blocks over a gravel bed next to a house wall, with two insulated pipes entering the wall. Facts: heating_fuel=heat_pump; facade_style=conventional; outdoor_note=Heat pump outdoor unit mounted on concrete blocks over a gravel bed next to the exterior wall..
- #50 An existing air-source heat pump outdoor unit mounted on a concrete plinth in a gravel bed next to a white house wall, with two insulated pipes entering through a wall penetration. Facts: heating_fuel=heat_pump; outdoor_note=Heat pump outdoor unit stands on a concrete foundation in a gravel bed next to the house wall.; wall_penetration_note=Two insulated pipes enter the house through a circular wall penetration behind the unit..
- #51 An existing NIBE heat pump outdoor unit mounted on concrete blocks over a gravel bed next to a house wall, with two insulated pipes entering the exterior wall. Facts: heating_fuel=heat_pump; heating_brand=NIBE. Text: label "NIBE".
- #52 An installed Vaillant heat pump outdoor unit on a concrete base next to a white house wall, with two insulated pipes entering through wall penetrations. Facts: heating_fuel=heat_pump; heating_brand=Vaillant; outdoor_note=Heat pump outdoor unit mounted on a concrete foundation in a gravel bed next to the house wall.. Text: label "Vaillant".
- #57 Gravel strip next to the house wall with a rectangular area marked by wooden stakes and orange spray paint for a heat pump outdoor unit, near a basement light well, a water tap, and a downspout. Facts: outdoor_note=Staked and spray-painted foundation area on gravel next to the house wall, near a basement light well, an outdoor water tap, and a downspout..
- #58 Outdoor spot on a gravel bed next to the house wall, marked with four wooden stakes and orange paint near a basement light well and rainwater downspout. Facts: outdoor_note=Marked area on gravel bed next to a basement light well and rainwater downspout.
- #59 Gravel bed along the house wall with a rectangular area marked by four wooden stakes and orange spray paint for a heat pump outdoor unit, between a downspout and a basement window. Facts: facade_style=conventional; outdoor_note=Planned outdoor unit location is staked out and marked with orange spray paint on a gravel strip next to a basement window light well and a downspout..
- #60 Outdoor spot along the house wall with a rectangular area marked by wooden stakes and orange spray paint on a gravel strip, next to a basement light well, downspout, and outdoor water tap. Facts: outdoor_note=Marked rectangular area on gravel strip with wooden stakes and orange spray paint next to house wall; outdoor_note=Basement light well with metal grate, downspout, and outdoor water tap directly adjacent to the marked spot.
- #67 Wall-mounted instantaneous water heater labeled 'Durchlauferhitzer DHE 21 kW' installed on a tiled bathroom wall above a sink. Facts: hot_water_supply=instantaneous_heater; hot_water_note=Electric instantaneous water heater rated at 21 kW mounted above a sink. Text: label "Durchlauferhitzer DHE 21 kW".
- #68 Wall-mounted 21 kW electric instantaneous water heater (Durchlauferhitzer DHE) installed on a tiled bathroom wall next to a sink. Facts: hot_water_supply=instantaneous_heater; hot_water_note=21 kW instantaneous water heater (DHE) mounted in bathroom. Text: label "Durchlauferhitzer DHE 21 kW".
- #61 A laptop screen on a table displaying a photo of an open modern meter cabinet with one black electricity meter on the left and rows of circuit breakers on the right. Facts: meter_cabinet_wooden_board=no; screw_fuses_present=no; meter_cabinet_free_space=no. Quality: This is a photo of a laptop screen with reflections and the bottom of the cabinet cut off; upload the original photo or photograph the cabinet directly.
- #62 A photo of a laptop screen displaying an open white metal meter cabinet with one electricity meter on the left and rows of circuit breakers on the right. Facts: meter_cabinet_wooden_board=no. Quality: This is a photo of a laptop screen with reflections and low detail; please upload the original image directly.
- #63 A photo of a laptop screen displaying an open two-field meter cabinet with one black Ferraris meter on the left and one white digital meter on the right. Facts: meter_cabinet_wooden_board=no; meter_cabinet_free_space=no. Quality: Photo taken of a laptop screen with reflections and low detail; upload the original image or retake directly.
- #64 A photo of a laptop screen displaying an open single-column meter cabinet with one black electricity meter and circuit breakers. Facts: meter_cabinet_wooden_board=no; meter_cabinet_free_space=no. Quality: This is a photo of a laptop screen rather than the original image, making the meter and fuse details unreadable. Please upload the original file or take a direct photo.
- #73 Close-up of a Landis+Gyr E650 bidirectional electricity meter showing feed-in register 2.8.0 at 4512.7 kWh and meter number 1 ESY 1160 482 913. Facts: meter_number=1 ESY 1160 482 913; meter_reading_kwh=4512.7; meter_register=2.8.0. Text: meter_number "1 ESY 1160 482 913", meter_reading "2.8.0 004512.7 kWh", label "Zweirichtungszähler", nameplate "Landis+Gyr E650".
- #74 Close-up of an ISKRA bidirectional digital electricity meter (Zweirichtungszähler) showing feed-in register 2.8.0 with a reading of 4512.7 kWh. Facts: meter_number=1 ESY 1160 482 913; meter_register=2.8.0; meter_reading_kwh=4512.7. Text: meter_number "1 ESY 1160 482 913", meter_reading "2.8.0 0045 12.7 kWh", label "Zweirichtungszähler", other "ISKRA".
- #71 Close-up of the nameplate on a blue Nordheiz NT 22 oil-fired low-temperature boiler built in 1998 with a rated output of 22 kW. Facts: heating_brand=NORDHEIZ; heating_model=NT 22; heating_year=1998; heating_output_kw=22; heating_fuel=oil. Text: nameplate "NORDHEIZ Öl-Niedertemperaturkessel Typ NT 22 Baujahr 1998 Nennwärmeleistung 22 kW Brennstoff: Heizöl EL".
- #72 Close-up of the nameplate on a blue Nordheiz NT 22 oil low-temperature boiler built in 1998 with a rated output of 22 kW. Facts: heating_brand=NORDHEIZ; heating_model=NT 22; heating_year=1998; heating_output_kw=22; heating_fuel=oil. Text: nameplate "NORDHEIZ", nameplate "Öl-Niedertemperaturkessel", nameplate "Typ NT 22", nameplate "Baujahr 1998", nameplate "Nennwärmeleistung 22 kW", nameplate "Brennstoff: Heizöl EL".
- #77 An electric night storage heater standing below a window on a parquet floor, with a control dial on the top right and a ventilation grille along the bottom. Facts: heating_fuel=electric.
- #78 An older beige electric night storage heater standing under a window on a parquet floor, with a control dial on the top right. Facts: heating_fuel=electric.
- #41 Open wall-mounted network cabinet containing a FRITZ!Box router, a NETGEAR switch, and a patch panel with connected Ethernet cables. Facts: indoor_note=Wall-mounted network cabinet with FRITZ!Box router, NETGEAR switch, and patch panel. Text: label "FRITZ!Box", label "NETGEAR", label "LAN".
- #42 An open recessed wall-mounted multimedia distribution box in a hallway containing a FRITZ!Box router, a TP-Link network switch, and a patch panel with blue and yellow Ethernet cables. Facts: indoor_note=Recessed network distribution box with FRITZ!Box router, network switch, and patch panel in the hallway. Text: label "FRITZ!Box".
- #43 An open recessed multimedia wall cabinet containing a FRITZ!Box router, a network switch with blue and yellow Ethernet cables, and power supplies. Facts: indoor_note=Recessed multimedia cabinet with FRITZ!Box router and network switch. Text: label "FRITZ!Box".
- #44 Open recessed network cabinet in a hallway containing a FRITZ!Box router, a network switch, and a 12-port patch panel with Ethernet cables. Facts: indoor_note=Recessed network cabinet with FRITZ!Box router, network switch, and patch panel. Text: label "FRITZ!Box".
- #45 An open flush-mounted fuse box with one RCD, ten miniature circuit breakers, handwritten circuit labels, and spare rail space on the bottom right. Facts: screw_fuses_present=no. Text: label "Fi", label "Licht", label "Steckd. Küche", label "Steckd. Bad", label "WM", label "Trockner", label "Wohnzimmer", label "Schlafzimmer", label "Kinderzimmer", label "Flur", label "Außen".
- #46 An open recessed two-row fuse box with an ABB RCD, miniature circuit breakers, handwritten circuit labels, and a small amount of free DIN rail space on the bottom right. Facts: screw_fuses_present=no. Text: label "FI", label "Licht Flur", label "Licht Küche", label "Steckd. Küche", label "Steckd. Wohnzimmer", label "Steckd. Schlafzimmer", label "Licht Bad", label "Steckd. Bad", label "Waschmaschine", label "Trockner", label "Heizung", label "Spülmaschine", other "ABB".
- #47 Open recessed fuse box in a hallway wall with one RCD (FI) and modern DIN-rail circuit breakers labeled by room and function, plus a few spare module spaces. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckdosen", label "Küche", label "Bad", label "Wohnzimmer", label "Schlafzimmer", label "Kinderzimmer", label "Heizung".
- #48 An open flush-mounted two-row fuse box with an RCD, twelve modern circuit breakers, handwritten circuit labels, and a few free DIN-rail slots on the right. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckd.", label "Küche", label "Bad", label "Zimmer 1", label "Zimmer 2", label "Zimmer 3", label "Heizung", label "Waschm.", label "Spülm.", label "Allgemein".
- #25 A floor-standing Viessmann Vitola 200 oil boiler with an Elco burner, an expansion vessel on the left, and plastic oil storage tanks on the right in a basement room. Facts: heating_fuel=oil; heating_brand=Viessmann; heating_model=Vitola 200; indoor_note=Plastic heating oil tanks located directly next to the boiler. Text: label "VIESSMANN", label "VITOLA 200", label "elco".
- #26 A floor-standing Buderus Logano G115 oil boiler with a Weishaupt burner on a concrete plinth, flanked by an expansion vessel on the right and a horizontal tank partially visible on the upper left. Facts: heating_brand=Buderus; heating_model=Logano G115; heating_fuel=oil. Text: label "Buderus", label "Logano G115", label "weishaupt".
- #27 A blue Buderus Logano G115 oil boiler with a front-mounted burner, an expansion vessel, and insulated pipes in a basement room. Facts: heating_brand=Buderus; heating_model=Logano G115; heating_fuel=oil. Text: label "Buderus", label "Logano G115".
- #28 A floor-standing Viessmann Vitola 200 boiler with a red Riello burner on the front, a control unit on top, and an expansion vessel and piping to the left. Facts: heating_brand=Viessmann; heating_model=Vitola 200. Text: label "VIESSMANN", label "VITOLA 200", label "RIELLO".
- #37 Close-up of a cold water meter with a blue shut-off valve on a copper pipe, showing a reading of 23.78 m³. Text: meter_reading "0023,78 m³", label "Qn 2,5 B·H PN 16 Tmax 30°C 2004".
- #38 Close-up of a brass cold water meter (Qn 2.5, PN 16, 30°C) showing a reading of 00437.26 m³ next to a blue shut-off valve on a pipe. Text: meter_reading "0043726 m³", label "Qn 2.5", label "PN 16", label "B-H", label "30°C".
- #39 Close-up of a cold water meter with a brass housing and a blue shut-off valve on a copper pipe against a white painted wall. Text: meter_reading "0012,378 m³", meter_number "8 ZR00 3359 3187", label "CE M20 0102", label "Q3 2,5 R80 H / R50 V T30 MAP 16 2020".
- #40 Close-up of a brass cold-water meter (built in 2022) mounted on a copper pipe next to a blue shut-off valve. Text: meter_reading "00358,729 m³", label "Q3 2,5 R80", label "H T30", label "CE M22 0102", label "DE-21-MI001-PTB002 2022".