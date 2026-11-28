PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-13",
    checklist="conditional",
    title="Five voices at once: a couple who disagree, a neighbour, a child and an electrician on the phone",
    profile=(
        "The visit happens in the front garden. The neighbour leans over the fence and talks about his own house: his roof is "
        "Eternit, he has ten kWp of PV, he only has instantaneous water heaters. None of that is about this house, so no asbestos "
        "flag, no existing PV, no missing hot water tank. The couple disagree about the timing (settled: after August) and about "
        "the PV size (not settled). The electrician is on speakerphone and gives the main fuse, which the photo confirms. The "
        "son asks for the Wi-Fi password and his birthday is mentioned right before the real date of birth. Two lines of the "
        "transcript carry the wrong speaker label, as happens with automatic speaker detection."
    ),
    speakers={
        "Speaker 1": "consultant",
        "Speaker 2": "homeowner",
        "Speaker 3": "wife of the homeowner",
        "Speaker 4": "neighbour, talks about his own house",
        "Speaker 5": "electrician on speakerphone",
        "Speaker 6": "son of the homeowners",
    },
    hiddenCase=None,
    cases={
        "neighbours_roof": "The neighbour's roof is Eternit, this roof is not: no asbestos flag and no roof material conflict.",
        "neighbours_pv": "The neighbour has ten kWp of PV, this house has none: existing PV is No and the info flag stays quiet for PV.",
        "neighbours_hot_water": "The neighbour has instantaneous heaters, this house has a tank: storage tank, no hot water flag.",
        "electrician_on_phone": "The electrician says three times 63 amps on speakerphone and the photo shows it: no weak main fuse flag, no fuse conflict.",
        "timing_settled": "He says as soon as possible, she says after August, he gives in: about half a year.",
        "size_not_settled": "He wants ten kWp at most, she wants the roof full, the consultant will offer both: conflict or human check.",
        "sons_birthday": "The son's birthday is mentioned just before the contract holder's date of birth: only the second one is the answer.",
        "existing_wallbox": "A wallbox already hangs in the garage and no new one is wanted: info flag, and its photo is not sorted anywhere.",
        "offer_disputed": "He says they have no other offer, she says they do and it is in the e-mail: Yes.",
    },
    unsortedCase="existing_wallbox",
    photos=[
        dict(file="IMG_1301.jpg", src="lvx4om", shows="House from the street, tiled roof with skylights"),
        dict(file="IMG_1304.jpg", src="generated/service-box-63a", shows="Service connection box, open, three 63 A fuses, label 3 x 63 A"),
        dict(file="IMG_1307.jpg", src="qej4l7", shows="Modern meter cabinet, door open"),
        dict(file="IMG_1310.jpg", src="lqvh9l", shows="Garage with an existing wallbox on the wall"),
        dict(file="IMG_1313.jpg", src="xue694", shows="Wall-hung gas boiler with a separate hot water tank"),
        dict(file="IMG_1316.jpg", src="5cq8xi", shows="Lawn along the house wall, neighbour house in the distance"),
    ],
    transcript="""
1: Mr Demir? Hello, Clara Wendt from Sonnwerk.
2: Hello, hello. We're out front, the dog doesn't like visitors. Aylin, she's here!
3: Coming! Emre, hold the dog, please.
1 @prod: No rush. So you're interested in PV and a heat pump, right?
2 @prod2: PV and a heat pump, yes. The wallbox we already have, it's in the garage, since 2023.
4 @n1: Morning! Is that the solar lady? You should see mine, I've had ten kilowatt peak on my roof since 2019. Best thing I ever did.
1 @n1b: Good morning. That's nice. I'm here for the Demirs' house though.
2 @pv: We don't have any solar yet. Nothing on our roof.
1 @sizeq: How big do you want your system?
2 @size1: Ten kilowatt peak at most. I don't want to feed the grid for free.
3 @size2: No, Kemal. Fill the roof. With the heat pump and the car we'll need all of it.
2 @size3: Ten is plenty.
3 @size4: It is not.
1 @sizenote: I'll calculate both variants, ten kWp and the full roof, and you decide with the numbers in front of you.
6: Mum, what's the Wi-Fi password?
3: On the fridge, Emre. Not now.
1 @timingq: When should the project happen?
2 @time1: As soon as possible.
3 @time2: No. We're away the whole of August. After the holidays, so in about half a year.
2 @time3: Fine. After August, whatever she says.
4 @n2: You'll have to be careful with the roof, mind. Mine is still Eternit, the old asbestos sheets. Cost me a fortune just to get a quote.
1 @roof: Yours, Mr Kowalski. This roof here is clay pantiles, I can see that from the street. No asbestos here.
4 @n3: Just saying.
1 @offer: Have you had any other offers?
2 @offer1: No.
3 @offer2: Yes we have, Kemal. From Solarfuchs. It's in your e-mail since Tuesday.
2 @offer3: Oh. That one. Yes, then we have one.
1 @hwq: How is your hot water made?
3 @hw: There's a hot water tank in the cellar, next to the gas boiler.
4 @n4: I've only got those instantaneous heaters at mine. No tank at all. Takes ages in the morning.
2: Nobody asked, Jurek.
1 @fuseq: Do you know your main fuse?
2 @fusecall: No idea. Wait, I'll call our electrician, he did the wallbox. I'll put him on speaker.
5 @fuse: Hello? Yes, the Demirs' house. The main fuse is three times sixty-three amps. I upgraded it in 2023 for the wallbox.
1 @fusenote: Three times sixty-three, thank you. That's what the label in the box says too.
5: No problem. Bye.
2 @mis1: The outdoor unit I'd put on the lawn at the side. To the next house it's twenty-two metres, I measured it with the laser.
4 @n5: You're not putting that thing under my bedroom window, are you?
1 @dist: It's twenty-two metres to your house, Mr Kowalski. That's well within the limits.
1 @own: You own the house and live here, and it isn't listed?
3 @own2: We own it, we live here, and no, it's not listed.
1 @scaff: Scaffolding can go up on the street side and in the garden?
2 @scaff2: Yes, no problem with scaffolding.
1 @door: The cellar door I measured on the way in: 88 centimetres wide, 1 metre 98 high.
6 @bday: Dad, can I have a new phone for my birthday? It's on the third of May.
2: We'll talk about that later, Emre.
1 @dobq: Speaking of birthdays. I need the date of birth of the contract holder.
2 @dob: That's me. Twenty-second of October, 1980.
3 @mis2: Twenty-second of October 1980, and the contract runs on Mr Demir. Good.
1: Then I'll take my photos in the cellar and the garage.
4: Good luck!
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"]), case="existing_wallbox"),
        "Desired system size in kWp": dict(status=["conflict", "needs_human"], ev=dict(segs=["size1", "size2", "sizenote"]), case="size_not_settled"),
        "When should the project be carried out?": dict(status="filled", value="In 6-12 months", accept=["In 4-6 months"], ev=dict(segs=["time2", "time3"]), case="timing_settled"),
        "Competing offer received?": dict(status="filled", value="Yes", ev=dict(segs=["offer2", "offer3"]), case="offer_disputed"),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2"])),
        "Tile type": dict(status="filled", value="Pantile", accept=["Frankfurt pan tile"], ev=dict(segs=["roof"]), case="neighbours_roof"),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["hw"], photos=["IMG_1313.jpg"]), case="neighbours_hot_water"),
        PASSAGE: dict(status="filled", facts=[["88"], ["1.98", "198"]], ev=dict(segs=["door"])),
        NEIGHBOUR: dict(status="filled", value="20-50 m", ev=dict(segs=["mis1", "dist"])),
        "Customer's date of birth": dict(status="filled", facts=[["1980-10-22"]], ev=dict(segs=["dob", "mis2"]), case="sons_birthday"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["pv"]), case="neighbours_pv"),
    },
    notScored=["Property type", "Roof pitch", "Does the customer want smart energy management?", "Is there a solar thermal system?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1301.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1301.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1301.jpg", "IMG_1316.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1307.jpg"]),
        "Current heating system": dict(status="filled", photos=["IMG_1313.jpg"]),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_1313.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_1316.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_1316.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_1307.jpg"]),
        "Service connection box": dict(status="filled", photos=["IMG_1304.jpg"], case="electrician_on_phone"),
    },
    unsorted=["IMG_1310.jpg"],
    flags=dict(
        required=[dict(rule="existing_wallbox", level="info", ev=dict(photos=["IMG_1310.jpg"], segs=["prod2"]), case="existing_wallbox")],
        optional=["old_meter_cabinet"],
        forbidden=[
            ("possible_asbestos", "neighbours_roof"),
            ("existing_pv_or_solar_thermal", "neighbours_pv"),
            ("no_hot_water_tank", "neighbours_hot_water"),
            ("weak_main_fuse", "electrician_on_phone"),
            ("heat_pump_near_neighbours", None),
            ("tight_access", None),
        ],
    ),
    keyConflicts=dict(required=[], forbidden=[("roof_material", "neighbours_roof"), ("main_fuse_rating_a", "electrician_on_phone"), ("hot_water_supply", "neighbours_hot_water")]),
)
