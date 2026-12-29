# Regelunits: één contract, blokken in het model, uitschakelen door de instructeur

Bouwt verder op de roots-levering. Alle rekenresultaten zijn bit voor bit gelijk aan de vorige versie (warm en koud,
10 minuten, 336 meetwaarden). De view krijgt één extra sectie in de instructeurslade; de rest is ongewijzigd.

## Stap 1 – contract en register (`src/controller/unit.ts`)

- **`ControlUnit`**: elke regelunit heeft een `name` (= blocktag), een `description` en de levenscyclus die ze nodig
  heeft: `pre(dt)`, `post(dt)`, `initCold(c)`, `initHot(c)`, `endInit()`, `trip()`. `InitContext` = omgevingstemperatuur
  en (warm) het rookgas.
- **`UnitRegistry`** (`world.units`): `build()` bouwt een unit en noteert welke DCS-modules ze aanmaakt; `pre()` en
  `post()` maken voor elke unit een blok in fase PRE of POST, in de opgegeven volgorde.
- Het grote blok `DCS-OUT` is opgesplitst in opeenvolgende blokken in exact dezelfde volgorde:

  `BASE-CTRL → RK-BURNER → SCC-BURNER → KILN-CTRL → SCC-CTRL → BFW-CTRL → FGT-CTRL → BOILER-CTRL → ANALYSERS → METEO →
  L-02001-CTRL … L-04002B-CTRL → FEED-CTRL → IDF-CTRL → DCS-OUT`, daarna de procesblokken.

  In fase POST: `BFW-CTRL-POST, BOILER-CTRL-POST, RK-BURNER-POST, SCC-BURNER-POST, SCC-CTRL-POST, lansen → DCS-IN`.
- De logica die in de wereldopbouw staat (basisregeling, kiln, voeding) is als **inline unit** opgenomen
  (`BASE-CTRL`, `KILN-CTRL`, `FEED-CTRL`); hun DCS-modules komen uit de DeltaV-eenheden (C-01005, F-02001 …).
- De ±60 handmatige `pre`/`post`-aanroepen in `kilnWorld.ts` zijn vervangen door twee lijsten.

## Stap 2 – bouwvorm `buildXxxUnit(ctx, proc, ports?, cfg?)`

| Unit | Was | Nu |
|---|---|---|
| ID-ventilator | `(plant, k, fgt, hv, pic)` | `(ctx, { k, fgt, hv }, { speedDemand })` |
| SCC | `(plant, k, o)` | `(ctx, { k }, SccPorts)` |
| Brander (2×) | `(o: BurnerUnitOpts)` met ±20 velden | `(ctx, BurnerProc, BurnerPorts, BurnerCfg)` |
| Rookgasreiniging | `(plant, fgt, env)`; `initHot(gas)`, `initCold(tAmb)` | `(ctx, { fgt }, FgtPorts)`; `initHot(c)`, `initCold(c)` |
| Kalkdosering | `(plant, fgt, env)`; `pre(dt, supervise)` | `(ctx, { fgt }, LimePorts)`; `pre(dt)`, `supervise` als port |
| Wasser | `(plant, fgt, flowing)`; `initCold(tAmb)` | `(ctx, { fgt }, { gasFlowing })`; `initCold(c)` |
| Lans (7×) | `(plant, L, shared?)` | `(ctx, { line }, { partner? })` |
| BFW, ketel | `(plant, ws)`, `(plant, k, ws)` | `(ctx, { ws })`, `(ctx, { k, ws })` |
| Analysers | `buildAnalysers(plant, k, unit)` | `buildAnalyserUnit(ctx, { k }, { unit })` |
| DeNOx | `(plant, fgt, opts)`, meldde zich zelf aan | `(ctx, { fgt }, DenoxPorts, cfg)`, unit `DENOX-CTRL` in het register |
| Tracer, elektrisch | `(plant, …)` | `(ctx, proc, cfg?)` |

`ctx` (`UnitContext`) = `plant` + `kit` (dcsKit). De ports van de SCC, de ID-ventilator, de branders, de FGT, de kalkdosering, de wasser en DeNOx hebben een benoemd type.

Bewust níet gedaan:
- **De tracer en het elektrische systeem zijn geen regelunit.** De tracer is een rekenblok met tags (`TRACER:…`). Het
  elektrische systeem is een procesmodel met zijn koppeling aan de DCS-motoren. Ze melden zich zelf aan als blok, zoals
  voorheen. "Elektrisch uitschakelen" zou een stroomuitval zijn; daarvoor bestaan de storingen van fase 4.
- **Kalkdosering en wasser zijn deelunits van de rookgasreiniging** (zelfde contract, maar geen eigen blok). Hun `pre`
  loopt midden in die van de FGT; ze apart uitschakelen vraagt een herschikking van de FGT-logica.
- **De uitgestelde verwijzingen (`let bu!`, `fgtu!`) in `kilnWorld.ts` blijven.** Een opzoeking via het register zou de
  koppeling minder zichtbaar maken.

## Instructeur: units in of buiten dienst

| Status | Effect |
|---|---|
| In dienst | normaal |
| Logica uit (`OFF`) | de unitlogica loopt niet: sequenties, vergrendelingen, trips en schrijfacties naar het veld staan stil; metingen en regelaars van de unit rekenen verder |
| Bevroren (`FROZEN`) | ook de DCS-modules van de unit (AI, PID, toestellen, EM's) staan stil: alle waarden blijven staan |

- Instructeurslade, nieuwe sectie *Regelunits in / buiten dienst*: per unit een keuzelijst, units buiten dienst in het
  rood, knop *Alles in dienst*.
- Elke wijziging komt in het journaal (CHANGE / INSTRUCTOR, module = unit).
- De status is de status van de blokken: snapshots en startcondities nemen ze mee.
- Scenarioscripts: actie `{ "unit": "BOILER-CTRL", "status": "OFF" }` (op de tijdlijn of bij de start van een stap).
- `BASE-CTRL` bezit geen DCS-modules; daar is "bevroren" gelijk aan "logica uit".

## Tests

`tests/units.test.ts` (6 tests): contract en volgorde, eigendom van de modules (geen overlap), OFF en FROZEN,
echt gevolg (zonder `FEED-CTRL` start de voedingscyclus niet), snapshot en journaal, scenarioactie.
`tests/fgtChemistry.test.ts` aangepast aan de nieuwe DeNOx-signatuur.

## Opstartfout zichtbaar

`src/main.ts`: gooit de app bij het opstarten een fout, dan staat die met de volledige stack op het scherm (en in de
console) in plaats van een leeg grijs scherm.
