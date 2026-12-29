/**
 * Fase 5: NOx en NH3 door de rookgasreiniging, DeNOx (SNCR, SCR) met regeling en vergrendelingen, en de tracer
 * (herkomst per afvalstroom).
 */
import { describe, expect, it } from 'vitest';
import { Sncr, Scr } from '../src/model/process/fgt/denox';
import { cloneStream, emission, emptyStream, type FlueStream } from '../src/model/process/fgt/stream';
import { FgtTrain } from '../src/model/process/fgt/train';
import { PLANT_FGT } from '../src/model/process/fgt/projects';
import { I } from '../src/model/process/thermo/thermo';
import { SourceTracer } from '../src/model/process/plant/tracer';
import { FuelLibrary } from '../src/model/process/thermo/fuel';
import { Plant } from '../src/model/control/plant';
import { buildDenoxUnit } from '../src/controller/denoxUnit';
import { UnitRegistry, unitContext } from '../src/controller/unit';
import { buildKilnWorld } from '../src/controller/kilnWorld';

/** rookgas na de ketel: ± 0,5 kmol/s, 10 % O2 droog, 15 % H2O, NOx ± 400 mg/Nm³ (7 % O2) */
function flue(t = 150, noxMg = 400): FlueStream {
  const g = emptyStream(t, 1.0);
  g.n[I.N2] = 0.36; g.n[I.O2] = 0.05; g.n[I.CO2] = 0.035; g.n[I.H2O] = 0.08; g.n[I.SO2] = 2e-5;
  g.tr.SO3 = 1e-6;
  const ref = emission({ ...g, tr: { ...g.tr, NO: 1e-4 } }, 'NOx', 0.07);
  g.tr.NO = (1e-4 * noxMg) / ref;
  return g;
}

describe('SNCR (model)', () => {
  const sncr = () => new Sncr({ reagent: 'urea', reagentMax: 100, wt: 0.4 });
  it('temperatuurvenster: goed rond 950 °C, slip eronder, NO-vorming erboven', () => {
    const s = sncr();
    s.inputs.reagent = 0.5;
    const g = flue();
    const at = (T: number) => { s.inputs.tFurnace = T; const o = s.apply(g); return { no: o.tr.NO / g.tr.NO, nh3: o.tr.NH3, eta: s.out.eta }; };
    const r950 = at(950), r800 = at(800), r1150 = at(1150);
    expect(r950.eta).toBeGreaterThan(0.45);
    expect(r800.eta).toBeLessThan(r950.eta / 2);
    expect(r800.nh3).toBeGreaterThan(r950.nh3 * 1.2);
    expect(r1150.no).toBeGreaterThan(at(1050).no);
    expect(s.out.nsr).toBeGreaterThan(0.5);
  });
  it('storingen: verstopte lansen en reagens weg', () => {
    const s = sncr();
    s.inputs.reagent = 0.5;
    s.inputs.tFurnace = 950;
    const g = flue();
    const full = s.apply(g).tr.NO;
    s.setMalfunction('nozzleBlock', 0.5);
    const half = s.apply(g).tr.NO;
    s.setMalfunction('reagentLoss', 1);
    expect([full < half, s.apply(g).tr.NO]).toEqual([true, g.tr.NO]);
  });
});

describe('SCR (model)', () => {
  const scr = () => new Scr({ volume: 20, kRef: 8, tRef: 240, eaR: 5000, reagentMax: 60, wt: 0.25, tMin: 200, dpNom: 800, qNom: 20 });
  it('omzetting stijgt met de temperatuur; begrensd door NSR; opwarming kost warmte', () => {
    const s = scr();
    s.inputs.reagent = 0.5;
    const g = flue(120);
    s.inputs.reheatT = 180; const x180 = (s.apply(g, 0.25), s.out.x);
    s.inputs.reheatT = 240; const x240 = (s.apply(g, 0.25), s.out.x);
    expect(x240).toBeGreaterThan(x180);
    expect(s.out.reheatKw).toBeGreaterThan(0);
    s.inputs.reagent = 0.05;
    s.apply(g, 0.25);
    expect(s.out.x).toBeLessThanOrEqual(s.out.nsr + 1e-9);
  });
  it('ammoniumbisulfaat onder de minimumtemperatuur, vergiftiging, vervuiling', () => {
    const s = scr();
    s.inputs.reagent = 0.5;
    s.inputs.reheatT = 170;
    const g = flue(120);
    for (let i = 0; i < 4 * 3600; i++) s.apply(g, 0.25);
    expect(s.activity).toBeLessThan(0.9);
    const t = scr();
    t.inputs.reagent = 0.5; t.inputs.reheatT = 240;
    for (let i = 0; i < 4 * 3600; i++) t.apply(g, 0.25);
    expect(t.activity).toBeGreaterThan(0.999);
    const x0 = (t.apply(g, 0.25), t.out.x), dp0 = t.out.dp;
    t.setMalfunction('poisoning', 0.8);
    t.setMalfunction('plugging', 1);
    t.apply(g, 0.25);
    expect(t.out.x).toBeLessThan(x0);
    expect(t.out.dp).toBeCloseTo(2 * dp0, 6);
  });
});

describe('DeNOx-regeling (controller) op een FGT met SCR', () => {
  it('regelt NOx naar het setpoint; vergrendeling onder de minimumtemperatuur; meer reagens bij vergiftiging', () => {
    const plant = new Plant('D');
    const fgt = new FgtTrain({ ...PLANT_FGT, denox: { scr: { volume: 20, kRef: 8, tRef: 240, eaR: 5000, reagentMax: 60, wt: 0.25, tMin: 200, dpNom: 800, qNom: 20 } } });
    fgt.scr!.inputs.reheatT = 240;
    const g = flue(150, 400);
    plant.addBlock({ tag: 'FGT', module: 'Test', execute: (dt) => { fgt.step(dt, cloneStream(g)); }, target: fgt });
    const units = new UnitRegistry(plant);
    const u = units.build(() => buildDenoxUnit(unitContext(plant), { fgt }))!;
    units.post(u);
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) plant.tick(0.25); };
    run(2400);
    const e = fgt.emissions('stack');
    expect(e.NOx).toBeGreaterThan(130);
    expect(e.NOx).toBeLessThan(170);
    expect(e.NH3).toBeLessThan(10);
    const out0 = u.aic.out;
    plant.malfunctions.set('SCR', 'poisoning', 0.6);
    run(1800);
    expect(u.aic.out).toBeGreaterThan(out0);
    fgt.scr!.inputs.reheatT = 180;
    run(60);
    expect(u.blocked()).toMatch(/SCR: katalysator te koud/);
    expect([u.aic.actual, u.aic.out]).toEqual(['LO', 0]);
    expect(plant.malfunctions.list().find((x) => x.tag === 'SCR')!.group).toBe('Rookgasreiniging');
  });
  it('SNCR met vergrendeling buiten het temperatuurvenster', () => {
    const plant = new Plant('S');
    const fgt = new FgtTrain({ ...PLANT_FGT, denox: { sncr: { reagent: 'ammonia', reagentMax: 80, wt: 0.25 } } });
    const g = flue(150, 400);
    let tScc = 950;
    plant.addBlock({ tag: 'FGT', module: 'Test', execute: (dt) => { fgt.step(dt, cloneStream(g)); }, target: fgt });
    const units = new UnitRegistry(plant);
    const u = units.build(() => buildDenoxUnit(unitContext(plant), { fgt }, { tFurnace: () => tScc }))!;
    units.post(u);
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) plant.tick(0.25); };
    run(1800);
    expect(fgt.emissions('stack').NOx).toBeLessThan(250);
    tScc = 820;
    run(10);
    expect(u.blocked()).toMatch(/te koud/);
    expect(fgt.sncr!.inputs.reagent).toBe(0);
  });
  it('zonder DeNOx in de configuratie: geen regeling', () => {
    expect(buildDenoxUnit(unitContext(new Plant('X')), { fgt: new FgtTrain(PLANT_FGT) })).toBeNull();
  });
});

describe('tracer (herkomst per afvalstroom)', () => {
  const lib = new FuelLibrary([
    { id: 'SOLID', name: 'vast', phase: 'solid', basis: 'ultimate', ultimate: { C: 30, H: 4, O: 20, N: 1, S: 0.3, Cl: 0.5, F: 0, H2O: 25, ash: 19.2 } },
    { id: 'LIQ', name: 'vloeibaar chloorrijk', phase: 'liquid', basis: 'ultimate', ultimate: { C: 40, H: 6, O: 10, N: 0.2, S: 0.1, Cl: 8, F: 0, H2O: 35, ash: 0.7 } },
  ]);
  it('aandelen tellen op tot 1; vloeistof reageert sneller dan vast afval', () => {
    const t = new SourceTracer();
    const solid = lib.get('SOLID'), liq = lib.get('LIQ');
    for (let i = 0; i < 4 * 3600; i++) { t.add('SOLID', solid, 0.5); t.step(0.25); }
    expect(t.shares('Cl').SOLID).toBeCloseTo(1, 9);
    const series: number[] = [];
    for (let i = 0; i < 4 * 600; i++) { t.add('SOLID', solid, 0.5); t.add('LIQ', liq, 0.05); t.step(0.25); if (i % 240 === 239) series.push(t.shares('Cl').LIQ); }
    const sh = t.shares('Cl');
    expect(sh.SOLID + sh.LIQ).toBeCloseTo(1, 9);
    // evenwicht: 0,05 × 8 % / (0,5 × 0,5 % + 0,05 × 8 %) = 0,615; na 1 min al > 80 % daarvan
    expect(series[0]).toBeGreaterThan(0.8 * 0.615);
    expect(series.at(-1)).toBeCloseTo(0.615, 2);
  });
  it('op de Struga-installatie: tags en bijdragen die optellen tot de schouwemissie', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    for (let i = 0; i < 4 * 300; i++) p.tick(0.25);
    expect(p.readTag('TRACER:top.HCl')).toBe('SW1');
    expect(Number(p.readTag('TRACER:topShare.HCl'))).toBeCloseTo(100, 6);
    const e = w.fgt.emissions('stack');
    const sum = (key: 'NOx' | 'SOx') => w.k.tracer.sources().reduce((a, id) => a + Number(p.readTag(`TRACER:stack.${id}.${key}`) ?? 0), 0);
    expect(sum('NOx')).toBeCloseTo(e.NOx, 6);
    expect(sum('SOx')).toBeCloseTo(e.SOx, 6);
    expect(Number(p.readTag('TRACER:share.LFO.heat'))).toBeGreaterThan(10);
    // NOx gaat mee door de rookgasreiniging (alleen verdunning, gerefereerd aan O2 gelijk) en er is geen NH3
    expect(e.NOx).toBeGreaterThan(0.9 * w.fgt.emissions('inlet').NOx);
    expect(e.NH3).toBe(0);
  });
});
