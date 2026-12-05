/**
 * B-02001 – steunbrander kiln (Struga P&ID 0002) met brandstoftrein en BMS-veldinstrumenten, volledig overgenomen uit
 * thermal-oxidizer-ots (TO-101): dubbele blokkleppen met ontluchting (double block & bleed), regelklep, waakvlam met eigen
 * blokkleppen, HEI-ontsteker, twee vlamscanners en het tussenvolume voor de valve proving (EN 746-2).
 *
 *   PCV ─► PT-05001 ─► XV-05001A ─┬─ XV-05001B ─► FV-05001 ─► PT-05002 ─► B-02001
 *                                 └─ XV-05001C (vent)   PT-05004 = tussendruk (VPS)
 *   pilot: XV-05002A ─┬─ XV-05002B ─► waakvlam (+ instrumentlucht PT-05003) ; XMR-05011 ; BE-05011A/B
 *
 * VOORLOPIGE TAGS: P&ID 0005 (RK burner fuel feeding) is niet aangeleverd. De 05xxx-nummers volgen de nummering van de
 * kiln-P&ID's maar zijn OTS-toewijzingen. Struga stookt de steunbranders op lichte stookolie (LFO, P&ID 0018); dit
 * model gebruikt – zoals TO-101 – aardgas tot P&ID 0005/0018 beschikbaar zijn.
 *
 * Verbrandingslucht: de brander neemt een deel van de primaire lucht van F-02001 (na TCV-02001 / FT-02001) door het
 * branderregister in het frontpaneel (aanname: in verhouding met het gas, λ ≈ 1,3, minimaal koellucht, maximaal
 * `registerNm3h`); de rest komt als primaire lucht in de kiln.
 */
import { Burner, GasValve, Sensor, cvSeries, gasFlowCv, humidAir, molarMass, scale, toMoleFractions, type Comp, type MalfunctionDef, type Malfunctional } from '../to';
import { NATURAL_GAS_H, psig } from '../to/toConfig';
import { NM3_PER_KMOL, P_ATM, clamp, cToK } from '../to/units';
import { I, addTo, airVec, hFlow, massFlow, o2Demand, oxidationEta, oxidize } from '../model/thermo';
import type { ResolvedFuel } from '../model/fuel';
import type { GasIn } from '../model/zone';

const RJ = 8314.462618; // J/kmol/K

export interface BurnerSkidCfg {
  designKW: number;
  pSupply: number; // Pa abs vóór PCV
  pcvSet: number; // Pa abs na PCV
  xvCv: number;
  fcvCv: number;
  nozzleDp: number; // Pa bij ontwerpdebiet
  designNm3h: number;
  pilot: { pcvSet: number; orificeCv: number; xvCv: number; minNm3h: number; airPcvSet: number; airOrificeCv: number };
  iaP: number; // Pa abs instrumentlucht
  vpsVolume: number; // m³ tussen XV-05001A/B
  /** maximale lucht door het branderregister [Nm³/h] (rest = primaire lucht frontpaneel) */
  registerNm3h: number;
  /** branderlucht volgt het gas: AFR × λ, minimaal koellucht door het register */
  afr: number;
  lambda: number;
  coolNm3h: number;
}

export const B02001_CFG: BurnerSkidCfg = {
  designKW: 6000, // Struga PD: steunbrander kiln 6 MW
  pSupply: psig(120),
  pcvSet: psig(20),
  xvCv: 160,
  fcvCv: 32,
  nozzleDp: 10000,
  designNm3h: 650,
  pilot: { pcvSet: psig(10), orificeCv: 0.2, xvCv: 8, minNm3h: 2.5, airPcvSet: psig(15), airOrificeCv: 2 },
  iaP: psig(87), // 6 barg
  vpsVolume: 0.006,
  registerNm3h: 7000,
  afr: 9.6,
  lambda: 1.3,
  coolNm3h: 600,
};

/** gasleiding: klep(pen) in serie met een brandernozzle (kwadratische drukval) – zoals TO-101 */
class GasLine {
  pMid = P_ATM;
  readonly mw: number;
  private kN: number;
  constructor(readonly x: Comp, public pSupply: number, readonly T: number, nozzleDp: number, designNm3h: number) {
    this.mw = molarMass(x);
    const wd = (designNm3h / NM3_PER_KMOL / 3600) * this.mw;
    const rhod = ((P_ATM + nozzleDp) * this.mw) / (RJ * T);
    this.kN = nozzleDp > 0 ? (nozzleDp * rhod) / (wd * wd) : 0;
  }
  rho(P: number): number { return (P * this.mw) / (RJ * this.T); }
  /** massastroom [kg/s] */
  massFlow(cv: number, Pf: number): number {
    const P1 = this.pSupply;
    if (cv <= 0 || P1 <= Pf) { this.pMid = Math.min(P1, Pf); return 0; }
    const r1 = this.rho(P1);
    if (this.kN <= 0) { this.pMid = Pf; return gasFlowCv(cv, P1, Pf, r1); }
    let lo = Pf, hi = P1;
    for (let i = 0; i < 40; i++) {
      const Pm = (lo + hi) / 2;
      if (gasFlowCv(cv, P1, Pm, r1) > Math.sqrt((Math.max(0, Pm - Pf) * this.rho(Pm)) / this.kN)) lo = Pm; else hi = Pm;
    }
    this.pMid = (lo + hi) / 2;
    return Math.sqrt((Math.max(0, this.pMid - Pf) * this.rho(this.pMid)) / this.kN);
  }
}

export interface FrontBurnerIn {
  tFront: number; // °C gas eerste kilncel
  tWall: number; // °C hete wand eerste kilncel (vlamstabilisatie)
  pKiln: number; // Pa abs
  airKgs: number; // primaire lucht beschikbaar (na TCV-02001)
  airT: number; // °C
}
export interface FrontBurnerOut {
  gas: GasIn; // naar de kiln (brandstof + branderlucht, in de vlam verbrand)
  airKgs: number; // door het register genomen primaire lucht
  fuelKgs: number; // aardgas (hoofd + waakvlam)
  qFire: number; // kW vrijgezet in de vlam
  pilotAirKgs: number; // instrumentlucht naar de waakvlam
}

export class BurnerSkid implements Malfunctional {
  readonly tag = 'B-02001';
  readonly cfg: BurnerSkidCfg;
  readonly burner: Burner;
  readonly ngXvA: GasValve;
  readonly ngXvB: GasValve;
  readonly ngVent: GasValve;
  readonly ngFcv: GasValve;
  readonly pilotXv: GasValve;
  readonly pilotXvB: GasValve;
  readonly pilotVent: GasValve;
  igniter = false;
  readonly ng: GasLine;
  readonly pilot: GasLine;
  readonly meas: Record<string, Sensor> = {};
  ngFlowK = 0; // kmol/s
  pilotFlowK = 0;
  pilotAirK = 0;
  airK = 0; // branderlucht kmol/s
  ngPInter = P_ATM;
  pChamber = P_ATM;
  /** onverbrand gas dat zonder vlam de kiln in ging [kg] (instructeur) */
  unburntKg = 0;
  // malfuncties op installatieniveau (zoals TO-101)
  ngPressureLoss = 0;
  ngPcvFailOpen = false;
  ngPcvFailClosed = false;
  iaLoss = false;
  private readonly airX: Comp = humidAir(0.6, cToK(20), P_ATM);
  private readonly iaX: Comp = humidAir(0, cToK(20), P_ATM);

  constructor(cfg: BurnerSkidCfg = B02001_CFG, private ngFuel: () => ResolvedFuel) {
    this.cfg = cfg;
    const x = toMoleFractions(NATURAL_GAS_H);
    const T = cToK(15);
    this.ng = new GasLine(x, cfg.pcvSet, T, cfg.nozzleDp, cfg.designNm3h);
    this.pilot = new GasLine(x, cfg.pilot.pcvSet, T, 0, 1);
    const xv = (tag: string, cv: number, failPos = 0): GasValve => new GasValve(tag, { cv, charact: 'QUICK_OPEN', openTime: 2, closeTime: 1, seatLeak: 1e-6, failPos });
    this.ngXvA = xv('XV-05001A', cfg.xvCv);
    this.ngXvB = xv('XV-05001B', cfg.xvCv);
    this.ngVent = xv('XV-05001C', cfg.xvCv / 2, 1);
    this.ngFcv = new GasValve('FV-05001', { cv: cfg.fcvCv, charact: 'EQUAL_PCT', openTime: 8, closeTime: 4 });
    this.pilotXv = xv('XV-05002A', cfg.pilot.xvCv);
    this.pilotXvB = xv('XV-05002B', cfg.pilot.xvCv);
    this.pilotVent = xv('XV-05002C', cfg.pilot.xvCv / 2, 1);
    for (const v of [this.ngVent, this.pilotVent]) { v.signal = 1; v.vsp = 1; }
    this.burner = new Burner('B-02001', {
      designKW: cfg.designKW, minFire: 0.03, phiLeanCold: 0.25, phiLeanHot: 0.06, phiRich: 2.5, blowOff: 1.25, tAutoIgnition: cToK(750),
      designAir: cfg.registerNm3h / NM3_PER_KMOL / 3600,
      pilotMin: cfg.pilot.minNm3h / NM3_PER_KMOL / 3600,
    });
    const s = (tag: string, lo: number, hi: number, tau: number, noise: number, v0 = lo): void => { this.meas[tag] = new Sensor(tag, { lo, hi, tau, noise }, v0); };
    s('FT-05001', 0, 800, 1, 0.003);
    s('PT-05001', 0, 3000, 0.5, 0.002);
    s('PT-05002', 0, 2000, 0.5, 0.002);
    s('PT-05003', 0, 10, 0.5, 0.002);
    s('PT-05004', 0, 3000, 0.3, 0.001);
    s('BE-05011A', 0, 100, 0.3, 0);
    s('BE-05011B', 0, 100, 0.3, 0);
  }

  get valves(): GasValve[] { return [this.ngXvA, this.ngXvB, this.ngVent, this.ngFcv, this.pilotXv, this.pilotXvB, this.pilotVent]; }
  get ngRegulatedP(): number {
    const sup = this.cfg.pSupply * (1 - this.ngPressureLoss) + P_ATM * this.ngPressureLoss;
    if (this.ngPcvFailClosed) return P_ATM;
    if (this.ngPcvFailOpen) return sup;
    return Math.min(sup, this.cfg.pcvSet);
  }
  get iaPressure(): number { return this.iaLoss ? P_ATM : this.cfg.iaP; }
  /** aardgasdebiet [Nm³/h] (hoofd + waakvlam) */
  get ngNm3h(): number { return (this.ngFlowK + this.pilotFlowK) * NM3_PER_KMOL * 3600; }
  get firingKW(): number { return this.burner.firingKW; }

  step(dt: number, i: FrontBurnerIn): FrontBurnerOut {
    for (const v of this.valves) { v.iaLoss = this.iaLoss; v.step(dt); }
    this.pChamber = i.pKiln;
    const Pf = i.pKiln;
    // stromen
    this.ng.pSupply = this.ngRegulatedP;
    this.ngFlowK = this.ng.massFlow(cvSeries(this.ngXvA.cv, this.ngXvB.cv, this.ngFcv.cv), Pf) / this.ng.mw;
    this.pilot.pSupply = Math.min(this.cfg.pilot.pcvSet, this.ngRegulatedP > P_ATM + 1000 ? this.cfg.pSupply * (1 - this.ngPressureLoss) + P_ATM * this.ngPressureLoss : P_ATM);
    this.pilotFlowK = this.pilot.massFlow(cvSeries(this.pilotXv.cv, this.pilotXvB.cv, this.cfg.pilot.orificeCv), Pf) / this.pilot.mw;
    {
      const p1 = this.iaLoss ? P_ATM : Math.min(this.cfg.pilot.airPcvSet, this.iaPressure);
      const mw = molarMass(this.iaX);
      // waakvlamlucht enkel als het waakvlamgas open staat (menger, Zeeco)
      this.pilotAirK = this.pilotXvB.vsp > 0.02 ? gasFlowCv(this.cfg.pilot.airOrificeCv, p1, Pf, (p1 * mw) / (RJ * 293.15)) / mw : 0;
    }
    // branderlucht: deel van de primaire lucht door het register
    const airMw = molarMass(this.airX);
    // branderregister in verhouding met het gas (λ ≈ 1,3), minimaal koellucht, maximaal de registercapaciteit
    const ngNm3h = (this.ngFlowK + this.pilotFlowK) * NM3_PER_KMOL * 3600;
    const regNm3h = clamp(ngNm3h * this.cfg.afr * this.cfg.lambda, this.cfg.coolNm3h, this.cfg.registerNm3h);
    this.airK = Math.min(Math.max(0, i.airKgs) / airMw, regNm3h / NM3_PER_KMOL / 3600);
    const airKgs = this.airK * airMw;
    // vlamtoestand (TO-brandermodel)
    this.burner.step(dt, {
      pilotGas: scale(this.pilot.x, this.pilotFlowK), pilotAir: scale(this.iaX, this.pilotAirK), fuel: scale(this.ng.x, this.ngFlowK), air: scale(this.airX, this.airK),
      mixT: 300, igniter: this.igniter, zoneT: cToK(Math.max(i.tFront, i.tWall)), P: Pf, secondaryO2: 0,
    });
    this.stepVps(dt);
    // naar de kiln (thermo van het kilnmodel): brandstof + lucht, in de vlam verbrand
    const f = this.ngFuel();
    const fuelKgs = this.ngFlowK * this.ng.mw + this.pilotFlowK * this.pilot.mw;
    const pilotKgs = this.pilotFlowK * this.pilot.mw;
    const airDry = airKgs / massFlow(airVec(1));
    const iaKgs = this.pilotAirK * molarMass(this.iaX);
    const n = airVec(airDry);
    addTo(n, airVec(iaKgs / massFlow(airVec(1))));
    let h = hFlow(n, i.airT) + fuelKgs * f.vol * f.qPyro;
    addTo(n, f.volProducts, fuelKgs * f.vol);
    let qFire = 0;
    const b = this.burner;
    if (b.mainFlame || b.pilotFlame) {
      const burnFrac = b.mainFlame ? 1 : pilotKgs / Math.max(1e-12, fuelKgs);
      const eta = oxidationEta(n[I.O2], o2Demand(n), 1600, 0.995) * burnFrac;
      qFire = oxidize(n, eta);
      h += qFire;
    } else if (fuelKgs > 1e-6 && Math.max(i.tFront, i.tWall) < 600) this.unburntKg += fuelKgs * dt;
    this.updateInstruments(dt);
    return { gas: { n, h }, airKgs, fuelKgs, qFire, pilotAirKgs: iaKgs };
  }

  /** drukopbouw tussen de blokkleppen (valve proving, PT-05004) – identiek aan TO-101 */
  private stepVps(dt: number): void {
    const T = this.ng.T, mw = this.ng.mw, V = this.cfg.vpsVolume;
    const rho = (p: number): number => (p * mw) / (RJ * T);
    const Pup = this.ngRegulatedP;
    const cvB = cvSeries(this.ngXvB.cv, this.ngFcv.cv);
    const net = (Pi: number): number =>
      gasFlowCv(this.ngXvA.cv, Pup, Pi, rho(Pup), rho(Pi)) - gasFlowCv(cvB, Pi, this.pChamber, rho(Pi), rho(this.pChamber)) - gasFlowCv(this.ngVent.cv, Pi, P_ATM, rho(Pi), rho(P_ATM));
    let left = dt;
    for (let k = 0; k < 200 && left > 1e-9; k++) {
      const h = Math.min(left, 0.05);
      left -= h;
      const f0 = net(this.ngPInter);
      const Pn = this.ngPInter + (h * f0 * RJ * T) / (mw * V);
      if (Math.sign(net(Pn)) !== Math.sign(f0) && f0 !== 0) {
        let lo = Math.min(this.ngPInter, Pn), hi = Math.max(this.ngPInter, Pn);
        for (let j = 0; j < 40; j++) { const m = (lo + hi) / 2; if (net(m) > 0) lo = m; else hi = m; }
        this.ngPInter = (lo + hi) / 2;
      } else this.ngPInter = Math.max(Pn, 0.5 * P_ATM);
    }
  }

  private updateInstruments(dt: number): void {
    const m = this.meas;
    const mbarg = (p: number): number => (p - P_ATM) / 100;
    m['FT-05001'].update(dt, this.ngFlowK * NM3_PER_KMOL * 3600);
    m['PT-05001'].update(dt, mbarg(this.ngRegulatedP));
    const pDown = this.ngFlowK > 1e-9 ? this.ng.pMid : this.ngXvB.open && this.ngFcv.vsp > 0.02 ? this.ngRegulatedP : this.pChamber;
    m['PT-05002'].update(dt, mbarg(pDown));
    m['PT-05003'].update(dt, (this.iaPressure - P_ATM) / 1e5);
    m['PT-05004'].update(dt, mbarg(this.ngPInter));
    m['BE-05011A'].update(dt, this.burner.scanners[0]);
    m['BE-05011B'].update(dt, this.burner.scanners[1]);
  }
  updateInstrumentsNow(): void { this.updateInstruments(1e6); }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'ngPressureLoss', label: 'Fuel gas supply pressure loss (fraction)', min: 0, max: 1, default: 0 },
      { id: 'ngPcvFailOpen', label: 'PCV fails open (high fuel gas pressure)', min: 0, max: 1, default: 0 },
      { id: 'ngPcvFailClosed', label: 'PCV fails closed (no fuel gas)', min: 0, max: 1, default: 0 },
      { id: 'iaLoss', label: 'Instrument air failure (valves to fail position)', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'ngPressureLoss') this.ngPressureLoss = clamp(v, 0, 1);
    else if (id === 'ngPcvFailOpen') this.ngPcvFailOpen = v >= 0.5;
    else if (id === 'ngPcvFailClosed') this.ngPcvFailClosed = v >= 0.5;
    else if (id === 'iaLoss') this.iaLoss = v >= 0.5;
  }
  getMalfunction(id: string): number {
    const m: Record<string, number> = { ngPressureLoss: this.ngPressureLoss, ngPcvFailOpen: +this.ngPcvFailOpen, ngPcvFailClosed: +this.ngPcvFailClosed, iaLoss: +this.iaLoss };
    return m[id] ?? 0;
  }
  malfunctionTargets(): Malfunctional[] {
    return [this, ...this.valves, this.burner, ...Object.values(this.meas)];
  }
}

