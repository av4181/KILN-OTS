/**
 * Nevencomponenten van de ketel: vessel.ts, steamDrum.ts, blowdown.ts, deaerator.ts.
 * Toetsing aan 101.MAST Steam_Drum_dimensions (TROM1), Orifice_continuous_BlowDown (HP Valves), Flash_Tank_design en
 * Bilan_Deaerator; daarna een gekoppelde water/stoomkringloop.
 */
import { describe, expect, it } from 'vitest';
import { SaturatedVessel, VesselShape, headHeight, headVolume } from '../src/model/process/boiler/vessel';
import { SteamDrum, allowableSteamLoading, drumDesignCheck } from '../src/model/process/boiler/steamDrum';
import * as B from '../src/model/process/boiler/blowdown';
import { Deaerator, deaeratorBalance, type DeaeratorCfg } from '../src/model/process/boiler/deaerator';
import { REFERENCE_WHB } from '../src/model/process/boiler/projects';
import { WasteHeatBoiler, type GasInlet } from '../src/model/process/boiler/boiler';
import { composition } from '../src/model/process/thermo/gasTransport';
import { MW_VEC, NS } from '../src/model/process/thermo/thermo';
import * as W from '../src/model/process/thermo/water';

const rel = (a: number, b: number): number => Math.abs(a / b - 1);

describe('vat: geometrie en thermodynamica', () => {
  it('korfboogbodem zoals TROM1: hoogte 0,26·De + 3,5·s, volume 0,1298·Di³', () => {
    expect(headHeight(1.5, 0.025)).toBeCloseTo(0.4775, 12);
    expect(headVolume(1.45)).toBeCloseTo(0.1298 * 1.45 ** 3, 12);
  });
  it('liggend en staand vat: volume ↔ hoogte keren elkaar om; vol = totaal', () => {
    for (const orientation of ['horizontal', 'vertical'] as const) {
      const s = new VesselShape({ orientation, diameter: 1.6, length: 5, wall: 0.02 });
      expect(s.volumeAt(s.height)).toBeCloseTo(s.volume, 6);
      for (const f of [0.1, 0.5, 0.83]) expect(s.levelAt(s.volumeAt(f * s.height))).toBeCloseTo(f * s.height, 5);
    }
  });
  it('verzadigd vat: massa en energie behouden, verwarmen verhoogt de druk', () => {
    const v = new SaturatedVessel({ orientation: 'horizontal', diameter: 1.5, length: 4, wall: 0.02 });
    v.initSaturated(10, 3);
    const M0 = v.M;
    const p0 = v.state.p;
    for (let k = 0; k < 100; k++) v.step(1, { Q: 500 });
    expect(v.M).toBeCloseTo(M0, 9);
    expect(v.state.p).toBeGreaterThan(p0 + 0.3);
    // stoom aftappen bij gelijke warmte → druk daalt, flashing positief
    const p1 = v.state.p;
    for (let k = 0; k < 20; k++) v.step(1, { steamOut: 1 });
    expect(v.state.p).toBeLessThan(p1);
    expect(v.flashRate(-0.01)).toBeGreaterThan(0);
  });
});

describe('stoomtrommel: ontwerpcontrole (TROM1, kolom E)', () => {
  const c = drumDesignCheck({ diameter: 1.45, length: 10, wall: 0.025, nwl: 0, llBelowNwl: 0.3, p: 30, mSteam: 43000 / 3600, saltBe: 0.08, demisterArea: 4, outlets: { n: 14, dIn: 0.0661 } });
  it('toelaatbare stoombelasting 2950/(p^0,81·°Be^0,7) exact; demister zoals de sheet', () => {
    expect(allowableSteamLoading(30, 0.08)).toBeCloseTo(1099.5, 1);
    expect(rel(c.demisterVmax, 0.623)).toBeLessThan(0.01);
    expect(rel(c.demisterAreaNeeded, 1.277)).toBeLessThan(0.01);
    expect(rel(c.demisterV!, 0.199)).toBeLessThan(0.01);
    expect(rel(c.outletVelocity!, 16.58)).toBeLessThan(0.01);
  });
  it('volumes en wachttijden binnen 10 % (sheet telde de bodems dubbel en rekende rechthoekig)', () => {
    expect(rel(c.holdUpLL, 5.09)).toBeLessThan(0.1);
    expect(rel(c.holdUpEmpty, 10.83)).toBeLessThan(0.1);
    expect(rel(c.loading, 303.5)).toBeLessThan(0.12);
    expect(rel(c.surfaceLoading, 193.7)).toBeLessThan(0.1);
    expect(c.loadingOk).toBe(true);
  });
  it('ref.: 30 min water tussen de bodem en het regelniveau bij nominaal stoomdebiet (procesbeschrijving)', () => {
    const d = REFERENCE_WHB.drum;
    const k = drumDesignCheck({ diameter: d.diameter, length: d.length, wall: d.wall, nwl: d.nwl, llBelowNwl: 0.1, p: 41, mSteam: 4.2, saltBe: 0.005 });
    expect(k.holdUpEmpty).toBeGreaterThanOrEqual(30);
    expect(k.loadingOk).toBe(true);
  });
});

describe('stoomtrommel: zout en meesleur', () => {
  it('zoutgehalte stabiel bij C = C_vw·ṁ_vw/ṁ_spui; stijgt zonder spui', () => {
    const d = new SteamDrum(REFERENCE_WHB);
    const mFeed = 4.2;
    const mBd = 0.042;
    d.initDrum(41, 0, 0.25, 50);
    const w = d.updateQuality(mFeed - mBd).carryover; // meegesleept water voert ook zout af
    const css = (0.5 * mFeed) / (mBd + w * (mFeed - mBd));
    d.initDrum(41, 0, 0.25, css);
    const Q = (mFeed - mBd) * (W.satVapour(41).h - W.satLiquid(41).h); // warmte voor de stoomproductie: druk constant
    for (let k = 0; k < 100; k++) d.stepDrum(10, { Q, mFeed, hFeed: W.satLiquid(41).h, tdsFeed: 0.5, mSteam: mFeed - mBd, mBlowdown: mBd });
    expect(rel(d.quality.tds, css)).toBeLessThan(0.005);
    const t0 = d.quality.tds;
    const Q2 = mFeed * (W.satVapour(41).h - W.satLiquid(41).h);
    for (let k = 0; k < 100; k++) d.stepDrum(10, { Q: Q2, mFeed, hFeed: W.satLiquid(41).h, tdsFeed: 0.5, mSteam: mFeed, mBlowdown: 0 });
    expect(d.quality.tds).toBeGreaterThan(t0);
    expect(d.quality.conductivity).toBeCloseTo(1.5 * d.quality.tds, 9);
  });
  it('meesleur stijgt bij overbelasting en boven HHL', () => {
    const d = new SteamDrum(REFERENCE_WHB);
    d.initDrum(41, 0, 0.25, 2000); // 0,2 °Bé: toelaatbare belasting ≈ 450 m³/(m³·h)
    const normal = d.updateQuality(4.2).carryover;
    expect(normal).toBeLessThan(0.001);
    expect(d.quality.loading).toBeLessThan(d.quality.loadingAllowed);
    expect(d.updateQuality(60).carryover).toBeGreaterThan(5 * normal);
    d.initDrum(41, 350, 0.25, 50);
    expect(d.updateQuality(4.2).carryover).toBeGreaterThan(0.01);
  });
});

describe('spui: CBD-klep (HP Valves), flash tank, spuivat', () => {
  it('orificediameter en opening zoals de sheet (Calculs HP H15 en H25)', () => {
    // sheet: π = 3,14159
    const corr = Math.sqrt(Math.PI / 3.14159);
    expect(B.cbdOrificeDiameter((0.5 * 400) / 3.6, 150, 100) * corr).toBeCloseTo(0.033714687780058036, 7);
    const m = (0.005 * 400) / 3.6;
    const A = (3.14159 * 0.012 ** 2) / 4;
    expect(B.liftAtFlow((m / (A * B.cbdMassFlux(149))) * 100)).toBeCloseTo(9.600171197171843, 6);
    expect(B.cbdLift(m, 0.012, 149)).toBeCloseTo(9.6, 1);
  });
  it('klepkarakteristiek: lift ↔ debiet consistent; debiet stijgt met Δp', () => {
    for (const l of [5, 25, 55, 85]) expect(B.liftAtFlow(B.flowAtLift(l))).toBeCloseTo(l, 9);
    expect(B.cbdFlow(0.005, 0.5, 40)).toBeGreaterThan(B.cbdFlow(0.005, 0.5, 10));
    expect(B.cbdFlow(0.005, 0, 40)).toBe(0);
  });
  it('flash tank: diameter en drukverlies zoals Flash_Tank_design', () => {
    expect(B.flashTankDiameter(1.552, 136, 408)).toBeCloseTo(0.07069248566750133, 12);
    // leidinglengte l = 6 m (cel C17, volgt uit het sheetresultaat)
    expect(B.flashTankDp(7.597338613721539, 54.24709785884393, 6, 0.255)).toBeCloseTo(42.3101175827318, 9);
    expect(B.flashTankDp(7.597338613721539, 54.24709785884393, 0, 0.255, true)).toBeCloseTo(38.304425977266064, 9);
  });
  it('flash van trommelwater 41 bar naar 1,5 bar: ≈ 28 % stoom, energie behouden', () => {
    const h = W.satLiquid(41).h;
    const f = B.flash({ m: 0.05, h }, 1.5);
    expect(f.x).toBeGreaterThan(0.25);
    expect(f.x).toBeLessThan(0.31);
    expect(f.steam.m * f.steam.h + f.water.m * f.water.h).toBeCloseTo(0.05 * h, 9);
  });
  it('spuivat: IBD-stoot flasht naar de ontluchting; koelwater houdt de lozing onder 60 °C', () => {
    const cfg: B.BlowdownVesselCfg = { diameter: 1.2, height: 2.5, weir: 1.5, coolingMax: 6, coolingT: 20, dischargeLimit: 60 };
    const hot = new B.BlowdownVessel(cfg);
    const cold = new B.BlowdownVessel(cfg);
    const ibd = { m: 3, h: W.satLiquid(41).h };
    let ventMax = 0;
    for (let k = 0; k < 1200; k++) {
      ventMax = Math.max(ventMax, hot.step(1, [ibd], 0).vent);
      cold.step(1, [ibd], 1);
    }
    expect(ventMax).toBeGreaterThan(0.5);
    expect(hot.out.alarmHot).toBe(true);
    expect(cold.out.t).toBeLessThan(60);
    expect(cold.out.alarmHot).toBe(false);
  });
});

describe('ontgasser', () => {
  it('stationaire balans gelijk aan Bilan_Deaerator (goal seek)', () => {
    const r = deaeratorBalance({
      bfw: 261014 / 3600, hBfw: 456.5635014576924, deminFraction: 0.3, hDemin: 105.29846115979996, hCond: 377.3010167206184,
      ventFraction: 0.00232, hVent: 2689.6239194670597, hPeg: 2754.1635138371703,
    });
    expect(r.water * 3600).toBeCloseTo(243950.07465195202, 4);
    expect(r.peg * 3600).toBeCloseTo(17629.88952124052, 4);
    expect(r.vent * 3600).toBeCloseTo(565.9641731925287, 4);
    expect(r.hWater).toBeCloseTo(295.7002500523729, 9);
    // flashstoom van de CBD vervangt peggingstoom
    const f = deaeratorBalance({
      bfw: 261014 / 3600, hBfw: 456.5635014576924, deminFraction: 0.3, hDemin: 105.29846115979996, hCond: 377.3010167206184,
      ventFraction: 0.00232, hVent: 2689.6239194670597, hPeg: 2754.1635138371703, flash: { m: 0.5, h: 2693 },
    });
    expect(f.peg).toBeLessThan(r.peg - 0.4);
  });
});

// ── gekoppelde kringloop ─────────────────────────────────────────────────────────────────────────────────────────────
export const DA_REF: DeaeratorCfg = {
  name: 'Ontgasser (OTS-aanname)', tank: { orientation: 'horizontal', diameter: 2.0, length: 5, wall: 0.012 }, nwl: 1.2,
  pSet: 1.4, psvSet: 2.0, ventArea: 1.5e-5, pegArea: 1.2e-4, makeupMax: 4, makeupT: 25,
};

function gas(kg: number, t: number): GasInlet {
  const x = composition({ N2: 0.7, O2: 0.07, CO2: 0.09, H2O: 0.1388, HCl: 0.0008, SO2: 0.0004 });
  let mw = 0;
  for (let i = 0; i < NS; i++) mw += x[i] * MW_VEC[i];
  return { n: x.map((v) => (v * kg) / mw), t };
}

describe('ontgasser dynamisch en gekoppelde kringloop ketel + CBD + ontgasser', () => {
  it('ontgasser op setpunt met pegging en suppletieregeling; zonder pegging: onderkoeld en zuurstof stijgt', () => {
    const da = new Deaerator(DA_REF);
    da.initHot();
    const i = da.inputs;
    i.pegSupply = { p: 40, h: 2850 };
    i.condensate = { m: 2.9, h: W.h(5, 90) };
    i.bfwDemand = 4.2;
    let iP = 0.3;
    for (let k = 0; k < 1800; k++) {
      const o = da.out;
      iP = Math.min(1, Math.max(0, iP + 0.002 * (DA_REF.pSet - o.state.p)));
      i.pegValve = Math.min(1, Math.max(0, iP + 2 * (DA_REF.pSet - o.state.p)));
      i.makeupValve = Math.min(1, Math.max(0, (i.bfwDemand - i.condensate.m) / DA_REF.makeupMax - 0.002 * o.levelMm));
      da.step(1);
    }
    expect(Math.abs(da.out.state.p - DA_REF.pSet)).toBeLessThan(0.05);
    expect(da.out.bfwT).toBeGreaterThan(105);
    expect(Math.abs(da.out.levelMm)).toBeLessThan(80);
    expect(da.out.o2).toBeLessThan(10);
    i.pegValve = 0;
    for (let k = 0; k < 1800; k++) da.step(1);
    expect(da.out.state.saturated).toBe(false);
    expect(da.out.alarms.pressureLow).toBe(true);
    expect(da.out.o2).toBeGreaterThan(20);
  });

  it('kringloop: voedingswater uit de ontgasser, flashstoom van de CBD terug, spui naar het spuivat', () => {
    const b = new WasteHeatBoiler(REFERENCE_WHB);
    const g = gas(9.5, 1150);
    b.initHot(g, { fwValve: 0.6, steamValve: 0.7, cbdValve: 0.3 });
    const da = new Deaerator(DA_REF);
    da.initHot();
    const bv = new B.BlowdownVessel({ diameter: 1.2, height: 2.5, weir: 1.5, coolingMax: 2, coolingT: 20 });
    da.inputs.condensate = { m: 2.9, h: W.h(5, 90) };
    let iP = 0.3;
    let flashSum = 0;
    for (let t = 0; t < 900; t++) {
      // ontgasser levert het voedingswater; ketel bepaalt de vraag
      const o = b.out;
      b.inputs.fwT = da.out.bfwT;
      b.inputs.fwValve = Math.min(1, Math.max(0, b.inputs.fwValve + 0.05 * (o.steam.m * 1.01 - 0.004 * o.drum.levelMm - o.feedwater.m)));
      b.step(1, g);
      const f = B.flash(b.out.blowdown.cbd, da.out.state.p);
      flashSum += f.steam.m;
      bv.step(1, [f.water, b.out.blowdown.ibd], 0.5);
      da.inputs.bfwDemand = b.out.feedwater.m + b.inputs.spray;
      da.inputs.flashSteam = f.steam;
      da.inputs.pegSupply = { p: b.out.steam.p, h: b.out.steam.h };
      iP = Math.min(1, Math.max(0, iP + 0.002 * (DA_REF.pSet - da.out.state.p)));
      da.inputs.pegValve = Math.min(1, Math.max(0, iP + 2 * (DA_REF.pSet - da.out.state.p)));
      da.inputs.makeupValve = Math.min(1, Math.max(0, (da.inputs.bfwDemand - da.inputs.condensate.m) / DA_REF.makeupMax - 0.002 * da.out.levelMm));
      da.step(1);
    }
    expect(b.out.feedwater.t).toBeGreaterThan(105);
    expect(Math.abs(b.out.feedwater.t - da.out.bfwT)).toBeLessThan(1);
    expect(flashSum / 900).toBeGreaterThan(0.005); // flashstoom naar de ontgasser
    expect(Math.abs(da.out.state.p - DA_REF.pSet)).toBeLessThan(0.05);
    expect(Math.abs(b.out.drum.levelMm)).toBeLessThan(60);
    expect(bv.out.drain).toBeGreaterThanOrEqual(0);
    expect(b.out.alarms.conductivityHigh).toBe(false);
  });
});
