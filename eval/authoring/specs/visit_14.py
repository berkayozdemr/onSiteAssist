PASSAGE = "What are the dimensions of the narrowest and lowest passage on the way to the room where the new heat pump's indoor unit will stand?"
NEIGHBOUR = "How far is the heat pump's location from neighbouring buildings?"

VISIT = dict(
    id="visit-14",
    checklist="example",
    language="de",
    title="Auf Deutsch: a whole visit in German, with numbers as German words",
    profile=(
        "Reonic's installers work in Germany, so this visit is held in German, with the usual English loan words. The checklist "
        "stays English. The house is a risky one, like visit-02, but every risk is only said in German: Zählerschrank auf "
        "Holzbrett mit Schraubsicherungen, Hauptsicherung drei mal fünfundzwanzig Ampere, Durchlauferhitzer und kein Speicher, "
        "Kellertür zweiundsiebzig Zentimeter, knapp vier Meter bis zum Nachbarhaus. Numbers are spoken as words "
        "(\"zweiundsiebzig\", \"vierzehnter März neunzehnhundertachtundsiebzig\"). Five risk flags must fire."
    ),
    speakers={"Speaker 1": "consultant", "Speaker 2": "homeowner"},
    cases={
        "german_old_cabinet": "Holzbrett und Schraubsicherungen, said and photographed: old meter cabinet flag, replacement Yes.",
        "german_weak_fuse": "\"Drei mal fünfundzwanzig Ampere\" with a heat pump planned: weak main fuse flag.",
        "german_no_tank": "\"Durchlauferhitzer, einen Speicher gibt es nicht\": instantaneous heater, no hot water tank flag.",
        "german_tight_access": "\"Zweiundsiebzig Zentimeter breit\": 72 cm, tight access flag.",
        "german_close_neighbour": "\"Knapp vier Meter\" to the neighbour's wall: under 5 m, neighbour flag.",
        "german_spoken_numbers": "Size, timing, roof pitch and date of birth are spoken as German number words and must land in the right option or number.",
    },
    photos=[
        dict(file="IMG_1401.jpg", src="2ev91n", shows="House from the street, a large tree shades part of the roof"),
        dict(file="IMG_1404.jpg", src="jjtt1y", shows="Old meter cabinet: wooden board, screw-in fuses, two meters"),
        dict(file="IMG_1407.jpg", src="vytndz", shows="Electric instantaneous water heater under a bathroom sink"),
        dict(file="IMG_1410.jpg", src="dp3avy", shows="Cluttered cellar with a wall-hung gas boiler"),
        dict(file="IMG_1413.jpg", src="o3qo1s", shows="Narrow passage between the house and the neighbour: outdoor unit location"),
        dict(file="IMG_1416.jpg", src="n3dyrx", shows="Beaver tail tile roof seen from the skylight"),
    ],
    transcript="""
1: Guten Tag, Frau Brinkmann. Felix Aydin von Sonnwerk, wir hatten telefoniert.
2: Guten Tag, kommen Sie rein. Die Schuhe können Sie anlassen.
1 @prod: Danke. Sie möchten eine PV-Anlage und eine Wärmepumpe, richtig?
2 @prod2: Genau. Photovoltaik aufs Dach und die alte Gasheizung soll raus, dafür eine Wärmepumpe.
1 @size: Wie groß soll die Anlage werden?
2 @size2: Mein Schwager meint, so zwölf Kilowatt Peak. Zwölf kWp, wenn das aufs Dach passt.
1 @timing: Und wann soll das Ganze umgesetzt werden?
2 @timing2: Im Frühjahr. Also in etwa fünf Monaten, vorher habe ich das Geld nicht zusammen.
1 @offer: Haben Sie schon ein anderes Angebot?
2 @offer2: Nein, noch keins. Sie sind die Ersten.
1 @own: Das Haus gehört Ihnen und Sie wohnen selbst hier?
2 @own2: Ja, mir gehört das Haus und ich wohne hier, seit einundzwanzig Jahren.
1 @listed: Steht das Gebäude unter Denkmalschutz?
2 @listed2: Nein, kein Denkmalschutz.
1 @roof: Gut. Das Dach habe ich mir vom Dachfenster aus angesehen. Das sind Biberschwanzziegel, Dachneigung fünfundvierzig Grad.
2: Wenn Sie das sagen.
1 @scaff: Ein Gerüst kann man rundherum stellen?
2 @scaff2: Ja, ein Gerüst ist kein Problem, vorne und hinten ist Platz.
1 @pv: Gibt es schon eine PV-Anlage, ein Balkonkraftwerk oder Solarthermie?
2 @pv2: Nein, nichts davon. Keine PV, keine Solarthermie.
1 @cab: Dann zum Zählerschrank im Keller. Das ist noch ein Holzbrett mit Schraubsicherungen, und es hängen zwei Zähler drauf.
2 @cab2: Der zweite war für die Nachtspeicheröfen, die gibt es schon lange nicht mehr.
1 @cab3: Der Zählerschrank muss komplett erneuert werden, das sage ich Ihnen gleich. Und die zwei Zähler legen wir dabei zu einem zusammen.
2: Das habe ich befürchtet.
1 @fuse: Die Hauptsicherung habe ich am Hausanschlusskasten abgelesen: drei mal fünfundzwanzig Ampere.
2: Reicht das?
1 @fusenote: Mit Wärmepumpe wird das knapp, das muss der Netzbetreiber wahrscheinlich verstärken.
1 @hwq: Wie machen Sie Ihr Warmwasser?
2 @hw: Über Durchlauferhitzer. Einer im Bad und einer in der Küche. Einen Speicher gibt es nicht.
1 @hwnote: Also kein Warmwasserspeicher. Den brauchen wir mit der Wärmepumpe dann neu.
1 @door: Die Kellertür habe ich gemessen: zweiundsiebzig Zentimeter breit und eins fünfundachtzig hoch.
2: Die war schon immer eng.
1 @doornote: Das wird eng für das Innengerät, das schaut sich unser Planer an.
1 @out: Draußen bleibt für das Außengerät nur der Gang neben dem Haus. Von dort sind es knapp vier Meter bis zur Hauswand vom Nachbarn.
2 @out2: Die Nachbarn sind zum Glück nett.
1 @dobq: Für die Anmeldung beim Netzbetreiber brauche ich noch Ihr Geburtsdatum.
2 @dob: Vierzehnter März neunzehnhundertachtundsiebzig.
1: Danke, Frau Brinkmann. Dann mache ich jetzt noch die Fotos und Sie bekommen nächste Woche das Angebot.
2: Vielen Dank, Herr Aydin.
""",
    items={
        "Desired system size in kWp": dict(status="filled", value="10-15 kWp", ev=dict(segs=["size2"]), case="german_spoken_numbers"),
        "When should the project be carried out?": dict(status="filled", value="In 4-6 months", ev=dict(segs=["timing2"]), case="german_spoken_numbers"),
        "Competing offer received?": dict(status="filled", value="No", ev=dict(segs=["offer2"])),
        "Is the building listed (heritage protection)?": dict(status="filled", value="No", ev=dict(segs=["listed2"])),
        "Ownership": dict(status="filled", value="Owner and primary residence", ev=dict(segs=["own2"])),
        "Can scaffolding be put up?": dict(status="filled", value="Yes", ev=dict(segs=["scaff2"])),
        "Roof pitch": dict(status="filled", facts=[["45"]], ev=dict(segs=["roof"]), case="german_spoken_numbers"),
        "Tile type": dict(status="filled", value="Beaver tail", ev=dict(segs=["roof"], photos=["IMG_1416.jpg"])),
        "Meter cabinet replacement": dict(status="filled", value="Yes", ev=dict(segs=["cab3", "cab"], photos=["IMG_1404.jpg"]), case="german_old_cabinet"),
        "Meters need merging?": dict(status="filled", value="Yes", ev=dict(segs=["cab3"])),
        "How is hot water supplied?": dict(status="filled", value=["Instantaneous water heater"], ev=dict(segs=["hw", "hwnote"], photos=["IMG_1407.jpg"]), case="german_no_tank"),
        "Is there a solar thermal system?": dict(status="filled", value="No", ev=dict(segs=["pv2"])),
        PASSAGE: dict(status="filled", facts=[["72"], ["1.85", "185"]], ev=dict(segs=["door"]), case="german_tight_access"),
        NEIGHBOUR: dict(status="filled", value="< 5 m", ev=dict(segs=["out"]), case="german_close_neighbour"),
        "Customer's date of birth": dict(status="filled", facts=[["1978-03-14"]], ev=dict(segs=["dob"]), case="german_spoken_numbers"),
        "Existing PV system (incl. balcony solar)": dict(status="filled", value="No", ev=dict(segs=["pv2"])),
    },
    notScored=["Property type", "Details of the existing system (kWp, inverter type, year installed)", "Does the customer want smart energy management?"],
    slots={
        "Roof surfaces to cover": dict(status="filled", photos=["IMG_1401.jpg"], alsoOk=["IMG_1416.jpg"]),
        "Roof surfaces not to cover": dict(status=None, alsoOk=["IMG_1401.jpg", "IMG_1416.jpg"]),
        "Roof tile": dict(status="filled", photos=["IMG_1416.jpg"]),
        "Scaffolding area on every side of the house that needs it": dict(status=None, alsoOk=["IMG_1401.jpg", "IMG_1413.jpg"]),
        "Open meter cabinet": dict(status="filled", photos=["IMG_1404.jpg"], case="german_old_cabinet"),
        "Current heating system": dict(status="filled", photos=["IMG_1410.jpg"], alsoOk=["IMG_1407.jpg"]),
        "Location of the heat pump indoor unit": dict(status=None, alsoOk=["IMG_1410.jpg"]),
        "Location, showing some of the surroundings": dict(status="filled", photos=["IMG_1413.jpg"], case="german_close_neighbour"),
        "Wall penetration, outside": dict(status=None, alsoOk=["IMG_1413.jpg"]),
        "Meter 1.8.0 (readable meter number and reading)": dict(status=None, alsoOk=["IMG_1404.jpg"]),
        "Meter 2.8.0": dict(status=None, alsoOk=["IMG_1404.jpg"]),
    },
    flags=dict(
        required=[
            dict(rule="old_meter_cabinet", level="high", ev=dict(photos=["IMG_1404.jpg"], segs=["cab", "cab3"]), case="german_old_cabinet"),
            dict(rule="weak_main_fuse", level="medium", ev=dict(segs=["fuse"]), case="german_weak_fuse"),
            dict(rule="no_hot_water_tank", level="medium", ev=dict(segs=["hw", "hwnote"], photos=["IMG_1407.jpg"]), case="german_no_tank"),
            dict(rule="tight_access", level="medium", ev=dict(segs=["door"]), case="german_tight_access"),
            dict(rule="heat_pump_near_neighbours", level="medium", ev=dict(segs=["out"], photos=["IMG_1413.jpg"]), case="german_close_neighbour"),
        ],
        optional=[],
        forbidden=[("possible_asbestos", None), ("existing_pv_or_solar_thermal", None)],
    ),
)
