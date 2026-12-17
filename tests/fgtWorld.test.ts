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
    expect(p.pid('TICA-09006').pv).toBeGreaterThan(185);
    expect(p.pid('TICA-09006').pv).toBeLessThan(205);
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
    expect(w.fgt.scrubber.inputs.emergency).toBeGreaterThan(0.9); // T-12001 via XV-12001/12002 (UIC-12001)
    expect(w.fgtu.scrub.emergency.active).toBe(true);
    expect(maxT).toBeLessThan(w.fgt.cfg.scrubber.quench.frpMax + 5);
    expect(w.fgtu.trip()).toBeNull();
  }, 300000);

  it('lanswater weg (TICA-09006 in MAN 0 %): uitlaat EV-cooler stijgt, TIAS-09008 (2oo3) > 260 °C → noodschoorsteen', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const tic = p.pid('TICA-09006');
    tic.setMode('MAN');
    p.tick(1);
    tic.setOut(0);
    let maxT = 0;
    for (let t = 0; t < 900 && !w.sccu.release.latched; t++) { p.tick(1); maxT = Math.max(maxT, w.fgt.gct.out.tOut); }
    expect(maxT).toBeGreaterThan(260);
    expect(w.sccu.release.latched).toBe(true);
    expect(w.sccu.release.cause ?? '').toContain('TIAS-09008');
  }, 300000);

  it('T-09002: XV-09001 vult bij met industriewater, de persdruk staat op 7 barg', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    for (let t = 0; t < 1800; t++) p.tick(1);
    const lv = p.ai('LIAS-09001').pv;
    expect(lv).toBeGreaterThan(25);
    expect(lv).toBeLessThan(93); // overloop naar IPW op 92 %
    expect(Math.abs(p.pid('PICAS-09014').pv - 7)).toBeLessThan(0.5);
    expect(p.ai('FICA-09005').pv).toBeGreaterThan(0.1);
    // lans 1 in herstel: de andere drie nemen het over, temperatuur blijft geregeld
    w.fgt.qw.inputs.inService[0] = false;
    for (let t = 0; t < 600; t++) p.tick(1);
    expect(p.ai('FICA-09005').pv).toBeLessThan(0.01);
    expect(Math.abs(p.pid('TICA-09006').pv - 195)).toBeLessThan(8);
  }, 300000);
});
