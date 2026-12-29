/**
 * core/roots: Brent, interval zoeken, beveiligde Newton, Newton-stelsel met line search, lineaire solver,
 * convergentierapport en meldingen in het journaal.
 */
import { describe, expect, it } from 'vitest';
import {
  SolverStats, brent, findBracket, globalSolverStats, newtonSafe, newtonSystem, solve1, solveLinear, withSolverStats,
} from '../src/model/core/roots';
import { buildKilnWorld } from '../src/controller/kilnWorld';

describe('Brent', () => {
  it('vindt het nulpunt snel en meldt het aantal iteraties', () => {
    const r = brent((x) => x * x * x - 2 * x - 5, 2, 3, { xtol: 1e-14 });
    expect(r.converged).toBe(true);
    expect(r.x).toBeCloseTo(2.0945514815423265, 13);
    expect(r.iterations).toBeLessThan(12);
    const c = brent((x) => Math.cos(x) - x, 0, 1, { xtol: 1e-14 });
    expect(c.x).toBeCloseTo(0.7390851332151607, 13);
  });
  it('steile functie (ladingsbalans-achtig): veel minder evaluaties dan bisectie', () => {
    const f = (x: number): number => Math.tanh(40 * (x + 6.3)) + 1e-3 * x;
    const r = brent(f, -15, 1, { xtol: 1e-12 });
    expect(r.converged).toBe(true);
    expect(Math.abs(f(r.x))).toBeLessThan(1e-9);
    expect(r.evaluations).toBeLessThan(40); // bisectie: ±44 halveringen voor 1e-12 op een interval van 16
  });
  it('zonder tekenwissel: reden no-bracket, beste eindpunt; niet-eindige waarde: non-finite', () => {
    const r = brent((x) => x * x + 1, -1, 2);
    expect([r.converged, r.reason, r.x]).toEqual([false, 'no-bracket', -1]);
    expect(brent(() => NaN, 0, 1).reason).toBe('non-finite');
  });
});

describe('interval zoeken', () => {
  it('breidt uit tot er een tekenwissel is; solve1 = interval + Brent', () => {
    const f = (x: number): number => Math.exp(x) - 1000;
    const b = findBracket(f, 0, 1);
    expect(b.ok).toBe(true);
    expect(f(b.a) * f(b.b)).toBeLessThanOrEqual(0);
    const r = solve1(f, 0, 1, { xtol: 1e-12 });
    expect(r.x).toBeCloseTo(Math.log(1000), 10);
  });
  it('respecteert de grenzen en meldt als er geen nulpunt is', () => {
    expect(findBracket((x) => x - 50, 0, 1, { hi: 20 }).ok).toBe(false);
    const r = solve1((x) => x * x + 1, 0, 1, { maxIter: 20 });
    expect([r.converged, r.reason]).toEqual([false, 'no-bracket']);
  });
});

describe('beveiligde Newton', () => {
  it('kwadratische convergentie met afgeleide', () => {
    const r = newtonSafe((x) => x * x - 2, { guess: 1, lo: 0, hi: 2, df: (x) => 2 * x, xtol: 1e-15 });
    expect(r.x).toBeCloseTo(Math.SQRT2, 15);
    expect(r.iterations).toBeLessThanOrEqual(7);
  });
  it('waar gewone Newton divergeert (atan vanaf 3), blijft de beveiligde binnen het interval en convergeert', () => {
    const f = Math.atan, df = (x: number): number => 1 / (1 + x * x);
    const plain = newtonSafe(f, { guess: 3, df, maxIter: 30, report: false });
    expect(plain.converged).toBe(false);
    const safe = newtonSafe(f, { guess: 3, lo: -5, hi: 10, df, xtol: 1e-12 });
    expect(safe.converged).toBe(true);
    expect(Math.abs(safe.x)).toBeLessThan(1e-10);
  });
  it('zonder afgeleide: differentie; stapbegrenzing zonder interval', () => {
    const r = newtonSafe((t) => 1.1 * t + 1e-4 * t * t - 500, { guess: 20, maxStep: 200, xtol: 1e-9 });
    expect(r.converged).toBe(true);
    expect(1.1 * r.x + 1e-4 * r.x * r.x).toBeCloseTo(500, 6);
  });
});

describe('lineaire solver', () => {
  it('Gauss met pivotering (nul op de diagonaal), A en b ongewijzigd', () => {
    const A = [[0, 2, 1], [1, 1, 1], [2, 1, 3]];
    const b = [7, 6, 13];
    const x = solveLinear(A, b);
    expect([...x].map((v) => +v.toFixed(12))).toEqual([1, 2, 3]);
    expect(A[0]).toEqual([0, 2, 1]);
    expect(b).toEqual([7, 6, 13]);
  });
});

describe('Newton-stelsel', () => {
  it('lost een niet-lineair stelsel op', () => {
    const x = Float64Array.from([-1.2, 1]);
    const r = newtonSystem(x, (v, res, J) => {
      res[0] = 10 * (v[1] - v[0] * v[0]); res[1] = 1 - v[0];
      J[0][0] = -20 * v[0]; J[0][1] = 10; J[1][0] = -1;
    }, { tolerance: 1e-12 });
    expect(r.converged).toBe(true);
    expect(x[0]).toBeCloseTo(1, 10);
    expect(x[1]).toBeCloseTo(1, 10);
  });
  it('line search: de volle stap schiet voorbij, terugstappen redt de convergentie', () => {
    const x = Float64Array.from([3, -2.5]);
    const r = newtonSystem(x, (v, res, J) => {
      for (let i = 0; i < 2; i++) { res[i] = Math.atan(v[i]); J[i][i] = 1 / (1 + v[i] * v[i]); }
    }, { tolerance: 1e-10, maxIterations: 40 });
    expect(r.converged).toBe(true);
    expect(r.backtracks).toBeGreaterThan(0);
    expect(Math.abs(x[0]) + Math.abs(x[1])).toBeLessThan(1e-9);
  });
  it('demping en grenzen', () => {
    const x = Float64Array.from([0]);
    const r = newtonSystem(x, (v, res, J) => { res[0] = v[0] - 1000; J[0][0] = 1; }, { maxStep: 100, upper: 600, maxIterations: 20, name: 'test.bounded' });
    expect(x[0]).toBe(600);
    expect([r.converged, r.reason]).toEqual([false, 'max-iterations']);
    expect(r.residual).toBe(400);
  });
});

describe('convergentierapport', () => {
  it('telt per solver; withSolverStats zet de actieve statistiek; onFailure bij een fout', () => {
    const s = new SolverStats();
    const fails: string[] = [];
    s.onFailure = (f) => fails.push(`${f.solver}:${f.reason}`);
    const g0 = globalSolverStats.get('test.a')?.calls ?? 0;
    withSolverStats(s, () => {
      brent((x) => x - 0.3, 0, 1, { name: 'test.a' });
      brent((x) => x - 0.3, 0, 1, { name: 'test.a' });
      brent((x) => x + 5, 0, 1, { name: 'test.b' });
      brent((x) => x - 0.3, 0, 1, { name: 'test.c', report: false });
    });
    expect(s.get('test.a')).toMatchObject({ calls: 2, failures: 0, method: 'brent' });
    expect(s.get('test.b')).toMatchObject({ calls: 1, failures: 1 });
    expect(s.get('test.c')).toBeUndefined();
    expect(fails).toEqual(['test.b:no-bracket']);
    expect(s.failures).toBe(1);
    expect(globalSolverStats.get('test.a')?.calls ?? 0).toBe(g0);
  });
  it('de plant meldt een niet-convergerende solver in het journaal, hoogstens één keer per minuut', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    let x = 0;
    p.model.add({ tag: 'TEST-ROOT', module: 'Test', description: 'solver zonder nulpunt', execute: () => { x = brent((v) => v * v + 1, -1, 1, { name: 'test.noRoot' }).x; }, target: {} }, { phase: 'POST' });
    for (let i = 0; i < 4 * 90; i++) p.tick(0.25);
    const recs = p.journal.records.filter((r) => r.parameter === 'SOLVER');
    expect(recs.length).toBe(2);
    expect(recs[0]).toMatchObject({ module: 'test.noRoot', state: 'NOT CONVERGED', category: 'SIMULATOR' });
    expect(p.solvers.get('test.noRoot')?.failures).toBe(360);
    expect(x).toBe(-1);
    // de echte modelsolvers convergeren allemaal
    expect(p.solvers.list().filter((e) => e.solver !== 'test.noRoot' && e.failures > 0)).toEqual([]);
    expect(p.solvers.get('fgt.pH')?.calls).toBeGreaterThan(0);
  });
});
