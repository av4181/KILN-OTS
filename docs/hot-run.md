# Hot-plant testrun – bevindingen en aanpassingen

Testscenario: hot plant starten, enkele uren laten lopen, de afvalvoeding stoppen en terug starten.
Per symptoom staan hieronder de oorzaak, wat er in de OTS veranderd is en wat de operator kan doen.

## 1. Rookgasuitgang ketel (TIAS-08011) loopt op

**Oorzaak**

- De ketel vervuilt. De hot start begint met een deels vervuilde ketel (foulHours = tau).
- Daarnaast draait de SCC-brander (TICAS-04001) hoog, met veel luchtovermaat (O2 ~10 %). Dat geeft meer rookgas en dus minder warmteopname per kg rookgas.

**Operator**

- Roetblazen met XV-08005 (Boiler-display). De uitgangstemperatuur zakt daarna 15–25 °C.
- O2 laten zakken door het AIC-08004-setpoint lager te zetten.
- Het SCC-setpoint niet hoger zetten dan nodig.

## 2. Kilnfront (TIA-02001) koelt heel snel af na een voedingsstop

**Oorzaak**

- TICS-04002 regelt op de kilnuitlaat (2oo3), niet op het front.
- Zonder afval blijft de uitlaat warm door de SCC-zone, terwijl het front op 20 min van ~780 naar ~450 °C zakt.
- Bij de herstart flitste het opgestapelde afval op. TIA-02001 HH trippte daardoor SEQ-02001, en de stoomproductie en de exportdruk vielen weg.

**OTS-aanpassingen** (`src/controller/kilnWorld.ts`)

- **TIC-02001** (front-laagbegrenzing):
  - PV is TIA-02001, SP 730 °C (was 760: het front loopt in bedrijf met volle primaire lucht natuurlijk naar ~750 °C, waardoor TIC-02001 permanent ingreep, de kiln-uitlaat boven SP dreef en via de extra lucht de SCC-brander en de keteluitlaat opjoeg).
  - Hoge selectie met TICS-04002 naar TY-02001. Als het front te koud wordt, gaat de kilnbrander B-02001 bij.
  - Alleen actief in stap 95 (op temperatuur, vrijgegeven).
- **TIC-02002** (front-hoogbegrenzing):
  - PV is TIA-02001, SP 1000 °C (was 1050: tijdens een voedingsstop stookt TICS-04002 het front op tot > 1000 °C en de eerste batch
    flitste dan tot 1140 °C, vlak onder TIA-02001 HI 1150).
  - Lage selectie op TY-02001. Bij een opflitsend front gaat eerst de brander terug en daarna gaat er extra primaire lucht bij, vóór TIA-02001 HH tript.
- **Voedingsblokkering "kiln front too cold"**:
  - Geblokkeerd onder 680 °C, vrijgegeven vanaf 720 °C (hysterese).
  - Werkt op de chutestap "Wait for feeding permissive" en op de automatische voeding.
- **Soft-start van de automatische voeding** (`FEED_RAMP`):
  - Geldt na ≥ 15 min zonder batch.
  - De herstart begint op 25 % van de cadans en loopt in 20 min op naar 100 %.
  - Reden: FY-02001 rekent de afvallucht als 20-min-gemiddelde en heeft dus tijd nodig om mee te komen.
- TIC-02001 en TIC-02002 staan op het Rotary kiln-display (linkerkolom) en in de unit H-02001.

**Resultaat**

- Na 30 min stop zakt het front kort tot ~570 °C. De voeding blijft geblokkeerd tot ≥ 720 °C.
- De herstart piekt op ~1040 °C (TIC-02002 actief), zonder trip.

## 3. LIAS-09001 (blowdown water holding tank) in hoog alarm

**Oorzaak**

- Er komt meer water in de tank dan de lansen verbruiken.
- De scrubberspui (AIC-12002 → FIC-12005, geleidbaarheid) loopt naar de tank (~1,5 kg/s).
- Het lansverbruik van de EV-koeler (TICA-09006) is maar ~1,2 kg/s. Dat is lager bij weinig afval, want dan is het rookgas kouder.
- XV-09001 (industriewater) is dicht boven 70 %, dus het surplus komt van de spui.

**Operator**

- AIC-12002 setpoint hoger zetten (bv. 80 → 100 mS/cm), of FIC-12005 tijdelijk in AUTO/MAN op een lager debiet (minimum 0,5 m³/h). Er wordt dan minder gespuid. Hou de scrubber-pH en -geleidbaarheid in de gaten.
- TICA-09006 setpoint enkele graden lager zetten (bv. 195 → 185 °C). De lansen gebruiken dan meer water. Blijf ruim boven het zuurdauwpunt.
- Controleren dat XV-09001 dicht is.
- Boven LSHH (95 %) loopt de tank over naar IPW. Dat beschermt de tank, maar is water dat verloren gaat.
- Meer afval of een hogere ketelbelasting geeft heter rookgas en dus meer verbruik. Het niveau zakt dan vanzelf.

## 4. HCl-alarm na de filter (AI-16030)

**Oorzaak**

- Na een pulsreiniging is de kalkkoek van het compartiment weg. Een pas gereinigde rij krijgt meer gas, want ze heeft minder weerstand, en heeft amper sorbens.
- Dat geeft een HCl-piek na de BHF tot de koek terug opbouwt (~15 min).
- De schoorsteen blijft ver onder de limiet (< 0,5 mg/Nm³), omdat de natte wasser het opvangt.

**OTS-aanpassingen**

- Stoichiometrische ratio van LSD (FY-16021):
  - SR is van 1,0 naar 2,0 gegaan.
  - De correctiemarge van AIC-16030 is van ±60 naar ±80 kg/h gegaan.
- `pulseRemoval` is van 0,8 naar 0,65 gegaan: een puls verwijdert 65 % van de koek, wat realistischer is.
  - De piek na de filter zakt daarmee van ~800 naar ~300–400 mg/Nm³.
- SP2 (stop van de ΔP-reiniging) is van 10 naar 12 mbar gegaan. Bij de minder agressieve puls sluit de cyclus anders niet af.
- Het blijft een kortstondig alarm tijdens de reiniging. Dat is realistisch.

**Operator**

- Het FIC-16021-setpoint of de SR tijdelijk verhogen.
- Recirculatie (SIC-10002 / ARE) in dienst houden.
- Niet manueel alle compartimenten na elkaar reinigen, maar de ΔP-modus laten werken.

## 5. Kiln druk hoog alarm (PICS-02001)

**Oorzaak**

- Bij het opflitsen van afval na een stop zet het gasvolume plots uit. De ID-fan (PIC-02006) volgt maar met vertraging.

**Operator en OTS**

- De soft-start en TIC-02002 hierboven beperken de piek.
- Herstart pas met een warm front.
- Bij herhaling het PIC-02006-setpoint iets negatiever zetten (bv. −1,0 → −1,5 mbar).

## 6. Exportstoomdruk laag alarm (PIC-08008)

**Oorzaak**

- Bij minder vuurlast (voedingsstop of trip) knijpt PICAS-08001B de export (PCV-08001) toe om de trommeldruk te houden.
- Die ketelbescherming heeft voorrang op de afnemer. Dat is correct gedrag.

**Operator**

- De warmte-input herstellen: de voeding hervatten, of de SCC- of kilnbrander bijzetten.
- De afnemer (rendering) vragen minder af te nemen.

## 7. T-10001 (residusilo-voorraadtrechter) laag niveau

**Oorzaak**

- De residutransport naar de silo trok de trechter telkens leeg tot LSL.
- Daarna kwam de recirculatie (ARE) zonder buffer te staan, en tussen twee reinigingen zit het residu in de filterkoek.

**OTS-aanpassing** (`fgtUnit.ts`, `TRANSFER`)

- Transport naar de silo gebeurt in batches:
  - Een batch start pas als LSL-10002 10 min vrij is en de vorige batch ≥ 45 min geleden begon.
  - Een batch duurt maximaal 10 min.
- T-10001 houdt zo 45–70 % voorraad voor de recirculatie.

**Operator**

- Bij laag niveau het silotransport (S-11001) tijdelijk stoppen.
- Of de ARE-factor of het SIC-10002-toerental verlagen.
- Of één reinigingscyclus forceren (CLEAN), die de koek naar de trechters brengt.

## Alarmanalyse van de warme toestand (hot plant zonder ingrepen)

Een run van 6 h hot plant, zonder operatoringrepen, gaf negen alarmen. Na de aanpassingen hieronder is er in diezelfde 6 h
geen enkel alarm meer.

| Alarm | Oorzaak | Aanpassing |
|---|---|---|
| TIAS-08011 HI (> 400 °C, permanent) | Ketting met twee schakels, zie hieronder | Doorzet 12 cycli/h, TIC-02001-SP 730 °C → keteluitlaat ~370 °C |
| AI-16030 HI (HCl na het filter, 13×, 26 % van de tijd) | Bij elke compartimentreiniging verdwijnt de kalkkoek. De reactie in vlucht (reactor) haalde maar ~3 % HCl weg | `flightScale` 15 voor de reactor (15–35 % HCl-afscheiding in vlucht, gebruikelijk met recirculatie); meetbereik 0–500, HI 300 mg/Nm³ (dit is de trimmeting van de droge trap; de natte scrubber en AI-14006 aan de schouw bewaken de emissie) |
| PIA-12005 / PIA-12009 / PIAS-12010 LO | Limieten (−60 / −70 / −80 mbarg) lagen vlak naast de normale waarden (−53 / −65 / −70) | −90 / −100 / −110 mbarg |
| AIC-12002 HI (geleidbaarheid, bij de start) | De begintoestand van de scrubber was te zout (≈ 99 mS/cm); de spui ging naar het maximum | Beginsamenstelling = evenwicht bij minimumspui (≈ 70 mS/cm); na de inloop staat AIC-12002 op 0 |
| LIAS-09001 HI (bij de start) | Gevolg van het vorige: 5 m³/h spui naar T-09002 | Opgelost met de beginsamenstelling |
| SAL-10003 LO (8× 4 s) | Toerentalbewaking van de cellensluis V-10001 sloeg aan tijdens het aanlopen | Bewaking pas na 10 s draaien (SALL-10001, SAL-10003, SAL-10004) |
| PIC-08008 LO (exportnet, bij de start) | De begintoestand van de exportklep (PICAS-08001B 20 %) en de SCC-brander lagen te ver van het evenwicht | PICAS-08001B 45 %, SCC-brander 95 %, renderingvraag 3,42 kg/s (export bijna volledig open, afblaas dicht), LO 33 barg |
| LSL-10002 (T-10001 laag, 46 % van de tijd) | Met de lagere doorzet maakt de installatie minder residu; het vaste transportritme trok de trechter leeg | Zelfregelend transportinterval: 2× langer na een batch die op LSL eindigde, 10 % korter na een volle batch (30 min – 4 h); batch max. 5 min |

**Ketting achter TIAS-08011**

1. De automatische voeding liep op 20 cycli/h (≈ 3 t/h), terwijl de warme begintoestand ≈ 2,1 t/h is. De kiln liep naar
   1055 °C, met maximale extra primaire lucht.
2. TIC-02001 greep permanent in, omdat het front in bedrijf natuurlijk ~750 °C is (onder de SP van 760 °C).

Gevolg: O2 rond 10 %, de SCC-brander op 100 % en een te hete keteluitlaat.

**Nieuwe nominale doorzet: 12 cycli/h**

- De kiln-uitlaat blijft nu op 1000 °C, met TICS-04002 ≈ 33 % (extra lucht).
- K2 en K6 zijn op deze doorzet aangepast: terugnemen ≤ 8/h, normaal ≥ 12/h, koude avond ≥ 16/h.

**Openstaand (geen alarm)**

- De SCC-brander staat in evenwicht op ~100 %, met TICAS-04001 op 1090–1100 °C en O2 ~10 %.
- F-04001 staat op zijn minimum (30 %). De kiln wordt met extra primaire lucht gekoeld, en de SCC moet die lucht weer
  opwarmen.
- Dat is een gevolg van de regelfilosofie (split range TICS-04002). Om dat te verbeteren moet de regelfilosofie bekeken worden:
  lagere minimumsnelheid van F-04001, of de SCC-lansen inzetten.

## Alarmanalyse van de koude opstart (K1): flikkerend alarmoverzicht

Het alarmoverzicht flikkerde omdat enkele alarmen bleven aan- en uitgaan (chattering). Elke keer dat zo'n alarm weer
opkomt, krijgt het een nieuwe tijd en springt de rij naar boven, waardoor de lijst bij elke verversing herschikt werd.
Een ideale operator door K1 (4 h) gaf deze alarmovergangen:

| Alarm | Overgangen | Oorzaak | Oplossing |
|---|---|---|---|
| PICAS-09014 LO_ALM | 3440 | sproeiwaterdrukregeling (spillback) oscilleerde met een periode van ± 4 s tussen 4 en 8 barg: bij gesloten lansen is de drukwinst van PCV-09001 zeer groot | kp 1,5 → 0,5 |
| PIC-02006 HI_ALM | 158 | kilndruk rond 0 mbarg met ID-fan stil; PID-limietalarmen hadden geen hysterese | PID-alarmen: standaard 1 % van het bereik, zoals de AI's |
| EM-02001 RUN_COLD | 43 | kilntemperatuur rond de 200 °C-grens | 10 °C hysterese |
| TIA-09002/3/4, TDI-09017, PIAS-11009, TIA-12005 | 11 | poort "er stroomt warm rookgas" (inlaat > 60 °C) klapperde tijdens het opwarmen | poort met hysterese: aan > 60 °C, uit < 55 °C |

Daarnaast bleef een LO_LO-alarm soms actief terwijl de waarde al lang terug boven de limiet stond, bv. PIAS-02003
"−0,5 mbarg < −0,7 mbarg". De hysterese was 1 % van het bereik (−10…60 mbar = 0,7 mbar), dus het alarm verdween pas
boven 0 mbarg. De hysterese per limiet is nu begrensd tot een kwart van de afstand tot de naburige limiet van hetzelfde
blok (hier 0,075 mbar).

**Teller in de navigatiebalk.** Het getal op een tab is het aantal **actieve** alarmen (bevestigd of niet, zonder
LOG-alarmen en zonder gesuppresseerde) van alle modules op dat scherm én op zijn onderliggende L3/L4-schermen. Voor
"Rotary kiln" zijn dat KILN, RK lances, RK burner, BMS kiln en de lanssequenties. 2oo3-meters tellen per transmitter, en
LO en LO_LO van dezelfde tag tellen apart. Tijdens het opwarmen staan er dus terecht verschillende staande alarmen
(TICS-04002 LO en LO_LO, TIA-02001 LO, TIA-04002A/B/C LO …): met de ideale operator 8 à 10 op de kiln-tab.
