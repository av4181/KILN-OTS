/**
 * Spuisysteem van de ketel:
 *  - continue spui (CBD): regelklep met orifice op de trommel, verzadigd water → flash tank
 *  - flash tank (CBD-ontspanner): het spuiwater ontspant tot de druk van de ontgasser; de flashstoom gaat naar de
 *    ontgasser (warmteterugwinning), het resterende water naar het spuivat
 *  - spuivat (blowdown vessel, atmosferisch): ontvangt het water van de flash tank, de intermitterende spui (IBD,
 *    bodemspui trommel/collectoren) en afvoeren; flashstoom via de ontluchting naar buiten; koelwaterinspuiting houdt
 *    de afvoer onder de lozingstemperatuur; overloop naar de goot (procesbeschrijving B14: naar de askoeling)
 *
 * Bronnen:
 *  - Orifice_continuous_BlowDown.xlsm (HP Valves, Th. Breuls 1997): massastroomdichtheid door de orifice als functie
 *    van het drukverschil (verzadigd water, blad "curve"), klepkarakteristiek lift ↔ debiet, dimensionering van de
 *    orifice (Calculs HP: H15) en de opening bij basislast (H25)
 *  - Flash_Tank_design.xlsm: diameter uit de toelaatbare massastroomdichtheid G = 800·(p/280)·(693,15/T) en het
 *    drukverlies Δp = G²/(2ρ)·(56 + l/d) zonder, 72·G²/(2ρ) met vortex breaker
 *
 * Eenheden: bar, °C, kg/s, kJ/kg, m.
 */
import * as W from '../thermo/water';
import { P_ATM_ABS as P_ATM, sat, type Stream } from './vessel';

// ── continue spuiklep (HP Valves) ────────────────────────────────────────────────────────────────────────────────────

/** drukverschil [bar] → massastroomdichtheid door de orifice [kg/(m²·s)] voor verzadigd water (blad "curve") */
const FLUX: [number, number][] = [
  [1, 3000], [1.5, 3950], [2, 4550], [4, 7000], [6, 8900], [8, 10232.929922807549], [10, 11668.096170609644],
  [15, 15205.475297324992], [25, 20137.2424986239], [35, 25000], [45, 29500], [60, 35000], [70, 39264.49353996005],
  [82.60379495771794, 44500], [96.16122783836656, 51050.499997540704], [150, 62230.028516916034], [200, 70500],
  [210, 70000], [220, 68000], [230, 65000],
];
/** klepkarakteristiek: % debiet ↔ % lift */
const FLOW_LIFT: [number, number][] = [
  [0, 0], [5, 2], [7, 5], [8, 10], [10, 20], [12, 30], [16.5, 40], [22, 50], [30, 60], [47, 70], [70, 80], [90, 90], [96.5, 95], [100, 100],
];

function interp(tab: [number, number][], x: number, col: 0 | 1 = 0): number {
  const a = col;
  const b = 1 - col;
  if (x <= tab[0][a]) return tab[0][b];
  for (let k = 1; k < tab.length; k++) {
    if (x < tab[k][a]) {
      const [x0, y0] = [tab[k - 1][a], tab[k - 1][b]];
      const [x1, y1] = [tab[k][a], tab[k][b]];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return tab[tab.length - 1][b];
}

/** massastroomdichtheid [kg/(m²·s)] bij drukverschil dp [bar]; onder 1 bar ~ √dp */
export function cbdMassFlux(dp: number): number {
  if (!(dp > 0)) return 0;
  if (dp < 1) return FLUX[0][1] * Math.sqrt(dp);
  return interp(FLUX, Math.min(230, dp));
}
/** % debiet bij % lift (klepkarakteristiek) */
export const flowAtLift = (liftPct: number): number => interp(FLOW_LIFT, Math.min(100, Math.max(0, liftPct)), 1);
/** % lift bij % debiet */
export const liftAtFlow = (flowPct: number): number => interp(FLOW_LIFT, Math.min(100, Math.max(0, flowPct)), 0);

/** debiet door de continue spuiklep [kg/s]: orifice d [m], lift 0…1, drukverschil [bar] */
export function cbdFlow(d: number, lift: number, dp: number): number {
  return ((Math.PI / 4) * d * d * cbdMassFlux(dp) * flowAtLift(lift * 100)) / 100;
}
/** orificediameter [m] voor een spuidebiet m [kg/s] bij een drukverschil [bar] en lift [%] (sheet H15) */
export const cbdOrificeDiameter = (m: number, dp: number, liftPct = 100): number => Math.sqrt((4 * (m / (flowAtLift(liftPct) / 100))) / (Math.PI * cbdMassFlux(dp)));
/** lift [%] om m [kg/s] te spuien met orifice d [m] bij een drukverschil [bar] (sheet H25) */
export const cbdLift = (m: number, d: number, dp: number): number => liftAtFlow((m / ((Math.PI / 4) * d * d * cbdMassFlux(dp))) * 100);

// ── flash tank ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** fractie die flasht bij ontspanning van enthalpie h [kJ/kg] naar druk p [bar] */
export function flashFraction(h: number, p: number): number {
  const s = sat(p);
  return Math.min(1, Math.max(0, (h - s.hf) / (s.hg - s.hf)));
}
/** toelaatbare massastroomdichtheid in de flash tank [kg/(m²·s)] (Flash_Tank_design: 800·(p/280)·(693,15/T)) */
export const flashTankMaxFlux = (p: number, t: number): number => 800 * (p / 280) * (693.15 / (t + 273.15));
/** binnendiameter van de flash tank [m] voor m [kg/s] verdeeld over n tanks */
export const flashTankDiameter = (m: number, p: number, t: number, n = 1): number => Math.sqrt(((m / n) * 4) / (Math.PI * flashTankMaxFlux(p, t)));
/** drukverlies [Pa] voor massastroomdichtheid G, dichtheid ρ, leidinglengte l en uitlaatdiameter d (of met vortex breaker) */
export const flashTankDp = (G: number, rho: number, l: number, d: number, vortexBreaker = false): number =>
  ((G * G) / (2 * rho)) * (vortexBreaker ? 72 : 56 + l / d);

export interface FlashResult {
  /** stoom naar de ontgasser en water naar het spuivat (verzadigd bij p) */
  steam: Stream;
  water: Stream;
  x: number;
}
/** stationaire ontspanning van een stroom tot druk p (de flash tank heeft een kleine inhoud, niveauregeling ideaal) */
export function flash(inp: Stream, p: number): FlashResult {
  const s = sat(p);
  const x = flashFraction(inp.h, p);
  return { steam: { m: inp.m * x, h: s.hg }, water: { m: inp.m * (1 - x), h: x > 0 ? s.hf : inp.h }, x };
}

// ── spuivat (atmosferisch) ───────────────────────────────────────────────────────────────────────────────────────────

export interface BlowdownVesselCfg {
  /** staand vat: binnendiameter en cilindrische hoogte [m] */
  diameter: number;
  height: number;
  /** overloop (hoogte vanaf de bodem) [m] en overloopcoëfficiënt [kg/s per m^1,5] */
  weir: number;
  weirCoeff?: number;
  /** koelwater: maximaal debiet [kg/s] en temperatuur [°C] */
  coolingMax: number;
  coolingT: number;
  /** lozingstemperatuur (alarmgrens) [°C] */
  dischargeLimit?: number;
  /** niveaugeregelde afvoerklep (B14: TCV-08003 via LICA-08007): debiet volledig open bij vol vat [kg/s]; zonder → stuw */
  drainMax?: number;
  /** indirecte koelspiraal (B14: industriewater, handkleppen V-08104/V-08105): UA volledig open [kW/K]; zonder → koelwater
   *  wordt bijgemengd (coolingMax) */
  coilUA?: number;
}

export interface BlowdownVesselOut {
  t: number;
  level: number;
  vent: number;
  drain: number;
  cooling: number;
  /** warmte afgevoerd door de koelspiraal [kW] */
  coilQ: number;
  alarmHot: boolean;
}

/**
 * Atmosferisch spuivat: watermassa M [kg] en enthalpie H [kJ] als toestand. Alles boven verzadigd water bij 1 atm
 * flasht meteen en verlaat het vat via de ontluchting; overloop over een stuw naar de goot.
 */
export class BlowdownVessel {
  M: number;
  H: number;
  out: BlowdownVesselOut;
  private readonly area: number;
  constructor(readonly cfg: BlowdownVesselCfg, t0 = 20) {
    this.area = (Math.PI / 4) * cfg.diameter ** 2;
    this.M = this.area * cfg.weir * 0.8 * 998;
    this.H = this.M * W.h(P_ATM, t0);
    this.out = { t: t0, level: cfg.weir * 0.8, vent: 0, drain: 0, cooling: 0, coilQ: 0, alarmHot: false };
  }
  /** inflow: spuiwater (verzadigd onder druk of na flash), coolingValve 0…1, drainValve 0…1 (alleen met drainMax) */
  step(dt: number, inflow: Stream[], coolingValve: number, drainValve = 0): BlowdownVesselOut {
    const c = this.cfg;
    const hf = sat(P_ATM).hf;
    const r = sat(P_ATM).hg - hf;
    const cv = Math.min(1, Math.max(0, coolingValve));
    const cooling = c.coilUA ? 0 : c.coolingMax * cv;
    let m = cooling;
    let H = cooling * W.h(P_ATM, c.coolingT);
    // koelspiraal: warmte weg zonder massa
    const tNow = W.tPH(P_ATM, Math.min(hf, this.H / Math.max(1, this.M))).t;
    const coilQ = c.coilUA ? Math.max(0, c.coilUA * cv * (tNow - c.coolingT)) : 0;
    H -= coilQ;
    // heet spuiwater flasht al bij de inlaat (tangentiële inlaat): stoom naar de ontluchting, water op 100 °C in het vat
    let vent = 0;
    for (const s of inflow) {
      const x = s.h > hf ? (s.h - hf) / r : 0;
      vent += s.m * x;
      m += s.m * (1 - x);
      H += s.m * (1 - x) * (x > 0 ? hf : s.h);
    }
    this.M += m * dt;
    this.H += H * dt;
    // wat daarna nog boven verzadiging ligt, verdampt ook
    const h = this.H / Math.max(1, this.M);
    if (h > hf) {
      const steam = (this.M * (h - hf)) / r;
      this.M -= steam;
      this.H = this.M * hf;
      vent += steam / dt;
    }
    const rho = 1 / W.v(P_ATM, Math.min(99.9, W.tPH(P_ATM, Math.min(hf, this.H / this.M)).t));
    const level = this.M / rho / this.area;
    const over = level > c.weir ? (c.weirCoeff ?? 400) * (level - c.weir) ** 1.5 : 0;
    const valve = c.drainMax ? c.drainMax * Math.min(1, Math.max(0, drainValve)) * Math.sqrt(Math.max(0, level / c.height)) : 0;
    const drain = Math.min(this.M / dt, over + valve);
    const hNow = this.H / this.M;
    this.M -= drain * dt;
    this.H -= drain * hNow * dt;
    const t = W.tPH(P_ATM, Math.min(hf, hNow)).t;
    this.out = { t, level: this.M / rho / this.area, vent, drain, cooling, coilQ, alarmHot: drain > 0 && t > (c.dischargeLimit ?? 60) };
    return this.out;
  }
}
