# Operator Training Simulator – Rotary kiln

Webgebaseerde operator training simulator (TypeScript, Vite) voor een installatie voor de verbranding van gevaarlijk
afval: draaitrommeloven, naverbrandingskamer, afgassenketel en rookgasreiniging.
**procesmodel → regelsysteem (DCS/BMS/SIS) → scenario's/instructeur → operator-HMI**.

```
npm install
npm run dev       # OTS in de browser; modelmonitor: /monitor.html
npm test          # vitest (38 testbestanden, 389 tests)
npm run world     # kiln-wereld (model + DCS + BMS + voeding) 40 min warm bedrijf in de console
npm run demo      # alleen procesmodel: normaal bedrijf + samenstellingswijziging
npm run tags      # genereert docs/TAGS.md (interne model-tags + malfuncties)
npm run typecheck
```

## Wat zit erin

| Procesdeel | Inhoud |
|---|---|
| Voeding | apron feeder, voedingschute met luchtsluis, pusher en kiln-luik, vatenlader, bakkenliften, hydraulische groep, RAM-feeder |
| Rotary kiln | bed (verblijftijd, Froude-regime, devolatilisatie, charverbranding), gasfase, bekleding en mantel, aandrijving, natte ontslakker |
| Naverbrander (SCC) | zones met verblijftijd, secundaire lucht, noodschoorsteen |
| Steunbranders | LFO-skids met valve proving, waakvlam en hoofdvlam, BMS-sequenties SEQ-02001 / SEQ-04001 |
| Vloeistoflansen | 7 lijnen (HiCal, LoCal, pasteus, HCV) met sequentie per lijn |
| Ketel | stoomtrommel met krimp en zwelling, natuurlijke circulatie, verdampers en oververhitter, voedingswater en ontgasser, spui |
| Rookgasreiniging | EV-cooler (quench), droge reactor met kalk/bicarbonaat/actieve kool, doekenfilter met reiniging, reststoffen, polishing scrubber met NaOH, ID-fan en schouw met emissiemetingen |
| Elektrisch | net, borden en MCC's, asynchrone motoren met aanloopstroom en beveiligingen |

## Displays

Navigatiebalk: Home, dan de L2-tabs; de ▾ van een tab opent de L3-schermen.

| Niveau | Display |
|---|---|
| L1 | **Home** – overzicht voeding → kiln → SCC → ketel → rookgasreiniging met kernwaarden |
| L2 | **Feed** (met L3 Cause & effect), **Rotary kiln** (met lansen, brander, BMS), **SCC** (met lansen, brander, BMS), **Boiler** (met BFW) |
| L2 | **Quench**, **Reactor**, **Bag filter** (met Filter cleaning), **Lime**, **Scrubber**, **ID fan / Stack** |
| L2 | **Analysis** (gasanalyse en inschatting bodemas), **Trends** |
| L4 | sequentiedisplay per lanslijn |

Trendgroepen per procesdeel, faceplates met detail- en trendvenster, alarmbanner en alarmlijst, Watch Area, 1/2/4
schermen. Zie **docs/HMI.md**.

## Bediening en scenario's

**Hot plant** laadt de installatie in bedrijf, **Cold plant** een koude installatie. **Waste composition** wijzigt
de afvalsamenstelling tijdens bedrijf. De rol INSTRUCTOR (wachtwoord `instructor`) opent het instructeurspaneel:
afvalaanvoer, vaten en bakken, noodstoppen, malfuncties per apparaat, snapshots en startcondities.

| Scenario | Inhoud |
|---|---|
| K1 | volledige koude opstart (black plant → klaar voor afval), met stap-voor-stapgids |
| K2 | voeding vast afval in dienst nemen |
| K3 | brand in de voedingschute |
| K4 | uitval hydraulische pomp |
| K6 | sterk wisselende stoomafname |
| K7 | rondleiding warme installatie |
| K8 | kilngedrag: toerental, puffs, vocht, valse lucht, hete plek |
| K9 | scrubber in bedrijf: bewaken en ingrijpen |
| K10 | rookgasreiniging: EV-cooler, reactor en filter |

Zie **docs/scenarios.md**.

## Architectuur (Model – View – Controller)

```
src/
  model/
    core/           modelkern: geordende blokken, threads, tags, toestand, snapshots, netwerkregister, solvers
    process/        procesmodel (de fysica), één eenhedenstelsel
      thermo/       Shomate-thermo, IAPWS-IF97, brandstoffen, straling, transporteigenschappen, NaOH en pekel, dauwpunten
      gas/ kiln/ feed/ burner/ boiler/ fgt/ devices/ electrical/ plant/
    control/        het gesimuleerde regelsysteem: AI, PID, DC, EM, BMS-sequenties, alarmen, journaal, historian,
                    functieblokken en cause & effect als configuratie
  controller/       simulator (klok, snelheid, pauze, laden) en de regelunits die tags, regelsysteem en procesmodel koppelen
  training/         scenario-engine, scenario's (TypeScript en JSON), gidsen, alarmhulp
  view/             schermen, faceplates, trends, instructeurspaneel, modelmonitor, CSS
  main.ts
```

| MVC | Map | Rol |
|---|---|---|
| **Model** | `model/process/` | wat er fysisch gebeurt (verbranding, warmte, druk, stoom, rookgasreiniging) |
| **Model** | `model/control/` | het gesimuleerde regelsysteem: wat de echte DCS/SPLC zou doen |
| **Controller** | `controller/` | zet de tijd vooruit en verbindt de DCS-tags met het procesmodel |
| (taak) | `training/` | scenario's, beoordeling, gidsen |
| **View** | `view/` | tekent en vangt klikken op; rekent niets |

**Regel: pijlen wijzen alleen naar beneden** (view → training → controller → model). `model/process` en `model/control`
importeren niets buiten zichzelf en `model/core`; `model/core` importeert niets. `tests/architecture.test.ts` bewaakt dit,
samen met de typeveiligheid (geen `any`, geen `@ts-ignore`).

Let op het woord "controller": in MVC is dat de map `controller/`. De PID-regelaars en sequenties (in de procesindustrie
ook "controllers") zitten in `model/control/`, want ze maken deel uit van de gesimuleerde installatie.

De simulator rekent met een vaste stap (0,25 s tot 20×, 1 s daarboven), zodat een run herhaalbaar is: een snapshot laden
en verder rekenen geeft exact dezelfde toestand.

## Modelkern (`model/core/`)

| Begrip | Waar | Wat |
|---|---|---|
| Model = geordende lijst van blokken | `core/model.ts` | elk blok heeft een tag, module, fase (PRE → CONTROL → POST), interval, thread en status |
| Threads | `core/model.ts` | eigen interval per thread; WATER-STEAM (ketel + rookgasreiniging) draait op 1 s |
| Blokstatus | `core/model.ts` | INITIALISE, STEADY, DYNAMIC, FROZEN, OFF |
| Tags per blok | `core/tags.ts` | type p/s/i/o, adres `BLOK:tag`; `plant.readTag('KILN:...')` / `writeTag` |
| Toestand | `core/state.ts` | volledige modeltoestand opneembaar en in place herstelbaar |
| Snapshots | `core/snapshots.ts` | ringbuffer, automatisch interval, terugspoelen, startcondities, export/import JSON; laden alleen als het model bevroren is |
| Netwerken | `core/networks.ts`, `gas/gasnet.ts` | Newton met line search, max. drukstap, drukgrenzen; melding bij niet-convergentie |
| Solvers | `core/roots.ts` | Brent, beveiligde Newton, Newton-stelsel met line search, met convergentierapport |

## Regel- en vergrendelingslogica als configuratie (`model/control/fb/`, `ce.ts`)

- **Functieblokbibliotheek** (`fb/blocks.ts`): 55 bloktypes – logica, latches, timers, vergelijkers, rekenen, signaal
  en selectie.
- **Regeldiagram** (`fb/diagram.ts`): een geordende lijst blokken als JSON; ingangen verwijzen naar constanten, andere
  blokken of tags (`BLOK:tag`). `plant.addDiagram(cfg)`.
- **Cause & effect** (`ce.ts`): vertraging en inhibit per oorzaak, vergrendeling, reset en override per effect,
  first-out, journaal. `plant.addCauseEffect(cfg)`.
- **Alarmen**: onderdrukken, blokkeren, vergrendelen en in-/uitschakelvertraging per alarm.
- **PID**: gain scheduling, error-squared en override-selectie met externe reset.

Zie **docs/sequenties-en-vergrendelingen.md** voor de sequenties, vergrendelingen en de C&E van de afvalvoeding.

## Storingen

Standaardset per toesteltype: kleppen en dempers (lucht weg, vast, lek, traag, stiction), transmitters (bias, drift,
bevroren, faal laag/hoog, ruis, spanfout), pompen (slijtage, verstopping, cavitatie, lagerschade), motoren
(thermische overbelasting, aardfout), ketel (verdamperlek, economiser- en oververhitterlek, vervuiling), doekenfilter
(doekbreuk, verblinding). Storingen kunnen meteen of gepland worden gezet, met vertraging en ramp.

## Theorie → code

| Onderwerp | Literatuur | Module |
|---|---|---|
| Gasthermodynamica | NIST (Shomate) | `thermo.ts` |
| Water en stoom | IAPWS-IF97 | `water.ts` |
| Brandstoffen | Channiwala-Parikh, stoffendatabank | `fuel.ts`, `formula.ts` |
| Verblijftijd vaste stof | Brunner | `kiln.ts` |
| Devolatilisatie | Lombardi et al. 2013 | `kiln.ts` |
| Straling | FDBR-Handbuch, VDI-Wärmeatlas, Incropera | `radiation.ts` |
| Warmteoverdracht ketel | FDBR-Handbuch, VDI-Wärmeatlas (Gnielinski), Hausen, Gorenflo | `heatTransfer.ts` |
| Natuurlijke circulatie | Gericke, Denaeyer | `circulation.ts` |
| Natronloog | ICT, Bertetti & McCabe, Pitzer, Gmelin | `naoh.ts` |
| Zuurdauwpunten | Verhoff & Banchero, Kiang | `dewPoint.ts` |
| Branderbeveiliging | EN 746-2 | `burnerSequence.ts` |

Meer uitleg per onderwerp in `docs/`: ketelmodel, ketelregeling, warmteoverdracht, circulatie en onbalans,
nevencomponenten, rookgasreiniging, stofeigenschappen, hot run.
