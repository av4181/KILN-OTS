import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { SANO_FGT } from '../src/model/process/fgt/projects';

describe('PD-0010 reststoffen: T-10001, recirculatie F-10002, transport F-10001, silo T-10002', () => {
  it('warme plant: recirculatie volgt de kalkdosering (FD 02.5 ARE), geen lijnfout, filterstof < 10 mg/Nm³', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu, r = w.fgt.residue;
    let rec = 0;
    for (let t = 0; t < 1800; t++) { p.tick(1); rec += r.out.recirc; }
    expect(u.recircLine.state).toBe('RUNNING');
    expect(u.transferLine.state).toBe('RUNNING');
    expect(rec / 1800).toBeGreaterThan(0.05);
    // SIC-10002 = factor × toerental van de kalkdoseerschroef
    expect(p.ai('SIC-10002').pv).toBeCloseTo(Math.min(100, 1.5 * p.pid('FIC-16021').out), -1);
    expect(p.ai('AIA-46043').pv).toBeLessThan(10);
  }, 300000);

  it('START blaast eerst lucht en start dan de draaischuif; STOP blaast leeg en stopt de blower', () => {
    const w = buildKilnWorld('cold'); const p = w.plant, l = w.fgtu.recircLine;
    w.fgt.residue.init(0.6, { ash: 1, CaOH2: 0.2 }, 0, 20);
    p.tick(1);
    expect(l.start().ok).toBe(true);
    p.tick(1);
    expect(p.dc('M-10005').sp).toBe(1);
    expect(p.dc('M-10002').sp).toBe(0);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(l.state).toBe('RUNNING');
    expect(p.dc('M-10002').pv).toBe(1);
    // FD 02.5 ARE: toerental V-10002 = factor × kalkdoseerschroef; zonder kalkdosering staat de draaischuif op 0 %
    expect(p.ai('SIC-10002').pv).toBe(0);
    expect(w.fgt.residue.out.recirc).toBe(0);
    l.stop();
    for (let t = 0; t < 10; t++) p.tick(1);
    expect(p.dc('M-10002').sp).toBe(0);
    expect(p.dc('M-10005').sp).toBe(1); // nog aan het leegblazen (FD 02.5 ARE.TIMER3 = 300 s)
    for (let t = 0; t < 280; t++) p.tick(1);
    expect(p.dc('M-10005').sp).toBe(1);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(l.state).toBe('STOPPED');
    expect(p.dc('M-10005').sp).toBe(0);
  }, 300000);

  it('gedeeltelijke verstopping (FD 02.5): druk > H → draaischuif 60 s stil, blijft H → alarm; vrij → herstart na 20 s', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, l = w.fgtu.recircLine, r = w.fgt.residue;
    r.init(0.6, { ash: 1, CaOH2: 0.2 }, 40000, 130);
    w.fgtu.lime.fic.setMode('MAN'); p.tick(1); w.fgtu.lime.fic.setOut(60);
    for (let t = 0; t < 10; t++) p.tick(1);
    r.inputs.blockRecirc = true;
    for (let t = 0; t < 5; t++) p.tick(1);
    expect(l.obstruction).toBe(1);
    expect(p.dc('M-10002').sp).toBe(0);
    expect(p.dc('M-10005').sp).toBe(1);
    for (let t = 0; t < 70; t++) p.tick(1);
    expect(l.obstruction).toBe(3);
    expect(l.state).toBe('RUNNING');
    r.inputs.blockRecirc = false;
    for (let t = 0; t < 10; t++) p.tick(1);
    expect(l.obstruction).toBe(2);
    for (let t = 0; t < 25; t++) p.tick(1);
    expect(l.obstruction).toBe(0);
    expect(p.dc('M-10002').sp).toBe(1);
  }, 300000);

  it('silo vol (LSH-10003) houdt het transport tegen; trechter vol (LSH-10001) stopt V-10003', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, r = w.fgt.residue;
    r.silo = 0.95 * r.siloCapacity;
    r.init(0.9, { ash: 1 }, 0.95 * r.siloCapacity, 130);
    for (let t = 0; t < 20; t++) p.tick(1);
    expect(p.ai('LSH-10003').pv).toBeGreaterThan(0.99);
    expect(r.out.transfer).toBe(0);
    expect(p.dc('M-10003').sp).toBe(0);
    expect(r.out.inflow).toBe(0);
    expect(SANO_FGT.residue.lsHigh).toBeLessThan(90);
  }, 300000);

  it('vrachtwagen laden tot vol (LSH-10008), daarna stopt alles', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, r = w.fgt.residue;
    w.fgtu.loading.start();
    const before = r.out.siloKg;
    for (let t = 0; t < 4800 && w.fgtu.loading.state === 'LOADING'; t++) p.tick(1);
    expect(w.fgtu.loading.state).toBe('TRUCK FULL');
    expect(r.out.truckKg).toBeCloseTo(SANO_FGT.residue.truck, -2);
    expect(before - r.out.siloKg).toBeGreaterThan(20000);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(p.dc('XV-10001').pv).toBe(0);
  }, 600000);
});
