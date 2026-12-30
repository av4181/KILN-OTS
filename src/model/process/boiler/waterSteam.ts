/**
 * Water-/stoomkringloop van een afgassenketel als één procesmodule: koppelt ketel (boiler.ts), ontgasser
 * (deaerator.ts), buffertank, voedingswaterpompen, inspuitkoeler, stoomafnemers en spuivat (blowdown.ts).
 * Uitsluitend fysica: alle kleppen en pompen zijn ingangen (komen van de DCS: controller/boilerUnit.ts en bfwUnit.ts).
 *
 * Water-/stoomkringloop van de ketel (P&ID's voedingswater en ketel):
 *   demin ─LCV-07001─► T-07001 buffertank ◄─ condensaatretour rendering
 *                         └─ P-07001A/B ─LCV-07002─► DA-07001 ontgasser ◄─ LP-stoom: PCV-07002 (pegging), TCV-07003 (verwarming)
 *                                                      └─ P-07005A/B ─┬─ FCV-08001 ─► trommel G-08001 ◄─► verdampers
 *                                                                     └─ TCV-08012 (inspuiting) ─┐
 *   trommel ─► SH1 ─► "temperature and pressure reducer" (inspuiting) ─┬─ PCV-08001 ─┬─ XV-08001 rendering plant
 *                                                                     │              └─ XV-08002 stoomvoorverwarmer
 *                                                                     └─ PCV-08002 opstartafblaas (geluiddemper)
 *   CBD (handklep V-08224/25) + IBD (XV-08004) + condensaat voorverwarmer ─► T-08001 spuivat ─ TCV-08003 (LICA-08007) ─► put
 *
 * Randvoorwaarden: het LP-stoomnet (pegging en verwarming van de ontgasser) heeft een vaste druk; de stoomvraag van
 * de rendering plant is een instructeursgrootheid (0…1,5 × nominaal); een deel van de exportstoom komt als condensaat
 * terug naar de buffertank.
 */
import type { Vec } from '../thermo/thermo';
import * as W from '../thermo/water';
import { WasteHeatBoiler, type BoilerOutputs, type GasInlet } from './boiler';
import type { BoilerCfg } from './config';
import { Deaerator, type DeaeratorCfg, type DeaeratorOut } from './deaerator';
import { BlowdownVessel, type BlowdownVesselCfg, type BlowdownVesselOut } from './blowdown';
import { P_ATM_ABS as P_ATM, sat } from './vessel';
import { REFERENCE_WHB } from './projects';

/** atmosferische buffertank (staand) */
export interface BufferTankCfg {
  diameter: number;
  height: number;
  /** demin via de suppletieklep: debiet volledig open [kg/s] en temperatuur [°C] */
  deminMax: number;
  deminT: number;
}

export interface WaterSteamCfg {
  name: string;
  boiler: BoilerCfg;
  deaerator: DeaeratorCfg;
  buffer: BufferTankCfg;
  blowdownVessel: BlowdownVesselCfg;
  /** LP-stoomnet voor de ontgasser: druk [bar abs] en temperatuur [°C] */
  lpSteam: { p: number; t: number };
  /**
   * stoomnet naar de afnemers (exportleiding na PCV-08001): stoomvolume [m³] en nominale druk [bar abs]; elke afnemer neemt
   * bij vraag 1 en nominale druk zijn nominaal debiet [kg/s], evenredig met de netdruk (zelfregelend). Is de vraag kleiner dan
   * de productie, dan loopt de netdruk op tot de trommeldruk en sluit de export vanzelf → de trommeldruk stijgt.
   */
  consumers: { rendering: number; preheater: number; volume: number; pNominal: number };
  /** condensaatretour van de rendering plant: fractie, temperatuur [°C], vertraging [s] */
  condensate: { fraction: number; t: number; tau: number };
  /** minimale watermassa in de ontgasser voor aanzuiging van de voedingswaterpompen [kg] */
  npshMass: number;
}

/** stuurgrootheden (klepstanden 0…1, pompen aan/uit) */
export interface WaterSteamInputs {
  /** voedingswaterpompen P-07005A/B */
  bfwPumps: [boolean, boolean];
  /** pompcurve van de lopende voedingspomp: factor op de nuldebiethoogte en extra weerstand (pompmodel, standaard 1 en 0) */
  bfwHead?: number;
  bfwClog?: number;
  /** transferpompen P-07001A/B (buffertank → ontgasser) */
  transferPumps: [boolean, boolean];
  fcv08001: number;
  tcv08012: number;
  pcv08001: number;
  pcv08002: number;
  xv08001: boolean;
  xv08002: boolean;
  /** CBD-handklep V-08224/25 (veldbediening) en IBD XV-08004 */
  cbd: number;
  ibd: number;
  lcv07001: number;
  lcv07002: number;
  pcv07002: number;
  tcv07003: number;
  tcv08003: number;
  /** koelspiraal spuivat (handkleppen) */
  coil: number;
  /** instructeur: stoomvraag rendering plant en voorverwarmer (× nominaal), condensaatretour aan/uit */
  renderingDemand: number;
  preheaterDemand: number;
  condensateReturn: boolean;
  /** instructeur: vervuilingssnelheid */
  foulingSpeed: number;
}

export interface BufferTankState {
  M: number;
  t: number;
  level: number;
  levelPct: number;
}

export class WaterSteamCycle {
  readonly boiler: WasteHeatBoiler;
  readonly da: Deaerator;
  readonly bdv: BlowdownVessel;
  readonly buffer: BufferTankState;
  readonly inputs: WaterSteamInputs = {
    bfwPumps: [false, false], transferPumps: [false, false], fcv08001: 1, tcv08012: 1, pcv08001: 0, pcv08002: 0, xv08001: false, xv08002: false,
    cbd: 0.25, ibd: 0, lcv07001: 0, lcv07002: 1, pcv07002: 0, tcv07003: 0, tcv08003: 0, coil: 1,
    renderingDemand: 1, preheaterDemand: 1, condensateReturn: true, foulingSpeed: 1,
  };
  /** export en afgeleide debieten van de laatste stap [kg/s] */
  readonly flows = { rendering: 0, preheater: 0, condensate: 0, demin: 0, spray: 0, bfw: 0, transfer: 0, export: 0 };
  /** druk in het exportnet (na PCV-08001) [bar abs] */
  pHeader = 1.01325;
  private readonly area: number;
  private condLag = 0;

  constructor(readonly cfg: WaterSteamCfg) {
    this.boiler = new WasteHeatBoiler(cfg.boiler);
    this.da = new Deaerator(cfg.deaerator);
    this.bdv = new BlowdownVessel(cfg.blowdownVessel);
    this.area = (Math.PI / 4) * cfg.buffer.diameter ** 2;
    this.buffer = { M: 0, t: 20, level: 0, levelPct: 0 };
    this.setBuffer(0.7, 20);
    this.boiler.initCold(-100);
    this.da.initCold(20);
  }

  private setBuffer(frac: number, t: number): void {
    const b = this.buffer;
    b.t = t;
    b.M = frac * this.cfg.buffer.height * this.area * 998;
    this.updateBuffer();
  }
  private updateBuffer(): void {
    const b = this.buffer;
    const rho = 1 / W.v(P_ATM, Math.min(99, b.t));
    b.level = b.M / rho / this.area;
    b.levelPct = (100 * b.level) / this.cfg.buffer.height;
  }

  get pumpRunning(): boolean {
    return this.inputs.bfwPumps[0] || this.inputs.bfwPumps[1];
  }
  get bfwOut(): BoilerOutputs {
    return this.boiler.out;
  }
  get daOut(): DeaeratorOut {
    return this.da.out;
  }
  get bdvOut(): BlowdownVesselOut {
    return this.bdv.out;
  }
  /** enthalpie van de LP-stoom */
  get hLp(): number {
    const lp = this.cfg.lpSteam;
    return W.h(lp.p, Math.max(lp.t, sat(lp.p).ts + 0.5));
  }

  /** koude, gevulde installatie (trommel op `levelMm`, ontgasser op NWL, alles op omgevingstemperatuur) */
  initCold(levelMm = -100, t = 20): void {
    this.boiler.initCold(levelMm);
    this.da.initCold(t);
    this.setBuffer(0.7, t);
    this.pHeader = P_ATM;
    this.condLag = 0;
  }

  /** warme installatie op het ontwerppunt (met rookgas: ketel stationair) */
  initHot(gas?: GasInlet): void {
    this.da.initHot();
    this.setBuffer(0.6, 60);
    const fwT = this.da.out.bfwT;
    this.pHeader = this.cfg.consumers.pNominal;
    this.boiler.initHot(gas, { fwValve: 0.5, steamValve: 0.9, ventValve: 0, cbdValve: this.inputs.cbd, ibdValve: 0, fwT, fwPump: true, pNetwork: this.pHeader });
    this.condLag = this.cfg.condensate.fraction * this.boiler.out.steam.main;
  }

  step(dt: number, gas: GasInlet): void {
    const c = this.cfg;
    const i = this.inputs;
    const b = this.boiler;
    const da = this.da;
    const clamp = (x: number): number => Math.min(1, Math.max(0, x));
    // ── stoomzijde: afnemers ──
    const pumpOk = this.pumpRunning && da.vessel.M > c.npshMass;
    b.inputs.steamValve = clamp(i.pcv08001);
    b.inputs.pNetwork = this.pHeader;
    b.inputs.ventValve = clamp(i.pcv08002);
    b.inputs.fwValve = clamp(i.fcv08001);
    b.inputs.fwPump = pumpOk;
    b.inputs.fwPumpHead = i.bfwHead;
    b.inputs.fwPumpClog = i.bfwClog;
    b.inputs.spray = pumpOk ? (c.boiler.steam.sprayMax ?? 0) * clamp(i.tcv08012) : 0;
    b.inputs.cbdValve = clamp(i.cbd);
    b.inputs.ibdValve = clamp(i.ibd);
    b.inputs.fwT = da.out.bfwT;
    b.inputs.foulingSpeed = i.foulingSpeed;
    const o = b.step(dt, gas);
    const main = o.steam.main;
    this.flows.export = main;
    this.stepHeader(dt, main);
    this.flows.spray = b.sprayNow;
    const bfwDemand = o.feedwater.m + b.sprayNow;
    // ── buffertank → ontgasser ──
    const transferOk = (i.transferPumps[0] || i.transferPumps[1]) && this.buffer.M > 200;
    da.inputs.makeupValve = transferOk ? clamp(i.lcv07002) : 0;
    da.inputs.makeupT = this.buffer.t;
    da.inputs.pegValve = clamp(i.pcv07002);
    da.inputs.heatValve = clamp(i.tcv07003);
    da.inputs.pegSupply = { p: c.lpSteam.p, h: this.hLp };
    da.inputs.condensate = { m: 0, h: 400 };
    da.inputs.bfwDemand = bfwDemand;
    const dao = da.step(dt);
    this.flows.bfw = dao.bfw;
    this.flows.transfer = dao.makeup;
    // ── buffertank ──
    const target = i.condensateReturn ? c.condensate.fraction * this.flows.rendering : 0;
    this.condLag += (target - this.condLag) * Math.min(1, dt / c.condensate.tau);
    const demin = c.buffer.deminMax * clamp(i.lcv07001);
    this.flows.demin = demin;
    this.flows.condensate = this.condLag;
    {
      const bt = this.buffer;
      const cp = 4.18;
      const mIn = demin + this.condLag;
      const hIn = demin * cp * c.buffer.deminT + this.condLag * cp * c.condensate.t;
      const out = Math.min(dao.makeup, bt.M / dt);
      const M1 = Math.max(1, bt.M + (mIn - out) * dt);
      // energie: M·cp·T; verlies naar de omgeving klein (τ ≈ 1 dag)
      const E = bt.M * cp * bt.t + (hIn - out * cp * bt.t) * dt;
      bt.M = M1;
      bt.t = E / (M1 * cp);
      bt.t += (20 - bt.t) * (dt / 86400);
      this.updateBuffer();
    }
    // ── spuivat ──
    const pre = this.flows.preheater;
    const inflow = [o.blowdown.cbd, o.blowdown.ibd, { m: pre, h: sat(5).hf }];
    this.bdv.step(dt, inflow, clamp(i.coil), clamp(i.tcv08003));
  }

  /** exportnet: dp/dt = (export − afname) / (V · dρ/dp), met dρ/dp ≈ ρ/p (verzadigde stoom); in deelstappen voor stabiliteit */
  private stepHeader(dt: number, main: number): void {
    const c = this.cfg.consumers;
    const i = this.inputs;
    const n = 8;
    const h = dt / n;
    let mR = 0, mP = 0;
    for (let k = 0; k < n; k++) {
      const p = this.pHeader;
      const f = Math.max(0, p - P_ATM) / (c.pNominal - P_ATM);
      mR = i.xv08001 ? c.rendering * Math.max(0, i.renderingDemand) * f : 0;
      mP = i.xv08002 ? c.preheater * Math.max(0, i.preheaterDemand) * f : 0;
      const C = c.volume * (1 / sat(Math.max(1.2, p)).vg) / Math.max(1.2, p);
      const pMax = Math.max(P_ATM, this.boiler.out.steam.p);
      this.pHeader = Math.min(pMax, Math.max(P_ATM, p + ((main - mR - mP) * h) / C));
    }
    this.flows.rendering = mR;
    this.flows.preheater = mP;
  }
}

/** samenstelling van een rookgasstroom (kmol/s per species) → ketelingang */
export function gasInlet(n: Vec, t: number, p = P_ATM): GasInlet {
  return { n, t, p };
}

// ── ketel van deze OTS ────────────────────────────────────────────────────────────────────────────────────────────────────────
/*
 * Ontgasser DA-07001, buffertank T-07001 en spuivat T-08001: afmetingen niet in de aangeleverde documenten (OTS-aannames,
 * gedimensioneerd op ≈ 4,2 kg/s stoom). LP-stoomnet 5 bara (PCV-07002 / TCV-07003). Condensaatretour 70 % bij 90 °C.
 */
export const PLANT_WATER_STEAM: WaterSteamCfg = {
  name: 'Water/steam cycle',
  boiler: REFERENCE_WHB,
  deaerator: {
    name: 'DA-07001 deaerator', tank: { orientation: 'horizontal', diameter: 2.0, length: 5, wall: 0.012 }, nwl: 1.2,
    levels: { hh: 400, h: 200, l: -200, ll: -500 },
    pSet: 1.4, psvSet: 2.0, ventArea: 1.5e-5, pegArea: 4e-4, makeupMax: 6, makeupT: 25, heatArea: 3e-4,
  },
  buffer: { diameter: 3.0, height: 4.0, deminMax: 6, deminT: 15 },
  blowdownVessel: { diameter: 1.0, height: 2.5, weir: 2.2, coolingMax: 0, coolingT: 20, dischargeLimit: 60, drainMax: 1.5, coilUA: 3 },
  lpSteam: { p: 5, t: 160 },
  // rendering 3,42 kg/s: samen met de voorverwarmer ≈ 14,3 t/h bij 39,5 barg, net boven de stoomproductie bij de nominale doorzet (≈ 13,9 t/h),
  // zodat de export bijna volledig open staat (PICAS-08001B < 50 %, afblaas dicht) en het exportnet op ~38 barg evenwicht vindt
  consumers: { rendering: 3.42, preheater: 0.55, volume: 40, pNominal: 39.5 },
  condensate: { fraction: 0.7, t: 90, tau: 600 },
  npshMass: 1500,
};
