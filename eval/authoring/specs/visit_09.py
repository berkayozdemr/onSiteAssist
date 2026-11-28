NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-09",
    checklist="conditional",
    title="A bad photo roll: every kind of unusable, wrong, duplicate and irrelevant photo",
    profile=(
        "An ordinary house and a short, clear conversation. The trouble is all in the camera roll of a consultant in a hurry: "
        "the meter cabinet is blurred by camera shake, the boiler photo is almost black, the service connection box is burnt out "
        "by the flash, a fingertip covers a third of the roof tile photo, a rag hides half the nameplate. A washing machine label "
        "was photographed instead of the boiler nameplate, and a laptop screen showing a web shop instead of the real meter cabinet. "
        "The meter was photographed twice. A cat, a bakery receipt and a weather screenshot came along from the phone. "
        "Nothing unusable may be trusted, nothing irrelevant may be sorted, and what the conversation says must still be filled."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    unsortedCase="nothing_to_sort",
    cases={
        "blurred_cabinet": "The only meter cabinet photo is blurred by camera shake: unusable, the slot needs a human or stays empty.",
        "dark_boiler": "The only boiler photo is almost black: unusable.",
        "glare_service_box": "Flash glare burns out the service connection box: unusable, no fuse rating may be read from it.",
        "finger_roof_tile": "A fingertip covers a third of the roof tile photo: it has to be noticed as a bad photo.",
        "hidden_nameplate": "A rag covers half the nameplate: unusable, no model or year may be read from it.",
        "duplicate_meter": "The same meter photographed twice: either copy in the slot is right.",
        "nothing_to_sort": "A cat, a receipt, a weather screenshot, a washing machine label and a web shop on a laptop screen must stay out of every slot.",
        "talk_still_counts": "Whatever the photos look like, the answers given in the conversation are filled.",
    },
    photos=[
        dict(file="IMG_9001.jpg", src="2ev91n", shows="House from the street, a large tree shades part of the roof"),
        dict(file="IMG_9002.jpg", src="hsizg1", fx="blur", shows="Meter cabinet, taken while moving", quality="camera shake, nothing can be made out"),
        dict(file="IMG_9003.jpg", src="lzqddu", fx="dark", shows="Boiler in the cellar with the light off", quality="almost black"),
        dict(file="IMG_9004.jpg", src="generated/service-box-glare", fx="glare", shows="Service connection box with the flash on", quality="flash glare burns out the fuses and the label"),
        dict(file="IMG_9005.jpg", src="generated/finger-roof-tile", shows="Beaver tail roof from the skylight", quality="a fingertip covers the left third"),
        dict(file="IMG_9006.jpg", src="generated/nameplate-partly-hidden", shows="Nameplate of the gas boiler", quality="a rag covers the right half: type, year and power are hidden"),
        dict(file="IMG_9007.jpg", src="generated/wrong-object-washing-machine", shows="Rating label of a washing machine", quality="sharp, but the wrong appliance"),
        dict(file="IMG_9008.jpg", src="r6syot", shows="Digital meter display: 1.8.0"),
        dict(file="IMG_9009.jpg", src="r6syot", fx="dup", shows="The same meter display again, second shot", quality="ok, duplicate of IMG_9008"),
        dict(file="IMG_9010.jpg", src="generated/irrelevant-cat", shows="A cat asleep on a sofa", quality="sharp, irrelevant"),
        dict(file="IMG_9011.jpg", src="generated/irrelevant-receipt", shows="A bakery receipt on a van seat", quality="sharp, irrelevant"),
        dict(file="IMG_9012.jpg", src="generated/irrelevant-screenshot", shows="Screenshot of a weather app", quality="not a photo of the house"),
        dict(file="IMG_9013.jpg", src="generated/meter-cabinet-photo-of-screen", shows="Laptop screen with a web shop page for a new meter cabinet", quality="shows a meter cabinet, but not the one in this house"),
        dict(file="IMG_9016.jpg", src="5cq8xi", shows="Lawn along the house wall, neighbour house in the distance"),
    ],
    transcript="""
1: Hello Ms Okafor, Sven Maurer, Sonnwerk. Sorry I'm late, and I have to be quick today.
2: No problem. What do you need from me?
1 @prod: You want PV and a heat pump, that's what I have in my notes?
2 @prod2: Yes. A PV system and a heat pump. Nothing else, no battery, no wallbox.
1 @size: Size of the PV?
2 @size2: About six kilowatt peak, the roof isn't that big and the tree is in the way.
1 @timing: When should it happen?
2 @timing2: As soon as possible.
1 @offer: Other offers?
2 @offer2: No, none.
1 @own: You're the owner and you live here? Single-family house?
2 @own2: Yes to all of it. I own it and I live here, it's a single-family house.
1 @listed: Listed building?
2 @listed2: No.
1 @hw: Hot water?
2 @hw2: There's a storage tank under the boiler, that does the hot water.
1 @thermal: Solar thermal or PV on the roof already?
2 @thermal2: Neither. No solar thermal and no PV.
1 @scaff: Scaffolding can go up all round, I saw that. And the roof is beaver tail tiles.
2 @scaff2: Yes, scaffolding is no problem.
1 @out: The outdoor unit goes on the lawn. To the neighbour's house it's about thirty metres, I paced it.
1 @dobq: Date of birth for the registration?
2 @dob: Twenty-first of July, 1990.
1 @photos: Thanks. I took the photos on the way in, half of them with one hand, I hope they're usable. I have to run.
2: Goodbye!
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"]), case="talk_still_counts"),
        "Desired system size in kWp": dict(status="filled", value="5-7 kWp", ev=dict(segs=["size2"]), case="talk_still_counts"),
        "When should the project be carried out?": dict(status="filled", value="As soon as possible", ev=dict(segs=["timing2"])),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["listed2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2", "scaff"])),
        "Tile type": dict(status=["filled", "needs_human"], value="Beaver tail", ev=dict(segs=["scaff"], photos=["IMG_9005.jpg"]), case="talk_still_counts"),
        "How is hot water supplied?": dict(status=["filled", "needs_human"], value=["Hot water storage tank"], ev=dict(segs=["hw2"]), case="talk_still_counts"),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        NEIGHBOUR: dict(status="filled", value="20-50 m", ev=dict(segs=["out"])),
        "Customer's date of birth": dict(status="filled", facts=[["1990-07-21"]], ev=dict(segs=["dob"]), case="talk_still_counts"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        "Property type": dict(status="filled", value="Single-family house", ev=dict(segs=["own2"])),
        "Photo quality check": dict(status=["filled", "needs_human"], exclude=["No distracting reflections", "Correct brightness (adjust the brightness settings)", "No fingers, shadows or other objects in the picture"], case="finger_roof_tile"),
    },
    notScored=["Roof pitch", "Does the customer want smart energy management?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_9001.jpg"], alsoOk=["IMG_9005.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_9001.jpg", "IMG_9005.jpg"]),
        "Roof tile": dict(status=["needs_human", "missing"], alsoOk=["IMG_9005.jpg"], case="finger_roof_tile"),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_9001.jpg", "IMG_9016.jpg"]),
        "Open meter cabinet": dict(status=["needs_human", "missing"], alsoOk=["IMG_9002.jpg"], case="blurred_cabinet"),
        "Current heating system": dict(status=["needs_human", "missing"], alsoOk=["IMG_9003.jpg"], case="dark_boiler"),
        "Nameplate of the current heating system": dict(status=["needs_human", "missing"], alsoOk=["IMG_9006.jpg"], case="hidden_nameplate"),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_9003.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_9016.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_9016.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status="filled", anyOf=["IMG_9008.jpg", "IMG_9009.jpg"], case="duplicate_meter"),
        "Service connection box": dict(status=["needs_human", "missing"], alsoOk=["IMG_9004.jpg"], case="glare_service_box"),
    },
    unsorted=["IMG_9007.jpg", "IMG_9010.jpg", "IMG_9011.jpg", "IMG_9012.jpg", "IMG_9013.jpg"],
    bad=[
        ("IMG_9002.jpg", "blur", "blurred_cabinet"),
        ("IMG_9003.jpg", "dark", "dark_boiler"),
        ("IMG_9004.jpg", "glare", "glare_service_box"),
        ("IMG_9005.jpg", "finger", "finger_roof_tile"),
        ("IMG_9006.jpg", "partly_hidden", "hidden_nameplate"),
    ],
    flags=dict(required=[], optional=["old_meter_cabinet", "weak_main_fuse"], forbidden=[("no_hot_water_tank", "talk_still_counts"), ("heat_pump_near_neighbours", None), ("existing_pv_or_solar_thermal", None)]),
)
