/**
 * Ontgasser (thermische ontgassing) met voedingswatertank: één verzadigd volume (vessel.ts) bij lichte overdruk.
 *
 * Stromen:
 *  in:  suppletie (demin, koud, via LCV), condensaatretour (van de rendering plant), peggingstoom (PCV vanuit het
 *       stoomnet), flashstoom van de CBD-flash tank
 *  uit: voedingswater naar de ketelpompen (verzadigd water), ontluchtingsstoom (vaste orifice naar atmosfeer)
 * De druk volgt uit de massa- en energiebalans; de peggingstoom houdt de druk (en dus de temperatuur) op het
 * setpunt. Zonder genoeg stoom zakt de druk tot de atmosferische (vacuümbreker) en wordt het water onderkoeld.
 *
 * Zuurstof (OTS-model): in demin ≈ 8000 ppb (verzadigd met lucht), condensaat ≈ 20 ppb; bij verzadiging en
 * voldoende ontluchting verwijdert de ontgasser > 99,9 % (≤ 7 ppb uit); bij onderkoeling of zonder ontluchting
 * daalt het rendement sterk.
 *
 * Stationaire balans (deaeratorBalance) zoals Bilan_Deaerator.xlsx:
 *   in:  W·(f_demin·h_demin + (1 − f_demin)·h_cond) + S·h_peg (+ flash)
 *   uit: V·h_vent + B·h_bfw,  met V = r_vent·W
 * → onbekend: waterinlaat W en peggingstoom S bij een gegeven voedingswaterdebiet B.
 */
import * as W from '../thermo/water';
import { P_ATM_ABS as P_ATM, SaturatedVessel, sat, type Stream, type VesselGeometry, type VesselState } from './vessel';

export interface DeaeratorCfg {
  name: string;
  tank: VesselGeometry;
  /** normaal waterniveau (hoogte vanaf de bodem) [m] en alarmen [mm t.o.v. NWL] */
  nwl: number;
  levels?: { hh: number; h: number; l: number; ll: number };
  /** ontwerpdruk (setpunt) [bar abs] en veiligheidsklep [bar abs] */
  pSet: number;
  psvSet: number;
  /** ontluchting: vaste orifice [m²] */
  ventArea: number;
  /** peggingstoomklep (PCV): effectieve doorlaat volledig open [m²] */
  pegArea: number;
  /** suppletieklep (LCV): debiet volledig open [kg/s], temperatuur [°C] */
  makeupMax: number;
  makeupT: number;
  /** verwarmingsstoomklep (B14: TCV-07003 via TICA-07006, stoom onder het waterniveau) volledig open [m²] */
  heatArea?: number;
}

export interface DeaeratorInputs {
  /** suppletieklep 0…1 */
  makeupValve: number;
  /** peggingstoomklep 0…1 */
  pegValve: number;
  /** stoomtoevoer voor de pegging: druk [bar abs] en enthalpie [kJ/kg] */
  pegSupply: { p: number; h: number };
  /** condensaatretour */
  condensate: Stream;
  /** flashstoom van de CBD-flash tank (optioneel) */
  flashSteam?: Stream;
  /** gevraagd voedingswater [kg/s] (ketelpompen: voeding + inspuiting) */
  bfwDemand: number;
  /** verwarmingsstoomklep 0…1 (zelfde stoomtoevoer als de pegging) */
  heatValve?: number;
  /** temperatuur van het suppletiewater [°C] (B14: uit buffertank T-07001; standaard cfg.makeupT) */
  makeupT?: number;
}

export interface DeaeratorOut {
  state: VesselState;
  levelMm: number;
  /** voedingswater [kg/s] en temperatuur [°C] */
  bfw: number;
  bfwT: number;
  makeup: number;
  peg: number;
  /** verwarmingsstoom [kg/s] */
  heat: number;
  vent: number;
  /** opgeloste zuurstof in het voedingswater [ppb] */
  o2: number;
  alarms: { levelLow: boolean; levelLowLow: boolean; levelHigh: boolean; pressureLow: boolean; pressureHigh: boolean; o2High: boolean };
}

const O2_DEMIN = 8000;
const O2_COND = 20;

/** stroming door een afsluiter, kritisch begrensd [kg/s] */
function valveFlow(A: number, pUp: number, pDown: number, rho: number): number {
  const dp = Math.min(Math.max(0, pUp - pDown), 0.5 * pUp);
  return A * Math.sqrt(2 * rho * dp * 1e5);
}

export class Deaerator {
  readonly vessel: SaturatedVessel;
  readonly inputs: DeaeratorInputs = { makeupValve: 0, pegValve: 0, pegSupply: { p: 40, h: 2800 }, condensate: { m: 0, h: 377 }, bfwDemand: 0 };
  out!: DeaeratorOut;
  /** opgeloste zuurstof in de tank [ppb] */
  private o2 = 7;

  constructor(readonly cfg: DeaeratorCfg) {
    this.vessel = new SaturatedVessel(cfg.tank, { pMin: P_ATM });
  }
  private levelMm(): number {
    return (this.vessel.state.h - this.cfg.nwl) * 1000;
  }

  /** warm op setpunt, niveau op NWL */
  initHot(): void {
    this.vessel.initSaturated(this.cfg.pSet, this.vessel.shape.volumeAt(this.cfg.nwl));
    this.o2 = 7;
    this.out = this.collect(0, 0, 0, 0);
  }
  /** koud gevuld tot NWL */
  initCold(t = 20): void {
    this.vessel.initCold(t, this.vessel.shape.volumeAt(this.cfg.nwl));
    this.o2 = O2_DEMIN;
    this.out = this.collect(0, 0, 0, 0);
  }

  step(dt: number): DeaeratorOut {
    const c = this.cfg;
    const i = this.inputs;
    const st = this.vessel.state;
    const p = st.p;
    // peggingstoom (PCV) vanuit het stoomnet
    const rhoSup = (() => {
      try {
        return W.rho(i.pegSupply.p, W.tPH(i.pegSupply.p, i.pegSupply.h).t + 0.01);
      } catch {
        return (i.pegSupply.p * 1e5) / (461.5 * 500);
      }
    })();
    const peg = valveFlow(c.pegArea * Math.min(1, Math.max(0, i.pegValve)), i.pegSupply.p, p, rhoSup);
    const heat = c.heatArea ? valveFlow(c.heatArea * Math.min(1, Math.max(0, i.heatValve ?? 0)), i.pegSupply.p, p, rhoSup) : 0;
    const makeup = c.makeupMax * Math.min(1, Math.max(0, i.makeupValve));
    const hMakeup = W.h(Math.max(p, 2), i.makeupT ?? c.makeupT);
    // ontluchting (alleen stoom als het vat verzadigd is boven 1 atm)
    const vent = st.saturated ? valveFlow(c.ventArea, p, P_ATM, 1 / sat(p).vg) : 0;
    // veiligheidsklep: begrenst de druk (ideaal)
    const psv = st.saturated && p > c.psvSet ? valveFlow(0.01 * Math.min(1, (p - c.psvSet) / (0.05 * c.psvSet)), p, P_ATM, 1 / sat(p).vg) : 0;
    const bfw = Math.min(i.bfwDemand, Math.max(0, (this.vessel.M - 10) / dt));
    const inflow: Stream[] = [{ m: makeup, h: hMakeup }, i.condensate, { m: peg + heat, h: i.pegSupply.h }];
    if (i.flashSteam) inflow.push(i.flashSteam);
    this.vessel.step(dt, { inflow, steamOut: vent + psv, waterOut: bfw });
    // zuurstof: gemengde inlaat, verwijdering afhankelijk van verzadiging en ontluchting
    const mIn = makeup + i.condensate.m;
    const o2In = mIn > 1e-6 ? (makeup * O2_DEMIN + i.condensate.m * O2_COND) / mIn : this.o2;
    const s = this.vessel.state;
    const sub = s.saturated ? 0 : sat(P_ATM).ts - s.t;
    const eta = (s.saturated && vent > 1e-4 ? 0.999 : 0.97) * Math.exp(-Math.max(0, sub) / 4);
    const o2Mix = o2In * (1 - eta);
    const mw = Math.max(1, s.mWater);
    // volledig gemengde tank: d(O2)/dt = ṁ_in·(O2_ontgast − O2)/M_water
    this.o2 += ((mIn * (o2Mix - this.o2)) / mw) * dt;
    this.out = this.collect(bfw, makeup, peg, vent + psv, heat);
    return this.out;
  }

  private collect(bfw: number, makeup: number, peg: number, vent: number, heat = 0): DeaeratorOut {
    const s = this.vessel.state;
    const lv = this.levelMm();
    const L = this.cfg.levels ?? { hh: 300, h: 150, l: -150, ll: -400 };
    return {
      state: s,
      levelMm: lv,
      bfw,
      bfwT: s.t,
      makeup,
      peg,
      heat,
      vent,
      o2: this.o2,
      alarms: {
        levelLow: lv < L.l,
        levelLowLow: lv < L.ll,
        levelHigh: lv > L.h,
        pressureLow: s.p < this.cfg.pSet - 0.15,
        pressureHigh: s.p > this.cfg.psvSet * 0.97,
        o2High: this.o2 > 20,
      },
    };
  }
}

// ── stationaire balans (Bilan_Deaerator.xlsx) ───────────────────────────────────────────────────────────────────────

export interface DeaeratorBalanceInput {
  /** voedingswaterdebiet [kg/s] en enthalpie (verzadigd bij de ontgasserdruk) [kJ/kg] */
  bfw: number;
  hBfw: number;
  /** fractie demin in het waterdebiet (rest condensaat) en hun enthalpieën */
  deminFraction: number;
  hDemin: number;
  hCond: number;
  /** ontluchting als fractie van het waterdebiet en haar enthalpie */
  ventFraction: number;
  hVent: number;
  /** enthalpie van de peggingstoom */
  hPeg: number;
  /** flashstoom van de CBD (optioneel) */
  flash?: Stream;
}
export interface DeaeratorBalance {
  water: number;
  demin: number;
  condensate: number;
  hWater: number;
  vent: number;
  peg: number;
}
/** stationaire massa- en energiebalans van de ontgasser (gelijk aan de goal seek van de sheet, hier rechtstreeks) */
export function deaeratorBalance(b: DeaeratorBalanceInput): DeaeratorBalance {
  const hW = b.deminFraction * b.hDemin + (1 - b.deminFraction) * b.hCond;
  const fm = b.flash?.m ?? 0;
  const fh = b.flash ? b.flash.m * b.flash.h : 0;
  // W + S + F = V + B, V = r·W;  W·hW + S·hS + F·hF = V·hV + B·hB
  // → S = B + V − W − F;  W·(hW − hS + r·hS − r·hV) = B·hB − B·hS + F·hS − fh
  const r = b.ventFraction;
  const water = (b.bfw * (b.hBfw - b.hPeg) + fm * b.hPeg - fh) / (hW - b.hPeg + r * b.hPeg - r * b.hVent);
  const vent = r * water;
  const peg = b.bfw + vent - water - fm;
  return { water, demin: b.deminFraction * water, condensate: (1 - b.deminFraction) * water, hWater: hW, vent, peg };
}
