import { describe, expect, it } from 'vitest';
import ref from './radiation.vba.json';
import { absgas, emalo, emsic, emslak, epsgas, epsstof, krw, kslak, vlem } from '../src/model/process/thermo/radiation';

/**
 * Referentiewaarden: de VBA-functies uit TRADEBE_EFW_HMB_Model_Rev0.xls, letterlijk uitgevoerd in LibreOffice
 * (Option VBASupport 1). Alle punten liggen binnen het geldigheidsgebied van de VBA.
 */
const close = (a: number, b: number, what: string): void => {
  expect(Math.abs(a - b), `${what}: TS ${a} ↔ VBA ${b}`).toBeLessThan(1e-9 + 1e-9 * Math.abs(b));
};

describe('straling: TypeScript = VBA (Seghers-sheet)', () => {
  it(`epsgas – ${ref.epsgas.length} punten`, () => {
    for (const [pc, pw, t, S, p, v] of ref.epsgas) close(epsgas(pc, pw, t, S, p), v, `epsgas(${pc},${pw},${t},${S})`);
  });
  it(`absgas – ${ref.absgas.length} punten`, () => {
    for (const [pc, pw, t, tw, S, p, v] of ref.absgas) close(absgas(pc, pw, t, tw, S, p), v, `absgas(${pc},${pw},${t},${tw},${S})`);
  });
  it('epsstof, vlem, emalo, emsic, emslak, krw, kslak', () => {
    for (const [B, S, d, r, v] of ref.epsstof) close(epsstof(B, S, d, r), v, `epsstof(${B},${S},${d})`);
    for (const [S, v] of ref.vlem) close(vlem(S), v, `vlem(${S})`);
    for (const [T, v] of ref.emalo) close(emalo(T), v, `emalo(${T})`);
    for (const [T, v] of ref.emsic) close(emsic(T), v, `emsic(${T})`);
    for (const [T, v] of ref.emslak) close(emslak(T), v, `emslak(${T})`);
    for (const [T, v] of ref.krw) close(krw(T), v, `krw(${T})`);
    for (const [T, v] of ref.kslak) close(kslak(T), v, `kslak(${T})`);
  });
});

describe('straling: gedrag buiten het tabelgebied (geen tekst/fout zoals in de VBA)', () => {
  it('zuivere droge lucht → ε = 0, weinig CO2/H2O → klein en continu', () => {
    expect(epsgas(0, 0, 800, 2.5)).toBe(0);
    const a = epsgas(0.0003 / 2.5, 0.0015 / 2.5, 800, 2.5);
    const b = epsgas(0.0003 / 2.5 * 1.0001, 0.0015 / 2.5 * 1.0001, 800, 2.5);
    expect(Math.abs(a - b)).toBeLessThan(1e-4);
    expect(epsgas(1e-5, 1e-5, 800, 2.5)).toBeLessThan(0.01);
  });
  it('heel het temperatuurbereik van de solver (−40 … 2400 °C) geeft eindige waarden tussen 0 en 1', () => {
    for (let t = -40; t <= 2400; t += 20) {
      for (const tw of [-40, 20, 600, 1400]) {
        const e = epsgas(0.1, 0.2, t, 2.5);
        const a = absgas(0.1, 0.2, t, tw, 2.5);
        expect(e >= 0 && e < 1 && a >= 0 && a < 1, `${t}/${tw}`).toBe(true);
      }
    }
  });
  it('tabellen worden aan de rand vastgeklemd; krw bij 350 °C (VBA-fout kk(12)) = tabelwaarde', () => {
    expect(emslak(50)).toBe(0.94);
    expect(emslak(1500)).toBe(0.7);
    expect(krw(350)).toBe(0.113);
    expect(vlem(1)).toBeCloseTo(0.29, 6);
    expect(emalo(20)).toBe(0.505);
  });
});
