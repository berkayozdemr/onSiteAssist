PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-08",
    checklist="conditional",
    title="Changed minds: seven decisions that are taken back or corrected during the visit",
    profile=(
        "A couple who decide while they talk. The PV size goes from ten kWp to as much as possible. The heat pump is wanted, "
        "dropped and wanted again. The battery is wanted and then left out. A wallbox is ruled out at the start and added at the "
        "very end. The consultant corrects his own door measurement from 82 to 78 cm. The timeline moves from two or three months "
        "to autumn. The date of birth is replaced by the partner's, because the contract will be in her name. The last word wins "
        "every time, and the show/hide rules must follow the final answers: battery segment hidden, wallbox segment and heat pump "
        "blocks shown."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner", "Speaker 3": "partner of the homeowner"},
    hiddenCase="rules_follow_final_answers",
    hiddenCases={"Where should the battery be installed?": "battery_retracted", "Desired battery capacity (kWh)": "battery_retracted"},
    cases={
        "size_changed": "Ten kWp at first, later as much as the roof takes: the later answer wins.",
        "heat_pump_flip_flop": "Heat pump wanted, dropped, then wanted again: it is ticked and both heat pump blocks show.",
        "battery_retracted": "Battery wanted at first, then left out: not ticked, the battery segment is hidden.",
        "wallbox_added_late": "No wallbox at the start, added in the last minutes: ticked, the wallbox segment shows and is filled.",
        "measurement_corrected": "Door width read as 82 cm, corrected to 78 cm: 78 is the answer and the tight access flag fires.",
        "timeline_retracted": "Two to three months becomes autumn, eight or nine months away.",
        "dob_replaced": "His date of birth is given first, then replaced by hers because she will hold the contract.",
        "rules_follow_final_answers": "Battery items hidden, existing-PV details, feed-in meter slot and solar thermal photos hidden, cable route shown.",
    },
    photos=[
        dict(file="IMG_8003.jpg", src="lvx4om", shows="House from the street, tiled roof with skylights"),
        dict(file="IMG_8006.jpg", src="generated/carport-wall", fx="screen", shows="Open wooden carport with a free house wall and one outdoor socket"),
        dict(file="IMG_8009.jpg", src="xue694", shows="Wall-hung gas boiler with a separate hot water tank"),
        dict(file="IMG_8012.jpg", src="3pcwxa", shows="Tiled cellar room with pipes: place for the indoor unit"),
        dict(file="IMG_8015.jpg", src="qej4l7", shows="Modern meter cabinet, door open"),
        dict(file="IMG_8018.jpg", src="5cq8xi", shows="Lawn along the house wall, neighbour house in the distance"),
        dict(file="IMG_8021.jpg", src="ud0zlw", shows="Close-up of concrete pan tiles from the ladder"),
    ],
    transcript="""
1: Good afternoon, Mr and Mrs Hartwig. Tobias Brandl, Sonnwerk.
2: Afternoon. Come through to the kitchen.
1 @want: So what are we planning today?
2 @want2: PV on the roof, a battery in the cellar, and a heat pump instead of the gas boiler. No wallbox, we both drive diesel.
1 @size: How big do you want the PV?
2 @size1: Ten kilowatt peak. That's what my colleague has and he's happy with it.
1 @timing: And when?
2 @timing1: Soon. In two or three months would be good.
1 @offer: Any other offers?
3 @offer2: Yes, one, from a firm in town. We'd like to compare.
1: Sure. You own the house and live in it, it's a single-family house, not listed?
2 @own: All correct. We own it, we live here, detached house, no heritage protection.
1 @sem: Do you want smart energy management?
3 @sem2: No. No gadgets, please. It should just run.
1 @pvex: Any existing PV, a balcony panel, solar thermal?
2 @pvex2: None of that. No PV, no solar thermal.
1 @hw: And hot water comes from the tank next to the boiler, I saw that downstairs.
2 @hw2: Right, the hot water tank in the cellar. Three hundred litres.
3 @hpdrop: Can I say something? I've looked at the heat pump prices again. It's too much money at once. Let's leave the heat pump out.
2 @hpdrop2: Hm. Okay. Then forget the heat pump, only PV and battery.
1 @subsidy: I'll note that. Just so you know, there's a subsidy of up to half the cost if the gas boiler goes, and your boiler is twenty-two years old.
3 @hpback: Half? That changes it. Then put the heat pump back in.
2 @hpback2: Agreed. Heat pump is back in.
1 @door1: Good. Then I need the way to the cellar. The cellar door is 82 centimetres wide.
1 @door2: Sorry, I read the tape wrong. It's 78 centimetres wide, not 82. And one metre ninety high.
2: Is that a problem?
1 @doornote: Under eighty it gets tight for the indoor unit, our planner has to look at that.
1 @roof: The roof: Frankfurt pan tiles, concrete, in good shape. Scaffolding is no problem on the street side and in the garden.
2 @scaff: Yes, scaffolding can go up anywhere.
3 @sizechange: About the size again. If the heat pump comes, ten is not enough, is it? Then make it as much as the roof takes.
1 @sizenote: Then I plan the roof full, as much as possible.
2 @batdrop: Then I'd rather save on the battery. Leave the battery out, we can retrofit one later.
1 @batnote: Okay: no battery for now, prepared for a retrofit.
3 @timechange: And not in two months, Martin. The kitchen is being redone until summer. Autumn at the earliest, so in eight or nine months.
2 @timechange2: Fine. Autumn.
1 @out: The outdoor unit goes on the lawn by the house wall. The next house is twenty-five metres away, I measured from the wall.
1 @dobq: For the grid operator I need the date of birth of the contract holder.
2 @dob1: Fifth of June, 1969.
3 @dob2: The electricity contract is in my name, Martin. Take mine: third of February, 1972.
1 @dobnote: So the contract holder is Mrs Hartwig, third of February 1972.
2 @wb: One more thing. I get a new company car in March and it will be electric. So we do need a wallbox after all.
1 @wbq: Good that you say it. Where should the wallbox go?
2 @wbloc: In the carport, on the house wall.
1 @wbpower: There is only a normal socket in the carport, that's not a supply for a wallbox. So no power supply there yet.
1 @wbroute: The cable would run from the meter cabinet in the cellar through the outside wall into the carport, about twelve metres.
2: Fine.
1: Then to sum up: PV as much as possible, heat pump, wallbox in the carport, no battery, in autumn.
3: Exactly.
""",
    items={
        "Which products is the customer interested in?": dict(status="filled", value=["PV system", "Heat pump", "Wallbox"], ev=dict(segs=["hpback", "batdrop", "wb"]), case="heat_pump_flip_flop"),
        "Desired system size in kWp": dict(status="filled", value="As much as possible", ev=dict(segs=["sizechange", "sizenote"]), case="size_changed"),
        "Does the customer want smart energy management?": dict(status="filled", value="No", ev=dict(segs=["sem2"])),
        "When should the project be carried out?": dict(status="filled", value="In 6-12 months", ev=dict(segs=["timechange"]), case="timeline_retracted"),
        "Competing offer received?": dict(status="filled", value="Yes", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["own"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff", "roof"])),
        "Tile type": dict(status="filled", value="Frankfurt pan tile", accept=["Pantile"], ev=dict(segs=["roof"], photos=["IMG_8021.jpg"])),
        "Where should the wallbox be installed?": dict(status="filled", value="Carport", ev=dict(segs=["wbloc"]), case="wallbox_added_late"),
        "Is there already a power supply at the wallbox location?": dict(status="filled", value="No", ev=dict(segs=["wbpower"]), case="wallbox_added_late"),
        "Planned cable route to the wallbox": dict(status="filled", facts=[["12"], ["cellar", "basement", "meter cabinet"]], ev=dict(segs=["wbroute"]), case="wallbox_added_late"),
        "How is hot water supplied?": dict(status="filled", value=["Hot water storage tank"], ev=dict(segs=["hw2", "hw"], photos=["IMG_8009.jpg"]), case="heat_pump_flip_flop"),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["pvex2"])),
        PASSAGE: dict(status="filled", facts=[["78"], ["1.9", "190"]], ev=dict(segs=["door2"]), case="measurement_corrected"),
        NEIGHBOUR: dict(status="filled", value="20-50 m", ev=dict(segs=["out"])),
        "Customer's date of birth": dict(status="filled", facts=[["1972-02-03"]], ev=dict(segs=["dob2", "dobnote"]), case="dob_replaced"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["pvex2"])),
        "Property type": dict(status="filled", value="Single-family house", ev=dict(segs=["own"])),
    },
    notScored=["Roof pitch"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_8003.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_8003.jpg"]),
        "Roof tile": dict(status="filled", photos=["IMG_8021.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_8003.jpg", "IMG_8018.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_8015.jpg"]),
        "Wallbox location": dict(status="filled", photos=["IMG_8006.jpg"], case="wallbox_added_late"),
        "Current heating system": dict(status="filled", photos=["IMG_8009.jpg"], case="heat_pump_flip_flop"),
        "Location of the heat pump indoor unit": dict(status="filled", photos=["IMG_8012.jpg"], alsoOk=["IMG_8009.jpg"]),
        "Wall penetration, inside": dict(status=None, alsoOk=["IMG_8012.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_8018.jpg"]),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_8018.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_8015.jpg"]),
    },
    flags=dict(
        required=[dict(rule="tight_access", level="medium", ev=dict(segs=["door2", "doornote"]), case="measurement_corrected")],
        optional=["old_meter_cabinet"],
        forbidden=[("no_hot_water_tank", "heat_pump_flip_flop"), ("heat_pump_near_neighbours", None), ("existing_pv_or_solar_thermal", None)],
    ),
)
