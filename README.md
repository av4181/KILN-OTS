# Operator Training Simulator – Rotary kiln Struga (B14.10980)

Webgebaseerde OTS (TypeScript, Vite) voor de draaitrommeloven van Remondis Struga, opgebouwd zoals
[HDPE-OTS](https://github.com/av4181/HDPE-OTS) en [thermal-oxidizer-ots](https://github.com/av4181/thermal-oxidizer-ots):
**procesmodel → DCS-laag (DeltaV Live-look) → scenario's/instructeur → HMI**.

v0.2 bevat de eerste HMI's, opgebouwd volgens de P&ID's B14.10980-ENG-PRO-PD-0001 en -0002:

Hiërarchie (navigatiebalk: Home, dan de L2-tabs; de ▾ van een tab opent zijn L3-schermen):

| Niveau | Display | Inhoud |
|---|---|---|
| L1 | **Home** | overzicht voeding → kiln → SCC → ketel met kernwaarden en een knop naar elk display |
| L2 | **Feed** (P&ID 0001) | apron feeder C-01002, voedingschute C-01005, pusher + kiln-luik, vatenlader, bakkenliften, hydraulische groep, EM-01005/01001/01003/01004 |
| L2 | **Rotary kiln** (P&ID 0002) | kiln H-02001, druk/temperatuur 2oo3, PIC-02006, F-02001 primaire lucht, F-02002 afdichtingslucht, aandrijving, noodstoppen |
| L3 | └ **RK lances** (0003) | L-02001 (LCV) en L-02002 (pasteus) |
| L3 | └ **RK burner** (0005) | HCV-lans L-02003, LFO-skid 1, B-02001, F-05001 |
| L3 | └ **BMS kiln** | SEQ-02001: stappenketen, purge, valve proving, TFI, opwarmcurve, permissieven, trips met first-out |
| L2 | **SCC** (P&ID 0004) | naverbrander I-04001, TICAS-04001, F-04001 SCC-lucht, noodschoorsteen XV-04001, natte ontslakker C-04001 |
| L3 | └ **SCC lances** (0003) | L-04001 (LCV) |
| L3 | └ **SCC burner** (0006) | HCV-lans L-04002, LFO-skid 2, B-04001, F-06001 |
| L3 | └ **BMS SCC** | SEQ-04001 |
| L2 | **Lances** (0003) | alle drie de P&ID 0003-lansen op één scherm |
| L4 | └ **Lxxxxx seq** | sequentiedisplay per lanslijn (EM-03001 … EM-06002, 7 lijnen): stappenketen C1–C9, START/STOP/PURGE/FORCED STOP, voorwaarden – onder het L3-scherm van die lans |
| – | **Analysis** | gasanalyse kiln-uitlaat (QT-04010) en SCC-uitlaat (QT-04030), omrekening naar 11 % O2, inschatting bodemas (TOC/LOI, oxiden, zware metalen) |
| – | **Trends** | via het home-display en de trendknop in de werkbalk |

Trendgroepen: KILN, AIR, BURN, SCC, FEED, **RAM** (elke duwslag met kilndruk, O2, CO en temperatuur), **LANCES** en **ANALYSIS**.

Enkel DCS/SPLC-signalen (vierkante bubbels op de P&ID) staan op de schermen; lokale meters zijn weggelaten.
Zie **docs/HMI.md** voor de tagkeuze, de voorlopige tags en de open punten. **docs/FD-analyse.md** vergelijkt de sequenties en vergrendelingen met de Europem-FD's, de SCR/SNCR-sequentie en de twee BMS-documenten.

```
npm install
npm run dev       # OTS in de browser (DeltaV Live-shell); modelmonitor: /monitor.html
npm test          # vitest (49 tests, ≈ 50 s)
npm run world     # kiln-wereld (model + DCS + BMS + voeding) 40 min warm bedrijf in de console
npm run demo      # alleen procesmodel: normaal bedrijf + samenstellingswijziging
npm run tags      # genereert docs/TAGS.md (interne model-tags + malfuncties)
npm run typecheck
```

Bediening: **Hot plant** laadt de kiln in bedrijf (1000 °C, voeding in AUTO), **Cold plant** een koude kiln met SEQ-02001 in 010.
Knop **Waste composition** (OTS-strook, FEED- en KILN-display): bunkermengsel, afvalsoort van vaten en bakken, en de samenstelling van elke brandstof bekijken en wijzigen (elementair, componenten of copy composition uit LHV), ook tijdens bedrijf. Klik een object voor de faceplate; rol INSTRUCTOR (wachtwoord `instructor`) opent het instructeurspaneel (afvalaanvoer, vaten,
bakken, noodstoppen, malfuncties per apparaat). Scenario's onder **Scenarios**: K1 koude opstart, K2 voeding in dienst nemen en K3 brand in de chute met een stap-voor-stapgids (links wat/waarom/let op/bewaken, rechts volgorde, streefwaarden en kernwaarden, zoals bij TO-101); K4 uitval hydraulische pomp zonder gids.

## Modelmonitor (`/monitor.html`)

De ingenieursweergave van v0.1 (temperatuurprofiel, tags, basisregeling, malfuncties, brandstofeditor) staat nu op `/monitor.html`.
Ze draait op de Blue Paper-referentieconfiguratie (RAM-feeder, KBU/SBU) en niet op de Struga-koppeling.

## Brandstoffen met eigen samenstelling

Vast, vloeibaar en gasvormig, allemaal in één `FuelLibrary` (`src/model/process/thermo/fuel.ts`), **tijdens de simulatie aanpasbaar**:

```ts
const p = new RotaryKilnPlant();
// 1. elementaire analyse as received (massa-%) – LHV wordt berekend (Channiwala-Parikh)
p.fuels.update('SW1', { ultimate: { C: 34, H: 4.6, O: 13, N: 0.8, S: 0.6, Cl: 2.5, F: 0.1, H2O: 20, ash: 24.4 } });
// 2. wijkt de berekende LHV sterk af → HHV invullen (zoals C24 in de EFW-sheet)
p.fuels.update('SW1', { hhvOverride: 18.5 });
// 3. alleen LHV gekend → "copy composition" (LHV, vocht %, as %)
p.fuels.setFromLHV('SW2', 14.35, 37, 9);
// 4. moleculaire componenten (vloeistof massa-%, gas mol-%), LHV uit de stoffendatabank (408 stoffen, uit Combus)
p.fuels.update('LHC', { components: [{ formula: 'C7H8', pct: 60 }, { formula: 'CH2Cl2', pct: 10 }, { formula: 'H2O', pct: 30 }] });
p.fuels.update('NG',  { components: [{ formula: 'CH4', pct: 95 }, { formula: 'C2H6', pct: 3 }, { formula: 'N2', pct: 2 }] });
// voedingsmix van de RAM-feeder (meerdere vaste afvalstromen)
p.ram.blend = { SW1: 0.7, SW3: 0.3 };
```

Elke brandstof geeft terug: LHV/HHV, stoichiometrische lucht (kg/kg, Nm³/kg, Nm³/Nm³), char/vluchtige fractie,
waarschuwingen (normalisatie, HHV-afwijking, LHV < 0). Standaardbibliotheek:

| id | brandstof | fase | LHV |
|---|---|---|---|
| SW1 | gevaarlijk vast afval (mix) | vast | 14,0 MJ/kg |
| SW2 | papierrejet Blue Paper (uit LHV 14,35 @ 37 %) | vast | 14,35 MJ/kg |
| SW3 | verontreinigde grond/verpakking | vast | 2,4 MJ/kg |
| PKG | vat met solventresidu (instructeurspakket) | vast | 26,7 MJ/kg |
| LHC | HiCal solventen (tolueen, xyleen, aceton, …) | vloeibaar | 28,5 MJ/kg |
| LLC | LoCal waterig afval | vloeibaar | 1,7 MJ/kg |
| SLU | slib | vloeibaar | 4,5 MJ/kg |
| NG | aardgas (9,65 Nm³ lucht/Nm³, FD part 10: 9,6) | gas | 36,2 MJ/Nm³ |
| WG | afvalgas / ventgas | gas | 4,0 MJ/Nm³ |

## Architectuur (Model – View – Controller)

```
src/
  model/
    process/        procesmodel (de fysica), één eenhedenstelsel: °C, kPa/Pa, kg/s, kmol/s (Vec)
      core/         eenheden, spline, geometrie, transmitters
      thermo/       Shomate-thermo, formules, brandstoffen (FuelLibrary), compounds.json
      gas/          druknetwerk (GasNetwork), drukknopen, kleppen, gaszones
      kiln/         kiln, bekleding, aandrijving, natte ontslakker, lansen
      feed/         Struga-voeding (feed.ts), RAM van de referentie-installatie
      burner/       B-02001: vlam (flame.ts), gasklep, brandstoftrein (burnerSkid.ts); SupportBurner (SCC)
      plant/        RotaryKilnPlant (alles samen), ontwerpgegevens, tijdelijke basisregeling
    control/        regelsysteem zoals DeltaV: AI, PID, DC, EM, SEQ-02001 (BMS), alarmen, journaal, historian
  controller/       simulator.ts (klok, snelheid, pauze, laden), kilnWorld.ts (P&ID-tags ↔ procesmodel ↔ regelsysteem)
  training/         scenario-engine, scenario's K1–K4 met gidsen, alarmhulp
  view/             DeltaV Live-schermen, faceplates, trends, instructeurspaneel, modelmonitor, CSS
  main.ts
```

| MVC | Map | Rol |
|---|---|---|
| **Model** | `model/process/` | wat er fysisch gebeurt (verbranding, warmte, druk, voeding) |
| **Model** | `model/control/` | het gesimuleerde regelsysteem: wat de echte DCS/SPLC zou doen |
| **Controller** | `controller/` | zet de tijd vooruit en verbindt de DCS-tags met het procesmodel |
| (taak) | `training/` | scenario's, beoordeling, gidsen |
| **View** | `view/` | tekent en vangt klikken op; rekent niets |

**Regel: pijlen wijzen alleen naar beneden** (view → training → controller → model). `model/process` en `model/control`
importeren niets buiten zichzelf. `tests/architecture.test.ts` bewaakt dit.

Let op het woord "controller": in MVC is dat de map `controller/`. De PID-regelaars en sequenties (in de procesindustrie
ook "controllers") zitten in `model/control/`, want ze maken deel uit van de gesimuleerde installatie.

De SCC, secundaire lucht, FGR, ontslakker en lansen draaien nog op de tijdelijke basisregeling
(`model/process/plant/basicControl.ts`) tot hun P&ID's er zijn.

## Theorie → code

| Onderwerp | Bron | Module | Wat |
|---|---|---|---|
| Gasthermodynamica | NIST (via Combus) | `thermo.ts` | Shomate cp/h voor O2, N2, CO2, H2O, SO2, HCl, HF, CO, H2, CH4, roet; reactiewarmte via LHV (energiebalans sluit op de LHV) |
| Gasfase-oxidatie | – | `thermo.ts`, `zone.ts` | oxidatiefractie = menging (zuurstofbalans, gladde min-functie) × ontsteking (520–760 °C, ook door hete bekleding) → OXI/REDU ontstaat vanzelf |
| Brandstoffen | Leiddraad EFW-sheet, Channiwala-Parikh, Combus | `fuel.ts`, `formula.ts` | samenstelling ↔ LHV, copy composition, opsplitsing in char + vluchtige pool → CO/CH4/H2/roet/HCl/HF/SO2/N2 met sluitterm |
| Verblijftijd vaste stof | OPLEIDING p. 38 (Brunner) | `kiln.ts` | τ = 1,77·√β·Z·L/(S·N·D); vullingsgraad R = 100·F·T/V |
| Devolatilisatie | Lombardi et al. 2013, tabel 2 | `kiln.ts` | Arrhenius per brandstof aan het bedoppervlak, begrensd door de warmtestroom naar het pyrolysefront |
| Charverbranding | – | `kiln.ts` | C + ½O2 → CO, kinetiek in serie met O2-stofoverdracht naar het tuimelende bed |
| Warmteoverdracht kiln | Lombardi (straling gas/wand/vaste stof) | `kiln.ts` | gasstraling (zie Straling), regeneratief contact onder het bed, axiale straling in de trommel, interne recirculatie (wervel, braindump) |
| Straling | Seghers-VBA (TRADEBE EFW-sheet): FDBR-Handbuch, VDI-Wärmeatlas, Incropera | `radiation.ts` | `epsgas`/`absgas` (CO2/H2O), `vlem` (lichtgevende vlam), `epsstof` (stof), `emslak`/`emalo`/`emsic` (wanden); q = σ·(ε_w+1)/2·(ε_g·Tg⁴ − α_g·Tw⁴); getoetst tegen de VBA zelf (`tests/radiation.vba.json`) |
| Bekleding + mantel | Braindump (tabel radiation losses) | `wall.ts` | meerlaagse 1D-geleiding (impliciet), mantelverlies uit de tabel (horizontale cilinder / verticaal) |
| Naverbranding | Braindump SCC, PD §4 | `zone.ts` | DC onder (kiln-gas, SCA, FGR onder), DC boven (SBU, FGR boven, lansen), SCC-effectieve zone; verblijftijd ≥ 2 s |
| Steunbranders | FD 2181-439-CL-02.10 | `burner.ts` | gastrein met drukken PT-x003/5/7 (lektest), piloot + ontsteking, vlamstabiliteit (λ), zelfontbranding > 750 °C, vlamscanner |
| Lansen | Cleanco Part III (LHK, LLK, LSK, LHS, LLS) | `lance.ts` | pomp + FV + HV + nozzle, verneveling (kwaliteit → druppels op het bed of in de WAC), verstopping |
| RAM-feeder | PD §2, FD part 1 | `ram.ts` | band, chute (LL/H/HH), valdeuren, pusher, kiln-deur, hydraulische vergrendeling AA/BB, brand + bluswater |
| Ontslakker | PD §4.5, FD part 3 §4 | `wac.ts` | waterslot, verdamping, suppletie LV-2342, ketting + blokkering, container |
| Aandrijving | PD §3.1 | `drive.ts` | 2 motoren (1 motor: niet herstarten), rotatie-/scheefloopdetectie, koppel |
| Drukken/debieten | PressNode/Valve (HDPE-OTS) | `gasnet.ts` | impliciet gasnet met Newton-iteraties: KCA, SCA, FGR, ID-fan, branderventilatoren, lekken, openingen |

## Referentie-installatie (`src/model/process/plant/design.ts`)

Kiln Ø 3,0 × 12,5 m (L/D 4,2), helling 1,5°, 0–1 rpm (normaal 0,4 → τ ≈ 73 min), bekleding 250 mm dense + 50 mm isolatie.
DC 4 × 4 m (onder 64 m³, boven 48 m³), SCC-effectieve zone 128 m³. KCA ≈ 24 000 Nm³/h, SCA ≈ 15 000 Nm³/h, FGR ≈ 20 000 Nm³/h
(binnen de meetbereiken van Blue Paper), branders 450 Nm³/h aardgas (≈ 4,5 MW), λ_brander 1,2.
Tags volgen de Blue Paper FD's; tags met "(OTS-tag)" en de lansen (145-32xx) zijn **OTS-toewijzingen → nakijken**.

**Normaal bedrijf** (`normalOperation()`, 3000 kg/h SW1 + 300 kg/h LHC in de SCC, λ_kiln 1,6):
kiln front ≈ 830 °C / uitlaat ≈ 1100 °C, −1,4 mbar, vuur op ≈ 2 m, LOI ≈ 2 %; SCC ≈ 1100 °C, O2 ≈ 8,6 % nat, CO < 1 ppm,
verblijftijd ≈ 2,6 s; ≈ 35 000 Nm³/h rookgas; energiebalans sluit op ≈ 0,3 %.

## Tests (`npm test`)

- **thermo**: NIST-enthalpieën, inverse T-oplossing, oxidatie = LHV
- **brandstoffen**: aardgas 9,6 Nm³/Nm³ (FD part 10), Blue Paper 14,35 MJ/kg via copy composition, tolueen uit de databank,
  energiesluiting van de opsplitsing, wijzigen tijdens bedrijf, HHV-override, validatie
- **kiln/bekleding**: Brunner-voorbeeld (12,5 min) en vullingsgraad (10,5 %) uit de OPLEIDING, braindump-criteria, mantelverliestabel
- **branders**: lektest 1 en 2 (50/250 mbar), piloot → hoofdvlam, defecte piloot = onverbrand gas, zelfontbranding, scanner-malfunctie
- **installatie**: energiebalans < 1 %, bedrijfsvensters, alle tags eindig, 2oo3-faalmodes, trip KCA → REDU, trip ID-fan → overdruk,
  waterslot WAC weg → valse lucht, natter afval → slechtere uitbrand, pakket → T-piek/O2-dip, lans verstopt, verneveling weg,
  hydraulische vergrendeling, kiln-deur + valdeuren open, kiln niet herstartbaar met 1 motor, %LEL bij gas zonder vlam

## Bekende vereenvoudigingen / volgende stappen

- Geen NOx/SNCR, geen ketel/rookgasreiniging (rand: 200 °C, vaste weerstand). FGR-samenstelling = SCC-uitlaat.
- Gas quasi-stationair per zone (verblijftijd seconden); traagheid zit in bed en bekleding. Eén tijdstap vertraging tussen verbranding en drukken (dt ≤ 1 s).
- Het vuur in de kiln is bistabiel: te veel koude primaire lucht of te nat afval verschuift het vuur naar het einde (zoals PD §2.1 beschrijft).
  Dat is didactisch gewenst, maar de parameters (recirculatie, pyrolysefront) zijn ingeschat en verdienen kalibratie op bedrijfsdata.
- `basicControl.ts` is géén DCS: geen OXI/REDU-omschakeling, geen purge/lektest-sequentie, geen alarmen. Volgende stap: DCS-laag
  uit HDPE-OTS porteren, SFC's uit FD part 0–3 en 10, BMS-scherm, daarna de procesbeelden.
- Nog geen snapshots/IC-opslag (komt met de scenario-engine).
- De steunbranders B-02001 / B-04001 stoken LFO (6 MW elk) volgens P&ID 0005/0006; P&ID 0018 (distributie) ontbreekt nog: vaste aanvoerdruk.
- De vulgraad van de kiln (≈ 1 % bij 2 t/h) ligt onder het ontwerpvenster 3–12 %: het bedmodel verdient kalibratie op Struga-data.
