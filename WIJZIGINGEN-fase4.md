# Fase 4 – elektrische verdeling en motoren

Bouwt verder op Levering 1 en fasen 1, 2 en 3a. Alleen toevoegingen; de schermen zijn ongewijzigd. Zolang er geen
elektrische storing is, draait de installatie zoals voorheen.

## Wat de instructeur en de operator merken

- **Netstoring en spanningsdip.** Bij een dip van 0,5 pu gedurende 200 ms op de warme installatie:
  - vallen de directe starters af (35 → 12 motoren in bedrijf);
  - overbruggen de frequentieregelaars (ID-fan, branderventilatoren, SCC-ventilator) de dip;
  - tript de primaire luchtventilator, en daarmee beide branders;
  - lopen het quenchwater van de EV-koeler en de scrubber weg, met de bijhorende alarmcascade.
  Een afgevallen contactor schakelt niet vanzelf weer in: de operator moet herstarten.
- **In de DCS** krijgt elke motor een vergrendeling "PWR":
  - het toestel tript met first-out PWR;
  - een start wordt geweigerd met de reden ("Geen voeding: MCC-02 spanningsloos", "Motorbeveiliging: Thermische
    overbelasting (49)", "Onderspanning: motor afgevallen", "Startbeperking: max. n starts per uur");
  - dit gebruikt het bestaande vergrendelingsmechanisme, dus faceplate, first-out en alarmlijst tonen het zonder
    schermwijziging.
- **Nieuwe alarmen:**
  - bord of MCC spanningsloos (UV_ALM, kritiek);
  - inkomende schakelaar getript (TRIP_ALM);
  - motorbeveiliging aangesproken (PROT_ALM);
  - elke trip en elk sluiten van een schakelaar staat in het journaal (categorie ELECTRICAL).
- **Motorstroom met aanloopstroom** voor de motoren die in het procesmodel nog geen stroommeting hadden. Een directe
  start geeft ± 6 × In.
- **Storingen**, in het storingsbeheer onder de groep "Elektrisch":
  - net: netuitval, spanningsdip met diepte en duur;
  - borden en MCC's: inkomende schakelaar openen of sluiten (rol van de veldoperator), aardfout op het bord,
    schakelaar sluit niet;
  - motoren: beveiliging aangesproken (uitvinken = reset), aardfout, fase-uitval, mechanische overbelasting,
    geblokkeerde rotor, contactor sluit niet.
  Net en borden verschijnen ook in het bestaande instructeurspaneel. De motorstoringen (49 × 6) zitten alleen in het
  storingsbeheer en in scenarioscripts, om het paneel overzichtelijk te houden.

## Eendraadsschema Struga (vereenvoudigd)

```
GRID-20KV ─ TR-01 20/6,6 kV ─ HV-01 (6,6 kV) ─┬─ M-14001 ID-fan (355 kW, VSD)
                                               └─ TR-02 6,6/0,4 kV ─ MSB-01 (400 V) ─┬─ MCC-01 oven, voeding, branders, SCC (13 motoren)
                                                                                    ├─ MCC-02 ketel en water (4 pompen)
                                                                                    └─ MCC-03 rookgasreiniging (31 motoren)
```

De vermogens en het aanloopprincipe (direct of frequentieregelaar) zijn geschat uit de omschrijvingen en de
stroommetingen van het procesmodel; de echte waarden staan op het eendraadsschema en de motorlijst van de klant. Ze
zitten in één tabel (`STRUGA_ELECTRICAL` in `controller/electricalUnit.ts`) en zijn dus eenvoudig aan te passen.

## Model

| Onderdeel | Gedrag |
|---|---|
| Net (`Source`) | spanning in pu; netuitval; dip met restspanning en duur (een dip duurt minstens één rekenstap) |
| Bord / MCC (`Bus`) | inkomende schakelaar, impedantie (spanningsval ∝ stroom), overstroombeveiliging met vertraging, aardfout → schakelaar open, sluiten lukt pas na het wegnemen van de fout |
| Motor (`Motor`) | DOL, softstarter of VSD; aanloopstroom en aanlooptijd; contactor valt af onder 0,65 pu, VSD na een overbruggingstijd (0,3 s) onder 0,7 pu; thermische beveiliging I²t (τ 10 min, trip bij 1,15); aardfout; geblokkeerde rotor; startbeperking per uur |

Elke rekenstap: spanningen van boven naar onder, dan de motoren, dan de stromen van onder naar boven en de beveiligingen.

## Bestanden

| Bestand | Inhoud |
|---|---|
| `src/model/process/electrical/electrical.ts` | net, borden, motoren, elektrisch systeem (procesmodel) |
| `src/controller/electricalUnit.ts` | eendraadsschema Struga, koppeling met de DCS-toestellen (PWR-vergrendeling, stroom), alarmen, journaal, storingsregistratie |
| `src/controller/kilnWorld.ts` | elektrisch systeem na alle DCS-toestellen gebouwd; `world.el` |
| `tests/electrical.test.ts` | 9 tests: aanloopstroom DOL/VSD, beveiligingen, startbeperking, spanningsval, overstroom, aardfout op een MCC, dip met overbrugging en afgevallen contactor, configuratiefouten, koppeling met de DCS (trip, alarm, weigering, herstel), dip op de warme installatie |

## Gecorrigeerd uit Levering 1

- **Snapshots bij twee klassen met dezelfde naam.** De toestandsopslag hield prototypes bij op klassennaam. Met het
  elektrisch net bestaan er twee klassen `Source` (gasnetwerk en elektrisch net); na het laden van een snapshot kreeg
  de ene het prototype van de andere. De sleutel is nu uniek per klasse (`Source`, `Source#2`). Nieuwe test in
  `modelCore.test.ts`.
- **Dubbele storingsnaam M-14001.** De HS-motor van de ID-fan (eigen motormodel) en de elektrische motor hadden
  dezelfde naam in het storingsbeheer. De elektrische storingen heten nu `<tag>-EL` (bv. `M-14001-EL`); alarmen en
  journaal blijven op de DCS-tag.

## Niet in deze fase

- Turbogenerator en eilandbedrijf (PowerSystemManager, SynchronousMachine): Struga exporteert stoom maar heeft geen
  turbine in het model.
- Noodstroomaggregaat en UPS: de DCS en de instrumenten blijven gevoed; kleppen gaan pas naar hun fail-positie als de
  instrumentenlucht wegvalt (compressor niet gemodelleerd).
- Herstartsequentie na een netstoring (automatisch herstarten van kritieke verbruikers): dat is regelsysteemlogica
  van de klant en past later in een scenario of in de SFC-engine.
- Geen apart elektrisch scherm (eendraadsschema in de HMI); dat kan als aparte stap, net als het C&E-scherm.
