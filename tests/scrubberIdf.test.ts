import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { IDF_PROT } from '../src/controller/idFanUnit';

/** PD-0012 (GGH1, quench, caustic scrubber, T-12001) en PD-0014 (ID-fan met HS-motor, schouw) */
describe('scrubber PD-0012 + ID fan / stack PD-0014', () => {
  it('warme installatie: GGH1 warmt het schone gas op, scrubber en HS-motor in normaal bedrijf', () => {
    const w = buildKilnWorld('hot'); const p = w.plant;
    const v = (t: string) => p.ai(t).pv;
    for (let t = 0; t < 900; t++) p.tick(1);
    // GGH1: ruw gas gekoeld vóór de quench, schoon gas boven het dauwpunt
    expect(v('TIA-12001')).toBeLessThan(w.fgt.at.baghouse.t - 25);
    expect(v('TIA-12005')).toBeGreaterThan(90);
    expect(v('TIA-12005')).toBeLessThan(140);
    expect(w.fgt.ggh.out.duty).toBeGreaterThan(300);
    // scrubber
    expect(Math.abs(p.pid('AICA-12004').pv - 7)).toBeLessThan(0.8);
    expect(v('LICAS-12004')).toBeGreaterThan(45);
    expect(v('LICAS-12004')).toBeLessThan(85);
    expect(w.fgtu.scrub.emergency.active).toBe(false);
    expect(v('FSA-12003')).toBeGreaterThan(40);
    expect(p.pid('FIC-12005').pv).toBeGreaterThanOrEqual(0.4); // noot 3: minimumspui
    expect(v('AI-14006')).toBeLessThan(w.fgt.cfg.limits.HCl);
    // HS-motor: stroom en vermogen consistent, bewaking gezond
    const hv = w.idfu.hv;
    expect(v('II-14001')).toBeGreaterThan(0.3 * hv.iN);
    expect(v('II-14001')).toBeLessThan(hv.iN);
    // (de FGT stapt om de 2 s: het asvermogen schommelt licht van tik tot tik → vergelijking met marge)
    expect(hv.out.pEl).toBeGreaterThan(0.85 * w.k.fIdf.power);
    expect(hv.out.pEl).toBeLessThan(w.k.fIdf.power * 1.25 + 10);
    expect(Math.abs(v('JI-14001') - hv.out.pEl)).toBeLessThan(10);
    const pCalc = (Math.sqrt(3) * hv.out.voltage * hv.out.current * hv.out.cosPhi);
    expect(Math.abs(pCalc - hv.out.pEl)).toBeLessThan(2);
    for (const t of ['TIA-14001', 'TIA-14002']) expect(v(t)).toBeLessThan(IDF_PROT.tBrgH);
    expect(v('TIA-14003')).toBeLessThan(IDF_PROT.tWdgH);
    expect(v('VIA-14002')).toBeLessThan(IDF_PROT.vibH);
    expect(Math.abs(p.pid('SIC-14001').pv - p.pid('PIC-02006').out)).toBeLessThan(5);
  }, 300000);

  it('ventilatorlager HH (TIA-14002) → M-14001 trip; herstart pas na afkoelen (permissive)', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.idfu;
    for (let t = 0; t < 60; t++) p.tick(1);
    u.hv.out.tBrgFan = 110;
    let tripT = -1;
    for (let t = 0; t < 30 && tripT < 0; t++) { p.tick(1); if (u.motor.position < 0.5 || u.motor.sp === 0) tripT = t; }
    expect(tripT).toBeGreaterThanOrEqual(IDF_PROT.delay - 1);
    expect(u.lastTrip.text).toMatch(/Bearing/);
    for (let t = 0; t < 30; t++) p.tick(1);
    expect(w.k.fIdf.running).toBe(false);
    // lager nog te warm → start wordt geweigerd
    u.hv.out.tBrgFan = 110;
    u.motor.setSp(1);
    for (let t = 0; t < 10; t++) { u.hv.out.tBrgFan = 110; p.tick(1); }
    expect(u.running()).toBe(false);
  }, 300000);

  it('HS-startregel: na 2 starts met een warme motor volgt een restart inhibit', () => {
    const w = buildKilnWorld('hot'); const p = w.plant, u = w.idfu;
    for (let t = 0; t < 30; t++) p.tick(1);
    const cycle = (): void => {
      u.motor.setSp(0);
      for (let t = 0; t < 40; t++) p.tick(1);
      u.motor.setSp(1);
      for (let t = 0; t < 40; t++) p.tick(1);
    };
    u.hv.out.tWinding = 120; // warm (geen HH)
    cycle(); cycle();
    expect(u.hv.out.startsLastHour).toBe(2);
    u.motor.setSp(0);
    for (let t = 0; t < 40; t++) p.tick(1);
    expect(u.inhibit()).not.toBeNull();
    u.motor.setSp(1);
    for (let t = 0; t < 20; t++) p.tick(1);
    expect(u.running()).toBe(false);
  }, 300000);
});
