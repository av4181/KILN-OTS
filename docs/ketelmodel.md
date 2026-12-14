# Ketelmodel (waste heat boiler)

```
model/process/boiler/
├── config.ts        BoilerCfg: types en controle (validateBoiler) – pure gegevens
├── projects.ts      projecten: B14_10980, GENERIC_WHB + bouwstenen (membranePass, bank, evapCircuit)
├── vessel.ts        generiek verzadigd vat (water + stoom in evenwicht, korfboogbodems)
├── steamDrum.ts     stoomtrommel + verdampers: druk, niveau (krimp/zwelling), zout, belasting, meesleur
├── deaerator.ts     ontgasser met voedingswatertank
├── blowdown.ts      CBD-klep, flash tank, spuivat
├── boiler.ts        WasteHeatBoiler: rookgasweg, water/stoom, afsluiters, circulatie, vervuiling, meldingen
├── heatTransfer.ts  correlaties (FDBR/VDI)
├── circulation.ts   natuurlijke circulatie (Gericke/Denaeyer)
└── unbalance.ts     onbalans collectoren (heetste buis)
```

## Opbouw van een ketel (per project in projects.ts)

**Rookgasweg** (`gasPath`, in de volgorde van het gas):
- **`membranePass`:** lege trek met membraanwanden (verdamper).
  - Alleen grijze gasstraling (CO2/H2O) en convectie langs de wand; geen vlamstraling.
  - Doorgerekend in 8 schijven langs de hoogte.
  - Extra wand (dak, keerwand, asbunker) via `extraWall`.
- **`bank(role, …)`:** bundel in het horizontale deel (verdamper, oververhitter of economiser).
  - Bevat ook de membraanwanden rond de sectie: dak, zijwanden en conische asbunker (`wallArea`, standaard uit de kanaalmaten).
  - Die wanden horen bij een verdampercircuit.

**Water en stoom:**
- `feedwater.ecoOrder`: economisers in de volgorde van het water.
- `steam.shOrder`: oververhitters in de stoomorde (die kan verschillen van de gasorde).
- `attemperatorAfter`: de oververhitter waarna de inspuitkoeler staat.

**Circulatie:**
- `circulation.downcomer` en `circulation.circuits` (`evapCircuit`): voedingspijpen, verwarmde buizen, stijgpijpen.
- Elke wand of verdamperbundel verwijst naar een circuit.

**`validateBoiler`** meldt:
- als fout: inconsistenties (onbekende circuits, stoom- of waterorde, hoogte van de lus ≠ valpijp);
- als waarschuwing: afwijkingen van de gangbare volgorde (eerste bundel geen verdamper, oververhitter achteraan).

**Een nieuw project:**
1. Kopieer een bestaande `BoilerCfg` in projects.ts.
2. Pas de secties en maten aan.
3. Controleer met `validateBoiler` en met een ontwerppunttest.

boiler.ts verandert daarbij niet.

## Rekenwijze per tijdstap (boiler.ts)

1. **Rookgasweg**, quasi-stationair:
   - kA per sectie uit heatTransfer.ts (FDBR);
   - warmte met ε-NTU;
   - gasuittrede uit de enthalpiebalans van thermo.ts, dezelfde enthalpie als de rest van het model.
2. **Metaal van oververhitters en economisers:**
   - de warmte naar het medium volgt de gaszijde met τ = C/kA;
   - de nog niet afgegeven energie staat in `metalStore`;
   - het verdampermetaal zit in de trommelbalans.
3. **Water en stoom:**
   - voedingswater via pomp (p = p0 − k·ṁ²) en regelklep;
   - economisers;
   - trommel (massa + energie → druk, niveau);
   - stoomdebiet uit hoofdstoomafsluiter, opstartafblaas en veiligheidskleppen bij de uitgang van de oververhitter (zelfconsistent met het drukverlies);
   - oververhitters en inspuitkoeler.
4. **Circulatie**, om de 2 s (instelbaar):
   - debiet per circuit, circulatiegetal, stabiliteit;
   - dampvolumefractie in de stijgdelen.
   - Krimp en zwelling: flashing bij een drukdaling (of condensatie bij een drukstijging) verhoogt (verlaagt) het dampgehalte in de stijgpijpen.
5. **Vervuiling:**
   - groeit per sectie met de bedrijfsuren (`foulingSpeed` om te versnellen voor training);
   - `sootblow(id?)` zet ze terug.

**Uitvoer (`out`):**
- trommel: druk, temperatuur, niveau t.o.v. NWL;
- stoom: debiet, temperatuur, druk; voedingswater; spui;
- per sectie:
  - gastemperaturen in en uit (met tag);
  - warmte (gaszijde en naar het medium);
  - k, α_conv en α_straling;
  - vervuiling;
  - mediumtemperaturen;
  - hoogste buiswandtemperatuur (oververhitter inclusief de collectoronbalans);
  - gassnelheid en drukverlies;
- rookgas: uitlaattemperatuur, drukverlies, dauwpunten en marge aan de koudste wand;
- circulatie;
- meldingen: niveau laag/hoog/laag-laag, druk hoog, stomende economiser, slechte circulatie, oververhitter te heet, zuurdauwpunt.

## Projecten

### B14_10980 (procesbeschrijving CL-0006 rev. 3)

**Uit het document:**
- 41 bara, stoom 255–260 °C;
- drie verdampersecties en een oververhitter, geen economiser;
- rookgas 1100–1250 °C in, ~360–370 °C uit;
- voedingswater > 105 °C;
- trommel met 30 min water.

**Aanname:** de gasvolgorde is P1 ↓, P2 ↑, EV1, EV2, EV3, SH1. Dat is mijn lezing van "three evaporator sections followed by a superheating section". Ze past bij een oververhitting van maar ~5 K. `validateBoiler` waarschuwt hiervoor (oververhitter achteraan).

**Ontwerppunt** (9,5 kg/s rookgas, 1150 °C, vervuiling op één tijdconstante):

| Grootheid | Model | Document |
|---|---|---|
| Uitlaat | 353 °C | ~360–370 °C |
| Stoom | 261 °C, 40,4 bara, 14,9 t/h | 255–260 °C, 41 bara |

**Afmetingen:** alle maten zijn OTS-aannames:
- trekken 3,0 × 2,8 × 15 m;
- kanaal 2,2 × 5 m;
- buizen 38 × 4 mm, steek 100/90 mm;
- trommel Ø 1,7 × 7 m.

### GENERIC_WHB

De gebruikelijke schikking: EV (bescherming) → SH2 (eindoververhitter, gelijkstroom) → SH1 (tegenstroom) → EV → ECO. Stoomorde SH1 → inspuitkoeler → SH2. Het is een sjabloon, niet afgeregeld op een ontwerp: bij 12 kg/s haalt de stoom 354 °C.

## Getoetst (tests/boiler.test.ts)

- **Ontwerppunt B14**, binnen de documentwaarden.
- **Balansen:**
  - energiebalans rookgas: Σ secties = enthalpieverschil (< 0,5 %);
  - energiebalans water: verdamperwarmte = stoom·(h″ − h_vw) + spui;
  - massabalans van de trommel exact over 15 min dynamica.
- **Werking met niveauregeling:** stabiel; alle circuits stabiel en doorstroomd.
- **Zwelling:** hoofdstoomafsluiter open → druk daalt, niveau stijgt eerst ~40 mm.
- **Vervuiling en roetblazen:** de uitlaattemperatuur stijgt en zakt weer.
- **Deellast:** minder stoom, lagere uitlaat, hoger circulatiegetal.
- **Koude start:** water warmt op bij 1 atm, wordt verzadigd en bouwt druk op.
- **Generieke ketel:**
  - stoomorde en inspuitkoeler;
  - economiser blijft onderkoeld;
  - zuurdauwpunt: 400 ppm SO2 en voedingswater van 130 °C geven een alarm.
- **Rekentijd:** ~5 ms per stap.

## Nog niet in dit model

- **Koppeling met plant.ts:**
  - vervang `DESIGN.boilerOutT` door `out.gas.tOut`;
  - vervang de opening `BOILER.FGT` door het drukverlies van de ketel;
  - zet de ketel in de volgorde van `step()`.
- **DCS-tags en regelingen:** niveau (driecomponenten), druk/hoofdstoom, inspuiting, roetblazen.
- **Schermen:** proces- en P&ID-display.
- **As:** asafscheiding in de bunkers (vervuiling is wel gemodelleerd).
- **Straling tussen bundels:** de straling van de gasruimtes tussen de bundels naar de voorste buisrijen.


## Nevencomponenten (zie nevencomponenten.md)

De stoomtrommel, de ontgasser en het spuisysteem zijn aparte fysicabestanden.
- Trommel en ontgasser bouwen op `vessel.ts`.
- De ketel gebruikt de trommel rechtstreeks.
- Ontgasser en spuisysteem koppelen via stromen:
  - `out.blowdown.cbd` gaat naar `flash()`: de flashstoom naar de ontgasser, het water naar het spuivat;
  - `out.blowdown.ibd` gaat naar het spuivat;
  - de ontgasser levert `bfwT`, dat naar `inputs.fwT` van de ketel gaat.

## Koppeling in de Struga-wereld en regeling (zie ketelregeling.md)

`waterSteam.ts` bundelt ketel, ontgasser, buffertank T-07001, voedingswaterpompen, inspuitkoeler (stoomconditionering na
SH1, `sprayMax`), afnemers en spuivat; de DCS-configuratie staat in `controller/boilerUnit.ts` (PID 0008) en
`controller/bfwUnit.ts` (PID 0007). Correctie in boiler.ts: bij een inspuitkoeler levert de trommel export − inspuiting
(voorheen werd de inspuiting dubbel geteld). Nieuw: `BoilerInputs.fwPump` (zonder pomp geen voeding en geen inspuiting).
B14: circulatie om de 5 s (rekentijd), gasweg-tags TT-08002…08007 / TT-08011 volgens PD-0008.
