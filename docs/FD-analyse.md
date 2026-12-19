# Toetsing aan functionele ontwerpen (FD), een SCR/SNCR-sequentie en twee BMS-documenten

Bronnen:
- functioneel ontwerp FD 02.0 tot 02.10 van een referentie-installatie;
- FD 02.7 rev. 2b (SCR/SNCR, ureuminjectie);
- een BMS-beschrijving "General description of the BPS and BMS" (BMS-leverancier);
- een SRS-opstartprocedure van een zwavelbrander.

De referentie-installatie is gasgestookt met FGR en zonder vloeistoflansen. De logica is naar de equivalenten vertaald.

## 1. Vergrendelingen van de branders (FD 02.10 §2.5 / §3.5)

| FD-vergrendeling | in de OTS | Brander |
|---|---|---|
| T SCC-uitlaat HH 2oo3 (SIS) | TI-04001A/B/C > 1300 °C (2oo3) | beide (nieuw voor B-02001) |
| T kiln-uitlaat HH 2oo3 | TIA-04002A/B/C > 1300 °C | beide (nieuw voor B-04001) |
| T kiln-front HH | TIA-02001 > 1400 °C | beide (nieuw voor B-04001) |
| Kilndruk HH 2oo3 | PICS-02001 (bestond) | beide |
| PT-2212 LL (druk primaire lucht) | FICAS-02001 SLL of F-02001 gestopt terwijl de kiln-BMS loopt | B-04001 (B-02001 had al FSLL) |
| SCC-druk HH 2oo3 | PI-04001A/B/C > 3 mbarg (2oo3); PICA-04001 kreeg een HH-alarm | beide |
| WAC-niveau LL | LIAS-04001 < 20 % | beide |
| "Kiln not running while hot" | SAL-02001 < 0,05 rpm met TIA-02001 en TICS-04002 > 500 °C, 60 s | beide |
| ID-fan (BMS-beschrijving BPS: ID fan speed > MIN) | ID-ventilator gestopt | beide |
| Terugmeldfout kleppen (FD forced stop) | DC-faalalarm op XV-0n005/06/07/08 | per brander |
| Lambda-bewaking (BMS-beschrijving) | branderlucht < 0,9 × stoichiometrisch gedurende 10 s, met de brander vrijgegeven | per brander |

De extra vergrendelingen werken als trip zolang de brander loopt (stap ≥ 020). In rust (010) verschijnen ze als startvoorwaarde.

## 2. Kilnsequentie (FD 02.2 §2.1–2.3)

EM-02001 voert START in deze volgorde uit:
1. startvoorwaarden controleren;
2. afdichtingslucht F-02002 starten;
3. waarschuwingslamp XA-02001 15 s laten branden (OTS-tag; FD: 145XA-2215);
4. aandrijving M-02003/M-02004 starten;
5. SIC-02003 in CAS zetten.

Wat STOP, FORCED_STOP, het toerentalprogramma en de alarmen doen:
- **STOP** gaat pas onder 300 °C (TIA-02001 en TICS-04002).
- **FORCED_STOP** zet de aandrijving onmiddellijk stil.
- **Toerentalprogramma:**
  - 0,2 rpm bij opwarmen;
  - 0,3 rpm op één motor;
  - normaal toerental boven 500 °C aan beide zijden;
  - helling 0,05 rpm/min.
  - Het normale toerental is 0,4 rpm (de modelkalibratie, τ ≈ 73 min); de FD vraagt 0,6 rpm.
- **Alarmen:** "Kiln not running while hot" (CRITICAL, trip na 60 s) en "Kiln running while cold" (ADVISORY).

## 3. Steunbranders (FD 02.10 §2.6, BMS-beschrijving §3,  SRS §2.2)

- **Ontstekingspogingen.** Maximaal 3 pogingen met vloeibare brandstof (BMS-beschrijving; SRS: "maximum 3 starts", daarna trip en lock-out).
  - Na een mislukte waakvlam-TFI gaat de BMS naar stap 062. Daar blijven de waakvlamkleppen dicht en blaast ontstekingslucht de kamer 60 s door. Daarna volgt een nieuwe poging.
  - Een nieuwe poging mag alleen binnen de ontstekingsvrijgavetijd van 10 min na het voorspoelen (BMS-beschrijving). Daarna wordt eerst opnieuw voorgespoeld, met valve proving.
  - De SRS vraagt 6 min tussen herstarts zonder voorspoelen. Voor gas in een grote kamer is dat logisch. In de OTS is dit de parameter `retryWait`.
- **Opwarmprofiel** (FD §2.6.1): 300 s op 400 °C (8 h na nieuwe bekleding), 50 °C/h tot 700 °C, 100 °C/h tot het setpoint. Het profiel start vanaf de actuele temperatuur.
- **Bedrijf MOD / ON/OFF** (FD KBU.MODE / SBU.MODE):
  - In ON/OFF brandt de brander op vaste last. De TCV loopt daarbij met 1 %/s op vanaf laagvuur.
  - Boven de bovengrens volgt: 120 brandstof dicht, 130 naspoelen met de lans doorgeblazen, 160 STANDBY met de ventilator draaiend.
  - Onder de ondergrens herstart de brander via 040 (voorspoelen + VPS), zonder het opwarmprogramma.
  - Grenzen: kiln 950/1025 °C, SCC 1080/1150 °C (parameters).
- **Lans van de hoofdbrander** (BMS-beschrijving §6.2.2):
  - Bij een normale stop blaast de reinigingslucht de olielans door.
  - Na een TRIP staat er "oil lance NOT purged" en kan de operator PURGE LANCE geven. Daarvoor moet de brander uit zijn.

## 4. Vloeistoflansen – wat is overgenomen uit de SCR/SNCR-sequentie (FD 02.7)

| SCR/SNCR | Overgenomen voor vloeibaar afval |
|---|---|
| Stap 0 init (STOP = 0, FIC MAN 0) | ja: blokkleppen dicht, FICA volgt 0 |
| Stap 1 start conditions ok / C99 terug naar 0 | ja |
| Stap 2 plantlucht (verneveling) open, C3 luchtdruk > L | ja: verneveling open, C3 = XV open en debiet > L (ontbreekt bij pasteus afval) |
| Stap 3 pomp starten, C4 ureumdruk > L | aangepast: dubbele blokklep openen, C4 = ZSO beide en aanvoerdruk > L (aanvoer komt van de klantgrens, er is geen pomp) |
| Stap 4 debietregeling vrij (AUTO) | ja: FICA vrij (CAS vanuit TICS-04002 / TICAS-04001 of AUTO) |
| Stap 5 debietregeling MAN 0 + pomp stop | ja, in twee stappen: debiet naar 0 (5), blokkleppen dicht (6) |
| Stap 6 plantlucht dicht na timer 10 s | aangepast: eerst 30 s doorblazen met vernevelingslucht (7, uit BMS-beschrijving §6.2.2), daarna verneveling dicht (8), tenzij de andere lijn van dezelfde lans ze nog gebruikt |
| Startvoorwaarden: geen druk/debiet-LL, geen apparaatfout | ja: vrijgave kamer/brander, noodstop, kleppen beschikbaar, aanvoerdruk > L, verneveling beschikbaar |
| Stopvoorwaarden: druk LL / debiet LL | ja: aanvoerdruk LL 10 s, debiet LL bij open kleppen 60 s (verstopte lans) |
| Forced stop: verneveling LL | ja, plus noodstop, wegvallen van de vrijgave (FD §2.4 temperatuurvenster) en terugmeldfout blokklep |
| Vergrendeling regelklep (temperatuurvenster, ID-fan, luchtdruk) | als vrijgave: kamer ≥ 850 °C en brander in bedrijf (HCV: hoofdvlam) |
| Alarmen druk/debiet alleen actief bij een lopende pomp / open klep | ja: alarmen alleen met open blokkleppen |
| Redundante pompen, ureumtankverwarming, NO-voorwaartskoppeling | niet van toepassing (geen pomp in dit pakket; de dosering volgt de temperatuurregeling) |

Elke lijn heeft een eigen L4-sequentiedisplay (LS-L-02001 … LS-L-04002B). Daarop staan:
- de stappenketen met C1–C9/C99 en hun live toestand;
- START, STOP, PURGE en FORCED STOP;
- de start- en stopvoorwaarden, de vergrendelingen met first-out;
- de lijn zelf.

## 5. BMS-toetsing (BMS-beschrijving,  SRS) – stand na deze versie

| Eis | Status |
|---|---|
| Lektest vóór elke spoelcyclus, met de klepstand via terugmelding | ✓ VPS A–E bij elke start en herstart |
| Testtijd ≥ 30 s per klep (SRS) | ~ 22 s per test, plus 4 s ontlasten en 8 s stabiliseren; de parameter `vps.test` kan naar 30 s |
| Drukmeting voor de lektest 1oo2 (SRS) | ✗ één transmitter PIAS-0n006 (zo staat het op de P&ID) |
| Voorspoelen ≥ 5 volumes, lucht > 50 %, kleppen dicht, geen vlam | ✓ |
| Regelklep in ontstekingspositie bewaakt (ZSL) | ✓ ZI-0n001 laagvuur in stap 050 |
| Ontstekingspogingen en ontstekingsvrijgavetijd | ✓ nieuw |
| Vlambewaking hoofdvlam 2oo2 (BMS-beschrijving) | ✗ heeft één IR-detector (BI) en ionisatie op de waakvlam |
| Druk en debiet brandstof MIN/MAX (EN 746-2) | ~ druk LL/HH ✓, debiet MAX ✗ (FIA-0n003 heeft alleen AL) |
| Verbrandingslucht MIN en MAX (EN 746-2) | ~ MIN ✓, MAX ✗ |
| Lambda-bewaking | ✓ nieuw |
| Lans doorblazen bij stop, "lance not purged" na trip | ✓ nieuw |
| Verstuivingsmedium-druk > MIN (bij stoomverstuiving) | n.v.t.: de LFO-branders verstuiven met druk |
| Start/stop ook vanaf een lokaal paneel (LCP) | ✗ niet gemodelleerd |
| Start-up-overrides in het veiligheidssysteem, niet in de DCS (SRS) | n.v.t. in de OTS: BMS en DCS draaien in hetzelfde model |

## 6. Nog niet gedaan

- De hoofdsequentie van de hele lijn (FD 02.0 §3.2 stap 0–17), met OXI/RED, uitbrand- en afkoeltimers en de noodstroomsequentie.
- Debiet MAX voor de brandstof en de verbrandingslucht als trip.
- 1oo2 voor de lektestdruk.

## 7. Rookgasreiniging: FD 02.5 / 02.6 / 02.9, de verduidelijkingen 02.20, de C&E-matrices en de sequentieschema's

Bronnen:
- FD 02.6 rev. 4/6 (HGF), 02.5 rev. 7 draft (ATS, ARE, ASD), 02.9 rev. 4/6 (LSD, LSF), 02.3 rev. 5
  (FGR, SCA, WAC);
- 02.20 rev. 0 "clarifications";
- C&E 0X rev. 0 en CL-03.1 rev. 1 (met SIL);
- "Sequence_BP_BC_project_20171021.vsdx" (stappenschema's van MAIN, RAM, KILN, FGR, HTB/BAE/SB, ATS, ARE, LSD, LSF,
  HGF, HGF.AE, HGF.FC, KBU/SBU, SCR/SNCR).

de referentie-installatie heeft een keramisch heetgasfilter met 10 compartimenten, droge kalkdosering zonder natte wasser en een
tussentrechter voor het filterstof. De logica is vertaald naar de equivalenten.

### 7.1 HGF → doekenfilter S-11001 (`controller/filterCleaning.ts`)

| FD / C&E | In de OTS (tags) |
|---|---|
| HGF START / STOP / FORCED STOP, stappen 0–5, HGF-FLUEGAS.CLEAR | `HgfSequence`. STOP gaat pas door als de ID-fan stilstaat (C5). Knoppen op BHF (L2) en BHFCLEAN (L3) |
| HGF.AE stappen 1–9 (M082 → M081 → M074/77 → M073/76 → trechterschroeven, stop met AE.TIMER1/2) | `AshEvacuation`: V-10003 (M-10003) → C-11009 → C-11007/C-11008 → C-11001…06; de schroef van een compartiment buiten dienst blijft stil |
| HGF.FC stappen 1–6, TIME/DP-keuze, PBP.HGF.CLEAN, FC.TIMER1/2/3 | `FilterCleaning`. DP: start > SP1 = 20 mbar, reinigen tot < SP2 (02.20: SP2 in stap 6; FD-waarde 10 mbar, OTS-default 12 mbar omdat een puls realistisch 65 % van de koek verwijdert, zie hot-run.md). 120 s ΔP-controle per compartiment. TIME: één ronde per 60 min. Alarm bij max. reinigingstijd (TIMER3) |
| Compartiment buiten dienst: operator, inlaatklep niet open, klepfout, schuif niet open, trechterniveau | OUT/ISO-knop, of automatisch bij schuif V-1155x dicht, LIAS SHH of een klepfout. Uitlaatklep dicht en schroef stil (02.20) |
| Max. 1 compartiment buiten dienst (+1 in reiniging), uitlaatklep sluit alleen als ≥ N−2 andere open zijn | Weigering in `setCompMode`. HGF-stopvoorwaarde en alarm bij > 1 |
| Weergave CLEANING / OUT OF SERVICE / ISOLATED (kleppen, schuif, schroef) | Lampjes per compartiment. ISOLATED vraagt ook de schuif dicht en de schroef stil |
| Reinigingscontroller: S1…S10 vrijgave compartiment, S11 general release, S12 klaar | YS-11001…06 / YS-11011 / YS-11012 (stap 4) |
| Thermostaatsturing trechterverwarming (02.20) | TS-1100n SL/SH → EH-1100n |
| Lage persluchtdruk (PS-2660) | PAL-11009 → HOLD in stap 4 en startvoorwaarde HGF |

### 7.2 ATS / ARE / ASD → reststoflijnen T-10001 (`controller/conveyLine.ts`)

- **Gedeeltelijke verstopping** (FD "Alarms"):
  - Transportdruk > H: de draaischuif staat 60 s stil.
  - Is de druk dan terug, dan herstart ze na 20 s. Blijft ze hoog, dan volgt het alarm "partial obstruction".
  - Bij HH volgt een forced stop: lijnfout, de blower blijft blazen.
- **Drukalarmen** worden pas 30 s na de start van de blower actief.
- **STOP:** leegblazen 300 s (ATS/ARE.TIMER3) voor de blower stopt.
- **ARE:**
  - Startvoorwaarde: de ID-fan draait.
  - Toerental V-10002 (SIC-10002) = factor × toerental van de kalkdoseerschroef (145SIC-2550 = 145M084.SP1 × 145M122.1.RV).
  - Zonder kalkdosering geen recirculatie.
- **Niet overgenomen:**
  - de transportluchtverwarmers en hun TIC (staan niet op P&ID);
  - de alternerende cycli filter-/ketelas (heeft geen ketelas op die lijn);
  - de ASD-vrijgave met automatische reset (het lokale paneel loopt al via LOAD TRUCK).

### 7.3 LSD / LSF → kalkopslag en -dosering (`model/process/fgt/limeSystem.ts`, `controller/limeUnit.ts`, display LIME)

- **P&ID:** P&ID ontbreekt nog, dus de tags zijn OTS-tags in sectie 16 (T-16001, M-16020/22/23/25A/B,
  HV-16001/06/08/28A/B, PIAS-16029A/B, LS-16010, LT-16003, WT-16005, LSHH-16004).
- **LSD-stappen per lijn:**
  - blower → ejectorklep + draaischuif → doseerschroef → trechtervulling → doseerregeling;
  - stop met nadraaitijd.
- **Interlocks:** een draaischuif loopt alleen als de blower loopt, een schroef alleen als de draaischuif draait.
- **Automatische omschakeling A ↔ B** bij een lijnfout (blower/draaischuif/schroef, druk HH/LL, ID-fan, klepfout):
  - alarm "LSD line X failed";
  - als beide lijnen gefaald zijn: "No lime dosing";
  - RESET door de operator.
- **Trechtervulling:** bodemvibrator en beluchtingspulsen zolang LS-16010 geen product ziet. Na 180 s volgt het alarm
  "lime blockage".
- **Doseerregeling:**
  - FY-16021 = SR × stoichiometrisch voor HCl en SO2, als 20-min-gemiddelde. In de FD komt dit uit de
    afvalsamenstelling × de voeding; de OTS gebruikt de zuurlast aan de FGT-inlaat.
  - Correctie: AIC-16030 (HCl na het filter; FD: CEMS) × bereik. Daarnaast regelt FIC-16021 het schroeftoerental.
  - Een vaste FIC-sturing van de kalk is er niet meer.
- **LSF:**
  - START opent de knijpklep en geeft de silofilterreiniging vrij (groene lamp).
  - De vulling stopt bij STOP, bij silo vol of na de maximale vultijd (oranje lamp, daarna rood).
  - LSHH sluit de knijpklep. TRUCK ARRIVES is een instructeursknop.

### 7.4 C&E-matrix CL-03.1 (rookgasreiniging)

| Oorzaak (C&E) | Effect in de OTS |
|---|---|
| PDT-2642 HH (filter) → MAIN STOP | PDIS-11007 > 30 mbar blokkeert de afvalvoeding |
| PT-2641 LL (filterinlaat) → MAIN forced stop | PT-11008 < −60 mbarg blokkeert de voeding (CRITICAL-alarm) |
| HGF-Fluegas.CLEAR = 0 → MAIN forced stop | HGF niet in stap 4 met rookgas → voeding geblokkeerd |
| TT-2621…30 HH (trechtertemperatuur) → reject feed released = 0 | TS-1100n > 260 °C → voeding geblokkeerd |
| LS-2506 H (tussentrechter) → reject released = 0, M082 en filterschroeven interlocked | LSH-10001 → voeding geblokkeerd, V-10003 en C-11009 interlocked (bestond) |
| LS-2508 / LT-2510 HH (assilo) → reject released = 0, ATS stop | LSH-10003 → voeding geblokkeerd, transport naar de silo vergrendeld |
| LSD: draaischuif / blower stil → schroef / draaischuif interlocked | zie 7.3 |
| LSF: LS-2904 / LT-2903 HH → knijpklep interlocked | LSHH-16004 → HV-16001 |

De blokkering zit in `fgtu.releaseBlock()`. Ze verschijnt in `feedBlockReason`, als permissive op het luik XV-01011 en
in de voedingscyclus (stap "wait for feeding permissive").

### 7.5 Wat (nog) niet is overgenomen

- **FD 02.3 FGR/SCA/WAC (rev. 5):**
  - De SCC heeft geen FGR-injectiebanken naar de SCC.
  - De SCA-regeling (O2 met hoge keuze) bestond al.
  - De terugval van de O2-meting naar de CEMS-O2 + 1 %-punt is een mogelijke uitbreiding.
- **MAIN-sequentie** (stap 0–17, Visio blz. 2/3) en de noodstroomsequentie: zie § 6.
- **SIL-niveaus:** de C&E vermeldt SIL 2/3 voor de brander-BMS. Dat staat al in de BMS-toetsing (§ 5).
