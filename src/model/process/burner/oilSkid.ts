/**
 * Steunbrander op lichte stookolie met brandstofskid – Struga P&ID B14.10980-ENG-PRO-PD-0005 (B-02001, kiln) en -0006
 * (B-04001, SCC). Beide skids zijn identiek opgebouwd; alleen het nummer (05 / 06) verschilt:
 *
 *   LFO (PID 0018) ─ PCV-0x003 ─ FT-0x003 ─ PT-0x005 ─ XV-0x007 ─ PT-0x006 ─ XV-0x008 ─ PT-0x007 ─ TCV-0x001 (FC) ─ oliekop
 *                                               └─ waakvlam: XV-0x005 ─ XV-0x006 ─ PI-0x006 ─ pilot (ontsteking)
 *   perslucht (PID 0003) ─ XV-0x010 ─ PCV-0x001 ─ XV-0x011 ─ FT-0x005 ─ FCV-0x004 ─ reinigingslucht (cleaning air)
 *                                   └ PCV-0x002 ─ XV-0x012 ─ FT-0x006 ─ FCV-0x005 ─ verbrandingslucht waakvlam
 *   F-0x001 (M-0x001, VSD) ─ FT-0x004 ─ FCV-0x004/0x003 (FO) ─ windkast  → zit als demper in het gasnetwerk van de plant
 *   vlamdetectie: BT/BI-0x001 hoofdvlam (IR/UV), BS/BA-0x001 waakvlam (ionisatie)
 *
 * Geen ontluchtingskleppen (olie): de valve proving gebeurt met de drukopbouw/-afbouw tussen XV-0x007 en XV-0x008
 * (PT-0x006), zoals de lektest in de Europem FD 2232-444-CL-02.09 (stappen 50–53).
 *
 * Oliestroming: m = ρ·Q, Q [m³/h] = 0,865·Cv·√(Δp[bar]/SG) over de serieweerstand XV-a, XV-b, TCV en de oliekop.
 * Drukken tussen de kleppen volgen uit dezelfde serieschakeling; het ingesloten volume tussen de blokkleppen heeft een
 * kleine capaciteit (slang + gasbel), zodat een lekkende klep zichtbaar is als drukopbouw of -verlies.
 *
 * Afmetingen (aanname): Struga PD noemt 6 MW voor de kilnbrander; de SCC-brander is niet gespecificeerd en krijgt dezelfde
 * skid (6 MW) – met 4,5 MW (Blue Paper SBU) haalt de SCC geen 1100 °C wanneer de kiln met extra lucht gekoeld wordt.
 */
import { GasValve, cvSeries } from './gasValve';
import { Flame } from './flame';
import { Transmitter } from '../core/instruments';
import { NM3_PER_KMOL, P_ATM, clamp } from '../core/units';
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { I, addTo, airVec, hFlow, massFlow, o2Demand, oxidationEta, oxidize } from '../thermo/thermo';
import type { ResolvedFuel } from '../thermo/fuel';
import type { GasIn } from '../gas/zone';

export interface OilSkidCfg {
  /** uitrusting, bv. 'B-02001' */
  tag: string;
  /** nummerreeks van de P&ID: '05' (kiln) of '06' (SCC) */
  n: '05' | '06';
  designKW: number;
  /** olie: druk vóór PCV-0x003 en na de PCV [barg] */
  pSupplyBarg: number;
  pcvBarg: number;
  xvCv: number; // blokkleppen XV-0x007/0x008
  tcvCv: number; // TCV-0x001 (equal %)
  nozzleCv: number; // oliekop (equivalente Cv)
  pilotCv: number; // vaste opening waakvlam
  /** perslucht na PCV-0x001/0x002 [barg] en maximale debieten van FCV-0x004 / 0x005 [Nm³/h] */
  airBarg: number;
  cleanMaxNm3h: number;
  pilotAirMaxNm3h: number;
  /** volume tussen XV-0x007 en XV-0x008 [m³] en effectieve compressibiliteitsmodulus [Pa] */
  vpsVolume: number;
  vpsBulk: number;
  /** ontwerp verbrandingslucht door het register [Nm³/h] (afblaasgrens vlam) */
  designAirNm3h: number;
}

export const B02001_OIL: OilSkidCfg = {
  tag: 'B-02001', n: '05', designKW: 6000, pSupplyBarg: 10, pcvBarg: 8, xvCv: 3, tcvCv: 0.5, nozzleCv: 0.29, pilotCv: 0.0036,
  airBarg: 4, cleanMaxNm3h: 120, pilotAirMaxNm3h: 200, vpsVolume: 0.0015, vpsBulk: 1.5e7, designAirNm3h: 9000,
};
export const B04001_OIL: OilSkidCfg = { ...B02001_OIL, tag: 'B-04001', n: '06' };

/** vloeistofstroming [kg/s] door een effectieve Cv; Δp in Pa, ρ in kg/m³; negatief bij terugstroming */
export function liquidFlowCv(cv: number, dp: number, rho: number): number {
  if (cv <= 0 || dp === 0) return 0;
  const q = 0.865 * cv * Math.sqrt(Math.abs(dp) / 1e5 / (rho / 1000)); // m³/h
  return (Math.sign(dp) * q * rho) / 3600;
}
/** drukval [Pa] over een Cv bij massastroom m [kg/s] */
const dpOf = (cv: number, m: number, rho: number): number => (cv > 0 ? ((((m * 3600) / rho / (0.865 * cv)) ** 2) * (rho / 1000) * 1e5) : Infinity);

export interface OilBurnerIn {
  tFront: number; // °C gas in de vlamzone
  tWall: number; // °C hete wand (vlamstabilisatie)
  pKiln: number; // Pa abs kamerdruk
  airKgs: number; // verbrandingslucht door FCV-0x003 (uit het gasnetwerk)
  airT: number; // °C
}
export interface OilBurnerOut {
  gas: GasIn; // naar de kamer (brandstof + alle lucht, in de vlam verbrand)
  airKgs: number; // verbrandingslucht uit het netwerk die in `gas` zit
  fuelKgs: number; // olie (hoofd + waakvlam)
  fuel: ResolvedFuel;
  qFire: number; // kW vrijgezet in de vlam
  /** perslucht (reiniging + waakvlam) die niet uit het netwerk komt [kg/s] */
  pilotAirKgs: number;
}

export class OilBurnerSkid implements Malfunctional {
  readonly tag: string;
  readonly cfg: OilSkidCfg;
  readonly burner: Flame;
  readonly xvA: GasValve; // XV-0x007
  readonly xvB: GasValve; // XV-0x008
  readonly tcv: GasValve; // TCV-0x001 (FC)
  readonly pilotA: GasValve; // XV-0x005
  readonly pilotB: GasValve; // XV-0x006
  readonly airSup: GasValve; // XV-0x010 perslucht skid
  readonly cleanXv: GasValve; // XV-0x011
  readonly cleanFcv: GasValve; // FCV-0x004
  readonly pilotAirXv: GasValve; // XV-0x012
  readonly pilotAirFcv: GasValve; // FCV-0x005
  igniter = false;
  readonly meas: Record<string, Transmitter> = {};
  /** toestand */
  mainKgs = 0;
  pilotKgs = 0;
  cleanNm3h = 0;
  pilotAirNm3h = 0;
  airKgs = 0;
  /** drukken [Pa abs]: na PCV, tussen de blokkleppen, na XV-0x008 */
  pUp = P_ATM;
  pMid = P_ATM;
  pDown = P_ATM;
  pChamber = P_ATM;
  unburntKg = 0;
  // malfuncties
  supplyLoss = 0; // 0..1 drukverlies LFO-distributie
  pcvFailOpen = false;
  iaLoss = false; // perslucht/instrumentlucht weg
  constructor(cfg: OilSkidCfg, private oil: () => ResolvedFuel) {
    this.cfg = cfg;
    this.tag = cfg.tag;
    const n = cfg.n;
    const blk = (tag: string, cv: number): GasValve => new GasValve(tag, { cv, charact: 'QUICK_OPEN', openTime: 2, closeTime: 1, seatLeak: 1e-6, failPos: 0 });
    this.xvA = blk(`XV-${n}007`, cfg.xvCv);
    this.xvB = blk(`XV-${n}008`, cfg.xvCv);
    this.pilotA = blk(`XV-${n}005`, cfg.xvCv / 4);
    this.pilotB = blk(`XV-${n}006`, cfg.xvCv / 4);
    this.airSup = blk(`XV-${n}010`, 1);
    this.cleanXv = blk(`XV-${n}011`, 1);
    this.pilotAirXv = blk(`XV-${n}012`, 1);
    this.tcv = new GasValve(`TCV-${n}001`, { cv: cfg.tcvCv, charact: 'EQUAL_PCT', openTime: 10, closeTime: 5, failPos: 0, seatLeak: 1e-5 });
    this.cleanFcv = new GasValve(`FCV-${n}004`, { cv: 1, charact: 'LINEAR', openTime: 4, closeTime: 4, failPos: 0, seatLeak: 0 });
    this.pilotAirFcv = new GasValve(`FCV-${n}005`, { cv: 1, charact: 'LINEAR', openTime: 2, closeTime: 2, failPos: 0, seatLeak: 0 });
    const lfo = oil();
    this.burner = new Flame(cfg.tag, {
      designKW: cfg.designKW, minFire: 0.06, phiLeanCold: 0.3, phiLeanHot: 0.08, phiRich: 2.2, blowOff: 1.3, tAutoIgnition: 700,
      designAir: cfg.designAirNm3h / NM3_PER_KMOL / 3600,
      pilotMin: 4 / 3600, // ≥ 4 kg/h olie voor een stabiele waakvlam
      detection: 'ir+ion',
    });
    void lfo;
    const s = (tag: string, desc: string, unit: string, lo: number, hi: number, tau: number, noise: number): void => {
      this.meas[tag] = new Transmitter(tag, desc, unit, lo, hi, tau, noise * (hi - lo), lo);
    };
    s(`FT-${n}003`, 'LFO flow to burner', 'kg/h', 0, 800, 1, 0.003);
    s(`PT-${n}005`, 'LFO pressure upstream XV-' + n + '007', 'barg', 0, 16, 0.3, 0.002);
    s(`PT-${n}006`, `LFO pressure between XV-${n}007/${n}008 (VPS)`, 'barg', 0, 16, 0.2, 0.001);
    s(`PT-${n}007`, `LFO pressure downstream XV-${n}008`, 'barg', 0, 16, 0.3, 0.002);
    s(`FT-${n}005`, 'Cleaning air flow', 'Nm3/h', 0, 200, 1, 0.003);
    s(`FT-${n}006`, 'Pilot combustion air flow', 'Nm3/h', 0, 250, 1, 0.003);
    s(`BT-${n}001`, 'Main flame detector (IR)', '%', 0, 100, 0.3, 0);
    s(`BS-${n}001`, 'Pilot flame detector (ionisation)', '%', 0, 100, 0.2, 0);
    s(`ZT-${n}001`, `TCV-${n}001 position`, '%', 0, 100, 0.3, 0);
  }

  get valves(): GasValve[] {
    return [this.xvA, this.xvB, this.tcv, this.pilotA, this.pilotB, this.airSup, this.cleanXv, this.cleanFcv, this.pilotAirXv, this.pilotAirFcv];
  }
  /** olie na PCV-0x003 [Pa abs] */
  get regulatedP(): number {
    const sup = P_ATM + this.cfg.pSupplyBarg * 1e5 * (1 - clamp(this.supplyLoss, 0, 1));
    return this.pcvFailOpen ? sup : Math.min(sup, P_ATM + this.cfg.pcvBarg * 1e5);
  }
  get airP(): number {
    return this.iaLoss ? P_ATM : P_ATM + this.cfg.airBarg * 1e5;
  }
  get oilKgh(): number {
    return (this.mainKgs + this.pilotKgs) * 3600;
  }
  get firingKW(): number {
    return this.burner.firingKW;
  }

  step(dt: number, i: OilBurnerIn): OilBurnerOut {
    for (const v of this.valves) {
      v.iaLoss = this.iaLoss;
      v.step(dt);
    }
    const f = this.oil();
    const rho = f.density || 840;
    const Pf = i.pKiln;
    this.pChamber = Pf;
    const P1 = this.regulatedP;
    this.pUp = P1;
    // hoofdolie: XV-a ─ [V] ─ XV-b ─ TCV ─ kop
    const cvDown = cvSeries(this.xvB.cv, this.tcv.cv, this.cfg.nozzleCv);
    this.stepMid(dt, P1, Pf, cvDown, rho);
    this.mainKgs = Math.max(0, liquidFlowCv(cvDown, this.pMid - Pf, rho));
    // druk na XV-0x008 (vóór TCV): bij stroming de drukval over XV-b; anders ingesloten tussen XV-b en TCV (lekt traag weg)
    if (this.mainKgs > 1e-7) this.pDown = this.pMid - dpOf(this.xvB.cv, this.mainKgs, rho);
    else if (this.xvB.vsp > 0.5) this.pDown = this.pMid;
    else this.pDown += (Pf - this.pDown) * Math.min(1, dt / 30);
    // waakvlam: vaste opening na twee blokkleppen
    this.pilotKgs = Math.max(0, liquidFlowCv(cvSeries(this.pilotA.cv, this.pilotB.cv, this.cfg.pilotCv), P1 - Pf, rho));
    // perslucht: reiniging en waakvlamlucht (lineaire klep, debiet ∝ luchtdruk)
    const airOk = this.airSup.vsp * clamp((this.airP - P_ATM) / (this.cfg.airBarg * 1e5), 0, 1);
    this.cleanNm3h = this.cfg.cleanMaxNm3h * airOk * this.cleanXv.vsp * this.cleanFcv.vsp;
    this.pilotAirNm3h = this.cfg.pilotAirMaxNm3h * airOk * this.pilotAirXv.vsp * this.pilotAirFcv.vsp;
    const comprKmol = (this.cleanNm3h + this.pilotAirNm3h) / NM3_PER_KMOL / 3600;
    // verbrandingslucht (uit het netwerk, FCV-0x003)
    const airMw = massFlow(airVec(1));
    const airKmol = Math.max(0, i.airKgs) / airMw;
    this.airKgs = Math.max(0, i.airKgs);
    // vlam
    this.burner.step(dt, {
      fuel: f, mainKgs: this.mainKgs, pilotKgs: this.pilotKgs, pilotAirKmol: this.pilotAirNm3h / NM3_PER_KMOL / 3600,
      airKmol: airKmol + this.cleanNm3h / NM3_PER_KMOL / 3600, airT: i.airT, igniter: this.igniter, zoneT: Math.max(i.tFront, i.tWall),
    });
    // naar de kamer: olie + lucht, in de vlam verbrand
    const fuelKgs = this.mainKgs + this.pilotKgs;
    const n = airVec(airKmol + comprKmol);
    let h = hFlow(airVec(airKmol), i.airT) + hFlow(airVec(comprKmol), 20) + fuelKgs * f.vol * f.qPyro;
    addTo(n, f.volProducts, fuelKgs * f.vol);
    let qFire = 0;
    const b = this.burner;
    if (b.mainFlame || b.pilotFlame) {
      const burnFrac = b.mainFlame ? 1 : this.pilotKgs / Math.max(1e-12, fuelKgs);
      const eta = oxidationEta(n[I.O2], o2Demand(n), 1500, 0.995) * burnFrac;
      qFire = oxidize(n, eta);
      h += qFire;
    } else if (fuelKgs > 1e-6 && Math.max(i.tFront, i.tWall) < 600) this.unburntKg += fuelKgs * dt;
    this.updateInstruments(dt);
    return { gas: { n, h }, airKgs: this.airKgs, fuelKgs, fuel: f, qFire, pilotAirKgs: comprKmol * airMw };
  }

  /** druk tussen de blokkleppen: kleine capaciteit C = V/K, expliciet met bisectie bij tekenwissel (stijf als een klep open is) */
  private stepMid(dt: number, P1: number, Pf: number, cvDown: number, rho: number): void {
    const C = this.cfg.vpsVolume / this.cfg.vpsBulk; // m³/Pa
    const net = (Pm: number): number => (liquidFlowCv(this.xvA.cv, P1 - Pm, rho) - liquidFlowCv(cvDown, Pm - Pf, rho)) / rho; // m³/s
    let left = dt;
    for (let k = 0; k < 400 && left > 1e-9; k++) {
      const h = Math.min(left, 0.05);
      left -= h;
      const f0 = net(this.pMid);
      const Pn = this.pMid + (h * f0) / C;
      if (f0 !== 0 && Math.sign(net(Pn)) !== Math.sign(f0)) {
        let lo = Math.min(this.pMid, Pn), hi = Math.max(this.pMid, Pn);
        for (let j = 0; j < 50; j++) {
          const m = (lo + hi) / 2;
          if (net(m) > 0) lo = m;
          else hi = m;
        }
        this.pMid = (lo + hi) / 2;
      } else this.pMid = clamp(Pn, 0.5 * P_ATM, P1 + 5e5);
    }
  }

  private updateInstruments(dt: number): void {
    const m = this.meas, n = this.cfg.n;
    const barg = (p: number): number => (p - P_ATM) / 1e5;
    m[`FT-${n}003`].update(this.oilKgh, dt);
    m[`PT-${n}005`].update(barg(this.pUp), dt);
    m[`PT-${n}006`].update(barg(this.pMid), dt);
    m[`PT-${n}007`].update(barg(this.pDown), dt);
    m[`FT-${n}005`].update(this.cleanNm3h, dt);
    m[`FT-${n}006`].update(this.pilotAirNm3h, dt);
    m[`BT-${n}001`].update(this.burner.scanners[0], dt);
    m[`BS-${n}001`].update(this.burner.scanners[1], dt);
    m[`ZT-${n}001`].update(100 * this.tcv.vsp, dt);
  }
  updateInstrumentsNow(): void {
    this.updateInstruments(1e6);
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'supplyLoss', label: 'LFO supply pressure loss (fraction)', min: 0, max: 1, default: 0 },
      { id: 'pcvFailOpen', label: `PCV-${this.cfg.n}003 fails open (high oil pressure)`, min: 0, max: 1, default: 0 },
      { id: 'iaLoss', label: 'Compressed / instrument air failure (valves to fail position)', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'supplyLoss') this.supplyLoss = clamp(v, 0, 1);
    else if (id === 'pcvFailOpen') this.pcvFailOpen = v >= 0.5;
    else if (id === 'iaLoss') this.iaLoss = v >= 0.5;
  }
  getMalfunction(id: string): number {
    const m: Record<string, number> = { supplyLoss: this.supplyLoss, pcvFailOpen: +this.pcvFailOpen, iaLoss: +this.iaLoss };
    return m[id] ?? 0;
  }
  malfunctionTargets(): Malfunctional[] {
    return [this, ...this.valves, this.burner, ...Object.values(this.meas)];
  }
}
