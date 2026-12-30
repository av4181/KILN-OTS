/**
 * Watersysteem van de quench / EV-cooler:
 *   T-09002 blowdown water holding tank ← spui van de scrubber + industriewater van OSBL (XV-09001 FC)
 *   → P-09001-A/B (scrubber quench pumps) → persleiding W0906 → per lans TCV-09001…09004 (FO) → spray guns in T-09001
 *   ← spillback PCV-09001 (FC) terug naar de tank houdt de persdruk constant (PICAS-09014).
 *   Verstuivingslucht: perslucht van de utility via de drukregelaar PCV-09002 naar elke lans.
 *
 * Hydrauliek (quasi-stationair per stap): pompcurve Δp = Δp0·(1 − (Q/(n·Qmax))²); lans: m = kv·x·√(P − P_noz),
 * met P_noz = luchtdruk (tweestofsmondstuk); spillback: m = kv_s·x·√P. De persdruk volgt uit de massabalans (Brent, core/roots).
 * Verstuivingslucht per lans: vaste opening naar de koeltoren (~1 bar abs), isentrope gasstroming (κ = 1,4):
 *   m_air ∝ p_up·ψ(p_dn/p_up), kritisch (ψ* = 0,685) boven p_up/p_dn = 1,89 (± 0,9 barg), daaronder subkritisch tot 0
 *   bij 0 barg. Zonder lucht verstuift de lans als drukmondstuk: grove druppels (D32 → d32Max).
 *   (De vroegere lineaire benadering m ∝ p_up gaf ook bij 0 barg nog 20 % lucht.)
 * Tank: massa, ionentotalen (aqueous.Liquor, uit de spui), temperatuur (menging), overloop naar IPW.
 */
import { dissolvedSalts, zeroLiquor, type Liquor } from './aqueous';
import { brent } from '../../core/roots';

/** druk in de koeltoren aan de lansmonding [bar abs] */
const P_GCT = 1.0;
/** massastroom door een vaste opening ∝ p_up·ψ(p_dn/p_up) [relatief], isentroop, κ = 1,4 */
function orificeFlow(pUp: number, pDn = P_GCT): number {
  if (pUp <= pDn) return 0;
  const r = pDn / pUp;
  const psi = r <= 0.5283 ? 0.6847 : Math.sqrt(7 * (r ** (2 / 1.4) - r ** (2.4 / 1.4)));
  return pUp * psi;
}

export interface QuenchWaterCfg {
  /** tank: oppervlak [m²], hoogte [m], overloop [m] */
  tankArea: number;
  tankHeight: number;
  overflow: number;
  /** pomp: opvoerdruk bij nul debiet [bar] en maximaal debiet per pomp [kg/s] */
  pumpDp0: number;
  pumpQmax: number;
  /** kv per lansklep [kg/s/√bar], spillback [kg/s/√bar] */
  kvLance: number;
  kvSpill: number;
  /** industriewater via XV-09001 [kg/s] en temperatuur [°C] */
  makeupFlow: number;
  makeupT: number;
  /** perslucht: voedingsdruk [barg], nominale lansluchtdruk [barg] en luchtdebiet per lans daarbij [kg/s] */
  airSupply: number;
  airNom: number;
  airPerLance: number;
  lances: number;
}

export interface QuenchWaterInputs {
  pumps: [boolean, boolean];
  /** pompmodel: factor op de nuldebietdruk van de lopende pomp (slijtage, cavitatie) en extra weerstand (verstopping) */
  pumpHead?: number;
  pumpClog?: number;
  /** XV-09001 open */
  makeup: boolean;
  /** spillback PCV-09001 [0…1] */
  spill: number;
  /** TCV-09001…09004 [0…1] */
  tcv: number[];
  /** setpunt van de luchtdrukregelaar PCV-09002 [barg] (instructeur: storing) */
  airSet: number;
  /** lans in dienst (anders geen lucht/water: herstelklep dicht) */
  inService: boolean[];
}

export interface QuenchWaterOut {
  /** persdruk [barg], pompdebiet en spillback [kg/s] */
  header: number;
  pumpFlow: number;
  spill: number;
  /** water en lucht per lans [kg/s], waterdruk vóór het mondstuk [barg] */
  lance: number[];
  air: number[];
  lanceP: number[];
  airP: number;
  /** tankniveau [m] en [%], temperatuur [°C], overloop [kg/s], zoutgehalte [kg/kg] */
  level: number;
  levelPct: number;
  t: number;
  overflow: number;
  tds: number;
  /** overmaat zuur in het water [kmol HCl per kg] */
  acid: number;
}

export class QuenchWaterSystem {
  readonly inputs: QuenchWaterInputs;
  readonly out: QuenchWaterOut;
  M: number;
  mol: Liquor = zeroLiquor();
  T = 20;

  constructor(readonly cfg: QuenchWaterCfg) {
    const n = cfg.lances;
    this.M = cfg.tankArea * cfg.overflow * 0.6 * 1000;
    this.inputs = { pumps: [true, false], makeup: false, spill: 0.5, tcv: new Array(n).fill(0), airSet: cfg.airNom, inService: new Array(n).fill(true) };
    this.out = { header: 0, pumpFlow: 0, spill: 0, lance: new Array(n).fill(0), air: new Array(n).fill(0), lanceP: new Array(n).fill(0), airP: 0, level: 0, levelPct: 0, t: 20, overflow: 0, tds: 0, acid: 0 };
    this.updateLevel();
  }

  get conc(): Liquor {
    const m = Math.max(1, this.M);
    const l = this.mol;
    return { Na: l.Na / m, Cl: l.Cl / m, Br: l.Br / m, F: l.F / m, S4: l.S4 / m, S6: l.S6 / m, C: l.C / m };
  }

  private updateLevel(): void {
    const lv = this.M / 1000 / this.cfg.tankArea;
    this.out.level = lv;
    this.out.levelPct = (100 * lv) / this.cfg.tankHeight;
  }

  /** inflow = spui van de scrubber [kg/s] met concentraties [mol/kg] en temperatuur [°C] */
  step(dt: number, inflow: number, inConc: Liquor, inT: number): void {
    const c = this.cfg;
    const i = this.inputs;
    const n = i.pumps.filter(Boolean).length;
    const lv = this.M / 1000 / c.tankArea;
    const suction = lv > 0.05 * c.tankHeight; // pompen lopen droog onder 5 %
    // ── luchtdruk ──
    const airP = Math.min(c.airSupply, Math.max(0, i.airSet));
    // ── hydrauliek: P zo dat pompdebiet = lansen + spillback ──
    const lanceAt = (P: number, k: number): number =>
      i.inService[k] ? c.kvLance * Math.min(1, Math.max(0, i.tcv[k] ?? 0)) * Math.sqrt(Math.max(0, P - airP)) : 0;
    const demand = (P: number): number => {
      let s = c.kvSpill * Math.min(1, Math.max(0, i.spill)) * Math.sqrt(Math.max(0, P));
      for (let k = 0; k < c.lances; k++) s += lanceAt(P, k);
      return s;
    };
    const dp0 = i.pumpHead === undefined ? c.pumpDp0 : c.pumpDp0 * i.pumpHead;
    const qmax = i.pumpClog === undefined && i.pumpHead === undefined ? c.pumpQmax : c.pumpQmax * Math.sqrt((i.pumpHead ?? 1) / (1 + (i.pumpClog ?? 0)));
    const pump = (P: number): number => (n > 0 && suction ? n * qmax * Math.sqrt(Math.max(0, 1 - P / dp0)) : 0);
    let P = 0;
    if (n > 0 && suction) {
      P = brent((x) => pump(x) - demand(x), 0, dp0, { xtol: 1e-12 * dp0, name: 'fgt.quenchwater.P' }).x;
    }
    const lance = Array.from({ length: c.lances }, (_, k) => lanceAt(P, k));
    const spill = c.kvSpill * Math.min(1, Math.max(0, i.spill)) * Math.sqrt(Math.max(0, P));
    const air = Array.from({ length: c.lances }, (_, k) => (i.inService[k] ? (c.airPerLance * orificeFlow(airP + P_GCT)) / orificeFlow(c.airNom + P_GCT) : 0));
    const out = lance.reduce((a, b) => a + b, 0);
    // ── tank ──
    const mk = i.makeup ? c.makeupFlow : 0;
    const cc = this.conc;
    for (const key of Object.keys(this.mol) as (keyof Liquor)[]) this.mol[key] = Math.max(0, this.mol[key] + (inflow * (inConc[key] ?? 0) - out * cc[key]) * dt);
    const mIn = (inflow + mk) * dt;
    if (this.M + mIn > 1) this.T = (this.T * this.M + (inflow * inT + mk * c.makeupT) * dt) / (this.M + mIn);
    this.M = Math.max(0, this.M + (inflow + mk - out) * dt);
    let overflow = 0;
    const mMax = c.tankArea * c.overflow * 1000;
    if (this.M > mMax) {
      overflow = (this.M - mMax) / dt;
      const f = mMax / this.M;
      for (const key of Object.keys(this.mol) as (keyof Liquor)[]) this.mol[key] *= f;
      this.M = mMax;
    }
    this.updateLevel();
    const ds = dissolvedSalts(this.conc);
    Object.assign(this.out, {
      header: P, pumpFlow: out + spill, spill, lance, air, airP,
      t: this.T, overflow, tds: ds.salt, acid: ds.hcl / 1000,
    });
    // waterdruk vóór het mondstuk = luchtdruk + Δp over het mondstuk (rest valt over de TCV)
    this.out.lanceP = lance.map((m, k) => (i.inService[k] && m > 0 ? airP + Math.min(P - airP, (m / (1.4 * c.kvLance)) ** 2) : 0));
  }
}
