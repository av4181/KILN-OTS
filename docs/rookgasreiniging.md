# Rookgasreiniging (FGT) – fysica

Referentie: **SANO Complex Waste Treatment Facility** (SUEZ, 2021): SANOCW-46-SPC-0063 (specificatie FGT-pakket),
DTS-0051 (quench), DTS-0052 (polishing scrubber), Dry_Reactor_Sizing, Baghouse_Filter_Sizing. Rekenvoorbeelden:
Calculation_quenchwater (energiebalans quench), Rookgassen_MF (RRA-tool: stoichiometrie kalkhydraat), TRADEBE_SEGHERS_FGC
(Seghers-ketenrekening: NTU-wassers, rendementen per apparaat). `design_degasser_tool` is een flasher voor een PP-proces en
hoort niet bij de rookgasreiniging.

Code: `src/model/process/fgt/`, tests: `tests/fgt.test.ts`. Alleen fysica: regelaars, sequenties en interlocks komen later
in de controllerlaag (de tests gebruiken eenvoudige PI-lussen in `tests/helpers/fgtLoops.ts`). De generieke
pulse-jet-sequencer staat in `src/model/control/pulseSequencer.ts`.

## Keten

```
ketel (~300–400 °C) → GCT gaskoeltoren (195 °C) → R droge reactor (Ca(OH)2 + NaHCO3) → F doekenfilter (6 compartimenten)
   → Q verzadigingsquench (~64 °C) → C polishing scrubber (NaOH, NaHSO3) → [ID-fan, schouw]
        ↑                                                   │ spui (geleidbaarheid)
        └──────── buffertank ← industriewater ──────────────┘
```

Bewust weggelaten: de gas/gas-warmtewisselaar en de DeNOx/SCR.

**Actieve kool** (FIC-46033, standaard 5 kg/h zoals SANO) adsorbeert dioxines en kwik. Dat gebeurt in vlucht en vooral
op de koek: NTU = k·m_kool/Q, met k = 20 (PCDD), 12 (Hg2+) en 6 (Hg0) m³/(kg·s).
- Met 5 kg/h: dioxines 2 → ~0,01 ng I-TEQ/Nm³ en Hg 0,2 → ~0,01 mg/Nm³.
- Zonder kool: dioxines ~0,6 ng, boven de grens van 0,1 ng.
- Het brand- en hotspotrisico van kool in het filter is nog niet gemodelleerd.

Ons rookgasdebiet (~34 000 Nm³/h, warme plant) valt binnen het SANO-werkgebied (27 000–50 000 Nm³/h); de afmetingen zijn
dus ongewijzigd uit SANO overgenomen.

## Rookgasstroom (`stream.ts`)

Gasvector zoals overal in het model (O2, N2, CO2, H2O, SO2, HCl, HF, … in kmol/s) plus:

| spoor | eenheid | bron aan de inlaat (`fgtInlet`) |
|---|---|---|
| SO3 | kmol/s | 2 % van het SO2 |
| HBr | kmol/s | 139 mg/Nm³ (SANO tabel 6) |
| Hg0 / Hg2+ | kg/s | 0,2 mg/Nm³, 80 % geoxideerd |
| PCDD/F | ng I-TEQ/s | 2 ng/Nm³ |
| stof | kg/s per soort | vliegas 3000 mg/Nm³ + reactieproducten + sorbens + zouten |

Emissies in mg/Nm³ droog bij 7 % O2 (SANO; instelbaar, EU 2010/75 gebruikt 11 %).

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

Gekalibreerd op 190 °C, SANO-gas:
- bicarbonaat NSR ≈ 1,15 geeft ≥ 90 % HCl en SO2 (SANO: de droge trap haalt 90 %);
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
  verzadiging: ~64 °C bij 185 °C inlaat. SANO meldt 61 °C, maar met een warmtewisselaar ervoor die tot 119 °C koelt.
  **Recirculatie weg → > 95 °C op de FRP-scrubber.**
- **Kolom** (Ø 3,6 m, 4 m pakking van 2", 1,8 m/s, 20 m³/m²h, L/G ≈ 3, ~67 % flooding):
  y_uit = y* + (y_in − y*)·e^(−NTU_j), met NTU_ref 6 en schaling met (G)^−0,3 en (L)^0,4.
  - SO2 gaat met een evenwichtsdruk uit de vloeistof, dus pH-afhankelijk: bij pH 4 duidelijk slechter dan bij pH 7 (test).
  - SO3-nevel wordt slecht afgevangen (f = 0,08).
  - CO2 wisselt traag uit; bij hoge pH kost dat NaOH.
- **Vloeistof:** watermassa, ionentotalen en temperatuur. Dosering NaOH 25 % (pH), NaHSO3 38 % (redox), onthard water
  (niveau) en spui (geleidbaarheid). Sulfiet oxideert met k = 3·10⁻⁴ 1/s. De sump heeft een overloop.
- **Buffertank** (10 m³): de spui en het industriewater gaan met een constant debiet naar de gaskoeltoren.

## Keten (`train.ts`) en resultaat

`FgtTrain.stepGas(dt, rookgas uit de ketel)` voegt de sporen toe en stapt alle apparaten. De spui gaat met één stap
vertraging naar de koeltoren.

**SANO-nominaal, met eenvoudige lussen:**
- GCT 195 °C;
- bicarbonaat geregeld op SOx na het filter;
- pH 7, niveau, geleidbaarheid en redox geregeld;
- actieve kool 5 kg/h.

| | HCl | SOx | HF | stof | Hg | PCDD/F |
|---|---|---|---|---|---|---|
| na doekenfilter [mg/Nm³ 7 %] | 0–50 | 200–700 | < 5 | 3–5 | ~0,015 | ~0,01 ng |
| schouw | < 0,1 | 1–5 | < 0,01 | ~0,6 | ~0,007 | ~0,01 ng |
| zonder actieve kool, schouw | | | | | 0,04 | ~0,6 ng |
| SANO-grens | 10 | 50 | 1 | 10 | | 0,1 ng |

Totale drukval GCT → scrubberuitlaat: ~3,3–3,9 kPa bij het SANO-debiet (zit nu in het gasnetwerk, zie hieronder).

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
- **DCS-regelingen**. De quench volgt de Struga-P&ID PD-0009 rev.02. De andere delen hebben nog SANO-stijl tags
  (sectie 46), tot hun P&ID's er zijn.

  | Deel | Regelingen en tags |
  |---|---|
  | EV cooler T-09001 | TICA-09006 (feedforward op inlaatgas) → TCV-09001…09004 (FO); per lans FICA/PIA/FIA/PI; PCV-09002 lucht (4 barg); M-09001 draaischuif, LAH-09002 |
  | T-09002 + P-09001-A/B | LIAS-09001: XV-09001 industriewater (OSBL) aan < 40 %, dicht > 70 %; PICAS-09014 → spillback PCV-09001 (7 barg); SLL stopt de pompen, lage persdruk start de reservepomp |
  | Droge reactor | FIC-46030 kalk, FIC-46031 bicarbonaat in CAS van AIC-46032 (SOx na het filter), FIC-46033 kool |
  | Doekenfilter S-11001 | PD-0011a/b: PDIS-11007, compartimentkleppen, offline reiniging, asafvoer C-11001…09 (zie onder) |
  | Quench/scrubber | pompen P-46101A/B en P-46102A/B; AIC-46110 pH, AIC-46111 redox, AIC-46112 geleidbaarheid, LIC-46113 niveau |
  | Spui | scrubberspui → T-09002 (lanswater van de EV cooler), overloop → IPW |
  | Schouw | CEMS AI-46201…06 |

- **Noodwater:**
  - EV cooler: geen noodwater op PD-0009; de bescherming is de SIS.
  - Quench (XV-46103): automatisch boven 85 °C of zodra geen quenchpomp meer loopt.
- **SIS → noodschoorsteen** (via de SCC-vrijgave, zoals de ketelbeveiliging): TIAS-09008 uitlaat EV cooler
  > 260 °C (2oo3 TIA-09005A/B/C, 5 s) en quenchuitlaat > 95 °C (2oo3, 10 s).
- **Begintoestand:**
  - warm: de FGT loopt 30 min in op typisch ketelgas vóór de plant begint te tikken, en de PID's worden stootvrij gezet;
  - koud: alles op omgevingstemperatuur, pompen en regelingen in bedrijf.
- **Trendgroepen** QUENCH en FGT. **Display** QUENCH (L2, `view/fgtDisplays.ts`), nog niet op het overzicht.
- **Waterbalans T-09002:** de scrubberspui (~1,5 kg/s) is groter dan het lanswater (~0,8–1,1 kg/s). Het vat staat
  daarom normaal op de overloop (92 %) en XV-09001 blijft dicht. Na de scrubber-P&ID (PD-0012) controleren. Tests: `tests/fgtWorld.test.ts`.

## Reactor en reststoffen (Struga PD-0010, `residue.ts`, `controller/conveyLine.ts`)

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

## Doekenfilter S-11001 (Struga PD-0011a/b, `controller/filterCleaning.ts`)

- **Rookgaskant (0011a):**
  - PT-11008 (inlaat), PDIS-11007 (ΔP → lokaal paneel filterreiniging), PIAS-11009 (uitlaat, H/L).
  - Per compartiment: uitlaatpoppet XV-11001/2/3/53/54/55 en inlaatklep XV-11004/5/6/56/57/58 (FO, ZSO/ZSC),
    PDI-1100n, trechterverwarming EH-1100n via TS-1100n (SL 130 / SH 150 °C).
  - TI-46042 en AIA-46043 blijven voorlopig staan tot PID 0012.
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
  - Op PD-0011b staat bij comp. 1 "XSOV 11007~11028" (22 stuks), terwijl er "(12x)" bij staat; de OTS gebruikt 12 per
    compartiment.
  - PT-11009 komt zowel op 0011a (uitlaatdruk) als op 0011b (persluchtdruk) voor; de OTS noemt de tweede PAL-11009.
  - SHH van LIAS-1100n is enkel een alarm (de P&ID toont geen actie).
  - G-11001…11003 zijn niet gemodelleerd.
- **Displays:** BHF (L2, rookgaskant) en BHFCLEAN (L3, reiniging en asafvoer).
- **Tests:** `tests/bagFilter.test.ts`. Instructeur: `fgtu.setAirLoss(true)` (persluchtuitval).

## Kalkdosering (LSD/LSF)

Zie FD-analyse § 7.3. De kalk voor R-10001 komt uit `fgt.lime` (silo T-16001, lijnen A/B). FIC-16021 volgt in CAS
de theoretische behoefte plus de HCl-correctie. De recirculatie (SIC-10002) volgt het toerental van de doseerschroef.

## Volgende stappen

1. HMI-schermen L2 voor de droge reactor, het filter, de scrubber en de schouw; daarna de FGT-blokken op het overzicht.
2. Scenario's en storingen: natte bodem (verstuivingslucht), gescheurde zak, bicarbonaatuitval, verlies van de
   recirculatie, pH-meterfout, compartiment uit dienst.
3. Koude opstart van de FGT: voorverwarmen van het filter (≥ 140 °C), voorcoating met kalk, en het filter pas op het
   rookgas zetten als het opgewarmd is.
