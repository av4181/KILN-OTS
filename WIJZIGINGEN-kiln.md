# Kilngedrag: fysica-uitbreidingen en scenario K8

Bouwt verder op de units-levering. Bronnen: Brunner (opleidingsmap *Rotary kiln incineration systems*), Leger 1992
(LSU, metingen in een industriële kiln), Boateng 2008 (*Rotary Kilns*), Lombardi e.a. 2013, Yang e.a. 1999 (AVR).
De view krijgt alleen drie extra trendgroepen.

## Fysica en metingen

| Wat | Waar | Bron |
|---|---|---|
| **Bedregime** uit het Froudegetal Fr = ω²R/g: 0 stilstand, 1 slippen, 2 glijden, 3 rollen, 4 watervallen, 5 cataracting, 6 centrifugeren | `RotaryKiln.froude`, `bedRegime`, `BED_REGIME_LABEL`; tags XI-02001, NI-02001 (Fr × 1000) | Boateng fig. 2.3 (Henein) |
| **Mantelscanner**: manteltemperatuur per zone (5 zones van gelijke lengte); alarm 300 °C, hoog-hoog 400 °C | `plant.shellZone(z)`; tags TI-02101 … TI-02105 | Boateng §7.5 |
| **Storing "bekleding beschadigd"** per zone (refr1 … refr5, 0–1): weerstand en warmtecapaciteit van refractair en isolatie dalen tot 10 % bij 1; de stalen mantel blijft | `Wall.setDamage`; storingen op KILN | Boateng §7.5–7.6, Lombardi |
| **Warmtebelasting**: warmteontwikkeling in de kiln (brander + gasfase + char op het bed) per m³, ontwerpgrens 207 kW/m³ | `plant.kilnReleaseKw`, `kilnHeatRelease`; tag QI-02001 | Brunner (745 MJ/m³·h) |
| **Verblijftijd** en **vullingsgraad** als meting | tags TQI-02001, LQI-02001 | Brunner |
| **Lekkend rookgas bij overdruk** langs de afdichting en het open voedingsluik | `plant.fugitiveKgh`; tag FI-02001F | Leger, Brunner |

Al aanwezig en nu gemeten in de tests:
- valse lucht via het open luik (`feed.airAv` → opening RAM.DOOR);
- puffs bij vaten met vluchtig afval. Een vat van 350 kg solventresidu zonder voorbereiding geeft overdruk en lekgas;
  met meer trek (−2,5 mbar) en 0,2 tpm blijft de kiln in onderdruk.

Een hete plek ontwikkelt zich zoals in werkelijkheid over tientallen minuten. Bij storing refr3 = 1: zone 3 stijgt na
10 min met ± 90 °C, het HI-alarm komt na ± 18 min, stationair ± 430 °C.

## Scenario K8 · Kilngedrag begrijpen (`src/training/scripts/k8-kiln.json`)

Start in de warme installatie, ± 85 min simulatietijd, 15 stappen in 6 fasen:

| Fase | Inhoud |
|---|---|
| A · De kiln lezen | KILN-scherm, SIC-02003, trendgroepen *Kilngedrag*, *Mantelscanner*, *Gasanalyse*; gelaagdheid aan de uitgang |
| B · Toerental | 0,8 tpm (rollen, verblijftijd gehalveerd, meer warmteontwikkeling), 0,2 tpm (glijden, dubbele verblijftijd), terug naar CAS |
| C · Puffs | vat 1 zonder voorbereiding (overdruk, lekgas, O2-dip), vat 2 met voorbereiding (trek −2,5 mbar, 0,2 tpm), terug naar normaal |
| D · Nat afval | 50 % vocht, 6 MJ/kg: lucht en warmteontwikkeling dalen, vocht kost capaciteit; terug naar normaal |
| E · Valse lucht | O2-stijging bij open luik; afdichting kiln-ingang ×8 herkennen aan de ID-fan en de kilnvoorkant; herstel |
| F · Hete plek | bekleding zone 3 beschadigd: herkennen vóór het alarm, belasting verlagen, trommel laten draaien, melden |

Strafpunten:
- brandertrip;
- overdruk bij vat 2;
- de kiln stilzetten terwijl ze heet is;
- mantel hoog-hoog;
- CO aan de SCC-uitlaat.

Nieuwe scriptactie: `{ "drum": { "fuel": "PKG", "kg": 350 } }` levert een vat aan op de vatenlift C-01001. De operator
laadt het zelf met EM-01001 (LOAD).

## Nieuwe trendgroepen

- *Kilngedrag: toerental, bed en verblijftijd* (KILNBEH)
- *Mantelscanner kiln (5 zones)* (SHELL)
- *Puffs: vat of lading in de kiln* (PUFF)

## Tests

`tests/kilnBehaviour.test.ts` (6 tests):
- bedregimes;
- beschadiging van de wand (0 geeft exact het origineel);
- mantelscanner en alarm;
- warmtebelasting, verblijftijd, puff zonder en met voorbereiding;
- K8 compileert;
- een bot-trainee doorloopt K8 volledig zonder strafpunten (`tests/helpers/k8bot.ts`).

## Opmerking bij de vergelijking met de vorige versie

De elf nieuwe meetpunten trekken elk een getal uit de gedeelde toevalsgenerator. Daardoor verschuiven het weer en de
meetruis ten opzichte van de vorige versie. De fysica van de bestaande blokken is ongewijzigd.
