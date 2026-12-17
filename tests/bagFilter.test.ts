import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';

describe('PD-0011a/b doekenfilter S-11001: offline reiniging, compartimenten, asafvoer', () => {
  it('warme plant: ΔP-gestuurde offline reiniging – telkens één uitlaatpoppet dicht, ΔP blijft onder AH', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    let maxDp = 0, closedSeen = 0, twoClosed = false, pulses0 = u.cleaning.pulses;
    for (let t = 0; t < 3600; t++) {
      p.tick(1);
      maxDp = Math.max(maxDp, p.ai('PDIS-11007').pv);
      const closed = ['XV-11001', 'XV-11002', 'XV-11003', 'XV-11053', 'XV-11054', 'XV-11055'].filter((x) => p.dc(x).position < 0.5).length;
      if (closed === 1) closedSeen++;
      if (closed > 1) twoClosed = true;
    }
    expect(u.cleaning.pulses - pulses0).toBeGreaterThan(50);
    expect(closedSeen).toBeGreaterThan(60);
    expect(twoClosed).toBe(false);
    expect(maxDp).toBeLessThan(20);
    expect(p.ai('AIA-46043').pv).toBeLessThan(10);
    expect(u.ash.state).toBe('RUNNING');
  }, 300000);

  it('compartimentstand: één compartiment buiten dienst toegelaten, een tweede niet; ISO sluit beide kleppen', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    u.cleaning.stop();
    for (let t = 0; t < 150; t++) p.tick(1);
    expect(u.setCompMode(2, 'ISO').ok).toBe(true);
    expect(u.setCompMode(4, 'OUT').ok).toBe(false);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(p.dc('XV-11003').pv).toBe(0);
    expect(p.dc('XV-11006').pv).toBe(0);
    expect(w.fgt.baghouse.out.inService).toBe(5);
    expect(p.ai('PDI-11003').pv).toBeLessThan(0.5);
    expect(u.setCompMode(2, 'IN').ok).toBe(true);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(w.fgt.baghouse.out.inService).toBe(6);
  }, 300000);

  it('persluchtuitval (PAL-11009): reiniging gaat in HOLD en ΔP loopt op; INITIATE CLEANING na herstel', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    u.setAirLoss(true);
    let hold = false;
    for (let t = 0; t < 2400; t++) { p.tick(1); if (u.cleaning.state === 'HOLD') hold = true; }
    expect(hold).toBe(true);
    expect(p.ai('PDIS-11007').pv).toBeGreaterThan(16);
    u.setAirLoss(false);
    for (let t = 0; t < 900; t++) p.tick(1);
    expect(p.ai('PDIS-11007').pv).toBeLessThan(15);
  }, 300000);

  it('T-10001 vol → V-10003 stopt → C-11009 en de schroeven vallen uit → trechterniveaus stijgen', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, r = w.fgt.residue;
    r.init(0.95, { ash: 1 }, 40000, 130);
    w.fgtu.transferLine.forceStop();
    w.fgtu.recircLine.forceStop();
    for (let t = 0; t < 1800; t++) p.tick(1);
    expect(p.dc('M-11009').pv).toBe(0);
    expect(p.dc('M-11001').pv).toBe(0);
    expect(Math.max(...w.fgt.baghouse.out.hopperLevel)).toBeGreaterThan(3);
  }, 300000);

  it('ASH REMOVAL START: eerst C-11009, dan C-11007/08, dan de trechterschroeven; STOP met uitloop', () => {
    const w = buildKilnWorld('cold'); const p = w.plant, a = w.fgtu.ash;
    p.dc('M-10003').casCommand(1);
    for (let t = 0; t < 5; t++) p.tick(1);
    a.start();
    for (let t = 0; t < 4; t++) p.tick(1);
    expect(p.dc('M-11009').sp).toBe(1);
    expect(p.dc('M-11007').sp).toBe(0);
    expect(p.dc('M-11001').sp).toBe(0);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(a.state).toBe('RUNNING');
    expect(p.dc('M-11006').pv).toBe(1);
    a.stop();
    for (let t = 0; t < 10; t++) p.tick(1);
    expect(p.dc('M-11001').sp).toBe(0);
    expect(p.dc('M-11007').sp).toBe(1);
    for (let t = 0; t < 130; t++) p.tick(1);
    expect(a.state).toBe('STOPPED');
    expect(p.dc('M-11009').sp).toBe(0);
  }, 300000);
});
