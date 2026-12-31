import { beforeAll, describe, expect, it } from 'vitest';
import { coldPlant, normalOperation, runWith } from '../src/model/process/plant/modelRuns';
import type { RotaryKilnPlant } from '../src/model/process/plant/plant';
import type { BasicControl } from '../src/model/process/plant/basicControl';

describe('normaal bedrijf (OXI, 3000 kg/h vast afval + 300 kg/h HiCal in de SCC)', () => {
  let p: RotaryKilnPlant;
  let c: BasicControl;
  beforeAll(() => {
    ({ p, c } = normalOperation());
  });
  it('energiebalans sluit binnen 1 % over één uur', () => {
    p.resetAudit();
    runWith(p, c, 3600);
    const a = p.auditError();
    expect(Math.abs(a.rel)).toBeLessThan(0.01);
  });
  it('bedrijfspunt binnen de ontwerpvensters', () => {
    const k = p.kpi;
    expect(k.kilnPressure).toBeGreaterThan(-2.5);
    expect(k.kilnPressure).toBeLessThan(0); // onderdruk
    expect(k.kilnFrontT).toBeGreaterThan(650);
    expect(k.kilnOutT).toBeGreaterThan(900);
    expect(k.kilnOutT).toBeLessThan(1250);
    expect(k.sccT).toBeGreaterThan(1050);
    expect(k.sccResidence).toBeGreaterThan(2); // ontwerpregel: min. 2 s in de effectieve zone
    expect(p.sccCompliant(1050)).toBe(true);
    expect(k.sccO2wet).toBeGreaterThan(4);
    expect(k.sccO2wet).toBeLessThan(13);
    expect(k.sccCOppm).toBeLessThan(10);
    expect(k.ashLOI).toBeLessThan(5);
    expect(k.flameFront).toBeLessThan(6); // vuur in de eerste helft van de kiln
    expect(k.holdingRateBrunner).toBeGreaterThan(7.5);
    expect(k.holdingRateBrunner).toBeLessThan(15);
    expect(k.wacLevel).toBeGreaterThan(40);
  });
  it('alle AI/DI-tags leveren eindige waarden; AI-tags niet schrijfbaar', () => {
    for (const io of p.io.values()) {
      const v = io.get();
      if (typeof v === 'number') expect(Number.isFinite(v), io.tag).toBe(true);
    }
    expect(() => p.write('145TT-2201', 5)).toThrow();
    expect(p.io.size).toBeGreaterThan(150);
  });
  it('2oo3-transmitters: drie metingen dicht bij elkaar, malfunctie "faal hoog" → buiten bereik', () => {
    const a = p.num('145TT-2301');
    const b = p.num('145TT-2302');
    expect(Math.abs(a - b)).toBeLessThan(15);
    p.setMalfunction('145TT-2302', 'fail', 3);
    expect(p.num('145TT-2302')).toBeGreaterThan(1600);
    expect(p.tx.get('145TT-2302')!.bad).toBe(true);
    p.setMalfunction('145TT-2302', 'fail', 0);
  });
});

describe('storingen en dynamiek', () => {
  it('trip KCA-ventilator → kiln reducerend (REDU), CO en onverbrande energie naar de SCC', () => {
    const { p, c } = normalOperation(2.5);
    p.setMalfunction('145M007.1', 'trip', 1);
    runWith(p, c, 300);
    expect(p.read('145M007.1.sI')).toBe(false);
    expect(p.kiln.lambdaOut).toBeLessThan(1.05);
    expect(p.kiln.coOut).toBeGreaterThan(10000);
    expect(p.kiln.chemOut).toBeGreaterThan(2000);
  });
  it('trip ID-fan → overdruk in de kiln (rookgas ontsnapt)', () => {
    const { p, c } = normalOperation(2.5);
    p.setMalfunction('145M112.1', 'trip', 1);
    let maxP = -99;
    runWith(p, c, 60, () => (maxP = Math.max(maxP, p.num('145PT-2204'))));
    expect(maxP).toBeGreaterThan(5);
  });
  it('lek in de ontslakker + suppletieklep dicht → waterslot weg → valse lucht koelt de SCC', () => {
    const { p, c } = normalOperation(2.5);
    const t0 = p.kpi.sccT;
    p.setMalfunction('WAC', 'lvStuck', 1);
    p.setMalfunction('WAC', 'drainLeak', 15);
    runWith(p, c, 3600);
    expect(p.wac.level).toBeLessThan(p.wac.cfg.sealLevel);
    expect(p.oWac.m).toBeGreaterThan(1);
    expect(p.kpi.sccT).toBeLessThan(t0 - 100);
  });
  it('samenstelling tijdens bedrijf wijzigen: natter afval → minder vermogen, slechtere uitbrand', () => {
    const { p, c } = normalOperation(2.5);
    const mw0 = p.kpi.thermalMWavg;
    const loi0 = p.kpi.ashLOI;
    p.fuels.setFromLHV('SW1', 8, 45, 15);
    runWith(p, c, 7200);
    expect(p.kpi.thermalMWavg).toBeLessThan(mw0 - 2);
    expect(p.kpi.ashLOI).toBeGreaterThan(loi0);
  });
  it('pakket met solventresidu → temperatuurpiek en O2-dip', () => {
    const { p, c } = normalOperation(2.5);
    const t0 = p.kpi.kilnOutT;
    const o0 = p.kpi.sccO2wet;
    p.ram.addPackage('PKG', 200);
    let maxT = 0;
    let minO2 = 99;
    runWith(p, c, 900, () => {
      maxT = Math.max(maxT, p.kpi.kilnOutT);
      minO2 = Math.min(minO2, p.kpi.sccO2wet);
    });
    expect(maxT).toBeGreaterThan(t0 + 80);
    expect(minO2).toBeLessThan(o0 - 2);
  });
  it('vloeistoflans kiln: debiet volgt setpoint; verstopping → druk omhoog, debiet omlaag', () => {
    const { p, c } = normalOperation(2.5);
    c.lanceSp.LHK = 400;
    runWith(p, c, 300);
    expect(p.num('145FT-3201')).toBeGreaterThan(370);
    const p0 = p.num('145PT-3202');
    p.setMalfunction('LHK', 'plug', 0.7);
    runWith(p, c, 120);
    expect(p.num('145PT-3202')).toBeGreaterThan(p0);
    expect(p.lances[0].kgh).toBeLessThan(400);
  });
  it('slechte verneveling SCC-lans → druppels in de ontslakker', () => {
    const { p, c } = normalOperation(2.5);
    p.setMalfunction('LHS', 'atomLoss', 0.9);
    runWith(p, c, 600);
    expect(p.acc.dripsScc).toBeGreaterThan(20);
  });
});

describe('mechanica en koude installatie', () => {
  it('RAM: hydraulische vergrendeling AA – pusher niet voorbij intermediate zolang de kiln-deur dicht is', () => {
    const { p } = coldPlant();
    p.write('145P-2121.O', true);
    p.write('145M002.OUT', true);
    p.run(30, 1);
    expect(p.ram.pusher).toBeCloseTo(p.ram.cfg.intermediate, 2);
    expect(p.read('145M002.I3')).toBe(false);
    p.write('145M003.OPEN', true);
    p.run(30, 1);
    expect(p.read('145M002.I3')).toBe(true);
  });
  it('RAM: kiln-deur en valdeuren tegelijk open (lokaal) → grote valse-luchtinlaat', () => {
    const { p } = coldPlant();
    p.write('145P-2121.O', true);
    p.write('145M003.OPEN', true);
    p.write('145M001.OPEN', true);
    p.run(20, 1);
    expect(p.ram.airAv).toBeGreaterThan(1);
  });
  it('kiln met één motor start niet vanuit stilstand; stilstand bij hete kiln telt als vervormingsrisico', () => {
    const { p } = coldPlant();
    p.setMalfunction('KILN.DRIVE', 'trip2', 1);
    p.write('145M004.1.O', true);
    p.write('145M004.RV', 40);
    p.run(120, 1);
    expect(p.drive.rpm).toBe(0);
    p.preheat();
    p.run(600, 1);
    expect(p.kiln.hotStopTime).toBeGreaterThan(300);
  });
  it('koude oven: brandergas zonder vlam → brandbaar mengsel (%LEL) in de kiln', () => {
    const { p } = coldPlant();
    p.write('145M112.1.O', true);
    p.write('145M112.1.RV', 20);
    p.write('145M005.1.O', true);
    p.write('145M005.1.RV', 20);
    p.setMalfunction('KBU', 'pilotFail', 1);
    for (const t of ['145HV-3004.O', '145HV-3006.O']) p.write(t, true);
    p.write('145TV-3008.O', 60);
    p.run(120, 1);
    expect(p.kbu.mainFlame).toBe(false);
    expect(p.kpi.lelKiln).toBeGreaterThan(10);
  });
});
