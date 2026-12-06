import { describe, expect, it } from 'vitest';
import { I, LHV_SPECIES, airVec, chemFlow, hFlow, hs, oxidize, oxidationEta, solveT, vec } from '../src/model/process/thermo/thermo';

describe('thermo (Shomate, NIST)', () => {
  it('voelbare enthalpie H(1000 K) − H(298 K) volgens NIST', () => {
    // NIST WebBook [kJ/mol]
    const ref: [Parameters<typeof hs>[0], number][] = [
      ['N2', 21.46],
      ['O2', 22.71],
      ['CO2', 33.4],
      ['H2O', 26.0],
      ['CO', 21.69],
      ['H2', 20.68],
      ['CH4', 38.18],
    ];
    for (const [s, h] of ref) expect(hs(s, 726.85) / 1000).toBeCloseTo(h, 1);
  });
  it('solveT is de inverse van hFlow', () => {
    const n = airVec(1);
    n[I.CO2] = 0.1;
    n[I.H2O] = 0.15;
    for (const t of [80, 550, 1234, 1800]) expect(solveT(n, hFlow(n, t))).toBeCloseTo(t, 1);
  });
  it('oxidatie geeft exact de LHV van de verbrande species vrij', () => {
    const n = airVec(1);
    n[I.CO] = 0.02;
    n[I.CH4] = 0.01;
    n[I.H2] = 0.01;
    const before = chemFlow(n);
    const q = oxidize(n, 0.7);
    expect(q).toBeCloseTo(before - chemFlow(n), 6);
    expect(LHV_SPECIES.CO).toBe(282990);
  });
  it('oxidatiefractie: zuurstoftekort beperkt, koude zone ontsteekt niet', () => {
    expect(oxidationEta(0.5, 1, 1000)).toBeLessThan(0.55);
    expect(oxidationEta(3, 1, 1000)).toBeGreaterThan(0.97);
    expect(oxidationEta(3, 1, 300)).toBe(0);
    const v = vec();
    expect(chemFlow(v)).toBe(0);
  });
});
