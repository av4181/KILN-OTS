/**
 * Warmteoverdracht in de afgassenketel: rookgaszijde (convectie dwars op buizenbundels, gasstraling), binnenzijde
 * (water, stoom, verdamping), wand en vervuiling, totale k-waarde en warmtewisselaarrendement (ε-NTU).
 *
 * Keuze van de correlaties: FDBR heeft voorrang (ervaring: geeft de beste resultaten); VDI-Wärmeatlas staat er
 * telkens naast als controle of alternatief.
 *
 * Bronnen (de spreadsheets die bij de opdracht zaten):
 *  - Worley_Heat_Transfer_Calculation.xlsm, VBA-module FDBR: FDBRALFAc (convectie bundel), FDBRALFAi (binnenzijde),
 *    FDBRALFAs (gasstraling, zelfde coëfficiënten als thermo/radiation.ts)
 *  - 507.MAST.01_01 Heat_transfer_coeff STEAM-WATER-SPHSTEAM: bladen arook / awater / a oververh stoom met
 *    Schack, Hell, FDBR (Brandt en Handbuch) en VDI naast elkaar
 *  - 507.MAST.01_01 ECObare_tubes (WORKING_COPY en BIOKALA): bladen "FDBR1972", "VDI Heat Atlas", "Shack"
 *  - HeatTransfer-Superheater.xlsx, AH-RDB-Project-rev1.xls (VDI bundel, Hausen binnen, kruisstroomcorrectie)
 *
 * Correlaties:
 *  FDBR-Handbuch 7.2.2, dwarsstroming van gladde buizenbundels (vgl. 7.2.2-8/1, -9/1, -9/2):
 *    ψ  = 1 − π/(4·eq·el)                    holle-ruimtefractie
 *    f1 = 4/π · eq · ψ
 *    fe* = 1 + (1,9 − 1,8/el)/(f1 − 0,4)     fluchtend (in-line)
 *    fe* = 1 + (1,87 − 1,7/el)/(f1 − 0,4)    versetzt (staggered); voor f1 < 3,04 minstens 1,58
 *    l* = π·d/2,  Re* = w0·l* / (ψ·ν)          (w0 = snelheid in het lege kanaal)
 *    Nu* = fe* · Pr^0,19 · (1,95 + 0,178·Re*^0,4·Pr^0,116)²,   α = Nu*·λ/l*
 *    geldig: f1 ≤ 3,04, fe* ≤ 2 + f1, el ≤ 6 (buiten deze grenzen: waarschuwing, geen fout)
 *  VDI-Wärmeatlas Gg (Gnielinski): Nu_l,0 = 0,3 + √(Nu_lam² + Nu_turb²), fA voor fluchtend/versetzt,
 *    rijencorrectie voor minder dan 10 rijen.
 *  Binnenzijde FDBR-Handbuch (= Hausen): Nu = 0,037·(Re^0,75 − 180)·Pr^0,42·[1 + (d/L)^(2/3)]·(η/ηw)^0,14
 *    (2300 < Re < 10⁶); laminair Nu = 3,66 met inloopterm (VDI Ga), overgangsgebied lineair gemengd zoals Gnielinski.
 *  Binnenzijde VDI Ga (Gnielinski) als alternatief.
 *  Verdamping (bellenkoken in de verdamperbuizen): VDI Hab (Gorenflo) voor water.
 *  Gasstraling FDBR 7.1.3: α_s = σ·(ε_w + 1)/2 · (ε_g·Tg⁴ − α_g·Tw⁴)/(Tg − Tw).
 *
 * Verschillen met de bronnen (bewust):
 *  - De Worley-VBA legde de ondergrens fe* ≥ 1,58 ook op fluchtende bundels; de ECO-sheets alleen op versetzt met
 *    f1 < 3,04. Dat laatste is overgenomen.
 *  - De straallengte van een bundel met eindige buislengte had in de VBA een dimensiefout (t²/(2L) i.p.v. X/(2L));
 *    hier S = 0,85·X/(1 + X/(2L)) met X = 4·sl·sq/(π·d) − d (4V/A inclusief de eindwanden).
 *  - De ECO-sheet "FDBR1972" gebruikte de snelheid in de vrije sectie tussen de buizen i.p.v. w0/ψ; de VBA en de
 *    VDI-vorm waaruit de FDBR-formule is afgeleid gebruiken w0/ψ. Dat is hier gevolgd.
 *  - In de spreadsheets met de α van de binnenzijde werd soms De/L i.p.v. di/L in de inloopterm gebruikt; hier di/L.
 *
 * Eenheden: lengtes in m, massastromen in kg/s, temperaturen in °C, drukken in bar, α en k in W/(m²·K),
 * vervuilingsweerstanden in m²·K/W.
 */
import { absgas, epsgas, P_ATM_BAR } from '../thermo/radiation';
import type { GasProps } from '../thermo/gasTransport';
import * as W from '../thermo/water';

const SIGMA = 5.670374e-8; // W/(m²·K⁴)
const PI = Math.PI;

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// geometrie
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type Arrangement = 'inline' | 'staggered';

/** Gladde-buizenbundel dwars aangestroomd door rookgas. */
export interface TubeBank {
  /** uitwendige buisdiameter [m] */
  dOut: number;
  /** wanddikte [m] */
  wall: number;
  /** steek dwars op de stroming (tq, s1) [m] */
  sq: number;
  /** steek in de stromingsrichting (tl, s2) [m] */
  sl: number;
  arrangement: Arrangement;
  /** aantal buisrijen achter elkaar in de stromingsrichting */
  rows: number;
  /** aantal buizen naast elkaar in één rij */
  tubesPerRow: number;
  /** lengte van een buis in de gasstroom [m] */
  length: number;
  /** vrije doorstroomsectie van het lege kanaal (zonder buizen) [m²]; standaard tubesPerRow·sq·length */
  ductArea?: number;
  /** aantal parallelle stromingspaden aan de binnenzijde */
  parallelPaths: number;
  /** warmtegeleiding buiswand [W/(m·K)], standaard 45 (koolstofstaal) */
  kWall?: number;
}

export const dIn = (b: TubeBank): number => b.dOut - 2 * b.wall;
/** kanaalsectie (leeg) [m²] */
export const ductArea = (b: TubeBank): number => b.ductArea ?? b.tubesPerRow * b.sq * b.length;
/** uitwendig warmtewisselend oppervlak [m²] */
export const areaOut = (b: TubeBank): number => PI * b.dOut * b.length * b.rows * b.tubesPerRow;
/** binnenoppervlak [m²] */
export const areaIn = (b: TubeBank): number => PI * dIn(b) * b.length * b.rows * b.tubesPerRow;
/** doorstroomsectie aan de binnenzijde [m²] */
export const flowAreaIn = (b: TubeBank): number => b.parallelPaths * PI * dIn(b) ** 2 / 4;
/** buislengte per parallel pad [m] */
export const pathLength = (b: TubeBank): number => (b.length * b.rows * b.tubesPerRow) / b.parallelPaths;

/** Equivalente straallengte van een buizenbundel [m] (FDBR): S = 0,85·X/(1 + X/(2L)),  X = 4·sl·sq/(π·d) − d. */
export function beamBundle(b: Pick<TubeBank, 'dOut' | 'sq' | 'sl' | 'length'>): number {
  const X = (4 * b.sl * b.sq) / (PI * b.dOut) - b.dOut;
  return (0.85 * X) / (1 + X / (2 * b.length));
}
/** Equivalente straallengte van een lege trek a×b×c [m] (FDBR, 0,85·4V/A). */
export function beamBox(a: number, b: number, c: number): number {
  return (0.85 * 4 * a * b * c) / (2 * (a * b + b * c + a * c));
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// rookgaszijde: convectie dwars op een buizenbundel
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface ConvectionResult {
  /** warmteoverdrachtscoëfficiënt [W/(m²·K)] betrokken op het uitwendige buisoppervlak */
  alpha: number;
  nu: number;
  re: number;
  pr: number;
  /** holle-ruimtefractie ψ [-] */
  psi: number;
  /** schikkingsfactor (FDBR fe*, VDI fA) [-] */
  fA: number;
  /** snelheid in het lege kanaal w0 [m/s] */
  w0: number;
  /** waarschuwingen over het geldigheidsgebied (leeg = binnen het gebied) */
  warnings: string[];
}

/** FDBR-geometriefactoren: ψ, f1, fe* en geldigheidswaarschuwingen */
export function fdbrBankFactors(b: Pick<TubeBank, 'dOut' | 'sq' | 'sl' | 'arrangement'>): { psi: number; f1: number; fe: number; warnings: string[] } {
  const eq = b.sq / b.dOut;
  const el = b.sl / b.dOut;
  const psi = 1 - PI / (4 * eq * el);
  const f1 = (4 / PI) * eq * psi;
  let fe = b.arrangement === 'inline' ? 1 + (1.9 - 1.8 / el) / (f1 - 0.4) : 1 + (1.87 - 1.7 / el) / (f1 - 0.4);
  if (b.arrangement === 'staggered' && f1 < 3.04) fe = Math.max(fe, 1.58);
  const warnings: string[] = [];
  if (f1 > 3.04) warnings.push(`FDBR: f1 = ${f1.toFixed(2)} > 3,04`);
  if (fe > 2 + f1) warnings.push(`FDBR: fe* = ${fe.toFixed(2)} > 2 + f1`);
  if (el > 6) warnings.push(`FDBR: el = ${el.toFixed(2)} > 6`);
  if (!(f1 > 0.4)) warnings.push('FDBR: f1 ≤ 0,4 (steek te klein)');
  return { psi, f1, fe, warnings };
}

/** FDBR-Nusseltgetal Nu* (zonder schikkingsfactor: enkele buis), vgl. 7.2.2-8/1 */
export const nuFdbrTube = (re: number, pr: number): number => pr ** 0.19 * (1.95 + 0.178 * re ** 0.4 * pr ** 0.116) ** 2;

/**
 * Convectie aan de rookgaszijde volgens FDBR.
 * @param mGas rookgasmassastroom door de bundel [kg/s]  @param g eigenschappen bij de gemiddelde gastemperatuur
 */
export function crossflowFDBR(b: TubeBank, mGas: number, g: GasProps): ConvectionResult {
  const { psi, fe, warnings } = fdbrBankFactors(b);
  const l = (PI * b.dOut) / 2;
  const w0 = mGas / (g.rho * ductArea(b));
  const re = (w0 * l) / (psi * g.nu);
  const nu = fe * nuFdbrTube(re, g.pr);
  return { alpha: (nu * g.lambda) / l, nu, re, pr: g.pr, psi, fA: fe, w0, warnings };
}

/** VDI-Wärmeatlas: ψ en fA */
export function vdiBankFactors(b: Pick<TubeBank, 'dOut' | 'sq' | 'sl' | 'arrangement'>): { psi: number; fA: number } {
  const a = b.sq / b.dOut;
  const bb = b.sl / b.dOut;
  const psi = bb >= 1 ? 1 - PI / (4 * a) : 1 - PI / (4 * a * bb);
  const fA = b.arrangement === 'inline' ? 1 + (0.7 * (bb / a - 0.3)) / (psi ** 1.5 * (bb / a + 0.7) ** 2) : 1 + 2 / (3 * bb);
  return { psi, fA };
}

/** VDI: Nusseltgetal van een enkele buis (overstroomde lengte l = π·d/2) */
export function nuVdiTube(re: number, pr: number): number {
  const lam = 0.664 * Math.sqrt(re) * Math.cbrt(pr);
  const turb = (0.037 * re ** 0.8 * pr) / (1 + 2.443 * re ** -0.1 * (pr ** (2 / 3) - 1));
  return 0.3 + Math.sqrt(lam * lam + turb * turb);
}

/** Convectie aan de rookgaszijde volgens VDI-Wärmeatlas (Gnielinski), met rijencorrectie bij minder dan 10 rijen. */
export function crossflowVDI(b: TubeBank, mGas: number, g: GasProps): ConvectionResult {
  const { psi, fA } = vdiBankFactors(b);
  const l = (PI * b.dOut) / 2;
  const w0 = mGas / (g.rho * ductArea(b));
  const re = (w0 * l) / (psi * g.nu);
  const warnings: string[] = [];
  if (re < 10 || re > 1e6) warnings.push(`VDI: Re = ${re.toFixed(0)} buiten 10…10⁶`);
  const n = Math.max(1, b.rows);
  const rowFactor = n >= 10 ? 1 : (1 + (n - 1) * fA) / (n * fA);
  const nu = fA * rowFactor * nuVdiTube(re, g.pr);
  return { alpha: (nu * g.lambda) / l, nu, re, pr: g.pr, psi, fA: fA * rowFactor, w0, warnings };
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// rookgaszijde: gasstraling
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/**
 * Stralingscoëfficiënt van het rookgas naar de buiswand [W/(m²·K)] (FDBR 7.1.3).
 * @param xCO2,xH2O molfracties  @param tGas,tWall [°C]  @param S straallengte [m]  @param epsWall emissiviteit van de
 * (vervuilde) buiswand, standaard 0,8  @param pBar totaaldruk
 */
export function alphaRadiation(xCO2: number, xH2O: number, tGas: number, tWall: number, S: number, epsWall = 0.8, pBar = P_ATM_BAR): number {
  if (!(S > 0) || Math.abs(tGas - tWall) < 1e-6) return 0;
  const eg = epsgas(xCO2 * pBar, xH2O * pBar, tGas, S, pBar);
  const ag = absgas(xCO2 * pBar, xH2O * pBar, tGas, tWall, S, pBar);
  const Tg = tGas + 273.15;
  const Tw = tWall + 273.15;
  return Math.max(0, (SIGMA * ((epsWall + 1) / 2) * (eg * Tg ** 4 - ag * Tw ** 4)) / (Tg - Tw));
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// binnenzijde: water, stoom, verdamping
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface InsideResult {
  alpha: number;
  nu: number;
  re: number;
  pr: number;
  /** snelheid [m/s] */
  w: number;
  regime: 'laminar' | 'transition' | 'turbulent' | 'boiling';
}

/** Eigenschappen van een fluïdum in een buis (water of stoom), SI-eenheden. */
export interface FluidProps {
  rho: number;
  /** [kJ/(kg·K)] */
  cp: number;
  /** [Pa·s] */
  eta: number;
  /** [W/(m·K)] */
  lambda: number;
}

const RE_LAM = 2300;
const RE_TURB = 1e4;

/** FDBR-Handbuch (Hausen), turbulent: Nu = 0,037·(Re^0,75 − 180)·Pr^0,42·[1 + (d/L)^(2/3)]·(η/ηw)^0,14 */
export const nuHausen = (re: number, pr: number, dL = 0, etaRatio = 1): number =>
  0.037 * (re ** 0.75 - 180) * pr ** 0.42 * (1 + dL ** (2 / 3)) * etaRatio ** 0.14;

/** VDI Ga (Gnielinski), turbulent */
export function nuGnielinski(re: number, pr: number, dL = 0): number {
  const xi = (1.8 * Math.log10(re) - 1.5) ** -2;
  return (((xi / 8) * re * pr) / (1 + 12.7 * Math.sqrt(xi / 8) * (pr ** (2 / 3) - 1))) * (1 + dL ** (2 / 3));
}

/** VDI Ga, laminair met hydrodynamische en thermische inloop (constante wandtemperatuur) */
export function nuLaminar(re: number, pr: number, dL = 0): number {
  const nu1 = 3.66;
  const nu2 = 1.615 * Math.cbrt(re * pr * dL);
  const nu3 = (2 / (1 + 22 * pr)) ** (1 / 6) * Math.sqrt(re * pr * dL);
  return Math.cbrt(nu1 ** 3 + 0.7 ** 3 + (nu2 - 0.7) ** 3 + nu3 ** 3);
}

/**
 * α aan de binnenzijde voor eenfasige stroming (water of stoom).
 * @param m massastroom per parallel pad [kg/s]  @param di binnendiameter [m]  @param L lengte per pad [m]
 * @param method 'FDBR' (Hausen, standaard) of 'VDI' (Gnielinski)  @param etaWall viscositeit bij wandtemperatuur
 */
export function insideSinglePhase(m: number, di: number, L: number, f: FluidProps, method: 'FDBR' | 'VDI' = 'FDBR', etaWall?: number): InsideResult {
  const A = (PI * di * di) / 4;
  const w = Math.abs(m) / (f.rho * A);
  const re = Math.max(1e-9, (Math.abs(m) * di) / (A * f.eta));
  const pr = (f.cp * 1000 * f.eta) / f.lambda;
  const dL = L > 0 ? di / L : 0;
  const etaR = etaWall && etaWall > 0 ? f.eta / etaWall : 1;
  const turb = (r: number): number => (method === 'FDBR' ? nuHausen(r, pr, dL, etaR) : nuGnielinski(r, pr, dL));
  let nu: number;
  let regime: InsideResult['regime'];
  if (re <= RE_LAM) {
    nu = nuLaminar(re, pr, dL);
    regime = 'laminar';
  } else if (re >= RE_TURB) {
    nu = turb(re);
    regime = 'turbulent';
  } else {
    const g = (re - RE_LAM) / (RE_TURB - RE_LAM);
    nu = (1 - g) * nuLaminar(RE_LAM, pr, dL) + g * turb(RE_TURB);
    regime = 'transition';
  }
  return { alpha: (nu * f.lambda) / di, nu, re, pr, w, regime };
}

/**
 * Bellenkoken van water in verdamperbuizen (VDI Hab, Gorenflo).
 * α = α0 · F(p*) · (q/q0)^n met α0 = 5600 W/(m²·K), q0 = 20 kW/m², p* = p/pc,
 * F = 1,73·p*^0,27 + (6,1 + 0,68/(1 − p*))·p*², n = 0,9 − 0,3·p*^0,15.
 * @param pBar druk  @param q warmtestroomdichtheid [W/m²]
 */
export function alphaBoiling(pBar: number, q: number): number {
  const ps = Math.min(0.99, Math.max(1e-4, pBar / W.P_CRIT_BAR));
  const F = 1.73 * ps ** 0.27 + (6.1 + 0.68 / (1 - ps)) * ps * ps;
  const n = 0.9 - 0.3 * ps ** 0.15;
  return 5600 * F * (Math.max(q, 100) / 20000) ** n;
}

/** Eigenschappen van water/stoom uit water.ts bij p [bar] en t [°C] (eenfasig). */
export function waterProps(pBar: number, tC: number): FluidProps {
  const st = W.state(pBar, tC);
  return { rho: st.rho, cp: st.cp, eta: W.eta(pBar, tC, st), lambda: W.lambda(pBar, tC, st) };
}

/**
 * α aan de binnenzijde voor water/stoom bij p en t, met eigenschappen uit water.ts. Ligt t op of te dicht bij de
 * verzadigingstemperatuur (verdamper), dan wordt bellenkoken bij warmtestroomdichtheid q gebruikt.
 */
export function insideWater(pBar: number, tC: number, m: number, di: number, L: number, opts: { q?: number; boiling?: boolean; method?: 'FDBR' | 'VDI'; tWall?: number } = {}): InsideResult {
  const ts = pBar < W.P_CRIT_BAR ? W.ts(pBar) : Infinity;
  if (opts.boiling) {
    const liq = W.satLiquid(pBar);
    const f: FluidProps = { rho: liq.rho, cp: liq.cp, eta: W.eta(pBar, ts - 1e-6, liq), lambda: W.lambda(pBar, ts - 1e-6, liq) };
    const single = insideSinglePhase(m, di, L, f, opts.method ?? 'FDBR');
    const ab = alphaBoiling(pBar, opts.q ?? 20000);
    // superpositie (Chen-achtig, zonder onderdrukking): convectief + bellenkoken
    return { ...single, alpha: single.alpha + ab, regime: 'boiling' };
  }
  // eenfasig: blijf aan de juiste kant van de verzadigingslijn
  const t = Math.abs(tC - ts) < 0.01 ? tC + (tC < ts ? -0.01 : 0.01) : tC;
  const f = waterProps(pBar, t);
  let etaW: number | undefined;
  if (opts.tWall !== undefined && Math.sign(opts.tWall - ts) === Math.sign(t - ts)) etaW = W.eta(pBar, opts.tWall);
  return insideSinglePhase(m, di, L, f, opts.method ?? 'FDBR', etaW);
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// totale warmtedoorgangscoëfficiënt en warmtewisselaar
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface OverallInput {
  /** convectie + straling aan de rookgaszijde [W/(m²·K)] */
  alphaOut: number;
  /** binnenzijde [W/(m²·K)] */
  alphaIn: number;
  dOut: number;
  dIn: number;
  /** wandgeleiding [W/(m·K)] (standaard 45) */
  kWall?: number;
  /** vervuiling buitenzijde (rookgas, as) [m²·K/W] */
  foulOut?: number;
  /** vervuiling binnenzijde (ketelsteen) [m²·K/W] */
  foulIn?: number;
}

/**
 * Warmtedoorgangscoëfficiënt k [W/(m²·K)], betrokken op het uitwendige oppervlak (cilindrische wand):
 * 1/k = 1/α_u + R_u + d_u/(2λ)·ln(d_u/d_i) + R_i·d_u/d_i + d_u/(d_i·α_i)
 */
export function overallU(o: OverallInput): number {
  const k = o.kWall ?? 45;
  const r =
    1 / o.alphaOut +
    (o.foulOut ?? 0) +
    (o.dOut / (2 * k)) * Math.log(o.dOut / o.dIn) +
    ((o.foulIn ?? 0) * o.dOut) / o.dIn +
    o.dOut / (o.dIn * o.alphaIn);
  return 1 / r;
}

/** Logaritmisch temperatuurverschil [K]; valt terug op het rekenkundig gemiddelde bij gelijke verschillen. */
export function lmtd(dt1: number, dt2: number): number {
  if (dt1 <= 0 || dt2 <= 0) return 0;
  return Math.abs(dt1 - dt2) < 1e-9 * Math.max(dt1, dt2) ? (dt1 + dt2) / 2 : (dt1 - dt2) / Math.log(dt1 / dt2);
}

export type FlowArrangement = 'counter' | 'parallel' | 'crossUnmixed' | 'crossMixedMin' | 'crossMixedMax';

/**
 * Warmtewisselaarrendement ε(NTU, Cr). Cr = Cmin/Cmax (0 voor een verdamper of condensor).
 * crossUnmixed: beide stromen ongemengd (benadering Incropera); crossMixedMin/Max: de stroom met Cmin resp. Cmax gemengd.
 */
export function effectiveness(ntu: number, cr: number, arr: FlowArrangement = 'counter'): number {
  if (!(ntu > 0)) return 0;
  const c = Math.min(1, Math.max(0, cr));
  if (c < 1e-9) return 1 - Math.exp(-ntu);
  switch (arr) {
    case 'counter':
      return Math.abs(1 - c) < 1e-9 ? ntu / (1 + ntu) : (1 - Math.exp(-ntu * (1 - c))) / (1 - c * Math.exp(-ntu * (1 - c)));
    case 'parallel':
      return (1 - Math.exp(-ntu * (1 + c))) / (1 + c);
    case 'crossUnmixed':
      return 1 - Math.exp((ntu ** 0.22 / c) * (Math.exp(-c * ntu ** 0.78) - 1));
    case 'crossMixedMax':
      return (1 / c) * (1 - Math.exp(-c * (1 - Math.exp(-ntu))));
    case 'crossMixedMin':
      return 1 - Math.exp(-(1 / c) * (1 - Math.exp(-c * ntu)));
  }
}

export interface ExchangeResult {
  /** overgedragen warmte [kW] */
  Q: number;
  /** uittredetemperaturen [°C] */
  tHotOut: number;
  tColdOut: number;
  /** NTU en ε */
  ntu: number;
  eps: number;
  /** kA [kW/K] */
  kA: number;
}

/**
 * Warmtewisselaar met ε-NTU (geen iteratie, geschikt voor de simulatie-stap).
 * @param kA [kW/K]  @param Ch,Cc warmtecapaciteitsstromen m·cp [kW/K] (Cc = Infinity voor een verdamper)
 */
export function exchange(kA: number, Ch: number, tHotIn: number, Cc: number, tColdIn: number, arr: FlowArrangement = 'counter'): ExchangeResult {
  const cmin = Math.min(Ch, Cc);
  const cmax = Math.max(Ch, Cc);
  if (!(cmin > 0) || !(kA > 0) || tHotIn <= tColdIn) return { Q: 0, tHotOut: tHotIn, tColdOut: tColdIn, ntu: 0, eps: 0, kA };
  const ntu = kA / cmin;
  const eps = effectiveness(ntu, Number.isFinite(cmax) ? cmin / cmax : 0, arr);
  const Q = eps * cmin * (tHotIn - tColdIn);
  return { Q, tHotOut: tHotIn - Q / Ch, tColdOut: Number.isFinite(Cc) ? tColdIn + Q / Cc : tColdIn, ntu, eps, kA };
}

/**
 * Wandtemperatuur aan de rookgaszijde [°C] voor een gegeven gas- en mediumtemperatuur (voor de straling en de
 * viscositeitscorrectie): serieschakeling van de weerstanden, betrokken op het uitwendige oppervlak.
 */
export function wallTemperature(tGas: number, tFluid: number, o: OverallInput): number {
  const k = overallU(o);
  const q = k * (tGas - tFluid);
  return tGas - q * (1 / o.alphaOut + (o.foulOut ?? 0));
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// alles samen voor één bundel
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface BankDuty {
  /** convectie rookgaszijde */
  conv: ConvectionResult;
  /** straling rookgaszijde [W/(m²·K)] */
  alphaRad: number;
  /** binnenzijde */
  inside: InsideResult;
  /** warmtedoorgangscoëfficiënt [W/(m²·K)] op het buitenoppervlak */
  k: number;
  /** wandtemperatuur rookgaszijde [°C] */
  tWall: number;
  /** kA [kW/K] */
  kA: number;
}

export interface BankConditions {
  /** rookgasmassastroom [kg/s] en eigenschappen bij de gemiddelde gastemperatuur */
  mGas: number;
  gas: GasProps;
  /** molfracties CO2 en H2O (voor de straling) */
  xCO2: number;
  xH2O: number;
  /** water/stoom: druk [bar], gemiddelde temperatuur [°C], totale massastroom [kg/s] */
  pWater: number;
  tWater: number;
  mWater: number;
  /** verdamperbundel (bellenkoken) */
  boiling?: boolean;
  /** vervuiling [m²·K/W] */
  foulOut?: number;
  foulIn?: number;
  /** emissiviteit van de buiswand */
  epsWall?: number;
  /** correlatie rookgaszijde en binnenzijde (standaard FDBR) */
  method?: 'FDBR' | 'VDI';
  /** straallengte; standaard die van de bundel */
  S?: number;
}

/**
 * k-waarde en kA van een bundel bij gegeven toestand. De wandtemperatuur (nodig voor de straling, de
 * viscositeitscorrectie en de warmtestroomdichtheid bij koken) wordt met twee vaste-puntstappen bepaald.
 */
export function bankDuty(b: TubeBank, c: BankConditions): BankDuty {
  const method = c.method ?? 'FDBR';
  const conv = method === 'FDBR' ? crossflowFDBR(b, c.mGas, c.gas) : crossflowVDI(b, c.mGas, c.gas);
  const S = c.S ?? beamBundle(b);
  const di = dIn(b);
  const mPath = c.mWater / b.parallelPaths;
  const L = pathLength(b);
  let tWall = c.tWater + 0.1 * (c.gas.t - c.tWater);
  let alphaRad = 0;
  let inside = insideWater(c.pWater, c.tWater, mPath, di, L, { boiling: c.boiling, method, q: 20000 });
  let k = 0;
  for (let it = 0; it < 3; it++) {
    alphaRad = alphaRadiation(c.xCO2, c.xH2O, c.gas.t, tWall, S, c.epsWall ?? 0.8);
    const o: OverallInput = { alphaOut: conv.alpha + alphaRad, alphaIn: inside.alpha, dOut: b.dOut, dIn: di, kWall: b.kWall, foulOut: c.foulOut, foulIn: c.foulIn };
    k = overallU(o);
    const q = k * Math.max(0, c.gas.t - c.tWater);
    tWall = wallTemperature(c.gas.t, c.tWater, o);
    inside = insideWater(c.pWater, c.tWater, mPath, di, L, { boiling: c.boiling, method, q, tWall: c.boiling ? undefined : tWall - q * (c.foulOut ?? 0) });
  }
  const o: OverallInput = { alphaOut: conv.alpha + alphaRad, alphaIn: inside.alpha, dOut: b.dOut, dIn: di, kWall: b.kWall, foulOut: c.foulOut, foulIn: c.foulIn };
  k = overallU(o);
  return { conv, alphaRad, inside, k, tWall: wallTemperature(c.gas.t, c.tWater, o), kA: (k * areaOut(b)) / 1000 };
}
