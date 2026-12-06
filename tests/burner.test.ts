import { describe, expect, it } from 'vitest';
import { SupportBurner } from '../src/model/process/burner/supportBurner';
import { FuelLibrary } from '../src/model/process/thermo/fuel';
import { DESIGN } from '../src/model/process/plant/design';

const lib = new FuelLibrary();
const mk = (): SupportBurner => new SupportBurner(DESIGN.burners.kbu, () => lib.get('NG'));
const run = (b: SupportBurner, s: number, T = 20): void => {
  for (let i = 0; i < s * 10; i++) b.step(0.1, T, 101325);
};

describe('steunbrander – fysica voor het BMS (FD part 10)', () => {
  it('lektest 1: alleen HV-x006 open → geen drukopbouw tussen de kleppen; lekkende HV-x004 → > 50 mbar', () => {
    const b = mk();
    b.hv2.cmd = 1;
    run(b, 30);
    expect(b.pV1).toBeLessThan(0.05);
    const c = mk();
    c.setMalfunction('leakHV1', 2e-6);
    c.hv2.cmd = 1;
    run(c, 30);
    expect(c.pV1).toBeGreaterThan(0.05);
  });
  it('lektest 2: HV-x004 open en weer dicht → druk blijft > 250 mbar; lekkende HV-x006 → druk zakt', () => {
    const b = mk();
    b.hv1.cmd = 1;
    run(b, 5);
    b.hv1.cmd = 0;
    run(b, 30);
    expect(b.pV1).toBeGreaterThan(0.25);
    const c = mk();
    c.setMalfunction('leakHV2', 5e-6);
    c.setMalfunction('leakTV', 5e-6);
    c.hv1.cmd = 1;
    run(c, 5);
    c.hv1.cmd = 0;
    run(c, 30);
    expect(c.pV1).toBeLessThan(0.25);
  });
  it('ontsteking: piloot → hoofdvlam, scanner meldt de vlam', () => {
    const b = mk();
    b.airKgs = 0.6;
    b.hvp1.cmd = b.hvp2.cmd = 1;
    b.ignite = true;
    run(b, 3);
    expect(b.pilotFlame).toBe(true);
    expect(b.pilotDetected).toBe(true);
    b.hv1.cmd = b.hv2.cmd = 1;
    b.tv.cmd = 0.3;
    b.ignite = false;
    run(b, 10);
    expect(b.mainFlame).toBe(true);
    expect(b.intensity).toBeGreaterThan(30);
    expect(b.flowNm3h).toBeGreaterThan(50);
    expect(b.qFire).toBeGreaterThan(400);
  });
  it('defecte piloot: gas zonder vlam in een koude oven → onverbrand gas (explosierisico)', () => {
    const b = mk();
    b.setMalfunction('pilotFail', 1);
    b.airKgs = 0.6;
    b.hvp1.cmd = b.hvp2.cmd = 1;
    b.ignite = true;
    b.hv1.cmd = b.hv2.cmd = 1;
    b.tv.cmd = 0.3;
    run(b, 10);
    expect(b.mainFlame).toBe(false);
    expect(b.unburntKg).toBeGreaterThan(0.05);
    // hete kamer (> 750 °C): spontane ontsteking zonder piloot
    run(b, 2, 900);
    expect(b.mainFlame).toBe(true);
  });
  it('vlamscanner-malfunctie: ziet niets ondanks vlam (valse vlamuitval)', () => {
    const b = mk();
    b.airKgs = 0.6;
    b.hvp1.cmd = b.hvp2.cmd = 1;
    b.ignite = true;
    run(b, 3);
    b.hv1.cmd = b.hv2.cmd = 1;
    b.tv.cmd = 0.3;
    run(b, 10);
    b.setMalfunction('scanner', 1);
    run(b, 1);
    expect(b.mainFlame).toBe(true);
    expect(b.intensity).toBe(0);
  });
});
