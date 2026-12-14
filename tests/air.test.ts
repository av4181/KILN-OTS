/** air.ts – FDBR-luchtfuncties (port van de Bertsch-add-in). */
import { describe, expect, it } from 'vitest';
import * as A from '../src/model/process/thermo/air';

describe('FDBR-lucht: tabelwaarden', () => {
  it('cp, h, ρ, η, λ, Pr bij 0, 20 en 100 °C binnen de gangbare tabelwaarden', () => {
    expect(A.hAir(0)).toBeCloseTo(0, 2); // FDBR-nulpunt
    expect(A.cpAir(20)).toBeCloseTo(1.005, 3);
    expect(A.cpAir(100)).toBeCloseTo(1.011, 3);
    expect(A.rhoAir(1.01325, 0)).toBeCloseTo(1.2923, 4);
    expect(A.etaAir(20)).toBeCloseTo(18.06e-6, 8);
    expect(A.lambdaAir(20)).toBeCloseTo(0.0263, 4);
    expect(A.prAir(20)).toBeCloseTo(0.69, 2);
    expect(A.kappaAir(20)).toBeCloseTo(1.400, 3);
    expect(A.wAir(20)).toBeCloseTo(343.2, 1);
    expect(A.R_AIR).toBeCloseTo(0.28705, 5);
  });
  it('cp, h en s continu over de polynoomgrens van 1000 K', () => {
    const t = 1000 - 273.15;
    expect(Math.abs(A.cpAir(t + 1e-6) - A.cpAir(t - 1e-6))).toBeLessThan(2e-4);
    expect(Math.abs(A.hAir(t + 1e-6) - A.hAir(t - 1e-6))).toBeLessThan(0.05);
    expect(Math.abs(A.sAir(1, t + 1e-6) - A.sAir(1, t - 1e-6))).toBeLessThan(1e-4);
  });
  it('dh/dT = cp en ds/dT = cp/T (consistentie van de polynomen)', () => {
    for (const t of [20, 300, 900, 1500]) {
      const d = 1e-3;
      expect((A.hAir(t + d) - A.hAir(t - d)) / (2 * d)).toBeCloseTo(A.cpAir(t), 5);
      expect(((A.sAir(1, t + d) - A.sAir(1, t - d)) / (2 * d)) * (t + 273.15)).toBeCloseTo(A.cpAir(t), 4);
    }
  });
});

describe('FDBR-lucht: omkeer- en procesfuncties', () => {
  it('tAirH en tAirS keren h en s om', () => {
    for (const t of [0, 25, 400, 1200, 3000]) {
      expect(A.tAirH(A.hAir(t))).toBeCloseTo(t, 6);
      expect(A.tAirS(2, A.sAir(2, t))).toBeCloseTo(t, 6);
      expect(A.hAirS(2, A.sAirH(2, A.hAir(t)))).toBeCloseTo(A.hAir(t), 5);
    }
  });
  it('isentrope compressie 1 → 2 bar van 20 °C ≈ 84 °C (κ ≈ 1,4); met η = 0,8 ≈ 100 °C', () => {
    expect(A.tAirIsentropic(1, 20, 2)).toBeCloseTo(84.0, 0);
    expect(A.tAirProcess(1, 20, 2, 0.8)).toBeCloseTo(100.0, 0);
    expect(A.tAirProcessH(1, A.hAir(20), 2, 0.8)).toBeCloseTo(A.tAirProcess(1, 20, 2, 0.8), 6);
    expect(A.tAirIsentropicH(2, A.hAir(84.05), 1)).toBeCloseTo(20, 1);
  });
  it('buiten 270…5000 K een RangeError', () => {
    expect(() => A.cpAir(-10)).toThrow(A.AirRangeError);
    expect(() => A.hAir(5000)).toThrow(RangeError);
    expect(() => A.sAir(0, 20)).toThrow(RangeError);
    expect(() => A.tAirProcess(1, 20, 2, 1.2)).toThrow(RangeError);
  });
});
