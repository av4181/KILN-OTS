/**
 * Goed gemengde gaszone met bekleding (naverbrandingskamer, ontslakkingskamer) en hulpfuncties om brandstofstromen
 * naar gas om te zetten.
 *
 * Energiebalans per zone (quasi-stationair, gas heeft ≈ seconden verblijftijd; de traagheid zit in de wand):
 *   Σ H_in(voelbaar) + Q_reactie + Q_pyro − Q_latent  =  H_uit(T) + Q_wand(T) + Q_extra(T)
 * Q_reactie = LHV van de geoxideerde species; de oxidatiefractie hangt af van de zuurstofbalans en van de zonetemperatuur
 * van de vorige stap (ontsteking/doven ontstaat zo dynamisch, zonder meervoudige oplossingen in één stap).
 */
import type { ResolvedFuel } from '../thermo/fuel';
import {
  H_FG_WATER,
  I,
  MW,
  SIGMA,
  K,
  addTo,
  chemFlow,
  gasEmissivity,
  hFlow,
  o2Demand,
  oxidationEta,
  oxidize,
  solveT,
  total,
  vec,
  type Vec,
} from '../thermo/thermo';
import type { Wall } from '../kiln/wall';

export interface GasIn {
  n: Vec; // kmol/s
  h: number; // kW (voelbaar + eventuele vrijgezette chemische/latente warmte)
}

/** Vloeistof (verneveld) → gas: water verdampt (latente warmte uit het gas), de organische pool valt uiteen in species. */
export function liquidToGas(f: ResolvedFuel, kgs: number, tIn = 20): GasIn {
  const n = vec();
  if (kgs <= 0) return { n, h: 0 };
  const wat = (kgs * f.w.H2O) / MW.H2O;
  n[I.H2O] += wat;
  const pool = kgs * f.vol;
  addTo(n, f.volProducts, pool);
  // brandstof komt binnen bij tIn (≈ 25 °C-referentie): latente warmte water + pyrolyse-sluitterm
  const h = -wat * H_FG_WATER + pool * f.qPyro + (tIn - 25) * kgs * 2.0;
  // de vluchtige species bestaan pas als gas: hun voelbare warmte tot tIn verwaarlozen we (bijna 25 °C)
  return { n, h };
}

/** Gasvormige brandstof (geen vlam) → species + sluitterm. */
export function gasFuelToGas(f: ResolvedFuel, kgs: number, tIn = 20): GasIn {
  const n = vec();
  if (kgs <= 0) return { n, h: 0 };
  addTo(n, f.volProducts, kgs * f.vol);
  return { n, h: kgs * f.vol * f.qPyro + hFlow(n, tIn) };
}

export interface ZoneCfg {
  name: string;
  volume: number; // m³
  wallArea: number; // m²
  beam: number; // m (gemiddelde straalweglengte ≈ 3,6 V/A)
  mix: number; // mengefficiëntie (0..1)
  epsWall?: number;
  hConv?: number; // kW/m²/K
}

export class GasZone {
  T: number;
  out: Vec = vec();
  /** vrijgezette verbrandingswarmte [kW], warmte naar wand [kW], extra verlies [kW] */
  qRx = 0;
  qWall = 0;
  qExtra = 0;
  /** chemische energie (LHV) die onverbrand de zone verlaat [kW] */
  qChemOut = 0;
  hOut = 0;
  eta = 0;
  /** werkelijk volumedebiet [m³/s] en gemiddelde verblijftijd [s] */
  qAct = 0;
  residence = 0;
  constructor(readonly cfg: ZoneCfg, readonly wall: Wall, t0 = 20) {
    this.T = t0;
  }
  /**
   * @param ins inkomende stromen   @param pAbs absolute druk [Pa]   @param extraLoss bijkomend T-afhankelijk verlies (bv. straling naar het waterbad)
   */
  step(ins: GasIn[], dt: number, pAbs = 101325, extraLoss: (t: number) => number = () => 0): void {
    const n = vec();
    let H = 0;
    for (const s of ins) {
      addTo(n, s.n);
      H += s.h;
    }
    if (n[I.O2] < 0) n[I.O2] = 0;
    const dem = o2Demand(n);
    this.eta = oxidationEta(n[I.O2], dem, Math.max(this.T, this.wall.tFace), this.cfg.mix);
    this.qRx = oxidize(n, this.eta);
    H += this.qRx;
    const epsg = gasEmissivity(n, this.cfg.beam);
    const ew = this.cfg.epsWall ?? 0.85;
    const hc = this.cfg.hConv ?? 0.012;
    const A = this.cfg.wallArea;
    const tw = this.wall.tFace;
    const lw = (t: number): number => A * (SIGMA * epsg * ((1 + ew) / 2) * (K(t) ** 4 - K(tw) ** 4) + hc * (t - tw));
    if (total(n) > 1e-9) {
      this.T = solveT(n, H, (t) => lw(t) + extraLoss(t), this.T);
      this.qWall = lw(this.T);
      this.qExtra = extraLoss(this.T);
    } else {
      // geen doorstroming: zone volgt de wand (natuurlijke convectie)
      this.T += (tw - this.T) * Math.min(1, dt / 60);
      this.qWall = 0;
      this.qExtra = 0;
    }
    this.wall.step(this.qWall, dt);
    this.out = n;
    this.hOut = hFlow(n, this.T);
    this.qChemOut = chemFlow(n);
    const rho = (pAbs * (total(n) > 0 ? 1 : 1)) / (8314.462 * K(this.T));
    this.qAct = total(n) / rho; // kmol/s ÷ kmol/m³
    this.residence = this.qAct > 1e-6 ? this.cfg.volume / this.qAct : Infinity;
  }
}
