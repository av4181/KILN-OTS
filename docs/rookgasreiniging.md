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

Bewust weggelaten: actieve kool (dus geen Hg0/dioxineverwijdering op de koek buiten de stofgebonden fractie), de
gas/gas-warmtewisselaar en de DeNOx/SCR. **Zonder actieve kool haalt de keten de dioxinegrens niet** (2 → ~0,6 ng I-TEQ/Nm³
bij een grens van 0,1): dat is fysisch correct en een bewuste keuze, geen fout.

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
- pH 7, niveau, geleidbaarheid en redox geregeld.

| | HCl | SOx | HF | stof | Hg | PCDD/F |
|---|---|---|---|---|---|---|
| na doekenfilter [mg/Nm³ 7 %] | 0–50 | 200–700 | < 5 | 3–5 | | |
| schouw | < 0,1 | 1–5 | < 0,01 | ~0,6 | 0,04 | ~0,6 ng |
| SANO-grens | 10 | 50 | 1 | 10 | | 0,1 ng |

Totale drukval GCT → scrubberuitlaat: ~3,3–3,9 kPa. Die moet straks bij de ID-fan.

**Met het echte rookgas van onze warme plant** (386 °C, ~34 000 Nm³/h, HCl ~3400 / SOx ~1600 mg/Nm³ bij 7 %):
- GCT: ~3,1 t/h water;
- bicarbonaat: ~190 kg/h bij een SOx-setpunt van 400 mg/Nm³;
- schouw: HCl 0,03, SOx 2 en stof 0,3 mg/Nm³.

## Volgende stappen

1. Integratie in `kilnWorld`: inlaat = ketelgas. De drukval van de FGT komt in het drukvereffeningsnet vóór de ID-fan;
   de ID-fan komt na de scrubber (natte ID-fan in SANO: duplex-waaier).
2. DCS: TIC GCT-uitlaat (per lans FIC + verstuivingsluchtdruk), FIC bicarbonaat (cascade op SOx), PIC/ΔP-sequencer
   filter, pH/ORP/geleidbaarheid/niveau scrubber, interlocks:
   - GCT-uitlaat HH → noodwater;
   - filterinlaat > 240 °C → bypass niet toegelaten → trip;
   - quenchuitlaat > 95 °C → noodwater + trip.
3. HMI-schermen en trendgroepen; scenario's: natte bodem, gescheurde zak, kalk-/bicarbonaatuitval, verlies van de
   recirculatie, pH-meterfout.
