import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';

describe('Kalkopslag en -dosering LSD/LSF volgens FD 2181-439-CL-02.9', () => {
  it('warme plant: lijn A doseert in stap 7, FIC-16021 in CAS van theoretische behoefte + HCl-correctie', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, l = w.fgtu.lime;
    for (let t = 0; t < 600; t++) p.tick(1);
    expect(l.lines[0].step).toBe(7);
    expect(l.selection).toBe('A');
    const fic = p.pid('FIC-16021');
    expect(fic.actual).toBe('CAS');
    expect(Math.abs(p.ai('FI-16021').pv - fic.sp)).toBeLessThan(0.15 * fic.sp + 5);
    expect(p.ai('FY-16021').pv).toBeGreaterThan(20);
    expect(w.fgt.reactor.inputs.lime * 3600).toBeGreaterThan(20);
  }, 300000);

  it('lijnfout A (blower valt uit) → automatische omschakeling naar B; faalt B ook → "No lime dosing"', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, l = w.fgtu.lime;
    for (let t = 0; t < 10; t++) p.tick(1);
    p.dc('M-16025A').tripNow();
    for (let t = 0; t < 5; t++) p.tick(1);
    expect(l.lines[0].failed).toBe(true);
    expect(l.selection).toBe('B');
    for (let t = 0; t < 200; t++) p.tick(1);
    expect(l.lines[1].step).toBe(7);
    expect(p.ai('FI-16022B').pv).toBeGreaterThan(10);
    p.dc('M-16025B').tripNow();
    for (let t = 0; t < 5; t++) p.tick(1);
    expect([...p.alarms.alarms.values()].some((a) => a.def.param === 'NO_LIME' && a.active)).toBe(true);
    expect(w.fgt.lime.out.delivered).toBe(0);
  }, 300000);

  it('trechtervulling: lege doseertrechter → bodemvibrator en beluchting; brugvorming in de silo → "blockage"-alarm na 180 s', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, L = w.fgt.lime;
    L.hopper = 0.1 * L.cfg.hopperCap;
    for (let t = 0; t < 20; t++) p.tick(1);
    expect(p.dc('M-16020').pv).toBe(1);
    for (let t = 0; t < 300; t++) p.tick(1);
    expect(L.out.hopperPct).toBeGreaterThan(15); // FD: vibrator tot LS-16010 weer product ziet
    L.hopper = 0; L.inputs.bridging = true;
    for (let t = 0; t < 200; t++) p.tick(1);
    expect([...p.alarms.alarms.values()].some((a) => a.def.param === 'BLOCKAGE' && a.active)).toBe(true);
  }, 300000);

  it('LSF: vrachtwagen + START → knijpklep open, silo vult; STOP → oranje, na LSF.TIMER2 weer rood', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, l = w.fgtu.lime, L = w.fgt.lime;
    l.truckArrives();
    expect(l.lsf.start().ok).toBe(true);
    const s0 = L.out.siloKg;
    for (let t = 0; t < 300; t++) p.tick(1);
    expect(l.lsf.step).toBe(2);
    expect(l.lsf.lamp).toBe('green');
    expect(L.out.siloKg - s0).toBeGreaterThan(1000);
    l.lsf.stop();
    for (let t = 0; t < 20; t++) p.tick(1);
    expect(l.lsf.lamp).toBe('orange');
    expect(p.dc('HV-16001').pv).toBe(0);
    for (let t = 0; t < 120; t++) p.tick(1);
    expect(l.lsf.lamp).toBe('red');
  }, 300000);
});
