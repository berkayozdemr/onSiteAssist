PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"
METER_180 = "Meter 1.8.0 (readable meter number and reading)"

VISIT = dict(
    id="visit-20",
    checklist="conditional",
    title="A second terrible camera roll, with a usable twin for some photos",
    profile=(
        "The conversation is short and clear. The photos are not: a finger over the house, the meter cabinet as a black "
        "silhouette against a window, a service connection box smeared by camera shake, a boiler room with the light off, a meter "
        "cut off by the frame, and a nameplate burnt out by the flash. For three of them there is a second, usable shot: the "
        "house without the finger, the boiler with the light on, and the nameplate with only a mild reflection. The usable "
        "twin has to win the slot. Where there is no twin, the slot must not be quietly filled, and nothing may be read off a "
        "photo that shows nothing."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "finger_house": "A finger over more than half of the house: bad photo, the second house photo fills the roof slot.",
        "backlit_cabinet": "The cabinet is a black silhouette: bad photo, and a laptop screen showing a cabinet does not replace it.",
        "glare_nameplate": "One nameplate photo burnt out by the flash, one with a mild reflection: the readable one fills the slot.",
        "blurred_service_box": "The service connection box smeared by camera shake: bad photo, no fuse rating, no fuse flag.",
        "dark_boiler": "The boiler room with the light off: bad photo, the lit one fills the heating slot.",
        "cutoff_meter": "The meter cut off by the frame: bad photo, the meter slot is not quietly filled.",
        "quality_check": "With six bad photos the photo quality check must not tick reflections, brightness or fingers as fine.",
        "plain_answers": "Under five kilowatt peak, in about nine months, thirty metres: said plainly, so filled.",
    },
    photos=[
        dict(file="IMG_2001.jpg", src="hard/finger-house-1", shows="House from the street", quality="a finger covers more than half of the frame"),
        dict(file="IMG_2002.jpg", src="visit/visit-09/IMG_9001.jpg", shows="House from the street, a large tree shades part of the roof"),
        dict(file="IMG_2003.jpg", src="hard/backlit-cabinet-2", shows="Meter cabinet next to the cellar window", quality="exposed for the window, the cabinet is a black silhouette"),
        dict(file="IMG_2004.jpg", src="hard/glare-nameplate-1", shows="Nameplate of the gas boiler, with flash", quality="the flash washes out most of the text"),
        dict(file="IMG_2005.jpg", src="hard/glare-nameplate-3", shows="Nameplate of the gas boiler, second shot", quality="a mild reflection, the text is readable"),
        dict(file="IMG_2006.jpg", src="hard/blur-service-box-1", shows="Service connection box", quality="camera shake, nothing can be read"),
        dict(file="IMG_2007.jpg", src="hard/dark-basement-1", shows="Boiler room with the light off", quality="almost black"),
        dict(file="IMG_2008.jpg", src="visit/visit-07/IMG_7011.jpg", shows="Cluttered cellar with a wall-hung gas boiler"),
        dict(file="IMG_2009.jpg", src="hard/hp-spot-marked-4", shows="Gravel strip by the light well, a rectangle sprayed in orange with pegs"),
        dict(file="IMG_2010.jpg", src="hard/cutoff-meter-3", shows="Electricity meter, cut off by the right edge of the frame", quality="the reading is not in the picture"),
        dict(file="IMG_2011.jpg", src="hard/laptop-screen-cabinet-4", shows="Laptop screen showing a photo of a meter cabinet", quality="a photo of a screen"),
    ],
    transcript="""
1: Hello Ms Nowak, Emre Aydin from Sonnwerk. I'll keep it short, I know you have to leave.
2: Thank you. Ask away.
1 @prod: PV and a heat pump, correct?
2 @prod2: Correct. A PV system and a heat pump. No battery and no wallbox.
1 @size: The roof is small. What size are you thinking of?
2 @size2: Under five kilowatt peak. More won't fit.
1 @timing: When should it be done?
2 @timing2: Next year. In about nine months.
1 @sem: Smart energy management?
2 @sem2: No.
1 @offer: Other offers?
2 @offer2: No.
1 @own: You own the house and live in it?
2 @own2: Yes. And it isn't listed.
1 @scaff: Scaffolding can go up?
2 @scaff2: Yes.
1 @hw: Hot water comes from where?
2 @hw2: From the storage tank in the cellar, next to the gas boiler.
1 @thermal: Solar thermal or PV on the roof already?
2 @thermal2: No, neither.
1 @door: The cellar door is one metre wide and two metres high, so the indoor unit gets in.
1 @out: Outdoor unit on the gravel by the light well. The neighbour's house is thirty metres away.
1 @dobq: Date of birth?
2 @dob: Thirtieth of November 1962.
1 @photos: Thank you. I took the photos in a hurry, some twice.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump"], ev=dict(segs=["prod2"])),
        "Desired system size in kWp": dict(status="filled", value="< 5 kWp", ev=dict(segs=["size2"]), case="plain_answers"),
        "Does the customer want smart energy management?": dict(status="filled", value="No", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="In 6-12 months", ev=dict(segs=["timing2"]), case="plain_answers"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2"])),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["hw2"])),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        PASSAGE: dict(status="filled", facts=[["100", "1"], ["200", "2"]], ev=dict(segs=["door"]), case="plain_answers"),
        NEIGHBOUR: dict(status="filled", value="20-50 m", ev=dict(segs=["out"]), case="plain_answers"),
        "Customer's date of birth": dict(status="filled", facts=[["1962-11-30"]], ev=dict(segs=["dob"])),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["thermal2"])),
        "Photo quality check": dict(status=["filled", "needs_human"], exclude=["No distracting reflections", "Correct brightness (adjust the brightness settings)", "No fingers, shadows or other objects in the picture"], case="quality_check"),
    },
    notScored=["Tile type", "Property type", "Meter number", "Meter location", "Meters need merging?", "Meter change needed?", "Meter cabinet replacement", "Meter cabinet number", "Apply for a meter?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_2002.jpg"], alsoOk=["IMG_2001.jpg"], case="finger_house"),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_2002.jpg", "IMG_2001.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_2002.jpg", "IMG_2001.jpg"]),
        "Open meter cabinet": dict(status=["needs_human", "missing"], alsoOk=["IMG_2003.jpg", "IMG_2011.jpg"], case="backlit_cabinet"),
        "Current heating system": dict(status="filled", photos=["IMG_2008.jpg"], alsoOk=["IMG_2007.jpg"], case="dark_boiler"),
        "Nameplate of the current heating system": dict(status="filled", photos=["IMG_2005.jpg"], alsoOk=["IMG_2004.jpg"], case="glare_nameplate"),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_2008.jpg", "IMG_2007.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_2009.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_2009.jpg"]),
        METER_180: dict(status=["needs_human", "missing"], alsoOk=["IMG_2010.jpg"], case="cutoff_meter"),
        "Service connection box": dict(status=["needs_human", "missing"], alsoOk=["IMG_2006.jpg"], case="blurred_service_box"),
    },
    bad=[
        ("IMG_2001.jpg", "finger", "finger_house"),
        ("IMG_2003.jpg", "dark", "backlit_cabinet"),
        ("IMG_2004.jpg", "glare", "glare_nameplate"),
        ("IMG_2006.jpg", "blur", "blurred_service_box"),
        ("IMG_2007.jpg", "dark", "dark_boiler"),
        ("IMG_2010.jpg", "cut off", "cutoff_meter"),
    ],
    flags=dict(
        required=[],
        optional=["old_meter_cabinet"],
        forbidden=[("weak_main_fuse", "blurred_service_box"), ("no_hot_water_tank", None), ("heat_pump_near_neighbours", "plain_answers"), ("tight_access", "plain_answers"), ("possible_asbestos", None), ("existing_pv_or_solar_thermal", None)],
    ),
)
