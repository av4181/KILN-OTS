/**
 * Noodwatertank T-12001 (Struga PD-0012): staat onder persluchtdruk (via V-12101, PIAS-12011) en hoog genoeg boven de
 * quench (noot 2) zodat het water zonder pomp naar T-12002 loopt via XV-12001 / XV-12002 (beide FC). Vullen met
 * industriewater (V-12401). PSV-12001 begrenst de druk.
 *
 *   debiet = Q_max·klep·√((p_g + ρ·g·h·1e-5) / p_ref)        p_g = overdruk boven het water [barg]
 *   met perslucht: p_g → p_lucht (snel); zonder: isotherme expansie van het luchtkussen (p_abs·V_gas = cte).
 */
export interface EmergencyTankCfg {
  volume: number; // m³
  height: number; // m
  pAir: number; // barg (persluchtnet na reduceerventiel)
  psv: number; // barg
  qMax: number; // kg/s bij pRef en beide kleppen open
  pRef: number; // barg
  refill: number; // kg/s
  levelInit: number; // fractie
}

export interface EmergencyTankOut {
  level: number; // m
  levelPct: number;
  p: number; // barg
  flow: number; // kg/s naar de quench
}

export class EmergencyWaterTank {
  /** water [kg] en overdruk boven het water [barg] */
  M: number;
  p: number;
  readonly inputs = { valve: 0, air: true, refill: false };
  readonly out: EmergencyTankOut = { level: 0, levelPct: 0, p: 0, flow: 0 };
  constructor(readonly cfg: EmergencyTankCfg) {
    this.M = cfg.volume * cfg.levelInit * 1000;
    this.p = cfg.pAir;
    this.calc(0);
  }
  init(levelFrac = this.cfg.levelInit): void {
    this.M = this.cfg.volume * levelFrac * 1000;
    this.p = this.cfg.pAir;
    this.calc(0);
  }
  private get vWater(): number {
    return this.M / 1000;
  }
  private calc(flow: number): void {
    const c = this.cfg;
    const h = (this.vWater / c.volume) * c.height;
    Object.assign(this.out, { level: h, levelPct: (100 * this.vWater) / c.volume, p: this.p, flow });
  }
  step(dt: number): void {
    const c = this.cfg, i = this.inputs;
    const h = (this.vWater / c.volume) * c.height;
    const head = Math.max(0, this.p + (1000 * 9.81 * h) / 1e5);
    let flow = this.M > 1 ? c.qMax * Math.min(1, Math.max(0, i.valve)) * Math.sqrt(head / c.pRef) : 0;
    flow = Math.min(flow, this.M / dt);
    const vGas0 = Math.max(0.05, c.volume - this.vWater);
    this.M += ((i.refill ? c.refill : 0) - flow) * dt;
    this.M = Math.min(c.volume * 1000 * 0.98, Math.max(0, this.M));
    const vGas1 = Math.max(0.05, c.volume - this.vWater);
    // luchtkussen: isotherm, daarna (als V-12101 open) terug naar de netdruk
    let pAbs = ((this.p + 1.013) * vGas0) / vGas1;
    if (i.air) pAbs += (c.pAir + 1.013 - pAbs) * Math.min(1, dt / 5);
    this.p = Math.min(c.psv, Math.max(0, pAbs - 1.013));
    this.calc(flow);
  }
}
