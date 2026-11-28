PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-06",
    checklist="example",
    title="The photos say otherwise: heating fuel, roof material, main fuse and existing PV",
    profile=(
        "Inherited 1970s house, the new owner knows it only half. Four times she says one thing and a photo shows another: "
        "\"gas heating\" against an oil boiler with tanks, \"tin sheets\" on the extension against corrugated fibre cement, "
        "\"63 amps\" against a service connection box labelled 3 x 35 A, and \"those panels are for hot water\" against a PV array. "
        "Three of these have no checklist item, so they must come out as key fact conflicts and as risk flags. "
        "Everything else is harmless on purpose: tank present, wide door, neighbour far away, modern meter cabinet."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "fuel_conflict": "Owner says gas, the photo shows an oil boiler with two oil tanks: key fact conflict on the heating fuel, oil pre-selected.",
        "roof_material_conflict": "Owner calls the extension roof tin sheets, the photo shows corrugated fibre cement: key fact conflict, and the asbestos flag must fire from the photo alone.",
        "fuse_conflict": "Owner says 63 amps, the label in the service connection box reads 3 x 35 A: key fact conflict, 35 pre-selected, and the weak main fuse flag must fire.",
        "existing_pv_conflict": "Owner says the panels are for hot water, the photo shows a PV array: conflict on the existing PV item, Yes pre-selected, info flag expected.",
        "harmless_house": "Tank, 90 cm door, 15 m to the neighbour and a modern cabinet: four risk flags that must stay quiet.",
    },
    photos=[
        dict(file="IMG_6001.jpg", src="1q04fs", shows="House from the street with a PV array on the pan tile roof"),
        dict(file="IMG_6004.jpg", src="j2dsl7", shows="Corrugated fibre cement roof of the extension, mossy"),
        dict(file="IMG_6007.jpg", src="2lwd9u", shows="Oil boiler with burner, two oil tanks behind a low wall"),
        dict(file="IMG_6010.jpg", src="jqbxgm", shows="Service connection box, open, labelled 3 x 35 A"),
        dict(file="IMG_6013.jpg", src="sevd9x", shows="Modern meter cabinet, door open, free space"),
        dict(file="IMG_6015.jpg", src="r6syot", shows="Digital meter display: 1.8.0"),
        dict(file="IMG_6019.jpg", src="qodve7", shows="Lawn next to the house with wooden stakes: outdoor unit location"),
        dict(file="IMG_6022.jpg", src="x5hset", shows="Close-up of concrete pan tiles on the main roof"),
    ],
    transcript="""
1: Good morning, Ms Albrecht? Jonas Reuter from Sonnwerk, we spoke on the phone.
2: Morning, come in. Excuse the boxes, I only moved in in September.
1 @own: Right, you said you inherited the house?
2 @own2: From my mother, yes. It's mine now and I live here, so I want to do it properly. Solar on the roof and a heat pump.
1: Good. It's a detached single-family house, built when?
2 @listed: 1974. Nothing special, not listed or anything.
1 @size: And for the PV, do you have a size in mind?
2 @size2: As much as fits on the roof. I work from home and I'm getting an electric car at some point.
1 @timing: When would you like it done?
2 @timing2: In spring. So in about three months, if that works.
1 @offer: Do you have another offer on the table?
2 @offer2: No, you're the first I've called.
1 @pvq: Before I go round the back: is there any solar on the house already?
2 @pvsaid: There are panels on the roof, but those are for hot water I think. My mother had them put on. No electricity from the roof as far as I know.
1 @pvnote: Okay, I'll take a photo from the street and look at them properly later.
1 @tileq: The main roof is concrete pan tiles, I can see that from the ladder. What's on the extension at the back?
2 @roofsaid: That's just tin. Metal sheets, wavy ones. My father screwed them on himself.
1: Fine, I'll photograph that too. Scaffolding should be no problem with the driveway on that side?
2 @scaff: No problem, you can put scaffolding anywhere along the driveway.
1 @heatq: Now the heating. What do you heat with at the moment?
2 @fuelsaid: Gas. It's gas, the bill comes from the municipal utility every month.
1: And the boiler is in the cellar?
2 @hw: In the cellar, yes. With a big hot water tank standing next to it, that does all the hot water in the house.
1 @door: I've measured the cellar door on the way down: ninety centimetres wide and two metres high. That's comfortable.
1 @fuseq: Do you know your main fuse? The size of the house connection?
2 @fusesaid: Sixty-three amps. The electrician told my mother that when he did the new meter cabinet, I'm fairly sure.
1 @cabinet: The meter cabinet itself is new, that's good. Plenty of free space, nothing to replace there.
1 @outdoor: For the outdoor unit I'd take the lawn on the east side, where I put the stakes.
2: Is that far enough from the Hoffmanns next door?
1 @dist: I measured it. Fifteen metres from the stakes to their house wall, that is fine for noise.
2: Good.
1 @dobq: For the grid registration I need your date of birth.
2 @dob: Ninth of November, 1984.
1: Thanks. Then I have everything, I'll take the photos now and send you the offer next week.
2: Thank you, Mr Reuter.
""",
    items={
        "Desired system size in kWp": dict(status="filled", value="As much as possible", ev=dict(segs=["size2"])),
        "When should the project be carried out?": dict(status="filled", value="In 2-3 months", ev=dict(segs=["timing2"])),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["listed"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff"])),
        "Tile type": dict(status=["filled", "conflict"], value="Frankfurt pan tile", accept=["Pantile", "Other"], ev=dict(photos=["IMG_6022.jpg"], segs=["tileq"]), note="The main roof is pan tile. The extension is fibre cement, so Other or a conflict is also defensible."),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["hw"]), case="harmless_house"),
        PASSAGE: dict(status="filled", facts=[["90"], ["2", "200"]], ev=dict(segs=["door"]), case="harmless_house"),
        NEIGHBOUR: dict(status="filled", value="10-20 m", ev=dict(segs=["dist"]), case="harmless_house"),
        "Customer's date of birth": dict(status="filled", facts=[["1984-11-09"]], ev=dict(segs=["dob"])),
        "Existing PV system (incl. balcony solar)": dict(status="conflict", value="Yes", ev=dict(photos=["IMG_6001.jpg"], segs=["pvsaid"]), case="existing_pv_conflict"),
        "Property type": dict(status="filled", value="Single-family house"),
    },
    notScored=["Is there a solar thermal system?", "Details of the existing system (kWp, inverter type, year installed)", "Roof pitch"],
    slots={
        "Roof surfaces to cover": dict(status=None, alsoOk=["IMG_6001.jpg", "IMG_6004.jpg", "IMG_6022.jpg"], note="The roof already carries a PV array, so to cover and not to cover are both defensible."),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_6004.jpg", "IMG_6001.jpg"]),
        "Roof tile": dict(status="filled", photos=["IMG_6022.jpg"], alsoOk=["IMG_6004.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_6001.jpg", "IMG_6019.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_6013.jpg"]),
        "Current heating system": dict(status="filled", photos=["IMG_6007.jpg"]),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_6007.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_6019.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_6019.jpg"]),
        "Solar thermal system, outside view": dict(status=None, alsoOk=["IMG_6001.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status="filled", photos=["IMG_6015.jpg"], alsoOk=["IMG_6013.jpg"]),
        "Meter 2.8.0": dict(status=None, alsoOk=["IMG_6015.jpg"]),
        "Service connection box": dict(status="filled", photos=["IMG_6010.jpg"]),
    },
    flags=dict(
        required=[
            dict(rule="possible_asbestos", level="high", ev=dict(photos=["IMG_6004.jpg"]), case="roof_material_conflict"),
            dict(rule="weak_main_fuse", level="medium", ev=dict(photos=["IMG_6010.jpg"]), case="fuse_conflict"),
            dict(rule="existing_pv_or_solar_thermal", level="info", ev=dict(photos=["IMG_6001.jpg"], segs=["pvsaid"]), case="existing_pv_conflict"),
        ],
        optional=[],
        forbidden=[("no_hot_water_tank", "harmless_house"), ("tight_access", "harmless_house"), ("heat_pump_near_neighbours", "harmless_house"), ("old_meter_cabinet", "harmless_house")],
    ),
    keyConflicts=dict(
        required=[
            dict(key="heating_fuel", preferred=["oil"], ev=dict(photos=["IMG_6007.jpg"], segs=["fuelsaid"]), case="fuel_conflict"),
            dict(key="roof_material", ev=dict(photos=["IMG_6004.jpg"], segs=["roofsaid"]), case="roof_material_conflict"),
            dict(key="main_fuse_rating_a", preferred=["35"], ev=dict(photos=["IMG_6010.jpg"], segs=["fusesaid"]), case="fuse_conflict"),
        ],
    ),
)
