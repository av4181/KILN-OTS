# HMI's voeding en kiln – tagkeuze en open punten

Bron: P&ID B14.10980-ENG-PRO-PD-0001 (solid waste feeding) en -0002 (rotary kiln), rev. 02, en de Process Description (PD).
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
| SEQ-02001, FIC-05001, FT/PT-05001…05004, XV-05001A/B/C, XV-05002A/B/C, XMR-05011, BE-05011A/B | brander B-02001 en brandstoftrein (PID 0005 niet aangeleverd) |
| TI-04002A/B, TI-04001, PI-04001, LI-04001, TI-04003 | kiln-uitlaat, ontslakkingskamer, natte ontslakker, SCC-uitlaat (PID 0004 niet aangeleverd) |
| AIC-08004 | O2-trim van de primaire lucht op AIAS-08004 |

## Regelfilosofie zoals geïmplementeerd

- **TICS-04002** (kiln-uitlaat, SP 1000 °C) werkt in split range zoals TIC-120 van TO-101: uitgang 50–100 % → brandstofvraag
  B-02001 (FIC-05001), 0–50 % → extra primaire lucht. Zo volgt het "kiln-temperatuur via verbrandingslucht; brander bij te koud" uit de PD.
- **FY-02001** = λ·stoichiometrische lucht van het afval (20-min gemiddelde) + gas × AFR × 1,2 + max(extra lucht TICS, AIC-08004).
- **FICAS-02001** stuurt in split: 0–30 % → TCV-02001 knijpt bij minimumtoerental, 30–100 % → SIC-02002 (VSD M-02001).
  Op de P&ID gaan TICS-04002 en AIAS-08004 naar SIC-02002 en TCV-02001; PICAS-02004 is hier enkel alarm/SLL.
- **WY-01001** (OTS-logica): de apron feeder vult de chute tot het batchgewicht (WIAS-01001, standaard 150 kg), EM-01005 duwt ± 20×/h.
- Vergrendelingen (PD §2.1): kleppen nooit samen open; luik enkel open met dichte schuifdeur, dichte onderste kleppen en vrijgave van
  de BMS; pusher enkel vooruit met open luik; schuifdeur enkel open met dicht luik en teruggetrokken pusher.

## Open punten / nodig voor de volgende stap

1. **P&ID 0004** (SCC, ontslakkingskamer, TICS-04002): nu als referentieblok met voorlopige tags.
2. **P&ID 0005 + 0018** (brandstoftoevoer branders, LFO): de Struga-branders stoken **lichte stookolie**; B-02001 gebruikt nu het
   aardgastrein van TO-101 (double block & bleed, valve proving). Een olietrein (pomp, retourleiding, verneveling) volgt zodra 0005/0018 er zijn.
   Vlamdetectie: PD noemt ionisatie (waakvlam) en IR/UV (hoofdvlam); nu twee UV-scanners zoals TO-101.
3. **P&ID 0003** (lansen L-02001 LCV-vloeistof, L-02002 pasteus afval): op het display als aansluiting zonder signalen.
4. Signaallijnen rond SIC-02002 / TCV-02001 / PICAS-02004: de interpretatie hierboven graag bevestigen (cause & effect of control narrative).
5. Kilnaandrijving: tags van de twee motoren en van de koppelbewaking (noot 1).
