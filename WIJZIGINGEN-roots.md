# Centrale nulpuntsolvers: `src/model/core/roots.ts`

Bouwt verder op de pompen-levering. Alle solvers in het model gaan nu via één module met één interface en een
convergentierapport. De view is ongewijzigd, op één extra statusregel in het snapshotpaneel na.

## De module

| Functie | Methode | Gebruik |
|---|---|---|
| `brent(f, a, b, opts)` | Brent: inverse kwadratische interpolatie, secant of bisectie | f met een gekend interval met tekenwissel |
| `findBracket(f, x0, step, opts)` | interval uitbreiden vanaf x0 (Numerical Recipes zbrac), binnen [lo, hi] | interval onbekend |
| `solve1(f, x0, step, opts)` | `findBracket` + `brent` | nulpunt zonder gekend interval |
| `newtonSafe(f, opts)` | beveiligde Newton (rtsafe): met interval valt een stap buiten het interval terug op bisectie; zonder interval stapbegrenzing | gladde f met goedkope afgeleide en een goede startwaarde |
| `newtonSystem(x, evaluate, opts)` | Newton-Raphson voor N vergelijkingen met demping, grenzen en line search (backtracking) | druk-debietnetwerken |
| `solveLinear(A, b)` | Gauss-eliminatie met gedeeltelijke pivotering | binnenste stap van `newtonSystem` |

Elke oproep geeft een rapport terug: `converged`, `reason` (`tolerance`, `max-iterations`, `no-bracket`,
`non-finite`), `iterations`, `evaluations`, residu. Elke oproep wordt per solvernaam geteld in `SolverStats`.

## Convergentie en meldingen

- Tijdens haar tijdstap zet de plant haar eigen `plant.solvers` actief (`withSolverStats`). Per solver: aantal oproepen,
  gemiddeld en maximaal aantal iteraties, aantal fouten en de laatste fout.
- Een solver die niet convergeert, komt in het journaal: EVENT / SIMULATOR, module = solvernaam, parameter SOLVER,
  state NOT CONVERGED, met methode, reden, residu en de laatste x. Hoogstens één keer per minuut per solver, zoals
  de netwerkmeldingen.
- Het snapshotpaneel van de instructeur toont naast de netwerken `solvers: OK` of de solvers met fouten.
- Druk-debietnetwerken melden zoals voorheen via `NetworkRegistry` (en niet dubbel).

## Aangesloten solvers

| Solver (naam in de statistiek) | Was | Nu |
|---|---|---|
| Rookgasnet en gasnetten branders | eigen Newton-lus + `solveDense` | `newtonSystem` + `solveLinear` (bit voor bit dezelfde drukken) |
| `network.ts` (lineair net) | eigen `solve` | `solveLinear` |
| `water.tPH`, `water.tPS` (IF97-omkeerfuncties) | Illinois / regula falsi | `brent` |
| `gas.T(H)` (rookgastemperatuur met wandverlies) | eigen beveiligde Newton | `newtonSafe` met interval |
| `fgt.T(H)` (temperatuur in de rookgasreiniging) | Newton met stapbegrenzing | `newtonSafe` zonder interval, maxStep 200 K |
| `air.T(h)`, `air.T(p,s)` | Newton / bisectie | `newtonSafe` / `brent` |
| `fgt.pH` (ladingsbalans) | 80 bisectiestappen | `brent`: gemiddeld 12–15 evaluaties |
| `fgt.quenchwater.P` (persdruk sproeiwater) | 50 bisectiestappen | `brent`: 8 |
| `oil.pMid` (druk tussen de blokkleppen) | 50 bisectiestappen | `brent`: 1–2 |

Na 10 minuten simulatie (warm en koud) verschillen alle meetwaarden hoogstens 7·10⁻¹¹ relatief van de vorige versie.
Geen enkele solver meldde een niet-convergentie.

## Tests

`tests/roots.test.ts` (14 tests): Brent, interval zoeken, beveiligde Newton (ook waar gewone Newton divergeert),
Gauss met pivotering, Newton-stelsel met line search, demping en grenzen, statistiek, journaalmelding in de plant.
