# Toetsing aan de Europem FD's, de SCR/SNCR-sequentie en twee BMS-documenten

Bronnen:
- Europem FD 2181-439-CL-02.0 tot 02.10 (Blue Circle, rev. 31-10-2017);
- FD 2181-439-CL-02.7 rev. 2b (SCR/SNCR, ureuminjectie);
- M&S "General description of the BPS and BMS" 1752-17-4-105 rev. 3 (ArcelorMittal Fos);
- Lanxess "SRS start-up procedure sulphur burner 3" V1.

Blue Circle is een gasgestookte installatie met FGR en zonder vloeistoflansen. De logica is naar de Struga-equivalenten vertaald.

## 1. Vergrendelingen van de branders (FD 02.10 §2.5 / §3.5)

| FD-vergrendeling | Struga in de OTS | Brander |
|---|---|---|
| T SCC-uitlaat HH 2oo3 (SIS) | TI-04001A/B/C > 1300 °C (2oo3) | beide (nieuw voor B-02001) |
| T kiln-uitlaat HH 2oo3 | TIA-04002A/B/C > 1300 °C | beide (nieuw voor B-04001) |
| T kiln-front HH | TIA-02001 > 1400 °C | beide (nieuw voor B-04001) |
| Kilndruk HH 2oo3 | PICS-02001 (bestond) | beide |
| PT-2212 LL (druk primaire lucht) | FICAS-02001 SLL of F-02001 gestopt terwijl de kiln-BMS loopt | B-04001 (B-02001 had al FSLL) |
| SCC-druk HH 2oo3 | PI-04001A/B/C > 3 mbarg (2oo3); PICA-04001 kreeg een HH-alarm | beide |
| WAC-niveau LL | LIAS-04001 < 20 % | beide |
| "Kiln not running while hot" | SAL-02001 < 0,05 rpm met TIA-02001 en TICS-04002 > 500 °C, 60 s | beide |
| ID-fan (M&S BPS: ID fan speed > MIN) | ID-ventilator gestopt | beide |
| Terugmeldfout kleppen (FD forced stop) | DC-faalalarm op XV-0n005/06/07/08 | per brander |
| Lambda-bewaking (M&S) | branderlucht < 0,9 × stoichiometrisch gedurende 10 s, met de brander vrijgegeven | per brander |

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

## 3. Steunbranders (FD 02.10 §2.6, M&S §3, Lanxess SRS §2.2)

- **Ontstekingspogingen.** Maximaal 3 pogingen met vloeibare brandstof (M&S; SRS: "maximum 3 starts", daarna trip en lock-out).
  - Na een mislukte waakvlam-TFI gaat de BMS naar stap 062. Daar blijven de waakvlamkleppen dicht en blaast ontstekingslucht de kamer 60 s door. Daarna volgt een nieuwe poging.
  - Een nieuwe poging mag alleen binnen de ontstekingsvrijgavetijd van 10 min na het voorspoelen (M&S). Daarna wordt eerst opnieuw voorgespoeld, met valve proving.
  - De SRS vraagt 6 min tussen herstarts zonder voorspoelen. Voor gas in een grote kamer is dat logisch. In de OTS is dit de parameter `retryWait`.
- **Opwarmprofiel** (FD §2.6.1): 300 s op 400 °C (8 h na nieuwe bekleding), 50 °C/h tot 700 °C, 100 °C/h tot het setpoint. Het profiel start vanaf de actuele temperatuur.
- **Bedrijf MOD / ON/OFF** (FD KBU.MODE / SBU.MODE):
  - In ON/OFF brandt de brander op vaste last. De TCV loopt daarbij met 1 %/s op vanaf laagvuur.
  - Boven de bovengrens volgt: 120 brandstof dicht, 130 naspoelen met de lans doorgeblazen, 160 STANDBY met de ventilator draaiend.
  - Onder de ondergrens herstart de brander via 040 (voorspoelen + VPS), zonder het opwarmprogramma.
  - Grenzen: kiln 950/1025 °C, SCC 1080/1150 °C (parameters).
- **Lans van de hoofdbrander** (M&S §6.2.2):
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
| Stap 6 plantlucht dicht na timer 10 s | aangepast: eerst 30 s doorblazen met vernevelingslucht (7, uit M&S §6.2.2), daarna verneveling dicht (8), tenzij de andere lijn van dezelfde lans ze nog gebruikt |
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

## 5. BMS-toetsing (M&S, Lanxess SRS) – stand na deze versie

| Eis | Status |
|---|---|
| Lektest vóór elke spoelcyclus, met de klepstand via terugmelding | ✓ VPS A–E bij elke start en herstart |
| Testtijd ≥ 30 s per klep (SRS) | ~ 22 s per test, plus 4 s ontlasten en 8 s stabiliseren; de parameter `vps.test` kan naar 30 s |
| Drukmeting voor de lektest 1oo2 (SRS) | ✗ één transmitter PIAS-0n006 (zo staat het op de P&ID) |
| Voorspoelen ≥ 5 volumes, lucht > 50 %, kleppen dicht, geen vlam | ✓ |
| Regelklep in ontstekingspositie bewaakt (ZSL) | ✓ ZI-0n001 laagvuur in stap 050 |
| Ontstekingspogingen en ontstekingsvrijgavetijd | ✓ nieuw |
| Vlambewaking hoofdvlam 2oo2 (M&S) | ✗ Struga heeft één IR-detector (BI) en ionisatie op de waakvlam |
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
