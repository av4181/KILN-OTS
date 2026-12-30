# Rookgasreiniging (FGT) – fysica

Referentie: de technische specificatie van een FGT-pakket (quench, polishing scrubber), Dry_Reactor_Sizing, Baghouse_Filter_Sizing. Rekenvoorbeelden:
Calculation_quenchwater (energiebalans quench), Rookgassen_MF (RRA-tool: stoichiometrie kalkhydraat), FGC-ketenrekening
(Ketenrekening: NTU-wassers, rendementen per apparaat). `design_degasser_tool` is een flasher voor een PP-proces en
hoort niet bij de rookgasreiniging.

Code: `src/model/process/fgt/`, tests: `tests/fgt.test.ts`. Alleen fysica: regelaars, sequenties en interlocks komen later
in de controllerlaag (de tests gebruiken eenvoudige PI-lussen in `tests/helpers/fgtLoops.ts`). De generieke
pulse-jet-sequencer staat in `src/model/control/pulseSequencer.ts`.

## Keten

```
ketel (~300–400 °C) → GCT gaskoeltoren (195 °C) → R droge reactor (Ca(OH)2 + NaHCO3) → F doekenfilter (6 compartimenten)
   → GGH1 E-12001 ruwe zijde (~135 °C) → T-12002 quench (~64 °C) → R-12001 caustic scrubber (NaOH)
   → GGH1 schone zijde (~105 °C) → [GGH2/SCR P&ID niet in het model] → ID-fan F-14001 → schouw T-14001
        ↑                                                   │ spui (geleidbaarheid)
        └──────── buffertank ← industriewater ──────────────┘
```

Bewust weggelaten: de gas/gas-warmtewisselaar en de DeNOx/SCR.

**Actieve kool** (FIC-46033, standaard 5 kg/h zoals referentie) adsorbeert dioxines en kwik. Dat gebeurt in vlucht en vooral
op de koek: NTU = k·m_kool/Q, met k = 20 (PCDD), 12 (Hg2+) en 6 (Hg0) m³/(kg·s).
- Met 5 kg/h: dioxines 2 → ~0,01 ng I-TEQ/Nm³ en Hg 0,2 → ~0,01 mg/Nm³.
- Zonder kool: dioxines ~0,6 ng, boven de grens van 0,1 ng.
- Het brand- en hotspotrisico van kool in het filter is nog niet gemodelleerd.

Ons rookgasdebiet (~34 000 Nm³/h, warme plant) valt binnen het werkgebied van de referentie (27 000–50 000 Nm³/h); de afmetingen zijn
dus ongewijzigd uit referentie overgenomen.

## Rookgasstroom (`stream.ts`)

Gasvector zoals overal in het model (O2, N2, CO2, H2O, SO2, HCl, HF, … in kmol/s) plus:

| spoor | eenheid | bron aan de inlaat (`fgtInlet`) |
|---|---|---|
| SO3 | kmol/s | 2 % van het SO2 |
| HBr | kmol/s | 139 mg/Nm³ (referentie tabel 6) |
| Hg0 / Hg2+ | kg/s | 0,2 mg/Nm³, 80 % geoxideerd |
| PCDD/F | ng I-TEQ/s | 2 ng/Nm³ |
| stof | kg/s per soort | vliegas 3000 mg/Nm³ + reactieproducten + sorbens + zouten |

Emissies in mg/Nm³ droog bij 7 % O2 (referentie; instelbaar, EU 2010/75 gebruikt 11 %).

## Gaskoeltoren (`gct.ts`)

- Ø 4,1 × 27 m (afgeleid: v < 2 m/s, ≥ 12 s verblijftijd nominaal), 12 cellen in serie (plugstroom), 4 lansen + 2 reserve.
- **Druppels:** D32 uit de lucht/waterverhouding van de tweestofslans: D32 = 45 µm·(0,35/ALR)^0,6 (max 400 µm),
  Rosin-Rammler-verdeling in 8 klassen. Verdamping met de **d²-wet**; de druppel valt met gassnelheid + valsnelheid.
  Bereikt een druppel de bodem voor hij verdampt is, dan is dat **natte bodem** (aankoeking, corrosie).
- **Gas:** per cel een impliciete energiebalans met holdup: dode tijd ≈ verblijftijd (~13–18 s) voor de
  temperatuurregeling.
- **Wand:** per cel staal + isolatie, sporenverwarming in de onderste 4,5 m (≥ 160 °C). Kleinste wandmarge tegenover het
  bepalende zuurdauwpunt (H2SO4 uit SO3, HCl, water) als uitgang.
- **Spui van de scrubber** gaat mee door de lansen: het water verdampt, de zouten worden stof; overmaat zuur komt als HCl
  vrij. Noodkoeling: aparte noodwatertank met grove drukverstuiving.
- Controle: 300 → 140 °C voor 17 000 Nm³/h vraagt 1404 kg/h water (Calculation_quenchwater: 1368 kg/h, +2,6 %).

## Droge sorptie (`sorbent.ts`, `dryReactor.ts`)

Reacties met **kalkhydraat** (CaCl2, CaSO3/CaSO4, CaF2, CaBr2) en **bicarbonaat** (eerst thermische activering
2 NaHCO3 → Na2CO3 + CO2 + H2O, dan NaCl, Na2SO4, NaF, NaBr), met de bijbehorende H2O/CO2/O2 in het gas.

Kinetiek per zuur j: NTU_j = Σ k_sj·φ_s(X)·B_s·E en η_j = 1 − e^(−NTU_j). Daarbij is:
- B de beschikbare equivalenten (in vlucht eq/s, op de koek eq);
- E de blootstelling (τ/Q in vlucht, 1/Q op de koek);
- φ(X) = (1 − X/Xmax)^p de rem van de productlaag.

| | kalk | bicarbonaat |
|---|---|---|
| k HCl [m³/(eq·s)] | 0,04 | 0,30 |
| k SO2 | 0,005 | 0,14 |
| Xmax | 0,6 | 0,9 |
| temperatuur/vocht | beter bij lage T en meer H2O | activering Arrhenius (t½ ≈ 1 s bij 190 °C) |

Gekalibreerd op 190 °C, referentie-gas:
- bicarbonaat NSR ≈ 1,15 geeft ≥ 90 % HCl en SO2 (referentie: de droge trap haalt 90 %);
- kalk SR 1,5 geeft HCl 94 % en SO2 ~40 %; SR 3 geeft HCl > 99 % en SO2 ~70 %.

Venturireactor Ø 1,6 m (binnen) / 2,6 m (buiten), 17,5 m hoog: verblijftijd ≈ 3,5 s (≥ 2 s).

## Doekenfilter (`baghouse.ts`)

- 6 compartimenten × 12 rijen × 13 zakken Ø150 × 6 m = 2647 m², filtratiesnelheid 0,56 m/min nominaal,
  0,67 m/min met 5 compartimenten.
- **Darcy per rij:** ΔP = μ/μref·(K1 + K2·w)·v, met K1 = 6·10⁴ Pa·s/m en K2 = 1,5·10⁵ 1/s. Alle rijen staan parallel,
  dus de flow verdeelt zich naar de weerstand.
- **Puls:** neemt 80 % van de koek van één rij weg naar de trechter. De ΔP vormt een zaagtand tussen het start- en
  stopniveau van de sequencer (1500/1300 Pa).
- **De koek is de echte reactor:** het sorbens dat erop ligt reageert verder. Daardoor werkt een extra dosis vertraagd
  en komt er na een puls even een emissiepiek.
- **Stofdoorslag:** 1,5·10⁻⁴ × (1 + 4·e^(−t/60 s)) na een puls. Een gescheurde zak is een bypassfractie.
- Mantel per compartiment met warmtecapaciteit. Een compartiment buiten dienst koelt af (dauwpunt), en hete lucht kan
  voorverwarmen. Trechters: niveau en afvoer door de draaisluizen.
- Elementbalans (Cl, S, F, Br, Na) sluit binnen 1 % (test).

## Waterchemie (`aqueous.ts`)

Ladingsbalans voor de pH met:
- H2SO3/HSO3⁻/SO3²⁻, HSO4⁻/SO4²⁻, HF/F⁻, H2CO3*/HCO3⁻/CO3²⁻ en Kw;
- temperatuurafhankelijkheid via van 't Hoff, Kw via Harned-Owen (pKw 60 °C = 13,0);
- Henry voor SO2 en CO2.

Geleidbaarheid uit de molaire geleidbaarheden van de ionen. De redoxpotentiaal is een OTS-kalibratie: 150 mV bij pH 7
en 1 mmol/kg S(IV), −40 mV per pH-eenheid en −60 mV per decade S(IV). Toetsen aan de inbedrijfstellingsdata.

## Verzadigingsquench en polishing scrubber (`scrubber.ts`)

- **Quench** (Ø 1,5 m, Δp ~5 mbar): het gas koelt naar de vloeistoftemperatuur met rendement
  1 − e^(−3·√(L/L_ref)) en neemt vocht op tot verzadiging. De vloeistoftemperatuur zakt vanzelf naar de adiabatische
  verzadiging: ~64 °C bij 185 °C inlaat. referentie meldt 61 °C, maar met een warmtewisselaar ervoor die tot 119 °C koelt.
  **Recirculatie weg → > 95 °C op de FRP-scrubber.**
- **Kolom** (Ø 3,6 m, 4 m pakking van 2", 1,8 m/s, 20 m³/m²h, L/G ≈ 3, ~51 % flooding):
  y_uit = y* + (y_in − y*)·e^(−NTU_j), met NTU_ref 6 en schaling met (G)^−0,3 en (L)^0,4.
  - SO2 gaat met een evenwichtsdruk uit de vloeistof, dus pH-afhankelijk: bij pH 4 duidelijk slechter dan bij pH 7 (test).
  - SO3-nevel wordt slecht afgevangen (f = 0,08).
  - CO2 wisselt traag uit; bij hoge pH kost dat NaOH.
- **Vloeistof:** watermassa, ionentotalen en temperatuur. Dosering NaOH 25 % (pH), NaHSO3 38 % (redox), onthard water
  (niveau) en spui (geleidbaarheid). De sump heeft een overloop.
  - **Sulfietoxidatie** is begrensd door de O2-overdracht: r = r_max·S(IV)/(K_s + S(IV)), r_max 0,09 mol/s, K_s 0,02 mol/kg.
    Bij het lage sulfietgehalte van deze polishing scrubber is dat praktisch de vroegere eerste orde (r_max/K_s ≈ k·M).
    Bij een hoog belaste SO2-wasser bouwt het sulfiet zich op, zodat de SO2-emissie sterk van de pH afhangt.
  - **Stofeigenschappen** (`thermo/brine.ts`, `thermo/naoh.ts`): dichtheid van de vloeistof uit schijnbare molaire
    volumes (NaCl, Na2SO4 voor S(IV)+S(VI), Na2CO3); het niveau is volume/oppervlak en FSA-12003, FIA-12004 en
    FIC-12005 rekenen met die dichtheid. De wateractiviteit (NaCl-equivalent) verlaagt het verzadigingsvocht boven de
    vloeistof. De verdunningswarmte van de 25 %-loog en de cp van de loog gaan in de energiebalans.
- **Kalibratie** aan een andere, hoger belaste SO2-wasser (BETE-studie 2013: Ø 4,5 m, 2,6 m Raschig Super-Ring, 382 t/h,
  ~2800 mg/Nm³ SO2 in). Met dezelfde NTU-formule (NTU ≈ 5,1) en speciatie volgt het model de gemeten SO2-emissie tussen
  pH 6,8 en 7,25 binnen 6 mg/Nm³ rms, bij S(IV) ≈ 1,35 mol/kg. Drukval en flooding getoetst aan de GPDC (Strigle/Kister):
  flooding F0 = 4,1 Pa^½, helling 0,0076 per m/h (±3 % voor 5…40 m/h); de drukval van het model ligt 10–25 % boven de
  GPDC en blijft op de 10 mbar uit de specificatie afgestemd. De quench volgt de adiabatische verzadiging.
- **Buffertank** (10 m³): de spui en het industriewater gaan met een constant debiet naar de gaskoeltoren.

## Toetsing aan de rekenbladen (december 2026)

Bladen: Flue_Gas_Cleaning_Train (RRA-ontwerptool, kalkhydraat in een circulerende droge reactor), Calculation_quenchwater,
deltap_water_quench (lansmondstuk) en 800004R1 Stoichiometric Correction (reagenscorrectie van een andere droge installatie).
Het zijn andere installaties: ze dienen voor de orde van grootte en de trends, niet als setpunten.

| Onderwerp | Blad | Model | Oordeel |
|---|---|---|---|
| Waterbehoefte quench | RRA: V·1,4 kJ/(Nm³K)·ΔT / (2300 + 4,19·90) (+10 %); Calculation_quenchwater 1368 kg/h | warme plant 27 300 Nm³/h, 362 → 195 °C: 2311 kg/h (RRA 2379 kg/h, −3 %); 17 000 Nm³/h 300 → 140 °C: 1404 kg/h (+2,6 %) | in orde |
| Watersdauwpunt | RRA (Magnus 241,2 / 17,5043) 54,77 °C bij 15,8 % H2O | IF97 54,78 °C | identiek |
| Lansmondstuk | 1700 kg/h door Ø 4,65 mm (α 0,8) bij 6 bar Δp → kv 0,19 kg/s/√bar | kv 0,25 kg/s/√bar (≈ Ø 5,3 mm), ± 540 kg/h per lans bij 3 bar | plausibel |
| Kalk: HCl | RRA (circulerend, 135 °C): λ 1,48 voor 94,6 %, 1,65 voor 98 % | eenmalige doorgang, 140 °C: SR ± 2,0 voor 95 % | in orde (zonder recirculatie hoger) |
| Kalk: SO2 | RRA: λ_SO2 ×2 boven 100 °C; 68 % bij λ ≈ 3 | 140 °C, SR 3,3: 60 % | in orde |
| Temperatuur | Grundon: reagens ×1,149 bij 150 i.p.v. ≤ 142 °C | reagens voor 95 % HCl: ×1,06 bij 150, ×1,12 bij 160, ×1,34 bij 190 °C (t.o.v. 140) | zelfde richting, model vlakker rond 150 °C |
| Vocht | Grundon: ×0,945 bij 20 %, ×0,925 bij 25 % H2O (t.o.v. 15 %) | ×0,963 resp. ×0,95 | in orde |
| Deellast | Grundon: +10 % reagens bij 70 % debiet | geen toeslag (langere verblijftijd compenseert) | verschil, aanvaardbaar |
| Actieve kool | RRA: 96 mg/Nm³ voor 97 % (Hg, Cd/Tl, PCDD) | 5 kg/h ≈ 180 mg/Nm³ → Hg 95 %, PCDD 99,5 % | in orde |
| Drukval | RRA: absorber 17 mbar (circulerend bed), doekenfilter 15 mbar | venturireactor 3 mbar, filter 7–15 mbar (zaagtand) | ander reactortype; filter in orde |
| Reststof | RRA: Cl (als Cl2) ≤ 20 % van de reststof (CaCl2 is hygroscopisch) | niet bewaakt | kandidaat voor een alarm |

**Gecorrigeerd:** het luchtdebiet per lans was een kritische (gesmoorde) stroming m ∝ (p + 1), ook bij 0 barg: zonder
perslucht bleven de druppels dan ± 100 µm. Nu isentroop: kritisch boven ± 0,9 barg, subkritisch daaronder en nul bij
0 barg. Zonder verstuivingslucht spuit de lans als drukmondstuk (D32 ± 400 µm) en bereikt ± 900 kg/h water de kegel
(natte bodem, LI-09016). Boven 1 barg verandert er niets.

**Kalksilo: bodemvibrator.** M-16020 vult de doseertrechter T-16002 als LS-16010 geen product meer ziet. Zonder
minimale looptijd schakelde hij op het laagniveau aan en uit: bij volle dosering (300 kg/h) ± 4 starts per minuut, en
met de stootstroom van elke directe start (6 × In) sprak de thermische motorbeveiliging (49) na ± 20 min aan. De trechter
liep dan leeg en de kalk viel stil, terwijl LSD op STARTED bleef. Nu draait de vibrator na een start minstens 180 s
(± 50 kg): enkele starts per uur.

## Keten (`train.ts`) en resultaat

`FgtTrain.stepGas(dt, rookgas uit de ketel)` voegt de sporen toe en stapt alle apparaten. De spui gaat met één stap
vertraging naar de koeltoren.

**referentie-nominaal, met eenvoudige lussen:**
- GCT 195 °C;
- bicarbonaat geregeld op SOx na het filter;
- pH 7, niveau, geleidbaarheid en redox geregeld;
- actieve kool 5 kg/h.

| | HCl | SOx | HF | stof | Hg | PCDD/F |
|---|---|---|---|---|---|---|
| na doekenfilter [mg/Nm³ 7 %] | 0–50 | 200–700 | < 5 | 3–5 | ~0,015 | ~0,01 ng |
| schouw | < 0,1 | 1–5 | < 0,01 | ~0,6 | ~0,007 | ~0,01 ng |
| zonder actieve kool, schouw | | | | | 0,04 | ~0,6 ng |
| referentie-grens | 10 | 50 | 1 | 10 | | 0,1 ng |

Totale drukval GCT → scrubberuitlaat: ~3,3–3,9 kPa bij het referentie-debiet (zit nu in het gasnetwerk, zie hieronder).

**Met het echte rookgas van onze warme plant** (386 °C, ~34 000 Nm³/h, HCl ~3400 / SOx ~1600 mg/Nm³ bij 7 %):
- GCT: ~3,1 t/h water;
- bicarbonaat: ~190 kg/h bij een SOx-setpunt van 400 mg/Nm³;
- schouw: HCl 0,03, SOx 2 en stof 0,3 mg/Nm³.

## Koppeling aan de plant (`kilnWorld`, `controller/fgtUnit.ts`)

- **Gasnetwerk:** SCC → `BOILER` (ketel, av 0,5) → knoop `BOIL.OUT` → `FGT` → knoop `IDF` → ID-fan.
  - De weerstand `FGT` volgt elke ketelstap (2 s) uit de berekende FGT-drukval: av = m/√(ρ·Δp), gefilterd.
  - De zaagtand van het doekenfilter is zo zichtbaar in de drukken. Warme plant: ketel ~19–24 mbar, FGT ~22–31 mbar,
    ID-faninlaat ~−40…−55 mbar, ID-fan ~65–75 %.
  - Zonder FGT-model (losse plant) blijven beide vaste weerstanden in serie gelijk aan de vroegere 0,34.
- **ID-fan:** zuigt het natte, koude gas na de scrubber aan (~67 °C, dichter). De massa die de FGT toevoegt (~2 kg/s
  verdampt water en lucht) gaat als bron `FGT.GAIN` naar de ID-fan.
- **FGR:** zuigt nu aan bij de ketelui­tlaat (`BOIL.OUT`), dus droog en heet gas, zoals vroeger.
- **DCS-regelingen**. De quench volgt de P&ID. De andere delen hebben nog tags in generieke stijl
  (sectie 46), tot hun P&ID's er zijn.

  | Deel | Regelingen en tags |
  |---|---|
  | EV cooler T-09001 | TICA-09006 (feedforward op inlaatgas) → TCV-09001…09004 (FO); per lans FICA/PIA/FIA/PI; PCV-09002 lucht (4 barg); M-09001 draaischuif, LAH-09002 |
  | T-09002 + P-09001-A/B | LIAS-09001: XV-09001 industriewater (OSBL) aan < 40 %, dicht > 70 %; PICAS-09014 → spillback PCV-09001 (7 barg); SLL stopt de pompen, lage persdruk start de reservepomp |
  | Droge reactor | FIC-46030 kalk, FIC-46031 bicarbonaat in CAS van AIC-46032 (SOx na het filter), FIC-46033 kool |
  | Doekenfilter S-11001 | P&ID: PDIS-11007, compartimentkleppen, offline reiniging, asafvoer C-11001…09 (zie onder) |
  | GGH / quench / scrubber | P&ID, zie § GGH, quench en scrubber hieronder |
  | Spui | scrubberspui → T-09002 (lanswater van de EV cooler), overloop → IPW |
  | ID-fan + schouw | P&ID, zie § ID-fan en schouw hieronder |

- **Noodwater:**
  - EV cooler: geen noodwater op P&ID; de bescherming is de SIS.
  - Quench: UIC-12001 opent XV-12001/XV-12002 (noodwatertank T-12001) boven 85 °C (UY-12001), bij FSA-12003 SLL of zodra geen quenchpomp meer loopt.
- **SIS → noodschoorsteen** (via de SCC-vrijgave, zoals de ketelbeveiliging): TIAS-09008 uitlaat EV cooler
  > 260 °C (2oo3 TIA-09005A/B/C, 5 s) en quenchuitlaat > 95 °C (2oo3, 10 s).
- **Begintoestand:**
  - warm: de FGT loopt 30 min in op typisch ketelgas vóór de plant begint te tikken, en de PID's worden stootvrij gezet;
  - koud: alles op omgevingstemperatuur, pompen en regelingen in bedrijf.
- **Trendgroepen** QUENCH en FGT. **Display** QUENCH (L2, `view/fgtDisplays.ts`), nog niet op het overzicht.
- **Waterbalans T-09002:** de scrubberspui (~1,5 kg/s) is groter dan het lanswater (~0,8–1,1 kg/s). Het vat staat
  daarom normaal op de overloop (92 %) en XV-09001 blijft dicht. Na de scrubber-P&ID controleren. Tests: `tests/fgtWorld.test.ts`.

## Reactor en reststoffen (P&ID, `residue.ts`, `controller/conveyLine.ts`)

- **T-10001 baghouse bottom ash hopper:** ontvangt het filterstof via V-10003 (M-10003). De filtertrechters lossen alleen
  als V-10003 draait. LSH-10001 stopt V-10003 en de BHF-transporteurs. Verder LSL-10002, verwarming E met TS-10001 en
  PIA-10003 (lekluchtdruk van de draaischuiven).
- **Routing:** de leidingen en interlocks op de P&ID tonen F-10001/V-10001 → silo en F-10002/V-10002 → reactor
  (V-10102). LSH-10003 werkt op M-10004/M-10001 en LSL-10002 op M-10005. De titelstrook noemt F-10001 de
  recirculatieblower; de OTS volgt de leidingen.
- **Recirculatie** (~1,3 t/h): residu met onverbruikte kalk en soda gaat terug in de reactorhals. Daardoor zakt het
  verse bicarbonaat (AIC-46032) en stijgt de stofbelasting van het filter.
- **Lijnsequenties** (zoals in de referentie-DCS):
  - START: blower → transportdruk > AL → draaischuif.
  - STOP: draaischuif uit, 30 s leegblazen, blower uit.
  - FORCE STOP: alles meteen uit.
  - Lijnfout bij: blower uit, druk < SLL (5 s), druk > AH (20 s, verstopping: blower blijft blazen) of geen
    toerentalmelding (SAL, 10 s). RESET kan pas als de oorzaak weg is.
- **Transport naar de silo in batches:** start als LSL-10002 10 min vrij is en stopt op LSL. De recirculatie houdt
  pas in als LSL langer dan 2 min actief is.
- **Silo T-10002:** LI-10004, LSH-10003, WT-10001, filter met cleaning controller (MO-10001). Uitladen gebeurt via het
  lokale paneel (M-10006/M-10007, XV-10001, balg M-10008) tot de vrachtwagen vol is (25 t, LSH-10008).
- **Storingen (model):** `blockRecirc`, `blockTransfer`, `jam.{inlet, recircFeed, transferFeed}`. Ze staan nog niet
  in het instructeurspaneel.
- **Display** REACTOR (L2), trendgroep RESIDUE. Tests: `tests/residue.test.ts`.

## Doekenfilter S-11001 (P&ID, `controller/filterCleaning.ts`)

- **Rookgaskant (0011a):**
  - PT-11008 (inlaat), PDIS-11007 (ΔP → lokaal paneel filterreiniging), PIAS-11009 (uitlaat, H/L).
  - Per compartiment: uitlaatpoppet XV-11001/2/3/53/54/55 en inlaatklep XV-11004/5/6/56/57/58 (FO, ZSO/ZSC),
    PDI-1100n, trechterverwarming EH-1100n via TS-1100n (SL 130 / SH 150 °C).
  - TI-46042 en AIA-46043 blijven voorlopig staan tot P&ID.
- **Compartimentstand (operator):** IN / OUT (uitlaat dicht) / ISO (beide dicht, onderhoud). Met rookgas mag maar
  één compartiment buiten dienst (filtratiesnelheid).
- **Reiniging (0011b):**
  - Perslucht L1904 met PI-11001 en PAL-11009 (< 4,5 barg → HOLD).
  - PCV-11001 (comp. 1–3) en PCV-11002 (4–6) voeden de tanks (4 barg). Elke puls zakt de tankdruk; een lage
    tankdruk geeft een zwakkere puls.
  - XSOV: 12 per compartiment, één per rij.
  - Offline reinigen: poppet dicht → ZSC → 12 pulsen om de 4 s → 10 s nazakken → poppet open → volgend compartiment.
    Is er al een compartiment buiten dienst, dan wordt online gereinigd.
  - Volgens FD 02.6 (HGF.FC, zie FD-analyse § 7.1): ΔP-modus start > 20 mbar en reinigt tot < 10 mbar, met 120 s
    ΔP-controle per compartiment. De tijdsmodus doet één ronde per 60 min. CLEAN doet één volledige ronde.
  - De HGF-hoofdsequentie (START/STOP/FORCED STOP) en de asafvoer (HGF.AE) volgen de FD-stappen.
  - YS-11001…06: compartiment n in reiniging. YS-11011: general release. YS-11012: cleaning finished.
- **Asafvoer:**
  - Trechterschroeven C-11001…06 (M-11001…06, SAL) en schuiven V-11559…64 (handbediend) → C-11007 (comp. 1–3) /
    C-11008 (4–6) → C-11009 → T-10001.
  - START: eerst C-11009, dan C-11007/C-11008, dan de trechterschroeven. STOP in omgekeerde volgorde, met 60 s
    uitloop per trap.
  - Interlocks: een schroef loopt enkel als de volgende loopt; C-11009 enkel als V-10003 (T-10001) loopt. Zo zet
    "T-10001 vol" de asafvoer stil en vullen de filtertrechters (LIAS-1100n H/SHH).
- **Aannames:**
  - Op P&ID staat bij comp. 1 "XSOV 11007~11028" (22 stuks), terwijl er "(12x)" bij staat; de OTS gebruikt 12 per
    compartiment.
  - PT-11009 komt zowel op 0011a (uitlaatdruk) als op 0011b (persluchtdruk) voor; de OTS noemt de tweede PAL-11009.
  - SHH van LIAS-1100n is enkel een alarm (de P&ID toont geen actie).
  - G-11001…11003 zijn niet gemodelleerd.
- **Displays:** BHF (L2, rookgaskant) en BHFCLEAN (L3, reiniging en asafvoer).
- **Tests:** `tests/bagFilter.test.ts`. Instructeur: `fgtu.setAirLoss(true)` (persluchtuitval).

## GGH, quench en scrubber (P&ID, `ggh.ts`, `emergencyTank.ts`, `controller/scrubberUnit.ts`)

- **GGH1 E-12001:** gas/gas-warmtewisselaar met de wand als buffer (NTU per zijde ∝ m^−0,2, wandcapaciteit 9 MJ/K).
  - Het ruwe gas (~185 °C) koelt tot ~135 °C vóór de quench; het schone gas (~61 °C) warmt op tot ~105 °C.
  - Malfunctie `E-12001 fouling`: minder warmteoverdracht, meer Δp aan de ruwe zijde.
  - Tags: TIA-12005, PIA-12005, PDIA-12002, PIA-12009, PDIA-12003, PIAS-12010.
- **T-12002 quench:**
  - TIA-12001 inlaat; TICAS-12002/3/4 uitlaat → UY-12001 (2oo3).
  - UIC-12001 → XV-12001/XV-12002 (FC) noodwater; FRP-trip > 95 °C 2oo3 10 s.
  - Natte wanden en leeglopende leidingen houden de quench ~15 s nat als de recirculatie wegvalt.
- **T-12001 noodwatertank:**
  - 15 m³ onder 4 barg perslucht (V-12101, PIAS-12011 AL 3 / SLL 2), LIAS-12002 (AL 60 / SLL 30 %), LSL-12001.
  - Vullen via V-12401. Beide kleppen open ≈ 5 kg/s, goed voor ~50 min.
  - Niet beschikbaar (SLL) blokkeert de afvalvoeding (C&E).
- **R-12001:**
  - Pompen: P-12002-A/B (quench, FSA-12003, PIAS-12003) en P-12001-A/B (caustic, FIA-12004). De standby-pomp start als de draaiende pomp uitvalt. LICAS-12004 SLL stopt alle pompen.
  - pH: AT-12001/AT-12004 (gemiddelde) → AICA-12004 → NaOH (FIA-12002, P&ID). Geen redoxregeling op deze P&ID.
  - Spui: AIC-12002 geleidbaarheid → FIC-12005 in cascade, tussen 0,5 en 5 m³/h (noot 3) → T-09002.
  - Make-up: LICAS-12004 → XV-12004 aan < 62 %, dicht > 72 %.
  - Demister: de aanslag groeit in ~8 h. PDIAS-12006 > 3 mbar (S) of elke 4 h start de spoeling XV-12003 (120 s).
- De lokale manometers PI-12001A/B / PI-12002A/B staan niet in de DCS (PI-12001A/B bestaat al op P&ID).

## ID-fan en schouw (P&ID, `plant/hvMotor.ts`, `controller/idFanUnit.ts`)

- **M-14001:** HS-motor 6 kV / 355 kW / 1490 rpm met VSD.
  - Regeling: SIC-14001 (VSD) krijgt het setpunt in cascade van PIC-02006 (kilndruk). Is de motor gestopt, dan volgt PIC-02006 het minimum.
  - Elektrische gegevens zoals de reactorpompen in de HDPE-OTS:
    - II-14001 stroom (HI = I_n 41,6 A, HH 1,1·I_n);
    - JI-14001 vermogen;
    - EI-14001 motorspanning (V/f);
    - SI-14001 toerental;
    - cos φ, frequentie en netvermogen op het display.
  - Model: ijzer-/wrijvingsverliezen ∝ n, koperverliezen ∝ koppel²; stroom = √(I_w² + I_m²) met I_m = I_n·sin φ_n.
- **Bewaking (HH = trip na 3 s):**
  - TIA-14001 / TIA-14002 lagers (H 85 / HH 95 °C);
  - TIA-14003 wikkeling TE-14003 (H 130 / HH 145 °C, eerste orde met eigen ventilatie);
  - VIA-14001 / VIA-14002 trillingen (H 4,5 / HH 7,1 mm/s, ISO 10816);
  - EA-14001 VSD-fout.
- **HS-startregel:** max. 3 starts per uur koud en 2 warm (wikkeling > T_omg + ½·ΔT_n). Daarna "restart inhibit".
- **Malfuncties `M-14001`:** lagerschade motor- en ventilatorzijde, verstopte motorkoeling, onbalans van de waaier (plus de bestaande VSD-trip en curvedegradatie van de ventilator).
- **Ontwerp ID-fan:** 36 m³/s (was 32), omdat het gas na GGH1 warmer en dus volumineuzer is.
- **Schouw T-14001** (mg/Nm³ droog bij de referentie-O2 van het FGT-model):
  - FI-14001, AI-14001 stof, TI-14001, PI-14001, AI-14002 TOC (≈ 0,8 + 0,03·CO);
  - AI-14003 O2, AI-14004 CO, AI-14005 SO2, AI-14006 HCl, AI-14008 H2O, AI-14009 HF, AI-14011 Hg;
  - AI-14010 Cd+Tl en AI-14012 overige zware metalen (als fractie van het stof);
  - AICA-14007 NOx uit het NOx-model van de SCC. De NH3-injectie is niet gemodelleerd: alarm pas bij 800 mg/Nm³.
  - De P&ID gebruikt PI-14001 en AI-14011 elk twee keer. Hier is de zuigdruk PIA-14001 en de metalen AI-14012.

## Kalkdosering (LSD/LSF)

Zie FD-analyse § 7.3. De kalk voor R-10001 komt uit `fgt.lime` (silo T-16001, lijnen A/B). FIC-16021 volgt in CAS
de theoretische behoefte plus de HCl-correctie. De recirculatie (SIC-10002) volgt het toerental van de doseerschroef.

## Volgende stappen

1. FGT-blokken op het overzicht; GGH2 en deNOx (P&ID) zodra die P&ID's er zijn.
2. Scenario's en storingen: natte bodem (verstuivingslucht), gescheurde zak, bicarbonaatuitval, verlies van de
   recirculatie, pH-meterfout, compartiment uit dienst.
3. Koude opstart van de FGT: voorverwarmen van het filter (≥ 140 °C), voorcoating met kalk, en het filter pas op het
   rookgas zetten als het opgewarmd is.
