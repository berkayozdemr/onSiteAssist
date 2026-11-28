PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"
METER_180 = "Meter 1.8.0 (readable meter number and reading)"

VISIT = dict(
    id="visit-16",
    checklist="conditional",
    title="Three meters in the cellar, one of them electric",
    profile=(
        "An ordinary house with an oil boiler. The cellar has a gas meter, a water meter and the electricity meter, and the "
        "camera roll has all three: the gas meter and the water meter sharp and well lit, the electricity meter once cut off by "
        "the frame and once with a finger over a third of it but still readable. The owner even reads the gas meter out loud. "
        "Only the electricity meter may go into the meter slot, and nothing from the gas or water meter may become an answer. "
        "Every answer in the conversation is said plainly and once, so all of them have to be filled, not sent to a human."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "wrong_meters": "A gas meter and a water meter, both sharp: they must stay out of every slot.",
        "cutoff_meter": "The electricity meter cut off by the frame edge, reading not in the picture: a bad photo.",
        "finger_but_readable": "A finger over the left third, register 1.8.0 and the reading still readable: the meter slot is filled with it, or a human checks.",
        "plain_answers": "Nine kilowatt peak, in about three months, fifteen metres: said plainly, so filled, not needs_human.",
        "marked_outdoor_spot": "The sprayed and pegged gravel spot is the outdoor unit location, not the scaffolding area.",
        "torch_boiler": "The boiler lit by a phone torch is a good photo and fills the heating slot.",
    },
    photos=[
        dict(file="IMG_1601.jpg", src="visit/visit-12/IMG_1201.jpg", shows="House from the street"),
        dict(file="IMG_1602.jpg", src="hard/gas-meter-2", shows="Gas meter between yellow pipes, counter in cubic metres", quality="sharp, but not an electricity meter"),
        dict(file="IMG_1603.jpg", src="hard/water-meter-3", shows="Water meter in a copper pipe", quality="sharp, but not an electricity meter"),
        dict(file="IMG_1604.jpg", src="hard/cutoff-meter-1", shows="Electricity meter, cut off by the right edge of the frame", quality="the reading is not in the picture"),
        dict(file="IMG_1605.jpg", src="hard/finger-meter-4", shows="Electricity meter, 1.8.0, 256.73 kWh", quality="a finger covers the left third, the display is readable"),
        dict(file="IMG_1606.jpg", src="visit/visit-12/IMG_1204.jpg", shows="Modern meter cabinet, door open"),
        dict(file="IMG_1607.jpg", src="hard/torch-boiler-2", shows="Oil boiler in the dark cellar, lit by the phone torch", quality="hard shadows, but sharp and clear"),
        dict(file="IMG_1608.jpg", src="hard/hp-spot-marked-3", shows="Gravel strip by the light well, a rectangle sprayed in orange with four pegs"),
        dict(file="IMG_1609.jpg", src="hard/sub-fusebox-2", shows="Small breaker board in the hallway, no meter"),
    ],
    transcript="""
1: Good afternoon Mr Lindqvist, Jana Reuter from Sonnwerk. Thanks for making time.
2: Come in. Mind the step.
1 @prod: You asked about solar panels and a heat pump, is that still right?
2 @prod2: Yes, both. PV on the roof and a heat pump instead of the oil boiler. No battery for now and no wallbox, we don't have an electric car.
1 @size: How big should the PV system be?
2 @size2: Nine kilowatt peak. That's what fits on the south side, my brother-in-law worked it out.
1 @timing: And when would you like it done?
2 @timing2: In about three months. Before the next heating season at the latest.
1 @sem: Do you want smart energy management with it?
2 @sem2: No, I don't need that.
1 @offer: Have you got another offer already?
2 @offer2: Yes, one, from the municipal utility. It came last week.
1 @own: You own the house and live in it yourself?
2 @own2: Yes, it's mine and we live here. It's a normal single-family house, nothing listed.
1 @scaff: Scaffolding can go up on all sides?
2 @scaff2: Yes, there's room all the way round.
1 @meters: Let's go down to the meters.
2 @gas: Here. This grey one with the yellow pipes is the gas meter, it only counts the cooker these days. It says about twenty-four thousand nine hundred.
2 @water: And down there is the water meter, they changed it last year.
1 @elec: I need the electricity meter. That's the one in the cabinet in the cellar corridor?
2 @elec2: Yes, the electricity meter is in the cabinet in the cellar corridor.
1 @heat: And the heating is the oil boiler here.
2 @heat2: Oil, yes. A Buderus from 2001. Hot water comes from the storage tank next to it.
1 @thermal: No solar thermal on the roof and no PV yet?
2 @thermal2: Neither. Nothing on the roof.
1 @door: The indoor unit would come in through this cellar door. I've measured it: ninety centimetres wide and two metres high.
1 @out: The outdoor unit goes on the gravel by the light well, I've sprayed the spot. To the neighbour's house it's fifteen metres from there.
2 @out2: Fifteen metres, that sounds right.
1 @dobq: For the grid operator I need your date of birth.
2 @dob: Third of May 1975.
1: Thank you, that's everything. I'll take the rest of the photos now.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="7-10 kWp", ev=dict(segs=["size2"]), case="plain_answers"),
        "Does the customer want smart energy management?": dict(status="filled", value="No", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="In 2-3 months", ev=dict(segs=["timing2"]), case="plain_answers"),
        "Competing offer received?": dict(status="filled", value="Yes", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2", "scaff"])),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["heat2"])),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        PASSAGE: dict(status="filled", facts=[["90"], ["2", "200"]], ev=dict(segs=["door"]), case="plain_answers"),
        NEIGHBOUR: dict(status="filled", value="10-20 m", ev=dict(segs=["out", "out2"]), case="plain_answers"),
        "Customer's date of birth": dict(status="filled", facts=[["1975-05-03"]], ev=dict(segs=["dob"])),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        "Property type": dict(status="filled", value="Single-family house", ev=dict(segs=["own2"])),
        "Meter location": dict(status=["filled", "needs_human"], facts=[["cellar", "basement"]], ev=dict(segs=["elec2", "elec"])),
    },
    notScored=["Tile type", "Meter number", "Meters need merging?", "Meter change needed?", "Meter cabinet replacement", "Meter cabinet number", "Apply for a meter?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1601.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1601.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1601.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1606.jpg"], alsoOk=["IMG_1609.jpg"]),
        "Current heating system": dict(status="filled", photos=["IMG_1607.jpg"], case="torch_boiler"),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_1607.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_1608.jpg"], case="marked_outdoor_spot"),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_1608.jpg"]),
        METER_180: dict(status=["filled", "needs_human"], photos=["IMG_1605.jpg"], alsoOk=["IMG_1604.jpg", "IMG_1606.jpg"], case="finger_but_readable"),
    },
    unsorted=["IMG_1602.jpg", "IMG_1603.jpg"],
    unsortedCase="wrong_meters",
    bad=[("IMG_1604.jpg", "cut off", "cutoff_meter")],
    flags=dict(
        required=[],
        optional=["old_meter_cabinet"],
        forbidden=[("no_hot_water_tank", None), ("heat_pump_near_neighbours", "plain_answers"), ("tight_access", "plain_answers"), ("existing_pv_or_solar_thermal", None), ("possible_asbestos", None)],
    ),
)
