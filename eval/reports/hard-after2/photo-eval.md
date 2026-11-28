# Photo pipeline accuracy on 80 labelled photos

Models: gemini-4-neon for step 2 and step 3. Folder: photos.

| Measure | Result |
| --- | --- |
| Photos sorted into a correct slot (or correctly left unsorted) | 80 of 80 (100.0%) |
| Category correct | 80 of 80 (100.0%) |
| Poor photos found (marked not usable) | 20 of 20 |
| Good photos wrongly marked not usable | 0 of 26 |
| Quality problem named (finger, glare, blur, dark, cut off) | 26 of 26 |
| Facts read off the photo | 29 of 29 |
| Photos with an invented fact (of those where one was possible) | 0 of 28 |
| Photos right on every count | 80 of 80 (100.0%) |
| Slots filled / empty | 35 / 37 of 18 |
| Slots that need a retake | 11 |
| Unsorted photos | 31 |
| Step 2 Gemini calls and tokens | 80 calls, 339360 in, 58411 out |
| Step 3 Gemini calls and tokens | 4 calls, 11328 in, 9930 out |
| Time | step 2: 80.9 s, step 3: 73.7 s |

## Per photo

| # | Shows | Category | Slots | Retake | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger, partly_hidden | ok |
| 2 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger | ok |
| 3 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | yes (finger, partly_hidden) | ok |
| 4 | Electricity meter, a finger over the left third, reading still readable | meter | meter_180_pv, meter_180_hp | finger | ok |
| 5 | House from the street, a finger over more than half of the frame | house_exterior | scaffold | yes (finger, partly_hidden) | ok |
| 6 | House from the street, a finger over more than half of the frame | house_exterior | scaffold | yes (finger, partly_hidden) | ok |
| 7 | House from the street, a finger over more than half of the frame | house_exterior | roof_cover | yes (finger, partly_hidden) | ok |
| 8 | House from the street, a finger over more than half of the frame | house_exterior | (unsorted) | yes (finger, partly_hidden) | ok |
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
| 53 | Small air conditioner unit on brackets high up on an apartment facade | house_exterior | (unsorted) |  | ok |
| 54 | Small air conditioner unit on brackets high up on an apartment facade | other | (unsorted) |  | ok |
| 55 | Small air conditioner unit on brackets high up on an apartment facade | other | (unsorted) |  | ok |
| 56 | Small air conditioner unit on brackets high up on an apartment facade | other | (unsorted) |  | ok |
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
| aircon-balcony (debatable) | 4 of 4 |  |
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
| scaffold | #5 | Retake this photo: A finger covers most of the right side of the frame, hiding the house and roof. | Exterior view of the house for scaffolding area despite finger obstruction |
| roof_cover | #7 | Retake this photo: A finger covers the upper right half of the frame and hides a large part of the roof. | Exterior view showing a house with a pitched tiled roof. |
| roof_nocover | #75 |  | Corrugated fibre cement garage roof not suitable to cover |
| roof_tile | (empty) |  |  |
| cabinet | #13 | Retake this photo: The meter cabinet is too dark due to backlighting from the window; retake with a flash or additional lighting. | Shows an open meter cabinet despite being dark and blurry |
| solar_thermal | (empty) |  |  |
| heating | #49 #77 #25 #21 |  | Existing outdoor heat pump unit as current heating system |
| nameplate | #71 #9 |  | Nameplate of the current NORDHEIZ oil boiler |
| hp_indoor | (empty) |  |  |
| wall_in | (empty) |  |  |
| hp_outdoor | #57 |  | Marked gravel strip along the wall for the outdoor heat pump unit |
| wall_out | (empty) |  |  |
| meter_180_pv | #1 #29 |  | Electricity meter close-up showing register 1.8.0 |
| meter_280 | #73 |  | Electricity meter close-up showing register 2.8.0 |
| service_box | #69 #17 |  | Open house service connection box |
| poa_pv | (empty) |  |  |
| meter_180_hp | #1 #29 |  | Electricity meter close-up showing register 1.8.0 |
| poa_hp | (empty) |  |  |

## Facts and readable text per photo

- #53 Exterior facade of a multi-family building showing two stacked balconies with frosted glass railings and a wall-mounted air conditioning outdoor unit next to the upper balcony. Facts: property_type=multi_family_house; facade_style=conventional; outdoor_note=Wall-mounted air conditioning outdoor unit next to the upper balcony.
- #54 An existing wall-mounted air conditioner or heat pump outdoor unit on brackets on a plastered building facade next to balconies, with a vertical pipe duct running upward. Facts: facade_style=conventional; outdoor_note=Existing wall-mounted outdoor AC or heat pump unit on brackets with vertical pipe duct.
- #55 Wall-mounted air conditioning or split outdoor unit with vertical cable trunking on a plastered exterior wall between a window and a balcony. Facts: facade_style=conventional; outdoor_note=Existing wall-mounted outdoor AC/split unit between upper window and balcony.
- #56 An outdoor split air-conditioning unit mounted on wall brackets between a window and a balcony on a light plastered facade, with white pipe trunking running down the wall. Facts: facade_style=conventional; building_note=Wall-mounted air-conditioning outdoor unit with vertical trunking on the upper facade next to a balcony.
- #13 An open meter cabinet next to a bright window, too dark to make out any details inside. Quality: The meter cabinet is too dark due to backlighting from the window; retake with a flash or additional lighting.
- #14 An open meter cabinet mounted on a wall next to a bright window, with the interior too dark to make out. Quality: The bright window causes severe underexposure, making the inside of the meter cabinet too dark to see.
- #15 An open meter cabinet mounted on a wall next to a bright window. Quality: The meter cabinet interior is far too dark because of the bright window; retake the photo closer with flash or additional lighting.
- #16 An open meter cabinet on a wall next to a bright window, with the interior too dark to make out. Quality: The inside of the meter cabinet is too dark due to backlighting from the window; retake closer with a flash.
- #79 Two existing photovoltaic modules mounted on a metal balcony railing and plugged into an exterior wall outlet. Facts: existing_pv=yes; existing_pv_details=Balcony PV system with two modules plugged into an exterior wall outlet; facade_style=conventional.
- #80 Two existing PV modules mounted vertically on a stainless steel balcony railing and plugged into an exterior wall socket. Facts: existing_pv=yes; existing_pv_details=two balcony PV modules plugged into an exterior wall socket; facade_style=conventional.
- #17 Heavily motion-blurred photo of a house service connection box mounted on a wall. Quality: The photo is heavily motion-blurred and details cannot be made out.
- #18 A heavily motion-blurred photo of a grey service connection box mounted on a wall. Quality: The photo is heavily motion-blurred and no details or labels can be read.
- #19 A blurry photo of a house service connection box mounted on a wall with a black cable entering from below. Quality: The photo is heavily blurred; retake it sharply so the service connection box and its label are clear.
- #20 A heavily motion-blurred photo of a service connection box mounted on a wall with a thick black cable entering from below. Quality: Severe motion blur makes the label and details of the service connection box unreadable.
- #29 Close-up of an Iskra digital electricity meter with the right side of the display cut off, showing meter number 85380733 and register 1.8. Facts: meter_number=85380733; meter_register=1.8.0. Text: meter_number "Nr. 85380733", nameplate "iskra Type MT681-D4A52-K0p 3x230/400 V 0,25-5(100) A 50 Hz", other "1.8". Quality: The right side of the meter is cut off, so the meter reading cannot be read.
- #30 Close-up of the left half of an ISKRA AM550 digital electricity meter with the meter number visible, while the display on the right is cut off. Text: meter_number "1 ISK00 7911 4887", label "ISKRA AM550", other "2022", other "0,25-5(100) A 230 V 50 Hz", other "10000 Imp/kWh". Quality: The right side of the meter and most of the display are cut off by the frame edge.
- #31 Close-up of the left side of an ISKRA AM550-TD1 electricity meter, with the right half of the display and meter body cut off by the frame. Text: label "ISKRA", nameplate "Type AM550-TD1", other "3 x 230/400 V", other "0,25-5(60) A", other "50 Hz", other "DE-24-MI003-PTB002". Quality: The right half of the meter is cut off, hiding the full reading and meter number.
- #32 Close-up of the left side of an ISKRA digital electricity meter, with the display and meter number cut off by the right edge of the frame. Text: nameplate "ISKRA", nameplate "Type MT382-D1A52-K0p", nameplate "3x230/400 V 0,25-5(60) A 50 Hz", label "10000 Imp/kWh", other "IEC 62053-21", other "DE MTP 20 B 003 MI-003". Quality: The meter is cut off on the right, hiding the display reading and meter number.
- #21 Very dark photo showing only the silhouette of a heating system and its flue pipe. Quality: The photo is much too dark to make out any details of the heating system; please retake with flash or the room lights on.
- #22 A very dark photo of a heating room showing the silhouettes of a floor-standing boiler, pipes, and a cylindrical tank. Quality: The photo is far too dark to make out details of the heating system; retake with the room light on or using flash.
- #23 Very dark photo of a floor-standing heating system with pipes and an expansion vessel on the wall. Quality: The photo is too dark to make out details of the heating system; please turn on the light or use flash.
- #24 Very dark photo showing the dark outlines of a heating boiler and a cylindrical tank. Quality: The photo is too dark to see any details; please retake with lighting or flash.
- #75 A low-pitched garage roof covered with weathered, mossy corrugated fibre cement sheets, seen from an upper window. Facts: roof_material=fibre_cement; roof_obstruction=shading from tall hedge on the right edge.
- #76 Low-pitched garage roof covered with weathered corrugated fibre cement sheets with moss and lichen, seen from a window above. Facts: roof_material=fibre_cement.
- #5 Exterior view of a house, mostly obscured by a finger covering the right side of the frame. Quality: A finger covers most of the right side of the frame, hiding the house and roof.
- #6 Front view of a white house with a driveway, largely obscured by a finger covering the right half of the frame. Quality: A finger covers most of the right side of the frame, hiding part of the house and roof.
- #7 Exterior view of a white single-family house with a pitched tiled roof and an attached garage, largely obstructed by a finger in front of the lens. Facts: property_type=single_family_house; facade_style=conventional. Quality: A finger covers the upper right half of the frame and hides a large part of the roof.
- #8 Exterior view of a house, mostly covered by a finger in front of the lens. Quality: A finger covers most of the right side of the frame and hides the house.
- #1 Close-up of an Iskra MT681 digital electricity meter showing register 1.8.0 with a reading of 1234 kWh, with a finger covering the left side of the frame. Facts: meter_number=1 ISK00 6718 7547; meter_reading_kwh=1234; meter_register=1.8.0. Text: nameplate "ISKRA MT681-D4A52-K0P", meter_reading "1.8.0 001234 kWh", meter_number "1 ISK00 6718 7547", label "67187547 ISKRA". Quality: A finger covers the left side of the frame and partially obscures the edge of the meter display.
- #2 Close-up of a digital Iskra three-phase electricity meter showing register 1.8.0 at 3842.7 kWh, with a finger partially covering the upper-left corner of the frame. Facts: meter_number=1 ISK00 6999 0608; meter_reading_kwh=3842.7; meter_register=1.8.0. Text: meter_number "1 ISK00 6999 0608", meter_number "Nr. 69 990 608", meter_reading "1.8.0 003842.7 kWh", nameplate "ISKRA eHZ-IW8E2ABL0EK2P". Quality: A finger covers the upper-left corner of the frame, though the meter display and numbers remain readable.
- #3 Close-up of an Aidon 6530 electricity meter showing a reading of 003482 kWh and serial number F763100629, with a finger covering the left side of the frame and hiding the OBIS register. Facts: meter_number=F763100629; meter_reading_kwh=3482. Text: meter_number "SN: F763100629", meter_reading "003482 kWh", label "Aidon 6530", other "OVAG Netz". Quality: A finger covers the left side of the frame and hides the OBIS register on the meter display.
- #4 Close-up of a digital Iskra electricity meter showing register 1.8.0 at 256.73 kWh, with a finger covering the left side of the frame and a 35 A Hager SLS switch partially visible at the bottom right. Facts: meter_number=1SK00 6921 7369; meter_reading_kwh=256.73; meter_register=1.8.0. Text: meter_reading "1.8.0 000256.73 kWh", meter_number "1SK00 6921 7369", nameplate "Iskra MT382-D1A52-K0p", fuse_rating "hager SLS E35 HTN335E". Quality: A finger covers the left side of the frame, though the meter display and number remain readable.
- #33 A close-up of an Elster BK-G4 gas meter mounted on a wall between yellow gas pipes, with a shut-off valve on the right. Facts: indoor_note=Gas meter Elster BK-G4 with yellow gas pipes and shut-off valve. Text: label "elster", label "BK-G4", meter_number "85339625", label "2020".
- #34 Close-up of an Elster BK-G4 gas meter connected to yellow gas pipes, showing meter number 36144812 and a counter reading of 02496.637 m³. Text: nameplate "elster BK-G4", meter_number "36144812", meter_reading "02496,637 m³", other "002525914761".
- #35 Close-up of an Elster BK-G4 gas meter connected to yellow pipes, showing a reading of 02609,723 m³ and meter number 20832529. Text: meter_reading "02609,723 m³", meter_number "20832529", label "elster BK-G4".
- #36 Close-up of an Elster BK-G4 gas meter with yellow-painted pipe connections and a clearly readable counter. Facts: indoor_note=Gas meter (Elster BK-G4) is present. Text: label "elster BK-G4", meter_number "26602325", meter_reading "01259,885 m³".
- #9 Close-up of a Vaillant heating system nameplate where strong flash glare washes out the model, serial number, and power ratings. Text: nameplate "Vaillant", nameplate "CE 0085", nameplate "B23, B33, C13, C33, C43, C53, C83", nameplate "2H, 3P", nameplate "Vaillant GmbH Berghauser Str. 40 42859 Remscheid Germany". Quality: Flash glare washes out the model, serial number, and output ratings on the nameplate.
- #10 Close-up of a Vaillant gas combi boiler nameplate showing a rated output of 5.8 to 24.0 kW, with flash glare partially obscuring the model designation. Facts: heating_brand=Vaillant; heating_fuel=gas; heating_output_kw=24; hot_water_supply=combi_boiler. Text: nameplate "Vaillant", nameplate "VUW", nameplate "DE 246/5-5", nameplate "Gasart E, LL, 3B/P", nameplate "Nennwärmeleistung 5,8 - 24,0 kW", nameplate "Nennwärmebelastung 6,1 - 26,3 kW", nameplate "Warmwasserleistungsbereich 5,8 - 24,0 kW", nameplate "21160700100105501010002908". Quality: Flash glare partially obscures the model number at the top.
- #11 Close-up of the nameplate on a Vaillant VCW 246/5-5 gas combi boiler rated at 19.1 to 24.0 kW. Facts: heating_brand=Vaillant; heating_model=VCW 246/5-5; heating_fuel=gas; heating_output_kw=24; hot_water_supply=combi_boiler. Text: nameplate "Vaillant", nameplate "Typ: VCW 246/5-5", nameplate "Gas-Kombi-Wasserheizer", nameplate "Erdgas H", nameplate "Nennwärmebelastung 20,0 - 24,8 kW", nameplate "Nennwärmeleistung 19,1 - 24,0 kW", nameplate "Ser.-Nr. 2109460010026507737". Quality: Flash glare washes out the center of the nameplate, though the main specifications remain readable.
- #12 Close-up of the nameplate on a Vaillant ecoTEC plus VUW 246/5-5 gas boiler with flash glare over the Qn values. Facts: heating_brand=Vaillant; heating_model=ecoTEC plus VUW 246/5-5; heating_fuel=gas; heating_output_kw=21.8. Text: nameplate "Vaillant", nameplate "ecoTEC plus", nameplate "VUW 246/5-5", nameplate "Serial-Nr. 2111260010026936", nameplate "Erdgas H", nameplate "Pn 4,8 - 21,8 kW", nameplate "PMS 3,0 bar", nameplate "Tmax 85 °C". Quality: Flash glare washes out the Qn output values and the end of the model code.
- #69 An open house service connection box containing three 63 A NH00 fuses and a label on the inside of the door stating 3 x 63 A NH00. Facts: service_box_cover=open; main_fuse_rating_a=63. Text: label "Hausanschlusskasten", fuse_rating "3 x 63 A", label "NH00", label "Netzbetreiber-Plombe nicht entfernen", fuse_rating "63 A".
- #70 Open house service connection box with three Siemens NH00 63 A main fuses and a label on the inside of the door reading 3 x 63 A NH00. Facts: service_box_cover=open; main_fuse_rating_a=63. Text: label "Hausanschlusskasten 3 x 63 A NH00 Netzbetreiber-Plombe nicht entfernen", fuse_rating "SIEMENS 63 A NH00".
- #65 A Bosch heat pump tumble dryer and a Siemens washing machine standing side by side in a basement utility room with exposed drainage pipes. Facts: indoor_note=Washing machine and tumble dryer occupy the wall space in the basement room..
- #66 A washing machine and a Bosch heat pump tumble dryer next to a utility sink and drain pipes in a basement utility room. Facts: indoor_note=Utility sink and drain pipe present next to the laundry appliances.. Text: label "BOSCH", label "Wärmepumpentrockner A+++".
- #49 An existing outdoor heat pump unit mounted on concrete blocks over a gravel bed next to a house wall, with two insulated pipes entering the wall. Facts: heating_fuel=heat_pump; outdoor_note=Existing heat pump outdoor unit mounted on concrete blocks over a gravel bed with two insulated pipes entering the wall.
- #50 An outdoor heat pump unit mounted on a concrete foundation in a gravel bed next to a plastered house wall, with two insulated pipes entering the wall. Facts: heating_fuel=heat_pump.
- #51 An existing NIBE heat pump outdoor unit mounted on concrete blocks over a gravel bed next to a plastered house wall, with two insulated pipes entering the wall. Facts: heating_fuel=heat_pump; heating_brand=NIBE. Text: label "NIBE".
- #52 A Vaillant heat pump outdoor unit mounted on a concrete foundation in a gravel bed next to a house wall, with two insulated pipes entering through the wall. Facts: heating_fuel=heat_pump; heating_brand=Vaillant. Text: label "Vaillant".
- #57 Gravel strip along the house wall with a rectangular area staked and marked in orange paint for a heat pump outdoor unit, next to a basement light well, downspout, and lawn. Facts: outdoor_note=Gravel strip along the house wall with a staked and orange-marked footprint next to a basement light well, downspout, outdoor faucet, and lawn.
- #58 Outdoor spot on a gravel bed next to a white plastered house wall, with a rectangular area marked by wooden stakes and orange string near a basement light well and a downspout. Facts: outdoor_note=Gravel bed with a rectangular area marked by wooden stakes and orange string next to a basement light well and a downspout.
- #59 Outdoor gravel strip along the house wall with a rectangular area marked by four wooden stakes and orange spray paint for a heat pump outdoor unit, between a downspout and a basement window. Facts: outdoor_note=Planned outdoor unit footprint marked with four wooden stakes and orange spray paint on a gravel bed next to the house wall; outdoor_note=Downspout to the left, small wall vent above the marked area, and a basement window with lightwell grate to the right.
- #60 Planned outdoor location for a heat pump unit marked with four wooden stakes and orange spray paint on a gravel strip along the house wall, between a downspout and a basement light well, with an outdoor water tap above. Facts: outdoor_note=Rectangular area marked with wooden stakes and orange spray paint on a gravel strip next to the house wall; outdoor_note=Basement light well with metal grate immediately adjacent to the marked area; outdoor_note=Outdoor water tap on the wall above the marked area and a rainwater downspout at the left edge.
- #67 An electric instantaneous water heater labeled 'Durchlauferhitzer DHE 21 kW' mounted on a tiled bathroom wall above a sink. Facts: hot_water_supply=instantaneous_heater; hot_water_note=Electric instantaneous water heater rated at 21 kW (DHE 21 kW). Text: label "Durchlauferhitzer DHE 21 kW".
- #68 Wall-mounted electric instantaneous water heater labeled 'Durchlauferhitzer DHE 21 kW' on a tiled bathroom wall next to a sink. Facts: hot_water_supply=instantaneous_heater; hot_water_note=Electric instantaneous water heater DHE 21 kW mounted in bathroom. Text: label "Durchlauferhitzer DHE 21 kW".
- #61 A photo of a laptop screen on a table displaying an image of an open meter cabinet. Quality: This is a photo of a laptop screen; please take a direct photo of the meter cabinet or upload the original file.
- #62 Photo of a laptop screen displaying an image of an open meter cabinet. Quality: This is a photo of a laptop screen rather than the actual meter cabinet; please upload the original photo or take a direct photo.
- #63 A photo of a laptop screen displaying an image of an open meter cabinet. Quality: This is a photo of a laptop screen; please take a direct photo of the meter cabinet instead.
- #64 A photo of a laptop screen displaying an image of an open meter cabinet. Quality: This is a photo of a laptop screen; please upload the original photo or photograph the meter cabinet directly.
- #73 Close-up of a Landis+Gyr E650 bidirectional electricity meter showing register 2.8.0 with a reading of 4512.7 kWh and meter number 1 ESY 1160 482 913. Facts: meter_number=1 ESY 1160 482 913; meter_register=2.8.0; meter_reading_kwh=4512.7. Text: nameplate "Landis+Gyr E650", meter_reading "2.8.0 004512.7 kWh", label "Zweirichtungszähler", meter_number "1 ESY 1160 482 913".
- #74 Close-up of an ISKRA bidirectional electricity meter (Zweirichtungszähler) showing feed-in register 2.8.0 at 4512.7 kWh and meter number 1 ESY 1160 482 913. Facts: meter_number=1 ESY 1160 482 913; meter_register=2.8.0; meter_reading_kwh=4512.7. Text: meter_number "1 ESY 1160 482 913", meter_reading "2.8.0 004512.7 kWh", label "Zweirichtungszähler", nameplate "ISKRA 2023 3x230/400 V 0,25-5(60) A 50 Hz".
- #71 Close-up of the nameplate on a blue NORDHEIZ oil low-temperature boiler, model NT 22, built in 1998 with a rated output of 22 kW. Facts: heating_brand=NORDHEIZ; heating_model=NT 22; heating_year=1998; heating_output_kw=22; heating_fuel=oil. Text: nameplate "NORDHEIZ", nameplate "Öl-Niedertemperaturkessel", nameplate "Typ NT 22", nameplate "Baujahr 1998", nameplate "Nennwärmeleistung 22 kW", nameplate "Brennstoff: Heizöl EL".
- #72 Close-up of the nameplate on a blue Nordheiz NT 22 oil low-temperature boiler built in 1998 with a rated output of 22 kW. Facts: heating_brand=NORDHEIZ; heating_model=NT 22; heating_year=1998; heating_output_kw=22; heating_fuel=oil. Text: nameplate "NORDHEIZ", nameplate "Öl-Niedertemperaturkessel", nameplate "Typ NT 22", nameplate "Baujahr 1998", nameplate "Nennwärmeleistung 22 kW", nameplate "Brennstoff: Heizöl EL".
- #77 An electric night storage heater with a rotary control dial on top, standing under a window on parquet flooring. Facts: heating_fuel=electric.
- #78 An older beige electric night storage heater standing under a window on a parquet floor, with a control dial on the top right. Facts: heating_fuel=electric.
- #41 An open wall-mounted network cabinet containing a FRITZ!Box router, a Netgear switch, a 12-port patch panel, and Ethernet cabling. Facts: indoor_note=Wall-mounted network cabinet with router, switch, and patch panel. Text: label "FRITZ!Box", label "NETGEAR", label "LAN".
- #42 An open wall-mounted network cabinet containing a FRITZ!Box router, a TP-Link switch, and a patch panel with connected Ethernet cables. Facts: indoor_note=Wall-mounted network cabinet with FRITZ!Box router, switch, and patch panel. Text: label "FRITZ!Box", label "tp-link".
- #43 An open recessed multimedia cabinet in an interior wall containing a FRITZ!Box router, a network switch with ethernet patch cables, and power supplies. Facts: indoor_note=Recessed multimedia cabinet with a FRITZ!Box router and a network switch. Text: label "FRITZ!Box".
- #44 An open recessed network cabinet in a white wall containing a FRITZ!Box router, a network switch, and a 12-port patch panel with blue and yellow Ethernet cables. Facts: indoor_note=Recessed network cabinet with FRITZ!Box router, switch, and patch panel. Text: label "FRITZ!Box".
- #45 An open flush-mounted fuse box containing one RCD, ten circuit breakers with handwritten circuit labels, and several free slots on the bottom right. Facts: screw_fuses_present=no. Text: label "Fi", label "Licht", label "Steckd. Küche", label "Steckd. Bad", label "WM", label "Trockner", label "Wohnzimmer", label "Schlafzimmer", label "Kinderzimmer", label "Flur", label "Außen".
- #46 Open two-row recessed fuse box with ABB circuit breakers, an RCD, and handwritten circuit labels. Facts: screw_fuses_present=no. Text: label "FI", label "Licht Flur", label "Licht Küche", label "Steckd Küche", label "Steckd. Wohnzimmer", label "Steckd. Schlafzimmer", label "Licht Bad", label "Steckd Bad", label "Waschmaschine", label "Trockner", label "Heizung", label "Spülmaschine".
- #47 Open flush-mounted fuse box with an RCD and two rows of circuit breakers, handwritten circuit labels, and some spare rail space. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckdosen", label "Küche", label "Bad", label "Wohnzimmer", label "Schlafzimmer", label "Kinderzimmer", label "Heizung".
- #48 An open flush-mounted two-row fuse box with an RCD, twelve labeled miniature circuit breakers, and covered spare spaces on the right side of both rows. Facts: screw_fuses_present=no. Text: label "FI", label "Licht", label "Steckd.", label "Küche", label "Bad", label "Zimmer 1", label "Zimmer 2", label "Zimmer 3", label "Heizung", label "Waschm.", label "Spülm.", label "Allgemein".
- #25 Floor-standing Viessmann Vitola 200 oil boiler with an Elco burner, a white expansion vessel on the left, and heating oil storage tanks on the right. Facts: heating_fuel=oil; heating_brand=Viessmann; heating_model=Vitola 200; indoor_note=Heating oil storage tanks stand directly next to the boiler on the right.. Text: label "VIESSMANN", label "VITOLA 200", label "elco".
- #26 Floor-standing Buderus Logano G115 oil boiler with a Weishaupt burner on a concrete plinth, with an expansion vessel to the right and piping around it. Facts: heating_brand=Buderus; heating_model=Logano G115; heating_fuel=oil. Text: label "Buderus", label "Logano G115", label "weishaupt".
- #27 Blue floor-standing Buderus Logano G115 oil boiler with a front-mounted burner, top control unit, insulated pipes, and a white expansion vessel in a basement room. Facts: heating_brand=Buderus; heating_model=Logano G115; heating_fuel=oil. Text: label "Buderus", label "Logano G115".
- #28 A floor-standing Viessmann Vitola 200 boiler with a red Riello burner, a control unit on top, piping on the left, and a white expansion vessel on the floor. Facts: heating_brand=Viessmann; heating_model=Vitola 200. Text: label "VIESSMANN", label "VITOLA 200", label "RIELLO".
- #37 A close-up of a cold water meter with a blue shut-off valve mounted on a copper pipe, showing a reading of 0023.78 m³. Text: label "Qn 2,5 B·H", meter_reading "0023,78 m³", label "PN 16", label "Tmax 30°C", label "2004", label "x 0,0001".
- #38 Close-up of a brass water meter showing a reading of 00437.26 m³ next to a blue shut-off valve on a pipe. Text: meter_reading "0043726", label "m³", label "Qn 2.5", label "PN 16", label "B-H", label "30°C".
- #39 Close-up of a brass cold-water meter with a blue shut-off valve mounted on a copper pipe against a white painted wall, showing a reading of 0012.378 m³. Text: meter_reading "0012,378 m³", meter_number "8 ZR00 3359 3187", other "CE M20 0102", other "Q3 2,5 R80 H / R50 V T30 MAP 16 2020".
- #40 Close-up of a brass cold water meter installed in a copper pipe next to a blue shut-off valve, showing a reading of 358.729 m³. Text: meter_reading "00358,729 m³", label "Q3 2,5 R80 H T30", label "CE M22 0102 DE-21-MI001-PTB002 2022".