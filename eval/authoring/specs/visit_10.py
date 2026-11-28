M = lambda: dict(status="missing", case="no_hallucination")

VISIT = dict(
    id="visit-10",
    checklist="conditional",
    title="A nearly empty visit: the homeowner has to leave after one minute",
    profile=(
        "The consultant has barely said hello when the homeowner is called away to pick up a sick child. In nine sentences he "
        "learns exactly three things: they want solar panels and nothing else, the homeowner owns the house, and the family lives "
        "in it. There are two photos, the house from the street and the terrace. The right output is almost empty. This visit "
        "tests that the pipeline leaves things empty instead of inventing a size, a timeline, a tile type or a risk."
    ),
    emptyIsNearlyRight=True,
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    unsortedCase="no_hallucination",
    hiddenCase="heat_pump_not_wanted",
    cases={
        "three_facts_only": "PV is the only product and the homeowner is owner and resident: these must be filled although nothing else is.",
        "no_hallucination": "Size, timeline, offers, tile type, date of birth and the rest were never mentioned: missing with no value, and no risk flag.",
        "heat_pump_not_wanted": "Only solar panels, nothing else: both heat pump blocks, the battery and the wallbox segment are hidden.",
    },
    photos=[
        dict(file="IMG_0101.jpg", src="6rqpx3", shows="House from the street"),
        dict(file="IMG_0102.jpg", src="nae5z2", shows="Terrace with covered garden furniture and a plant pot", quality="sharp, shows nothing the checklist asks for"),
    ],
    transcript="""
1: Good morning, Mr Petrov? Lena Vogt from Sonnwerk, for the site visit.
2: Morning. Listen, I'm really sorry, the school just called, my daughter is ill and I have to pick her up right now.
1: Oh. Of course. Should we do this another day?
2 @want: Yes, please. Just so you have it: we only want solar panels on the roof, nothing else.
1 @own: Understood, PV only. And the house is yours?
2 @own2: It's mine, yes, and we live here. I really have to go.
1: I'll take a quick photo from the street and call you for a new date.
2: Do that. Thanks for understanding. Bye!
1: Get well soon to your daughter. Goodbye.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system"], ev=dict(segs=["want"]), case="three_facts_only"),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"]), case="three_facts_only"),
        "Desired system size in kWp": M(),
        "Does the customer want smart energy management?": M(),
        "When should the project be carried out?": M(),
        "Competing offer received?": M(),
        "Is the building listed (heritage protection)?": M(),
        "Can scaffolding be put up?": M(),
        "Roof pitch": M(),
        "Tile type": M(),
        "Meter cabinet number": M(),
        "Customer's date of birth": M(),
        "Option for reduced grid fees (§ 14a EnWG)": M(),
        "Connection to the control box": M(),
        "Existing PV system (incl. balcony solar)": M(),
        "Meter number": M(),
        "Meters need merging?": M(),
        "Meter change needed?": M(),
        "Meter cabinet replacement": M(),
        "Other customer wishes": M(),
    },
    notScored=["Property type"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_0101.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_0101.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_0101.jpg"]),
    },
    unsorted=["IMG_0102.jpg"],
    flags=dict(required=[], optional=[], forbidden=[(r, "no_hallucination") for r in ["possible_asbestos", "old_meter_cabinet", "weak_main_fuse", "no_hot_water_tank", "heat_pump_near_neighbours", "existing_pv_or_solar_thermal", "existing_wallbox", "tight_access", "possible_listed_building"]]),
)
