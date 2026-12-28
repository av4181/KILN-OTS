# Fase 2 – toestellen met standaardstoringen, storingsbeheer en terugkoppelblokken

Bouwt verder op Levering 1 en fase 1. Alleen toevoegingen. Met alle storingen op hun standaardwaarde rekent de
installatie exact zoals voorheen; alle bestaande tests slagen ongewijzigd.

## Wat de instructeur merkt

- **Meer storingen per toestel**, voor elk toestel van hetzelfde type gelijk (zoals in K-Spice):
  - *Kleppen en dempers* (regelkleppen, gaskleppen, rookgasdempers): naast instrumentenlucht weg, vast en inwendig lek
    nu ook *vast op een stand*, *trage aandrijving*, *stiction/dode band* (veroorzaakt limit cycling in de regelkring)
    en *positionerafwijking*.
  - *Transmitters*: naast bias, drift, bevroren/faal laag/faal hoog en ruis nu ook *spanfout*, *dode band*
    (vastzittend membraan) en *vertraging* (verstopte impulsleiding of monsterleiding van een analysator).
- **Ketel B-08001** (nieuw bij de instructeur): *lek in een verdamperpijp* (water uit de trommel verdampt in het
  rookgas: stoomdebiet zakt terwijl de voeding blijft, trommelniveau daalt, rookgas na de ketel kouder),
  *trommelveiligheidsklep laat door*, *versnelde vervuiling*.
- **Doekenfilter S-11001** (nieuw): *doekbreuk per compartiment* (stofemissie stijgt, AIA-46043 gaat in alarm) en
  *verblinde doeken* (drukval stijgt).
- Deze verschijnen vanzelf in het bestaande instructeurspaneel onder "Veldstoringen per apparaat"; het scherm zelf is
  niet veranderd.

## Nieuw onder de motorkap

| Bestand | Inhoud |
|---|---|
| `src/model/process/core/actuator.ts` | Standaardstoringen van een klepaandrijving (vast op stand, traag, stiction, positionerafwijking), gedeeld door alle klepsoorten. |
| `src/model/core/malfunctions.ts` | Storingsbeheer: één register van 172 toestellen in groepen (transmitters, kleppen en dempers, ventilatoren, motoren, branders, afvalvoeding, proces); storing meteen zetten of **plannen met vertraging en ramp** ("lek van 0 naar 1 kg/s over 10 min, beginnend over 2 min"); overzicht actieve storingen; alles terug normaal; journaal; de planning gaat mee in snapshots. `plant.malfunctions`. |
| `src/model/process/devices/fieldResponse.ts`, `src/controller/fieldResponses.ts` | Terugkoppelblokken voor hulpsystemen zonder fysisch model (smeeroliepomp, koelwater, instrumentenlucht, hydrauliek): commando → terugmelding na looptijd + analoge waarde. Storingen: start niet, trip (vergrendeld), terugmelding weg, afwijking, traag. Configuratie als JSON, uitgangen als tags. `addFieldResponse(plant, cfg)`. |
| `src/model/core/steady.ts` | Stationariteitsbewaking (K-Spice SteadyStateIdentifier) op tags met tolerantie en venster. `plant.addSteadyState(...)`. Voor startcondities, validatie en scenario's. |
| `src/controller/malfunctionRegistry.ts` | Registreert alle toestellen van Struga per groep in het storingsbeheer. |
| `tests/devices.test.ts` | 12 tests: kleppen, dempers, gaskleppen, transmitters, storingsbeheer (vertraging, ramp, journaal, snapshot), terugkoppelblokken, stationariteit, ketel- en filterstoringen op de warme installatie. |

## Gewijzigd

| Bestand | Wijziging |
|---|---|
| `model/process/gas/valve.ts`, `gas/gasnet.ts` (Damper), `burner/gasValve.ts` | standaardstoringen van de aandrijving toegevoegd |
| `model/process/core/instruments.ts` | Transmitter: spanfout, dode band, vertraging |
| `model/process/boiler/boiler.ts` | ketelstoringen (verdamperlek met massabalans trommel en energiebalans rookgas, PSV doorlaten, vervuiling) |
| `model/process/fgt/baghouse.ts` | doekbreuk per compartiment (bestond al als invoer, nu als storing), verblinding |
| `model/control/plant.ts` | `malfunctions`, `addSteadyState`; storingsplanning loopt in de rekenstap mee |
| `controller/kilnWorld.ts` | ketel en filter bij de instructeursstoringen; register per groep |

## Controle

- Typecheck en build zonder fouten; alle bestaande tests en de nieuwe slagen (zie begeleidende boodschap).
- Proef op de warme installatie, lek 1 kg/s na 5 min: stoom 3,63 → 2,62 kg/s, voeding 3,49 → 3,59 kg/s, trommelniveau
  −17 → −42 mm, rookgas na de ketel 362 → 347 °C. Doekbreuk 10 % in één compartiment: stof 2 → > 50 mg/Nm³.

## Niet in deze fase

- Pompen als eigen toesteltype (curve, cavitatie, slijtage): de voedingswater- en wasserpompen zitten nu als
  eenvoudige aan/uit-elementen in de units; een generieke pompklasse vraagt een aanpassing van die units.
- Randvoorwaarde-blokken (StreamBoundary) en elektrische verdeling (fase 4).
- Geen nieuw scherm voor het storingsbeheer (planning met vertraging en ramp, actieve storingen); het is beschikbaar
  via `plant.malfunctions` en in scenario's. Een instructeursblok kan later, net als het C&E-scherm.
