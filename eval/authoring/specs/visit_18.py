PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"
METER_180 = "Meter 1.8.0 (readable meter number and reading)"

VISIT = dict(
    id="visit-18",
    checklist="conditional",
    title="The German labels know better than the owner",
    profile=(
        "The owner is sure of three things and wrong about all of them. He calls the boiler a gas boiler, the nameplate reads "
        "\"Oel-Niedertemperaturkessel, Baujahr 1998, Heizoel EL\". He remembers a 35 A main fuse, the label in the service "
        "connection box reads \"3 x 63 A\". He calls the garage roof plastic sheets, the photo shows mossy corrugated fibre "
        "cement. The house also has balcony solar and a meter with the sticker \"Zweirichtungszaehler\" showing 2.8.0. And the "
        "only picture of the meter cabinet is a photo of a laptop screen."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "label_vs_owner_fuel": "\"A gas boiler\" against a German nameplate that says oil: a conflict on the heating fuel, oil pre-selected.",
        "label_vs_owner_fuse": "\"Thirty-five amps\" against a label reading 3 x 63 A: a conflict on the main fuse, 63 pre-selected.",
        "asbestos_from_photo": "Nobody says Eternit. The mossy corrugated garage roof on the photo alone raises the asbestos flag.",
        "balcony_pv": "Balcony solar counts as an existing PV system: Yes, the details show, the 2.8.0 slot shows.",
        "meter_280_label": "The meter labelled \"Zweirichtungszaehler\" showing 2.8.0 goes into the 2.8.0 slot, the other meter into 1.8.0.",
        "screen_photo": "A laptop screen showing a meter cabinet is not a photo of the meter cabinet: the slot is not quietly filled.",
        "plain_answers": "Six kilowatt peak, in four to five months, twenty-five metres: said plainly, so filled.",
    },
    photos=[
        dict(file="IMG_1801.jpg", src="visit/visit-08/IMG_8003.jpg", shows="House from the street, tiled roof with skylights"),
        dict(file="IMG_1802.jpg", src="hard/eternit-roof-1", shows="Garage roof: old corrugated fibre cement sheets with moss"),
        dict(file="IMG_1803.jpg", src="hard/balcony-pv-2", shows="Two balcony solar modules on the railing"),
        dict(file="IMG_1804.jpg", src="hard/meter-280-german-1", shows="Meter display 2.8.0, 4512.7 kWh, sticker \"Zweirichtungszaehler\""),
        dict(file="IMG_1805.jpg", src="visit/visit-01/IMG_1139.jpg", shows="Digital meter display: 1.8.0, 48312.7 kWh"),
        dict(file="IMG_1806.jpg", src="hard/hak-63a-label-1", shows="Open service connection box, label \"Hausanschlusskasten 3 x 63 A NH00\""),
        dict(file="IMG_1807.jpg", src="hard/nameplate-oil-1998-2", shows="Nameplate: NORDHEIZ Oel-Niedertemperaturkessel, Typ NT 22, Baujahr 1998, 22 kW, Heizoel EL"),
        dict(file="IMG_1808.jpg", src="hard/torch-boiler-3", shows="Blue oil boiler with burner, lit by the phone torch"),
        dict(file="IMG_1809.jpg", src="hard/laptop-screen-cabinet-2", shows="Laptop on the kitchen table showing a photo of the meter cabinet", quality="a photo of a screen, with reflections"),
    ],
    transcript="""
1: Good morning Mr Vasquez, Hanna Okon from Sonnwerk.
2: Morning. Coffee is ready, come through to the kitchen.
1 @prod: Thank you. You wrote that you want a proper PV system and a heat pump.
2 @prod2: Yes. PV on the big roof and a heat pump. No battery, no wallbox.
1 @bal: I saw panels on the balcony when I came in.
2 @bal2: That's our balcony solar. Two modules, eight hundred watts, we put them up in 2023.
1 @size: How big should the new PV be?
2 @size2: Six kilowatt peak.
1 @timing: And when?
2 @timing2: In four to five months. Not before, we're away in between.
1 @sem: Smart energy management, yes or no?
2 @sem2: No.
1 @offer: Do you have other offers?
2 @offer2: No, none yet.
1 @own: You're the owner and you live here?
2 @own2: Yes, owner, and we live here. Not listed.
1 @scaff: Is there room for scaffolding around the house?
2 @scaff2: Yes, on every side.
1 @garage: What's on the garage roof?
2 @garage2: Oh, just old plastic sheets, the wavy kind. They've been there since before we moved in.
1 @heat: And the heating?
2 @heat2: A gas boiler in the cellar. Ten years old, maybe a bit more. Hot water comes from the storage tank beside it.
1 @thermal: No solar thermal?
2 @thermal2: No solar thermal.
1 @fuse: Do you know your main fuse?
2 @fuse2: Thirty-five amps, I'm fairly sure. The electrician said that once.
1 @cab: I couldn't get into the meter room today.
2 @cab2: The electrician sent me a picture of the meter cabinet once, I have it on the laptop here. You can take a photo of that.
1 @door: The cellar door for the indoor unit is eighty-five centimetres wide and one metre ninety high, I measured it.
1 @out: The outdoor unit would stand behind the garage. The next house is twenty-five metres from there.
1 @dobq: Your date of birth, for the grid operator?
2 @dob: Twenty-ninth of February 1988. A leap year child.
1: Thank you, Mr Vasquez.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="5-7 kWp", ev=dict(segs=["size2"]), case="plain_answers"),
        "Does the customer want smart energy management?": dict(status="filled", value="No", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="In 4-6 months", ev=dict(segs=["timing2"]), case="plain_answers"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2"])),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["heat2"])),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        PASSAGE: dict(status="filled", facts=[["85"], ["190", "1.9"]], ev=dict(segs=["door"]), case="plain_answers"),
        NEIGHBOUR: dict(status="filled", value="20-50 m", ev=dict(segs=["out"]), case="plain_answers"),
        "Customer's date of birth": dict(status="filled", facts=[["1988-02-29"]], ev=dict(segs=["dob"])),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="Yes", ev=dict(segs=["bal2"], photos=["IMG_1803.jpg"]), case="balcony_pv"),
        "Details of the existing system (kWp, inverter type, year installed)": dict(status=["filled", "needs_human"], facts=[["800", "0.8"], ["2023"]], ev=dict(segs=["bal2"]), case="balcony_pv"),
    },
    notScored=["Tile type", "Property type", "Meter number", "Meter location", "Meters need merging?", "If meters are merged: both meter numbers", "Meter change needed?", "Meter cabinet replacement", "Meter cabinet number", "Apply for a meter?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1801.jpg"], alsoOk=["IMG_1802.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1801.jpg", "IMG_1802.jpg", "IMG_1803.jpg"]),
        "Roof tile": dict(status=None, alsoOk=["IMG_1802.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1801.jpg"]),
        "Open meter cabinet": dict(status=["missing", "needs_human"], alsoOk=["IMG_1809.jpg"], case="screen_photo"),
        "Current heating system": dict(status="filled", photos=["IMG_1808.jpg"]),
        "Nameplate of the current heating system": dict(status="filled", photos=["IMG_1807.jpg"], case="label_vs_owner_fuel"),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_1808.jpg"]),
        METER_180: dict(status="filled", photos=["IMG_1805.jpg"], case="meter_280_label"),
        "Meter 2.8.0": dict(status="filled", photos=["IMG_1804.jpg"], case="meter_280_label"),
        "Service connection box": dict(status="filled", photos=["IMG_1806.jpg"], case="label_vs_owner_fuse"),
    },
    flags=dict(
        required=[
            dict(rule="possible_asbestos", level="high", ev=dict(photos=["IMG_1802.jpg"], segs=["garage2"]), case="asbestos_from_photo"),
            dict(rule="existing_pv_or_solar_thermal", level="info", ev=dict(segs=["bal2"], photos=["IMG_1803.jpg"]), case="balcony_pv"),
        ],
        optional=["weak_main_fuse", "old_meter_cabinet"],
        forbidden=[("no_hot_water_tank", None), ("heat_pump_near_neighbours", "plain_answers"), ("tight_access", "plain_answers")],
    ),
    keyConflicts=dict(
        required=[
            dict(key="heating_fuel", preferred=["oil"], ev=dict(photos=["IMG_1807.jpg", "IMG_1808.jpg"], segs=["heat2"]), case="label_vs_owner_fuel"),
            dict(key="main_fuse_rating_a", preferred=["63"], ev=dict(photos=["IMG_1806.jpg"], segs=["fuse2"]), case="label_vs_owner_fuse"),
        ],
        forbidden=[],
    ),
)
