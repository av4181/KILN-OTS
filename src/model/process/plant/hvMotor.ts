/**
 * Hoogspanningsmotor met frequentieregelaar (VSD), zoals M-14001 van de ID-fan F-14001 (Struga PD-0014).
 * Elektrische en thermische grootheden voor de DCS (stroom, vermogen, spanning, cos φ) en de machinebewaking
 * (wikkelings- en lagertemperaturen, trillingen), plus de startteller van een HS-motor.
 *
 * Elektrisch (V/f-sturing, verliezen gesplitst in ijzer/wrijving ∝ n en koper ∝ koppel²):
 *   P_v  = P_v,n·(0,35·n + 0,65·(T/T_n)²),   T/T_n = (P_as/P_n)/n,   P_el = P_as + P_v
 *   U    = U_n·n (motorzijde),   I_w = P_el/(√3·U),   I = √(I_w² + I_m²),  I_m = I_n·sin φ_n,   cos φ = I_w/I,   P_net = P_el/η_VSD
 * Thermisch (eerste orde):
 *   wikkeling  τ_w·dT/dt = T_omg + ΔT_n·(P_v/P_v,n)/k_koel − T,   k_koel = 0,35 + 0,65·n (eigen ventilator)
 *   lagers     τ_b·dT/dt = T_omg + 30·n² + 0,15·(T_w − T_omg) [+ 0,12·(T_gas − T_omg) aan de ventilatorzijde] + defect − T
 * Trillingen (mm/s RMS): 0,6 + 1,6·n²·(1 + onbalans) [+ lagerdefect].
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

export interface HvMotorCfg {
  tag: string;
  uN: number; // kV
  pN: number; // kW
  rpmN: number;
  etaN: number;
  cosN: number;
  etaVsd: number;
  /** temperatuurstijging wikkeling bij nominaal [K] en tijdconstanten [s] */
  dTwN: number;
  tauW: number;
  tauB: number;
}

export interface HvMotorOut {
  current: number; // A
  voltage: number; // kV (motorzijde)
  pEl: number; // kW opgenomen door de motor
  pLine: number; // kW aan het net (VSD-ingang)
  cosPhi: number;
  freq: number; // Hz
  rpm: number;
  tWinding: number;
  tBrgMotor: number;
  tBrgFan: number;
  vibMotor: number;
  vibFan: number;
  /** aantal starts in het laatste uur, en of de motor "warm" is voor de startregel */
  startsLastHour: number;
  hot: boolean;
}

export const IDF_MOTOR: HvMotorCfg = { tag: 'M-14001', uN: 6, pN: 355, rpmN: 1490, etaN: 0.955, cosN: 0.86, etaVsd: 0.975, dTwN: 85, tauW: 2400, tauB: 1200 };

export class HvMotor implements Malfunctional {
  readonly tag: string;
  readonly iN: number;
  readonly out: HvMotorOut;
  /** malfuncties 0…1 */
  bearingMotor = 0;
  bearingFan = 0;
  cooling = 0;
  imbalance = 0;
  private starts: number[] = [];
  private wasOn = false;
  private t = 0;
  constructor(readonly cfg: HvMotorCfg, tAmb = 20) {
    this.tag = cfg.tag;
    this.iN = (cfg.pN * 1000) / (Math.sqrt(3) * cfg.uN * 1000 * cfg.etaN * cfg.cosN);
    this.out = { current: 0, voltage: 0, pEl: 0, pLine: 0, cosPhi: 0, freq: 0, rpm: 0, tWinding: tAmb, tBrgMotor: tAmb, tBrgFan: tAmb, vibMotor: 0, vibFan: 0, startsLastHour: 0, hot: false };
  }

  /** begintoestand: warm in bedrijf op toerental n (zonder startgeschiedenis) of koud stil */
  init(n: number, shaftKw: number, tGas: number, tAmb: number): void {
    this.starts = [];
    this.wasOn = n > 0.02;
    for (let k = 0; k < 400; k++) this.step(30, { on: this.wasOn, speed: n, shaftKw, tGas, tAmb, fanDegrade: 1 }, true);
  }

  step(dt: number, i: { on: boolean; speed: number; shaftKw: number; tGas: number; tAmb: number; fanDegrade: number }, init = false): void {
    const c = this.cfg, o = this.out;
    this.t += dt;
    if (!init && i.on && !this.wasOn) this.starts.push(this.t);
    this.wasOn = i.on;
    this.starts = this.starts.filter((x) => this.t - x < 3600);
    const n = Math.max(0, Math.min(1.05, i.speed));
    const live = i.on && n > 0.01;
    const pvN = c.pN * (1 / c.etaN - 1);
    const tq = live ? Math.max(0, i.shaftKw) / c.pN / Math.max(0.1, n) : 0;
    const pv = live ? pvN * (0.35 * n + 0.65 * tq * tq) : 0;
    const pEl = live ? Math.max(0, i.shaftKw) + pv : 0;
    const u = live ? c.uN * Math.max(0.05, n) : 0;
    const iM = Math.sqrt(1 - c.cosN * c.cosN) * this.iN; // magnetiseringsstroom (constant bij V/f)
    const iW = live ? (pEl * 1000) / (Math.sqrt(3) * u * 1000) : 0;
    const cur = live ? Math.sqrt(iW * iW + iM * iM) : 0;
    // thermisch
    const kc = (0.35 + 0.65 * (i.on ? n : 0)) * (1 - 0.6 * this.cooling);
    const twSs = i.tAmb + (c.dTwN * pv) / pvN / Math.max(0.15, kc);
    const a = (tau: number): number => Math.min(1, dt / tau);
    const tw = o.tWinding + (twSs - o.tWinding) * a(c.tauW / Math.max(0.35, kc));
    const base = 30 * n * n + 0.15 * (tw - i.tAmb);
    const tbM = i.tAmb + base + 35 * this.bearingMotor * n;
    const tbF = i.tAmb + base + 0.12 * Math.max(0, i.tGas - i.tAmb) + 35 * this.bearingFan * n;
    const unb = this.imbalance * 3 + (1 - i.fanDegrade) * 2;
    Object.assign(o, {
      current: cur, voltage: u, pEl, pLine: pEl / c.etaVsd, cosPhi: cur > 0 ? iW / cur : 0, freq: live ? 50 * n : 0, rpm: live ? c.rpmN * n : 0,
      tWinding: tw,
      tBrgMotor: o.tBrgMotor + (tbM - o.tBrgMotor) * a(c.tauB),
      tBrgFan: o.tBrgFan + (tbF - o.tBrgFan) * a(c.tauB),
      vibMotor: live ? 0.6 + 1.6 * n * n * (1 + 0.3 * unb) + 4 * this.bearingMotor * n : 0.05,
      vibFan: live ? 0.6 + 1.6 * n * n * (1 + unb) + 4 * this.bearingFan * n : 0.05,
      startsLastHour: this.starts.length,
      hot: tw > i.tAmb + 0.5 * c.dTwN,
    });
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'bearingMotor', label: 'Lagerschade motorzijde (TIA-14001 / VIA-14001 stijgen)', min: 0, max: 1, default: 0 },
      { id: 'bearingFan', label: 'Lagerschade ventilatorzijde (TIA-14002 / VIA-14002 stijgen)', min: 0, max: 1, default: 0 },
      { id: 'cooling', label: 'Motorkoeling verstopt (wikkelingstemperatuur stijgt)', min: 0, max: 1, default: 0 },
      { id: 'imbalance', label: 'Onbalans waaier (aanslag) – trillingen ventilatorzijde', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    const x = Math.min(1, Math.max(0, v));
    if (id === 'bearingMotor') this.bearingMotor = x;
    else if (id === 'bearingFan') this.bearingFan = x;
    else if (id === 'cooling') this.cooling = x;
    else if (id === 'imbalance') this.imbalance = x;
  }
  getMalfunction(id: string): number {
    return id === 'bearingMotor' ? this.bearingMotor : id === 'bearingFan' ? this.bearingFan : id === 'cooling' ? this.cooling : id === 'imbalance' ? this.imbalance : 0;
  }
}
