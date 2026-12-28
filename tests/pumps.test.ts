/**
 * Centrifugaalpomp (K-Spice CentrifugalPump) en de ontbrekende ketelstoringen (HeatExchangerStream): pompcurve,
 * NPSH/cavitatie, storingen, koppeling met voedingswater-, wasser- en sproeiwaterpompen; lekken in oververhitter en
 * economiser.
 */
import { describe, expect, it } from 'vitest';
import { CentrifugalPump } from '../src/model/process/devices/pump';
import { buildKilnWorld, type KilnWorld } from '../src/controller/kilnWorld';

const run = (w: KilnWorld, s: number) => { for (let i = 0; i < s * 4; i++) w.plant.tick(0.25); };
const pump = () => new CentrifugalPump({ tag: 'P-1', qNom: 50, hNom: 40, hShutoff: 50, npshr: 3, eff: 0.7 });

describe('centrifugaalpomp (model)', () => {
  it('curve, vermogen; zonder storing en cavitatie exact factor 1', () => {
    const p = pump();
    p.running = true; p.q = 50; p.npsha = 8; p.step(0.25);
    expect([p.headFactor, p.flowFactor, p.cavitation]).toEqual([1, 1, 0]);
    expect(p.head).toBeCloseTo(40, 9);
    expect(p.headAt(0)).toBe(50);
    expect(p.powerKw).toBeCloseTo((1000 * 9.81 * (50 / 3600) * 40) / 1000 / 0.7, 6);
    expect(p.vibration).toBe(2.2);
  });
  it('slijtage, verstopping, cavitatie bij te weinig NPSH (ook door een vuile zeef), lagerschade', () => {
    const p = pump();
    p.running = true; p.q = 50; p.npsha = 8;
    p.setMalfunction('wear', 0.2); p.step(0.25);
    expect(p.headFactor).toBeCloseTo(0.8, 12);
    expect(p.flowFactor).toBeCloseTo(Math.sqrt(0.8), 12);
    p.setMalfunction('wear', 0); p.setMalfunction('clogging', 1); p.step(0.25);
    expect(p.flowFactor).toBeCloseTo(Math.sqrt(0.5), 12);
    p.setMalfunction('clogging', 0);
    p.npsha = 2.5; p.step(0);
    expect(p.cavitation).toBeCloseTo(1 / 3, 9);
    expect(p.vibration).toBeGreaterThan(3.5);
    p.npsha = 8; p.setMalfunction('strainer', 6); p.step(0);
    expect(p.cavitation).toBeCloseTo(2 / 3, 9);
    p.setMalfunction('strainer', 0); p.setMalfunction('bearing', 1); p.step(0);
    expect([p.vibration, p.bearingT]).toEqual([11.2, 100]);
    p.running = false; p.step(0.25);
    expect([p.cavitation, p.powerKw, p.vibration]).toEqual([0, 0, 0.1]);
  });
});

describe('pompen op de Struga-installatie', () => {
  it('lagerschade voedingspomp: trip op trilling (VHH), reservepomp neemt over', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    run(w, 30);
    expect([p.dc('P-07005A').pv, p.dc('P-07005B').pv]).toEqual([1, 0]);
    expect(p.malfunctions.list().filter((x) => x.group === 'Pompen').map((x) => x.tag).sort()).toEqual(['P-07005A', 'P-07005B', 'P-09001-A', 'P-09001-B', 'P-12001-A', 'P-12001-B', 'P-12002-A', 'P-12002-B']);
    expect(w.k.malfunctionables().map((m) => m.tag)).toEqual(expect.arrayContaining(['P-07005A', 'P-12002-A']));
    p.malfunctions.set('P-07005A', 'bearing', 1);
    run(w, 30);
    expect([p.dc('P-07005A').pv, p.dc('P-07005A').firstOut, p.dc('P-07005B').pv]).toEqual([0, 'VHH', 1]);
    expect(p.journal.records.some((r) => r.module === 'P-07005B' && r.parameter === 'AUTOSTART')).toBe(true);
  });
  it('vuile aanzuigzeef voedingspomp: cavitatie, trilling omhoog, persdruk omlaag', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    run(w, 30);
    const d0 = p.ai('PIAS-07012').pv;
    p.malfunctions.set('P-07005A', 'strainer', 6);
    run(w, 60);
    const pa = w.bfw.bfwPumps[0];
    expect(pa.cavitation).toBeGreaterThan(0.2);
    expect(p.ai('VIA-07001').pv).toBeGreaterThan(3);
    expect(p.ai('PIAS-07012').pv).toBeLessThan(d0 - 3);
  });
  it('slijtage quenchpomp wasser: recirculatiedebiet FSA-12003 daalt met √(1 − slijtage)', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    run(w, 10);
    const f0 = p.ai('FSA-12003').pv;
    p.malfunctions.set('P-12002-A', 'wear', 0.4);
    run(w, 20);
    expect(p.ai('FSA-12003').pv).toBeCloseTo(f0 * Math.sqrt(0.6), 0);
  });
});

describe('ketel: lekken in economiser en oververhitter', () => {
  it('economiserlek: voeding groter dan stoom, niveau zakt, rookgas kouder', () => {
    const w = buildKilnWorld('hot');
    const b = w.ws.boiler;
    run(w, 60);
    const t0 = b.out.gas.tOut;
    w.plant.malfunctions.set('B-08001', 'ecoLeak', 1);
    run(w, 300);
    expect(b.ecoLeakNow).toBeGreaterThan(0.9);
    expect(b.out.feedwater.m - b.out.steam.m).toBeGreaterThan(0.7);
    expect(b.out.gas.tOut).toBeLessThan(t0 - 8);
  });
  it('oververhitterlek: de trommel levert meer dan er naar de stoomkleppen gaat', () => {
    const w = buildKilnWorld('hot');
    const b = w.ws.boiler;
    run(w, 60);
    const gap0 = b.out.feedwater.m - b.out.steam.m;
    w.plant.malfunctions.set('B-08001', 'shLeak', 0.5);
    run(w, 300);
    expect(b.shLeakNow).toBeGreaterThan(0.45);
    expect(b.out.feedwater.m - b.out.steam.m).toBeGreaterThan(gap0 + 0.35);
    expect(b.malfunctions().map((m) => m.id)).toEqual(['evapLeak', 'shLeak', 'ecoLeak', 'psvPassing', 'foulingFactor']);
  });
});
