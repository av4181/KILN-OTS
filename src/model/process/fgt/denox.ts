/**
 * DeNOx, naar K-Spice FixedCatalystBedReactor en ReactionConfiguration, voor installaties die het hebben. Deze installatie heeft
 * geen DeNOx; met een configuratie zonder `denox` rekent de rookgasreiniging zoals voorheen.
 *
 * SNCR (selectieve niet-katalytische reductie): ammoniakwater of ureum in de naverbrander.
 *   4 NO + 4 NH3 + O2 → 4 N2 + 6 H2O, alleen in een temperatuurvenster (± 850–1050 °C):
 *   η = η_max · exp(−((T − T_opt)/σ)²) · (1 − exp(−k·NSR)),   NSR = NH3/NOx (molair)
 *   Onder het venster reageert de ammoniak niet (slip), boven ± 1050 °C verbrandt een deel tot NO.
 *   In dit model werkt de SNCR op het rookgas dat de rookgasreiniging binnenkomt, met de temperatuur van de
 *   naverbrander als ingang (de controller zet ze). De NOx-analyse aan de SCC-uitlaat ziet de reductie niet.
 *
 * SCR (katalytisch, achteraan na de wasser, met opwarming):
 *   X_NO = (1 − exp(−k·a·V/Q)) · min(1, NSR),   k = k_ref · exp(−E/R · (1/T − 1/T_ref))
 *   a = activiteit van de katalysator: veroudert langzaam; onder de minimumtemperatuur zetten ammonium(bi)sulfaat
 *   (NH3 + SO3) zich af en daalt ze snel (klassieke bedieningsfout). Drukval ∝ Q², hoger bij vervuiling.
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { cpFlow } from '../thermo/thermo';
import { am3, cloneStream, type FlueStream } from './stream';

const MW_NH3 = 17.031;
const MW_UREA = 60.056;

export interface SncrCfg {
  tag?: string;
  reagent: 'ammonia' | 'urea';
  /** maximale dosering oplossing [kg/h] en gewichtsfractie actieve stof */
  reagentMax: number;
  wt: number;
  etaMax?: number;
  tOpt?: number;
  tWidth?: number;
  kNsr?: number;
}

export class Sncr implements Malfunctional {
  readonly tag: string;
  readonly inputs = { reagent: 0, tFurnace: 950 };
  readonly out = { nh3: 0, nsr: 0, eta: 0, reduced: 0, slip: 0, reagentKgh: 0, window: 0 };
  /** storingen: verstopte lansen (fractie), reagens weg */
  nozzleBlock = 0;
  reagentLoss = false;
  constructor(readonly cfg: SncrCfg) {
    this.tag = cfg.tag ?? 'SNCR';
  }
  apply(gin: FlueStream): FlueStream {
    const c = this.cfg;
    const g = cloneStream(gin);
    const kgh = this.reagentLoss ? 0 : c.reagentMax * Math.min(1, Math.max(0, this.inputs.reagent)) * (1 - Math.min(1, this.nozzleBlock));
    const nh3 = ((kgh / 3600) * c.wt * (c.reagent === 'urea' ? 2 : 1)) / (c.reagent === 'urea' ? MW_UREA : MW_NH3);
    const nox = g.tr.NO + g.tr.NO2;
    const T = this.inputs.tFurnace;
    const w = Math.exp(-(((T - (c.tOpt ?? 950)) / (c.tWidth ?? 90)) ** 2));
    const nsr = nox > 1e-12 ? nh3 / nox : 0;
    const eta = (c.etaMax ?? 0.7) * w * (1 - Math.exp(-(c.kNsr ?? 1.6) * nsr));
    const reduced = Math.min(eta * nox, nh3);
    // boven ± 1050 °C verbrandt een deel van de overgebleven ammoniak tot NO
    const ox = (nh3 - reduced) * 0.5 * Math.min(1, Math.max(0, (T - 1050) / 150));
    const keep = nox > 1e-12 ? 1 - reduced / nox : 1;
    g.tr.NO = g.tr.NO * keep + ox;
    g.tr.NO2 *= keep;
    const slip = Math.max(0, nh3 - reduced - ox);
    g.tr.NH3 += slip;
    Object.assign(this.out, { nh3, nsr, eta: nox > 1e-12 ? reduced / nox : 0, reduced, slip, reagentKgh: kgh, window: w });
    return g;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'nozzleBlock', label: 'Lansen verstopt (fractie)', min: 0, max: 1, default: 0 },
      { id: 'reagentLoss', label: 'Reagens weg (tank leeg / pomp defect)', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'nozzleBlock') this.nozzleBlock = Math.min(1, Math.max(0, v));
    else if (id === 'reagentLoss') this.reagentLoss = v >= 0.5;
  }
  getMalfunction(id: string): number {
    return id === 'nozzleBlock' ? this.nozzleBlock : id === 'reagentLoss' ? +this.reagentLoss : 0;
  }
}

export interface ScrCfg {
  tag?: string;
  /** katalysatorvolume [m³] */
  volume: number;
  /** reactiesnelheid bij T_ref [1/s] en activeringstemperatuur E/R [K] */
  kRef: number;
  tRef: number;
  eaR: number;
  /** maximale dosering ammoniakwater [kg/h] en gewichtsfractie */
  reagentMax: number;
  wt: number;
  /** minimumtemperatuur (ammoniumbisulfaat) [°C] en activiteitsverlies per uur daaronder (per 10 °C te koud) */
  tMin: number;
  absLossPerHour?: number;
  /** veroudering: activiteitsverlies per bedrijfsuur */
  agingPerHour?: number;
  /** drukval bij het nominale debiet [Pa] en nominaal debiet [m³/s] */
  dpNom: number;
  qNom: number;
}

export class Scr implements Malfunctional {
  readonly tag: string;
  /** opwarming vóór de katalysator: gewenste temperatuur [°C] (0 = geen opwarming) */
  readonly inputs = { reagent: 0, reheatT: 0 };
  readonly out = { t: 20, nh3: 0, nsr: 0, x: 0, slip: 0, reagentKgh: 0, reheatKw: 0, dp: 0, activity: 1 };
  /** activiteit van de katalysator 0…1 (toestand) */
  activity = 1;
  // storingen
  poisoning = 0;
  plugging = 0;
  reagentLoss = false;
  constructor(readonly cfg: ScrCfg) {
    this.tag = cfg.tag ?? 'SCR';
  }
  apply(gin: FlueStream, dt: number): FlueStream {
    const c = this.cfg;
    const g = cloneStream(gin);
    // opwarming (stoomverhitter / kanaalbrander)
    let reheatKw = 0;
    if (this.inputs.reheatT > g.t) {
      reheatKw = cpFlow(g.n, g.t) * (this.inputs.reheatT - g.t);
      g.t = this.inputs.reheatT;
    }
    const kgh = this.reagentLoss ? 0 : c.reagentMax * Math.min(1, Math.max(0, this.inputs.reagent));
    const nh3 = g.tr.NH3 + ((kgh / 3600) * c.wt) / MW_NH3;
    const nox = g.tr.NO + g.tr.NO2;
    const T = g.t + 273.15;
    const q = Math.max(1e-6, am3(g));
    const a = Math.max(0, this.activity * (1 - this.poisoning));
    const k = c.kRef * Math.exp(-c.eaR * (1 / T - 1 / (c.tRef + 273.15)));
    const ek = 1 - Math.exp(-(k * a * c.volume) / q);
    const nsr = nox > 1e-12 ? nh3 / nox : 0;
    const x = ek * Math.min(1, nsr);
    const reduced = Math.min(x * nox, nh3);
    g.tr.NO *= 1 - x;
    g.tr.NO2 *= 1 - x;
    g.tr.NH3 = Math.max(0, nh3 - reduced);
    // activiteit: veroudering en ammoniumbisulfaat onder de minimumtemperatuur (alleen met NH3 en SO3 aanwezig)
    let loss = (c.agingPerHour ?? 2e-5) * (dt / 3600) * (q > 0.01 ? 1 : 0);
    if (g.t < c.tMin && nh3 > 1e-9 && g.tr.SO3 > 1e-12) loss += (c.absLossPerHour ?? 0.05) * ((c.tMin - g.t) / 10) * (dt / 3600);
    this.activity = Math.max(0, this.activity - loss);
    const dp = c.dpNom * (q / c.qNom) ** 2 * (1 + this.plugging);
    g.p = Math.max(0.5, g.p - dp / 1e5);
    Object.assign(this.out, { t: g.t, nh3, nsr, x, slip: g.tr.NH3, reagentKgh: kgh, reheatKw, dp, activity: this.activity });
    return g;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'poisoning', label: 'Katalysatorvergiftiging (activiteitsverlies)', min: 0, max: 0.9, default: 0 },
      { id: 'plugging', label: 'Vervuilde katalysator (drukval ×(1+x))', min: 0, max: 3, default: 0 },
      { id: 'reagentLoss', label: 'Ammoniakwater weg', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'poisoning') this.poisoning = Math.min(0.9, Math.max(0, v));
    else if (id === 'plugging') this.plugging = Math.max(0, v);
    else if (id === 'reagentLoss') this.reagentLoss = v >= 0.5;
  }
  getMalfunction(id: string): number {
    return id === 'poisoning' ? this.poisoning : id === 'plugging' ? this.plugging : id === 'reagentLoss' ? +this.reagentLoss : 0;
  }
}
