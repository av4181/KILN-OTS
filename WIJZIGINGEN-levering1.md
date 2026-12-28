# Levering 1 – modelkern naar Kongsberg D-SPICE/K-Spice

Basis: commit 83e9d4d "Startup Scenario v3". Alleen toevoegingen en interne ombouw; de view (DeltaV Live-look, tabs,
alarmlijst, trendgroepen) is ongewijzigd, op één nieuw blok bovenaan het instructeurspaneel na.

## Wat de klant of instructeur merkt

- **Snapshots en startcondities** (instructeurspaneel, bovenaan):
  - "Snapshot nu", "Terug 1 min", "Terug 5 min".
  - Automatische snapshot elke 1, 5, 10 of 30 min (standaard 5 min) of uit, ringbuffer van 20.
  - Startcondities (IC) opslaan, eventueel beschermd; laden; exporteren als bestand en weer inlezen.
  - Laden kan alleen als het model bevroren is (zoals in D-SPICE). De knop zet het model zelf op pauze; daarna "Resume".
  - Na het laden wordt de historiek ingekort tot het geladen tijdstip en komt er een melding in het journaal.
- **Herhaalbaar**: vaste rekenstap 0,25 s (tot 20×) of 1 s (50×). Dezelfde snapshot + dezelfde handelingen geven exact
  hetzelfde verloop, ook de meetruis. Dat is de basis voor beoordeling, replay en scenariotests.
- **Convergentiemelding**: als een druknetwerk (FLUE-GAS, KBU-GAS, SBU-GAS) niet convergeert, komt er een melding in het
  journaal (hoogstens één per netwerk per minuut simulatietijd) met de slechtste knoop. Optioneel bevriest het model
  (`plant.freezeOnNonConvergence`). De statusregel in het paneel toont per netwerk iteraties en residu.

## Nieuwe bestanden

| Bestand | Inhoud |
|---|---|
| `src/model/core/model.ts` | `Model`, `Block`, threads, fasen PRE/CONTROL/POST, blokstatus, interval per blok, profilering |
| `src/model/core/tags.ts` | tags per blok (p/s/i/o), automatisch afgeleid uit een object; `resolvePath` voor `a.b[2].c` |
| `src/model/core/state.ts` | toestand opnemen en in place herstellen; JSON-veilig (NaN, ±Inf, −0, undefined); constanten en uitgesloten objecten |
| `src/model/core/snapshots.ts` | `SnapshotManager`: ringbuffer, auto-interval, IC's, terugspoelen, export/import |
| `src/model/core/networks.ts` | solverinstellingen, netwerkregister, rapport bij niet-convergentie |
| `src/view/snapshotPanel.ts` | het nieuwe blok in het instructeurspaneel |
| `tests/modelCore.test.ts` | 13 tests: blokvolgorde, threads, tags, herstel, identiek verder rekenen na laden, ringbuffer, export/import, niet-convergentie, vaste stap |

## Gewijzigde bestanden

| Bestand | Wijziging |
|---|---|
| `model/process/gas/gasnet.ts` | Newton-lus ongewijzigd, aangevuld met line search (backtracking), instelbare solver, drukgrenzen, slechtste knoop, teller van mislukte stappen. Zonder backtracking zijn de getallen identiek aan voorheen. |
| `model/process/plant/plant.ts`, `burner/supportBurner.ts` | netwerken krijgen een naam (FLUE-GAS, `<brander>-GAS`) |
| `model/process/core/instruments.ts` | ruiszaad als object `NOISE` (zodat het mee in de snapshot gaat) |
| `model/control/clock.ts` | random-generator met zichtbare toestand |
| `model/control/historian.ts` | `truncateAfter(t)` |
| `model/control/plant.ts` | `Model`, toestand, netwerken en snapshots in de plant; `addModule`, `onPre`, `onPost` maken nu benoemde blokken; `readTag`/`writeTag`; bevriezen |
| `controller/kilnWorld.ts` | de wereld als blokken: DCS-OUT, FEED, KILN, BOILER en FGT (thread WATER-STEAM), BOILER-OUT, DCS-IN, daarna de regelmodules; losse variabelen in een geregistreerd toestandsobject |
| `controller/*Unit.ts` (10 bestanden) | interne tellers en vlaggen uit closures gehaald en als toestand geregistreerd, zodat een snapshot alles bevat. Gedrag ongewijzigd. |
| `controller/simulator.ts` | vaste stap met accumulator; pauze = model bevriezen; `snapshot`, `loadSnapshot`, `backtrack` |
| `view/app.ts`, `view/kiln.css` | snapshotblok ingevoegd in het instructeurspaneel; enkele stijlen toegevoegd |
| `tests/architecture.test.ts` | laag `model/core` toegevoegd (mag door alle lagen gebruikt worden, importeert zelf niets) |
| `README.md` | sectie "Modelkern" |

## Controle

- `npm run typecheck` en `npm run build`: zonder fouten.
- Alle bestaande tests en de 13 nieuwe slagen (zie het resultaat in de begeleidende boodschap).
- Herhaalbaarheid: koude start 120 stappen en warme installatie met voeding 2400 stappen (10 min): verschil nul tussen
  doorrekenen en snapshot laden + doorrekenen.
- Rekentijd per stap: 3,46 ms vóór, 3,59 ms na (verwaarloosbaar). Snapshot opnemen 15–50 ms (~1,1 MB), laden 70–100 ms.

## Volgende fasen (zie de Kongsberg-doc, tab "Bestand per bestand")

1. Regel-, logica- en signaalbibliotheek als blokken; C&E-uitbreiding; alarmen onderdrukken/blokkeren/vergrendelen; PID-uitbreidingen.
2. Toestellen met standaardmalfuncties (kleppen, pompen, schakelaars, transmitters) en terugkoppelblokken voor hulpsystemen.
3. SFC-engine en scenarioscripts (MCL-achtig).
4. Elektrische verdeling en motoren.
5. Rookgasreiniging: absorptie per trap, reacties, SCR, tracer.
