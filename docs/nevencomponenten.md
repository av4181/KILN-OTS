# Nevencomponenten: stoomtrommel, ontgasser, spuisysteem

```
model/process/boiler/
├── vessel.ts      generiek verzadigd vat + geometrie (liggend/staand, korfboogbodems) + verzadigingstabel
├── steamDrum.ts   SteamDrum (extends SaturatedVessel) + drumDesignCheck
├── deaerator.ts   Deaerator (gebruikt SaturatedVessel) + deaeratorBalance
└── blowdown.ts    CBD-klep (HP Valves), flash tank, BlowdownVessel
```

## vessel.ts – gemeenschappelijke basis

Trommel, ontgasser en flash tank zijn alle drie vaten met water en stoom in evenwicht.

**Toestand:** massa M en energie E (water + stoom + metaal). Daaruit volgen druk, temperatuur, watervolume en hoogte:
- **verzadigd:** de druk wordt zo gezocht dat de energie klopt bij de gegeven massa;
- **onderkoeld:** valt de verzadigingsdruk onder de minimumdruk (open ontluchting of vacuümbreker), dan blijft de druk op die minimumdruk en volgt de temperatuur uit de energie.

**Overige functies:**
- `hiddenSteam`: stoom buiten het vat (dampbellen in de stijgpijpen). Die duwt het niveau omhoog: zwelling.
- `flashRate(dp/dt)`: dampvorming bij een drukdaling (condensatie bij een stijging).
- **Geometrie:** korfboogbodems volgens 101.MAST Steam_Drum_dimensions: volume 0,1298·Di³, hoogte 0,26·De + 3,5·s.

## steamDrum.ts – stoomtrommel

**Bronnen:** 101.MAST Steam_Drum_dimensions (blad TROM1) en Drum-Sizing.xlsm.

- **Niveaus:** HHL, HL, NWL, LL, LLL t.o.v. NWL, per project in `drum.levels` (standaard +200/+100/−100/−250 mm). De alarmen van de ketel gebruiken ze.
- **Zout en geleidbaarheid:**
  - het zout komt binnen met het voedingswater (`feedwater.tds`) en verlaat de trommel met de spui en het meegesleepte water;
  - geleidbaarheid = 1,5·mg/kg; °Bé = mg/kg / 10 000;
  - alarm boven `drum.tdsMax` (standaard 150 mg/kg).
- **Stoombelasting:**
  - volumetrisch, met de toelaatbare waarde 2950/(p^0,81·°Bé^0,7) uit TROM1;
  - oppervlaktebelasting, norm 150–200 m³/(m²·h).
- **Meesleur (OTS-aanname):**
  - normaal 0,05 %;
  - stijgt met de derde macht van de overbelasting, en sterk boven HHL;
  - het meegesleepte water neemt zout mee naar de stoom (`steamTds`).
- **`drumDesignCheck`:** wachttijd NWL→LL en NWL→leeg, belastingen, demister (Souders-Brown K = 0,085 boven 20 bar, anders 0,107) en snelheid in de stoomafname (< 10 m/s).

**Toets:**
- getoetst aan TROM1 kolom E;
- de B14-trommel werd verlengd naar Ø 1,7 × 8 m, voor de 30 min water tussen de bodem en het regelniveau uit de procesbeschrijving.

## deaerator.ts – ontgasser met voedingswatertank

**Stromen:**
- in: suppletie (demin, LCV), condensaatretour, peggingstoom (PCV vanuit het stoomnet), flashstoom van de CBD;
- uit: voedingswater (verzadigd) en ontluchtingsstoom (vaste orifice), plus een veiligheidsklep.

**Druk:** de druk volgt uit de balans. Zonder peggingstoom zakt ze tot de atmosferische en wordt het water onderkoeld.

**Zuurstof:**
- demin bevat ~8000 ppb, condensaat ~20 ppb;
- bij verzadiging en ontluchting verwijdert de ontgasser 99,9 %;
- bij onderkoeling daalt dat rendement sterk;
- alarm boven 20 ppb.

**`deaeratorBalance`:** de stationaire balans van Bilan_Deaerator.xlsx, rechtstreeks opgelost in plaats van met goal seek. Ze geeft exact dezelfde waarden.

## blowdown.ts – spuisysteem

- **CBD-klep** (Orifice_continuous_BlowDown, HP Valves):
  - massastroomdichtheid door de orifice als functie van Δp (verzadigd water);
  - klepkarakteristiek lift ↔ debiet;
  - `cbdOrificeDiameter` (sheet H15) en `cbdLift` (sheet H25) zijn exact gelijk aan de sheet.
- **Flash tank:**
  - `flash()` ontspant het spuiwater tot de ontgasserdruk: bij 41 → 1,5 bar is dat ~28 % stoom;
  - `flashTankDiameter` en `flashTankDp` volgen Flash_Tank_design (exact).
- **`BlowdownVessel`** (atmosferisch):
  - heet spuiwater flasht al aan de inlaat naar de ontluchting;
  - koelwaterinspuiting en overloop over een stuw naar de goot (B14: naar de askoeling);
  - alarm als de lozing warmer is dan 60 °C.

## In de ketel

- `boiler.ts` gebruikt `SteamDrum`.
- **Spui:** de vaste spuifractie is vervangen door twee kleppen in `inputs`:
  - `cbdValve`, de lift van de CBD-klep: orifice uit `cfg.blowdown.cbdOrifice`, Δp tot de flash tank;
  - `ibdValve`, de intermitterende spui naar het spuivat.
- **Nieuwe uitvoer:**
  - `out.blowdown` (CBD- en IBD-stromen);
  - `out.quality` (zout, belasting, meesleur);
  - alarmen `conductivityHigh`, `carryover` en `levelHighHigh`.
- **B14:**
  - CBD-orifice 5 mm (≈ 1 % spui bij 25–30 % lift);
  - voedingswater 109 °C uit de ontgasser bij 1,4 bara (document: > 105 °C).

## Getoetst (tests/auxiliaries.test.ts)

- Vat: geometrie, behoud van massa en energie, flashing.
- Trommel: ontwerpcontrole tegen TROM1, zoutevenwicht, meesleur.
- Spui:
  - CBD-klep, flash tank en spuivat tegen de sheets;
  - spuivat met en zonder koelwater.
- Ontgasser:
  - balans gelijk aan Bilan_Deaerator;
  - dynamisch op setpunt met pegging- en suppletieregeling (O2 < 10 ppb);
  - zonder pegging: onderkoeling en O2-alarm.
- **Gekoppelde kringloop** (15 min): ketel + CBD-flash naar de ontgasser + spuivat.
  - voedingswater uit de ontgasser;
  - flashstoom terug naar de ontgasser;
  - ontgasser op druk, trommelniveau stabiel.
