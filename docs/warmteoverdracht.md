# Warmteoverdracht – afgassenketel

```
model/process/
├── thermo/
│   ├── water.ts         IAPWS-IF97 (Bertsch)
│   ├── air.ts           lucht FDBR (Bertsch)
│   ├── gasTransport.ts  η, λ, Pr van rookgas            ← nieuw
│   └── radiation.ts     gasstraling FDBR (bestaand, hergebruikt)
└── boiler/
    ├── heatTransfer.ts  α rookgaszijde, binnenzijde, k, ε-NTU   ← nieuw
    └── boiler.ts        (volgende stap) de ketel zelf: trekken, bundels, trommel, step()
```

`boiler.ts` wordt de plaats waar alle fysica van de ketel samenkomt (geometrie, balansen, dynamiek). `heatTransfer.ts` bevat alleen correlaties, zonder toestand. Het bouwt op `thermo/` (water, rookgas, straling).

## Gekozen correlaties (FDBR voorrang, VDI als controle)

| Deel | FDBR (standaard) | VDI-Wärmeatlas (`method: 'VDI'`) |
|---|---|---|
| Rookgas dwars op een gladde buizenbundel | Handbuch 7.2.2: Nu* = fe*·Pr^0,19·(1,95 + 0,178·Re*^0,4·Pr^0,116)², l* = πd/2, Re* met w0/ψ | Gnielinski Gg: Nu = fA·(0,3 + √(Nu_lam² + Nu_turb²)), met rijencorrectie |
| Gasstraling | 7.1.3: α_s = σ·(ε_w+1)/2·(ε_g·Tg⁴ − α_g·Tw⁴)/(Tg − Tw), met `epsgas`/`absgas` uit `radiation.ts` | – |
| Straallengte | bundel: 0,85·X/(1 + X/2L), X = 4·sl·sq/(πd) − d; lege trek 0,85·4V/A | – |
| Water/stoom in buizen | Handbuch (Hausen): 0,037·(Re^0,75 − 180)·Pr^0,42·[1 + (d/L)^⅔]·(η/ηw)^0,14 | Gnielinski Ga |
| Laminair / overgang (lage last) | VDI Ga laminair, lineair gemengd tussen Re 2300 en 10⁴ | idem |
| Verdamping | bellenkoken VDI Hab (Gorenflo, water) + convectief deel | idem |
| Wand + vervuiling | k op buitenoppervlak, cilindrische wand, R_u en R_i | idem |
| Warmtewisselaar | ε-NTU (tegen-, mee-, kruisstroom, verdamper Cr = 0) en LMTD | idem |

De stofeigenschappen van het rookgas (`gasTransport.ts`) gebruiken per component polynomen, mengregel Herning-Zipperer (η) en Wassiljewa/Mason-Saxena (λ). cp komt uit `thermo.ts`, zodat warmteoverdracht en energiebalans dezelfde cp gebruiken.

## Verificatie (`tests/heatTransfer.test.ts`, 28 tests)

- **FDBR-convectie:** gelijk tot 1e-8 aan een onafhankelijke referentierekening van `FDBRALFAc` (4 bundels, fluchtend en versetzt). ψ, f1, fe* en Nu* zijn gelijk aan een handberekening (FDBR Handbuch).
- **VDI-convectie:** ψ, fA en Nu_l,0 zijn gelijk aan een handberekening (VDI).
- **Hausen:** gelijk aan een handberekening voor oververhitte stoom en aan de referentie `FDBRALFAi`.
- **Straling:** 10,5 W/(m²·K) tegen 10,7 in de referentie `FDBRALFAs`, voor hetzelfde geval.
- **η en λ van rookgas:** binnen 3 % van referentiewaarden bij 198, 801 en 885 °C.
- **Fysische controles:** energiebalans ε-NTU = LMTD, grensgevallen van ε, weerstanden in serie, continuïteit bij laminair → turbulent.

## Opgemerkte verschillen tussen de bronnen

1. **fe* ≥ 1,58** geldt alleen bij versetzte bundels met f1 < 3,04, niet bij fluchtende.
2. **Snelheid in Re*:** w0/ψ, zoals de VDI-vorm waaruit FDBR is afgeleid (niet de snelheid in de vrije sectie tussen de buizen; het verschil is ± 15 % op α).
3. **Straallengte:** de lengtecorrectie gebruikt X/(2L) (dimensioneel juist).
4. **Inloopterm binnenzijde:** di/L (niet De/L).
5. **Veelgemaakte rekenfouten (vermeden):**
   - de FDBR-Handbuch-formule voor de waterzijde met de massastroomdichtheid in plaats van met Re;
   - fA in-line met ψ^0,666 en de verkeerde ψ;
   - fe = fe*·ψ^+0,6 waar ψ^−0,6 hoort.
6. **Hausen tegenover Gnielinski:** Hausen (FDBR) ligt 8–34 % lager bij hoge Re. Aan de binnenzijde is dat conservatief. Op k heeft het weinig invloed, omdat de rookgaszijde de grootste weerstand is.
7. **Niet gebruikt:** Schack en Hell (ouder), de kcal-vormen en een vaste kruisstroomcorrectie van 0,95 voor de luchtvoorwarmer (ε-NTU is exacter).

## Gebruik (voorbeeld)

```ts
import { gasProps } from '../thermo/gasTransport';
import { bankDuty, exchange, type TubeBank } from './heatTransfer';

const bank: TubeBank = { dOut: 0.0381, wall: 0.0036, sq: 0.09, sl: 0.08, arrangement: 'inline',
                         rows: 20, tubesPerRow: 30, length: 4, parallelPaths: 30 };
const d = bankDuty(bank, { mGas: 25, gas: gasProps(nFlue, 650), xCO2: 0.09, xH2O: 0.15,
                           pWater: 40, tWater: 250.35, mWater: 60, boiling: true, foulOut: 0.002 });
const r = exchange(d.kA, mGas * cpGas, 700, Infinity, 250.35);   // verdamper: Cr = 0
```
