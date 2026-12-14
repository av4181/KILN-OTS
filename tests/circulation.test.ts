/**
 * boiler/circulation.ts (Gericke, Denaeyer, sheet 504.MAST 4807NAT) en boiler/unbalance.ts (Trans_Unbalance_Vert_Boiler).
 */
import { describe, expect, it } from 'vitest';
import * as C from '../src/model/process/boiler/circulation';
import * as U from '../src/model/process/boiler/unbalance';
import * as W from '../src/model/process/thermo/water';
import ref from './fixtures/unbalance-ref.json';

const rel = (a: number, b: number): number => Math.abs(a / b - 1);

// geometrie van blad 4807NAT (504.MAST Natural_Circulation_calculation.xls): 37 bar, 3210 kW, hoogte 6 m
const DOWN: C.PipeSegment[] = [{ name: 'valpijp', dOut: 0.1683, wall: 0.02, n: 2, length: 15, height: -6, zetaIn: 0.5, zetaOut: 4, zetaBend: 1.5 }];
const RISER: C.PipeSegment[] = [
  { name: 'voeding', dOut: 0.051, wall: 0.0036, n: 176, length: 1, height: 0.1, zetaIn: 0.5 },
  { name: 'verdamper', dOut: 0.051, wall: 0.0036, n: 176, length: 0.1, height: 5.9, zetaIn: 0.5, zetaOut: 1, heat: 3210 },
  { name: 'overstroom 1', dOut: 0.057, wall: 0.0045, n: 102, length: 2.5, height: 0, zetaOut: 1 },
  { name: 'overstroom 2', dOut: 0.0889, wall: 0.005, n: 30, length: 3, height: 0 },
];
const SHEET = { friction: 'hopf', density: 'arithmetic' } as const;
const withHeat = (f: number): C.PipeSegment[] => RISER.map((s) => (s.heat ? { ...s, heat: s.heat * f } : s));

describe('natuurlijke circulatie: blad 4807NAT', () => {
  it('stuwkracht 151,06 mbar en wrijving 147,60 mbar bij U = 23 (methode van de sheet)', () => {
    const sat = C.saturation(37);
    const m = 42.523364811967994;
    const d = C.pathDp(DOWN, m, sat.hL, sat, SHEET);
    const r = C.pathDp(RISER, m, sat.hL, sat, SHEET);
    expect(rel((-d.dpStatic - r.dpStatic) / 100, 151.05757075087465)).toBeLessThan(0.002);
    expect(rel((d.dpFriction + r.dpFriction) / 100, 147.59877270758403)).toBeLessThan(0.01);
    expect(r.xOut).toBeCloseTo(1 / 23, 3);
  });
  it('de solver vindt het evenwicht dat in de sheet met de hand werd gezocht (U ≈ 23)', () => {
    const s = C.solveCirculation({ downcomer: DOWN, circuits: [{ name: 'r', segments: RISER }] }, { p: 37 }, SHEET);
    expect(Math.abs(s.residual)).toBeLessThan(1e-3);
    expect(s.U).toBeGreaterThan(22.5);
    expect(s.U).toBeLessThan(24);
    expect(s.circuits[0].stable).toBe(true);
    expect(s.circuits[0].voidOut).toBeCloseTo(0.66, 1); // sheet: 66 % volume stoom
  });
  it('Gericke-methode (Colebrook in de valpijp, exacte homogene dichtheid) geeft meer omloop', () => {
    const sys = { downcomer: DOWN, circuits: [{ name: 'r', segments: RISER }] };
    expect(C.solveCirculation(sys, { p: 37 }).U).toBeGreaterThan(C.solveCirculation(sys, { p: 37 }, SHEET).U);
  });
});

describe('natuurlijke circulatie: gedrag', () => {
  const sys = (f: number, extra: Partial<C.CirculationSystem> = {}): C.CirculationSystem => ({ downcomer: DOWN, circuits: [{ name: 'r', segments: withHeat(f) }], ...extra });
  it('circulatiegetal stijgt bij dalende last (zoals de Al Nouran-resultaten: 20 → 23 → 28 → 33)', () => {
    const u = [1.2, 1, 0.75, 0.6].map((f) => C.solveCirculation(sys(f), { p: 37, hFeed: 500 }).U);
    for (let k = 1; k < u.length; k++) expect(u[k]).toBeGreaterThan(u[k - 1]);
  });
  it('energiebalans trommel: dampproductie = Q/(r + h\' − h_vw), onderkoeling in de valpijp', () => {
    const sat = C.saturation(37);
    const s = C.solveCirculation(sys(1), { p: 37, hFeed: 500 });
    expect(s.steam).toBeCloseTo(3210 / (sat.r + sat.hL - 500), 9);
    expect(s.hDown).toBeCloseTo(C.mixEnthalpy(sat.hL, 500, s.U), 6); // Denaeyer gl. 3
    expect(s.subcooling).toBeGreaterThan(0);
    // verdamping begint pas na een stuk voorverwarming (Denaeyer gl. 6)
    const seg = s.circuits[0].path.segments[1];
    expect(seg.boilingStart).toBeGreaterThan(0);
    // voorverwarmingslengte L_V/L = ṁ(h' − h₁)/Q, verdampingslengte L_D/L = 1 − L_V/L (Denaeyer gl. 6/7)
    expect(seg.boilingStart).toBeCloseTo((s.m * (sat.hL - s.hDown)) / 3210, 6);
  });
  it('zonder warmte geen omloop; met een pomp meer omloop', () => {
    expect(C.solveCirculation(sys(0), { p: 37 }).m).toBeLessThan(1e-3);
    const nat = C.solveCirculation(sys(1), { p: 37 });
    const forced = C.solveCirculation(sys(1), { p: 37 }, { pump: (m) => 2.5e5 * (1 - (m / 200) ** 2) });
    expect(forced.m).toBeGreaterThan(1.5 * nat.m);
  });
  it('parallelle circuits: meer beheizing → meer debiet maar lager circulatiegetal (Gericke Bild 13); diafragma smoort', () => {
    const half = (f: number): C.PipeSegment[] => RISER.map((s) => ({ ...s, n: s.n / 2, heat: s.heat ? (s.heat / 2) * f : undefined }));
    const s = C.solveCirculation({ downcomer: DOWN, circuits: [{ name: 'heet', segments: half(1.3) }, { name: 'koud', segments: half(0.7) }] }, { p: 37 });
    const [h, k] = s.circuits;
    expect(h.m).toBeGreaterThan(k.m);
    expect(h.U).toBeLessThan(k.U);
    expect(Math.abs(s.residual)).toBeLessThan(1e-3);
    const o = C.solveCirculation(
      { downcomer: DOWN, circuits: [{ name: 'heet', segments: half(1.3), orifice: { dp: 5000, mRef: h.m } }, { name: 'koud', segments: half(0.7) }] },
      { p: 37 },
    );
    expect(o.circuits[0].m).toBeLessThan(h.m);
  });
  it('warmteprofiel: tegenstroom geeft een kleinere gemiddelde dampinhoud dan gelijkstroom (Gericke Bild 9/10)', () => {
    const sat = C.saturation(30);
    const base: C.PipeSegment = { dOut: 0.0381, wall: 0.0036, n: 1, length: 30, height: 10, heat: 150 };
    const co = C.segmentDp({ ...base, profile: { flow: 'co', ratio: 5 } }, 1, sat.hL, sat);
    const ct = C.segmentDp({ ...base, profile: { flow: 'counter', ratio: 5 } }, 1, sat.hL, sat);
    const un = C.segmentDp(base, 1, sat.hL, sat);
    expect(ct.dpStatic).toBeGreaterThan(un.dpStatic);
    expect(un.dpStatic).toBeGreaterThan(co.dpStatic);
    expect(co.xOut).toBeCloseTo(ct.xOut, 12);
  });
});

describe('Gericke en Denaeyer: losse formules', () => {
  it('minimumsnelheid tegen ontmenging: voorbeeld Bild 14 (105 bar, 50 mm, 60 kW/m² → 0,85 m/s) en sheet 4807NAT', () => {
    expect(C.wMinStratification(105, 60000, 50)).toBeCloseTo(0.85, 2);
    expect(C.wMinStratification(37, 14830, 30)).toBeCloseTo(0.17789680781414555, 12);
  });
  it('drukdalingssnelheid zonder flashing in de valpijp: voorbeeld Bild 16 (64 bar, λ 0,04, 300 mm → ≈ 21 bar/min)', () => {
    const rho = 1 / C.saturation(64).vL;
    expect(rel((C.maxPressureDecayRate(rho, 0.3, 0.04) * 60) / 1e5, 21)).toBeLessThan(0.05);
    expect(C.wDowncomerOptimal(0.3, 0.04)).toBeCloseTo(Math.sqrt((0.3 * 2 * 9.80665) / 0.12), 12);
  });
  it('wrijvingsfactoren: Hopf = 0,01136·d^−0,314 (sheet) en Colebrook ruw', () => {
    expect(C.lambdaHopf(0.0436)).toBeCloseTo(0.01136 * 0.0436 ** -0.314, 4);
    expect(C.lambdaRough(0.05)).toBeCloseTo((1.14 - 2 * Math.log10(0.03 / 50)) ** -2, 12);
  });
  it('smoordiafragma (Denaeyer gl. 20/21) en pompvermogen (gl. 24)', () => {
    const dp = C.orificeDp(1950, 0.5, 0.012, 800);
    expect(C.orificeDiameter(1950, 0.5, dp, 800)).toBeCloseTo(0.012, 12);
    expect(dp).toBeCloseTo(((1950 * 0.25 * 1e4) / (1.2 ** 4 * 800)) * 9.80665, 6);
    // D·U·Δp·v'/(3600·102·η) met D in kg/h en Δp in kg/m²
    expect(C.pumpPower(30, 2.5 * 98066.5, 0.00125, 0.65)).toBeCloseTo((30 * 3600 * 2.5e4 * 0.00125) / (3600 * 102 * 0.65), 2);
  });
});

describe('onbalans: gesloten vormen per collectorschikking (Trans_Unbalance_Vert_Boiler)', () => {
  const cases = ['1E+1S', '1E+1SO', '2E+1SO', '1E+2S', '1E+NT', 'NT+1S', '2E+3S'] as const;
  for (const layout of cases) {
    it(`${layout}: U gelijk aan de sheet`, () => {
      const r = (ref as Record<string, { VHi?: number; VHo?: number; dp: number; I: number; S: number; F: number | null; U: number; Uraw: number }>)[layout];
      const res = U.flowUnbalance({ layout, dp: r.dp, vhIn: r.VHi, vhOut: r.VHo, I: r.I, S: r.S, F: r.F ?? undefined });
      expect(res.raw).toBeCloseTo(r.Uraw, 9);
      expect(res.u).toBeCloseTo(r.U, 9);
    });
  }
  it('I, S, F en snelheidsdruk uit de collectorgeometrie (SI; sheet: w²/9274 psi → 0,08 % verschil)', () => {
    const r = ref['1E+1S'];
    expect(U.stabilityIndex(r.vIn, r.vOut)).toBeCloseTo(r.I, 12);
    expect(U.stabilityFactor(r.vIn, r.vOut)).toBeCloseTo(r.S, 12);
    expect(U.jetFactor(r.hdrOut, r.dOut - 2 * r.wall, r.par)).toBeCloseTo(r.F, 12);
    const m = r.flow_th / 3.6;
    expect(U.velocity(m, r.vIn, r.hdrIn / 1000)).toBeCloseTo(r.wIn, 9);
    expect(rel(U.velocityHead(m, r.vIn, r.hdrIn / 1000), r.VHi)).toBeLessThan(0.001);
    expect(rel(U.velocityHead(m, r.vOut, r.hdrOut / 1000), r.VHo)).toBeLessThan(0.001);
  });
  it('Z-schikking (1E+1SO) is ongunstiger dan U-schikking (1E+1S)', () => {
    expect(ref['1E+1SO'].U).toBeGreaterThan(ref['1E+1S'].U);
  });
});

describe('onbalans: profiel langs de collector en heetste buis', () => {
  for (const [layout, outlet] of [['1E+1S', 'same'], ['1E+1SO', 'opposite']] as const) {
    const r = ref[layout];
    it(`${layout}: debiet per positie gelijk aan de sheet`, () => {
      const d = U.distribution({ outlet, dp: r.dp, vhIn: r.VHi, vhOut: r.VHo, I: r.I, F: r.F, mean: r.flow_th / r.N / r.par / 2, normalize: false });
      d.m.forEach((m, k) => expect(m).toBeCloseTo(r.prof_Q[k], 9));
    });
    it(`${layout}: uittredetemperatuur per positie en DT MAX binnen 0,5 °C (eigenschappen IF97 i.p.v. de add-in)`, () => {
      const x: U.TubeExchange = {
        tGasIn: r.tgIn, tGasOut: r.tgOut, tIn: r.tIn, hIn: W.h(r.pIn, r.tIn), qMean: r.qTube, tOutMean: r.tOut, h: (t) => W.h(r.pOut, t),
      };
      r.prof_Q.forEach((q, k) => expect(Math.abs(U.tubeOutletTemperature(x, q / 3.6) - r.prof_T[k])).toBeLessThan(0.5));
      const e = U.exchangeUnbalance(x, r.flow_th / r.N / r.rows / 3.6, r.U);
      expect(e.mMin * 3.6).toBeCloseTo(r.mMin, 9);
      expect(Math.abs(e.tMax - r.tMax)).toBeLessThan(0.5);
      expect(e.dtMax).toBeGreaterThan(0);
    });
  }
  it('genormaliseerd profiel behoudt het totaal; meer warmte (schuine beheizing) → heter', () => {
    const r = ref['1E+1SO'];
    const d = U.distribution({ outlet: 'opposite', dp: r.dp, vhIn: r.VHi, vhOut: r.VHo, I: r.I, F: r.F, mean: 1 });
    expect(d.m.reduce((a, b) => a + b, 0) / d.m.length).toBeCloseTo(1, 12);
    const x: U.TubeExchange = { tGasIn: r.tgIn, tGasOut: r.tgOut, tIn: r.tIn, hIn: W.h(r.pIn, r.tIn), qMean: r.qTube, tOutMean: r.tOut, h: (t) => W.h(r.pOut, t) };
    const mMean = r.flow_th / r.N / r.rows / 3.6;
    expect(U.exchangeUnbalance(x, mMean, 0, 1.1).tMax).toBeGreaterThan(U.exchangeUnbalance(x, mMean, 0, 1).tMax);
    expect(U.correctLarge(80, 1.9)).toBe(100);
  });
});
