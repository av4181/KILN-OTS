import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { SANO_FGT } from '../src/model/process/fgt/projects';

describe('PD-0010 reststoffen: T-10001, recirculatie F-10002, transport F-10001, silo T-10002', () => {
  it('warme plant: recirculatie loopt, geen lijnfout, filterstof < 10 mg/Nm³', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu, r = w.fgt.residue;
    let rec = 0;
    for (let t = 0; t < 1800; t++) { p.tick(1); rec += r.out.recirc; }
    expect(u.recircLine.state).toBe('RUNNING');
    expect(u.transferLine.state).toBe('RUNNING');
    expect(rec / 1800).toBeGreaterThan(0.2);
    expect(p.ai('AIA-46043').pv).toBeLessThan(10);
    expect(p.ai('PIAS-10002').pv).toBeGreaterThan(150);
    expect(r.out.hopperPct).toBeGreaterThan(15);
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
    expect(w.fgt.residue.out.recirc).toBeGreaterThan(0.2);
    l.stop();
    for (let t = 0; t < 10; t++) p.tick(1);
    expect(p.dc('M-10002').sp).toBe(0);
    expect(p.dc('M-10005').sp).toBe(1); // nog aan het leegblazen
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(l.state).toBe('STOPPED');
    expect(p.dc('M-10005').sp).toBe(0);
  }, 300000);

  it('verstopping: PIAS-10002 > AH → lijnfout, draaischuif uit, blower blaast; RESET pas na het vrijmaken', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, l = w.fgtu.recircLine;
    w.fgt.residue.inputs.blockRecirc = true;
    for (let t = 0; t < 60; t++) p.tick(1);
    expect(l.state).toBe('FAULT');
    expect(p.dc('M-10002').sp).toBe(0);
    expect(p.dc('M-10005').sp).toBe(1);
    expect(l.reset().ok).toBe(false);
    expect(l.start().ok).toBe(false);
    w.fgt.residue.inputs.blockRecirc = false;
    for (let t = 0; t < 60; t++) p.tick(1);
    expect(l.reset().ok).toBe(true);
    expect(l.start().ok).toBe(true);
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
