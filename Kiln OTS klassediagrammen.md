# Kiln OTS – klassediagrammen per domein

Gegenereerd uit de TypeScript-broncode (`src/`) met de TypeScript compiler API: alle klassen en interfaces met hun attributen, methoden en relaties, plus per bestand een «module»-vak met de geëxporteerde functies, constanten en types.

Legende

| Notatie | Betekenis | Hoe bepaald |
| --- | --- | --- |
| `A *-- B` (gevulde ruit) | Compositie: A maakt B en bezit het | veld geïnitialiseerd met `new B()` of in de constructor toegewezen; voor fabrieksinterfaces (bv. KilnWorld) wat de `build…`-functie aanmaakt |
| `A o-- B` (open ruit) | Aggregatie: A houdt een gedeeld B bij dat elders gemaakt is | veld van een klassetype dat niet door A gemaakt wordt (meestal via de constructor doorgegeven) |
| `A --> B` | Associatie met een datatype/interface (configuratie, IO-structuur) | veld van een interfacetype |
| `A ..> B` | Afhankelijkheid: *use* (parameter/returntype), *create*, *returns*, *instance* (constante van dat type) | methodesignaturen, functietype-velden en `new` in modulefuncties |
| `A <\|-- B` / `A <\|.. B` | Overerving (extends) / realisatie (implements) | heritage clauses |
| `"1"`, `"3"`, `"*"` | Multipliciteit: aantal velden van dat type, of * voor arrays/Map/Record | veldtypes |
| `+ - #`, `ro`, `$`, `?` | public, private, protected; readonly; static; optioneel | modifiers |
| klasse interface module uit ander diagram | Lange types zijn ingekort (…); objecttypes staan als `obj`, functietypes met →. |  |

## Overzicht van de domeinen

Kernklassen per domein en de relaties ertussen. De view kent de controller (App → Simulator → KilnWorld); de controller bouwt de wereld uit het model (Plant voor de DCS-laag, RotaryKilnPlant voor de procesfysica); training stuurt scenario's op een KilnWorld. Het model kent geen view of controller.

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Model · Control (DCS-laag)

De DCS-laag: Plant beheert klok, journaal, alarmbeheer en historian en registreert alle modules (AI, DC, PID, EM, SEQ) die SimModule implementeren. BurnerSequence (BMS) en LanceSequence (een EquipmentModule) zijn de sequenties.

13 klassen · 26 interfaces · 10 modules · 78 relaties · 0 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Model · Process – thermo, core & wand

Fysische basis: thermodynamica (stofeigenschappen, Shomate), brandstofbibliotheek, straling, splines/geometrie, instrumenten (Transmitter, Switch) en de wandopbouw (Wall/Layer).

6 klassen · 9 interfaces · 8 modules · 19 relaties · 2 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Model · Process – gasnetwerk

Druk-debietnetwerk: knooppunten (PressNode, GasNode, OpenVessel) en stromingselementen (Valve, Opening, Damper, Fan, Source), opgelost door Network/GasNetwork; GasZone is een goed gemengde gaszone.

12 klassen · 9 interfaces · 4 modules · 49 relaties · 6 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Model · Process – branders

Branders: OilBurnerSkid en BurnerSkid (kleppen, waakvlam, Flame), GasValve en SupportBurner met eigen klein gasnetwerk.

6 klassen · 10 interfaces · 3 modules · 40 relaties · 8 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Model · Process – kiln, lansen & voeding

De draaitrommeloven zelf (RotaryKiln, KilnDrive), lansen (LiquidLance), de natte ontslakker (WetAshConveyor) en de vaste voeding (SolidWasteFeed met Cylinder/BinLift, RamFeeder).

8 klassen · 6 interfaces · 4 modules · 30 relaties · 9 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Model · Process – installatie (RotaryKilnPlant)

RotaryKilnPlant bundelt alle procesobjecten (kiln, gaszones, gasnetwerk, ventilatoren, kleppen, branders, emissies) en de IO-lijst; BasicControl bevat de lokale PI-regelaars.

4 klassen · 5 interfaces · 4 modules · 29 relaties · 19 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Controller

De controllerlaag koppelt DCS-modules aan het procesmodel. buildKilnWorld maakt Plant, RotaryKilnPlant en de units (BurnerUnit ×2, SccUnit, LanceUnit, AnalyserUnit) aan; dcsKit is de fabriek voor AI/DC/PID/EM. Simulator houdt de wereld bij en laat de tijd lopen.

1 klassen · 9 interfaces · 7 modules · 67 relaties · 21 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## View · kern (App, vensters, alarmen, trends)

De applicatie: App (toolbar, navigatie, displays, faceplates), WindowManager met View-vensters, alarmbanner en -lijst, trends, hoorn, en de panelen voor scenario's, gids en brandstoffen.

7 klassen · 9 interfaces · 11 modules · 46 relaties · 9 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## View · displays & GEM's

Displays zijn functies die een DisplayInstance bouwen uit GEM's (aiGem, valveGem, pidGem, …) en tekenhulpen (draw.ts). DISPLAYS in displays.ts is het register met het hiërarchieniveau (L1–L4).

0 klassen · 4 interfaces · 9 modules · 15 relaties · 1 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```

## Training

ScenarioEngine voert een ScenarioDef uit: tijdlijn met gebeurtenissen, verwachte acties met controle, strafpunten en een stapsgewijze gids. library.ts bevat de scenario's, alarmHelp.ts de alarmhulp.

1 klassen · 9 interfaces · 3 modules · 18 relaties · 1 externe verwijzingen

Slepen om te verschuiven, scrollen om te zoomen

```

```