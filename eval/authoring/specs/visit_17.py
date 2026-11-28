PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-17",
    checklist="conditional",
    title="Night storage heaters, a Durchlauferhitzer and the neighbour's air conditioner",
    profile=(
        "A rented-out house from the seventies, heated with electric night storage heaters, hot water from electric "
        "instantaneous heaters. The owner lives elsewhere. The camera roll holds two things that look like heat pump parts and "
        "are not: the air conditioner on the neighbouring apartment block, and a tumble dryer whose sticker says "
        "\"Waermepumpentrockner\". The service connection box carries a German label, 3 x 63 A. Three risks are real here (no "
        "hot water tank, a neighbour four metres away, a 75 cm door) and one is not (the main fuse)."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "owner, lives elsewhere"},
    cases={
        "not_a_heat_pump": "An air conditioner on the neighbour's facade and a heat pump tumble dryer: neither goes into a slot, and the heating is not a heat pump.",
        "german_label_fuse": "The label reads 3 x 63 A: no weak main fuse flag although a heat pump is planned.",
        "instant_heater": "The Durchlauferhitzer on the photo and in the talk: instantaneous water heater, and the no-tank flag fires.",
        "night_storage": "The night storage heater is the current heating system.",
        "plain_answers": "As much as fits, as soon as possible, ten kilowatt hours, four metres, seventy-five centimetres: all filled.",
        "marked_outdoor_spot": "The sprayed gravel spot is the outdoor unit location, the paved strip is the scaffolding area.",
    },
    photos=[
        dict(file="IMG_1701.jpg", src="visit/visit-10/IMG_0101.jpg", shows="House from the street"),
        dict(file="IMG_1702.jpg", src="hard/night-storage-heater-1", shows="Electric night storage heater under the living room window"),
        dict(file="IMG_1703.jpg", src="hard/instant-water-heater-2", shows="Instantaneous water heater in the bathroom, label \"Durchlauferhitzer DHE 21 kW\""),
        dict(file="IMG_1704.jpg", src="hard/aircon-balcony-3", shows="Air conditioner unit on the facade of the neighbouring apartment block", quality="sharp, but not this house and not a heat pump location"),
        dict(file="IMG_1705.jpg", src="hard/hp-spot-marked-1", shows="Gravel strip by the light well, a rectangle sprayed in orange with pegs"),
        dict(file="IMG_1706.jpg", src="visit/visit-01/IMG_1115.jpg", shows="Paved strip along the side of the house: scaffolding area"),
        dict(file="IMG_1707.jpg", src="hard/hak-63a-label-2", shows="Open service connection box, label \"Hausanschlusskasten 3 x 63 A NH00\""),
        dict(file="IMG_1708.jpg", src="visit/visit-07/IMG_7020.jpg", shows="Meter cabinet in the hallway, door open"),
        dict(file="IMG_1709.jpg", src="hard/heatpump-dryer-1", shows="Tumble dryer with the sticker \"Waermepumpentrockner A+++\"", quality="sharp, but a household appliance"),
    ],
    transcript="""
1: Hello Ms Demir, Tobias Brandl, Sonnwerk. Good that you could come over.
2: I had to anyway, the tenants are away this week. So, where do we start?
1 @prod: With what you want. On the phone you said PV, a battery and a heat pump.
2 @prod2: Exactly those three. A PV system, a battery and a heat pump. No wallbox.
1 @size: How large should the PV be?
2 @size2: As much as fits on the roof. The tenants pay for electricity like mad with those heaters.
1 @bat: And the battery?
2 @bat2: Ten kilowatt hours, in the utility room next to the washing machine.
1 @timing: When do you want it done?
2 @timing2: As soon as possible.
1 @sem: With smart energy management?
2 @sem2: Yes, please.
1 @offer: Any other offers on the table?
2 @offer2: No, you're the first.
1 @own: The house belongs to you, but you don't live here?
2 @own2: It's mine, yes, but I rent it out. I live in Cologne. And no, it's not a listed building.
1 @heat: How is it heated today?
2 @heat2: Night storage heaters, in every room. Electric, from the seventies. That's what has to go.
1 @hw: And hot water?
2 @hw2: Electric as well, those instantaneous heaters. One in the bathroom, a small one in the kitchen. There is no tank anywhere.
2 @dryer: Funny thing, the tenants already have a heat pump, it says so on their tumble dryer.
1 @dryer2: Yes, I saw the sticker. That one doesn't count.
1 @thermal: Nothing on the roof so far, no PV and no solar thermal?
2 @thermal2: Nothing at all.
1 @scaff: Scaffolding can stand on the paved strip at the side and in the garden, so that's a yes.
1 @door: The indoor unit would go into the utility room. I measured the door: seventy-five centimetres wide, one ninety-eight high.
2 @door2: Is that enough?
1 @door3: It's tight. We'll see which unit fits.
1 @out: Outside I've marked a spot on the gravel by the light well. The apartment block next door is four metres from it.
2 @ac: That box up on their wall is their air conditioner, by the way, not ours.
1 @fuse: Understood. The service connection box says three times sixty-three amps, that's plenty.
1 @dobq: Last thing, your date of birth for the registration.
2 @dob: Twelfth of September 1969.
1: Thank you. I'll send the offer this week.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Battery storage", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="As much as possible", ev=dict(segs=["size2"]), case="plain_answers"),
        "Does the customer want smart energy management?": dict(status="filled", value="Yes", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="As soon as possible", ev=dict(segs=["timing2"]), case="plain_answers"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner only", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff"])),
        "Where should the battery be installed?": dict(status="filled", value="Utility room", ev=dict(segs=["bat2"])),
        "Desired battery capacity (kWh)": dict(status="filled", facts=[["10"]], ev=dict(segs=["bat2"]), case="plain_answers"),
        "How is hot water supplied?": dict(status="filled", value=["Instantaneous water heater"], ev=dict(segs=["hw2"], photos=["IMG_1703.jpg"]), case="instant_heater"),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        PASSAGE: dict(status="filled", facts=[["75"], ["198", "1.98"]], ev=dict(segs=["door"]), case="plain_answers"),
        NEIGHBOUR: dict(status="filled", value="< 5 m", ev=dict(segs=["out"]), case="plain_answers"),
        "Customer's date of birth": dict(status="filled", facts=[["1969-09-12"]], ev=dict(segs=["dob"])),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
    },
    notScored=["Tile type", "Property type", "Meter number", "Meter location", "Meters need merging?", "Meter change needed?", "Meter cabinet replacement", "Meter cabinet number", "Apply for a meter?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1701.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1701.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status="filled", photos=["IMG_1706.jpg"], alsoOk=["IMG_1701.jpg"], case="marked_outdoor_spot"),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1708.jpg"]),
        "Current heating system": dict(status="filled", photos=["IMG_1702.jpg"], alsoOk=["IMG_1703.jpg"], case="night_storage"),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_1705.jpg"], case="marked_outdoor_spot"),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_1705.jpg"]),
        "Service connection box": dict(status="filled", photos=["IMG_1707.jpg"], case="german_label_fuse"),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_1708.jpg"]),
    },
    unsorted=["IMG_1704.jpg", "IMG_1709.jpg"],
    unsortedCase="not_a_heat_pump",
    flags=dict(
        required=[
            dict(rule="no_hot_water_tank", level="medium", ev=dict(segs=["hw2"], photos=["IMG_1703.jpg"]), case="instant_heater"),
            dict(rule="heat_pump_near_neighbours", level="medium", ev=dict(segs=["out"]), case="plain_answers"),
            dict(rule="tight_access", level="medium", ev=dict(segs=["door"]), case="plain_answers"),
        ],
        optional=["old_meter_cabinet"],
        forbidden=[("weak_main_fuse", "german_label_fuse"), ("possible_asbestos", None), ("existing_pv_or_solar_thermal", None)],
    ),
    keyConflicts=dict(required=[], forbidden=[("heating_fuel", "not_a_heat_pump"), ("main_fuse_rating_a", "german_label_fuse")]),
)
