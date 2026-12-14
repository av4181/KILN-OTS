/**
 * Natuurlijke (en pompondersteunde) circulatie in een trommelketel: valpijpen, onderste collector, parallelle
 * stijgcircuits (voedingspijpen – verwarmde buizen – overstroompijpen) terug naar de trommel.
 *
 * Bronnen:
 *  - B. Gericke, "Der natürliche Wasserumlauf in Abhitzedampferzeugern", BWK 30 (1978) Nr. 12 (PDF bij de opdracht)
 *      lusbalans (gl. 1), wrijving (2–6), versnelling (9–14), statische druk (15–16), homogeen mengsel (17–18),
 *      gasverloop gelijk-/tegenstroom (19–45), schuine beheizing (46–51), ontmenging en minimumsnelheid (52–54),
 *      toelaatbare drukdalingssnelheid zonder flashing in de valpijp (55–67)
 *  - Denaeyer, "Berekeningsgegevens voor gedwongen omloop-circulatie" (1968, naar Ledinegg)
 *      circulatiegetal (2), mengenthalpie (3), verdampingslengte (6), drukverliezen (8–16), stuwkracht (17),
 *      smoordiafragma's (19–22), pompvermogen (24)
 *  - 504.MAST.01.01 Natural_Circulation_calculation.xls (blad 4807NAT): zelfde opbouw, λ volgens Hopf voor alle
 *      segmenten, gemiddelde dichtheid als rekenkundig gemiddelde van in- en uitlaat
 *  - 23-04-2015…Natural_Circulation.AL_NOURAN.xls: resultaten van een extern programma (PPSD); gebruikt als
 *      plausibiliteitscontrole (circulatiegetal stijgt bij dalende last: 20 → 23 → 28 → 33 bij 120/100/75/60 %)
 *
 * Model:
 *  - homogene tweefasestroming (Gericke: geschikt bij de lage dampgehaltes van natuurlijke circulatie)
 *  - per segment: Δp = g·ρ̄·h + ½·(ṁ/S)²·[λ/d·∫v dx + ζ_in·v_in + ζ_bocht·v̄ + ζ_uit·v_uit] + (ṁ/S)²·(v_uit − v_in)
 *    ρ̄ = gemiddelde van 1/v over het segment (Gericke gl. 16), of het rekenkundig gemiddelde van in- en uitlaat
 *    (zoals de sheet 4807NAT) met density: 'arithmetic'
 *  - wrijvingsfactor: eenfasig hydraulisch ruw (Colebrook, k = 0,03 mm, Gericke gl. 4), tweefasig Hopf
 *    λ = 0,01·(K̄/d)^0,314 met K̄ = 1,5 (Gericke gl. 5); met friction: 'hopf' overal Hopf (zoals 4807NAT)
 *  - warmte per segment met verdeling over de lengte: uniform, of exponentieel volgens het gasverloop in gelijk- of
 *    tegenstroom (Gericke gl. 20/37, verhouding Θ1/Θ2 van de temperatuurverschillen)
 *  - onderkoeling in de valpijp door het voedingswater (Denaeyer gl. 3): h₁ = h' − (h' − h_vw)·D/G
 *  - parallelle circuits: gemeenschappelijk drukverschil tussen onderste collector en trommel; per circuit wordt de
 *    stabiele tak gekozen (hoogste debiet waar de karakteristiek het collectorverschil snijdt)
 *
 * Eenheden: p in bar, lengtes in m, massastromen in kg/s, warmte in kW, drukverschillen in Pa (tenzij anders vermeld).
 */
import * as W from '../thermo/water';

export const G_ACC = 9.80665;

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// wrijving en hulpformules
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Hopf, tweefasig, hydraulisch ruw: λ = 0,01·(K̄/d)^0,314 (K̄ = 1,5; d in m → 0,01136·d^−0,314 zoals in 4807NAT) */
export const lambdaHopf = (d: number, K = 1.5): number => 0.01 * (K / d) ** 0.314;
/** Colebrook, eenfasig hydraulisch ruw: 1/√λ = 1,14 − 2·lg(k/d) */
export const lambdaRough = (d: number, k = 0.03e-3): number => (1.14 - 2 * Math.log10(k / d)) ** -2;

/**
 * Minimale snelheid aan de ingang van horizontale of licht hellende verdamperbuizen om ontmenging te vermijden
 * (Gericke gl. 52–54): w_min = B·q^0,42·d^0,76 [m/s] met q in W/m² en d in mm; B = 0,963·10⁻⁴·p^0,25 tot 45 bar,
 * 0,209·10⁻⁴·p^0,65 van 45 tot 137 bar. Gericke raadt 1,5 à 2 maal deze waarde aan.
 */
export function wMinStratification(pBar: number, q: number, dInMm: number): number {
  const B = pBar <= 45 ? 0.963e-4 * pBar ** 0.25 : 0.209e-4 * pBar ** 0.65;
  return B * Math.max(0, q) ** 0.42 * dInMm ** 0.76;
}

/**
 * Grootste drukdalingssnelheid van de trommel [Pa/s] zonder dampvorming in de valpijp (Gericke gl. 66):
 * (dp/dt)max = ⅔·ρ'·g·cos α·√(cos α·d·2g/(3λ)).
 */
export function maxPressureDecayRate(rhoLiq: number, d: number, lambda: number, cosAlpha = 1): number {
  return (2 / 3) * rhoLiq * G_ACC * cosAlpha * Math.sqrt((cosAlpha * d * 2 * G_ACC) / (3 * lambda));
}
/** gunstigste valpijpsnelheid voor drukdaling (Gericke gl. 65) [m/s] */
export const wDowncomerOptimal = (d: number, lambda: number, cosAlpha = 1): number => Math.sqrt((cosAlpha * d * 2 * G_ACC) / (lambda * 3));

/** drukverlies smoordiafragma (Denaeyer gl. 20) [Pa]; K = 1950 (korte straalpijp) of 1190 (lange); m in kg/s, d0 in m */
export const orificeDp = (K: number, m: number, d0: number, rhoLiq: number): number => ((K * m * m * 1e4) / ((d0 * 100) ** 4 * rhoLiq)) * G_ACC;
/** diameter van het smoordiafragma voor een gegeven drukverlies [m] (Denaeyer gl. 21) */
export const orificeDiameter = (K: number, m: number, dp: number, rhoLiq: number): number => ((K * m * m * 1e4) / ((dp / G_ACC) * rhoLiq)) ** 0.25 / 100;
/** pompvermogen [kW] (Denaeyer gl. 24): P = ṁ·v'·Δp/η */
export const pumpPower = (m: number, dp: number, vLiq: number, eta = 0.65): number => (m * vLiq * dp) / eta / 1000;
/** enthalpie na menging van voedingswater in de trommel (Denaeyer gl. 3) [kJ/kg], U = circulatiegetal */
export const mixEnthalpy = (hSat: number, hFeed: number, U: number): number => (hSat * (U - 1)) / U + hFeed / U;

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// geometrie
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Verdeling van de warmte over de lengte van een segment. */
export type HeatProfile = 'uniform' | { flow: 'co' | 'counter'; /** Θ1/Θ2 = ΔT gasingang / ΔT gasuitgang ≥ 1 */ ratio: number };

export interface PipeSegment {
  name?: string;
  dOut: number;
  wall: number;
  /** aantal parallelle buizen */
  n: number;
  /** wrijvingslengte [m] */
  length: number;
  /** hoogteverschil in de stromingsrichting [m] (+ omhoog, − omlaag) */
  height: number;
  zetaIn?: number;
  zetaBend?: number;
  zetaOut?: number;
  /** opgenomen warmte van de hele groep [kW] */
  heat?: number;
  profile?: HeatProfile;
  /** horizontale/licht hellende buis: controle op ontmenging */
  horizontal?: boolean;
}

export interface RiserCircuit {
  name: string;
  segments: PipeSegment[];
  /** extra weerstand (smoordiafragma) als drukverlies [Pa] bij een debiet mRef [kg/s]: Δp ~ ṁ² */
  orifice?: { dp: number; mRef: number };
}

export interface CirculationSystem {
  downcomer: PipeSegment[];
  circuits: RiserCircuit[];
}

export interface CirculationOptions {
  friction?: 'gericke' | 'hopf';
  density?: 'homogeneous' | 'arithmetic';
  /** ruwheid eenfasig [m] */
  roughness?: number;
  /** K̄ van Hopf */
  hopfK?: number;
  /** opvoerhoogte van een circulatiepomp in de valpijp [Pa] als functie van het debiet [kg/s] */
  pump?: (m: number) => number;
  /** aantal integratie-intervallen in een verwarmd segment (even) */
  steps?: number;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// verzadigingstoestand en één segment
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface Saturation {
  p: number;
  ts: number;
  vL: number;
  vV: number;
  hL: number;
  hV: number;
  r: number;
}
export function saturation(pBar: number): Saturation {
  const l = W.satLiquid(pBar);
  const g = W.satVapour(pBar);
  return { p: pBar, ts: W.ts(pBar), vL: l.v, vV: g.v, hL: l.h, hV: g.h, r: g.h - l.h };
}

const area = (s: PipeSegment): number => (s.n * Math.PI * (s.dOut - 2 * s.wall) ** 2) / 4;
const dIn = (s: PipeSegment): number => s.dOut - 2 * s.wall;

function phi(profile: HeatProfile | undefined, s: number): number {
  if (!profile || profile === 'uniform') return s;
  const a = Math.log(Math.max(1 + 1e-9, profile.ratio));
  return profile.flow === 'co' ? (1 - Math.exp(-a * s)) / (1 - Math.exp(-a)) : (Math.exp(a * s) - 1) / (Math.exp(a) - 1);
}

export interface SegmentResult {
  dpStatic: number;
  dpFriction: number;
  dpAccel: number;
  /** totaal [Pa] (statisch + wrijving + versnelling) */
  dp: number;
  hOut: number;
  xIn: number;
  xOut: number;
  vIn: number;
  vOut: number;
  /** begin van de verdamping als fractie van de segmentlengte (0 = verzadigd aan de ingang; 1 = geen verdamping) */
  boilingStart: number;
  /** snelheid aan de ingang [m/s] */
  wIn: number;
}

const quality = (h: number, sat: Saturation): number => (h - sat.hL) / sat.r;
const specVol = (x: number, sat: Saturation): number => sat.vL + Math.min(1, Math.max(0, x)) * (sat.vV - sat.vL);

/**
 * Drukverschil over een segment met totaal debiet m [kg/s] en ingangsenthalpie hIn [kJ/kg]. Statische term met het
 * teken van de hoogte (omhoog positief).
 */
export function segmentDp(seg: PipeSegment, m: number, hIn: number, sat: Saturation, o: CirculationOptions = {}): SegmentResult {
  const S = area(seg);
  const d = dIn(seg);
  const G = m / S; // kg/m²s
  const Q = seg.heat ?? 0;
  const mm = Math.max(m, 1e-9);
  const hOut = hIn + Q / mm;
  const lam1 = o.friction === 'hopf' ? lambdaHopf(d, o.hopfK) : lambdaRough(d, o.roughness);
  const lam2 = lambdaHopf(d, o.hopfK);
  const xIn = quality(hIn, sat);
  const xOut = quality(hOut, sat);
  const vIn = specVol(xIn, sat);
  const vOut = specVol(xOut, sat);

  let vMean: number;
  let rhoMean: number;
  let lamV: number;
  let boilingStart = 1;
  if (Q === 0 || Math.abs(xOut - xIn) < 1e-12) {
    vMean = vIn;
    rhoMean = 1 / vIn;
    lamV = (xIn > 0 ? lam2 : lam1) * vIn;
    if (xIn > 0) boilingStart = 0;
  } else {
    const N = o.steps ?? 24;
    let sv = 0;
    let sr = 0;
    let sl = 0;
    for (let k = 0; k <= N; k++) {
      const s = k / N;
      const x = quality(hIn + (phi(seg.profile, s) * Q) / mm, sat);
      const v = specVol(x, sat);
      const w = k === 0 || k === N ? 1 : k % 2 ? 4 : 2;
      sv += w * v;
      sr += w / v;
      sl += w * (x > 0 ? lam2 : lam1) * v;
    }
    vMean = sv / (3 * N);
    rhoMean = sr / (3 * N);
    lamV = sl / (3 * N);
    if (xIn >= 0) boilingStart = 0;
    else if (xOut > 0) {
      // fractie φ waarbij h = h' (Denaeyer gl. 6 bij uniforme beheizing: 1 − ṁ(h' − h_in)/Q)
      const target = ((sat.hL - hIn) * mm) / Q;
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 50; k++) {
        const mid = 0.5 * (lo + hi);
        if (phi(seg.profile, mid) < target) lo = mid;
        else hi = mid;
      }
      boilingStart = 0.5 * (lo + hi);
    }
  }
  if (o.density === 'arithmetic') rhoMean = 0.5 * (1 / vIn + 1 / vOut);

  const dpStatic = G_ACC * rhoMean * seg.height;
  const dpFriction = 0.5 * G * Math.abs(G) * ((lamV * seg.length) / d + (seg.zetaIn ?? 0) * vIn + (seg.zetaBend ?? 0) * vMean + (seg.zetaOut ?? 0) * vOut);
  const dpAccel = G * Math.abs(G) * (vOut - vIn);
  return { dpStatic, dpFriction, dpAccel, dp: dpStatic + dpFriction + dpAccel, hOut, xIn, xOut, vIn, vOut, boilingStart, wIn: G * vIn };
}

export interface PathResult {
  dpStatic: number;
  dpFriction: number;
  dpAccel: number;
  dp: number;
  hOut: number;
  xOut: number;
  segments: SegmentResult[];
}
/** Opeenvolgende segmenten met hetzelfde debiet. */
export function pathDp(segs: PipeSegment[], m: number, hIn: number, sat: Saturation, o: CirculationOptions = {}): PathResult {
  let h = hIn;
  const r: PathResult = { dpStatic: 0, dpFriction: 0, dpAccel: 0, dp: 0, hOut: hIn, xOut: quality(hIn, sat), segments: [] };
  for (const s of segs) {
    const x = segmentDp(s, m, h, sat, o);
    r.segments.push(x);
    r.dpStatic += x.dpStatic;
    r.dpFriction += x.dpFriction;
    r.dpAccel += x.dpAccel;
    r.dp += x.dp;
    h = x.hOut;
  }
  r.hOut = h;
  r.xOut = quality(h, sat);
  return r;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// oplossen van de lus
// ════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface CircuitResult {
  name: string;
  /** debiet [kg/s] */
  m: number;
  /** dampproductie [kg/s] en circulatiegetal U = ṁ/D */
  steam: number;
  U: number;
  xOut: number;
  /** volumetrisch dampgehalte (homogeen) aan de uitgang [-] */
  voidOut: number;
  /** snelheid aan de ingang van het eerste verwarmde segment [m/s] */
  wIn: number;
  /** minimumsnelheid tegen ontmenging (alleen bij horizontale buizen), anders 0 */
  wMin: number;
  /** stabiel werkpunt: de karakteristiek stijgt met het debiet */
  stable: boolean;
  /** stagnatie: het collectorverschil is te klein om het circuit te doorstromen */
  stagnant: boolean;
  path: PathResult;
}

export interface CirculationResult {
  /** totaal valpijpdebiet [kg/s] */
  m: number;
  /** totale dampproductie [kg/s] en circulatiegetal */
  steam: number;
  U: number;
  /** enthalpie onderaan de valpijp [kJ/kg] en onderkoeling [K] */
  hDown: number;
  subcooling: number;
  /** drukverschil onderste collector – trommel [Pa] */
  dpHeader: number;
  /** valpijp: statisch, wrijving en pomp [Pa], snelheid [m/s] */
  downcomer: { dpStatic: number; dpFriction: number; pump: number; w: number };
  circuits: CircuitResult[];
  /** residu van de balans ΣṁK − ṁ [kg/s] */
  residual: number;
}

export interface CirculationInput {
  /** trommeldruk [bar] */
  p: number;
  /** enthalpie voedingswater naar de trommel [kJ/kg]; weglaten = verzadigd water in de valpijp */
  hFeed?: number;
}

function circuitDp(c: RiserCircuit, m: number, hIn: number, sat: Saturation, o: CirculationOptions): number {
  const p = pathDp(c.segments, m, hIn, sat, o);
  const orifice = c.orifice ? (c.orifice.dp * m * m) / (c.orifice.mRef * c.orifice.mRef) : 0;
  return p.dp + orifice;
}

/** grootste debiet ≥ 0 waarvoor Δp_circuit(ṁ) = dpHeader (stabiele tak); 0 bij stagnatie */
function solveCircuit(c: RiserCircuit, dpHeader: number, hIn: number, sat: Saturation, o: CirculationOptions, mMax: number): { m: number; stagnant: boolean } {
  const f = (m: number): number => circuitDp(c, m, hIn, sat, o) - dpHeader;
  const K = 40;
  let hi = mMax;
  let fHi = f(hi);
  if (fHi < 0) return { m: hi, stagnant: false }; // collectorverschil groter dan bij het maximum (pomp): begrensd
  for (let k = 1; k <= K; k++) {
    const lo = mMax * 10 ** (-6 * (k / K));
    const fLo = f(lo);
    if (fLo <= 0) {
      let a = lo;
      let b = hi;
      for (let it = 0; it < 60 && b - a > 1e-9 * mMax; it++) {
        const mid = 0.5 * (a + b);
        if (f(mid) > 0) b = mid;
        else a = mid;
      }
      return { m: 0.5 * (a + b), stagnant: false };
    }
    hi = lo;
    fHi = fLo;
  }
  return { m: 0, stagnant: true };
}

/**
 * Stationaire circulatie: valpijpdebiet, verdeling over de circuits, dampgehaltes en controles.
 * Geschikt om elke simulatiestap opnieuw te rekenen (geen toestand), al is het geen goedkope functie.
 */
export function solveCirculation(sys: CirculationSystem, inp: CirculationInput, o: CirculationOptions = {}): CirculationResult {
  const sat = saturation(inp.p);
  const Qtot = sys.circuits.reduce((a, c) => a + c.segments.reduce((b, s) => b + (s.heat ?? 0), 0), 0);
  const hFeed = inp.hFeed ?? sat.hL;
  // dampproductie volgt uit de energiebalans van de trommel, onafhankelijk van ṁ (ventilatie/spui verwaarloosd)
  const steam = Qtot > 0 ? Qtot / (sat.r + sat.hL - hFeed) : 0;
  const hDownOf = (m: number): number => (m > 0 ? Math.max(hFeed, sat.hL - ((sat.hL - hFeed) * steam) / m) : sat.hL);

  const dS = Math.min(...sys.downcomer.map(area));
  const mMax = Math.max(1e-3, (12 * dS) / sat.vL); // ~12 m/s in de nauwste valpijpsectie
  const downOf = (m: number): { p: PathResult; pump: number; dpHeader: number } => {
    const p = pathDp(sys.downcomer, m, hDownOf(m), sat, o);
    const pump = o.pump ? o.pump(m) : 0;
    // drukverschil collector − trommel = −(statisch, h < 0) − wrijving − versnelling + pomp
    return { p, pump, dpHeader: -p.dp + pump };
  };
  const cMax = (c: RiserCircuit): number => Math.max(1e-3, (15 * Math.min(...c.segments.map(area))) / sat.vL);

  const evalAt = (m: number): { sum: number; parts: { m: number; stagnant: boolean }[]; d: ReturnType<typeof downOf> } => {
    const d = downOf(m);
    const h1 = hDownOf(m);
    const parts = sys.circuits.map((c) => solveCircuit(c, d.dpHeader, h1, sat, o, cMax(c)));
    return { sum: parts.reduce((a, b) => a + b.m, 0), parts, d };
  };

  let lo = 0;
  let hi = mMax;
  let best = evalAt(hi);
  if (best.sum - hi < 0) {
    for (let it = 0; it < 60 && hi - lo > 1e-7 * mMax; it++) {
      const mid = 0.5 * (lo + hi);
      const e = evalAt(mid);
      if (e.sum - mid > 0) lo = mid;
      else hi = mid;
    }
    best = evalAt(0.5 * (lo + hi));
  }
  const m = Math.min(mMax, 0.5 * (lo + hi));
  const h1 = hDownOf(m);

  const circuits: CircuitResult[] = sys.circuits.map((c, k) => {
    const mk = best.parts[k].m;
    const path = pathDp(c.segments, mk, h1, sat, o);
    const sk = Math.max(0, mk * Math.min(1, path.xOut));
    const x = Math.min(1, Math.max(0, path.xOut));
    const voidOut = (x * sat.vV) / (x * sat.vV + (1 - x) * sat.vL);
    const iHeated = c.segments.findIndex((s) => (s.heat ?? 0) > 0);
    const seg = c.segments[Math.max(0, iHeated)];
    const wIn = path.segments[Math.max(0, iHeated)].wIn;
    let wMin = 0;
    if (seg.horizontal && (seg.heat ?? 0) > 0) {
      const q = ((seg.heat ?? 0) * 1000) / (seg.n * Math.PI * dIn(seg) * seg.length);
      wMin = wMinStratification(inp.p, q, dIn(seg) * 1000);
    }
    const dm = Math.max(1e-6, 1e-3 * mk);
    const stable = mk > 0 ? circuitDp(c, mk + dm, h1, sat, o) >= circuitDp(c, Math.max(1e-9, mk - dm), h1, sat, o) : false;
    return { name: c.name, m: mk, steam: sk, U: sk > 0 ? mk / sk : Infinity, xOut: path.xOut, voidOut, wIn, wMin, stable, stagnant: best.parts[k].stagnant, path };
  });

  const dp = best.d;
  return {
    m,
    steam,
    U: steam > 0 ? m / steam : Infinity,
    hDown: h1,
    subcooling: sat.ts - (h1 < sat.hL ? W.tPH(inp.p, h1).t : sat.ts),
    dpHeader: dp.dpHeader,
    downcomer: { dpStatic: dp.p.dpStatic, dpFriction: dp.p.dpFriction, pump: dp.pump, w: dp.p.segments[0]?.wIn ?? 0 },
    circuits,
    residual: best.sum - m,
  };
}
