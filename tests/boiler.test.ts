/** boiler/boiler.ts + config.ts + projects.ts + drum.ts – ontwerppunt, balansen en dynamica. */
import { describe, expect, it } from 'vitest';
import { WasteHeatBoiler, type GasInlet } from '../src/model/process/boiler/boiler';
import { REFERENCE_WHB, GENERIC_WHB } from '../src/model/process/boiler/projects';
import { validateBoiler, type BoilerCfg } from '../src/model/process/boiler/config';
import { composition } from '../src/model/process/thermo/gasTransport';
import { MW_VEC, NS, hFlow } from '../src/model/process/thermo/thermo';
import * as W from '../src/model/process/thermo/water';

function gas(kg: number, t: number, so2 = 0.0004): GasInlet {
  const x = composition({ N2: 0.7, O2: 0.07, CO2: 0.09, H2O: 0.1388, HCl: 0.0008, SO2: so2 });
  let mw = 0;
  for (let i = 0; i < NS; i++) mw += x[i] * MW_VEC[i];
  return { n: x.map((v) => (v * kg) / mw), t };
}
const DESIGN = gas(9.5, 1150);

/** eenvoudige niveauregeling (stoom + P-correctie) zoals een driecomponentenregeling, voor de tests */
function runControlled(b: WasteHeatBoiler, g: GasInlet, seconds: number, dt = 1, each?: (t: number) => void): void {
  for (let t = 0; t < seconds; t += dt) {
    const o = b.out;
    const want = o.steam.m * 1.01 - 0.004 * o.drum.levelMm;
    b.inputs.fwValve = Math.min(1, Math.max(0, b.inputs.fwValve + 0.05 * (want - o.feedwater.m)));
    b.step(dt, g);
    each?.(t);
  }
}

describe('configuratie', () => {
  it('beide projecten zijn geldig; ref. waarschuwt terecht voor een oververhitter achteraan', () => {
    const a = validateBoiler(REFERENCE_WHB);
    expect(a.errors).toEqual([]);
    expect(a.warnings.some((w) => w.includes('oververhitter'))).toBe(true);
    expect(validateBoiler(GENERIC_WHB).errors).toEqual([]);
  });
  it('fouten in een configuratie worden gemeld', () => {
    const bad: BoilerCfg = { ...GENERIC_WHB, steam: { ...GENERIC_WHB.steam, shOrder: ['SH1'] } };
    expect(validateBoiler(bad).errors.some((e) => e.includes('shOrder'))).toBe(true);
    const c0 = GENERIC_WHB.circulation.circuits[0];
    const bad2: BoilerCfg = { ...GENERIC_WHB, circulation: { ...GENERIC_WHB.circulation, circuits: [{ ...c0, segments: c0.segments.slice(1) }] } };
    expect(validateBoiler(bad2).errors.some((e) => e.includes('gesloten lus'))).toBe(true);
  });
});

describe('referentieketel: ontwerppunt (procesbeschrijving)', () => {
  const b = new WasteHeatBoiler(REFERENCE_WHB);
  b.initHot(DESIGN, { fwValve: 0.6, steamValve: 0.7, cbdValve: 0.25 });
  const o = b.out;
  it('rookgas 1150 °C → ≈ 360 °C uit, stoom 41 bara en 255–265 °C', () => {
    expect(o.gas.tOut).toBeGreaterThan(340);
    expect(o.gas.tOut).toBeLessThan(380);
    expect(o.drum.p).toBeGreaterThan(40);
    expect(o.drum.p).toBeLessThan(42);
    expect(o.steam.t).toBeGreaterThan(255);
    expect(o.steam.t).toBeLessThan(265);
    expect(o.steam.m * 3.6).toBeGreaterThan(13);
    expect(o.steam.m * 3.6).toBeLessThan(17);
  });
  it('energiebalans rookgaszijde sluit (Σ secties = enthalpieverschil gas)', () => {
    const dH = hFlow(DESIGN.n, DESIGN.t) - hFlow(DESIGN.n, o.gas.tOut);
    expect(Math.abs(o.gas.q / dH - 1)).toBeLessThan(0.005);
  });
  it('energiebalans waterzijde: verdamperwarmte = stoom × (h″ − h_vw) + spui (CBD-klep)', () => {
    const hfw = W.h(o.drum.p + 1, 109);
    const s = { hg: W.satVapour(o.drum.p).h, hf: W.satLiquid(o.drum.p).h };
    const m = o.steam.m;
    const bd = o.feedwater.blowdown;
    expect(bd / m).toBeGreaterThan(0.005); // CBD-orifice 5 mm bij 25 % lift ≈ 1 %
    expect(bd / m).toBeLessThan(0.02);
    expect(o.qEvaporator).toBeCloseTo(m * (s.hg - hfw) + bd * (s.hf - hfw), -1);
  });
  it('de lege trekken nemen de meeste warmte op (straling), de bundels de rest', () => {
    const [p1, p2] = o.sections;
    expect((p1.qGas + p2.qGas) / o.gas.q).toBeGreaterThan(0.6);
    expect(p1.alphaRad).toBeGreaterThan(5 * p1.alphaConv);
    expect(o.sections[2].alphaConv).toBeGreaterThan(o.sections[2].alphaRad);
  });
});

describe('referentieketel: dynamica', () => {
  it('stationair met niveauregeling; massabalans van de trommel sluit exact', () => {
    const b = new WasteHeatBoiler(REFERENCE_WHB);
    b.initHot(DESIGN, { fwValve: 0.6, steamValve: 0.7, cbdValve: 0.25 });
    const M0 = b.drum.M;
    let flow = 0;
    runControlled(b, DESIGN, 900, 1, () => {
      const o = b.out;
      flow += o.feedwater.m - o.steam.m - o.steam.psvDrum - o.feedwater.blowdown;
    });
    expect(b.drum.M - M0).toBeCloseTo(flow, 3);
    expect(Math.abs(b.out.drum.levelMm)).toBeLessThan(60);
    expect(b.out.drum.p).toBeGreaterThan(39.5);
    expect(b.out.drum.p).toBeLessThan(42.5);
    expect(b.out.circulation).not.toBeNull();
    expect(b.out.circulation!.circuits.every((c) => c.stable && !c.stagnant)).toBe(true);
  });
  it('zwelling: stoomafsluiter verder open → druk daalt, niveau stijgt eerst', () => {
    const b = new WasteHeatBoiler(REFERENCE_WHB);
    b.initHot(DESIGN, { fwValve: 0.6, steamValve: 0.5 });
    runControlled(b, DESIGN, 300);
    const p0 = b.out.drum.p;
    const l0 = b.out.drum.levelMm;
    b.inputs.steamValve = 1;
    let lMax = l0;
    for (let t = 0; t < 40; t++) {
      b.step(1, DESIGN); // zonder voedingswaterregeling
      lMax = Math.max(lMax, b.out.drum.levelMm);
    }
    expect(b.out.drum.p).toBeLessThan(p0 - 0.2);
    expect(lMax).toBeGreaterThan(l0 + 15); // zwelling door flashing in de stijgpijpen (met slip, Zivi: kleiner dan homogeen)
  });
  it('vervuiling verhoogt de uitlaattemperatuur; roetblazen verlaagt ze weer', () => {
    const b = new WasteHeatBoiler(REFERENCE_WHB);
    b.initHot(DESIGN, { fwValve: 0.6, steamValve: 0.7, cbdValve: 0.25 });
    b.sootblow();
    b.settle(DESIGN);
    const clean = b.out.gas.tOut;
    b.inputs.foulingSpeed = 3600 * 50; // 50 h per seconde
    runControlled(b, DESIGN, 30);
    const dirty = b.out.gas.tOut;
    expect(dirty).toBeGreaterThan(clean + 15);
    b.inputs.foulingSpeed = 1;
    b.sootblow();
    runControlled(b, DESIGN, 60);
    expect(b.out.gas.tOut).toBeLessThan(dirty - 10);
  });
  it('deellast: minder stoom, lagere uitlaat, hoger circulatiegetal', () => {
    const b = new WasteHeatBoiler(REFERENCE_WHB);
    b.initHot(DESIGN, { fwValve: 0.6, steamValve: 0.7, cbdValve: 0.25 });
    runControlled(b, DESIGN, 120);
    const full = b.out;
    const low = gas(6.5, 1100);
    runControlled(b, low, 900);
    const part = b.out;
    expect(part.steam.m).toBeLessThan(0.8 * full.steam.m);
    expect(part.gas.tOut).toBeLessThan(full.gas.tOut);
    expect(part.circulation!.U).toBeGreaterThan(full.circulation!.U);
  });
  it('koude start: water warmt op bij 1 atm, daarna verzadigd en drukopbouw met de afblaas dicht', () => {
    const b = new WasteHeatBoiler(REFERENCE_WHB);
    b.initCold(-100);
    expect(b.out.drum.saturated).toBe(false);
    const warm = gas(3, 700);
    b.inputs.ventValve = 1;
    let t = 0;
    while (!b.out.drum.saturated && t < 7200) {
      runControlled(b, warm, 60, 2);
      t += 60;
    }
    expect(b.out.drum.saturated).toBe(true);
    expect(b.out.drum.t).toBeGreaterThan(99);
    b.inputs.ventValve = 0.05;
    const p1 = b.out.drum.p;
    runControlled(b, warm, 600, 2);
    expect(b.out.drum.p).toBeGreaterThan(p1 + 0.2); // trage opbouw: ≈ 1,4 MW op ±40 t water en metaal
    expect(b.out.steam.vent).toBeGreaterThan(0);
  });
});

describe('generieke ketel: oververhitters, inspuitkoeler, economiser, dauwpunt', () => {
  const g = gas(12, 1150);
  it('stoomorde SH1 → SH2; inspuiten verlaagt de eindtemperatuur', () => {
    const b = new WasteHeatBoiler(GENERIC_WHB);
    b.initHot(g, { fwValve: 0.6, steamValve: 0.7 });
    runControlled(b, g, 300);
    const [, , , sh2, sh1] = b.out.sections;
    expect(sh1.tFluidOut).toBeCloseTo(sh2.tFluidIn, 6);
    const t0 = b.out.steam.t;
    b.inputs.spray = 0.2;
    runControlled(b, g, 300);
    expect(b.out.steam.t).toBeLessThan(t0 - 5);
  });
  it('economiser: water onderkoeld naar de trommel; zuurdauwpunt aan de koude kant', () => {
    const b = new WasteHeatBoiler(GENERIC_WHB);
    b.initHot(g, { fwValve: 0.6, steamValve: 0.7 });
    const o = b.out;
    expect(o.feedwater.tEcoOut).toBeGreaterThan(o.feedwater.t + 20);
    expect(o.feedwater.tEcoOut).toBeLessThan(o.drum.t - 10);
    expect(o.alarms.steamingEconomiser).toBe(false);
    // 400 ppm SO2 met 2 % omzetting: zwavelzuurdauwpunt ≈ 138 °C > voedingswater 130 °C
    expect(o.gas.dew.by).toBe('H2SO4');
    expect(o.alarms.acidDewPoint).toBe(true);
    const b2 = new WasteHeatBoiler(GENERIC_WHB);
    b2.initHot(gas(12, 1150, 0), { fwValve: 0.6, steamValve: 0.7 });
    expect(b2.out.alarms.acidDewPoint).toBe(false);
  });
  it('rekentijd per stap blijft beperkt', () => {
    const b = new WasteHeatBoiler(GENERIC_WHB);
    b.initHot(g, { fwValve: 0.6, steamValve: 0.7 });
    const t0 = performance.now();
    for (let k = 0; k < 50; k++) b.step(1, g);
    expect((performance.now() - t0) / 50).toBeLessThan(40);
  });
});
