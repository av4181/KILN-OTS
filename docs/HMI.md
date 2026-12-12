# HMI's Struga – tagkeuze en open punten

Bron: P&ID B14.10980-ENG-PRO-PD-0001 (solid waste feeding), -0002 (rotary kiln), -0003 (lances), -0004 (SCC + deashing),
-0005 (RK burners), -0006 (SCC burners), de Process Description (PD), FD 2181-439-CL-02.3 (SCC), de Europem-FD 2232-444-CL-02.09
(SCC support burner) en de SANOCW-specificatie.
Legende (blad 3): cirkel = veldinstrument (lokaal, **niet** op de HMI); cirkel in vierkant = DCS; cirkel in vierkant met ruit = SPLC.

## Op de HMI (DCS/SPLC volgens de P&ID)

**P&ID 0001 – voeding**

| Uitrusting | DCS-signalen |
|---|---|
| Apron feeder C-01002 | M-01001 (VSD), M-01002, XV-01041 sproeiwater |
| Chute C-01005 | bovenste kleppen ZSO-01001/ZC-01002, ZC-01003/ZSO-01004; onderste kleppen ZSO-01005/ZC-01006, ZC-01007/ZSO-01008; LIAS-01001 (AH, SHH → M-01001); WIAS-01001 (AH, SHH → M-01001); TIAS-01001A/B → TIAS-01001 (SPLC, AH/SHH); XV-01042 / XV-01043 LP-stoom (FC) |
| Pusher en kiln-luik | ZSO-01009 / ZC-01010, ZSO-01011 / ZC-01012 |
| Vatenlader C-01001 | M-01003, schuifdeur ZSO-01013/ZC-01014, vatenram ZSO-01015/ZC-01016, ZSH-01017, ZSB-01018, ZSA-01019, ZSL-01020, ZSA-01021, WIS-01002 (SPLC, H) |
| Bakkenliften C-01003/C-01004 | ZSO-01023/ZC-01024, ZSO-01025/ZC-01026, ZSH-01027, ZSB-01028, ZSL-01030, ZSA-01031, WIA-01003; ZSO-01032/ZC-01033, ZSO-01034/ZC-01035, ZSH-01036, ZSB-01037, ZSA-01038, ZSL-01039, WIA-01004 |
| Hydraulische groep | P-01001-A/B (M-01001-A/B), PIA-01001 (AL), TIAS-01003 (AH, SHH) |

Weggelaten (lokaal): TI-01001, PI-01001/02/03, PSV-01001/02, CCTV.

**P&ID 0002 – kiln**

| Functie | DCS-signalen |
|---|---|
| Kilndruk | PIC-02006 → ID-fan (PID 0014); PI-02001A/B/C → PICS-02001 (2oo3, SH → brander + ID-fan) |
| Kilntemperatuur | TI-02001A/B/C → TIA-02001 |
| Rotatie / scheefloop | SAL-02001 (SS-02001), GA-02001 (GS-02001) |
| Noodstoppen | S1/S2/S3-02001 (links, rechts, controlekamer) |
| Primaire lucht F-02001 | M-02001, SIC-02002/ST-02002, VIA-02002 (H), TIAS-02003 (AH, SHH), TCV-02001 (FO), PIA-02005 (AL), FICAS-02001 (AL, SLL), PICAS-02004 (AL, SLL), PIAS-02003 (SPLC, AL, SLL) |
| Afdichtingslucht F-02002 | M-02002, SIC-02001/ST-02001, PIA-02002 (AL), VIA-02001 (H), TIAS-02002 (AH, SHH) |
| Referenties | TICS-04002 (kiln-uitlaat, PID 0004), AIAS-08004 (O2 ketel-uitlaat, PID 0008) |

**P&ID 0003 – lansen (scherm LANCES, L3)**

| Lans | DCS-signalen |
|---|---|
| L-02001 RK LCV | PIA-03001, XV-03001/XV-03002 (ZSO/ZSC), FICA-03002 → FCV-03001, PIA-03002; verneveling XV-03008, FICAS-03003 → FCV-03002, PIAS-03003; EM-03001 |
| L-04001 SCC LCV | PIA-03004, XV-03003/XV-03004, FICA-03005 → FCV-03003, PIA-03005; verneveling XV-03005, FICAS-03006 → FCV-03004, PIAS-03006; EM-03003 |
| L-02002 RK pasteus | PIA-03007, XV-03006/XV-03007, FICA-03008 → FCV-03005, PIA-03008 (geen verneveling); EM-03002 |

Weggelaten (lokaal): FT-03001/03004/03007 koellucht, PCV's, PI's.

**P&ID 0004 – SCC + ontslakking (scherm SCC, L3)**

| Functie | DCS-signalen |
|---|---|
| SCC-uitlaat | TI-04001A/B/C → TICAS-04001 (2oo3, SP 1100 °C, AH 1250, SHH 1300, AL 1000, SLL 850), TI-04001, PI-04001A/B/C → PICA-04001 |
| Kiln-uitlaat | TIA-04002A/B/C → TICS-04002 |
| F-04001 SCC-lucht | M-04001, SIC-04001, PICA-04002, TIC-04001 → TCV-04001 (FO, min. 20 % koeling), TZI-04001 |
| Noodschoorsteen | XV-04001 (ZSO/ZSC), UC-04001 vergrendeling, HS-04001 testknop |
| C-04001 natte ontslakker | M-04002, SIC-04002, SIAS-04001, LIAS-04001, LSH-04002, LSL-04001, XV-04002 waterbijvulling |

**P&ID 0005 / 0006 – branders (schermen RK burner / SCC burner, L3; BMS kiln / BMS SCC, L2)**

| Functie | DCS-signalen (n = 05 RK, 06 SCC) |
|---|---|
| HCV-lans L-02003 / L-04002 | A-lijn HCV: PIA-0n001, XV-0n001/0n002, FICA-0n001 → FCV-0n001, PIA-0n002; B-lijn HCV halogeen: PIA-0n003, XV-0n003/0n004, FICA-0n002 → FCV-0n002, PIA-0n004; gedeelde verneveling XV-0n009, FIAS-0n005 |
| LFO-skid | XV-0n010 perslucht; reinigingslucht XV-0n011, FICAS-0n005 → FCV-0n004; waakvlamlucht XV-0n012, FICAS-0n006 → FCV-0n005; FIA-0n003, PIAS-0n005, XV-0n007/XV-0n008 (dubbele blokklep, geen ventiel), PIAS-0n006 (valve proving), PIAS-05007 / PIA-06007, TCV-0n001 (gestuurd door TICS-04002 / TICAS-04001), ZI-0n001; waakvlam XV-0n005/0n006, BZY-0n001 |
| Vlam | BI-0n001 hoofdvlam (IR), BA-0n001 waakvlam (ionisatie) |
| F-0n001 branderlucht | M-0n001, SIC-0n001, PICAS-0n009, PIAS-0n008, TIAS-0n001, FICAS-05004 / FICAS-06008 → FCV-0n003 (FO) |
| BMS | SEQ-02001 (B-02001), SEQ-04001 (B-04001) |

Weggelaten (lokaal): IC-02001 (CCTV mantel), handafsluiters.

## Voorlopige tags (OTS-toewijzing – te bevestigen)

De P&ID's tonen voor de cilinders alleen eindschakelaars en voor enkele uitrustingen geen tag. Voor de DCS-modules zijn daarom
tags toegekend die de nummering van de P&ID volgen:

| Voorlopige tag | Betekenis |
|---|---|
| XV-01001 / XV-01005 | bovenste / onderste kleppen chute (2 cilinders per module) |
| XY-01009, XV-01011 | pusher, kiln-luik (schuifschuif) |
| XV-01013, XY-01015, C-01001 | schuifdeur, vatenram, lift vatenlader |
| XV-01023 / XY-01025 / C-01003, XV-01032 / XY-01034 / C-01004 | trechterklep, klem en lift van de bakkenliften |
| SIC-01001 | toerental apron feeder (VSD M-01001) |
| M-02003 / M-02004, SIC-02003 | kilnaandrijving (2 motoren zonder tag op de P&ID), kilntoerental |
| EM-01005 / EM-01001 / EM-01003 / EM-01004 | voedingscyclus, vatenlader, bakkenkippers |
| SEQ-02001 / SEQ-04001 | BMS-sequenties van B-02001 en B-04001 |
| EM-03001…03003, EM-0n001/0n002 | equipment modules van de lansen (START/STOP) |
| UC-04001 | vergrendeling noodschoorsteen |
| M-04002, XV-04002 | **dubbele tags op P&ID 0004**: de P&ID gebruikt M-04001 voor zowel ventilator F-04001 als ontslakker C-04001, en XV-04001 voor zowel de noodschoorsteen als de waterbijvulling. De OTS nummert de tweede telkens 04002. |
| FIAS-0n005 | **dubbele tag op P&ID 0005/0006**: FT-0n005 staat zowel bij de reinigingslucht (FICAS-0n005) als bij de vernevelingslucht van de HCV-lans. De OTS gebruikt FICAS-0n005 voor de reinigingslucht en FIAS-0n005 voor de verneveling. |
| AIC-08004 | O2-trim van de primaire lucht op AIAS-08004 |

## Regelfilosofie zoals geïmplementeerd

- **TICS-04002** (kiln-uitlaat, SP 1000 °C) werkt in split range zoals TIC-120 van TO-101: uitgang 50–100 % → TCV-05001 van
  B-02001 (olie), 0–50 % → extra primaire lucht. Zo volgt het "kiln-temperatuur via verbrandingslucht; brander bij te koud" uit de PD.
- **TICAS-04001** (SCC-uitlaat, SP 1100 °C) stuurt TCV-06001 van B-04001; de SCC-lucht F-04001 regelt op toerental (SIC-04001, SP 30 %),
  TIC-04001 (SP = TICAS-SP + 50 °C) opent TCV-04001 om te koelen.
- **Branderlucht** FICAS-05004 / FICAS-06008 = olie × stoichiometrische lucht × λ 1,15 (min. 600 Nm³/h koellucht); PICAS-0n009 houdt de
  ventilatordruk via SIC-0n001. De branderlucht komt bovenop de primaire lucht.
- **FY-02001** = λ·stoichiometrische lucht van afval en kiln-lansen (20-min gemiddelde) + max(extra lucht TICS, AIC-08004).
- **Lansen**: FICA in CAS volgen TICS-04002 / TICAS-04001 (LCV koelen, HCV verwarmen). Permissief: kamer op temperatuur (kiln > 850 °C /
  SCC > 850 °C) en brander in RUN. START = vernevelingslucht open → blokkleppen open → regeling vrij; STOP = debiet 0 → kleppen dicht →
  30 s uitblazen → verneveling dicht (tenzij de andere lijn van dezelfde lans nog loopt).
- **Noodschoorsteen XV-04001** opent bij een noodstop, bij O2 laag-laag (AIAS-08004) langer dan 30 s of met HS-04001; beide branders
  trippen en de voeding blokkeert tot RESET op het SCC-scherm.
- **FICAS-02001** stuurt in split: 0–30 % → TCV-02001 knijpt bij minimumtoerental, 30–100 % → SIC-02002 (VSD M-02001).
  Op de P&ID gaan TICS-04002 en AIAS-08004 naar SIC-02002 en TCV-02001; PICAS-02004 is hier enkel alarm/SLL.
- **WY-01001** (OTS-logica): de apron feeder vult de chute tot het batchgewicht (WIAS-01001, standaard 150 kg), EM-01005 duwt ± 20×/h.
- Vergrendelingen (PD §2.1): kleppen nooit samen open; luik enkel open met dichte schuifdeur, dichte onderste kleppen en vrijgave van
  de BMS; pusher enkel vooruit met open luik; schuifdeur enkel open met dicht luik en teruggetrokken pusher.

## Open punten / nodig voor de volgende stap

1. **Dubbele tags** op P&ID 0004/0005/0006 (zie hierboven): bevestigen of corrigeren.
2. **P&ID 0018** (LFO-distributie, HCV-tanks): de skids krijgen nu 10 barg aanvoer en 8 barg na PCV-0n003; pomp en retour zijn niet gemodelleerd.
3. **Valve proving olie**: zonder ventiel ontlast de middenleiding via XV-0n008 en een open TCV-0n001 naar de brander (fase A).
   Grenzen en tijden zijn ingeschat; de C&E van Europem bevestigen.
4. **Noodschoorsteen**: openingsvoorwaarden (noodstop, O2 laag-laag 30 s, testknop) volgen het SCC-FD; de exacte C&E nakijken.
4. Signaallijnen rond SIC-02002 / TCV-02001 / PICAS-02004: de interpretatie hierboven graag bevestigen (cause & effect of control narrative).
5. Kilnaandrijving: tags van de twee motoren en van de koppelbewaking (noot 1).

## GEM-symboliek en kaders (DeltaV Live)

- **Kader rond een GEM** (pomp, ventilator, aan/uit-klep, regelklep, regelkring, AI, EM):
  - **rood** = hoogste actieve alarm CRITICAL, **geel** = WARNING, **paars** = ADVISORY; het kader knippert zolang het alarm niet bevestigd is (een niet-actief maar onbevestigd alarm: gestreept kader);
  - **blauw** = abnormale toestand zonder alarm: regelkring niet in zijn normale mode (MODE.TARGET ≠ MODE.NORMAL), toestel buiten dienst (OOS), interlock actief, bypass, of een actief maar gesuppresseerd alarm. De modetekst (AU/MA/CA/OS) staat dan in het kader;
  - geen kader = normaal.
  Bron: Emerson white paper *DeltaV Alarm Operations* (kaderkleur volgt het hoogste alarm, blauw voor een abnormale toestand) en de standaard alarmkleuren rood/geel/paars.
- **Pomp** = cirkel met een driehoek in de stroomrichting; **ventilator** = cirkel met schoepen. Beide staan ín hun leiding (aanvoer en afvoer lopen erdoor): F-02001, F-02002, F-04001, F-05001, F-06001, P-01001-A/B.
- **Motor** (kilnaandrijving M-02003/M-02004, apron feeder, vatenlift, ontslakker) = cirkel met de letter **M**.
- Lopend/open = groen, stil/dicht = donker.
- **AI-GEM's** tonen alleen tag, waarde en eenheid (de blauwe PV-balk boven de waarde is verwijderd).
- **SIS-markering**: SIS-relevante objecten krijgen een geel label met rode letters **SIS** (SAL-02001, M-02003, M-02004). Op het kilnscherm staat het paneel **SIF-02001** (kiln draait niet terwijl heet: SAL-02001 < 0,05 rpm én TIA-02001/TICS-04002 > 500 °C gedurende 60 s → trip B-02001 en B-04001, voeding geblokkeerd) met status *niet gewapend / GEWAPEND / PRE-TRIP (aftelling) / GETRIPT*. De trip- en alarmteksten beginnen met "SIS SIF-02001".
- **Bevestiging van ingrijpende commando's** (HS-04001 TEST, handmatige brandertrip TRIP): tweestaps in het HMI zelf – eerste klik wapent de knop (rood, *CONFIRM? 5*), tweede klik binnen 5 s voert uit. Er wordt geen browserdialoog (`window.confirm`) meer gebruikt, die in sommige omgevingen geblokkeerd wordt.
- **Voedingscyclus EM-01005 in automaat**: een cyclus start pas als de chute het batchgewicht bevat (WIAS-01001 ≥ 95 % van de batch). Een grotere batch geeft dus een grotere lading per slag (hogere piek op WI-01005, bereik 0–80 000 kg/h); als de apron feeder de batch niet tijdig vult, meldt het scherm *waiting for batch*.

## Analysers en extra OTS-tags

| Tag | Betekenis |
|---|---|
| QT-04010: AI-04011 … AI-04020 | kiln-uitlaat: O2, CO2, H2O, N2, CO, NO, NO2, SO2, HCl, HF |
| QT-04030: AI-04031 … AI-04040 | SCC-uitlaat, zelfde volgorde |
| WQI-01005 / WI-01005 / FQI-01005 / NQI-01005 | laatste RAM-lading [kg], momentane voeding tijdens de duwslag, 20-min-gemiddelde, ladingteller |
| EM-02001, XA-02001 | kilnsequentie, waarschuwingslamp |
| SI-09001 / ZI-09001 / TI-09001 | windsnelheid, windrichting (waar de wind vandaan komt), buitentemperatuur – gesimuleerd (België, overheersend ZW) |

H2O wordt nat gerapporteerd, de rest droog (vol-% of mg/Nm³ bij werkelijke O2). Het analysedisplay rekent ook om naar 11 % O2. De analysers hebben 20 s dode tijd (monsterleiding) en τ 25 s.
NO/NO2 komen uit een vereenvoudigd model: brandstof-NO = 25 % × brandstof-N × O2-factor, plus thermische NOx van de LFO-branders (2,5 g NO2 per kg olie). De bodemassamenstelling is een inschatting: per afvaltype een typische oxidesamenstelling, gemengd volgens de asvoorraad in de kiln, met TOC/LOI uit het onverbrande deel in het model.
