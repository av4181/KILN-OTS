/**
 * Gaskoeltoren (GCT, evaporative quench): verticale toren, gas van boven naar onder, water verstoven door
 * tweestofslansen (water + verstuivingslucht) in meestroom. Het water verdampt volledig ("droge" quench); het gas
 * koelt van ~300–400 °C (ketel) tot ~195 °C (FGT-specificatie §4.1).
 *
 * Fysica
 *  - Druppelgrootte per lans uit de lucht/waterverhouding (ALR, massa): D32 = D32ref·(ALRref/ALR)^n, begrensd.
 *    Rosin-Rammler-verdeling (spreiding q) in klassen; Dmax ≈ 3·D32 (ontwerpeis: Dmax < 150 µm, D32 < 50 µm).
 *  - Verdamping met de d²-wet (Spalding): d(d²)/dt = −8·λg·ln(1+B)/(ρl·cpg), B = cpg·(Tg − Twb)/hfg.
 *    Een druppel valt met gassnelheid + valsnelheid; wat de bodem bereikt voor het verdampt is, is de natte bodem
 *    (water in de trechter: aankoeking, corrosie).
 *  - Gas: N cellen in serie (plugstroom met wat dispersie). Per cel impliciete energiebalans met gasholdup:
 *      C·dT/dt = H_in + E·(cpl·(Tw − 25) − hfg25) − H_out(T) − hA·(T − Twand)
 *    (verdampingswarmte bij 25 °C + voelbare warmte van de damp via thermo.hFlow).
 *  - Wand per cel: staal + isolatie, warmtecapaciteit; bodemcellen met sporenverwarming (≥ 160 °C, referentie).
 *    Wandtemperatuur tegenover het bepalende zuurdauwpunt (H2SO4 uit SO3, HCl, water).
 *  - Drukval: Δp = Δp_nom·(ρ·Q²)/(ρ·Q²)_nom (in- en uitlaat inbegrepen; referentie ≤ 300 Pa nominaal).
 *  - Het lanswater komt uit T-09002 (wasserspui + industriewater, zie quenchWater.ts): het water verdampt, de
 *    opgeloste zouten kristalliseren tot stof dat naar de reactor/het doekenfilter gaat.
 *  - Bodemkegel met draaischuif M-09001 en niveauschakelaar LS-09002 (natte bodem, uitgevallen stof).
 *  - Noodkoeling (alleen referentie): aparte noodwatertank met drukverstuiving; in deze OTS niet aanwezig (emergencyMax 0).
 */
import { dewPoints, type DewPoints } from '../thermo/dewPoint';
import { CP_WATER_LIQ, H_FG_WATER, I, MW, NS, airVec, cpFlow, hFlow } from '../thermo/thermo';
import { am3, cloneStream, kmol, rhoGas, type FlueStream, type Solids } from './stream';

const HFG25 = H_FG_WATER / MW.H2O; // kJ/kg
/** 1 kg/s waterdamp als gasvector (voor de voelbare enthalpie) */
const H2O_KG = Float64Array.from({ length: NS }, (_, k) => (k === I.H2O ? 1 / MW.H2O : 0));
const RHO_L = 958; // kg/m³ (water bij ~100 °C)

export interface GctCfg {
  name: string;
  /** binnendiameter en effectieve hoogte (cilindrisch deel) [m] */
  d: number;
  h: number;
  /** aantal cellen voor de plugstroom */
  cells: number;
  /** lansen (posities in dienst) en reserveposities */
  lances: number;
  spareLances: number;
  /** maximaal waterdebiet per lans [kg/s] */
  lanceWaterMax: number;
  /** verstuiving: referentie lucht/water (massa) en D32 daarbij [µm]; exponent; bovengrens D32 [µm]; RR-spreiding */
  alrRef: number;
  d32Ref: number;
  d32Exp: number;
  d32Max: number;
  rrSpread: number;
  /** koellucht per lans buiten dienst [kg/s] */
  coolingAir: number;
  /** wand: binnen-warmteoverdracht [W/m²K], isolatie-U naar buiten [W/m²K], warmtecapaciteit [kJ/m²K] */
  hInside: number;
  uInsulation: number;
  wallCap: number;
  /** sporenverwarming: aantal bodemcellen, vermogen [W/m²], setpunt [°C] */
  tracingCells: number;
  tracingPower: number;
  tracingSet: number;
  /** drukval bij nominaal werkelijk debiet [Pa] en dat debiet [m³/s] bij dichtheid [kg/m³] */
  dpNom: number;
  qNom: number;
  rhoNom: number;
  /** noodkoeling: maximaal debiet [kg/s] en D32 van de drukverstuiving [µm] */
  emergencyMax: number;
  emergencyD32: number;
}

export interface GctInputs {
  /** waterdebiet per lans [kg/s] (FIC per lans) */
  lanceWater: number[];
  /** verstuivingslucht per lans [kg/s] */
  lanceAir: number[];
  /** lans in dienst (anders koellucht) */
  inService: boolean[];
  /** watertemperatuur [°C] */
  waterT: number;
  /** opgeloste zouten in het lanswater [kg/kg] (spui van de scrubber in T-09002): worden stof in de toren */
  waterSalt: number;
  /** overmaat zuur in het lanswater [kmol HCl/kg]: komt in de toren vrij als HCl */
  waterAcid: number;
  /** draaischuif M-09001 onder de kegel loopt */
  discharge: boolean;
  /** noodwaterklep [0…1] */
  emergency: number;
  tracing: boolean;
  tAmb: number;
}

export interface GctOut {
  tOut: number;
  /** gastemperatuur per cel (boven → onder) en wandtemperaturen [°C] */
  tCells: number[];
  tWall: number[];
  /** totaal verstoven water (incl. spui en noodwater) en verdampt [kg/s] */
  water: number;
  evaporated: number;
  /** water dat de bodem bereikt zonder te verdampen [kg/s] */
  wetBottom: number;
  /** D32 per lans [µm] en hoogte waarop 99 % verdampt is [m] (Infinity = niet binnen de toren) */
  d32: number[];
  evapHeight: number;
  /** gassnelheid (gemiddeld) [m/s], verblijftijd [s], drukval [Pa] */
  velocity: number;
  residence: number;
  dp: number;
  /** bodemkegel: inhoud [kg] (natte bodem + uitgevallen stof) en niveauschakelaar LS-09002 */
  hopper: number;
  hopperHigh: boolean;
  /** dauwpunten aan de uitlaat en kleinste wandmarge t.o.v. het bepalende dauwpunt [K] */
  dew: DewPoints;
  wallMargin: number;
}

interface DropClass {
  d0: number; // m
  m: number; // kg/s
}

export class GasCoolingTower {
  readonly inputs: GctInputs;
  readonly out: GctOut;
  private tg: number[];
  private tw: number[];
  private readonly area: number;
  private readonly cellH: number;
  private readonly wallA: number;
  private outStream: FlueStream | null = null;
  private hopperKg = 0;

  constructor(readonly cfg: GctCfg) {
    const n = cfg.lances;
    this.inputs = {
      lanceWater: new Array(n).fill(0), lanceAir: new Array(n).fill(0), inService: new Array(n).fill(true),
      waterT: 20, waterSalt: 0, waterAcid: 0, discharge: true, emergency: 0, tracing: true, tAmb: 20,
    };
    this.area = (Math.PI * cfg.d * cfg.d) / 4;
    this.cellH = cfg.h / cfg.cells;
    this.wallA = Math.PI * cfg.d * this.cellH;
    this.tg = new Array(cfg.cells).fill(20);
    this.tw = new Array(cfg.cells).fill(20);
    this.out = {
      tOut: 20, tCells: [...this.tg], tWall: [...this.tw], water: 0, evaporated: 0, wetBottom: 0, d32: new Array(n).fill(0),
      evapHeight: 0, velocity: 0, residence: 0, dp: 0, hopper: 0, hopperHigh: false, dew: dewPoints([0, 1]), wallMargin: 0,
    };
  }

  /** begintoestand: alle cellen en wanden op t (koud of warm stationair) */
  init(t: number, tWall = t): void {
    this.tg.fill(t);
    this.tw.fill(tWall);
  }

  /** D32 [µm] voor een lucht/waterverhouding (massa) */
  d32(alr: number): number {
    const c = this.cfg;
    return Math.min(c.d32Max, c.d32Ref * Math.pow(c.alrRef / Math.max(alr, 1e-3), c.d32Exp));
  }

  /** Rosin-Rammler-klassen (8) rond D32 [µm] voor massastroom m */
  private classes(d32um: number, m: number, out: DropClass[]): void {
    if (m <= 0) return;
    const q = this.cfg.rrSpread;
    // RR: Y(d) = 1 − exp(−(d/X)^q); D32 = X / Γ(1 − 1/q)
    const X = d32um * gamma(1 - 1 / q);
    const edges = [0, 0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 1];
    for (let k = 0; k < 8; k++) {
      const ym = (edges[k] + edges[k + 1]) / 2;
      const d = X * Math.pow(-Math.log(1 - ym), 1 / q);
      out.push({ d0: d * 1e-6, m: m * (edges[k + 1] - edges[k]) });
    }
  }

  step(dt: number, gin: FlueStream): FlueStream {
    const c = this.cfg;
    const i = this.inputs;
    const N = c.cells;
    // ── lucht in de toren: verstuivingslucht + koellucht van lansen buiten dienst (20 °C) ────────────────────────
    const gas = cloneStream(gin);
    let airKg = 0;
    let nIn = 0;
    for (let l = 0; l < c.lances; l++) {
      if (i.inService[l]) { airKg += Math.max(0, i.lanceAir[l]); nIn++; } else airKg += c.coolingAir;
    }
    if (airKg > 0) {
      const air = airVec(airKg / 28.96, 8);
      const h = hFlow(gas.n, gas.t) + hFlow(air, i.tAmb);
      for (let k = 0; k < NS; k++) gas.n[k] += air[k];
      gas.t = tFromH(gas.n, h, gas.t);
    }
    // ── druppelklassen ────────────────────────────────────────────────────────────────────────────────────────
    const drops: DropClass[] = [];
    let water = 0;
    for (let l = 0; l < c.lances; l++) {
      if (!i.inService[l]) { this.out.d32[l] = 0; continue; }
      const mw = Math.min(c.lanceWaterMax, Math.max(0, i.lanceWater[l]));
      const dd = this.d32(Math.max(0, i.lanceAir[l]) / Math.max(1e-6, mw));
      this.out.d32[l] = mw > 0 ? dd : 0;
      this.classes(dd, mw, drops);
      water += mw;
    }
    const mEm = c.emergencyMax * Math.min(1, Math.max(0, i.emergency));
    this.classes(c.emergencyD32, mEm, drops);
    water += mEm;
    // opgeloste zouten uit het lanswater kristalliseren in de toren; overmaat zuur komt vrij als HCl
    gas.s.salt += Math.max(0, i.waterSalt) * (water - mEm);
    gas.n[I.HCl] += Math.max(0, i.waterAcid) * (water - mEm);

    // ── druppels door de cellen (gastemperatuur van de vorige stap) ───────────────────────────────────────────
    const qIn = am3(gas);
    const evap = new Array(N).fill(0);
    const mu = 2.5e-5;
    let wet = 0;
    let evapH = 0;
    const evapCum = new Array(N).fill(0);
    for (const dc of drops) {
      let d2 = dc.d0 * dc.d0;
      let left = dc.m;
      for (let k = 0; k < N && left > 0; k++) {
        const tg = this.tg[k];
        const vg = Math.max(0.05, (qIn * (tg + 273.15)) / (gas.t + 273.15) / this.area);
        const d = Math.sqrt(d2);
        const vt = Math.min(8, (RHO_L * 9.81 * d * d) / (18 * mu) / (1 + 0.15 * Math.pow((1.0 * vg * d) / 3e-5, 0.687)));
        const tau = this.cellH / (vg + vt);
        const B = Math.max(0, (1.1 * (tg - 65)) / 2330);
        const lam = 0.026 + 6e-5 * Math.max(0, tg - 20);
        const Kd = (8 * lam * Math.log(1 + B)) / (RHO_L * 1100);
        const d2n = d2 - Kd * tau;
        const mNew = d2n > 0 ? dc.m * Math.pow(d2n / (dc.d0 * dc.d0), 1.5) : 0;
        evap[k] += left - mNew;
        evapCum[k] += left - mNew;
        left = mNew;
        d2 = Math.max(0, d2n);
      }
      wet += left;
    }
    // hoogte waarop 99 % van het water verdampt is
    if (water > 0) {
      let cum = 0;
      evapH = Infinity;
      for (let k = 0; k < N; k++) {
        cum += evapCum[k];
        if (cum >= 0.99 * water) { evapH = (k + 1) * this.cellH; break; }
      }
    }

    // ── gascellen: impliciete energiebalans ────────────────────────────────────────────────────────────────────
    const n = Float64Array.from(gas.n);
    let tPrev = gas.t;
    const hWater = CP_WATER_LIQ * (i.waterT - 25) - HFG25; // kJ/kg: vloeistof bij Tw → damp bij 25 °C (voelbaar via hFlow)
    const hA = (c.hInside / 1000) * this.wallA; // kW/K
    let carry = 0; // water dat een cel niet kan verdampen (te weinig warmte) zakt naar de volgende cel
    for (let k = 0; k < N; k++) {
      // verdamping begrenzen: het gas kan niet onder ~natteboltemperatuur + 5 K koelen door verdamping
      evap[k] += carry;
      const tMin = 75;
      const perKg = hFlow(H2O_KG, tMin) - hWater; // kJ/kg om water bij Tw tot damp bij tMin te brengen
      const room = Math.max(0, (hFlow(n, tPrev) - hFlow(n, tMin)) / perKg);
      carry = Math.max(0, evap[k] - room);
      evap[k] -= carry;
      const hIn = hFlow(n, tPrev) + evap[k] * hWater;
      n[I.H2O] += evap[k] / MW.H2O;
      const vol = this.area * this.cellH;
      const qk = (kmol({ n } as FlueStream) * 8.314462 * (this.tg[k] + 273.15)) / (gas.p * 100);
      const tauG = vol / Math.max(1e-3, qk);
      const C = cpFlow(n, this.tg[k]) * tauG; // kJ/K
      const twk = this.tw[k];
      const told = this.tg[k];
      // f(T) = C·(T − Told)/dt − hIn + hFlow(n, T) + hA·(T − Tw)
      let t = told;
      for (let it = 0; it < 20; it++) {
        const f = (C * (t - told)) / dt - hIn + hFlow(n, t) + hA * (t - twk);
        const df = C / dt + cpFlow(n, t) + hA;
        const s = f / df;
        t -= s;
        if (Math.abs(s) < 1e-7) break;
      }
      this.tg[k] = t;
      // wand (expliciet; tijdconstante ≫ dt)
      const qTrace = i.tracing && k >= N - c.tracingCells && this.tw[k] < c.tracingSet ? (c.tracingPower / 1000) * this.wallA : 0;
      const dTw = (hA * (t - twk) - (c.uInsulation / 1000) * this.wallA * (twk - i.tAmb) + qTrace) / (c.wallCap * this.wallA);
      this.tw[k] = twk + dTw * dt;
      tPrev = t;
    }

    wet += carry;
    // ── uitlaat ───────────────────────────────────────────────────────────────────────────────────────────────
    const o = cloneStream(gas);
    o.n = n;
    o.t = this.tg[N - 1];
    const rho = rhoGas(o);
    const q = am3(o);
    const dp = (c.dpNom * rho * q * q) / (c.rhoNom * c.qNom * c.qNom);
    o.p = Math.max(0.5, gas.p - dp / 1e5);
    o.liq = 0;
    const xSO3 = kmol(o) > 0 ? o.tr.SO3 / kmol(o) : 0;
    const dew = dewPoints(o.n, o.p, { xSO3 });
    let margin = Infinity;
    for (const tw of this.tw) margin = Math.min(margin, tw - dew.governing);
    const vAvg = (am3(gin) + q) / 2 / this.area;
    // bodemkegel: niet-verdampt water + ~1 % van het grove stof valt uit; draaischuif voert af (≤ 0,5 kg/s)
    const drop = 0.01 * (o.s.ash);
    o.s.ash -= drop;
    this.hopperKg = Math.max(0, this.hopperKg + (wet + drop) * dt - (i.discharge ? Math.min(this.hopperKg / dt, 0.5) : 0) * dt);
    Object.assign(this.out, {
      tOut: o.t, tCells: [...this.tg], tWall: [...this.tw], water, evaporated: water - wet, wetBottom: wet,
      evapHeight: evapH, velocity: vAvg, residence: vAvg > 0 ? c.h / vAvg : Infinity, dp, dew, wallMargin: margin,
      hopper: this.hopperKg, hopperHigh: this.hopperKg > 300,
    });
    this.outStream = o;
    return o;
  }

  get outlet(): FlueStream | null {
    return this.outStream;
  }
}

function tFromH(n: ArrayLike<number>, H: number, guess: number): number {
  let t = guess;
  for (let k = 0; k < 25; k++) {
    const f = hFlow(n, t) - H;
    const s = f / (cpFlow(n, t) || 1e-9);
    t -= s;
    if (Math.abs(s) < 1e-7) break;
  }
  return t;
}

/** Γ(x) (Lanczos) voor de Rosin-Rammler-omrekening */
export function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  const g = 7;
  const p = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  x -= 1;
  let a = p[0];
  const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += p[i] / (x + i);
  return Math.sqrt(2 * Math.PI) * Math.pow(t, x + 0.5) * Math.exp(-t) * a;
}

/**
 * Stationaire waterbehoefte [kg/s] om gas van tIn naar tOut te koelen (energiebalans, zoals Calculation_quenchwater.xls):
 *   m_w·(cpl·(Tsat − Tw) + hfg + cpv·(Tout − Tsat)) = m_g·cp_g·(Tin − Tout) (+ lucht)
 * Hier met de echte cp's uit thermo; extra lucht (verstuiving) wordt meegenomen.
 */
export function quenchWater(gin: FlueStream, tOut: number, waterT = 20, airKg = 0, tAir = 20): number {
  const n = Float64Array.from(gin.n);
  const air = airVec(airKg / 28.96, 8);
  for (let k = 0; k < NS; k++) n[k] += air[k];
  const hIn = hFlow(gin.n, gin.t) + hFlow(air, tAir);
  // hFlow(n + w, tOut) + w·(hfg25 − cpl·(Tw − 25)) = hIn  → lineair in w
  const hOut0 = hFlow(n, tOut);
  const perKg = (hFlow(Float64Array.from({ length: NS }, (_, k) => (k === I.H2O ? 1 / MW.H2O : 0)), tOut)) + HFG25 - CP_WATER_LIQ * (waterT - 25);
  return Math.max(0, (hIn - hOut0) / perKg);
}


