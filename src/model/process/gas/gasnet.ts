/**
 * Rookgas-/luchtzijde drukmodel (onderdruk kiln, naverbrandingskamer, ventilatoren).
 *
 * Hergebruikt de impliciete netwerksolver uit HDPE-OTS (network.ts, PressNode.pdf) met gasspecifieke elementen:
 *  - GasNode   : drukknoop met ideaal-gas compressibiliteit dM/dP = ρ·V/p (isotherm) en dichtheid van het lokale gas.
 *  - Opening   : vaste of variabele opening (lek, afdichting, kiln-uitlaat, register) – m = Av·√(ρ_up·Δp), turbulent tot ≈ 1 Pa.
 *  - Damper    : regelklep/demper met actuator (ramp), karakteristiek, fail-positie en vaste serieweerstand (nozzles).
 *  - Fan       : ventilator met kwadratische karakteristiek, affiniteitswetten (Δp ∝ n²·ρ), VSD-ramp, start/stop, trip.
 *  - Source    : opgelegde massabron (gasproductie door verbranding/verdamping in een knoop).
 */
import { DEFAULT_SOLVER, type NetworkReport, type NonConvergence, type SolverSettings } from '../../core/networks';
import { PressNode, type FlowElement, type FlowEval, type MalfunctionDef, type Malfunctional } from './network';

import { opening, type Charact } from './valve';
import { clamp } from '../core/units';
import { ActuatorFaults } from '../core/actuator';

export class GasNode extends PressNode {
  constructor(tag: string, p0: number, volume: number, rho = 1.2) {
    super(tag, p0, volume, 0);
    this.rho = rho;
  }
  override get kcomp(): number {
    return (this.rho * this.volume) / Math.max(5e4, this.p);
  }
  /** overdruk in mbar(g) */
  get mbarg(): number {
    return (this.p - this.pAmb) / 100;
  }
  override malfunctions(): MalfunctionDef[] {
    return [];
  }
}

/** turbulente opening met lineair gebied rond Δp = 0 (|Δp| < dpc) */
export function gasOrifice(av: number, rho: number, dp: number, dpc = 1): FlowEval {
  if (av <= 0) return { m: 0, g: 1e-9 };
  const k = av * Math.sqrt(Math.max(1e-3, rho));
  const a = Math.abs(dp);
  if (a < dpc) {
    const g = k / Math.sqrt(dpc);
    return { m: g * dp, g };
  }
  return { m: Math.sign(dp) * k * Math.sqrt(a), g: k / (2 * Math.sqrt(a)) };
}

abstract class GasElement implements FlowElement {
  from!: PressNode;
  to!: PressNode;
  zFrom = 0;
  zTo = 0;
  m = 0;
  /** dichtheid die de plant oplegt (bv. gemiddelde over ketel + RGR); null = stroomopwaartse knoop */
  rhoOverride: number | null = null;
  constructor(readonly tag: string) {}
  connect(from: PressNode, to: PressNode): this {
    this.from = from;
    this.to = to;
    return this;
  }
  protected rhoUp(dp: number): number {
    if (this.rhoOverride !== null) return this.rhoOverride;
    return dp >= 0 ? this.from.rho : this.to.rho;
  }
  prepare(_dt: number): void {}
  abstract eval(dp: number): FlowEval;
}

export class Opening extends GasElement implements Malfunctional {
  /** extra lekfactor (malfunctie, ×) */
  factor = 1;
  constructor(tag: string, public av: number) {
    super(tag);
  }
  eval(dp: number): FlowEval {
    return gasOrifice(this.av * this.factor, this.rhoUp(dp), dp);
  }
  malfunctions(): MalfunctionDef[] {
    return [{ id: 'factor', label: 'Openingsfactor (lek ×)', min: 0, max: 10, default: 1 }];
  }
  setMalfunction(_id: string, v: number): void {
    this.factor = Math.max(0, v);
  }
  getMalfunction(): number {
    return this.factor;
  }
}

export class Source extends GasElement {
  /** opgelegde massastroom kg/s (van 'from' naar 'to') */
  mSet = 0;
  eval(_dp: number): FlowEval {
    return { m: this.mSet, g: 1e-12 };
  }
}

export interface DamperCfg {
  avMax: number; // m² bij volle opening
  charact?: Charact;
  strokeTime?: number; // s 0→100 %
  failPos?: number; // 0..1 bij luchtverlies
  avMin?: number; // lek bij dicht
  avSeries?: number; // vaste serieweerstand (nozzles/spleet) [m²], ∞ = geen
  onOff?: boolean; // on/off-klep (HV) i.p.v. regelklep
}

/** Demper / regelklep / on-off klep in een gasleiding. Commando 0..1 (`cmd`); stand `pos` volgt met ramp. */
export class Damper extends GasElement implements Malfunctional {
  cmd = 0;
  pos = 0;
  airFail = false;
  stuck = false;
  /** malfunctie: inwendig lek (doorlaat bij gesloten klep) [m²] */
  leakAv = 0;
  /** standaardstoringen van de aandrijving (vast op stand, traag, stiction, positionerafwijking) */
  readonly faults = new ActuatorFaults();
  private cfg: Required<DamperCfg>;
  constructor(tag: string, c: DamperCfg) {
    super(tag);
    this.cfg = { charact: 'LINEAR', strokeTime: 10, failPos: 0, avMin: 0, avSeries: Infinity, onOff: false, ...c };
  }
  get failPos(): number {
    return this.cfg.failPos;
  }
  /** eindstanden (limit switches) */
  get isOpen(): boolean {
    return this.pos > 0.97;
  }
  get isClosed(): boolean {
    return this.pos < 0.03;
  }
  get av(): number {
    const a = this.cfg.avMin + this.leakAv + this.cfg.avMax * opening(this.cfg.charact, this.pos);
    if (!isFinite(this.cfg.avSeries)) return a;
    return a <= 0 ? 0 : 1 / Math.sqrt(1 / (a * a) + 1 / (this.cfg.avSeries * this.cfg.avSeries));
  }
  override prepare(dt: number): void {
    if (this.stuck) return;
    let target = this.airFail ? this.cfg.failPos : clamp(this.cmd, 0, 1);
    if (this.cfg.onOff) target = target >= 0.5 ? 1 : 0;
    target = this.faults.target(target, this.pos);
    const step = dt / Math.max(0.1, this.cfg.strokeTime * this.faults.slow);
    this.pos += clamp(target - this.pos, -step, step);
  }
  eval(dp: number): FlowEval {
    return gasOrifice(this.av, this.rhoUp(dp), dp);
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'airFail', label: 'Instrumentenlucht weg (naar fail-positie)', min: 0, max: 1, default: 0 },
      { id: 'stuck', label: 'Klep vast', min: 0, max: 1, default: 0 },
      { id: 'leak', label: 'Inwendig lek (doorlaat dicht)', min: 0, max: this.cfg.avMax * 0.05, default: 0, unit: 'm²' },
      ...this.faults.defs(),
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (this.faults.set(id, v)) return;
    if (id === 'airFail') this.airFail = v >= 0.5;
    else if (id === 'stuck') this.stuck = v >= 0.5;
    else if (id === 'leak') this.leakAv = Math.max(0, v);
  }
  getMalfunction(id: string): number {
    const f = this.faults.get(id);
    if (f !== undefined) return f;
    return id === 'airFail' ? +this.airFail : id === 'stuck' ? +this.stuck : id === 'leak' ? this.leakAv : 0;
  }
}

export interface FanCfg {
  qDesign: number; // m³/s (aanzuigcondities) bij 100 % toerental in het ontwerppunt
  dpDesign: number; // Pa totale drukverhoging bij qDesign, 100 %
  dpShutoff: number; // Pa bij q = 0, 100 %
  rhoRef: number; // kg/m³ waarvoor de curve geldt
  rampTime?: number; // s voor 0 → 100 % toerental
  startDelay?: number; // s tot 'running'-terugmelding
  minSpeed?: number; // fractie (VSD-minimum, bv. 10 Hz/50 Hz = 0,2)
  efficiency?: number;
  ratedPower?: number; // kW as
  /** Av van een stilstaande ventilator (doorstroming/terugstroming) */
  avStopped?: number;
}

/**
 * Centrifugaalventilator: Δp(q, s) = ρ/ρref·(s²·Δp0 − c·q²), c = (Δp0 − Δpd)/qd². Tegen een te hoge tegendruk
 * (Δp > s²Δp0) stroomt het gas terug via een steile curve. Stilstaand gedraagt de ventilator zich als opening avStopped.
 */
export class Fan extends GasElement implements Malfunctional {
  run = false; // startcommando
  speedRef = 0; // 0..1 VSD-setpoint
  speed = 0; // werkelijk toerental (fractie)
  running = false; // terugmelding
  tripped = false; // motor/VSD-alarm (malfunctie of beveiliging)
  degrade = 1; // curvefactor (vervuiling, 0..1)
  private tRun = 0;
  private c: number;
  readonly cfg: Required<FanCfg>;
  power = 0; // kW
  q = 0; // m³/s
  constructor(tag: string, c: FanCfg) {
    super(tag);
    this.cfg = { rampTime: 30, startDelay: 3, minSpeed: 0.2, efficiency: 0.75, ratedPower: 0, avStopped: 0.05, ...c };
    this.c = (c.dpShutoff - c.dpDesign) / (c.qDesign * c.qDesign);
    if (!this.cfg.ratedPower) this.cfg.ratedPower = (c.qDesign * c.dpDesign) / 1000 / this.cfg.efficiency / 0.8;
  }
  override prepare(dt: number): void {
    const on = this.run && !this.tripped;
    const target = on ? clamp(Math.max(this.cfg.minSpeed, this.speedRef), 0, 1) : 0;
    const step = dt / this.cfg.rampTime;
    this.speed += clamp(target - this.speed, -step * (on ? 1 : 0.5), step);
    if (this.speed < 0) this.speed = 0;
    this.tRun = on ? this.tRun + dt : 0;
    this.running = on && this.tRun >= this.cfg.startDelay;
  }
  private mOf(dp: number): number {
    const rho = this.rhoUp(dp);
    const s = this.speed * Math.sqrt(this.degrade);
    const H = -dp; // drukverhoging die de ventilator moet leveren
    const k = rho / this.cfg.rhoRef;
    if (s < 0.02) return gasOrifice(this.cfg.avStopped, rho, dp).m;
    const head0 = k * s * s * this.cfg.dpShutoff;
    const cc = k * this.c;
    let q: number;
    if (H <= head0) q = Math.sqrt((head0 - H) / cc);
    else q = -Math.sqrt((H - head0) / (cc * 25)); // terugstroming door een draaiende ventilator
    return rho * q;
  }
  eval(dp: number): FlowEval {
    const d = 2;
    const m = this.mOf(dp);
    const g = Math.max(1e-6, (this.mOf(dp + d) - this.mOf(dp - d)) / (2 * d));
    // lineariseer rond q ≈ 0 (wortelsingulariteit)
    return { m, g };
  }
  /** na de solver: werkelijk debiet en asvermogen */
  post(): void {
    const rho = this.m >= 0 ? this.from.rho : this.to.rho;
    this.q = this.m / Math.max(0.05, rho);
    const H = this.to.p - this.from.p;
    this.power = this.speed > 0.02 ? Math.max(0, (this.q * H) / 1000 / this.cfg.efficiency) + 0.03 * this.cfg.ratedPower * this.speed : 0;
  }
  /** belasting in % van het nominale vermogen (LD-signaal) */
  get load(): number {
    return (100 * this.power) / this.cfg.ratedPower;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'trip', label: 'Motor/VSD-trip', min: 0, max: 1, default: 0 },
      { id: 'degrade', label: 'Curve-degradatie (vervuiling)', min: 0.3, max: 1, default: 1 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'trip') this.tripped = v >= 0.5;
    else if (id === 'degrade') this.degrade = clamp(v, 0.3, 1);
  }
  getMalfunction(id: string): number {
    return id === 'trip' ? +this.tripped : id === 'degrade' ? this.degrade : 0;
  }
}

/**
 * Impliciet gasnetwerk met Newton-iteraties binnen elke tijdstap. Het HDPE-netwerk neemt één gelineariseerde stap
 * (goed voor vloeistofnetten met grote compressibiliteit); een rookgasnet heeft kleine knoopcapaciteiten t.o.v. de
 * debietgradiënten en sterk niet-lineaire ventilatorcurves → itereren tot de massabalans per knoop sluit.
 *   K_i·(p_i − p_i⁰)/dt = Σ_in m_k(p) − Σ_uit m_k(p)
 */
export class GasNetwork implements NetworkReport {
  nodes: PressNode[] = [];
  elements: FlowElement[] = [];
  iterations = 0;
  residual = 0;
  worstNode: string | null = null;
  converged = true;
  failures = 0;
  backtracks = 0;
  /** solverinstellingen (K-Spice PressureFlowNetwork: MaxIterations, tolerantie, MaxStep, drukgrenzen, line search) */
  settings: SolverSettings = { ...DEFAULT_SOLVER };
  /** melding bij een tijdstap zonder convergentie (Runtime error message options) */
  onNonConvergence: ((e: NonConvergence) => void) | null = null;
  constructor(readonly name = 'NET') {}
  get nodeCount(): number {
    return this.nodes.filter((n) => !n.fixed).length;
  }
  get elementCount(): number {
    return this.elements.length;
  }
  addNode<T extends PressNode>(n: T): T {
    this.nodes.push(n);
    return n;
  }
  addElement<T extends FlowElement>(e: T): T {
    this.elements.push(e);
    return e;
  }
  /**
   * Eén tijdstap: Newton-Raphson tot het grootste knoopresidu kleiner is dan de tolerantie. Neemt een volle stap het
   * residu niet genoeg af (bv. rond nuldebiet, waar de debietkarakteristiek S-vormig is), dan wordt teruggestapt langs
   * de Newton-richting (line search met backtracking, Numerical Recipes; K-Spice PressureFlowNetwork 3.3).
   * De argumenten overschrijven de instellingen voor deze ene stap (compatibel met bestaande oproepen).
   */
  step(dt: number, maxIt = this.settings.maxIterations, tolKg = this.settings.tolerance): void {
    const S = this.settings;
    for (const e of this.elements) e.prepare(dt);
    const free = this.nodes.filter((n) => !n.fixed);
    const idx = new Map<PressNode, number>();
    free.forEach((n, i) => idx.set(n, i));
    const N = free.length;
    const p0 = free.map((n) => n.p);
    const kc = free.map((n) => n.kcomp / dt);
    let it = 0;
    let res = 0;
    let worst = -1;
    let prevF = -1;
    let lam = 1;
    let prevP: number[] = [];
    let prevStep: Float64Array = new Float64Array(0);
    this.backtracks = 0;
    this.converged = false;
    for (; it < maxIt; it++) {
      const A = Array.from({ length: N }, () => new Float64Array(N));
      const r = new Float64Array(N); // residu: Σin − Σuit − K(p−p0)
      free.forEach((n, i) => {
        r[i] = -kc[i] * (n.p - p0[i]);
        A[i][i] += kc[i];
      });
      for (const e of this.elements) {
        const dp = e.from.p - e.to.p;
        const ev = e.eval(dp);
        e.m = ev.m;
        const i = idx.get(e.from);
        const j = idx.get(e.to);
        if (i !== undefined) {
          r[i] -= ev.m;
          A[i][i] += ev.g;
          if (j !== undefined) A[i][j] -= ev.g;
        }
        if (j !== undefined) {
          r[j] += ev.m;
          A[j][j] += ev.g;
          if (i !== undefined) A[j][i] -= ev.g;
        }
      }
      res = 0;
      worst = -1;
      let f = 0;
      for (let i = 0; i < N; i++) {
        const a = Math.abs(r[i]);
        f += 0.5 * r[i] * r[i];
        if (a > res) { res = a; worst = i; }
      }
      if (res < tolKg) {
        this.converged = true;
        break;
      }
      // line search: de vorige stap nam f = ½|r|² niet voldoende af → terugstappen langs dezelfde richting
      if (prevF >= 0 && f > prevF * (1 - 2 * S.alpha * lam) && this.backtracks < S.maxBacktracks) {
        const lq = (prevF * lam * lam) / Math.max(1e-300, f - prevF + 2 * prevF * lam);
        const ln = Math.min(0.5 * lam, Math.max(0.1 * lam, lq));
        free.forEach((n, i) => {
          n.p = Math.min(S.maxPressure, Math.max(S.minPressure, prevP[i] + ln * prevStep[i]));
        });
        lam = ln;
        this.backtracks++;
        continue;
      }
      const dP = solveDense(A, r);
      // demping: max. drukverandering per iteratie
      let mx = 0;
      for (let i = 0; i < N; i++) mx = Math.max(mx, Math.abs(dP[i]));
      const fd = mx > S.maxStep ? S.maxStep / mx : 1;
      prevF = f;
      prevP = free.map((n) => n.p);
      prevStep = dP.map((x) => fd * x);
      lam = 1;
      free.forEach((n, i) => {
        n.p = Math.min(S.maxPressure, Math.max(S.minPressure, n.p + fd * dP[i]));
      });
    }
    this.iterations = it;
    this.residual = res;
    this.worstNode = worst >= 0 ? free[worst].tag : null;
    if (!this.converged) {
      this.failures++;
      this.onNonConvergence?.({ network: this.name, residual: res, worstNode: this.worstNode, iterations: it });
    }
    for (const nd of this.nodes) nd.netFlow = 0;
    for (const e of this.elements) {
      e.from.netFlow -= e.m;
      e.to.netFlow += e.m;
    }
  }
}

function solveDense(A: Float64Array[], b: Float64Array): Float64Array {
  const n = b.length;
  const M = A.map((row, i) => {
    const r = new Float64Array(n + 1);
    r.set(row);
    r[n] = b[i];
    return r;
  });
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-30;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / d;
      if (f !== 0) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / (M[r][r] || 1e-30);
  }
  return x;
}
