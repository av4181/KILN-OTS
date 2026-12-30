# Stofeigenschappen – water/stoom en lucht

Twee nieuwe modules in `src/model/process/thermo/`, zonder afhankelijkheden. Ze zijn bedoeld voor de afgassenketel (`model/process/boiler/`, nog te maken) en later ook voor de rest van het model.

```
model/process/
├── thermo/
│   ├── thermo.ts    gasmengsels per species (verbranding, rookgas) – bestaand
│   ├── water.ts     IAPWS-IF97 water/stoom (port van Bertsch "IAPWS-IF97")       ← nieuw
│   ├── air.ts       droge lucht volgens FDBR (port van Bertsch "Luftfunktionen") ← nieuw
│   └── gasTransport.ts  η, λ, Pr van rookgas (zie warmteoverdracht.md)
└── boiler/
    └── heatTransfer.ts  warmteoverdracht (zie warmteoverdracht.md)
```

**Waarom `thermo/` en geen aparte map `properties/`:**

- `thermo/` is nu al de fundering met stofeigenschappen waar gas, burner, kiln en plant op steunen.
- Een tweede map voor eigenschappen zou die code over twee plaatsen verdelen.
- De afhankelijkheden blijven in één richting lopen: `boiler → thermo`, nooit omgekeerd.

## Eenheden (zoals de Excel-add-ins)

| grootheid | eenheid |
|---|---|
| p | bar abs |
| t | °C |
| h, u | kJ/kg |
| s, cp, cv | kJ/(kg·K) |
| v | m³/kg |
| η | Pa·s |
| λ | W/(m·K) |
| w | m/s |
| σ | N/m |
| β | 1/K |
| χ | 1/bar |

Buiten het geldigheidsgebied geven de modules een `WaterRangeError`/`AirRangeError` (subklasse van `RangeError`). De VBA-versies gaven in dat geval een tekst terug.

## water.ts – Bertsch → TypeScript

| Bertsch | water.ts |
|---|---|
| v, rho, h, u, s, cp, cv, w, kappa, beta, chi (p, t) | `v, rho, h, u, s, cp, cv, w, kappa, beta, chi` of alles tegelijk via `state(p, t)` |
| Region | `region(p, t)` |
| ts(p), ps(t) | `ts`, `ps` |
| h_sat_liq/vap, … | `satLiquid(p)`, `satVapour(p)` (volledige toestand), `deltaHv(p)` |
| h_nass, h_nass_ts, x_nass | `hWet`, `hWetTs`, `xWet`, `wet(p, x)` (gemengde toestand) |
| eta, lambda, sigma | `eta`, `lambda`, `sigma` |
| T_ph, T_ps, h_ps, s_ph | `tPH`, `tPS` → `{t, x}` (x = dampgehalte of `null`), `hPS`, `sPH`, `statePH` |
| T_isentrop(_h), T_prozess(_h) | `tIsentropic(H)`, `tProcess(H)` → `{t, x}` |

**Gebieden:**

- Gebieden 1, 2 en 5 gebruiken de Gibbs-vergelijkingen.
- Gebied 3 gebruikt de Helmholtz-vergelijking, met iteratie op de dichtheid.
- Gebied 4 dekt de verzadigingslijn.
- Voor gebied 5 is de revisie van 2007 gebruikt (6 termen, tot 500 bar). Bertsch gebruikt nog de versie van 1997 (5 termen, tot 100 bar); het verschil is kleiner dan 0,005 %.

**Transporteigenschappen:** IAPS 1985, zoals bij Bertsch, inclusief de kritische term van λ. De afgeleiden in die term worden hier analytisch berekend.

**Verificatie** (`tests/water.test.ts`):

- officiële IF97-verificatietabellen: afwijking kleiner dan 1e-8;
- 589 toestanden en 19 verzadigingsdrukken tegen het Python-pakket `iapws`: afwijking kleiner dan 1e-11;
- η en λ tegen een onafhankelijke port van de Bertsch-functies;
- inversies en processen via heen-en-terugrekenen.

**Ter info:** de nieuwere IAPWS-formuleringen van 2008/2011 wijken tot ongeveer 2–3 % af van IAPS 1985, vooral in de buurt van het kritisch punt. Voor de ketel is dat ruim binnen de onzekerheid van de warmteoverdrachtscorrelaties.

## air.ts – FDBR-lucht

| Bertsch | air.ts |
|---|---|
| cp_luft, cv_luft, h_luft, s_luft, v_luft, kappa_luft, w_luft | `cpAir, cvAir, hAir, sAir, vAir (+ rhoAir), kappaAir, wAir` |
| eta_luft, lambda_luft, h_Bildung_luft | `etaAir, lambdaAir, hFormationAir` (+ `prAir`) |
| T_h_luft, T_s_luft, h_s_luft, s_h_luft | `tAirH, tAirS, hAirS, sAirH` |
| T_isentrop_luft(_h), T_prozess_luft(_h) | `tAirIsentropic(H), tAirProcess(H)` |

**Formules:**

- cp, h en s zijn NASA-polynomen, met een overgang bij 1000 K.
- η en λ zijn polynomen in °C.
- Geldigheid: 270–5000 K.

**Twee eigenaardigheden uit de VBA zijn niet overgenomen:**

- `v_luft` veranderde de druk van de aanroeper;
- `T_s_luft` gaf `(T1+T1)/2` terug.

## Waar het huidige model eigenschappen benadert (kandidaten voor vervanging in de keteluitbreiding)

| plaats | huidige benadering | vervangen door |
|---|---|---|
| `thermo.ts` | `H_FG_WATER` 44010 kJ/kmol (= 2442 kJ/kg bij 25 °C), `CP_WATER_LIQ` 4,18 | `water.deltaHv`, `water.cp` – mag blijven voor verdamping van voedingsvocht bij 25 °C-referentie |
| `gas/zone.ts` `liquidToGas`, `feed/fuel.ts` | `HFG_KG` 2442 | idem |
| `kiln/kiln.ts` | `LAT_100` 2257, cp 4,18, 2442 | `water.deltaHv(1.01325)`, `water.cp` |
| `wac.ts` | 4,18 en 2400 | `water.*` |
| `plant/plant.ts` | 2442/4,18 (audit, as), `fanHeat` cp lucht 1005, **`DESIGN.boilerOutT` 200 °C (r.414/476/480/627), `BOILER.FGT` (r.229)** | ketel-uitlaattemperatuur uit het nieuwe ketelmodel; `air.cpAir` |
| `burnerUnit.ts`, `lance.ts` | luchtdichtheid 1,293 kg/Nm³ | `air.RHO_N_AIR` (zelfde waarde) |

Bestaande code is in deze stap **niet** aangepast. De vervanging gebeurt per plaats tijdens de bouw van de ketel, telkens met regressietests.

## dewPoint.ts – dauwpunten van rookgas (water, H2SO4, HCl)

**Plaats:** `thermo/`. Een dauwpunt is een eigenschap van het rookgas (samenstelling + druk), net als η en λ in `gasTransport.ts`. De verbruikers vergelijken het met hun koudste wandtemperatuur:
- `boiler.ts`: economiser-ingang, wandtemperatuur ≈ voedingswatertemperatuur;
- straks een luchtvoorwarmer;
- de schouw.

**Invoer:** dezelfde gasvector als de rest van het model (thermo.SPECIES). H2O, SO2 en HCl zitten er al in. SO3 is geen species: het volgt uit SO2 met een omzettingsgraad (`so3FromSO2`, standaard 2 %). Die parameter hoort bij de verbruiker.

**Zwavelzuur:** zes correlaties uit Sulfur-DewPt_2_2_1_Master.xlsm. Ze zijn identiek aan de sheet voor 1,5 en 0,075 ppm SO3.

| Correlatie | Opmerking |
|---|---|
| Verhoff & Banchero | standaard |
| Haase & Borgmann | |
| Müller | weigert onder 0,01 ppm SO3 |
| ZareNezhad | |
| Ohtsuka | |
| Martin | tabel |

De ontwerpmarge is +5 °C (`ACID_DEW_MARGIN`), zoals in de sheet.

**Zoutzuur:** Kiang (1981), uit de literatuur, niet uit de documenten. Nog te verifiëren tegen een eigen bron.

**Water:** verzadigingstemperatuur bij pH2O volgens IF97. De sheetformule ligt minder dan 1,5 °F hoger.

**Resultaat:** `dewPoints(n, p, opts)` geeft:
- de drie dauwpunten;
- welk dauwpunt bepalend is;
- de concentraties in ppmv.

`dewMargin(tWand, d)` geeft de marge (negatief = corrosiegevaar).

**Niet overgenomen** (procesketens, geen stofeigenschappen):
- de verbrandingsrekening van gasturbine en naverbrander;
- de SO2→SO3-omzetting in CO- en SCR-katalysatoren;
- de SO3-reductie door ammoniumbisulfaat bij NH3-slip. Die laatste is relevant voor onze SNCR/SCR en kan daar later bij komen.

## naoh.ts – natronloog (NaOH–H2O)

Bron: de Solvay-bibliotheek EVNAOH (VBA-module `properties`, 2004–2006) en de bijbehorende gegevensbladen (Soortelijk gewicht, Specifieke warmte, Enthalpie, Verdunningswarmte, Kookpunt, Viscositeit). Het Comet-verdampingsblad gebruikt dezelfde functies als add-in; `tests/naoh.test.ts` toont dat deze port die waarden exact reproduceert.

| Functie | Wat | Bron | Getoetst aan | Afwijking |
|---|---|---|---|---|
| `rhoNaOH(w, t)` | dichtheid [kg/m³] | Solvay-regressie op ICT (1928) | ICT-tabel, 323 punten, 0…50 %, 0…100 °C | gem. 0,03 %, max. 0,1 % |
| `cpNaOH(w, t)` | cp [kJ/(kg·K)] | Solvay, twee regressies (≤ 46 %, ≥ 48 %) | Bertetti & McCabe, 396 punten | gem. 0,12 %, max. 1,1 % |
| `hdisNaOH(w)` | integrale oploswarmte NaOH(s) 25 °C [kJ/kg NaOH] | Solvay | NBS 500 (verloop) | ≤ 12 kJ/kg |
| `hNaOH(w, t)` | enthalpie [kJ/kg]; ref. water 0 °C, NaOH(s) 25 °C | Solvay | McCabe-diagram ≤ 50 %, ≤ 100 °C | 5 kJ/kg rms |
| `mixNaOH(streams)` | adiabatisch mengen/verdunnen | massa-, NaOH- en enthalpiebalans | – | – |
| `awNaOH`, `psNaOH`, `tbNaOH`, `bpeNaOH` | wateractiviteit, dampdruk, kookpunt | Pitzer (≤ 4 mol/kg) → Solvay-memo UE 46 (≥ 6 mol/kg) | Gmelin (kookpunt 1 atm), Robinson & Stokes | ≤ 3,5 K tot 50 % |
| `muNaOH(w, t)` | viscositeit [mPa·s] | Solvay Bulletin 6: relatieve viscositeit × η_water (IF97) | tabel | ≤ 5 % |

Opmerkingen:
- **Dampdruk bij lage concentratie.** De Solvay-regressie geeft daar een te hoge wateractiviteit (kookpuntsverhoging 10 %-loog 6 K in plaats van ~3 K). Daarom wordt onder 4 mol/kg (≈ 14 %) Pitzer gebruikt, met lineaire overgang tot 6 mol/kg. De temperatuurafhankelijkheid van de Pitzer-parameters is verwaarloosd.
- **Drukfout in de ICT-tabel.** 1401,1 kg/m³ bij 38 % en 20 °C hoort ~1410 te zijn; de test slaat dat punt over.
- **Verdunnen.** Gelijke massa's 50 %-loog en water van 25 °C geven 56,8 °C (461 kJ/kg NaOH verdunningswarmte).

## brine.ts – zoutoplossingen

Bron: Solvay-blad "Bloc évaporation NaOH idéale".

- `rhoBrine(t, {NaCl, Na2SO4, NaOH, Na2CO3, CaCl2})`: dichtheid van gemengde zoutoplossingen uit schijnbare molaire volumes (concentraties in g/kg oplossing). Geldig 10…80 °C, ionsterkte < 6 mol/kg, nauwkeurigheid ~0,001. Bedoeld voor de wasvloeistof van de scrubber; Na2SO3 kan als Na2SO4 gerekend worden.
- `awNaCl(x)`, `psNaCl(t, x)`: wateractiviteit en dampdruk boven NaCl-pekel (memo UE 46, ≤ 25 %, 0…100 °C).

Nog niet aangesloten op het procesmodel; zie het voorstel in de chat (scrubber: dosering, sumpdichtheid, verdamping).
