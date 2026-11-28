VISIT = dict(
    id="visit-15",
    checklist="conditional",
    title="PV only: heat pump risks are spoken out loud but do not apply, and half the photos are missing",
    profile=(
        "A terraced house that is rented to the owner's daughter. The owner wants a second, small PV system and a battery, and "
        "explicitly no heat pump and no wallbox. In passing he mentions things that would be risks for a heat pump: a main fuse of "
        "3 x 35 A (also on the photo), instantaneous water heaters and no tank, a neighbour three metres away. With no heat pump "
        "and no wallbox planned, none of these may raise a flag. The show/hide rules run the other way round from visit-08: the "
        "battery segment shows, wallbox and heat pump are hidden, scaffolding is not possible so its photo slot is hidden, the "
        "existing PV system makes its details and the feed-in meter slot show. Much is simply missing: no tile photo, no meter "
        "cabinet photo because the cellar compartment is locked, no feed-in meter photo, no date of birth."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    hiddenCase="rules_the_other_way",
    unsortedCase="orphan_photos",
    cases={
        "no_load_no_fuse_flag": "3 x 35 A is on the photo and in the talk, but neither heat pump nor wallbox is planned: no weak main fuse flag.",
        "no_heat_pump_no_tank_flag": "Instantaneous heaters and no tank, but no heat pump is planned: no hot water flag.",
        "neighbour_is_not_a_heat_pump_distance": "The neighbour's house is three metres away, said about the scaffolding: no heat pump distance flag.",
        "rules_the_other_way": "Heat pump blocks, wallbox segment, scaffolding photo slot and merged-meter numbers hidden.",
        "existing_pv_shows_details": "The 2008 system makes the details item and the feed-in meter slot show, and raises the info flag.",
        "battery_shown": "Battery wanted: its segment shows and is filled.",
        "missing_photos": "No meter cabinet photo (locked compartment), no feed-in meter photo, no tile photo: those slots are missing.",
        "missing_info": "Date of birth withheld, tile type and roof pitch unknown: missing, not guessed.",
        "orphan_photos": "The scaffolding strip and the boiler were photographed although their slots are hidden: they stay unsorted.",
        "no_fitting_option": "A mid-terrace house has no option of its own in the property type list: filled with the closest one or left to a human.",
    },
    photos=[
        dict(file="IMG_1501.jpg", src="1q04fs", shows="House from the street with the existing PV array on the pan tile roof"),
        dict(file="IMG_1504.jpg", src="jqbxgm", shows="Service connection box, open, labelled 3 x 35 A"),
        dict(file="IMG_1507.jpg", src="boe3nl", shows="Paved strip along the side of a house", quality="ok, but scaffolding is not possible so its slot is hidden"),
        dict(file="IMG_1510.jpg", src="y6e1xe", shows="Gas combi boiler in a kitchen cupboard", quality="ok, but no heat pump is planned so its slot is hidden"),
    ],
    transcript="""
1: Good morning, Mr Wagner. Nils Becker from Sonnwerk.
2: Morning. I'll say it straight away, I don't live here. My daughter rents the house from me, she's at work.
1 @own: So you're the owner but you don't live in the house.
2 @own2: Correct. It's mine, she lives in it.
1 @type: And it's a terraced house, in the middle of the row.
2 @type2: Mid-terrace, yes. Neighbours wall to wall on both sides.
1 @prod: What are you planning?
2 @prod2: More PV and a battery. No heat pump, the gas boiler is only six years old. And no wallbox either.
1 @pvq: More PV, so there is a system already?
2 @pv: Yes, the one you see on the roof. Two kilowatt peak, from 2008, with a Fronius inverter. It still gets the old feed-in tariff.
1 @size: And how much do you want to add?
2 @size2: Four kilowatt peak more, on the garden side. Not more than that.
1 @bat: And the battery?
2 @bat2: Eight kilowatt hours, in the basement, next to the meter.
1 @sem: Smart energy management?
2 @sem2: Yes, please, if it's included.
1 @timing: When?
2 @timing2: As soon as possible.
1 @offer: Any other offers?
2 @offer2: No.
1 @listed: The house isn't listed, I assume.
2 @listed2: No, not listed.
1 @scaffq: Scaffolding will be difficult here, the front door opens straight onto the pavement.
2 @scaff: You can't put scaffolding up. At the back the neighbour's house is only three metres away and the garden is full. The roofer came with a lift last time.
1 @scaffnote: So no scaffolding, we work with a lift. I took a photo of the strip at the side anyway.
1 @tileq: Do you know what tiles are on the roof?
2 @tile: No idea. Some grey ones. The roofer would know.
1 @pitchq: And the roof pitch?
2 @pitch: I can't tell you that either.
1 @meterq: One meter or two in the house?
2 @meter: One meter. Nothing needs merging, if that's the question.
1 @cabq: I'd like to see the meter cabinet.
2 @cab: That's in my daughter's cellar compartment and it's locked. She has the key, I don't.
1 @cabnote: Then I can't photograph the meter cabinet today, and not the feed-in meter either. I'll need those photos from your daughter.
1 @fuse: The house connection box is in the hallway of the cellar at least. Three times thirty-five amps, I've taken a photo.
2 @hw: While we're down here: the hot water is all electric, instantaneous heaters in the bathroom and the kitchen. There's no tank in the house.
1 @hwnote: That only matters if a heat pump comes one day. For PV and a battery it changes nothing.
1 @dobq: For the registration I need the date of birth of the contract holder.
2 @dob: The electricity contract is in my daughter's name and I'm not giving out her date of birth. Ask her yourself.
1 @dobnote: Fair enough. I'll leave that open and call her.
2: Do that.
1: Then that's all for today. Thank you, Mr Wagner.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Battery storage"], ev=dict(segs=["prod2"]), case="battery_shown"),
        "Desired system size in kWp": dict(status="filled", value="< 5 kWp", ev=dict(segs=["size2"])),
        "Does the customer want smart energy management?": dict(status="filled", value="Yes", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="As soon as possible", ev=dict(segs=["timing2"])),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["listed2"])),
        "Ownership": dict(status="filled", value="Owner only", ev=dict(segs=["own2", "own"])),
        "Can scaffolding be put up?": dict(status="filled", value="No", ev=dict(segs=["scaff", "scaffnote"]), case="rules_the_other_way"),
        "Roof pitch": dict(status="missing", case="missing_info"),
        "Tile type": dict(status=["missing", "needs_human"], case="missing_info", note="\"Some grey ones\" is not a tile type."),
        "Where should the battery be installed?": dict(status="filled", value="Basement", ev=dict(segs=["bat2"]), case="battery_shown"),
        "Desired battery capacity (kWh)": dict(status="filled", facts=[["8"]], ev=dict(segs=["bat2"]), case="battery_shown"),
        "Customer's date of birth": dict(status="missing", case="missing_info"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="Yes", ev=dict(segs=["pv"], photos=["IMG_1501.jpg"]), case="existing_pv_shows_details"),
        "Details of the existing system (kWp, inverter type, year installed)": dict(status="filled", facts=[["2"], ["2008"], ["fronius"]], ev=dict(segs=["pv"]), case="existing_pv_shows_details"),
        "Meters need merging?": dict(status="filled", value="No", ev=dict(segs=["meter"]), case="rules_the_other_way"),
        "Property type": dict(status=["filled", "needs_human"], case="no_fitting_option"),
    },
    slots={
        "Roof surfaces to cover": dict(status=None, alsoOk=["IMG_1501.jpg"], note="The street side already carries the old array, so to cover and not to cover are both defensible."),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1501.jpg"]),
        "Roof tile": dict(status="missing", case="missing_photos"),
        "Open meter cabinet": dict(status="missing", ev=dict(segs=["cab", "cabnote"]), case="missing_photos"),
        "Meter 1.8.0 (readable meter number and reading)": dict(status="missing", case="missing_photos"),
        "Meter 2.8.0": dict(status="missing", case="missing_photos"),
        "Service connection box": dict(status="filled", photos=["IMG_1504.jpg"], case="no_load_no_fuse_flag"),
    },
    unsorted=["IMG_1507.jpg", "IMG_1510.jpg"],
    flags=dict(
        required=[dict(rule="existing_pv_or_solar_thermal", level="info", ev=dict(photos=["IMG_1501.jpg"], segs=["pv"]), case="existing_pv_shows_details")],
        optional=["tight_access"],
        forbidden=[("weak_main_fuse", "no_load_no_fuse_flag"), ("no_hot_water_tank", "no_heat_pump_no_tank_flag"), ("heat_pump_near_neighbours", "neighbour_is_not_a_heat_pump_distance")],
    ),
)
