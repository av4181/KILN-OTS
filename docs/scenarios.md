# Trainingsscenario's

| Scenario | Beginstand | Inhoud |
|---|---|---|
| **K1 · Volledige koude opstart** | black plant (`setPlantDark`) | ketel, rookgasweg, kiln, beide branders, opwarmen, kalk, vrijgave afvalvoeding |
| K2 · Voeding in dienst nemen | warm, voeding stil | hydrauliek, apron feeder, batch, één cyclus, automaat (vervolg op K1) |
| K3 · Brand in de voedingschute | warm | alarm, voeding stoppen, stoom, herstel |
| K4 · Uitval hydraulische pomp | warm | zonder gids |
| K6 · Wisselende stoomafname | warm | stadsverwarming, turbinetrip, koude avond |
| **K7 · Rondleiding hot plant** | warm | per L2-scherm: waar zit de regeling, welke trendgroep, wat doet een wijziging |
| **K9 · Scrubber in bedrijf** | warm | quenchpomp weg met reserve op LOCAL (noodwater), zure piek (PVC/zwavel), drift van een pH-meting: waar zie je het en wanneer grijp je in |
| **K10 · Rookgasreiniging** | warm | verstuivingslucht weg (natte bodem), doekbreuk (compartiment zoeken), proef 170 °C (kalkverbruik ↔ dauwpuntmarge) |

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

## K7 – rondleiding warme installatie

Leerscenario zonder storingen: per L2-scherm minstens één stap, 30 stappen in 9 fasen. Elke stap heeft voorwaarden
die live afgevinkt worden in de gids (links onderaan "Voorwaarden om door te gaan").

| Fase | Scherm | Stappen |
|---|---|---|
| A · Voeding | FEED | trendgroep "Voeding"; het scenario maakt SW1 droger en kunststofrijker (20 MJ/kg, 12 % vocht, 8 % as): zoek de samenstelling in "Waste composition" en het effect in de trendgroepen "Primaire lucht" (luchtvraag FY-02001 → FICAS-02001 stijgt) en "Stoomtrommel"/"Ketel" (meer stoom) |
| B · Kiln | KILN | samenstelling terug; FICAS-02001 in AUTO +2500 Nm³/h (O2 ↑, kilnvoorkant ↓) en −2500 Nm³/h (O2 ↓, voorkant ↑, CO ↑); terug in CAS |
| C · SCC | SCC | AIC-04001 in MAN op 60 %: F-04001 geeft meer lucht, TICAS-04001 zakt, B-04001 geeft meer olie; terug in AUTO |
| D · Ketel | BOILER | trendgroepen "Stoomtrommel" en "Ketel"; afnemer −40 % (exportdruk PIC-08008 stijgt, PCV-08001 knijpt) en terug; trommeldruk 37,5 barg (swell, lagere verzadigingstemperatuur, TIAS-08011 ↓) en terug (shrink); roetblazen XV-08005 (TIAS-08011 ↓); faceplates TIC-08012 en FIC-07001 |
| E · Quench | QUENCH | LIAS-09001 en XV-09001: T-09002 gevuld door de scrubberspui en suppletie (40/70 %), geleegd door de lansen |
| F · Reactor | REACTOR | trendgroep "Emissies"; AIC-16030 op 30 mg/Nm³ (meer kalk) en terug op 50 |
| G · Doekenfilter | BHF, BHFCLEAN | PDIS-11007 als maat voor de vervuiling; handmatige reinigingsronde (CLEAN) |
| H · Scrubber | SCRUBBER | trendgroep "Scrubber: pH en spui"; pH-SP 7,5 (meer NaOH) en terug; geleidbaarheid-SP 50 mS/cm (meer spui naar T-09002) en terug |
| I · ID-fan | IDF | trendgroep "Trek"; PIC-02006 op −2 mbar (ID-fan sneller, alle drukken negatiever) en terug |

**Hoe de simulator ziet wat je opent.** De HMI meldt elke geopende display, faceplate, trendgroep en het venster
"Waste composition" aan het lopende scenario (`notes['ui:opened:…']`). De procesreacties worden beoordeeld op een
gefilterde waarde (τ 2 min) ten opzichte van de waarde bij het begin van de stap, omdat elke push O2 en de
kilntemperatuur laat schommelen. Nieuwe trendgroepen: "Emissies (na filter / schouw)", "Scrubber: pH en spui" en
"Trek: onderdruk kiln → ID-fan".

## K9 – scrubber in bedrijf: bewaken en ingrijpen

Geleid scenario (strikte volgorde, 9 stappen in 5 fasen) op de warme installatie. De storingen worden gestart en
hersteld door de stappen zelf (`onStart`), zodat de trainee telkens één situatie tegelijk ziet. Nieuwe trendgroep
"Scrubber: bewaking": FSA-12003, UY-12001, AI-16030, AT-12001, AT-12004, FIA-12002, AI-14006, LICAS-12004.

| Fase | Wat gebeurt er | Eerste signaal | Beveiliging | Operator |
|---|---|---|---|---|
| A · Overzicht | – | – | – | scherm, AICA-12004, trendgroep; de grenzen kennen (75/85/95 °C, 40/25 m³/h, 45/20 %, pH 5,5/8,5) en bevestigen |
| B · Quench | P-12002-A valt uit, P-12002-B staat na onderhoud op LOCAL (geen automatische overname) | FSA-12003 LL, UY-12001 stijgt (± 72 °C) | UIC-12001 opent het noodwater uit T-12001 | B op REMOTE en starten, A op STOP; na de herstelling A standby, T-12001 bijvullen met V-12401 tot ≥ 85 % |
| C · Zure piek | SW1 met 6× chloor en 4× zwavel | AI-16030 piekt (≥ 150 mg/Nm³, ± 1,8–4 × de basis), kalk FI-16021 op 300 kg/h | droge trap (kalk, bicarbonaat) en de pH-regeling | volgen; ingrijpen (doorzet terug) pas als AICA-12004 > 90 % of de schouw-HCl stijgt |
| D · pH-meting | AT-12001 drift (+0,4 pH/min, status GOOD) | AT-12001 en AT-12004 lopen uiteen | geen (de DCS ziet het niet) | AICA-12004 in MAN op de normale uitgang; na kalibratie SP terug op 7,0 (in MAN volgt het SP de meting) en AUTO |
| E · Samenvatting | – | – | – | drie regels: koeling eerst; een regeling die het haalt laat je werken, maar je bewaakt haar reserve; metingen die uiteenlopen vertrouw je niet |

Strafpunten: FRP-trip (SIS), sumpniveau onder SLL, T-12001 onder 30 %, schouw-HCl > 10 of SO2 > 50 mg/Nm³, pH < 6,
brandertrip. Test: `tests/scenarios.test.ts` (ideale operator, alle stappen, geen strafpunten).

## K10 – rookgasreiniging: EV-cooler, reactor en filter

Geleid scenario (9 stappen in 5 fasen) op de warme installatie, in dezelfde vorm als K9. Nieuwe trendgroep
"Rookgasreiniging: bewaking": TT-09006, PIA-09004, LI-09016, TDI-09017, FI-16021, AI-16030, PDIS-11007, AIA-46043.

| Fase | Wat gebeurt er | Eerste signaal | Automatiek | Operator |
|---|---|---|---|---|
| A · Overzicht | – | – | – | QUENCH-scherm, TICA-09006, trendgroep; de grenzen kennen en bevestigen |
| B · Verstuivingslucht | PCV-09002 valt weg: druppels ± 400 µm | PIA-09004 LO, LI-09016 HI (± 900 kg/h water in de kegel) | TICA-09006 houdt 195 °C en opent dus nog méér water | SP naar 210–220 °C (minder water), niet boven 230 °C (SIS 260); lansen niet uitzetten. Na herstel: SP terug 195 °C |
| C · Doekbreuk | 5 % ongefilterd in compartiment 4 | AIA-46043 ± 50 mg/Nm³, schouw ± 30 mg/Nm³; ΔP verandert nauwelijks | geen | compartimenten één voor één OUT, ± 2 min per compartiment; het lekke OUT laten (ΔP + 3 mbar). Na herstel: IN |
| D · Temperatuur en kalk | proef: SP 170 °C | kalk FI-16021 zakt ± 50 % (AIC-16030 ziet minder HCl), TDI-09017 krimpt | AIC-16030 | terug naar 195 °C: bicarbonaat, dauwpuntmarge, lage last |
| E · Samenvatting | – | – | – | water dat niet verdampt is erger dan een paar graden te warm; stof = zak stuk; temperatuur is een knop voor het reagensverbruik |

Strafpunten: SIS (TIAS-09008 > 260 °C of FRP-quench), TIAS-09008 > 230 °C, kegel vol (LAH-09002), schouwstof langer
dan 10 min boven 10 mg/Nm³, filter-ΔP > 30 mbar, dauwpuntmarge < 0 K, schouw-HCl > 10 mg/Nm³, brandertrip.
Test: `tests/scenarios.test.ts` (ideale operator vindt compartiment 4 door ze één voor één af te zetten).

