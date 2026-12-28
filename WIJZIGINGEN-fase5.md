# Fase 5 – rookgasreiniging: NOx, DeNOx en herkomst per afvalstroom

Bouwt verder op Levering 1 en fasen 1, 2, 3a en 4. Alleen model- en controllerlaag; de schermen zijn ongewijzigd.

## Uitgangspunt

De rookgasreiniging van KILN-OTS was al gedetailleerd:
- gaskoeltoren, droge reactor met reacties op de filterkoek, doekenfilter;
- verzadigingsquench en gepakte kolom met NTU per component en een pH-afhankelijk SO2-evenwicht;
- speciatie van de wasvloeistof.

Een aparte trapsgewijze kolom (K-Spice ColumnPackedStage) voegt daar weinig aan toe en is niet gebouwd. Wat ontbrak:
NOx bestond alleen als analyse aan de naverbrander en ging niet mee door de rookgasreiniging, er was geen DeNOx voor
klanten die er een hebben, en er was geen herkomst per afvalstroom.

## Nieuw

1. **NOx en NH3 door de rookgasreiniging.**
   - NO, NO2 en NH3 zijn nu sporen in de rookgasstroom, net als SO3, HBr, Hg en PCDD/F.
   - NOx komt uit het NOx-model aan de SCC-uitlaat (met dezelfde vertraging als de gassamenstelling) en loopt mee tot
     aan de schouw.
   - De wasser neemt NH3 op zolang de pH onder ± 8,5 blijft; NO2 neemt ze matig op, NO niet.
   - Schouwemissies `NOx` (als NO2) en `NH3` zijn beschikbaar via `fgt.emissions()`.
2. **DeNOx als optie per klant** (`FgtCfg.denox`). Struga heeft er geen; zonder configuratie verandert er niets.
   - *SNCR* (ammoniakwater of ureum): temperatuurvenster rond 950 °C, rendement afhankelijk van NSR, ammoniakslip
     onder het venster, NO-vorming boven ± 1050 °C. Storingen: verstopte lansen, reagens weg.
   - *SCR* achteraan na de wasser, met opwarming: kinetiek afhankelijk van de temperatuur, begrensd door NSR,
     veroudering van de katalysator, ammoniumbisulfaat onder de minimumtemperatuur (snel activiteitsverlies),
     drukval. Storingen: vergiftiging, vervuiling, reagens weg.
   - *Regeling* (`controller/denoxUnit.ts`, alleen als er een DeNOx is):
     - AI-DNX01 NOx en AI-DNX02 NH3-slip aan de schouw;
     - AIC-DNX01 NOx-regelaar met voorwaartskoppeling op de NOx vóór de DeNOx;
     - vergrendeling naar 0 % dosering bij een naverbrander buiten het venster (SNCR) of een te koude katalysator
       (SCR).
3. **Tracer: herkomst per afvalstroom** (K-Spice Tracer).
   - Per bron (afvalsoort, vloeibaar afval van een lans, olie van de steunbranders) wordt bijgehouden hoeveel chloor,
     zwavel, fluor, stikstof (inclusief thermische NOx van de olie), vliegas en warmte ze aanbrengt.
   - Elke bron heeft een verblijftijd: vast afval minuten, vloeistof en olie seconden. Daarna volgt de gemeenschappelijke
     gasweg.
   - Tags:
     - `TRACER:share.<bron>.<element>` [%];
     - `TRACER:stack.<bron>.<HCl|SOx|HF|NOx|dust>` [mg/Nm³];
     - `TRACER:top.<emissie>` en `TRACER:topShare.<emissie>`.
   - Bruikbaar in scenarioscripts, bv. `TRACER:top.HCl == "LW2"` voor "welk afval veroorzaakt de HCl-piek".

## Op de warme Struga-installatie (na 10 min)

| | Aandeel |
|---|---|
| Chloor | SW1 100 % |
| Zwavel | SW1 94 %, LFO 6 % |
| Stikstof (NOx) | SW1 85 %, LFO 15 % |
| Warmte | LFO 52 %, SW1 48 % |

**Aandachtspunt:** zonder DeNOx voorspelt het model ± 570 mg/Nm³ NOx aan de schouw (droog, 7 % O2). Dat is ruim
boven de IED-grens voor afvalverbranding (200 mg/Nm³ bij 11 % O2, ± 270 bij 7 %). Ofwel heeft Struga in werkelijkheid
een SNCR (na te kijken op de P&ID's), ofwel ligt de omzettingsgraad van brandstofstikstof in het NOx-model
(`Emissions.CR_MAX = 0,25`) te hoog voor deze installatie. Met een SNCR in de configuratie en `buildDenoxUnit` is dat
meteen op te lossen; de regeling wordt in de wereld al opgeroepen en wordt actief zodra de configuratie een DeNOx bevat.

## Bestanden

| Bestand | Inhoud |
|---|---|
| `src/model/process/fgt/denox.ts` | SNCR en SCR |
| `src/model/process/plant/tracer.ts` | herkomst per afvalstroom |
| `src/model/process/fgt/stream.ts` | sporen NO, NO2, NH3; emissies NOx en NH3 |
| `src/model/process/fgt/train.ts`, `projects.ts` | optionele DeNOx in de keten; NOx aan de inlaat |
| `src/model/process/fgt/scrubber.ts` | absorptie van NH3 en NO2 |
| `src/model/process/fgt/baghouse.ts` | sporen generiek |
| `src/model/process/plant/plant.ts` | NOx-molfractie stroomafwaarts; tracer gevoed per bron |
| `src/controller/denoxUnit.ts`, `tracerUnit.ts` | regeling en tags |
| `src/controller/kilnWorld.ts`, `fgtUnit.ts` | NOx naar de rookgasreiniging, tracer en (optionele) DeNOx ingebouwd |
| `tests/fgtChemistry.test.ts` | 9 tests: SNCR (venster, storingen), SCR (temperatuur, NSR, bisulfaat, vergiftiging, drukval), regeling met SCR en met SNCR inclusief vergrendelingen, tracer (dynamiek, som, tags op de installatie), NOx door de keten |

## Niet in deze fase

- Trapsgewijze kolom (ColumnPackedStage, ChemAbsorptionSet): het bestaande NTU-model met pH-evenwicht volstaat.
- Ammoniumbalans in de wasvloeistof (NH4⁺ in de spui) en ammoniumzouten in het filterstof.
- SNCR-effect op de NOx-analyse aan de SCC-uitlaat (de reductie werkt in dit model op het rookgas dat de
  rookgasreiniging binnenkomt).
- Schermen voor DeNOx en tracer.
