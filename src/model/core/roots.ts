/**
 * Nulpunten zoeken: één interface voor alle solvers in het model (K-Spice: NonLinearSolver / LineSearch).
 *
 *   findBracket   interval zoeken waarin f van teken wisselt (uitbreiden vanuit een startwaarde)
 *   brent         Brent (inverse kwadratische interpolatie + secant + bisectie): snel en altijd binnen het interval
 *   solve1        findBracket + brent in één oproep
 *   newtonSafe    beveiligde Newton: Newton-stap, met bisectie zodra de stap buiten het interval valt
 *   newtonSystem  Newton-Raphson voor N vergelijkingen met demping en line search (backtracking, Numerical Recipes)
 *   solveLinear   Gauss-eliminatie met gedeeltelijke pivotering (binnenste stap van newtonSystem)
 *
 * Elke oproep levert een convergentierapport (iteraties, evaluaties, residu, reden) en wordt per solvernaam geteld
 * in de actieve SolverStats. De plant zet tijdens haar tijdstap haar eigen SolverStats actief (withSolverStats) en
 * meldt een niet-convergerende solver in het journaal, zoals de druk-debietnetwerken.
 *
 * Laag: model/core, zonder afhankelijkheden.
 */

export type RootMethod = 'brent' | 'newton' | 'newton-system' | 'bracket';
/** reden van het einde: 'tolerance' = geconvergeerd; de andere zijn fouten */
export type RootReason = 'tolerance' | 'max-iterations' | 'no-bracket' | 'non-finite';

/** convergentierapport van een eendimensionale solver */
export interface RootResult {
  /** gevonden nulpunt (bij een fout: de beste schatting) */
  x: number;
  /** f(x) */
  fx: number;
  converged: boolean;
  reason: RootReason;
  iterations: number;
  evaluations: number;
}

export interface RootOptions {
  /** naam voor de statistiek en de melding (bv. 'water.T(p,h)') */
  name?: string;
  /** absolute tolerantie op x */
  xtol?: number;
  /** absolute tolerantie op |f(x)|; 0 = alleen op x */
  ftol?: number;
  maxIter?: number;
  /** false: niet tellen in de statistiek (bv. als de oproeper zelf meldt) */
  report?: boolean;
}

// ── statistiek en meldingen ───────────────────────────────────────────────────────────────────────────────────────

export interface SolverFailure {
  solver: string;
  method: RootMethod;
  reason: RootReason;
  iterations: number;
  /** |f| of grootste residu */
  residual: number;
  x: number;
}

export interface SolverEntry {
  readonly solver: string;
  readonly method: RootMethod;
  calls: number;
  failures: number;
  iterations: number;
  maxIterations: number;
  lastFailure: SolverFailure | null;
}

/** tellers per solver; onFailure wordt bij elke niet-geconvergeerde oproep opgeroepen */
export class SolverStats {
  private readonly entries = new Map<string, SolverEntry>();
  onFailure: ((f: SolverFailure) => void) | null = null;

  record(solver: string, method: RootMethod, converged: boolean, reason: RootReason, iterations: number, residual: number, x: number): void {
    let e = this.entries.get(solver);
    if (!e) {
      e = { solver, method, calls: 0, failures: 0, iterations: 0, maxIterations: 0, lastFailure: null };
      this.entries.set(solver, e);
    }
    e.calls++;
    e.iterations += iterations;
    if (iterations > e.maxIterations) e.maxIterations = iterations;
    if (!converged) {
      e.failures++;
      const f: SolverFailure = { solver, method, reason, iterations, residual, x };
      e.lastFailure = f;
      this.onFailure?.(f);
    }
  }
  get(solver: string): SolverEntry | undefined {
    return this.entries.get(solver);
  }
  list(): SolverEntry[] {
    return [...this.entries.values()];
  }
  get failures(): number {
    let n = 0;
    for (const e of this.entries.values()) n += e.failures;
    return n;
  }
  reset(): void {
    this.entries.clear();
  }
}

/** statistiek buiten een plant-tijdstap (opbouw, tests, losse berekeningen) */
export const globalSolverStats = new SolverStats();
let active: SolverStats = globalSolverStats;

export function activeSolverStats(): SolverStats {
  return active;
}
/** voert fn uit met s als actieve statistiek (de plant tijdens haar tijdstap) */
export function withSolverStats<T>(s: SolverStats, fn: () => T): T {
  const prev = active;
  active = s;
  try {
    return fn();
  } finally {
    active = prev;
  }
}

function done(o: RootOptions | undefined, def: string, method: RootMethod, r: RootResult): RootResult {
  if (o?.report !== false) active.record(o?.name ?? def, method, r.converged, r.reason, r.iterations, Math.abs(r.fx), r.x);
  return r;
}

const EPS = 2.220446049250313e-16;

// ── interval zoeken ──────────────────────────────────────────────────────────────────────────────────────────────

export interface BracketOptions extends RootOptions {
  /** grenzen waarbinnen gezocht wordt */
  lo?: number;
  hi?: number;
  /** uitbreidingsfactor per stap (standaard 1,6) */
  factor?: number;
}

export interface Bracket {
  ok: boolean;
  a: number;
  b: number;
  fa: number;
  fb: number;
  evaluations: number;
}

/**
 * Zoekt [a, b] met een tekenwissel van f, vertrekkend van [x0 − step, x0 + step]; de kant met de kleinste |f| wordt
 * telkens met `factor` verlegd (Numerical Recipes zbrac), binnen [lo, hi].
 */
export function findBracket(f: (x: number) => number, x0: number, step: number, o: BracketOptions = {}): Bracket {
  const lo = o.lo ?? -Infinity, hi = o.hi ?? Infinity;
  const k = o.factor ?? 1.6;
  const maxIter = o.maxIter ?? 60;
  const s = Math.abs(step) || 1;
  let a = Math.max(lo, x0 - s), b = Math.min(hi, x0 + s);
  let fa = f(a), fb = f(b), ev = 2;
  for (let it = 0; it < maxIter; it++) {
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) break;
    if (fa === 0 || fb === 0 || (fa > 0) !== (fb > 0)) return { ok: true, a, b, fa, fb, evaluations: ev };
    const canA = a > lo, canB = b < hi;
    if (!canA && !canB) break;
    if ((Math.abs(fa) < Math.abs(fb) && canA) || !canB) {
      a = Math.max(lo, a + k * (a - b));
      fa = f(a);
    } else {
      b = Math.min(hi, b + k * (b - a));
      fb = f(b);
    }
    ev++;
  }
  return { ok: false, a, b, fa, fb, evaluations: ev };
}

// ── Brent ───────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Nulpunt van f in [a, b] (f(a) en f(b) van teken verschillend) volgens Brent (Numerical Recipes zbrent): inverse
 * kwadratische interpolatie of secant waar dat veilig is, anders bisectie. Convergeert altijd; meestal superlineair.
 * Zonder tekenwissel: reden 'no-bracket' en x = het eindpunt met de kleinste |f|.
 */
export function brent(f: (x: number) => number, a: number, b: number, o?: RootOptions): RootResult {
  const xtol = o?.xtol ?? 1e-10;
  const ftol = o?.ftol ?? 0;
  const maxIter = o?.maxIter ?? 100;
  let fa = f(a), fb = f(b), ev = 2;
  const res = (x: number, fx: number, converged: boolean, reason: RootReason, it: number): RootResult =>
    done(o, 'brent', 'brent', { x, fx, converged, reason, iterations: it, evaluations: ev });
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return res(Number.isFinite(fa) ? a : b, Number.isFinite(fa) ? fa : fb, false, 'non-finite', 0);
  if (fa === 0) return res(a, fa, true, 'tolerance', 0);
  if (fb === 0) return res(b, fb, true, 'tolerance', 0);
  if ((fa > 0) === (fb > 0)) return Math.abs(fa) <= Math.abs(fb) ? res(a, fa, false, 'no-bracket', 0) : res(b, fb, false, 'no-bracket', 0);
  let c = b, fc = fb, d = b - a, e = d;
  for (let it = 1; it <= maxIter; it++) {
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) {
      c = a; fc = fa; e = d = b - a;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b; b = c; c = a;
      fa = fb; fb = fc; fc = fa;
    }
    const tol1 = 2 * EPS * Math.abs(b) + 0.5 * xtol;
    const xm = 0.5 * (c - b);
    if (Math.abs(xm) <= tol1 || fb === 0 || Math.abs(fb) <= ftol) return res(b, fb, true, 'tolerance', it);
    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number, q: number;
      if (a === c) {
        p = 2 * xm * s;
        q = 1 - s;
      } else {
        const qq = fa / fc, r = fb / fc;
        p = s * (2 * xm * qq * (qq - r) - (b - a) * (r - 1));
        q = (qq - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      p = Math.abs(p);
      const min1 = 3 * xm * q - Math.abs(tol1 * q), min2 = Math.abs(e * q);
      if (2 * p < Math.min(min1, min2)) {
        e = d; d = p / q;
      } else {
        d = xm; e = d;
      }
    } else {
      d = xm; e = d;
    }
    a = b; fa = fb;
    b += Math.abs(d) > tol1 ? d : xm >= 0 ? tol1 : -tol1;
    fb = f(b);
    ev++;
    if (!Number.isFinite(fb)) return res(a, fa, false, 'non-finite', it);
  }
  return res(b, fb, false, 'max-iterations', maxIter);
}

/** interval zoeken vanuit x0 en dan Brent: voor een f zonder gekend interval */
export function solve1(f: (x: number) => number, x0: number, step: number, o: BracketOptions = {}): RootResult {
  const br = findBracket(f, x0, step, o);
  if (!br.ok) {
    const best = Math.abs(br.fa) <= Math.abs(br.fb) ? { x: br.a, fx: br.fa } : { x: br.b, fx: br.fb };
    return done(o, 'solve1', 'bracket', { ...best, converged: false, reason: Number.isFinite(br.fa) && Number.isFinite(br.fb) ? 'no-bracket' : 'non-finite', iterations: 0, evaluations: br.evaluations });
  }
  const r = brent(f, br.a, br.b, { ...o, report: false });
  return done(o, 'solve1', 'brent', { ...r, evaluations: r.evaluations + br.evaluations });
}

// ── beveiligde Newton ───────────────────────────────────────────────────────────────────────────────────────────

export interface NewtonOptions extends RootOptions {
  /** startwaarde */
  guess: number;
  /** interval [lo, hi] met tekenwissel: Newton blijft erin, anders bisectie. Zonder interval: gedempte Newton */
  lo?: number;
  hi?: number;
  /** afgeleide f′(x); zonder: voorwaartse differentie met stap h */
  df?: (x: number) => number;
  h?: number;
  /** maximale stap per iteratie (zonder interval) */
  maxStep?: number;
}

/**
 * Beveiligde Newton (Numerical Recipes rtsafe). Met een interval wordt dat bij elke iteratie verkleind en valt een
 * Newton-stap die het interval verlaat (of een afgeleide 0) terug op bisectie: convergeert altijd. Zonder interval:
 * Newton met stapbegrenzing. Stopt op |f| < ftol of |Δx| < xtol.
 */
export function newtonSafe(f: (x: number) => number, o: NewtonOptions): RootResult {
  const xtol = o.xtol ?? 1e-9;
  const ftol = o.ftol ?? 0;
  const maxIter = o.maxIter ?? 50;
  const h = o.h ?? 1e-6 * (Math.abs(o.guess) + 1);
  let ev = 0;
  const F = (x: number): number => { ev++; return f(x); };
  const res = (x: number, fx: number, converged: boolean, reason: RootReason, it: number): RootResult =>
    done(o, 'newton', 'newton', { x, fx, converged, reason, iterations: it, evaluations: ev });
  const bracketed = o.lo !== undefined && o.hi !== undefined;
  let a = o.lo ?? -Infinity, b = o.hi ?? Infinity, fa = NaN;
  if (bracketed) {
    fa = F(a);
    const fb = F(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) return res(Number.isFinite(fa) ? a : b, Number.isFinite(fa) ? fa : fb, false, 'non-finite', 0);
    if (fa === 0) return res(a, 0, true, 'tolerance', 0);
    if (fb === 0) return res(b, 0, true, 'tolerance', 0);
    if ((fa > 0) === (fb > 0)) return Math.abs(fa) <= Math.abs(fb) ? res(a, fa, false, 'no-bracket', 0) : res(b, fb, false, 'no-bracket', 0);
  }
  let x = !bracketed || (o.guess > Math.min(a, b) && o.guess < Math.max(a, b)) ? o.guess : 0.5 * (a + b);
  let fx = NaN;
  for (let it = 1; it <= maxIter; it++) {
    fx = F(x);
    if (!Number.isFinite(fx)) return res(x, fx, false, 'non-finite', it);
    if (Math.abs(fx) < ftol || fx === 0) return res(x, fx, true, 'tolerance', it);
    const d = o.df ? o.df(x) : (F(x + h) - fx) / h;
    if (bracketed) {
      if ((fx > 0) === (fa > 0)) { a = x; fa = fx; } else b = x;
      let xn = d !== 0 && Number.isFinite(d) ? x - fx / d : NaN;
      if (!(xn > Math.min(a, b) && xn < Math.max(a, b))) xn = 0.5 * (a + b);
      if (Math.abs(xn - x) < xtol) return res(xn, fx, true, 'tolerance', it);
      x = xn;
    } else {
      let dx = fx / (d || 1e-300);
      if (o.maxStep !== undefined) dx = Math.max(-o.maxStep, Math.min(o.maxStep, dx));
      x -= dx;
      if (Math.abs(dx) < xtol) return res(x, fx, true, 'tolerance', it);
    }
  }
  return res(x, fx, false, 'max-iterations', maxIter);
}

// ── lineaire stelsels ───────────────────────────────────────────────────────────────────────────────────────────

/** A·x = b met Gauss-eliminatie en gedeeltelijke pivotering; A en b blijven ongewijzigd. Singulier: pivot 1e-30 */
export function solveLinear(A: ArrayLike<ArrayLike<number>>, b: ArrayLike<number>): Float64Array {
  const n = b.length;
  const M: Float64Array[] = [];
  for (let i = 0; i < n; i++) {
    const r = new Float64Array(n + 1);
    for (let k = 0; k < n; k++) r[k] = A[i][k];
    r[n] = b[i];
    M.push(r);
  }
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-30;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / d;
      if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / (M[r][r] || 1e-30);
  }
  return x;
}

// ── Newton-stelsel ──────────────────────────────────────────────────────────────────────────────────────────────

export interface NewtonSystemOptions {
  name?: string;
  report?: boolean;
  /** maximaal aantal iteraties (terugstappen tellen mee) */
  maxIterations?: number;
  /** tolerantie op het grootste |r_i| */
  tolerance?: number;
  /** maximale |Δx_i| per iteratie: de hele stap wordt geschaald, de richting blijft */
  maxStep?: number;
  /** grenzen op elke x_i */
  lower?: number;
  upper?: number;
  /** line search: minimale relatieve afname van ½|r|² (Armijo) en maximaal aantal terugstappen per oproep */
  alpha?: number;
  maxBacktracks?: number;
}

export interface NewtonSystemResult {
  converged: boolean;
  reason: RootReason;
  iterations: number;
  /** grootste |r_i| in de laatste evaluatie, en zijn index (−1 als N = 0) */
  residual: number;
  worst: number;
  backtracks: number;
}

/**
 * Newton-Raphson voor r(x) = 0 met N onbekenden. `evaluate` vult het residu r en de Jacobiaan J = ∂r/∂x (beide op
 * nul aangeleverd); de stap lost J·Δx = −r op. Demping met maxStep, grenzen op x, en line search met backtracking:
 * neemt een stap ½|r|² niet genoeg af, dan wordt teruggestapt langs dezelfde richting naar het minimum van een
 * parabool (tussen 10 % en 50 % van de vorige stap). x wordt in place aangepast.
 */
export function newtonSystem(
  x: Float64Array,
  evaluate: (x: Float64Array, r: Float64Array, J: Float64Array[]) => void,
  o: NewtonSystemOptions = {},
): NewtonSystemResult {
  const N = x.length;
  const maxIt = o.maxIterations ?? 25;
  const tol = o.tolerance ?? 1e-8;
  const maxStep = o.maxStep ?? Infinity;
  const lower = o.lower ?? -Infinity, upper = o.upper ?? Infinity;
  const alpha = o.alpha ?? 1e-4;
  const maxBack = o.maxBacktracks ?? 6;
  const clampX = (v: number): number => Math.min(upper, Math.max(lower, v));
  const r = new Float64Array(N);
  let it = 0, res = 0, worst = -1, prevF = -1, lam = 1, backtracks = 0, converged = false, finite = true;
  let prevX = new Float64Array(0), prevStep = new Float64Array(0);
  for (; it < maxIt; it++) {
    const J = Array.from({ length: N }, () => new Float64Array(N));
    r.fill(0);
    evaluate(x, r, J);
    res = 0;
    worst = -1;
    let f = 0;
    for (let i = 0; i < N; i++) {
      const a = Math.abs(r[i]);
      f += 0.5 * r[i] * r[i];
      if (a > res) { res = a; worst = i; }
    }
    if (!Number.isFinite(f)) { finite = false; break; }
    if (res < tol) { converged = true; break; }
    if (prevF >= 0 && f > prevF * (1 - 2 * alpha * lam) && backtracks < maxBack) {
      const lq = (prevF * lam * lam) / Math.max(1e-300, f - prevF + 2 * prevF * lam);
      const ln = Math.min(0.5 * lam, Math.max(0.1 * lam, lq));
      for (let i = 0; i < N; i++) x[i] = clampX(prevX[i] + ln * prevStep[i]);
      lam = ln;
      backtracks++;
      continue;
    }
    const nr = new Float64Array(N);
    for (let i = 0; i < N; i++) nr[i] = -r[i];
    const dx = solveLinear(J, nr);
    let mx = 0;
    for (let i = 0; i < N; i++) mx = Math.max(mx, Math.abs(dx[i]));
    const fd = mx > maxStep ? maxStep / mx : 1;
    prevF = f;
    prevX = Float64Array.from(x);
    prevStep = dx.map((v) => fd * v);
    lam = 1;
    for (let i = 0; i < N; i++) x[i] = clampX(x[i] + fd * dx[i]);
  }
  const reason: RootReason = converged ? 'tolerance' : finite ? 'max-iterations' : 'non-finite';
  if (o.report !== false) active.record(o.name ?? 'newtonSystem', 'newton-system', converged, reason, it, res, worst);
  return { converged, reason, iterations: it, residual: res, worst, backtracks };
}
