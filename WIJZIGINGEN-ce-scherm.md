# Cause & effect-scherm en C&E-01005 afvalvoeding

Bouwt verder op fasen 1 t/m 5. Eén nieuw scherm in de view (onder FEED, keuzelijst ▾ → *Cause & effect*); de
bestaande schermen zijn ongewijzigd.

## De vrijgave van de afvalvoeding is nu een echte C&E-matrix

De vrijgave stond in één functie met ± 25 voorwaarden in een vaste volgorde (C&E 03.1, FD 02.0 §3.6). Daarnaast
controleerden drie andere plaatsen elk een deel ervan apart:
- de vergrendeling van het kiln-luik XV-01011;
- de wachtstap van de voedingscyclus;
- de automatische start van de cyclus.

Alles loopt nu via de matrix **CE-01005**:

| | |
|---|---|
| Oorzaken | 23, met dezelfde meldingen in dezelfde volgorde als voorheen. Zonder overbrugging verandert er niets aan de voeding (alle bestaande tests slagen). |
| Veiligheidsoorzaken (🔒) | noodstop veld, noodstop BMS, noodschoorsteen XV-04001 open, kilnbrander getript, kilnbrander niet in RUN, SCC-brander getript. Niet te overbruggen. |
| Effect E1 | *Voedingsluik geblokkeerd*: houdt een lopende cyclus tegen vóór het luik opengaat. Alleen veiligheidsoorzaken; niet te overbruggen. |
| Effect E2 | *Vrijgave afvalvoeding (reject feed released)*: alle oorzaken. Overbrugbaar met een reden. |

Een **inhibit** op een oorzaak of een **override** van E2 werkt echt door: het luik, de cyclus en de automatische start
volgen de matrix. Veiligheidsoorzaken blijven blokkeren, ook bij een override van E2.

## Het scherm

- **Matrix:**
  - per oorzaak het nummer, de omschrijving, de live toelichting (meetwaarde en grens, zelfde tekst als de melding
    op het voedingsscherm), de toestand (NORMAL / ACTIVE / ACTIVE (INH)) en 🔒 of INH;
  - per effect een kruis, rood als de oorzaak blokkeert, en **FO** voor de first-out;
  - onderaan de toestand van elk effect (ACTIVE / OVERRIDDEN / NOT ACTIVE).
- **Uitleg** bij de geselecteerde oorzaak of het geselecteerde effect:
  - waarom de oorzaak bestaat en welk risico een overbrugging meebrengt (bv. IED art. 50 voor de 850 °C, drukstoot
    bij een koude ovenvoorkant, brand in het doekenfilter);
  - wat een effect doet en hoeveel oorzaken een override buiten werking zet.
- **Overbrugging alleen met een geschreven reden** van minstens 10 tekens ("waarom, wie ging akkoord, tot wanneer"):
  - de knop blijft uit tot de reden lang genoeg is;
  - de reden, de gebruiker (rol) en het tijdstip worden bewaard en getoond;
  - ze gaan naar het journaal (C&E, CHANGE, met "reason: …");
  - ze gaan mee in snapshots.
- **Register van actieve overbruggingen**, over alle matrices: wie, hoe lang al, en de reden. Klik om naar de
  oorzaak of het effect te springen.
- Werkt voor elke C&E-matrix in de plant (ook die uit configuratie, fase 1); met meer dan één matrix verschijnen
  tabbladen.

De teksten op het scherm zijn Engels, zoals de rest van de HMI.

## Bestanden

| Bestand | Wijziging |
|---|---|
| `src/model/control/ce.ts` | uitleg en bescherming per oorzaak en effect, live toelichting, reden/gebruiker/tijd per overbrugging (`notes`), `setInhibit`/`setOverride` geven `false` bij een beschermd item, `causeBlocking`, optie om oorzaakwijzigingen niet te loggen |
| `src/model/control/plant.ts` | journaalregel met reden en gebruiker |
| `src/controller/kilnWorld.ts` | vrijgave afvalvoeding als C&E-01005 met uitleg per oorzaak; luik, cyclus en automaat via de matrix |
| `src/view/ceDisplay.ts`, `displays.ts`, `kiln.css` | het scherm (L3 onder FEED) |
| `tests/feedCe.test.ts` | 3 tests: matrix en beschermde oorzaken, inhibit met reden die doorwerkt + journaal + snapshot, override van E2 met noodstop die toch blokkeert |

## Mogelijke vervolgstappen

- De rol bepalen die mag overbruggen (nu elke rol; de rol staat in het register en het journaal).
- Een overbrugging met een einddatum die vanzelf vervalt (zoals bij shelving van alarmen).
- Op het HOME-scherm toont "Feeding permissive" nog BLOCKED tijdens een override; een melding "OVERRIDE" zou daar
  passen.
- Andere C&E's van Struga (ketel-SIS, rookgasreiniging C&E 03.x) op dezelfde manier omzetten.
