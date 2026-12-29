/**
 * Bekleding (refractory + isolatie + stalen mantel) als 1D-geleiding met N knopen (impliciet, Thomas-algoritme).
 * De binnenste knoop is dun (hot face), zodat de wandtemperatuur realistisch reageert (minuten), terwijl de diepere lagen
 * de lange opwarmtijden (uren) leveren die de opwarmcurves uit FD part 10 verklaren (8 h ≤ 400 °C, 50 °C/h, 100 °C/h).
 *
 * Mantelverlies aan de buitenkant volgens de tabel "Radiation losses" uit de Braindump Rotary Kiln:
 * warmteverlies [kJ/m²s = kW/m²] als functie van de oppervlaktetemperatuur, windstil (0 m/s), kolom 'horizontal cylinder'
 * (kiln) of 'vertical flat or cylinder' (naverbrandingskamer). Boven 550 °C: σε(T⁴−Ta⁴) + h·ΔT.
 */
import { Spline } from '../core/spline';
import { SIGMA, K } from '../thermo/thermo';

const T_TAB = [37.78, 50, 65.56, 93.33, 100, 121.11, 148.89, 150, 176.67, 200, 204.44, 232.22, 250, 260, 287.78, 300, 315.56, 343.33, 350, 371.11, 398.89, 426.67, 450, 454.44, 482.22, 500, 510, 537.78, 550];
// (de rij 400 °C uit de tabel wijkt af van de trend en is weggelaten)
const Q_HCYL = [0.079, 0.126, 0.395, 0.758, 0.85, 1.215, 1.752, 1.75, 2.399, 3.061, 3.157, 4.088, 4.731, 5.13, 6.313, 6.824, 7.576, 8.523, 9.462, 10.764, 12.706, 14.821, 16.831, 17.046, 19.887, 21.688, 22.728, 25.917, 27.185];
const Q_VERT = [0.079, 0.142, 0.432, 0.837, 0.946, 1.357, 1.941, 1.955, 2.652, 3.312, 3.441, 4.404, 5.192, 5.524, 6.787, 7.369, 8.113, 9.628, 10.09, 11.427, 13.416, 15.626, 17.668, 18.104, 20.834, 22.986, 23.802, 27.148, 28.721];
const SPL_H = new Spline(T_TAB, Q_HCYL, 'linear');
const SPL_V = new Spline(T_TAB, Q_VERT, 'linear');

export type ShellType = 'horizontal' | 'vertical';
/** warmteverlies [kW/m²] van een stalen oppervlak bij tS [°C], omgeving tA [°C] */
export function shellLoss(tS: number, type: ShellType, tA = 20): number {
  if (tS <= tA) return 0;
  if (tS <= 37.78) return (0.079 * (tS - tA)) / (37.78 - tA);
  if (tS <= 550) return Math.max(0, (type === 'horizontal' ? SPL_H : SPL_V).at(tS));
  const q550 = type === 'horizontal' ? 27.185 : 28.721;
  const rad = (t: number): number => SIGMA * 0.85 * (K(t) ** 4 - K(tA) ** 4) + 0.012 * (t - tA);
  return q550 + rad(tS) - rad(550);
}

export interface Layer {
  name: string;
  thickness: number; // m
  k: number; // W/m/K
  rho: number; // kg/m³
  cp: number; // kJ/kg/K
  nodes: number;
}

export const DENSE_REFRACTORY = (t: number, n = 3): Layer => ({ name: 'dense castable (60 % Al2O3)', thickness: t, k: 1.6, rho: 2400, cp: 1.0, nodes: n });
export const INSULATING = (t: number): Layer => ({ name: 'isolerend beton', thickness: t, k: 0.3, rho: 900, cp: 1.0, nodes: 1 });
export const STEEL = (t: number): Layer => ({ name: 'stalen mantel', thickness: t, k: 45, rho: 7850, cp: 0.5, nodes: 1 });

export class Wall {
  /** knooptemperaturen van binnen naar buiten [°C] */
  T: Float64Array;
  private C: Float64Array; // kJ/K per m²
  private G: Float64Array; // kW/K per m² tussen knoop i en i+1
  /** temperatuur van het buitenoppervlak (mantel) en verlies [kW] */
  tShell = 20;
  qLoss = 0;
  /** opgenomen warmte aan de binnenkant in de laatste stap [kW] */
  qIn = 0;
  /**
   * beschadiging van de bekleding 0…1 (storing): het deel van de warmteweerstand van refractair en isolatie dat
   * wegvalt (uitgebroken stenen, scheuren waar heet gas achter komt). 1 = 90 % weg; de stalen mantel blijft.
   */
  damage = 0;
  /** geleidingen en capaciteiten zonder beschadiging, en het aantal koppelingen dat in refractair/isolatie ligt */
  private G0: Float64Array;
  private C0: Float64Array;
  private nLined = 0;
  constructor(
    readonly area: number, // m² binnenoppervlak
    layers: Layer[],
    readonly shellType: ShellType,
    readonly outerAreaRatio = 1.15,
    init = 20,
    public tAmb = 20,
  ) {
    // knopen opbouwen: dikte per knoop; eerste knoop van de eerste laag extra dun (hot face)
    const th: number[] = [];
    const kk: number[] = [];
    const cap: number[] = [];
    for (const [li, l] of layers.entries()) {
      const n = Math.max(1, l.nodes);
      let parts: number[];
      if (li === 0 && n >= 2) {
        const first = Math.min(0.03, l.thickness / (2 * n));
        const rest = (l.thickness - first) / (n - 1);
        parts = [first, ...Array(n - 1).fill(rest)];
      } else parts = Array(n).fill(l.thickness / n);
      for (const d of parts) {
        th.push(d);
        kk.push(l.k / 1000); // kW/m/K
        cap.push(d * l.rho * l.cp);
      }
    }
    const N = th.length;
    this.T = new Float64Array(N).fill(init);
    this.C = Float64Array.from(cap);
    this.G = new Float64Array(N); // G[i] koppelt i en i+1; G[N-1] = knoop → buitenoppervlak
    for (let i = 0; i < N - 1; i++) this.G[i] = 1 / (th[i] / 2 / kk[i] + th[i + 1] / 2 / kk[i + 1]);
    this.G[N - 1] = 1 / (th[N - 1] / 2 / kk[N - 1]);
    this.G0 = Float64Array.from(this.G);
    this.C0 = Float64Array.from(this.C);
    // koppelingen binnen de bekleding: alle behalve de laatste (mantel → buitenoppervlak) als de laatste laag staal is
    const last = layers[layers.length - 1];
    const steelNodes = last && last.k > 10 ? Math.max(1, last.nodes) : 0;
    this.nLined = Math.max(0, N - steelNodes);
    this.tShell = init;
  }
  /**
   * beschadiging zetten (0…1): weerstand en warmtecapaciteit van de bekleding dalen tot 10 % bij 1 (het materiaal is
   * weg); de energie van de verdwenen knoopmassa telt niet meer mee (de temperaturen blijven staan)
   */
  setDamage(d: number): void {
    this.damage = Math.min(1, Math.max(0, d));
    const r = 1 - 0.9 * this.damage;
    for (let i = 0; i < this.G.length; i++) this.G[i] = i < this.nLined ? this.G0[i] / r : this.G0[i];
    for (let i = 0; i < this.C.length; i++) this.C[i] = i < this.nLined ? this.C0[i] * r : this.C0[i];
  }
  /** temperatuur van het binnenoppervlak (hot face) */
  get tFace(): number {
    return this.T[0];
  }
  get nodes(): number {
    return this.T.length;
  }
  /** opgeslagen warmte t.o.v. 25 °C [kJ] (voor balanscontrole) */
  get stored(): number {
    let s = 0;
    for (let i = 0; i < this.T.length; i++) s += this.C[i] * (this.T[i] - 25) * this.area;
    return s;
  }
  /** buitenoppervlaktetemperatuur uit G_last·(T_N − Ts) = ratio·q(Ts) */
  private solveShell(tN: number): number {
    const g = this.G[this.T.length - 1];
    let lo = this.tAmb;
    let hi = Math.max(this.tAmb, tN);
    for (let it = 0; it < 40; it++) {
      const m = (lo + hi) / 2;
      const f = g * (tN - m) - this.outerAreaRatio * shellLoss(m, this.shellType, this.tAmb);
      if (f > 0) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  }
  /**
   * Eén tijdstap: qIn [kW] warmtestroom naar het binnenoppervlak (totaal over `area`).
   * Impliciet voor de geleiding; het mantelverlies wordt gelineariseerd rond de vorige manteltemperatuur.
   */
  step(qIn: number, dt: number): void {
    this.qIn = qIn;
    const N = this.T.length;
    const q = qIn / this.area; // kW/m²
    // mantel: effectieve geleiding naar omgeving = G_last in serie met h_eff (gelineariseerd)
    const ts = this.solveShell(this.T[N - 1]);
    const hEff = (this.outerAreaRatio * shellLoss(ts, this.shellType, this.tAmb)) / Math.max(1, ts - this.tAmb);
    const gOut = hEff > 0 ? 1 / (1 / this.G[N - 1] + 1 / hEff) : 0;
    const a = new Float64Array(N);
    const b = new Float64Array(N);
    const c = new Float64Array(N);
    const d = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const ci = this.C[i] / dt;
      b[i] = ci;
      d[i] = ci * this.T[i];
      if (i > 0) {
        a[i] = -this.G[i - 1];
        b[i] += this.G[i - 1];
      }
      if (i < N - 1) {
        c[i] = -this.G[i];
        b[i] += this.G[i];
      } else {
        b[i] += gOut;
        d[i] += gOut * this.tAmb;
      }
    }
    d[0] += q;
    // Thomas
    for (let i = 1; i < N; i++) {
      const w = a[i] / b[i - 1];
      b[i] -= w * c[i - 1];
      d[i] -= w * d[i - 1];
    }
    this.T[N - 1] = d[N - 1] / b[N - 1];
    for (let i = N - 2; i >= 0; i--) this.T[i] = (d[i] - c[i] * this.T[i + 1]) / b[i];
    this.tShell = this.solveShell(this.T[N - 1]);
    this.qLoss = this.outerAreaRatio * shellLoss(this.tShell, this.shellType, this.tAmb) * this.area;
  }
  /** stationair profiel voor een gegeven hot-face temperatuur (initialisatie "warm") */
  setSteady(tFace: number): void {
    const N = this.T.length;
    // serieweerstanden per m²: tussen knopen en naar buiten
    let lo = this.tAmb;
    let hi = tFace;
    let ts = lo;
    const rIn: number[] = [];
    for (let i = 0; i < N; i++) rIn.push(1 / this.G[i]);
    const rTot = rIn.reduce((s, r) => s + r, 0);
    for (let it = 0; it < 50; it++) {
      ts = (lo + hi) / 2;
      const qCond = (tFace - ts) / rTot;
      const qOut = this.outerAreaRatio * shellLoss(ts, this.shellType, this.tAmb);
      if (qCond > qOut) lo = ts;
      else hi = ts;
    }
    const qf = (tFace - ts) / rTot;
    let t = tFace;
    this.T[0] = tFace;
    for (let i = 1; i < N; i++) {
      t -= qf * rIn[i - 1];
      this.T[i] = t;
    }
    this.tShell = ts;
    this.qLoss = this.outerAreaRatio * shellLoss(ts, this.shellType, this.tAmb) * this.area;
  }
}
