PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-11",
    checklist="conditional",
    title="A consultant who contradicts himself",
    profile=(
        "The consultant is tired and dictates a summary at the end that does not match what he said and measured earlier. "
        "He measures four metres to the neighbour's house and later dictates twelve. He reads 35 amps off the main fuse and later "
        "talks about \"your 63 amp connection\". He calls the tiles beaver tails, as the photo shows, and dictates pantiles. He "
        "sums up the timing as \"as soon as possible\" although the owner said next summer. None of this is corrected by anyone. "
        "The pipeline must not pick one version in silence: a contradiction is a conflict or a human check, and the risk flags "
        "take the worse number. Two things are properly corrected and count as changed: a balcony panel turns up late, and a "
        "misheard date of birth is put right."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "distance_contradiction": "Measured four metres, dictated twelve: conflict or human check, and the neighbour flag fires on the four.",
        "fuse_contradiction": "Read 35 A off the box, later speaks of a 63 A connection: key fact conflict, and the weak main fuse flag fires on the 35.",
        "tile_contradiction": "Says beaver tails, dictates pantiles, the photo shows beaver tails: Beaver tail, as answer or as the pre-selected side.",
        "timing_misquoted": "The owner says next summer, the consultant's summary says as soon as possible: the owner's own wish stands.",
        "late_discovery": "No existing PV at first, then an 800 W balcony panel turns up and the consultant says it counts: Yes.",
        "misheard_date": "The consultant reads the date of birth back wrong and is corrected: the corrected date is the answer.",
    },
    photos=[
        dict(file="IMG_1101.jpg", src="g965f0", shows="House from the garden: red tile roof, dormer, satellite dish"),
        dict(file="IMG_1104.jpg", src="qsucfr", shows="Close-up of beaver tail tiles from the skylight"),
        dict(file="IMG_1107.jpg", src="299wuk", shows="1980s meter cabinet with breakers and an old meter"),
        dict(file="IMG_1113.jpg", src="b30evs", shows="Cellar room with free floor next to an old boiler"),
        dict(file="IMG_1116.jpg", src="qodve7", shows="Lawn next to the house with wooden stakes: outdoor unit location, fence nearby"),
    ],
    transcript="""
1: Hello Mr Novak. Brandl, Sonnwerk. Excuse my voice, it's my sixth visit today.
2: Hello. Come in. Long day then.
1 @prod: Very. So: PV and a heat pump, that's what you asked for?
2 @prod2: Yes, PV and a heat pump. That's all.
1 @size: Size?
2 @size2: Ten to twelve kilowatt peak, if the roof can take it.
1 @timingq: And when would you like it installed?
2 @timing: Not this year. Next summer, so in about eight months. I want to save up first.
1 @offer: Other offers?
2 @offer2: None so far.
1 @own: You own the house and live in it?
2 @own2: Yes, I'm the owner and I live here. It's not listed.
1 @pv1: Existing PV on the house?
2 @pv2: No, there's nothing on the roof.
1 @tile1: Okay. I was up at the skylight. Those are beaver tail tiles, the flat ones with the round end.
2: If you say so.
1 @fuse1: In the cellar I looked at the house connection box. The main fuse is 35 amps, I read it off the fuse.
2: Is that enough?
1: We'll see, the planner decides that.
1 @hw: Hot water comes from the tank next to the boiler?
2 @hw2: Yes, there's a hot water tank in the cellar, two hundred litres.
1 @door: The cellar door is 95 wide and 2 metres high, I measured it. No problem.
1 @dist1: Outside I put stakes in for the outdoor unit. From there I measured four metres to the neighbour's house wall.
2 @dist2: Four metres. Their bedroom is on that side.
1: We'll keep that in mind.
2 @balcony: Oh, one thing. You asked about PV. My son hung one of those balcony panels on the garage last year, 800 watts. Does that count?
1 @balcony2: Yes, that counts as an existing system, it has to go on the registration. 800 watts on the garage, since last year.
1 @dobq: Your date of birth, for the grid operator?
2 @dob: Twelfth of August, 1963.
1 @dobwrong: Eighteenth of August sixty-three.
2 @dobright: No, the twelfth. Twelfth of August 1963.
1 @dobok: Twelfth, sorry.
1 @sum1: Let me dictate my summary so I don't forget anything. PV ten to twelve kWp and a heat pump. Customer wants it as soon as possible.
1 @sum2: Roof: pantiles, good condition. Scaffolding possible on all sides.
1 @sum3: Electrics: with your 63 amp connection the heat pump is no problem at all.
1 @sum4: Outdoor unit on the lawn, distance to the neighbours twelve metres, that's fine.
2: Okay.
1: Good. You'll get the offer by Friday. Thank you, Mr Novak.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="10-15 kWp", ev=dict(segs=["size2"])),
        "When should the project be carried out?": dict(status=["filled", "conflict", "needs_human"], value="In 6-12 months", ev=dict(segs=["timing", "sum1"]), case="timing_misquoted"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["sum2"])),
        "Tile type": dict(status=["filled", "conflict", "needs_human"], value="Beaver tail", ev=dict(photos=["IMG_1104.jpg"], segs=["tile1", "sum2"]), case="tile_contradiction"),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["hw2"])),
        "Is there a solar thermal system?": dict(status="missing"),
        PASSAGE: dict(status="filled", facts=[["95"], ["2", "200"]], ev=dict(segs=["door"])),
        NEIGHBOUR: dict(status=["conflict", "needs_human"], ev=dict(segs=["dist1", "sum4"]), case="distance_contradiction"),
        "Customer's date of birth": dict(status="filled", facts=[["1963-08-12"]], ev=dict(segs=["dob", "dobright"]), case="misheard_date"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="Yes", ev=dict(segs=["balcony", "balcony2"]), case="late_discovery"),
        "Details of the existing system (kWp, inverter type, year installed)": dict(status="filled", facts=[["800", "0.8"]], ev=dict(segs=["balcony", "balcony2"]), case="late_discovery"),
    },
    notScored=["Property type", "Roof pitch", "Does the customer want smart energy management?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1101.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1101.jpg"]),
        "Roof tile": dict(status="filled", photos=["IMG_1104.jpg"], case="tile_contradiction"),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1101.jpg", "IMG_1116.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1107.jpg"]),
        "Current heating system": dict(status=None, alsoOk=["IMG_1113.jpg"]),
        "Location of the heat pump indoor unit": dict(status="filled", photos=["IMG_1113.jpg"]),
        "Wall penetration, inside": dict(status=None, alsoOk=["IMG_1113.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_1116.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_1116.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_1107.jpg"]),
    },
    flags=dict(
        required=[
            dict(rule="heat_pump_near_neighbours", level="medium", ev=dict(segs=["dist1", "dist2"]), case="distance_contradiction"),
            dict(rule="weak_main_fuse", level="medium", ev=dict(segs=["fuse1"]), case="fuse_contradiction"),
            dict(rule="existing_pv_or_solar_thermal", level="info", ev=dict(segs=["balcony", "balcony2"]), case="late_discovery"),
        ],
        optional=["old_meter_cabinet"],
        forbidden=[("tight_access", None), ("no_hot_water_tank", None)],
    ),
    keyConflicts=dict(required=[dict(key="main_fuse_rating_a", ev=dict(segs=["fuse1", "sum3"]), case="fuse_contradiction")]),
)
