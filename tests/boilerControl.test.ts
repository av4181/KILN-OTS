/**
 * Ketel in de Struga-wereld: water-/stoomkringloop (waterSteam.ts) gekoppeld aan de SCC, DCS-units PID 0007 / 0008
 * (bfwUnit.ts, boilerUnit.ts), SIS-trips naar de noodschoorsteen en de DCS-startvoorwaarde van de branders.
 */
import { describe, expect, it } from 'vitest';
import { buildKilnWorld, setBoilerOff, ID_FAN_SIS_MIN } from '../src/controller/kilnWorld';
import { WaterSteamCycle, B14_WATER_STEAM } from '../src/model/process/boiler/waterSteam';
import { BlowdownVessel } from '../src/model/process/boiler/blowdown';
import { Deaerator } from '../src/model/process/boiler/deaerator';
import { validateBoiler } from '../src/model/process/boiler/config';
import { composition } from '../src/model/process/thermo/gasTransport';
import { MW_VEC, NS } from '../src/model/process/thermo/thermo';
import * as Wt from '../src/model/process/thermo/water';

function gas(kg: number, t: number) {
  const x = composition({ N2: 0.7, O2: 0.07, CO2: 0.09, H2O: 0.1388, HCl: 0.0008, SO2: 0.0004 });
  let mw = 0;
  for (let i = 0; i < NS; i++) mw += x[i] * MW_VEC[i];
  return { n: x.map((v) => (v * kg) / mw), t };
}

describe('fysica: inspuitkoeler, ontgasserverwarming, spuivat met niveaugeregelde afvoer', () => {
  it('B14 is geldig met de inspuitkoeler na SH1 (stoomconditionering)', () => {
    expect(validateBoiler(B14_WATER_STEAM.boiler).errors).toEqual([]);
  });
  it('inspuiting verlaagt de exporttemperatuur; de trommel levert stoom = export − inspuiting', () => {
    const c = new WaterSteamCycle(B14_WATER_STEAM);
    const g = gas(9.5, 1150);
    Object.assign(c.inputs, { bfwPumps: [true, false], transferPumps: [true, false], xv08001: true, xv08002: true, pcv08001: 0.45, pcv07002: 0.4, fcv08001: 0.5, tcv08012: 0 });
    c.initHot(g);
    for (let k = 0; k < 60; k++) c.step(1, g);
    const t0 = c.boiler.out.steam.t;
    c.inputs.tcv08012 = 0.6;
    for (let k = 0; k < 60; k++) c.step(1, g);
    const o = c.boiler.out;
    expect(c.flows.spray).toBeCloseTo(0.6 * (B14_WATER_STEAM.boiler.steam.sprayMax ?? 0), 6);
    expect(o.steam.t).toBeLessThan(t0 - 3);
    // stoomzijdige massabalans: afsluiterdebiet = trommelstoom + inspuiting
    expect(o.steam.m).toBeGreaterThan(c.flows.spray);
  });
  it('zonder voedingswaterpomp geen voeding en geen inspuiting', () => {
    const c = new WaterSteamCycle(B14_WATER_STEAM);
    const g = gas(9.5, 1150);
    Object.assign(c.inputs, { bfwPumps: [false, false], xv08001: true, pcv08001: 0.45, fcv08001: 1, tcv08012: 1 });
    c.initHot(g);
    for (let k = 0; k < 20; k++) c.step(1, g);
    expect(c.boiler.out.feedwater.m).toBe(0);
    expect(c.flows.spray).toBe(0);
  });
  it('ontgasser: verwarmingsstoom (TCV-07003) warmt koud water op', () => {
    const da = new Deaerator(B14_WATER_STEAM.deaerator);
    da.initCold(20);
    da.inputs.pegSupply = { p: 5, h: Wt.h(5, 160) };
    da.inputs.heatValve = 1;
    for (let k = 0; k < 600; k++) da.step(1);
    expect(da.out.bfwT).toBeGreaterThan(28); // ≈ 10 m³ water: ±0,27 kg/s stoom geeft ±1 K/min
    expect(da.out.heat).toBeGreaterThan(0.2);
  });
  it('spuivat: afvoerklep houdt het niveau, de koelspiraal koelt zonder massa toe te voegen', () => {
    const bdv = new BlowdownVessel(B14_WATER_STEAM.blowdownVessel, 90);
    const H = B14_WATER_STEAM.blowdownVessel.height;
    const inflow = [{ m: 0.05, h: 1087 }];
    let ix = 0.2;
    for (let k = 0; k < 3600; k++) {
      const e = bdv.out.level / H - 0.5;
      ix = Math.min(1, Math.max(0, ix + 0.002 * e));
      bdv.step(1, inflow, 1, Math.min(1, Math.max(0, ix + 2 * e)));
    }
    expect(Math.abs(bdv.out.level / H - 0.5)).toBeLessThan(0.1);
    expect(bdv.out.cooling).toBe(0);
    expect(bdv.out.coilQ).toBeGreaterThan(0);
    expect(bdv.out.t).toBeLessThan(95);
  });
});

describe('Struga warm: ketel in bedrijf met de DCS-regelingen (PID 0007 / 0008)', () => {
  const w = buildKilnWorld('hot');
  const p = w.plant;
  it('stabiel: trommelniveau en -druk op SP, driepuntsregeling, ontgasser op druk, export naar de rendering', () => {
    for (let i = 0; i < 600; i++) p.tick(1);
    const o = w.ws.boiler.out;
    expect(w.boiler.threeElement()).toBe(true);
    expect(Math.abs(o.drum.levelMm)).toBeLessThan(80);
    expect(Math.abs(p.pid('PICAS-08001B').pv - 39.5)).toBeLessThan(0.6);
    expect(Math.abs(p.pid('PICA-07007').pv - 0.4)).toBeLessThan(0.15);
    expect(3.6 * w.ws.flows.rendering).toBeGreaterThan(8);
    expect(Math.abs(p.pid('TIC-08012').pv - 256)).toBeLessThan(4);
    expect(w.ws.da.out.bfwT).toBeGreaterThan(105);
    expect(w.boiler.trip()).toBeNull();
    expect(w.sccu.release.latched).toBe(false);
    // de ID-fan-zijde ziet de echte ketelui­tlaat
    expect(Math.abs(w.k.boilerOutT - o.gas.tOut)).toBeLessThan(30);
    expect(w.k.boilerOutT).toBeGreaterThan(300);
  });
  it('uitval voedingswaterpomp A: reservepomp B start automatisch, geen ketelbeveiliging', () => {
    p.dc('P-07005A').tripNow();
    for (let i = 0; i < 300; i++) p.tick(1);
    expect(p.dc('P-07005B').pv).toBe(1);
    expect(w.boiler.trip()).toBeNull();
    expect(w.ws.boiler.out.drum.levelMm).toBeGreaterThan(-150);
  });
  it('geen voedingswater meer: trommelniveau laag-laag (2oo3) → SIS opent de noodschoorsteen, branders trippen', () => {
    p.dc('P-07005B').tripNow();
    let t = 0;
    for (; t < 3000 && !w.sccu.release.latched; t++) p.tick(1);
    expect(w.sccu.release.latched).toBe(true);
    expect(w.sccu.release.cause).toContain('LIAS-08012');
    for (let i = 0; i < 30; i++) p.tick(1);
    expect(w.rk.seq.tripped || w.rk.seq.step < 20).toBe(true);
    expect(w.k.xvRelease.pos).toBeGreaterThan(0.9);
  });
});

describe('Struga koud: ketel buiten bedrijf blokkeert de branderstart (DCS) tot de trommel gevuld is', () => {
  const w = buildKilnWorld('cold');
  const p = w.plant;
  setBoilerOff(w);
  for (let i = 0; i < 5; i++) p.tick(1);
  it('trommel onder AL: startvoorwaarde niet vervuld, ook in de BMS-lijst', () => {
    expect(w.boiler.startPermit()).toBe(false);
    const ex = w.rk.seq.extraPermissives.find((x) => x.text.includes('LICAS-08001'));
    expect(ex?.ok()).toBe(false);
  });
  it('vullen met P-07005A, LICAS-08002 AUTO en FIC-07001 CAS → startvoorwaarde vrij', () => {
    expect(p.dc('P-07001A').setSp(1).ok).toBe(true);
    p.pid('LICAS-07003').setMode('AUTO');
    expect(p.dc('P-07005A').setSp(1).ok).toBe(true);
    p.pid('FIC-07001').setMode('CAS');
    p.pid('LICAS-08002').setMode('AUTO');
    for (let i = 0; i < 10; i++) p.tick(1); // pomp loopt: FIC-07001 uit LO, LICAS-08002 in AUTO
    expect(p.pid('LICAS-08002').setSp(0).ok).toBe(true); // in MAN volgde het SP de PV
    for (let i = 0; i < 3000 && !w.boiler.startPermit(); i++) p.tick(1);
    expect(w.boiler.startPermit()).toBe(true);
    expect(w.boiler.threeElement()).toBe(false);
    expect(w.boiler.trip()).toBeNull();
    // geen automatische start van de reservepomp bij een normale start
    expect(p.dc('P-07005B').sp).toBe(0);
  });
});

describe('ID-fan bij SIS-trip', () => {
  it('valt terug naar het minimale toerental en neemt na reset stootvrij over', () => {
    const w = buildKilnWorld('hot'); const pic = w.plant.pid('PIC-02006');
    for (let t = 0; t < 30; t++) w.plant.tick(1);
    w.sccu.release.test = true;
    for (let t = 0; t < 120; t++) w.plant.tick(1);
    expect(w.sccu.release.latched).toBe(true);
    expect(pic.out).toBeCloseTo(ID_FAN_SIS_MIN, 5);
    expect(w.k.fIdf.speed).toBeLessThan(0.3);
    expect(w.ws.boiler.out.gas.m).toBeLessThan(7); // was ~19 kg/s zonder terugval
    w.sccu.release.test = false; w.sccu.release.latched = false; w.sccu.release.cause = null;
    w.plant.tick(1);
    expect(Math.abs(pic.out - ID_FAN_SIS_MIN)).toBeLessThan(5); // stootvrij
    for (let t = 0; t < 60; t++) w.plant.tick(1);
    expect(pic.out).toBeGreaterThan(ID_FAN_SIS_MIN); // kilndruk positief → regelaar trekt weer op
  });
});

describe('LICAS-08002 SP in IMAN', () => {
  it('SP schrijfbaar met target AUTO terwijl FIC-07001 nog niet in CAS staat', () => {
    const w = buildKilnWorld('cold'); setBoilerOff(w); const p = w.plant;
    p.tick(1); p.pid('LICAS-08002').setMode('AUTO'); p.tick(1); p.tick(1);
    expect(p.pid('LICAS-08002').actual).not.toBe('AUTO');
    expect(p.pid('LICAS-08002').setSp(0).ok).toBe(true);
    expect(p.pid('LICAS-08002').sp).toBe(0);
    p.pid('LICAS-08002').setMode('MAN'); p.tick(1);
    expect(p.pid('LICAS-08002').setSp(0).ok).toBe(false);
  });
});
