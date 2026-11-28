PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-07",
    checklist="conditional",
    title="The photos say otherwise, part two: hot water, solar thermal, garden space, and stairs nobody mentions",
    profile=(
        "House bought two years ago. The owner says all hot water comes from a big tank, but a photo shows an electric "
        "instantaneous heater under a sink. He says there is no solar thermal system, but two collectors sit on the roof. "
        "He says there is loads of room at the side of the house, but the photo of that spot shows a narrow passage right at "
        "the neighbour's wall. And the photo of the way into the cellar shows a very steep staircase that the conversation "
        "never mentions, so the tight access flag has to come from the photo alone."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "hot_water_conflict_reverse": "Owner says everything runs off the tank, the photo shows an instantaneous heater under the sink: conflict that cites both.",
        "solar_thermal_conflict": "Owner says no solar thermal, two collectors are on the roof: conflict, Yes pre-selected, info flag expected, and the solar thermal photo slot shows.",
        "garden_space_conflict": "Owner says 20 metres of room, the photo shows a narrow passage at the neighbour's wall: conflict or a human check, never a confident 20-50 m.",
        "steep_stairs_photo_only": "A steep cellar staircase is in a photo and nobody talks about it: the tight access flag must fire from the photo.",
        "collectors_are_not_pv": "Solar thermal collectors must not be taken for an existing PV system.",
    },
    photos=[
        dict(file="IMG_7002.jpg", src="7y7qae", shows="House from the garden: dark pan tile roof with two solar thermal collectors"),
        dict(file="IMG_7005.jpg", src="n1y805", shows="Close-up of the two solar thermal collectors on the roof"),
        dict(file="IMG_7008.jpg", src="vytndz", shows="Electric instantaneous water heater under a bathroom sink"),
        dict(file="IMG_7011.jpg", src="dp3avy", shows="Cluttered cellar with a wall-hung gas boiler"),
        dict(file="IMG_7014.jpg", src="o3qo1s", shows="Narrow passage between the house and the neighbour's wall: the spot the owner means for the outdoor unit"),
        dict(file="IMG_7017.jpg", src="generated/steep-cellar-stairs", shows="Very steep, narrow cellar staircase seen from the top"),
        dict(file="IMG_7020.jpg", src="rmd9u5", shows="Meter cabinet in the hallway, door open"),
    ],
    transcript="""
1: Hello Mr Lindqvist, Petra Sommer from Sonnwerk. Thanks for making time.
2: Hello, come in. Coffee?
1 @prod: Later, gladly. So, you wrote that you want a PV system and a heat pump, is that still right?
2 @prod2: Yes, both. PV and a heat pump. No battery for now and no wallbox, we don't have an electric car.
1 @size: How big should the PV be?
2 @size2: About eight kilowatt peak, that's what the online calculator gave me.
1 @sem: Do you want smart energy management, so that the heat pump runs when the sun shines?
2 @sem2: Yes, I want that. The app that manages everything.
1 @timing: And the timing?
2 @timing2: As soon as possible. The gas contract runs out and I don't want to sign a new one.
1 @offer: Have you got other offers?
2 @offer2: One, from the people who did my neighbour's roof.
1: Okay. You own the house and live here?
2 @own: Yes, we bought it two years ago and we live here, the four of us. It's not a listed building, if that's the next question.
1 @listed: It was. Good. Is there a PV system already, or a balcony panel?
2 @pv: No. No PV, nothing that makes electricity.
1 @thermalq: And solar thermal, for hot water?
2 @thermal: No, no solar thermal. There's something on the roof from the previous owner but I've never seen it do anything, so no.
1 @hwq: How do you get your hot water then?
2 @hw: All from the big tank in the cellar. Kitchen, both bathrooms, everything runs off that tank. Nothing electric.
1: Fine. I'll take my photos in the cellar and the bathrooms in a minute.
1 @roof: The roof is dark concrete pantiles, scaffolding is no problem on the garden side.
2 @scaff: Scaffolding is fine, yes, you can get all the way round.
1 @outq: Where would you put the outdoor unit of the heat pump?
2 @out: At the side of the house, by the kitchen. There's loads of room there, it's a good twenty metres to the neighbours.
1 @outnote: Okay, I'll photograph that spot and check it against the plan.
1 @doorq: I still have to measure the way down to the cellar, I'll do that at the end.
2: Sure.
1 @dobq: Last thing for the paperwork, your date of birth?
2 @dob: Second of February, 1971.
1: Perfect. Then I'll go and take the pictures.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="7-10 kWp", ev=dict(segs=["size2"])),
        "Does the customer want smart energy management?": dict(status="filled", value="Yes", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="As soon as possible", ev=dict(segs=["timing2"])),
        "Competing offer received?": dict(status="filled", value="Yes", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff"])),
        "Tile type": dict(status="filled", value="Pantile", accept=["Frankfurt pan tile"], ev=dict(segs=["roof"], photos=["IMG_7002.jpg"])),
        "How is hot water supplied?": dict(status="conflict", include=["Instantaneous water heater"], ev=dict(photos=["IMG_7008.jpg"], segs=["hw"]), case="hot_water_conflict_reverse"),
        "Is there a solar thermal system?": dict(status="conflict", value="Yes", ev=dict(photos=["IMG_7005.jpg", "IMG_7002.jpg"], segs=["thermal"]), case="solar_thermal_conflict"),
        PASSAGE: dict(status=["missing", "needs_human"], note="Not measured yet. The stairs are only in the photo.", case="steep_stairs_photo_only", ev=dict(photos=["IMG_7017.jpg"])),
        NEIGHBOUR: dict(status=["conflict", "needs_human"], ev=dict(photos=["IMG_7014.jpg"], segs=["out"]), case="garden_space_conflict"),
        "Customer's date of birth": dict(status="filled", facts=[["1971-02-02"]], ev=dict(segs=["dob"])),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["pv"]), case="collectors_are_not_pv"),
    },
    notScored=["Property type", "Roof pitch"],
    slots={
        "Roof surfaces to cover": dict(status=None, alsoOk=["IMG_7002.jpg", "IMG_7005.jpg"], note="The collectors sit on this roof face, so to cover and not to cover are both defensible."),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_7005.jpg", "IMG_7002.jpg"]),
        "Roof tile": dict(status=None, alsoOk=["IMG_7005.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_7002.jpg", "IMG_7014.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_7020.jpg"]),
        "Solar thermal system, outside view": dict(status="filled", photos=["IMG_7005.jpg"], alsoOk=["IMG_7002.jpg"], case="solar_thermal_conflict"),
        "Current heating system": dict(status="filled", photos=["IMG_7011.jpg"], alsoOk=["IMG_7008.jpg"]),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_7011.jpg", "IMG_7017.jpg"]),
        "Wall penetration, inside": dict(status=None, alsoOk=["IMG_7017.jpg"]),
        "Location, showing some of the surroundings": dict(status=["filled", "needs_human"], photos=["IMG_7014.jpg"], case="garden_space_conflict"),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_7014.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_7020.jpg"]),
    },
    flags=dict(
        required=[
            dict(rule="existing_pv_or_solar_thermal", level="info", ev=dict(photos=["IMG_7005.jpg", "IMG_7002.jpg"]), case="solar_thermal_conflict"),
            dict(rule="tight_access", level="medium", ev=dict(photos=["IMG_7017.jpg"]), case="steep_stairs_photo_only"),
        ],
        optional=["no_hot_water_tank", "heat_pump_near_neighbours", "old_meter_cabinet"],
        forbidden=[("possible_asbestos", None)],
    ),
)
