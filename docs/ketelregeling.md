# Ketelregeling en -beveiliging (Struga B14, PID 0007 / 0008)

## Uitgangspunten

- **Geen sequentie voor de ketel.** De ketelbeveiliging zit in de SIS; de rest zijn regelkringen.
- **"De ketel moet eerst klaarstaan"** is operatorkennis. Ze zit in fase A van het trainingsscenario K1 (volledige koude opstart), niet in de logica.
  De DCS houdt alleen de start van de kiln- en SCC-brander tegen zolang het trommelniveau onder AL staat.
- **Afgassenketel, geen eigen branders.** Er is geen boiler master, geen brandstof/lucht-regeling met cross-limits
  en geen eigen vuurhaarddrukregeling. De druk wordt geregeld via de stoomafname. De rookgasdruk regelt de ID-fan
  van de kiln (PIC-02006).
- Bij een ketelbeveiliging brandt het afval in de kiln door. Daarom gaat de **noodschoorsteen XV-04001** open
  (rookgas van de ketel weg), naast de branderstrip en de stop van de voeding.

## Opsplitsing per unit

`model/control` bevat de generieke DCS-blokken en blijft ongewijzigd. De configuratie staat per unit in `controller/`:

| Bestand | P&ID | Units |
|---|---|---|
| `boilerUnit.ts` | PD-0008 rev.02 | G-08001 trommel, B-08001 ketel + export, T-08001 spuivat |
| `bfwUnit.ts` | PD-0007 rev.02 | T-07001 + P-07001A/B, DA-07001, P-07005A/B |
| `sccUnit.ts` | PD-0004 | UC-04001 noodvrijgave: neemt de ketel-SIS als oorzaak (`boilerTrip`) |
| `kilnWorld.ts` | — | bedrading: stap van de kringloop, startvoorwaarde branders, units, begintoestanden |

Procesmodule: `model/process/boiler/waterSteam.ts`, met `WaterSteamCycle` en de configuratie `B14_WATER_STEAM`.
Die module koppelt de ketel, de ontgasser, de buffertank, de pompen, de inspuitkoeler, de afnemers en het spuivat.
In de Struga-wereld rekent ze om de 2 s (`WS_DT`). De ketelui­tlaat gaat naar `plant.boilerOutT`, dat de vaste
200 °C vervangt (ID-fan-dichtheid).

## Regelkringen

| Tag | Meting → stuurorgaan | Opmerking |
|---|---|---|
| LICAS-08002 | LT-08002 → FIC-07001 (CAS) → FCV-08001 (FO) | Driepuntsregeling: SP_FIC = FY-08001 + (uit − 50)/50 · 10 t/h. Onder 3,5 t/h éénpunts (uit · 20 t/h), hysterese tot 5,25 t/h, stootvrij. Afgestemd als integrerend proces (Kp 4, Ti 600 s). De trim is ruim (±10 t/h) omdat FT-08001 ná PCV-08001 zit: afgeblazen stoom (PCV-08002) zit niet in de voorwaartskoppeling en moet door de niveaucorrectie gedekt worden. |
| FY-08001 | FT-08001 + PIC-08008 + TIC-08013 | Gecorrigeerd stoomdebiet. Interpretatie: de P&ID stuurt het naar een "waste heat recovery system control valve"; hier is dat FCV-08001. |
| PICAS-08001B | PT-08001B → PCV-08001 (FC, 0–50 %) + PCV-08002 (afblaas, 50–100 %) | SP 39,5 barg, Kp 5, Ti 40 s. De afblaas is als 100 % MCR-dumpklep gedimensioneerd (OTS-aanname, ~18 t/h bij 40 barg) zodat een volledige afnameval zonder SIS-trip opgevangen wordt. |
| TIC-08012 | TT-08012 → TCV-08012 (FO) | Voedingswaterinspuiting in de "temperature and pressure reducer"; SP 256 °C (verzadigde exportstoom) |
| LICA-08007 | LT-08007 → TCV-08003 (FO) | Afvoer van het spuivat naar de put |
| HC-08224 | — | CBD-handklep V-08224/25 (noot 8). De CBD is op B14 dus **niet** geleidbaarheidsgeregeld; QIA-08001 geeft alleen een alarm. |
| XV-08004 / XV-08005 | — | IBD / roetblazers (60 s open = één roetblaasbeurt; de sequentie uit noot 6 volgt later) |
| LICAS-07001 | LT-07001 → LCV-07001 (FC) | Buffertank (demin) |
| LICAS-07003 | LT-07003 → LCV-07002 (FO) | Ontgasserniveau |
| PICA-07007 | PT-07007 → PCV-07002 (FC) | Pegging LP-stoom, SP 0,4 barg |
| TICA-07006 | TT-07006 → TCV-07003 (FC) | Verwarmingsstoom, SP 105 °C (onder de verzadiging) |

**Reservepomp (OTS-logica).** De andere pomp start na 5 s als de lopende pomp uitvalt (trip of blokkering), of
na 10 s als de persdruk laag blijft (PIAS-07012 AL). Een pomp die de operator zelf stopt, start de reserve niet.

## SIS (PD-0008 rev.02 → SCC-noodschoorsteen + shutdown)

| SIF | Stemming | Grens | Vertraging |
|---|---|---|---|
| PIAS-08001 | 1oo2 PT-08001A/B | SHH 43,5 barg | 1 s |
| LIAS-08012 | 2oo3 LT-08001 / LT-08002 / LSL-08006 | SLL −250 mm | 3 s |
| LIAS-08013 | 1oo2 LT-08001 / LT-08002 | SHH +200 mm | 3 s |
| AIAS-08004 | 2oo3 (bestaand) | O2 SLL | 30 s |

PD-0004 rev.01 noemt "PIAS 8007" als oorzaak. Rev.02 van PD-0008 is recenter en heeft PIAS-08001 (trommel);
PIAS-08007 geeft daar alleen een alarm.

**ID-fan bij een SIS-trip:** zolang de noodschoorsteen open staat (UC-04001 vergrendeld), valt de ID-fan terug naar
25 % toerental (`ID_FAN_SIS_MIN`). PIC-02006 staat dan in volgmodus (LO) en neemt na de reset stootvrij over. Dat geeft
nog ~4,5–5 kg/s door de ketel (~25 % van het maximum), genoeg om de ketel te spoelen en af te koelen. Zonder terugval trok
de kilndrukregeling tot 100 % en ging er ~19 kg/s lucht van ~950 °C door de ketel. Gevolg voor de operator: de kilndruk
wordt licht positief (+1 à +2 mbar) zolang de noodschoorsteen open staat.

**Pompinterlocks:**
- P-07005A/B stoppen bij ontgasserniveau SLL (LICAS-07003 / LSL-07005), trillingen HH en lagertemperatuur HH.
- P-07001A/B stoppen bij buffertankniveau SLL.

## Begintoestanden

| Toestand | Inhoud |
|---|---|
| `setBoilerReady(w, false)` | Koude wereld: gevuld, P-07005A en P-07001A in bedrijf, kringen in AUTO, export dicht |
| `setBoilerReady(w, true)` | Warme wereld: op druk, export naar de rendering en de voorverwarmer open |
| `setBoilerOff(w)` | Deel van `setPlantDark(w)`, de start van scenario K1: trommel op −180 mm (onder AL), pompen uit, kringen in MAN, afblaas open |

In MAN volgt het SP de meting. Na AUTO moet de operator het SP dus zelf invullen; scenario K1 vraagt dat ook.

## Schermen

- **BOILER** (L2, tab): trommel, stoomexport, gasweg met de temperaturen TI-08001…08007 en TIAS-08011, spuivat en SIS-status.
- **BFW** (L3 onder BOILER): buffertank, ontgasser, voedingswaterpompen, knoppen voor de automatische start van de reservepompen.

## Instructeursgrootheden

In `ws.inputs`:
- `renderingDemand` en `preheaterDemand`: stoomvraag, × nominaal;
- `condensateReturn`: condensaatretour aan/uit;
- `foulingSpeed`: snelheid van de vervuiling.

Storingen op transmitters verlopen via de bestaande AI-fouten (bv. een LT-08001 die vastloopt), pompuitval via `tripNow()`.


## Exportnet (stoomafname)

De afnemers zelf (rendering plant, stoomturbine, stadsverwarming) worden niet gemodelleerd, wel hun gevolg. Het exportnet
na PCV-08001 is een volume van 40 m³ met een eigen druk (PIC-08008):

    dp/dt = (export − afname) / (V · ρ/p)
    afname = nominaal · vraag · (p_net − p_atm)/(p_nom − p_atm)      (rendering 3,5 kg/s, voorverwarmer 0,55 kg/s, p_nom 39,5 bara)

De vraag (`ws.inputs.renderingDemand`, 1 = nominaal) zet de instructeur of het scenario. Valt de vraag weg, dan loopt het net
vol tot de trommeldruk en sluit de export vanzelf; PICAS-08001B opent dan de afblaas. Is de vraag groter dan wat de ketel kan
maken, dan knijpt PICAS-08001B de export om de trommeldruk te houden en zakt het net (PIC-08008 LO). Dat is bewust: de ketel
heeft geen eigen branders, meer stoom kan alleen via meer warmte uit de kiln en de SCC.

Scenario **K6** gebruikt dit: slingeren van de stadsverwarming (±25 %, 5 min), turbinetrip (vraag naar 10 % in 5 s),
herstart (naar 100 % in 2 min) en een koude avond (125 %).

## Koude opstart van de ketel (aanvulling)

- **LICAS-07003** (ontgasserniveau) is strakker afgesteld: Kp 12, Ti 400 s (was 3 / 200). De regeling kan alleen
  bijvullen via LCV-07002. Tijdens het opwarmen stijgt het niveau ook met LCV-07002 dicht, omdat de verwarmingsstoom
  condenseert en het water uitzet (~+150 mm van 20 naar 115 °C). Dat zakt pas als er voedingswater afgenomen wordt.
- **Trommel opstartniveau −50 mm** (K1). Van koud tot het eerste koken zet het water ~+80 mm uit. Bij het eerste koken
  komt daar ~+80 mm swell bij. LICAS-08002 kan alleen bijvullen: aflaten gebeurt met de IBD XV-08004. Die werkt nu ook
  koud en drukloos dankzij de statische hoogte (`ibdHead`, standaard 0,8 bar) met vloeistofdebiet (~5 t/h op B14).
  Zonder ingrijpen spreekt bij ~2,5 barg de SIS aan op SHH +200 mm.
- **Druk opbouwen:** zonder warmte (SCC en kiln koud) stijgt de druk niet, ook niet met PICAS-08001B in AUTO. Met de SCC
  op de opwarmcurve kookt de trommel na ~5,5 h, en na ~8 h staat er ~5 barg. Goede praktijk: houd PICAS-08001B in MAN met
  de afblaas licht open (stoom door de oververhitter als koeling) en verhoog daarna het SP stapsgewijs.
- **Trendgroepen:** BFW, DA, DRUM en BOILER (Trends-venster). Nieuwe OTS-tag TI-08DRUM (trommelwatertemperatuur).

## Dampvolume in de stijgpijpen

De dampvolumefractie gebruikt nu slip volgens Zivi (S = (ρf/ρg)^⅓) in plaats van het homogene model. Bij 40 bar
verandert er weinig (α ≈ 0,10, swell bij een drukval ~20 mm). Bij 1 bar overschatte het homogene model de damp sterk:
het eerste koken gaf een swell van ~320 mm in 2 min. Met slip is dat ~75 mm. `initHot` zet α meteen op zijn evenwicht.
