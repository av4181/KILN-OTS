# Fase 1 – regel-, logica- en signaalbibliotheek, C&E, alarmen en PID

Bouwt verder op Levering 1 (modelkern). Alleen toevoegingen; bestaande lussen, vergrendelingen en de view zijn
ongewijzigd. Bestaande PID-lussen rekenen exact zoals voorheen (de nieuwe opties staan standaard uit).

## Waarom

Tot nu toe stond de regelstrategie van Struga in TypeScript-code in de units. Met deze fase kan de logica van een
klant als **configuratie** ingelezen worden, met dezelfde bouwstenen als in K-Spice of in een DCS/PLC: functieblokken
in een vaste volgorde, een cause & effect-matrix, alarmen met vertraging en vergrendeling. Dat is de voorwaarde om een
tweede installatie (Veolia, Suez …) zonder programmeren op te zetten.

## Nieuw

| Bestand | Inhoud |
|---|---|
| `src/model/control/fb/blocks.ts` | 55 functieblokken met de K-Spice-namen: logica 7, latches 4, timers 7, vergelijkers 4, rekenen 18, signaal 7, selectie 8. Gewone data (type, parameters, toestand, uitgangen), dus vanzelf in elke snapshot. Elke parameter kan ook bedraad worden. |
| `src/model/control/fb/diagram.ts` | Regeldiagram als JSON: geordende blokken, verwijzingen naar constanten, andere blokken (`id.uitgang`) of tags (`BLOK:tag`), terugkoppeling via een later blok (vorige rekenstap), schrijfregels met `when` en `onChange`. Alle configuratiefouten worden samen gemeld. Uitgangen en parameters zijn tags. |
| `src/model/control/override.ts` | Override-selectie (laagste/hoogste uitgang) met externe reset: de niet-geselecteerde regelaars volgen, dus geen windup en stootvrije overname. |
| `src/controller/config/demoLogic.ts` | Voorbeeld op echte Struga-tags: SCC-temperatuur 2oo3 (mediaan, stemming met degradatie bij een slecht kanaal, 850 °C-bewaking, stijgsnelheid) en een C&E-matrix. Leest alleen, wordt niet standaard geladen. |
| `tests/controlLibrary.test.ts` | 25 tests: alle bloktypes, diagrammen (bedrading, schrijven, terugkoppeling, fouten, snapshot), C&E, alarmen, PID, override, voorbeeld op de echte installatie. |

## Gewijzigd

| Bestand | Wijziging |
|---|---|
| `model/control/ce.ts` | Cause & effect naar K-Spice: vertraging en inhibit per oorzaak, vergrendeling, reset (per effect en globaal, alleen als geen oorzaak meer actief is), override per effect, first-out in de tijd, journaal, configuratie met tagvergelijkingen en schrijfacties. Zonder `update()` werkt de matrix zoals voorheen. |
| `model/control/alarms.ts`, `types.ts` | Alarmen onderdrukken (blijven werken en gelogd, maar verborgen), blokkeren (conditie genegeerd), vergrendelen (tot reset), in- en uitschakelvertraging per alarmdefinitie. Alles gaat naar het journaal. |
| `model/control/pid.ts` | Gain scheduling (`kpSchedule`), error-squared (`errSquared`), externe reset voor override; `kpNow` toont de actuele versterking. Zonder deze opties exact `kp`. |
| `model/control/plant.ts` | `tagRef` (tag één keer opzoeken), `addDiagram`, `addCauseEffect`, `addOverride`; elk wordt een benoemd blok in fase CONTROL met eigen tags. |
| `README.md` | sectie over logica als configuratie |

## Voorbeeld

```json
{
  "tag": "DEMO-SCC",
  "blocks": [
    { "id": "med", "type": "Median", "in": { "in": ["TI-04001A:pv", "TI-04001B:pv", "TI-04001C:pv"] } },
    { "id": "hh", "type": "VotingLogic", "params": { "m": 2, "limit": 1250, "badLo": 0, "badHi": 1600 },
      "in": { "in": ["TI-04001A:pv", "TI-04001B:pv", "TI-04001C:pv"] } },
    { "id": "hhDelay", "type": "TimerOn", "params": { "delay": 2 }, "in": { "in": "hh" } }
  ]
}
```

Daarna `DEMO-SCC:hhDelay.out` gebruiken als oorzaak in een C&E-matrix, of met een schrijfregel naar een toestel sturen.

## Niet in deze fase

- Geen schermen: de C&E-matrix, onderdrukte en geblokkeerde alarmen en de diagrammen zijn via tags en de API
  bereikbaar, maar hebben nog geen eigen weergave in de view. Dat kan als aparte stap, zonder de bestaande schermen
  te veranderen (bijvoorbeeld een extra blok in het instructeurspaneel).
- De bestaande vergrendelingen in de units zijn niet omgezet naar configuratie; dat gebeurt per klant of per unit
  wanneer gewenst.

## Volgende fase

Fase 2: toestellen met standaardmalfuncties (regelklep, aan/uit- en motorklep, pomp, schakelaar, transmitter met
bad value) en terugkoppelblokken voor niet-gemodelleerde hulpsystemen.
