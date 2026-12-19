# Trainingsscenario's

| Scenario | Beginstand | Inhoud |
|---|---|---|
| **K1 · Volledige koude opstart** | black plant (`setPlantDark`) | ketel, rookgasweg, kiln, beide branders, opwarmen, kalk, vrijgave afvalvoeding |
| K2 · Voeding in dienst nemen | warm, voeding stil | hydrauliek, apron feeder, batch, één cyclus, automaat (vervolg op K1) |
| K3 · Brand in de voedingschute | warm | alarm, voeding stoppen, stoom, herstel |
| K4 · Uitval hydraulische pomp | warm | zonder gids |
| K6 · Wisselende stoomafname | warm | stadsverwarming, turbinetrip, koude avond |

De vroegere scenario's "K1 koude opstart kiln" en "K5 ketel in bedrijf" zijn samengevoegd in de nieuwe K1.

## K1 – volledige koude opstart

**Waarom het voeden een apart scenario blijft (K2)**

- De voedingslijn (apron feeder, chute met luchtsluis, pusher, kiln-luik, vatenlader) is sterk leveranciersafhankelijk.
- Ze wordt ook los van een opstart geoefend, bijvoorbeeld na een voedingsstop.
- K1 eindigt waar K2 begint: "Feeding permissive RELEASED".

**Beginstand `setPlantDark(w)`**

- Dit is de koude toestand, met daarbovenop:
  - de ketel buiten bedrijf (`setBoilerOff`);
  - de ID-fan M-14001 gestopt, met PIC-02006 in MAN;
  - de scrubberpompen P-12001-A/B en P-12002-A/B gestopt;
  - de quenchwaterpomp P-09001-A/B van de EV-koeler gestopt.
- Doekenfilter (HGF), kalkdosering (LSD), afdichtingslucht en aandrijving staan in de koude toestand al stil.

**Fasen**

| Fase | Stappen | Display |
|---|---|---|
| A · Ketel | P-07001A + LICAS-07003, ontgasser (PICA-07007 / TICA-07006), P-07005A, FIC-07001 CAS + LICAS-08002 −50 mm, trommel > AL, afblaas open | BFW, BOILER |
| B · Rookgasweg en trek | P-12001 + P-12002 (FRP nat), T-12001 noodwater gereed, P-09001, ID-fan M-14001, PIC-02006 AUTO −1 mbar, HGF START | SCRUBBER, QUENCH, IDF, BHF |
| C · Kiln | M-02002, M-02003/M-02004 + SIC-02003 40 % (of EM-02001 START) | KILN |
| D · Kilnbrander | SEQ-02001 START, spoelen + valve proving, ontsteken (stap 080) | BMS |
| E · SCC-brander | SEQ-04001 START tot stap 080 | BMS SCC |
| F · Opwarmen | kiln > 400 °C (stap 085), ketel onder druk (afblaas dicht, PICAS-08001B AUTO, > 20 barg), LSD START | KILN, BOILER, LIME |
| G · Klaar voor afval | M-04001 (SCC-lucht), M-04002 (natte asafvoer), SIC-02003 CAS, "Feeding permissive RELEASED" (kiln stap 095, SCC ≥ 850 °C) | SCC, KILN, HOME |

**Vergrendelingen die de volgorde afdwingen**

- *Branderstart, SEQ-02001 en SEQ-04001:*
  - trommelniveau > AL;
  - **ID-fan F-14001 in dienst** (nieuw);
  - **een scrubber quench pump P-12002 in bedrijf** (nieuw).
- *Afvalvoeding (C&E):*
  - kiln en SCC op temperatuur;
  - HGF "flue gas clear";
  - **kalkdosering LSD in dienst** (nieuw);
  - noodwater T-12001 beschikbaar;
  - primaire lucht en SCC-lucht in bedrijf;
  - kiln op normaal toerental;
  - natte asafvoer met water.

**Duur en strafpunten**

- Met een ideale operator duurt de opstart ± 15–20 h simulatietijd. Gebruik 10× tijdens het spoelen en 50× tijdens het opwarmen.
- De ketel haalt met alleen de steunbranders geen 39,5 barg. Daarom vraagt fase F > 20 barg; de nominale druk volgt met het afval (K2).
- Strafpunten:
  - brandertrip;
  - brander aan met stilstaande kiln;
  - ketel-SIS;
  - noodwater van de quench aangesproken;
  - FRP > 95 °C;
  - noodstop.

## Navigatie

- **HOME** toont naast de kiln, de SCC en de ketel nu ook een vereenvoudigde rookgasreiniging, van rechts naar links:
  - EV-koeler, reactor (met LIME), doekenfilter, scrubber, ID-fan, schouw.
  - Elk blok opent zijn L2-display en toont één kernwaarde.
- **Elk L2-display van de hoofdlijn** heeft een link naar het vorige (◄, stroomopwaarts) en het volgende (►, stroomafwaarts) display:
  FEED ↔ KILN ↔ SCC ↔ BOILER ↔ QUENCH ↔ REACTOR ↔ BHF ↔ SCRUBBER ↔ IDF.
- **Zijtakken:** LANCES (KILN/SCC), BFW (BOILER), LIME (REACTOR), BHFCLEAN (BHF), ANALYSIS (KILN/SCC).

## Noodschoorsteen UC-04001 tijdens de opstart

**Wat er gebeurt**

- Een SIS-oorzaak opent XV-04001 en tript beide branders:
  - trommeldruk SHH, trommelniveau SLL/SHH;
  - EV-koeler > 260 °C, scrubberquench > 95 °C;
  - O2 SLL;
  - noodstop.
- UC-04001 blijft open tot een reset. Een brander kan pas resetten als XV-04001 weer dicht is.

**Typische fout in K1: de afblaas in MAN dichtzetten**

- Zonder export (XV-08001 is dicht in de black plant) stijgt de druk tot 43,5 barg.
- Na de trip blijft de ketel op druk, want er gaat geen stoom meer weg. De oorzaak blijft dus actief, en een reset sloot vroeger
  de klep heel even, waarna ze meteen weer opende. Zonder uitleg.

**Nu**

- `resetRelease()` weigert zolang de oorzaak actief is. De melding geeft de oorzaak én de remedie, bijvoorbeeld "open de
  afblaas PCV-08002 (PICAS-08001B in MAN > 50 % of AUTO)".
- Op beide BMS-schermen staan de status, de remedie en een knop **RESET UC-04001**. Het SCC-scherm gebruikt dezelfde logica.
- Is de oorzaak weg, dan meldt het advisory-alarm UC-04001/RESET_READY dat de reset mag.
- De burner-reset zegt nu: "Noodschoorsteen XV-04001 open – eerst RESET UC-04001".
- K1 waarschuwt in de stap "ketel onder druk" voor deze fout. De aanbevolen werkwijze is PICAS-08001B in AUTO met SP 39,5 barg: de
  regelaar bouwt de druk op en opent zelf de afblaas.
