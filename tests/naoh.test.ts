/**
 * naoh.ts en brine.ts – toetsing aan de brontabellen (tests/fixtures/naoh-ref.json, uit de Solvay-gegevensbladen):
 *  ICT-dichtheid, Bertetti-McCabe-cp, McCabe-enthalpiediagram, NBS 500-oploswarmte, Gmelin-kookpunt,
 *  en de waarden die de Solvay-add-in in het Comet-verdampingsblad berekende (moeten exact gelijk zijn).
 */
import { describe, expect, it } from 'vitest';
import * as N from '../src/model/process/thermo/naoh';
import { rhoBrine, awNaCl } from '../src/model/process/thermo/brine';
import ref from './fixtures/naoh-ref.json';

const rel = (a: number, b: number): number => Math.abs(a / b - 1);

describe('naoh – Solvay-functies', () => {
  it('reproduceert de add-in van het Comet-blad exact', () => {
    for (const [w, t, v] of ref.comet.rho) expect(rel(N.rhoNaOH(w, t), v)).toBeLessThan(1e-12);
    for (const [w, t, v] of ref.comet.cpKcal) expect(rel(N.cpNaOH(w, t) / 4.186, v)).toBeLessThan(1e-12);
    for (const [w, t, v] of ref.comet.hKcal) expect(rel(N.hNaOH(w, t) / 4.186, v)).toBeLessThan(1e-12);
  });

  it('dichtheid volgt de ICT-tabel (0…50 %, 0…100 °C)', () => {
    // ICT vol. III: 1401,1 bij 38 % en 20 °C is een drukfout (rij springt 20 kg/m³; 30 °C geeft 1403,5)
    const pts = ref.rho.filter(([w, t]) => !(w === 0.38 && t === 20));
    const err = pts.map(([w, t, v]) => rel(N.rhoNaOH(w, t), v));
    expect(Math.max(...err)).toBeLessThan(0.002);
    expect(err.reduce((a, b) => a + b, 0) / err.length).toBeLessThan(0.0005);
  });

  it('cp volgt Bertetti & McCabe binnen 1,2 %', () => {
    const err = ref.cp.map(([w, t, v]) => rel(N.cpNaOH(w, t), v));
    expect(Math.max(...err)).toBeLessThan(0.012);
    expect(err.reduce((a, b) => a + b, 0) / err.length).toBeLessThan(0.002);
  });

  it('enthalpie volgt het McCabe-diagram (op een referentieverschuiving a + b·w na)', () => {
    // McCabe: water 0 °C en NaOH oneindig verdund 20 °C; hier NaOH(s) 25 °C → verschil lineair in w met b ≈ hdis(0)
    const pts = ref.hMcCabe.filter(([w, t]) => w <= 0.5 && t <= 100);
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [w, t, v] of pts) { const d = N.hNaOH(w, t) - v; sx += w; sy += d; sxx += w * w; sxy += w * d; }
    const n = pts.length, b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
    const res = pts.map(([w, t, v]) => N.hNaOH(w, t) - v - a - b * w);
    expect(Math.abs(b - N.hdisNaOH(0))).toBeLessThan(10);
    expect(Math.sqrt(res.reduce((s, r) => s + r * r, 0) / n)).toBeLessThan(6);
    expect(Math.max(...res.map(Math.abs))).toBeLessThan(16);
  });

  it('oploswarmte: −44,4 kJ/mol oneindig verdund, verloop zoals NBS 500', () => {
    expect((N.hdisNaOH(0) * N.MW_NAOH) / 1000).toBeCloseTo(-44.4, 1);
    const [, nbs0] = ref.nbsHdis[0];
    for (const [w, v] of ref.nbsHdis) expect(Math.abs(N.hdisNaOH(w) - N.hdisNaOH(0) + (v - nbs0))).toBeLessThan(12);
    // verdunnen van 50 % naar 25 % geeft warmte vrij, van 25 % naar 5 % nog een beetje
    expect(N.dilutionHeat(0.5, 0.25)).toBeGreaterThan(100);
    expect(N.dilutionHeat(0.25, 0.05)).toBeGreaterThan(0);
  });
});

describe('naoh – mengen, dampdruk, kookpunt, viscositeit', () => {
  it('mengen behoudt massa, NaOH en enthalpie; verdunnen warmt op', () => {
    const a = { m: 1, w: 0.5, t: 25 }, b = { m: 1, w: 0, t: 25 };
    const r = N.mixNaOH([a, b]);
    expect(r.m).toBe(2);
    expect(r.w).toBeCloseTo(0.25, 12);
    expect(r.m * N.hNaOH(r.w, r.t)).toBeCloseTo(N.hNaOH(0.5, 25) + N.hNaOH(0, 25), 6);
    expect(r.t - 25).toBeGreaterThan(10);
    expect(r.t - 25).toBeLessThan(35);
    // water met water: de cp-gewogen temperatuur
    expect(N.mixNaOH([{ m: 1, w: 0, t: 20 }, { m: 1, w: 0, t: 60 }]).t).toBeCloseTo(40, 6);
  });

  it('wateractiviteit: Pitzer verdund, Solvay geconcentreerd, zonder sprong ertussen', () => {
    expect(N.phiPitzerNaOH(1, 25)).toBeCloseTo(0.94, 1); // Robinson & Stokes: 0,937
    let prev = N.awNaOH(N.wFromMolality(3.9), 60);
    for (let m = 3.95; m <= 6.1; m += 0.05) {
      const aw = N.awNaOH(N.wFromMolality(m), 60);
      expect(aw).toBeLessThan(prev);
      expect(prev - aw).toBeLessThan(0.006);
      prev = aw;
    }
    expect(N.awNaOH(0, 50)).toBe(1);
  });

  it('kookpunt bij 1 atm volgt Gmelin tot 50 % binnen 3,5 K; 10 % loog ongeveer 3 K kookpuntsverhoging', () => {
    for (const [w, tb] of ref.gmelinTb) if (w <= 0.5) expect(Math.abs(N.tbNaOH(1.01325, w) - tb)).toBeLessThan(3.5);
    const bpe = N.bpeNaOH(0.1);
    expect(bpe).toBeGreaterThan(2.5);
    expect(bpe).toBeLessThan(3.6);
  });

  it('viscositeit volgt de Solvay-tabel en daalt met de temperatuur', () => {
    expect(rel(N.muNaOH(0.3, 60), 3.28)).toBeLessThan(0.05);
    expect(rel(N.muNaOH(0.5, 20), 120)).toBeLessThan(0.05);
    expect(rel(N.muNaOH(0.1, 80), 0.55)).toBeLessThan(0.05);
    expect(N.muNaOH(0.25, 40)).toBeGreaterThan(N.muNaOH(0.25, 60));
    expect(N.muNaOH(0.3, 50)).toBeGreaterThan(N.muNaOH(0.2, 50));
  });
});

describe('brine – gemengde zouten', () => {
  it('NaOH alleen volgt de ICT-tabel (10…80 °C, ≤ 40 %)', () => {
    for (const [w, t, v] of ref.rho) {
      if (t < 10 || t > 80 || w > 0.4 || (w === 0.38 && t === 20)) continue;
      expect(rel(rhoBrine(t, { NaOH: w * 1000 }), v)).toBeLessThan(0.003);
    }
  });
  it('NaCl, Na2SO4, Na2CO3 bij 20 °C (handboekwaarden)', () => {
    expect(rel(rhoBrine(20, { NaCl: 260 }), 1197.2)).toBeLessThan(0.003);
    expect(rel(rhoBrine(20, { Na2SO4: 100 }), 1091.5)).toBeLessThan(0.003);
    expect(rel(rhoBrine(20, { Na2CO3: 100 }), 1102.9)).toBeLessThan(0.003);
    expect(rhoBrine(20, {})).toBeCloseTo(998.2, 0);
  });
  it('wateractiviteit verzadigde pekel ≈ 0,75–0,77', () => {
    expect(awNaCl(0.264)).toBeGreaterThan(0.74);
    expect(awNaCl(0.264)).toBeLessThan(0.78);
  });
});
