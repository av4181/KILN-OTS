/**
 * Gemeenschappelijke basis voor vaten met water en stoom in evenwicht: stoomtrommel, ontgasser, flash tank, spuivat.
 *
 * Toestand = totale massa M [kg] en totale energie E [kJ] (inwendige energie van water + stoom + metaal op
 * vaattemperatuur) in een vast volume. Daaruit volgen druk, temperatuur, watervolume en niveau:
 *  - verzadigd: zoek p waarvoor E(p) = E bij de gegeven M (water + stoom in evenwicht)
 *  - onderkoeld (de verzadigingsdruk ligt onder de minimumdruk, bv. een vat met open ontluchting): druk = pMin,
 *    temperatuur uit de energie
 * "Verborgen" stoom (bv. de dampbellen in de stijgpijpen van een ketel) neemt volume in zonder in het vat te zitten
 * en duwt het niveau omhoog (hiddenSteam).
 *
 * Geometrie: liggend of staand cilindrisch vat met korfboogbodems (torisferisch), volgens de sheet
 * 101.MAST Steam_Drum_dimensions: bodemvolume 0,1298·Di³, bodemhoogte 0,26·De + 3,5·s.
 */
import * as W from '../thermo/water';

export const P_ATM_ABS = 1.01325;
const P_ATM = P_ATM_ABS;
const STEEL_RHO = 7850;
const STEEL_CP = 0.48; // kJ/(kg·K)

// ── verzadigingstabel (snelheid: vaten worden elke stap opgelost) ────────────────────────────────────────────────────
const P_MIN = 0.02;
const P_MAX = 180;
const NT = 700;
const LNP0 = Math.log(P_MIN);
const DLNP = (Math.log(P_MAX) - LNP0) / (NT - 1);
export interface SatRow {
  ts: number;
  vf: number;
  vg: number;
  hf: number;
  hg: number;
  uf: number;
  ug: number;
}
let TABLE: SatRow[] | null = null;
function table(): SatRow[] {
  if (TABLE) return TABLE;
  TABLE = [];
  for (let k = 0; k < NT; k++) {
    const p = Math.exp(LNP0 + k * DLNP);
    const l = W.satLiquid(p);
    const g = W.satVapour(p);
    TABLE.push({ ts: W.ts(p), vf: l.v, vg: g.v, hf: l.h, hg: g.h, uf: l.u, ug: g.u });
  }
  return TABLE;
}
/** verzadigingseigenschappen bij p [bar] (lineair in ln p uit een tabel; relatieve fout < 1e-4) */
export function sat(p: number): SatRow {
  const t = table();
  const x = (Math.log(Math.min(P_MAX, Math.max(P_MIN, p))) - LNP0) / DLNP;
  const k = Math.min(NT - 2, Math.max(0, Math.floor(x)));
  const f = x - k;
  const a = t[k];
  const b = t[k + 1];
  const i = (u: number, v: number): number => u + (v - u) * f;
  return { ts: i(a.ts, b.ts), vf: i(a.vf, b.vf), vg: i(a.vg, b.vg), hf: i(a.hf, b.hf), hg: i(a.hg, b.hg), uf: i(a.uf, b.uf), ug: i(a.ug, b.ug) };
}

// ── geometrie ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface VesselGeometry {
  orientation: 'horizontal' | 'vertical';
  /** binnendiameter en cilindrische lengte (tussen de bodemnaden) [m] */
  diameter: number;
  length: number;
  /** wanddikte [m] */
  wall: number;
  /** korfboogbodems (standaard) of geen (vlak, bv. als rekenvereenvoudiging) */
  heads?: 'torispherical' | 'flat';
}

/** volume van één korfboogbodem [m³] (sheet: 0,1298·Di³) */
export const headVolume = (Di: number): number => 0.1298 * Di ** 3;
/** hoogte van een korfboogbodem [m] (sheet: 0,26·De + 3,5·s) */
export const headHeight = (De: number, s: number): number => 0.26 * De + 3.5 * s;

/** oppervlakte van een cirkelsegment (straal r) tot hoogte h vanaf de bodem */
export function segmentArea(r: number, h: number): number {
  const hh = Math.min(2 * r, Math.max(0, h));
  return r * r * Math.acos((r - hh) / r) - (r - hh) * Math.sqrt(Math.max(0, 2 * r * hh - hh * hh));
}

export class VesselShape {
  readonly r: number;
  readonly vHead: number;
  readonly hHead: number;
  readonly volume: number;
  /** hoogte van de vloeistofzone (liggend: diameter; staand: cilinder + 2 bodems) */
  readonly height: number;
  readonly steel: number;
  constructor(readonly g: VesselGeometry) {
    this.r = g.diameter / 2;
    const tori = (g.heads ?? 'torispherical') === 'torispherical';
    this.vHead = tori ? headVolume(g.diameter) : 0;
    this.hHead = tori ? headHeight(g.diameter + 2 * g.wall, g.wall) : 0;
    this.volume = Math.PI * this.r ** 2 * g.length + 2 * this.vHead;
    this.height = g.orientation === 'horizontal' ? g.diameter : g.length + 2 * this.hHead;
    const De = g.diameter + 2 * g.wall;
    const shell = (Math.PI / 4) * (De * De - g.diameter * g.diameter) * g.length;
    const heads = tori ? 2 * Math.PI * (0.5 * De + this.hHead) ** 2 * g.wall * 0.6 : 2 * Math.PI * this.r ** 2 * g.wall;
    this.steel = (shell + heads) * STEEL_RHO;
  }
  /** watervolume tot hoogte h vanaf de bodem [m³] */
  volumeAt(h: number): number {
    const g = this.g;
    if (g.orientation === 'horizontal') {
      const frac = segmentArea(this.r, h) / (Math.PI * this.r * this.r);
      return segmentArea(this.r, h) * g.length + frac * 2 * this.vHead;
    }
    // staand: onderbodem (benaderd als afgeplatte halve ellipsoïde), cilinder, bovenbodem
    const hb = this.hHead;
    const capAt = (y: number): number => (hb > 0 ? this.vHead * (3 * (y / hb) ** 2 - 2 * (y / hb) ** 3) : 0);
    if (h <= hb) return capAt(Math.max(0, h));
    if (h <= hb + g.length) return this.vHead + Math.PI * this.r ** 2 * (h - hb);
    return this.vHead + Math.PI * this.r ** 2 * g.length + (this.vHead - capAt(Math.max(0, this.height - h)));
  }
  /** hoogte vanaf de bodem voor een watervolume [m] */
  levelAt(v: number): number {
    const target = Math.min(this.volume, Math.max(0, v));
    let lo = 0;
    let hi = this.height;
    for (let k = 0; k < 44; k++) {
      const m = 0.5 * (lo + hi);
      if (this.volumeAt(m) < target) lo = m;
      else hi = m;
    }
    return 0.5 * (lo + hi);
  }
  /** vrij vloeistofoppervlak bij hoogte h [m²] */
  surfaceAt(h: number): number {
    if (this.g.orientation === 'vertical') return Math.PI * this.r ** 2;
    const hh = Math.min(this.g.diameter, Math.max(0, h));
    return 2 * Math.sqrt(Math.max(0, hh * (this.g.diameter - hh))) * (this.g.length + (4 / 3) * this.hHead);
  }
}

// ── verzadigd vat ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface VesselState {
  /** druk [bar abs] en temperatuur [°C] */
  p: number;
  t: number;
  saturated: boolean;
  /** watervolume in het hele systeem en in het vat zelf [m³] */
  vWater: number;
  vVesselWater: number;
  /** hoogte vanaf de bodem [m] en vulgraad [-] */
  h: number;
  fill: number;
  /** watermassa [kg] */
  mWater: number;
}

/** een stroom in of uit het vat: massastroom [kg/s] en enthalpie [kJ/kg] */
export interface Stream {
  m: number;
  h: number;
}

export class SaturatedVessel {
  readonly shape: VesselShape;
  /** volume buiten het vat dat met water gevuld is (valpijpen, stijgpijpen …) [m³] */
  readonly vExternal: number;
  readonly vTotal: number;
  /** warmtecapaciteit van het metaal [kJ/K] */
  readonly cMetal: number;
  /** stoomvolume buiten het vat (bv. dampbellen in de stijgpijpen) [m³] – duwt water het vat in */
  hiddenSteam = 0;
  M = 0;
  E = 0;
  state: VesselState = { p: P_ATM, t: 20, saturated: false, vWater: 0, vVesselWater: 0, h: 0, fill: 0, mWater: 0 };

  constructor(geom: VesselGeometry, opts: { vExternal?: number; extraSteel?: number; pMin?: number } = {}) {
    this.shape = new VesselShape(geom);
    this.vExternal = opts.vExternal ?? 0;
    this.vTotal = this.shape.volume + this.vExternal;
    this.cMetal = (this.shape.steel + (opts.extraSteel ?? 0)) * STEEL_CP;
    this.pMin = opts.pMin ?? P_ATM;
  }
  /** minimale druk (open ontluchting/vacuümbreker) [bar] */
  readonly pMin: number;

  /** verzadigde begintoestand bij p [bar] met vaatwatervolume vVesselWater [m³] */
  initSaturated(p: number, vVesselWater: number): void {
    const s = sat(p);
    const vSteam = this.shape.volume - vVesselWater + this.hiddenSteam;
    const vWater = this.vTotal - vSteam;
    this.M = vWater / s.vf + vSteam / s.vg;
    this.E = (vWater / s.vf) * s.uf + (vSteam / s.vg) * s.ug + this.cMetal * s.ts;
    this.solve();
  }
  /** onderkoelde begintoestand: water op t [°C] tot vaatwatervolume vVesselWater, rest lucht (verwaarloosd) */
  initCold(t: number, vVesselWater: number): void {
    const vWater = this.vExternal + vVesselWater;
    this.M = vWater * W.rho(this.pMin, t);
    this.E = this.M * W.u(this.pMin, t) + this.cMetal * t;
    this.solve();
  }

  private energyAt(p: number): number {
    const s = sat(p);
    const rf = 1 / s.vf;
    const rg = 1 / s.vg;
    const vw = Math.min(this.vTotal, Math.max(0, (this.M - rg * this.vTotal) / (rf - rg)));
    return vw * rf * s.uf + (this.vTotal - vw) * rg * s.ug + this.cMetal * s.ts;
  }

  /** druk, temperatuur en niveau uit (M, E) */
  solve(): VesselState {
    const tsMin = sat(this.pMin).ts;
    if (this.energyAt(this.pMin) > this.E) {
      let lo = 0.01;
      let hi = tsMin - 0.01;
      for (let k = 0; k < 40; k++) {
        const t = 0.5 * (lo + hi);
        if (this.M * W.u(this.pMin, t) + this.cMetal * t < this.E) lo = t;
        else hi = t;
      }
      const t = 0.5 * (lo + hi);
      const vWater = this.M / W.rho(this.pMin, t);
      const vv = vWater - this.vExternal;
      const h = this.shape.levelAt(vv);
      this.state = { p: this.pMin, t, saturated: false, vWater, vVesselWater: vv, h, fill: h / this.shape.height, mWater: this.M };
      return this.state;
    }
    let lo = this.pMin;
    let hi = P_MAX;
    for (let k = 0; k < 50; k++) {
      const m = Math.sqrt(lo * hi);
      if (this.energyAt(m) < this.E) lo = m;
      else hi = m;
    }
    const p = Math.sqrt(lo * hi);
    const s = sat(p);
    const rf = 1 / s.vf;
    const rg = 1 / s.vg;
    const vWater = Math.min(this.vTotal, Math.max(0, (this.M - rg * this.vTotal) / (rf - rg)));
    const vv = this.shape.volume - (this.vTotal - vWater - this.hiddenSteam);
    const h = this.shape.levelAt(vv);
    this.state = { p, t: s.ts, saturated: true, vWater, vVesselWater: vv, h, fill: h / this.shape.height, mWater: vWater * rf };
    return this.state;
  }

  /** enthalpie van verzadigde stoom en water bij de huidige toestand [kJ/kg] */
  get hSteam(): number {
    return this.state.saturated ? sat(this.state.p).hg : sat(this.pMin).hg;
  }
  get hWater(): number {
    return this.state.saturated ? sat(this.state.p).hf : W.h(this.pMin, this.state.t);
  }

  /**
   * Tijdstap met inkomende stromen (willekeurige enthalpie), uitgaande stoom (verzadigd) en uitgaand water
   * (verzadigd of onderkoeld) en warmte Q [kW].
   */
  step(dt: number, f: { inflow?: Stream[]; steamOut?: number; waterOut?: number; Q?: number }): VesselState {
    const hg = this.hSteam;
    const hw = this.hWater;
    let dM = 0;
    let dE = f.Q ?? 0;
    for (const s of f.inflow ?? []) {
      dM += s.m;
      dE += s.m * s.h;
    }
    dM -= (f.steamOut ?? 0) + (f.waterOut ?? 0);
    dE -= (f.steamOut ?? 0) * hg + (f.waterOut ?? 0) * hw;
    this.M = Math.max(1e-6, this.M + dM * dt);
    this.E += dE * dt;
    return this.solve();
  }

  /**
   * Flashing [kg/s] in het hele systeem bij een drukverandering dp/dt [bar/s] (negatief resultaat = condensatie):
   * ṁ = −dp/dt·(M_water·dh'/dp + C_metaal·dTs/dp)/r.
   */
  flashRate(dpdt: number): number {
    if (!this.state.saturated) return 0;
    const p = this.state.p;
    const a = sat(p * 0.995);
    const b = sat(p * 1.005);
    const s = sat(p);
    const dp = p * 0.01;
    return (-dpdt * (this.state.mWater * ((b.hf - a.hf) / dp) + this.cMetal * ((b.ts - a.ts) / dp))) / (s.hg - s.hf);
  }
}
