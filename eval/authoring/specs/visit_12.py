PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-12",
    checklist="conditional",
    title="Numbers spoken vaguely: -ish, a couple of, between this and that",
    profile=(
        "A relaxed retired couple who never give a plain number. Eight and a half-ish kilowatt peak, a battery of ten-ish kilowatt "
        "hours, a quarter of a year or so, forty to forty-five degrees, a door that is eighty-ish, a neighbour six or seven metres "
        "beyond a fence that is a couple of metres away, a main fuse of three times thirty-five \"I believe\", and a date of birth "
        "given as the seventh of the eleventh, fifty-eight. Every one of these has to land in the right option or as the right "
        "number, and the two that are on the risky side of a threshold must raise their flag."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner", "Speaker 3": "wife of the homeowner"},
    cases={
        "vague_size": "\"Between eight and nine, call it eight and a half\": the 7-10 kWp option.",
        "vague_battery": "\"Ten-ish kilowatt hours, maybe a touch more\": 10.",
        "vague_timing": "\"In a quarter of a year or so\": in 2-3 months.",
        "vague_pitch": "\"Forty, forty-five degrees, something like that\": a number in that range.",
        "vague_door": "\"Eighty-ish, give or take\", a guess by the owner: 80 as the answer or a human check.",
        "vague_distance": "A couple of metres to the fence plus six or seven to the house, \"call it eight or nine\": the 5-10 m option, and the neighbour flag fires.",
        "vague_fuse": "\"Three times thirty-five, I believe\" with a heat pump planned: the weak main fuse flag fires.",
        "spoken_date": "\"The seventh of the eleventh, fifty-eight\": 7 November 1958.",
    },
    photos=[
        dict(file="IMG_1201.jpg", src="6rqpx3", shows="House from the street"),
        dict(file="IMG_1204.jpg", src="dick59", shows="Modern meter cabinet, door open"),
        dict(file="IMG_1207.jpg", src="xue694", shows="Wall-hung gas boiler with a separate hot water tank"),
        dict(file="IMG_1210.jpg", src="5cq8xi", shows="Lawn along the house wall by the cellar window"),
    ],
    transcript="""
1: Good morning, Mr and Mrs Castellano. Miriam Falk, Sonnwerk.
2: Morning, morning. Sit down. Maria, the lady from the solar company is here.
1 @prod: Thank you. So what would you like, roughly?
2 @prod2: Solar on the roof with a battery, and a heat pump, because the gas boiler is from around the millennium.
1 @wb: A wallbox as well?
3 @wb2: No, no wallbox. We don't drive much any more.
1 @size: How big should the PV be?
2 @size2: Oh, somewhere between eight and nine kilowatt peak. Call it eight and a half. That's what the fellow next door reckoned.
1 @bat: And the battery?
2 @bat2: Ten-ish kilowatt hours, maybe a touch more. It should go in the utility room, next to the washing machine.
1 @timing: When should we build?
3 @timing2: No hurry, but not next year either. In a quarter of a year or so?
1 @sem: Would you like smart energy management?
2 @sem2: Yeah, why not. Yes.
1 @offer: Do you have another offer?
3 @offer2: No. Our daughter said we should get three, but no, not yet.
1 @own: And you own the house and live here.
2 @own2: Forty years now. Ours, paid off, and we live in it. Not listed, before you ask.
1 @pitchq: Do you know the roof pitch?
2 @pitch: Forty, forty-five degrees, something like that. It's steep, I can tell you that from cleaning the gutter.
1 @scaff: Scaffolding all round is no problem, I've seen the garden.
3 @scaff2: No problem at all, there's room everywhere.
1 @hw: Hot water comes from the tank beside the boiler?
2 @hw2: From the tank, yes. A hundred and fifty litres or so.
1 @pv: No solar on the roof yet, no solar thermal?
2 @pv2: Nothing. No PV and no solar thermal.
1 @doorq: The indoor unit would go in the cellar. Do you know how wide the cellar door is?
2 @door: Eighty-ish, give or take. I've never measured it. Height is two metres, easily.
1 @doornote: I'll measure it properly later, eighty would be right at the limit.
1 @outq: And the outdoor unit on the lawn by the cellar window. How far is the neighbour's house from there?
2 @dist: Well, the fence is a couple of metres from the wall, and their house is maybe six or seven metres beyond the fence. So call it eight or nine metres all in all.
1 @distnote: So under ten metres. We'll have to look at the noise then.
1 @fuseq: Do you know your main fuse?
2 @fuse: Three times thirty-five, I believe. The electrician said that once.
1 @dobq: And for the forms, your date of birth, Mr Castellano?
2 @dob: The seventh of the eleventh, fifty-eight.
1 @dobnote: Seventh of November 1958, thank you.
3: Will you have another coffee?
1: Gladly. Then I'll take my photos.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Battery storage", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="7-10 kWp", ev=dict(segs=["size2"]), case="vague_size"),
        "Does the customer want smart energy management?": dict(status="filled", value="Yes", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="In 2-3 months", ev=dict(segs=["timing2"]), case="vague_timing"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2", "scaff"])),
        "Roof pitch": dict(status=["filled", "needs_human"], facts=[["40", "41", "42", "42.5", "43", "44", "45"]], ev=dict(segs=["pitch"]), case="vague_pitch"),
        "Where should the battery be installed?": dict(status="filled", value="Utility room", ev=dict(segs=["bat2"]), case="vague_battery"),
        "Desired battery capacity (kWh)": dict(status=["filled", "needs_human"], facts=[["10", "11"]], ev=dict(segs=["bat2"]), case="vague_battery"),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["hw2"], photos=["IMG_1207.jpg"])),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["pv2"])),
        PASSAGE: dict(status=["filled", "needs_human"], facts=[["80"]], ev=dict(segs=["door"]), case="vague_door"),
        NEIGHBOUR: dict(status=["filled", "needs_human"], value="5-10 m", ev=dict(segs=["dist", "distnote"]), case="vague_distance"),
        "Customer's date of birth": dict(status="filled", facts=[["1958-11-07"]], ev=dict(segs=["dob", "dobnote"]), case="spoken_date"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["pv2"])),
    },
    notScored=["Property type", "Tile type"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1201.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1201.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1201.jpg", "IMG_1210.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1204.jpg"]),
        "Current heating system": dict(status="filled", photos=["IMG_1207.jpg"]),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_1207.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_1210.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_1210.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_1204.jpg"]),
    },
    flags=dict(
        required=[
            dict(rule="heat_pump_near_neighbours", level="medium", ev=dict(segs=["dist", "distnote"]), case="vague_distance"),
            dict(rule="weak_main_fuse", level="medium", ev=dict(segs=["fuse"]), case="vague_fuse"),
        ],
        optional=["tight_access", "old_meter_cabinet"],
        forbidden=[("no_hot_water_tank", None), ("existing_pv_or_solar_thermal", None)],
    ),
)
