/**
 * boiler/heatTransfer.ts en thermo/gasTransport.ts. Toetsing aan:
 *  - een Python-port van de Worley-VBA FDBRALFAc / FDBRALFAi (tests/fixtures/fdbr-vba-ref.json)
 *  - de tussenresultaten van de bladen "arook" en "a oververh stoom" (507.MAST Heat_transfer_coeff)
 *  - de add-in-waarden η, λ van rookgas uit de ECO- en oververhittersheets
 *  - fysische consistentie (energiebalans, grenzen van ε-NTU, weerstanden in serie)
 */
import { describe, expect, it } from 'vitest';
import * as H from '../src/model/process/boiler/heatTransfer';
import { composition, gasProps, type GasProps } from '../src/model/process/thermo/gasTransport';
import ref from './fixtures/fdbr-vba-ref.json';

const rel = (a: number, b: number): number => Math.abs(a / b - 1);
const gas = (eta: number, lambda: number, cp: number, t = 500): GasProps => ({ t, rho: 1, cp, eta, lambda, nu: eta, pr: (cp * 1000 * eta) / lambda, mw: 29 });

describe('FDBR: convectie dwars op een buizenbundel', () => {
  for (const c of ref.cross) {
    it(`gelijk aan de Worley-VBA FDBRALFAc (d = ${c.De} mm, ${c.verz === 2 ? 'versetzt' : 'fluchtend'})`, () => {
      const bank: H.TubeBank = {
        dOut: c.De / 1000, wall: 0.004, sl: c.tl / 1000, sq: c.tb / 1000, arrangement: c.verz === 2 ? 'staggered' : 'inline',
        rows: 10, tubesPerRow: 10, length: c.H / 1000, ductArea: (c.B / 1000) * (c.H / 1000), parallelPaths: 10,
      };
      const r = H.crossflowFDBR(bank, c.DM, gas(c.eta, c.lam, c.cp));
      expect(rel(r.re, c.Re)).toBeLessThan(1e-8);
      expect(rel(r.fA, c.F)).toBeLessThan(1e-8);
      expect(rel(r.alpha, c.alpha)).toBeLessThan(1e-8);
    });
  }
  it('schikkingsfactor en Nu* zoals het blad "arook" (FDBR Handbuch, 38 mm, 75/100 mm, fluchtend)', () => {
    const f = H.fdbrBankFactors({ dOut: 0.038, sq: 0.075, sl: 0.1, arrangement: 'inline' });
    expect(f.psi).toBeCloseTo(0.8487846736072113, 12);
    expect(f.f1).toBeCloseTo(2.1329727856615053, 12);
    expect(f.fe).toBeCloseTo(1.701684417701823, 12);
    expect(f.fe * H.nuFdbrTube(3200.104093395818, 0.7518297240352095)).toBeCloseTo(63.90086840060828, 9);
    expect(f.warnings).toEqual([]);
  });
  it('waarschuwt buiten het geldigheidsgebied zonder te stoppen', () => {
    const f = H.fdbrBankFactors({ dOut: 0.0337, sq: 0.091, sl: 0.091, arrangement: 'inline' }); // ECO-sheet: f1 = 3,07
    expect(f.f1).toBeCloseTo(3.06779491634391, 10);
    expect(f.fe).toBeCloseTo(1.46233186286183, 10);
    expect(f.warnings.some((w) => w.includes('f1'))).toBe(true);
  });
  it('versetzte bundel met f1 < 3,04: fe* minstens 1,58', () => {
    expect(H.fdbrBankFactors({ dOut: 0.05, sq: 0.12, sl: 0.11, arrangement: 'staggered' }).fe).toBe(1.58);
  });
});

describe('VDI-Wärmeatlas: convectie dwars op een buizenbundel', () => {
  it('ψ, fA en Nu_l,0 zoals het blad "arook" (VDI)', () => {
    const f = H.vdiBankFactors({ dOut: 0.038, sq: 0.075, sl: 0.1, arrangement: 'inline' });
    expect(f.psi).toBeCloseTo(0.6020649305452929, 12);
    expect(f.fA).toBeCloseTo(1.3745038806071515, 12);
    expect(H.nuVdiTube(5315.214241921497, 0.7518297240352095)).toBeCloseTo(54.960053863722756, 9);
  });
  it('versetzt: fA = 1 + 2/(3b); rijencorrectie verlaagt α bij weinig rijen', () => {
    expect(H.vdiBankFactors({ dOut: 0.0445, sq: 0.1, sl: 0.089, arrangement: 'staggered' }).fA).toBeCloseTo(1 + 2 / (3 * 2), 12);
    const b: H.TubeBank = { dOut: 0.0381, wall: 0.0036, sq: 0.09, sl: 0.08, arrangement: 'staggered', rows: 20, tubesPerRow: 30, length: 4, parallelPaths: 30 };
    const g = gasProps(composition({ N2: 0.72, CO2: 0.1, H2O: 0.15, O2: 0.03 }), 500);
    expect(H.crossflowVDI({ ...b, rows: 3 }, 25, g).alpha).toBeLessThan(H.crossflowVDI(b, 25, g).alpha);
  });
  it('FDBR en VDI liggen voor gangbare ketelbundels binnen 20 % van elkaar', () => {
    const g = gasProps(composition({ N2: 0.7, CO2: 0.09, H2O: 0.15, O2: 0.06 }), 600);
    for (const arrangement of ['inline', 'staggered'] as const) {
      const b: H.TubeBank = { dOut: 0.0381, wall: 0.0036, sq: 0.09, sl: 0.08, arrangement, rows: 20, tubesPerRow: 30, length: 4, parallelPaths: 30 };
      for (const m of [5, 25, 60]) expect(rel(H.crossflowFDBR(b, m, g).alpha, H.crossflowVDI(b, m, g).alpha)).toBeLessThan(0.2);
    }
  });
});

describe('binnenzijde', () => {
  it('Hausen (FDBR Handbuch) zoals het blad "a oververh stoom"', () => {
    expect(H.nuHausen(63527.07303373389, 1.244753291492292)).toBeCloseTo(155.01249503409667, 9);
  });
  for (const c of ref.inside) {
    it(`gelijk aan de Worley-VBA FDBRALFAi (d = ${c.De} mm)`, () => {
      const di = (c.De - 2 * c.e) / 1000;
      const m = c.DM / c.PP;
      const re = (4 * m) / (Math.PI * di * c.VIS);
      const pr = (c.cp * c.VIS * 1000) / c.k;
      // de VBA gebruikte De/L in de inloopterm
      expect(rel((H.nuHausen(re, pr, c.De / c.L, c.VIS / c.VISW) * c.k) / di, c.alpha)).toBeLessThan(1e-9);
    });
  }
  it('Hausen (FDBR) is conservatief t.o.v. Gnielinski (VDI): 0,65…1,0 maal, het meest bij hoge Re en Pr', () => {
    for (const re of [2e4, 1e5, 5e5]) for (const pr of [0.9, 1.5, 5]) {
      const r = H.nuHausen(re, pr) / H.nuGnielinski(re, pr);
      expect(r).toBeGreaterThan(0.65);
      expect(r).toBeLessThan(1);
    }
  });
  it('continu over laminair → overgang → turbulent (geen sprong bij lage last)', () => {
    const f: H.FluidProps = { rho: 900, cp: 4.4, eta: 1.6e-4, lambda: 0.67 };
    const di = 0.03;
    const mAt = (re: number): number => (re * Math.PI * di * f.eta) / 4;
    for (const re of [2300, 1e4]) {
      const a = H.insideSinglePhase(mAt(re * 0.9999), di, 50, f).alpha;
      const b = H.insideSinglePhase(mAt(re * 1.0001), di, 50, f).alpha;
      expect(rel(a, b)).toBeLessThan(0.01);
    }
    expect(H.insideSinglePhase(mAt(500), di, 50, f).regime).toBe('laminar');
    expect(H.insideSinglePhase(mAt(5000), di, 50, f).regime).toBe('transition');
  });
  it('water/stoom met eigenschappen uit water.ts: eco > oververhitter, koken het hoogst', () => {
    const di = 0.0309;
    const eco = H.insideWater(40, 180, 0.4, di, 60).alpha;
    const sh = H.insideWater(40, 350, 0.4, di, 60).alpha;
    const boil = H.insideWater(40, 250.35, 1, di, 60, { boiling: true, q: 30000 }).alpha;
    expect(eco).toBeGreaterThan(2000);
    expect(sh).toBeGreaterThan(500);
    expect(sh).toBeLessThan(eco);
    expect(boil).toBeGreaterThan(eco);
  });
  it('bellenkoken (Gorenflo) neemt toe met druk en warmtestroomdichtheid', () => {
    expect(H.alphaBoiling(40, 50000)).toBeGreaterThan(H.alphaBoiling(10, 50000));
    expect(H.alphaBoiling(40, 80000)).toBeGreaterThan(H.alphaBoiling(40, 20000));
    expect(H.alphaBoiling(1.0, 20000)).toBeCloseTo(5600 * (1.73 * (1 / 220.64) ** 0.27 + (6.1 + 0.68 / (1 - 1 / 220.64)) * (1 / 220.64) ** 2), 6);
  });
});

describe('gasstraling en straallengte', () => {
  it('straallengte van een bundel en van een lege trek', () => {
    const X = (4 * 0.079 * 0.091) / (Math.PI * 0.0461) - 0.0461;
    expect(H.beamBundle({ dOut: 0.0461, sq: 0.091, sl: 0.079, length: 1e9 })).toBeCloseTo(0.85 * X, 9);
    expect(H.beamBox(2, 2, 2)).toBeCloseTo(0.85 * (2 / 3) * 2, 12); // kubus: 4V/A = 2a/3
  });
  it('stralingscoëfficiënt binnen 5 % van de Worley-VBA FDBRALFAs (1500 °C, wand 200 °C)', () => {
    const S = H.beamBundle({ dOut: 0.0461, sq: 0.091, sl: 0.079, length: 5.1 });
    expect(rel(H.alphaRadiation(0.0519, 0.0486, 1500, 200, S, 0.8316, 1), 10.688378885115734)).toBeLessThan(0.05);
  });
  it('geen straling bij gelijke temperatuur of zonder straallengte; meer bij heter gas', () => {
    expect(H.alphaRadiation(0.1, 0.15, 400, 400, 0.2)).toBe(0);
    expect(H.alphaRadiation(0.1, 0.15, 800, 250, 0)).toBe(0);
    expect(H.alphaRadiation(0.1, 0.15, 900, 250, 0.2)).toBeGreaterThan(H.alphaRadiation(0.1, 0.15, 500, 250, 0.2));
  });
});

describe('rookgaseigenschappen (gasTransport.ts)', () => {
  const cases = [
    { t: 801, x: { N2: 0.6435, O2: 0.0172, CO2: 0.2771, H2O: 0.0622 }, eta: 4.178788609612019e-5, lam: 0.06981978758593263 },
    { t: 198.25666226765222, x: { N2: 0.633, O2: 0.087, CO2: 0.071, H2O: 0.208, SO2: 0.001 }, eta: 2.3302333251294027e-5, lam: 0.03652509067779931 },
    { t: 885, x: { N2: 0.718, O2: 0.01, CO2: 0.092, H2O: 0.18 }, eta: 43.57472610749444e-6, lam: 0.07809004824854508 },
  ];
  for (const c of cases) {
    it(`η en λ binnen 4 % van de add-in-waarden in de sheets (${Math.round(c.t)} °C)`, () => {
      const g = gasProps(composition(c.x), c.t);
      expect(rel(g.eta, c.eta)).toBeLessThan(0.04);
      expect(rel(g.lambda, c.lam)).toBeLessThan(0.04);
      expect(g.pr).toBeGreaterThan(0.65);
      expect(g.pr).toBeLessThan(0.85);
    });
  }
  it('molstromen en molfracties geven hetzelfde; roet telt niet mee', () => {
    const a = gasProps(composition({ N2: 0.7, CO2: 0.1, H2O: 0.2 }), 400);
    const b = gasProps(composition({ N2: 7, CO2: 1, H2O: 2, C: 3 }), 400);
    expect(b.eta).toBeCloseTo(a.eta, 15);
    expect(b.lambda).toBeCloseTo(a.lambda, 15);
    expect(() => gasProps(composition({}), 400)).toThrow(RangeError);
  });
});

describe('k-waarde en warmtewisselaar', () => {
  it('weerstanden in serie; dunne wand zonder vervuiling → 1/k = 1/αu + 1/αi', () => {
    const k = H.overallU({ alphaOut: 60, alphaIn: 5000, dOut: 1, dIn: 1 - 1e-9, kWall: 1e9 });
    expect(k).toBeCloseTo(1 / (1 / 60 + 1 / 5000), 6);
    const dirty = H.overallU({ alphaOut: 60, alphaIn: 5000, dOut: 0.0381, dIn: 0.0309, foulOut: 0.003, foulIn: 0.0002 });
    expect(dirty).toBeLessThan(k);
    const tw = H.wallTemperature(600, 250, { alphaOut: 60, alphaIn: 5000, dOut: 0.0381, dIn: 0.0309 });
    expect(tw).toBeGreaterThan(250);
    expect(tw).toBeLessThan(270);
  });
  it('ε-NTU: bekende grensgevallen', () => {
    expect(H.effectiveness(2, 0)).toBeCloseTo(1 - Math.exp(-2), 12);
    expect(H.effectiveness(2, 1, 'counter')).toBeCloseTo(2 / 3, 12);
    expect(H.effectiveness(2, 1, 'parallel')).toBeCloseTo((1 - Math.exp(-4)) / 2, 12);
    for (const ntu of [0.5, 1, 3]) {
      const c = H.effectiveness(ntu, 0.6, 'counter');
      expect(c).toBeGreaterThan(H.effectiveness(ntu, 0.6, 'crossUnmixed'));
      expect(H.effectiveness(ntu, 0.6, 'crossUnmixed')).toBeGreaterThan(H.effectiveness(ntu, 0.6, 'parallel'));
    }
  });
  it('ε-NTU: energiebalans sluit en LMTD-methode geeft dezelfde warmte', () => {
    const r = H.exchange(20, 30, 450, 45, 150, 'counter');
    expect(30 * (450 - r.tHotOut)).toBeCloseTo(45 * (r.tColdOut - 150), 9);
    expect(r.Q).toBeCloseTo(20 * H.lmtd(450 - r.tColdOut, r.tHotOut - 150), 6);
    const ev = H.exchange(20, 30, 650, Infinity, 250);
    expect(ev.tColdOut).toBe(250);
    expect(ev.tHotOut).toBeCloseTo(250 + 400 * Math.exp(-20 / 30), 9);
    expect(H.exchange(20, 30, 200, 45, 250).Q).toBe(0);
  });
  it('bankDuty: gangbare ketelbundel geeft k ≈ 40…90 W/(m²·K), FDBR iets onder VDI', () => {
    const g = gasProps(composition({ N2: 0.7, O2: 0.06, CO2: 0.09, H2O: 0.15 }), 650);
    const bank: H.TubeBank = { dOut: 0.0381, wall: 0.0036, sq: 0.09, sl: 0.08, arrangement: 'inline', rows: 20, tubesPerRow: 30, length: 4, parallelPaths: 30 };
    const base = { mGas: 25, gas: g, xCO2: 0.09, xH2O: 0.15, pWater: 40, tWater: 250.35, mWater: 60, boiling: true, foulOut: 0.002 };
    const f = H.bankDuty(bank, base);
    const v = H.bankDuty(bank, { ...base, method: 'VDI' });
    expect(f.k).toBeGreaterThan(40);
    expect(f.k).toBeLessThan(90);
    expect(f.k).toBeLessThan(v.k);
    expect(f.alphaRad).toBeGreaterThan(0);
    expect(f.tWall).toBeGreaterThan(250.35);
    expect(f.kA).toBeCloseTo((f.k * H.areaOut(bank)) / 1000, 12);
  });
});
