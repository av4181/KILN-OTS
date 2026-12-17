/**
 * Gas/gas-warmtewisselaar GGH1 E-12001 (Struga PD-0012): het ruwe gas na het doekenfilter (~180 °C) warmt het
 * verzadigde, gewassen gas na de scrubber (~60 °C) op. Het ruwe gas gaat zo kouder de quench in (minder verdamping) en
 * het schone gas komt droog (boven het dauwpunt) uit naar GGH2 (PID 0013, niet in het model).
 *
 * Model (causaal, met de wand als buffer):
 *   ruwe zijde (vóór de quench):  T_h,uit = T_h,in − ε_h·(T_h,in − T_w)
 *   schone zijde (na de scrubber): T_c,uit = T_c,in + ε_c·(T_w − T_c,in)
 *   wand: C_w·dT_w/dt = Q_h − Q_c        ε_x = 1 − exp(−NTU_x),  NTU_x = NTU_nom·(m/m_nom)^−0,2 (h ∝ m^0,8)
 *   Vervuiling (stof/zouten aan de ruwe zijde) verlaagt NTU_h en verhoogt Δp_h.
 *   Δp per zijde ∝ ρ·q² (kwadratisch in het werkelijke volumedebiet).
 */
import { hFlow } from '../thermo/thermo';
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { am3, cloneStream, kgGas, rhoGas, solveGasT, type FlueStream } from './stream';

export interface GghCfg {
  ntuHot: number;
  ntuCold: number;
  mHot: number; // kg/s ontwerp
  mCold: number;
  /** wandcapaciteit [kJ/K] */
  cWall: number;
  dpHot: number; // Pa bij qHot/rhoHot
  qHot: number; // m³/s
  rhoHot: number;
  dpCold: number;
  qCold: number;
  rhoCold: number;
}

export interface GghOut {
  tHotIn: number;
  tHotOut: number;
  tColdIn: number;
  tColdOut: number;
  tWall: number;
  /** overgedragen warmte ruwe → schone zijde [kW] */
  duty: number;
  dpHot: number; // Pa
  dpCold: number;
}

export class GasGasHeater implements Malfunctional {
  readonly tag = 'E-12001';
  tWall = 20;
  /** vervuiling ruwe zijde 0…1 (malfunctie) */
  fouling = 0;
  private qHot = 0;
  readonly out: GghOut = { tHotIn: 20, tHotOut: 20, tColdIn: 20, tColdOut: 20, tWall: 20, duty: 0, dpHot: 0, dpCold: 0 };
  constructor(readonly cfg: GghCfg) {}

  init(tWall: number): void {
    this.tWall = tWall;
    this.out.tWall = tWall;
  }

  private eff(ntu: number, m: number, mNom: number): number {
    if (m < 0.05) return 0;
    return 1 - Math.exp(-ntu * Math.pow(m / mNom, -0.2));
  }

  /** ruwe zijde: gas van het doekenfilter → quench */
  hot(gin: FlueStream): FlueStream {
    const c = this.cfg;
    const g = cloneStream(gin);
    const m = kgGas(gin);
    const e = this.eff(c.ntuHot * (1 - 0.6 * this.fouling), m, c.mHot);
    g.t = gin.t - e * (gin.t - this.tWall);
    this.qHot = m > 0.05 ? hFlow(gin.n, gin.t) - hFlow(g.n, g.t) : 0;
    const q = am3(gin);
    const dp = (c.dpHot * rhoGas(gin) * q * q) / (c.rhoHot * c.qHot * c.qHot) * (1 + 2.5 * this.fouling);
    g.p = Math.max(0.5, gin.p - dp / 1e5);
    Object.assign(this.out, { tHotIn: gin.t, tHotOut: g.t, dpHot: dp });
    return g;
  }

  /** schone zijde: gas van de scrubber → GGH2 / ID-fan; daarna de wandbalans */
  cold(dt: number, gin: FlueStream): FlueStream {
    const c = this.cfg;
    const g = cloneStream(gin);
    const m = kgGas(gin);
    const e = this.eff(c.ntuCold, m, c.mCold);
    const t = gin.t + e * (this.tWall - gin.t);
    const qC = m > 0.05 ? hFlow(gin.n, t) - hFlow(gin.n, gin.t) : 0;
    g.t = m > 0.05 ? solveGasT(g.n, hFlow(gin.n, gin.t) + qC, t) : gin.t;
    const q = am3(gin);
    const dp = (c.dpCold * rhoGas(gin) * q * q) / (c.rhoCold * c.qCold * c.qCold);
    g.p = Math.max(0.5, gin.p - dp / 1e5);
    this.tWall += ((this.qHot - qC) / c.cWall) * dt;
    Object.assign(this.out, { tColdIn: gin.t, tColdOut: g.t, tWall: this.tWall, duty: this.qHot, dpCold: dp });
    return g;
  }

  malfunctions(): MalfunctionDef[] {
    return [{ id: 'fouling', label: 'Vervuiling ruwe zijde (stof/zouten): minder warmteoverdracht, meer Δp', min: 0, max: 1, default: 0 }];
  }
  setMalfunction(_id: string, v: number): void {
    this.fouling = Math.min(1, Math.max(0, v));
  }
  getMalfunction(): number {
    return this.fouling;
  }
}
