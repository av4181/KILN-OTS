/**
 * Vloeistoflans (HiCal/LoCal vloeibaar afval naar kiln of SCC, slib naar de kiln) – Cleanco-opstelling
 * (Training Cleanco Part III: subsystemen LHK, LLK, LSK, LHS, LLS).
 *
 *   tank ─ pomp ─ FT ─ FV (regelklep) ─ HV (afsluiter) ─ lans/nozzle ─ kamer        verneveling: perslucht/stoom (PT)
 *
 * Debiet: m = Av_eff·√(ρ·Δp), Av_eff = (1/Av_FV² + 1/Av_nozzle²)^−½, Δp = pompdruk (dalende curve) − kamerdruk.
 * Verneveling: kwaliteit q = f(p_atom/p_atom,nom). Slecht verneveld deel valt als druppels: in de kiln op het bed
 * (brandt traag, verschuift het vuur), in de SCC in de ontslakker/WAC (onverbrand, milieu-incident).
 * Slibansen (LSK) vernevelen niet: het slib komt altijd op het bed terecht.
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { clamp } from '../core/units';

export interface LanceCfg {
  tag: string; // subsysteem, bv. 'LHK'
  fuelId: string;
  target: 'kiln' | 'scc';
  maxKgh: number; // bij FV 100 % en nominale pompdruk
  pPumpBarg: number; // pomp bij nuldebiet
  atomizing: boolean; // false = slib (geen verneveling)
  pAtomNomBarg?: number;
  density: number;
  strokeTime?: number;
  /** Struga (P&ID 0003/0005/0006): twee blokkleppen in serie (XV-a, XV-b), elk met ZSO/ZSC */
  doubleBlock?: boolean;
  /** vernevelingslucht met eigen afsluiter en debietregelklep (FICAS): maximaal debiet [Nm³/h]; zonder = oude aan/uit-lucht */
  atomMaxNm3h?: number;
  /** nominale lucht/vloeistof-verhouding voor goede verneveling [kg/kg] */
  alrNom?: number;
  /** omschrijving voor de schermen */
  name?: string;
}

export class LiquidLance implements Malfunctional {
  readonly tag: string;
  pumpRun = false;
  pumpRunning = false;
  hvCmd = false;
  hvPos = 0;
  fvCmd = 0; // 0..1
  fvPos = 0;
  atomCmd = false; // vernevelingslucht open
  /** Struga: tweede blokklep en geregelde vernevelingslucht */
  hv2Cmd = false;
  hv2Pos = 0;
  atomXvCmd = false;
  atomXvPos = 0;
  atomFvCmd = 0; // 0..1
  atomFvPos = 0;
  atomNm3h = 0;
  /** vernevelingslucht die in de kamer komt [kg/s] */
  atomKgs = 0;
  /** uitgangen */
  kgs = 0;
  pLance = 0; // barg vóór de nozzle
  pAtom = 0; // barg vernevelingsmedium
  quality = 1; // vernevelingskwaliteit 0..1
  // malfuncties
  plug = 0; // 0..1 verstopping nozzle
  pumpTrip = false;
  atomLoss = 0; // 0..1 verlies vernevelingsdruk
  tankEmpty = false;
  private avFv: number;
  private avNz: number;
  constructor(readonly cfg: LanceCfg) {
    this.tag = cfg.tag;
    // dimensionering: maxKgh bij volle opening met pompdruk 0,75·p0 over de serieweerstand (helft over FV, helft over nozzle)
    const m = cfg.maxKgh / 3600;
    const dp = 0.75 * cfg.pPumpBarg * 1e5;
    const avEff = m / Math.sqrt(cfg.density * dp);
    this.avFv = avEff * Math.SQRT2;
    this.avNz = avEff * Math.SQRT2;
  }
  get kgh(): number {
    return this.kgs * 3600;
  }
  step(dt: number, pChamberPa = 101325): void {
    const c = this.cfg;
    this.pumpRunning = this.pumpRun && !this.pumpTrip && !this.tankEmpty;
    const st = dt / (c.strokeTime ?? 5);
    this.hvPos += clamp((this.hvCmd ? 1 : 0) - this.hvPos, -2 * st, 2 * st);
    this.fvPos += clamp(clamp(this.fvCmd, 0, 1) - this.fvPos, -st, st);
    const avNz = this.avNz * (1 - 0.98 * clamp(this.plug, 0, 1));
    let blk = this.hvPos;
    if (c.doubleBlock) {
      this.hv2Pos += clamp((this.hv2Cmd ? 1 : 0) - this.hv2Pos, -2 * st, 2 * st);
      blk = Math.min(this.hvPos, this.hv2Pos);
    }
    const avV = this.avFv * this.fvPos * (blk > 0.95 ? 1 : blk);
    const avEff = avV > 0 && avNz > 0 ? 1 / Math.sqrt(1 / (avV * avV) + 1 / (avNz * avNz)) : 0;
    let m = 0;
    if (this.pumpRunning && avEff > 0) {
      // pompcurve p = p0·(1 − 0,25·(m/mMax)²) → los op met een paar iteraties
      const mMax = c.maxKgh / 3600;
      const pc = (pChamberPa - 101325) / 1e5;
      for (let it = 0; it < 6; it++) {
        const p = c.pPumpBarg * (1 - 0.25 * (m / mMax) ** 2);
        m = avEff * Math.sqrt(c.density * Math.max(0, (p - pc) * 1e5));
      }
    }
    this.kgs = m;
    this.pLance = avNz > 0 ? (m / avNz) ** 2 / c.density / 1e5 : this.pumpRunning ? c.pPumpBarg : 0;
    if (c.atomizing && c.atomMaxNm3h) {
      // geregelde vernevelingslucht: XV + FCV (FICAS), druk aan de lans ∝ debiet²
      const sa = dt / 3;
      this.atomXvPos += clamp((this.atomXvCmd ? 1 : 0) - this.atomXvPos, -sa, sa);
      this.atomFvPos += clamp(clamp(this.atomFvCmd, 0, 1) - this.atomFvPos, -sa / 2, sa / 2);
      const loss = clamp(this.atomLoss, 0, 1);
      this.atomNm3h = c.atomMaxNm3h * this.atomXvPos * this.atomFvPos * (1 - loss);
      this.atomKgs = (this.atomNm3h * 1.293) / 3600;
      const fr = this.atomNm3h / c.atomMaxNm3h;
      this.pAtom = this.atomNm3h > 0.5 ? 0.2 + (c.pAtomNomBarg ?? 3) * fr * fr : 0;
      const alr = m > 1e-6 ? this.atomKgs / m : 99;
      this.quality = m > 0 ? clamp((alr / (c.alrNom ?? 0.25) - 0.2) / 0.6, 0, 1) : 1;
    } else if (c.atomizing) {
      this.atomKgs = 0;
      const pn = c.pAtomNomBarg ?? 4;
      this.pAtom = this.atomCmd ? pn * (1 - clamp(this.atomLoss, 0, 1)) : 0;
      this.quality = m > 0 ? clamp((this.pAtom / pn - 0.2) / 0.6, 0, 1) : 1;
    } else {
      this.pAtom = 0;
      this.quality = 0;
    }
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'plug', label: 'Verstopping nozzle', min: 0, max: 1, default: 0 },
      { id: 'pumpTrip', label: 'Pomp trip', min: 0, max: 1, default: 0 },
      { id: 'atomLoss', label: 'Verlies vernevelingsdruk', min: 0, max: 1, default: 0 },
      { id: 'tankEmpty', label: 'Voedingstank leeg', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'plug') this.plug = clamp(v, 0, 1);
    else if (id === 'pumpTrip') this.pumpTrip = v >= 0.5;
    else if (id === 'atomLoss') this.atomLoss = clamp(v, 0, 1);
    else if (id === 'tankEmpty') this.tankEmpty = v >= 0.5;
  }
  getMalfunction(id: string): number {
    return id === 'plug' ? this.plug : id === 'pumpTrip' ? +this.pumpTrip : id === 'atomLoss' ? this.atomLoss : id === 'tankEmpty' ? +this.tankEmpty : 0;
  }
}
