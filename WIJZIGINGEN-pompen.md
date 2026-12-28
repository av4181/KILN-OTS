# Pompklasse en ontbrekende ketelstoringen

Bouwt verder op fasen 1 t/m 5 en het C&E-scherm. Alleen model en controller; geen wijzigingen aan de view.
Referentie: K-Spice *CentrifugalPump* en *HeatExchangerStream* (lekken). Zonder storing blijven alle bestaande
waarden exact gelijk (alle bestaande tests slagen).

## Nieuw: `src/model/process/devices/pump.ts` – CentrifugalPump

| | |
|---|---|
| Pompcurve | H(q) = H₀ − (H₀ − H_nom)·(q/q_nom)²; vermogen ρ·g·Q·H/η; stroom uit vermogen en spanning |
| NPSH | vereist NPSHr·max(0,3; (q/q_nom)²); beschikbaar NPSHa − zeefverlies·(q/q_nom)² |
| Cavitatie | 0…1, eerste orde (τ = 10 s); verlaagt de opvoerhoogte tot 60 %, verhoogt trilling en lagertemperatuur |
| Storingen | `wear` slijtage (0–0,5), `clogging` verstopping waaier (0–3), `strainer` vuile aanzuigzeef (0–15 m), `bearing` lagerschade (0–1) |
| Uitgangen | headFactor, flowFactor, head, cavitation, powerKw, current, vibration, bearingT |

De pompen staan in de storingslijst van de instructeur onder de groep **Pompen**:

| Pomp | Dienst | NPSHa uit |
|---|---|---|
| P-07005A/B | ketelvoedingswater | niveau en druk ontgasser (verzadigingsdruk afgetrokken) |
| P-09001-A/B | sproeiwater EV-koeler | niveau T-09002 |
| P-12001-A/B | wasser (scrubber) | niveau put wasser |
| P-12002-A/B | quench wasser | niveau put wasser |

Koppeling met het procesmodel:
- **voedingswater**: shutoff-druk en pompweerstand van de ketelvoeding volgen headFactor/verstopping; trilling
  VIA-07001/2 en lagertemperatuur TIA komen uit het pompmodel;
- **wasser**: debiet quench/recirculatie (16 / 56 m³/h) maal flowFactor van de lopende pomp;
- **sproeiwater**: drukval en maximum debiet volgen het pompmodel.

## Ketel B-08001: twee nieuwe lekken

| Storing | Bereik | Wat de operator ziet |
|---|---|---|
| `ecoLeak` economiserlek | 0–2 kg/s | voeding > stoom, trommelniveau zakt, rookgas na de ketel kouder, meer H₂O in het rookgas |
| `shLeak` oververhitterlek | 0–1 kg/s | trommel verdampt meer dan er naar de stoomkleppen gaat; voeding > stoom, H₂O in rookgas |

Het lekdebiet schaalt met √(Δp) ten opzichte van de nominale druk (max. 1,2×), zoals het bestaande verdamperlek.

## Bestaande fout hersteld: reservepomp startte niet na een trip

Na een trip van een lopende voedingswaterpomp (bv. VHH-trilling) startte de reservepomp niet, en daarna probeerde
de standby-logica de getripte pomp opnieuw te starten. Nu:
- een pomp met een first-out (trip) telt als "verloren" en start de reserve;
- een getripte pomp wordt nooit als reserve gekozen.

## Tests

`tests/pumps.test.ts` (7 tests): curve en storingen van het model, lagerschade → trip → reservepomp,
vuile zeef → cavitatie, slijtage quenchpomp → debiet, economiser- en oververhitterlek.
