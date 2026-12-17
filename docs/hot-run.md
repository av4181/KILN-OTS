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
  - PV is TIA-02001, SP 760 °C.
  - Hoge selectie met TICS-04002 naar TY-02001. Als het front te koud wordt, gaat de kilnbrander B-02001 bij.
  - Alleen actief in stap 95 (op temperatuur, vrijgegeven).
- **TIC-02002** (front-hoogbegrenzing):
  - PV is TIA-02001, SP 1050 °C.
  - Lage selectie op TY-02001. Bij een opflitsend front gaat eerst de brander terug en daarna gaat er extra primaire lucht bij, vóór TIA-02001 HH tript.
- **Voedingsblokkering "kiln front too cold"**:
  - Geblokkeerd onder 680 °C, vrijgegeven vanaf 730 °C (hysterese).
  - Werkt op de chutestap "Wait for feeding permissive" en op de automatische voeding.
- **Soft-start van de automatische voeding** (`FEED_RAMP`):
  - Geldt na ≥ 15 min zonder batch.
  - De herstart begint op 25 % van de cadans en loopt in 20 min op naar 100 %.
  - Reden: FY-02001 rekent de afvallucht als 20-min-gemiddelde en heeft dus tijd nodig om mee te komen.
- TIC-02001 en TIC-02002 staan op het Rotary kiln-display (linkerkolom) en in de unit H-02001.

**Resultaat**

- Na 30 min stop zakt het front kort tot ~570 °C. De voeding blijft geblokkeerd tot ≥ 730 °C.
- De herstart piekt op ~1050 °C (TIC-02002 actief), zonder trip.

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
