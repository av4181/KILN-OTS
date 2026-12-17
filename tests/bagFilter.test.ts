import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';

const OUT = ['XV-11001', 'XV-11002', 'XV-11003', 'XV-11053', 'XV-11054', 'XV-11055'];

describe('Doekenfilter S-11001 volgens FD 2181-439-CL-02.6 (HGF) op PD-0011a/b', () => {
  it('warme plant: HGF stap 4, FLUEGAS.CLEAR; INITIATE CLEANING reinigt elk compartiment offline – telkens één uitlaatklep dicht', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    expect(u.hgf.step).toBe(4);
    expect(u.hgf.clear).toBe(true);
    expect(u.ash.run).toBe(true);
    expect(u.initiateClean().ok).toBe(true);
    let maxClosed = 0, cleaned = new Set<number>();
    const pulses0 = u.cleaning.pulses;
    for (let t = 0; t < 6 * 230; t++) {
      p.tick(1);
      const closed = OUT.filter((x) => p.dc(x).position < 0.5).length;
      maxClosed = Math.max(maxClosed, closed);
      if (u.cleaning.step === 4) cleaned.add(u.cleaning.comp);
    }
    expect(maxClosed).toBe(1);
    expect(cleaned.size).toBe(6);
    expect(u.cleaning.pulses - pulses0).toBe(72);
    expect(u.cleaning.step).toBe(1);
    expect(p.ai('AIA-46043').pv).toBeLessThan(10);
  }, 300000);

  it('ΔP-modus: reinigen vanaf SP1 (20 mbar) tot onder SP2 (12 mbar), met 120 s ΔP-controle tussen de compartimenten', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    const fc = u.cleaning;
    let started = false, step6 = 0;
    for (let t = 0; t < 4 * 3600 && !(started && fc.step === 1); t++) {
      p.tick(1);
      if (fc.step === 2 && !started) { started = true; expect(p.ai('PDIS-11007').pv).toBeGreaterThan(19); }
      if (fc.step === 6) step6++;
    }
    expect(started).toBe(true);
    expect(step6).toBeGreaterThanOrEqual(120);
    expect(w.fgt.baghouse.out.dp / 100).toBeLessThan(fc.cfg.sp2 + 0.5);
  }, 600000);

  it('compartiment buiten dienst: uitlaatklep dicht en trechterschroef stil (CL-02.20); een tweede wordt geweigerd; ISOLATED vraagt ook de schuif', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    expect(u.setCompMode(2, 'OUT').ok).toBe(true);
    expect(u.setCompMode(4, 'OUT').ok).toBe(false);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(p.dc('XV-11003').pv).toBe(0);
    expect(p.dc('M-11003').sp).toBe(0);
    expect(w.fgt.baghouse.out.inService).toBe(5);
    expect(u.setCompMode(2, 'ISO').ok).toBe(true);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(p.dc('XV-11006').pv).toBe(0);
    expect(u.isolated(2)).toBe(false); // schuif V-11561 nog open
    p.dc('V-11561').setSp(0);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(u.isolated(2)).toBe(true);
    expect(u.setCompMode(2, 'IN').ok).toBe(true);
    p.dc('V-11561').setSp(1);
    for (let t = 0; t < 60; t++) p.tick(1);
    expect(w.fgt.baghouse.out.inService).toBe(6);
    expect(p.dc('M-11003').pv).toBe(1);
  }, 300000);

  it('persluchtuitval (PAL-11009): de reiniging gaat in HOLD, ΔP loopt op; na herstel gaat ze verder', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.fgtu;
    u.initiateClean();
    for (let t = 0; t < 30; t++) p.tick(1);
    u.setAirLoss(true);
    let hold = false;
    for (let t = 0; t < 600; t++) { p.tick(1); if (u.cleaning.hold) hold = true; }
    expect(hold).toBe(true);
    const pulses = u.cleaning.pulses;
    u.setAirLoss(false);
    for (let t = 0; t < 120; t++) p.tick(1);
    expect(u.cleaning.pulses).toBeGreaterThan(pulses);
  }, 300000);

  it('C&E: T-10001 vol → V-10003 stopt → asafvoer valt stil, trechters lopen vol, de afvalvoeding wordt geblokkeerd', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, r = w.fgt.residue;
    r.init(0.95, { ash: 1 }, 40000, 130);
    w.fgtu.transferLine.forceStop();
    w.fgtu.recircLine.forceStop();
    w.fgtu.initiateClean();
    for (let t = 0; t < 1800; t++) p.tick(1);
    expect(p.dc('M-11009').pv).toBe(0);
    expect(Math.max(...w.fgt.baghouse.out.hopperLevel)).toBeGreaterThan(1);
    expect(w.fgtu.releaseBlock() ?? '').toContain('T-10001');
    expect(w.feedBlockReason() ?? '').toContain('T-10001');
  }, 300000);

  it('HGF STOP gaat pas door als de ID-fan stilstaat (C5); FORCED STOP zet alles naar stap 0; START vanuit koud volgt de AE-stappen', () => {
    const w = buildKilnWorld('cold'); const p = w.plant, u = w.fgtu;
    for (let t = 0; t < 5; t++) p.tick(1);
    expect(u.hgf.step).toBe(1);
    expect(u.hgfStart().ok).toBe(true);
    const seen: number[] = [];
    for (let t = 0; t < 120; t++) { p.tick(1); if (!seen.includes(u.ash.step)) seen.push(u.ash.step); }
    expect(seen.slice(0, 5)).toEqual([1, 2, 3, 5, 6]);
    expect(u.hgf.step).toBe(4);
    // koude plant: ID-fan draait → STOP wacht
    u.hgf.stop();
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(u.hgf.step).toBe(w.k.fIdf.running ? 4 : 5);
    u.hgf.forcedStop();
    p.tick(1);
    expect(u.ash.step).toBe(0);
    expect(u.hgf.clear).toBe(false);
  }, 300000);
});
