# Operator Training Simulator – Rotary kiln (procesmodel)

Webgebaseerde OTS (TypeScript, Vite) voor een draaitrommeloven voor afvalverbranding, opgebouwd zoals
[HDPE-OTS](https://github.com/av4181/HDPE-OTS): **procesmodel → DCS-laag (DeltaV Live-look) → scenario's/instructeur → HMI**.
Deze versie (v0.1) bevat **alleen het procesmodel** plus een tijdelijke basisregeling om het model te testen. De HMI's en de
DCS-laag (incl. een **apart BMS-scherm** voor KBU/SBU) volgen.

Scope: **voedingssysteem** (RAM-feeder, vloeistoflansen, afvalgas), **rotary kiln**, **ontslakkingskamer + naverbrandingskamer (SCC)**
en **asafvoer (natte ontslakker/WAC)**. Ketel en rookgasreiniging zijn een randvoorwaarde (weerstand + ID-fan, 200 °C).

```
npm install
npm run dev       # modelmonitor in de browser (http://localhost:5174)
npm test          # vitest (39 tests, ≈ 45 s)
npm run demo      # normaal bedrijf + samenstellingswijziging tijdens bedrijf
npm run tags      # genereert docs/TAGS.md (alle tags + malfuncties)
npm run typecheck
```

## Modelmonitor (`npm run dev`)

Een tijdelijke ingenieursweergave (`index.html` + `src/main.ts`), géén DCS-HMI. Je ziet het temperatuurprofiel van de kiln, een trend,
de proceswaarden (via de tags) en de bediening van de basisregeling. Verder kun je malfuncties zetten en de samenstelling van elke
brandstof aanpassen (elementair of per component, of "copy composition" uit een LHV). Kies eerst **Koude installatie** of
**Normaal bedrijf** (3 h voorsimuleren, ≈ 10 s) en druk dan op **▶ Start**.

## Brandstoffen met eigen samenstelling

Vast, vloeibaar en gasvormig, allemaal in één `FuelLibrary` (`src/model/fuel.ts`), **tijdens de simulatie aanpasbaar**:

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

## Architectuur

| Laag | Map | Inhoud |
|---|---|---|
| 1. Procesmodel | `src/model/` | thermo, brandstoffen, kiln, gaszones, branders, lansen, RAM, WAC, aandrijving, ventilatoren/gasnet, bekleding, instrumenten |
| Installatie | `src/plant/` | `RotaryKilnPlant` (koppeling + tag-IO + malfuncties + KPI's), `design.ts` (ontwerpdata), `scenarios.ts` (koude/normale begintoestand) |
| Tijdelijk | `src/plant/basicControl.ts` | stand-in regeling (PI-lussen, minimale burner-sequentie, RAM-cyclus) – **wordt vervangen** door de DCS-laag uit HDPE-OTS |
| 2. DCS | (volgt) | DeltaV-blokken, SFC's (main sequence, RAM, KILN, KCA, SCA, FGR, WAC), BMS KBU/SBU met lektest/purge/ontsteking |
| 3. Scenario's/HMI | (volgt) | procesbeelden, apart BMS-scherm, instructeur |

Regel (zoals HDPE-OTS): de DCS praat alleen via de **tag-IO** (`plant.read/write`): AI/DI lezen, AO/DO schrijven
(233 tags, zie `docs/TAGS.md`). Interne modelvariabelen (`plant.kpi`) zijn voor instructeur en tests.

## Theorie → code

| Onderwerp | Bron | Module | Wat |
|---|---|---|---|
| Gasthermodynamica | NIST (via Combus) | `thermo.ts` | Shomate cp/h voor O2, N2, CO2, H2O, SO2, HCl, HF, CO, H2, CH4, roet; reactiewarmte via LHV (energiebalans sluit op de LHV) |
| Gasfase-oxidatie | – | `thermo.ts`, `zone.ts` | oxidatiefractie = menging (zuurstofbalans, gladde min-functie) × ontsteking (520–760 °C, ook door hete bekleding) → OXI/REDU ontstaat vanzelf |
| Brandstoffen | Leiddraad EFW-sheet, Channiwala-Parikh, Combus | `fuel.ts`, `formula.ts` | samenstelling ↔ LHV, copy composition, opsplitsing in char + vluchtige pool → CO/CH4/H2/roet/HCl/HF/SO2/N2 met sluitterm |
| Verblijftijd vaste stof | OPLEIDING p. 38 (Brunner) | `kiln.ts` | τ = 1,77·√β·Z·L/(S·N·D); vullingsgraad R = 100·F·T/V |
| Devolatilisatie | Lombardi et al. 2013, tabel 2 | `kiln.ts` | Arrhenius per brandstof aan het bedoppervlak, begrensd door de warmtestroom naar het pyrolysefront |
| Charverbranding | – | `kiln.ts` | C + ½O2 → CO, kinetiek in serie met O2-stofoverdracht naar het tuimelende bed |
| Warmteoverdracht kiln | Lombardi (straling gas/wand/vaste stof) | `kiln.ts` | grijs-gasstraling, regeneratief contact onder het bed, axiale straling in de trommel, interne recirculatie (wervel, braindump) |
| Bekleding + mantel | Braindump (tabel radiation losses) | `wall.ts` | meerlaagse 1D-geleiding (impliciet), mantelverlies uit de tabel (horizontale cilinder / verticaal) |
| Naverbranding | Braindump SCC, PD §4 | `zone.ts` | DC onder (kiln-gas, SCA, FGR onder), DC boven (SBU, FGR boven, lansen), SCC-effectieve zone; verblijftijd ≥ 2 s |
| Steunbranders | FD 2181-439-CL-02.10 | `burner.ts` | gastrein met drukken PT-x003/5/7 (lektest), piloot + ontsteking, vlamstabiliteit (λ), zelfontbranding > 750 °C, vlamscanner |
| Lansen | Cleanco Part III (LHK, LLK, LSK, LHS, LLS) | `lance.ts` | pomp + FV + HV + nozzle, verneveling (kwaliteit → druppels op het bed of in de WAC), verstopping |
| RAM-feeder | PD §2, FD part 1 | `ram.ts` | band, chute (LL/H/HH), valdeuren, pusher, kiln-deur, hydraulische vergrendeling AA/BB, brand + bluswater |
| Ontslakker | PD §4.5, FD part 3 §4 | `wac.ts` | waterslot, verdamping, suppletie LV-2342, ketting + blokkering, container |
| Aandrijving | PD §3.1 | `drive.ts` | 2 motoren (1 motor: niet herstarten), rotatie-/scheefloopdetectie, koppel |
| Drukken/debieten | PressNode/Valve (HDPE-OTS) | `gasnet.ts` | impliciet gasnet met Newton-iteraties: KCA, SCA, FGR, ID-fan, branderventilatoren, lekken, openingen |

## Referentie-installatie (`src/plant/design.ts`)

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
- De repo `thermal-oxidizer-ots` was niet bereikbaar; de opbouw volgt HDPE-OTS, de verbrandingsrekening Combus.
