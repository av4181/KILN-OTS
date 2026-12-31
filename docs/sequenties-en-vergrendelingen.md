# Sequenties en vergrendelingen

Overzicht van de sequenties, vergrendelingen en cause & effect-logica in de OTS: wat ze doen en waar ze in de code
zitten. De logica volgt gangbare praktijk voor een draaitrommeloven met naverbrander, steunbranders op lichte stookolie,
vloeistoflansen, afgassenketel en een rookgasreiniging met droge reactor, doekenfilter en natte polishing scrubber.

## 1. Vergrendelingen van de branders

| Vergrendeling | In de OTS | Brander |
|---|---|---|
| T SCC-uitlaat HH 2oo3 (SIS) | TI-04001A/B/C > 1300 °C (2oo3) | beide |
| T kiln-uitlaat HH 2oo3 | TIA-04002A/B/C > 1300 °C | beide |
| T kiln-front HH | TIA-02001 > 1400 °C | beide |
| Kilndruk HH 2oo3 | PICS-02001 | beide |
| Druk primaire lucht LL | FICAS-02001 SLL of F-02001 gestopt terwijl de kiln-BMS loopt | B-04001 (B-02001 heeft FSLL) |
| SCC-druk HH 2oo3 | PI-04001A/B/C > 3 mbarg (2oo3); PICA-04001 met HH-alarm | beide |
| WAC-niveau LL | LIAS-04001 < 20 % | beide |
| "Kiln not running while hot" | SAL-02001 < 0,05 rpm met TIA-02001 en TICS-04002 > 500 °C, 60 s | beide |
| ID-fan | ID-ventilator gestopt | beide |
| Terugmeldfout kleppen (forced stop) | DC-faalalarm op XV-0n005/06/07/08 | per brander |
| Lambda-bewaking | branderlucht < 0,9 × stoichiometrisch gedurende 10 s, met de brander vrijgegeven | per brander |

De extra vergrendelingen werken als trip zolang de brander loopt (stap ≥ 020). In rust (010) verschijnen ze als
startvoorwaarde.

## 2. Kilnsequentie (EM-02001)

START in deze volgorde:
1. startvoorwaarden controleren;
2. afdichtingslucht F-02002 starten;
3. waarschuwingslamp XA-02001 15 s laten branden (OTS-tag);
4. aandrijving M-02003/M-02004 starten;
5. SIC-02003 in CAS zetten.

- **STOP** gaat pas onder 300 °C (TIA-02001 en TICS-04002).
- **FORCED_STOP** zet de aandrijving onmiddellijk stil.
- **Toerentalprogramma:** 0,2 rpm bij opwarmen; 0,3 rpm op één motor; normaal toerental boven 500 °C; helling
  0,05 rpm/min. Het normale toerental is 0,4 rpm (modelkalibratie, τ ≈ 73 min).
- **Alarmen:** "Kiln not running while hot" (CRITICAL, trip na 60 s) en "Kiln running while cold" (ADVISORY).

## 3. Steunbranders (SEQ-02001 / SEQ-04001)

- **Ontstekingspogingen.** Maximaal 3 pogingen met vloeibare brandstof, daarna trip en lock-out.
  - Na een mislukte waakvlam-TFI gaat de BMS naar stap 062: waakvlamkleppen dicht, ontstekingslucht blaast de kamer
    60 s door (parameter `retryWait`), daarna een nieuwe poging.
  - Een nieuwe poging mag alleen binnen de ontstekingsvrijgavetijd van 10 min na het voorspoelen. Daarna wordt eerst
    opnieuw voorgespoeld, met valve proving.
- **Opwarmprofiel:** 300 s op 400 °C (8 h na nieuwe bekleding), 50 °C/h tot 700 °C, 100 °C/h tot het setpoint. Het
  profiel start vanaf de actuele temperatuur.
- **Bedrijf MOD / ON/OFF:**
  - In ON/OFF brandt de brander op vaste last; de TCV loopt met 1 %/s op vanaf laagvuur.
  - Boven de bovengrens: 120 brandstof dicht, 130 naspoelen met de lans doorgeblazen, 160 STANDBY met de ventilator
    draaiend.
  - Onder de ondergrens herstart de brander via 040 (voorspoelen + VPS), zonder het opwarmprogramma.
  - Grenzen: kiln 950/1025 °C, SCC 1080/1150 °C (parameters).
- **Lans van de hoofdbrander:** bij een normale stop blaast de reinigingslucht de olielans door. Na een TRIP staat er
  "oil lance NOT purged" en kan de operator PURGE LANCE geven (brander uit).

## 4. Vloeistoflansen (EM-03001 … EM-06002)

Afgeleid van een standaard SCR/SNCR-injectiesequentie en aangevuld voor afvalvloeistoffen:

| Stap | Wat |
|---|---|
| 0 init | blokkleppen dicht, FICA volgt 0 |
| 1 | startvoorwaarden ok; C99 terug naar 0 |
| 2 | verneveling open; C3 = XV open en debiet > L (niet bij pasteus afval) |
| 3 | dubbele blokklep openen; C4 = beide ZSO en aanvoerdruk > L (aanvoer vanaf de batterijgrens, geen pomp) |
| 4 | debietregeling vrij (CAS vanuit TICS-04002 / TICAS-04001, of AUTO) |
| 5–6 | debiet naar 0, blokkleppen dicht |
| 7–8 | 30 s doorblazen met vernevelingslucht, daarna verneveling dicht (tenzij de andere lijn van dezelfde lans ze gebruikt) |

- **Startvoorwaarden:** vrijgave kamer/brander, noodstop, kleppen beschikbaar, aanvoerdruk > L, verneveling beschikbaar.
- **Stopvoorwaarden:** aanvoerdruk LL 10 s; debiet LL bij open kleppen 60 s (verstopte lans).
- **Forced stop:** verneveling LL, noodstop, wegvallen van de vrijgave (kamer ≥ 850 °C en brander in bedrijf; bij HCV
  de hoofdvlam) en terugmeldfout blokklep.
- Alarmen op druk en debiet alleen met open blokkleppen.

Elke lijn heeft een L4-sequentiedisplay met de stappenketen (C1–C9/C99 live), START/STOP/PURGE/FORCED STOP, de start-
en stopvoorwaarden, de vergrendelingen met first-out en de lijn zelf.

## 5. BMS-toetsing aan EN 746-2

| Eis | Status |
|---|---|
| Lektest vóór elke spoelcyclus, met de klepstand via terugmelding | ✓ VPS A–E bij elke start en herstart |
| Testtijd ≥ 30 s per klep | ~ 22 s per test, plus 4 s ontlasten en 8 s stabiliseren; parameter `vps.test` |
| Drukmeting voor de lektest 1oo2 | ✗ één transmitter PIAS-0n006 |
| Voorspoelen ≥ 5 volumes, lucht > 50 %, kleppen dicht, geen vlam | ✓ |
| Regelklep in ontstekingspositie bewaakt (ZSL) | ✓ ZI-0n001 laagvuur in stap 050 |
| Ontstekingspogingen en ontstekingsvrijgavetijd | ✓ |
| Vlambewaking hoofdvlam 2oo2 | ✗ één IR-detector (BI) en ionisatie op de waakvlam |
| Druk en debiet brandstof MIN/MAX | ~ druk LL/HH ✓, debiet MAX ✗ |
| Verbrandingslucht MIN en MAX | ~ MIN ✓, MAX ✗ |
| Lambda-bewaking | ✓ |
| Lans doorblazen bij stop, "lance not purged" na trip | ✓ |
| Start/stop vanaf een lokaal paneel (LCP) | ✗ niet gemodelleerd |
| Start-up-overrides in het veiligheidssysteem | n.v.t.: BMS en DCS draaien in hetzelfde model |

## 6. Rookgasreiniging

### 6.1 Doekenfilter S-11001 (`controller/filterCleaning.ts`)

| Functie | In de OTS |
|---|---|
| HGF START / STOP / FORCED STOP, stappen 0–5, HGF-FLUEGAS.CLEAR | `HgfSequence`; STOP gaat pas door als de ID-fan stilstaat. Knoppen op BHF (L2) en BHFCLEAN (L3) |
| Asafvoer HGF.AE, stappen 1–9 | `AshEvacuation`: V-10003 (M-10003) → C-11009 → C-11007/C-11008 → C-11001…06; de schroef van een compartiment buiten dienst blijft stil |
| Reiniging HGF.FC, stappen 1–6, TIME/DP, CLEAN, TIMER1/2/3 | `FilterCleaning`. DP: start > SP1 = 20 mbar, reinigen tot < SP2 (OTS-default 12 mbar; een puls verwijdert realistisch ± 65 % van de koek, zie hot-run.md). 120 s ΔP-controle per compartiment. TIME: één ronde per 60 min. Alarm bij max. reinigingstijd |
| Compartiment buiten dienst | OUT/ISO-knop, of automatisch bij schuif dicht, LIAS SHH of een klepfout; uitlaatklep dicht en schroef stil |
| Max. 1 compartiment buiten dienst (+1 in reiniging) | weigering in `setCompMode`; HGF-stopvoorwaarde en alarm bij > 1 |
| Weergave CLEANING / OUT OF SERVICE / ISOLATED | lampjes per compartiment; ISOLATED vraagt ook de schuif dicht en de schroef stil |
| Reinigingscontroller | YS-11001…06 / YS-11011 / YS-11012 (stap 4) |
| Trechterverwarming | TS-1100n SL/SH → EH-1100n |
| Lage persluchtdruk | PAL-11009 → HOLD in stap 4 en startvoorwaarde HGF |

### 6.2 Reststoflijnen T-10001 (`controller/conveyLine.ts`)

- **Gedeeltelijke verstopping:** transportdruk > H → draaischuif 60 s stil; druk terug → herstart na 20 s, anders
  alarm "partial obstruction". HH → forced stop (lijnfout, de blower blijft blazen).
- **Drukalarmen** pas 30 s na de start van de blower.
- **STOP:** leegblazen 300 s voor de blower stopt.
- **Recirculatie:** startvoorwaarde ID-fan draait; toerental V-10002 = factor × toerental van de kalkdoseerschroef;
  zonder kalkdosering geen recirculatie.

### 6.3 Kalkopslag en -dosering (`model/process/fgt/limeSystem.ts`, `controller/limeUnit.ts`, display LIME)

- OTS-tags in sectie 16 (T-16001, M-16020/22/23/25A/B, HV-16001/06/08/28A/B, PIAS-16029A/B, LS-16010, LT-16003,
  WT-16005, LSHH-16004).
- **LSD per lijn:** blower → ejectorklep + draaischuif → doseerschroef → trechtervulling → doseerregeling; stop met
  nadraaitijd. Een draaischuif loopt alleen als de blower loopt, een schroef alleen als de draaischuif draait.
- **Automatische omschakeling A ↔ B** bij een lijnfout: alarm "LSD line X failed"; beide gefaald: "No lime dosing";
  RESET door de operator.
- **Trechtervulling:** bodemvibrator (minimale looptijd 180 s) en beluchtingspulsen zolang LS-16010 geen product ziet;
  na 180 s zonder product het alarm "lime blockage".
- **Doseerregeling:** FY-16021 = SR × stoichiometrisch voor HCl en SO2 (20-min-gemiddelde van de zuurlast aan de
  FGT-inlaat) + correctie AIC-16030 (HCl na het filter) × bereik; FIC-16021 regelt het schroeftoerental.
- **LSF:** START opent de knijpklep en geeft de silofilterreiniging vrij (groene lamp); stop bij STOP, silo vol of na
  de maximale vultijd (oranje, daarna rood). LSHH sluit de knijpklep. TRUCK ARRIVES is een instructeursknop.

### 6.4 Cause & effect: vrijgave afvalvoeding vanuit de rookgasreiniging

| Oorzaak | Effect in de OTS |
|---|---|
| ΔP filter HH | PDIS-11007 > 30 mbar blokkeert de afvalvoeding |
| Druk filterinlaat LL | PT-11008 < −60 mbarg blokkeert de voeding (CRITICAL) |
| HGF-FLUEGAS.CLEAR = 0 | HGF niet in stap 4 met rookgas → voeding geblokkeerd |
| Trechtertemperatuur HH | TS-1100n > 260 °C → voeding geblokkeerd |
| Tussentrechter H | LSH-10001 → voeding geblokkeerd, V-10003 en C-11009 vergrendeld |
| Assilo HH | LSH-10003 → voeding geblokkeerd, transport naar de silo vergrendeld |
| Kalksilo HH | LSHH-16004 → HV-16001 dicht |

De blokkering zit in `fgtu.releaseBlock()`. Ze verschijnt in `feedBlockReason`, als permissive op het luik XV-01011 en
in de voedingscyclus (stap "wait for feeding permissive").

## 7. Nog niet gedaan

- Hoofdsequentie van de hele lijn (OXI/RED, uitbrand- en afkoeltimers) en de noodstroomsequentie.
- Debiet MAX voor de brandstof en de verbrandingslucht als trip.
- 1oo2 voor de lektestdruk.
- Terugval van de O2-meting naar de CEMS-O2 + 1 %-punt.
