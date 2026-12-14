/**
 * water.ts – IAPWS-IF97. Toetsing aan:
 *  1. de officiële verificatietabellen van IF97 (tabellen 5, 15, 33, 35, 36, 42 van de release)
 *  2. een raster van 589 toestanden en 19 verzadigingsdrukken uit het Python-pakket iapws (tests/fixtures/if97-ref.json)
 *  3. een onafhankelijke port van de Bertsch-transportfuncties (tests/fixtures/water-transport-ref.json)
 *  4. consistentie van de omkeer- en procesfuncties
 */
import { describe, expect, it } from 'vitest';
import * as W from '../src/model/process/thermo/water';
import ref from './fixtures/if97-ref.json';
import tref from './fixtures/water-transport-ref.json';

const rel = (a: number, b: number): number => Math.abs(a / b - 1);
const bar = (MPa: number): number => MPa * 10;
const degC = (K: number): number => K - 273.15;

describe('IF97 verificatietabellen', () => {
  // [T K, p MPa, v, h, s, cp, w]
  const table: [string, number, number, number, number, number, number, number][] = [
    ['gebied 1', 300, 3, 0.100215168e-2, 0.115331273e3, 0.392294792, 0.417301218e1, 0.150773921e4],
    ['gebied 1', 300, 80, 0.971180894e-3, 0.184142828e3, 0.368563852, 0.401008987e1, 0.163469054e4],
    ['gebied 1', 500, 3, 0.1202418e-2, 0.975542239e3, 0.258041912e1, 0.465580682e1, 0.124071337e4],
    ['gebied 2', 300, 0.0035, 0.394913866e2, 0.254991145e4, 0.852238967e1, 0.191300162e1, 0.427920172e3],
    ['gebied 2', 700, 0.0035, 0.923015898e2, 0.333568375e4, 0.101749996e2, 0.208141274e1, 0.644289068e3],
    ['gebied 2', 700, 30, 0.542946619e-2, 0.263149474e4, 0.517540298e1, 0.103505092e2, 0.480386523e3],
    ['gebied 5', 1500, 0.5, 0.138455090e1, 0.521976855e4, 0.965408875e1, 0.261609445e1, 0.917068690e3],
    ['gebied 5', 1500, 30, 0.230761299e-1, 0.516723514e4, 0.772970133e1, 0.272724317e1, 0.928548002e3],
    ['gebied 5', 2000, 30, 0.311385219e-1, 0.657122604e4, 0.853640523e1, 0.288569882e1, 0.106736948e4],
  ];
  for (const [name, T, p, v, h, s, cp, w] of table) {
    it(`${name}: T = ${T} K, p = ${p} MPa`, () => {
      const st = W.state(bar(p), degC(T));
      expect(st.region).toBe(Number(name.slice(-1)));
      expect(rel(st.v, v)).toBeLessThan(1e-8);
      expect(rel(st.h, h)).toBeLessThan(1e-8);
      expect(rel(st.s, s)).toBeLessThan(1e-8);
      expect(rel(st.cp, cp)).toBeLessThan(1e-8);
      expect(rel(st.w, w)).toBeLessThan(1e-8);
    });
  }
  // gebied 3: de tabel geeft (ρ, T) → p; wij rekenen terug van (p, T) naar ρ
  const t33: [number, number, number, number, number, number, number][] = [
    [500, 650, 0.255837018e2, 0.186343019e4, 0.405427273e1, 0.138935717e2, 0.502005554e3],
    [200, 650, 0.222930643e2, 0.237512401e4, 0.485438792e1, 0.446579342e2, 0.383444594e3],
    [500, 750, 0.783095639e2, 0.225868845e4, 0.446971906e1, 0.634165359e1, 0.760696041e3],
  ];
  for (const [rho, T, p, h, s, cp, w] of t33) {
    it(`gebied 3: ρ = ${rho} kg/m³, T = ${T} K`, () => {
      const st = W.state(bar(p), degC(T));
      expect(st.region).toBe(3);
      expect(rel(st.rho, rho)).toBeLessThan(1e-7);
      expect(rel(st.h, h)).toBeLessThan(1e-7);
      expect(rel(st.s, s)).toBeLessThan(1e-7);
      expect(rel(st.cp, cp)).toBeLessThan(1e-6);
      expect(rel(st.w, w)).toBeLessThan(1e-7);
    });
  }
  it('gebied 4: verzadigingsdruk en -temperatuur (tabellen 35 en 36)', () => {
    expect(rel(W.ps(degC(300)), bar(0.353658941e-2))).toBeLessThan(1e-8);
    expect(rel(W.ps(degC(500)), bar(0.263889776e1))).toBeLessThan(1e-8);
    expect(rel(W.ps(degC(600)), bar(0.123443146e2))).toBeLessThan(1e-8);
    expect(Math.abs(W.ts(bar(0.1)) - degC(0.372755919e3))).toBeLessThan(1e-6);
    expect(Math.abs(W.ts(bar(1)) - degC(0.453035632e3))).toBeLessThan(1e-6);
    expect(Math.abs(W.ts(bar(10)) - degC(0.584149488e3))).toBeLessThan(1e-6);
  });
});

describe('IF97 tegen iapws (raster over alle gebieden)', () => {
  it(`${ref.pt.length} toestanden: v, h, s, u, cp, cv, w en gebied`, () => {
    let worst = 0;
    for (const r of ref.pt) {
      const st = W.state(bar(r.P), degC(r.T));
      expect(st.region).toBe(r.region);
      for (const k of ['v', 'h', 's', 'u', 'cp', 'cv', 'w'] as const) worst = Math.max(worst, rel(st[k], r[k]));
    }
    expect(worst).toBeLessThan(1e-9);
  });
  it(`${ref.sat.length} verzadigingsdrukken, ook in gebied 3 (> 165 bar)`, () => {
    for (const r of ref.sat) {
      const p = bar(r.P);
      expect(Math.abs(W.ts(p) - degC(r.Ts))).toBeLessThan(1e-8);
      const l = W.satLiquid(p), g = W.satVapour(p);
      expect(rel(l.h, r.hl)).toBeLessThan(1e-9);
      expect(rel(g.h, r.hg)).toBeLessThan(1e-9);
      expect(rel(l.v, r.vl)).toBeLessThan(1e-9);
      expect(rel(g.v, r.vg)).toBeLessThan(1e-9);
      expect(rel(l.s, r.sl)).toBeLessThan(1e-9);
      expect(rel(g.s, r.sg)).toBeLessThan(1e-9);
      expect(rel(W.deltaHv(p), r.hg - r.hl)).toBeLessThan(1e-9);
    }
  });
});

describe('transporteigenschappen (IAPS 1985 zoals Bertsch)', () => {
  it('η en λ gelijk aan een onafhankelijke port van de Bertsch-functies', () => {
    for (const r of tref) {
      const p = bar(r.P), t = degC(r.T);
      expect(rel(W.eta(p, t), r.eta)).toBeLessThan(1e-9);
      // de referentie rekent (∂p/∂T)_ρ en (∂ρ/∂p)_T numeriek, water.ts analytisch
      expect(rel(W.lambda(p, t), r.lam)).toBeLessThan(1e-6);
    }
  });
  it('bekende tabelwaarden', () => {
    expect(W.eta(1, 20)).toBeCloseTo(1.0016e-3, 6);
    expect(W.lambda(1, 20)).toBeCloseTo(0.5985, 3);
    expect(W.sigma(100)).toBeCloseTo(0.05891, 5);
    expect(W.sigma(373.946)).toBe(0);
  });
});

describe('afgeleide grootheden en tweefasegebied', () => {
  it('κ, β, χ consistent met de definities (numeriek gecontroleerd)', () => {
    for (const [p, t] of [[40, 200], [40, 400], [250, 380], [1, 600]]) {
      const st = W.state(p, t);
      const dT = 1e-3, dp = 1e-4 * p;
      const beta = (W.v(p, t + dT) - W.v(p, t - dT)) / (2 * dT) / st.v;
      const chi = -(W.v(p + dp, t) - W.v(p - dp, t)) / (2 * dp) / st.v;
      expect(rel(st.beta, beta)).toBeLessThan(1e-5);
      expect(rel(st.chi, chi)).toBeLessThan(1e-5);
      expect(rel(st.kappa, (st.w * st.w) / (p * 1e5 * st.v))).toBeLessThan(1e-12);
    }
  });
  it('natte stoom: h_nass, h_nass_ts, x_nass en mengwaarden', () => {
    const p = 40;
    const l = W.satLiquid(p), g = W.satVapour(p);
    expect(W.hWet(p, 0)).toBeCloseTo(l.h, 10);
    expect(W.hWet(p, 1)).toBeCloseTo(g.h, 10);
    expect(W.xWet(p, W.hWet(p, 0.37))).toBeCloseTo(0.37, 12);
    expect(W.hWetTs(W.ts(p), 0.5)).toBeCloseTo(W.hWet(p, 0.5), 8);
    const m = W.wet(p, 0.2);
    expect(m.v).toBeCloseTo(l.v + 0.2 * (g.v - l.v), 12);
    expect(m.t).toBeCloseTo(W.ts(p), 10);
  });
});

describe('omkeer- en procesfuncties', () => {
  it('tPH en tPS keren h(p,t) en s(p,t) om in alle eenfasegebieden', () => {
    for (const [p, t] of [[1, 20], [1, 99], [1, 101], [40, 150], [40, 250.2], [40, 251], [40, 500], [180, 340], [180, 360], [250, 380], [300, 600], [500, 1500], [0.05, 10]]) {
      const r = W.tPH(p, W.h(p, t));
      expect(r.x).toBeNull();
      expect(r.t).toBeCloseTo(t, 6);
      expect(W.tPS(p, W.s(p, t)).t).toBeCloseTo(t, 6);
    }
  });
  it('tPH in het tweefasegebied geeft t = ts en het dampgehalte', () => {
    for (const p of [0.1, 1, 40, 120, 200]) {
      const r = W.tPH(p, W.hWet(p, 0.25));
      expect(r.x).toBeCloseTo(0.25, 9);
      expect(r.t).toBeCloseTo(W.ts(p), 9);
    }
  });
  it('hPS / sPH zijn elkaars inverse, ook nat', () => {
    expect(W.hPS(40, W.sPH(40, 2000))).toBeCloseTo(2000, 6);
    expect(W.hPS(40, W.sPH(40, 3200))).toBeCloseTo(3200, 6);
  });
  it('isentrope expansie oververhitte stoom 40 bar/400 °C → 0,1 bar eindigt nat, entropie behouden', () => {
    const r = W.tIsentropic(40, 400, 0.1);
    expect(r.x).not.toBeNull();
    expect(r.x!).toBeGreaterThan(0.75);
    expect(r.x!).toBeLessThan(0.85);
    expect(W.wet(0.1, r.x!).s).toBeCloseTo(W.s(40, 400), 8);
  });
  it('expansie met rendement: hogere eindenthalpie dan isentroop; compressie met η = 1 is isentroop', () => {
    const is = W.tIsentropic(40, 400, 5), pr = W.tProcess(40, 400, 5, 0.85);
    expect(pr.t).toBeGreaterThan(is.t);
    const c = W.tProcess(1, 120, 5, 1);
    expect(c.t).toBeCloseTo(W.tIsentropic(1, 120, 5).t, 6);
    expect(W.tProcessH(40, W.h(40, 400), 5, 0.85).t).toBeCloseTo(pr.t, 6);
  });
  it('statePH geeft samenhangende toestanden', () => {
    const a = W.statePH(40, W.h(40, 450));
    expect(a.x).toBeNull();
    expect(a.t).toBeCloseTo(450, 6);
    expect(a.rho).toBeCloseTo(W.rho(40, 450), 8);
    const b = W.statePH(40, W.hWet(40, 0.5));
    expect(b.x).toBeCloseTo(0.5, 9);
  });
});

describe('geldigheidsgebied', () => {
  it('buiten IF97 een RangeError in plaats van een foutieve waarde', () => {
    expect(() => W.state(1, -5)).toThrow(W.WaterRangeError);
    expect(() => W.state(1100, 300)).toThrow(RangeError);
    expect(() => W.state(600, 1500)).toThrow(RangeError);
    expect(() => W.ts(230)).toThrow(RangeError);
    expect(() => W.ps(380)).toThrow(RangeError);
    expect(() => W.hWet(40, 1.2)).toThrow(RangeError);
    expect(() => W.eta(10, 900)).toThrow(RangeError);
  });
  it('gebiedsbepaling volgt de grenzen van IF97', () => {
    expect(W.region(1, 20)).toBe(1);
    expect(W.region(1, 200)).toBe(2);
    expect(W.region(200, 360)).toBe(3);
    expect(W.region(200, 600)).toBe(2);
    expect(W.region(50, 900)).toBe(5);
    // exact op de verzadigingslijn: vloeistof
    expect(W.region(W.ps(250), 250)).toBe(1);
  });
});
