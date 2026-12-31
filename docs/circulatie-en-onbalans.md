# Natuurlijke circulatie en onbalans – afgassenketel

```
model/process/boiler/
├── heatTransfer.ts   warmteoverdracht (zie warmteoverdracht.md)
├── circulation.ts    natuurlijke / pompondersteunde circulatie   ← nieuw
├── unbalance.ts      onbalans over parallelle buizen (collectoren) ← nieuw
└── boiler.ts         (volgende stap) brengt alles samen
```

Beide modules bevatten alleen fysica, zonder toestand. `boiler.ts` roept ze aan met de actuele druk, warmte per circuit en debieten.

## circulation.ts

**Bronnen:**
- Gericke, BWK 1978;
- Denaeyer, "Gedwongen omloop" (1968, naar Ledinegg);
- een handberekening van een natuurlijke circulatie (37 bar, 3210 kW) als referentiegeval.

**Lus:** trommel → valpijpen → onderste collector → parallelle circuits (voedingspijpen, verwarmde buizen, overstroompijpen) → trommel.
- Het drukverschil tussen collector en trommel is voor alle circuits hetzelfde.
- Per circuit kiest de solver de stabiele tak.
- De valpijp en de circuits worden samen opgelost, zodat Σṁ_circuit = ṁ_valpijp.

**Per segment:**
- statische term g·ρ̄·h;
- wrijving ½(ṁ/S)²·[λL/d·v̄ + ζ_in·v_in + ζ_bocht·v̄ + ζ_uit·v_uit];
- versnelling (ṁ/S)²·(v_uit − v_in).

De warmte kan uniform verdeeld zijn, of exponentieel volgens het gasverloop in gelijk- of tegenstroom (Gericke).

**Opties:**
- `friction`:
  - `'gericke'` (standaard): Colebrook ruw voor eenfasig, Hopf voor tweefasig;
  - `'hopf'`: Hopf overal (vereenvoudigde handmethode).
- `density`:
  - `'homogeneous'` (standaard): exact gemiddelde van 1/v;
  - `'arithmetic'`: (ρ_in + ρ_uit)/2 (vereenvoudigde handmethode).
- `pump`: opvoerhoogte als functie van het debiet (gedwongen omloop).
- per circuit `orifice`: smoordiafragma.

**Resultaat:**
- valpijpdebiet, dampproductie en circulatiegetal U;
- onderkoeling in de valpijp (Denaeyer gl. 3);
- per circuit: debiet, U, x_uit, damp-volumefractie, ingangssnelheid, w_min tegen ontmenging (horizontale buizen), stabiliteit en stagnatie;
- de voorverwarmingslengte per verwarmd segment.

**Losse functies:**
- `wMinStratification` (Gericke gl. 52–54);
- `maxPressureDecayRate` en `wDowncomerOptimal` (Gericke gl. 65–67): de toelaatbare drukdaling van de trommel zonder flashing in de valpijpen. Bruikbaar als OTS-alarm bij te snel opendraaien van de stoomafname.
- `orificeDp`/`orificeDiameter` (Denaeyer gl. 20–21);
- `pumpPower` (gl. 24);
- `mixEnthalpy` (gl. 3);
- `lambdaHopf`, `lambdaRough`.

**Verificatie:**

| Toets | Model | Bron |
|---|---|---|
| handberekening bij U = 23: stuwkracht | 151,0 mbar | 151,06 mbar |
| handberekening bij U = 23: wrijving | 147,8 mbar | 147,60 mbar |
| handberekening: evenwicht (opgelost) | U = 23,2 | 23 (manueel afgeregeld) |
| Gericke Bild 14: w_min | 0,855 m/s | 0,85 m/s |
| handberekening: w_min | exact | 0,1779 m/s |
| Gericke Bild 16: max. drukdaling | 20,6 bar/min | ≈ 21 bar/min |

**Gedrag:**
- het circulatiegetal stijgt bij dalende last, zoals verwacht;
- een sterker verwarmd circuit krijgt meer debiet maar een lager U (Gericke Bild 13);
- een pomp verhoogt de omloop, een diafragma smoort het circuit.

**Opmerkingen:**
- **Gericke tegenover de vereenvoudigde handmethode:** met de exacte homogene dichtheid en Colebrook in de valpijp is U hoger (27 in plaats van 23 voor hetzelfde geval). De handmethode is conservatiever.
- **Gericke-voorbeeld bij 78 bar** (0,075 bar wrijvingsverlies): dat getal volgt alleen met de eenfasige λ (0,078 bar). Met Hopf, zoals de tekst zegt, komt er 0,13 bar uit. De tekst is hier niet eenduidig; daarom is dit voorbeeld geen test.
- **Rekentijd:** ongeveer 10 ms per oplossing. `boiler.ts` moet de circulatie dus niet bij elke simulatiestap herberekenen, maar bijvoorbeeld elke seconde of bij een duidelijke verandering.

## unbalance.ts

**Methode:** gesloten vormen per collectorschikking:

| Code | Betekenis |
|---|---|
| 1E+1S | inlaat op het einde, uitlaat aan dezelfde kant (U-schikking: effecten compenseren deels) |
| 1E+1SO | uitlaat aan de overkant (Z-schikking: effecten tellen op) |
| 2E+1SO | inlaat op beide einden, één uitlaat |
| 1E+2S | één inlaat, twee uitlaten |
| 1E+NT | alleen de verdeelcollector telt |
| NT+1S | alleen de verzamelcollector telt |
| 2E+3S | inlaat op beide einden, drie uitlaten |

**Functies:**
- `flowUnbalance`: debietsonbalans U [%] per schikking (gesloten vormen), met de correctie boven 10 %.
- `distribution`: debiet per positie langs de collector (drukherwinning in de verdeelcollector, straaleffect 2,3·F in de verzamelcollector, ΔP ~ ṁ^I).
- `tubeOutletTemperature` / `exchangeUnbalance`: uittredetemperatuur van de zwakste buis ("DT MAX") bij vaste gastemperaturen. Een factor voor schuine beheizing per buis is mogelijk.
- `velocityHead`, `stabilityIndex` (I), `stabilityFactor` (S), `jetFactor` (F).

**Verificatie:**
- U is exact gelijk aan de referentierekening voor alle 7 schikkingen.
- Het debietprofiel is exact gelijk voor 1E+1S en 1E+1SO.
- De uittredetemperaturen per positie en DT MAX liggen binnen 0,5 °C (eigenschappen IF97).

**Keuzes:**
- de snelheidsdruk wordt in SI berekend (0,08 % verschil);
- het profiel kan genormaliseerd worden zodat het totale debiet behouden blijft (standaard aan);
- U·I/100 ≥ 1 geeft U = 100 % in plaats van een fout.

**Gebruik in de OTS:** de uittredetemperatuur van de heetste oververhitterbuis volgt uit dezelfde formules. Daarmee kan een buiswandtemperatuuralarm gemaakt worden, en de invloed van lage last of schuine beheizing wordt zichtbaar.
