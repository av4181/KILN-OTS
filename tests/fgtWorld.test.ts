/** Rookgasreiniging gekoppeld aan de plant: ketelgas → FGT → ID-fan, DCS-regelingen en SIS. */
import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';

describe('FGT in de warme plant', () => {
  it('stabiel: GCT ~195 °C, emissies binnen de grenzen, kilndruk geregeld, FGT-drukval zit in het gasnetwerk', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    for (let t = 0; t < 1200; t++) p.tick(1);
    const e = w.fgt.emissions('stack');
    const lim = w.fgt.cfg.limits;
    expect(e.HCl).toBeLessThan(lim.HCl);
    expect(e.SOx).toBeLessThan(lim.SOx);
    expect(e.dust).toBeLessThan(lim.dust);
    expect(e.PCDD).toBeLessThan(0.1);
    expect(p.ai('TIAS-46001').pv).toBeGreaterThan(185);
    expect(p.ai('TIAS-46001').pv).toBeLessThan(205);
    expect(p.pid('PIC-02006').pv).toBeLessThan(-0.2);
    expect(p.pid('PIC-02006').pv).toBeGreaterThan(-2);
    // drukval boilerui­tlaat → ID-fan = FGT-drukval (±10 %)
    const dpNet = (w.k.nBoil.p - w.k.nIdf.p);
    expect(Math.abs(dpNet / w.fgt.dp - 1)).toBeLessThan(0.1);
    // de ID-fan zuigt nat, koud gas: dichter dan het ketelgas
    expect(w.k.nIdf.rho).toBeGreaterThan(w.k.nBoil.rho);
    expect(w.sccu.release.latched).toBe(false);
  }, 300000);

  it('quench- en scrubberpompen uit: noodwater houdt de quench onder 95 °C (geen FRP-trip)', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    for (let t = 0; t < 60; t++) p.tick(1);
    for (const d of [...w.fgtu.quenchPumps, ...w.fgtu.scrubberPumps]) d.setSp(0);
    let maxT = 0;
    for (let t = 0; t < 300; t++) { p.tick(1); maxT = Math.max(maxT, w.fgt.scrubber.out.tQuenchOut); }
    expect(w.fgt.scrubber.inputs.emergency).toBe(1);
    expect(maxT).toBeLessThan(w.fgt.cfg.scrubber.quench.frpMax + 5);
    expect(w.fgtu.trip()).toBeNull();
  }, 300000);

  it('GCT-water weg (TICAS-46001 in MAN 0 %): uitlaat stijgt, noodwater grijpt in boven 250 °C', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const tic = p.pid('TICAS-46001');
    tic.setMode('MAN');
    p.tick(1);
    tic.setOut(0);
    let maxT = 0;
    for (let t = 0; t < 600; t++) { p.tick(1); maxT = Math.max(maxT, w.fgt.gct.out.tOut); }
    expect(maxT).toBeGreaterThan(230);
    expect(w.fgt.gct.inputs.emergency).toBe(1);
    expect(maxT).toBeLessThan(w.fgt.at.inlet.t);
  }, 300000);
});
