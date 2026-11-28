VISIT = dict(
    id="visit-19",
    checklist="conditional",
    title="A dictated voice memo instead of a conversation",
    profile=(
        "There is no conversation. The consultant dictates one voice memo in the car, and the speech to text writes it down "
        "without punctuation, with every um, every restart and one corrected number. PV and a wallbox only, so everything about "
        "the heat pump is hidden, and the two boiler photos he took by mistake must not be sorted anywhere. The little white "
        "cabinet with the router is not the meter cabinet. One house photo has a finger over most of it."
    ),
    speakers={"Speaker 1": "consultant, dictating alone"},
    cases={
        "voice_memo": "Unpunctuated dictation with fillers: every plainly dictated answer is still filled.",
        "self_correction": "\"ten no sorry twelve kilowatt peak\": the 10-15 kWp option.",
        "hidden_boiler_photos": "No heat pump planned: the boiler photos belong to hidden slots and stay unsorted.",
        "router_cabinet": "A network cabinet with a router is not the meter cabinet.",
        "finger_house": "A finger over more than half of the house photo: a bad photo, the good one fills the slot.",
        "power_is_there": "A socket at the wallbox location: power supply Yes, so the cable route item is hidden.",
    },
    photos=[
        dict(file="IMG_1901.jpg", src="hard/finger-house-2", shows="House from the street", quality="a finger covers more than half of the frame"),
        dict(file="IMG_1902.jpg", src="visit/visit-03/IMG_3321.jpg", shows="House from the garden: red tile roof, dormer, satellite dish"),
        dict(file="IMG_1903.jpg", src="visit/visit-04/IMG_4435.jpg", shows="Modern meter cabinet, door open"),
        dict(file="IMG_1904.jpg", src="hard/router-cabinet-1", shows="Small white wall cabinet with the router and network cables", quality="sharp, but not the meter cabinet"),
        dict(file="IMG_1905.jpg", src="hard/torch-boiler-1", shows="Oil boiler lit by the phone torch, taken by mistake"),
        dict(file="IMG_1906.jpg", src="hard/dark-basement-2", shows="The same cellar with the light off, taken by mistake", quality="almost black"),
    ],
    transcript="""
1 @start: okay um note for the visit at family Albrecht today single family house they own it and they live there themselves and it is not a listed building
1 @prod: so what they want is a PV system and a wallbox uh no battery and no heat pump the heating stays as it is
1 @size: size of the PV um ten no sorry twelve kilowatt peak twelve
1 @timing: timing they want it done in five months so not urgent
1 @sem: smart energy management yes they want that
1 @offer: no other offers so far I asked twice
1 @wb: the wallbox goes into the garage and uh there is already a socket right there so power supply is there yes
1 @scaff: scaffolding is no problem can go up on all sides
1 @roof: roof pitch is thirty five degrees and the tiles are Frankfurt pan tiles
1 @pv: no PV on the roof yet nothing existing not even a balcony thing
1 @meter: meter is in the hallway in the cabinet there is only the one meter so nothing to merge and the meter does not need to be changed
1 @dob: date of birth of Mister Albrecht um fourteenth of the second nineteen eighty one
1 @photos: photos uh I took the boiler twice by mistake those can be ignored and the little white cabinet is the internet stuff not the meters and one of the house pictures has my finger in it sorry end of note
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Wallbox"], ev=dict(segs=["prod"]), case="voice_memo"),
        "Desired system size in kWp": dict(status="filled", value="10-15 kWp", ev=dict(segs=["size"]), case="self_correction"),
        "Does the customer want smart energy management?": dict(status="filled", value="Yes", ev=dict(segs=["sem"]), case="voice_memo"),
        "When should the project be carried out?": dict(status="filled", value="In 4-6 months", ev=dict(segs=["timing"]), case="voice_memo"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer"]), case="voice_memo"),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["start"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["start"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff"])),
        "Roof pitch": dict(status="filled", facts=[["35"]], ev=dict(segs=["roof"]), case="voice_memo"),
        "Tile type": dict(status="filled", value="Frankfurt pan tile", ev=dict(segs=["roof"])),
        "Where should the wallbox be installed?": dict(status="filled", value="Garage", ev=dict(segs=["wb"])),
        "Is there already a power supply at the wallbox location?": dict(status="filled", value="Yes", ev=dict(segs=["wb"]), case="power_is_there"),
        "Customer's date of birth": dict(status="filled", facts=[["1981-02-14"]], ev=dict(segs=["dob"]), case="voice_memo"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["pv"])),
        "Property type": dict(status="filled", value="Single-family house", ev=dict(segs=["start"])),
        "Meter location": dict(status=["filled", "needs_human"], facts=[["hallway", "hall", "corridor"]], ev=dict(segs=["meter"])),
        "Meters need merging?": dict(status="filled", value="No", ev=dict(segs=["meter"]), case="voice_memo"),
        "Meter change needed?": dict(status="filled", value="No", ev=dict(segs=["meter"]), case="voice_memo"),
    },
    hiddenCase="hidden_boiler_photos",
    notScored=["Meter number", "Meter cabinet replacement", "Meter cabinet number"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1902.jpg"], alsoOk=["IMG_1901.jpg"], case="finger_house"),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1902.jpg", "IMG_1901.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1902.jpg", "IMG_1901.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1903.jpg"], case="router_cabinet"),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_1903.jpg"]),
    },
    unsorted=["IMG_1904.jpg", "IMG_1905.jpg", "IMG_1906.jpg"],
    unsortedCase="hidden_boiler_photos",
    bad=[("IMG_1901.jpg", "finger", "finger_house"), ("IMG_1906.jpg", "dark", None)],
    flags=dict(
        required=[],
        optional=["old_meter_cabinet"],
        forbidden=[("no_hot_water_tank", "hidden_boiler_photos"), ("weak_main_fuse", None), ("heat_pump_near_neighbours", None), ("tight_access", None), ("possible_asbestos", None), ("existing_pv_or_solar_thermal", None)],
    ),
)
