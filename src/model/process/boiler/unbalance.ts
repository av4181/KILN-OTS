/**
 * Onbalans over parallelle buizen tussen een verdeel- en een verzamelcollector (transversale onbalans), en de
 * gevolgen voor de warmteopname: de buis met het kleinste debiet krijgt de hoogste uittredetemperatuur.
 *
 * Bron: Trans_Unbalance_Vert_Boiler.xlsm ("Transversal unbalance calculation for vertical boilers"), één blad per
 * collectorschikking. Codering van de bladen (E = aansluiting op het einde, S = zijaansluiting aan dezelfde kant als de
 * inlaat, SO = aan de overkant, NT = geen collectoreffect, het cijfer = aantal aansluitingen):
 *   1E+1S   inlaat op één einde, uitlaat aan dezelfde kant   (U-schikking: de effecten compenseren elkaar deels)
 *   1E+1SO  inlaat op één einde, uitlaat aan de overkant     (Z-schikking: de effecten tellen op, het ongunstigst)
 *   2E+1SO  inlaat op beide einden, één uitlaat
 *   1E+2S   één inlaat, twee uitlaten
 *   1E+NT   alleen de verdeelcollector telt
 *   NT+1S   alleen de verzamelcollector telt
 *   2E+3S   inlaat op beide einden, drie uitlaten
 *
 * Grootheden (de sheet rekent in Amerikaanse eenheden en zet om naar bar; hier rechtstreeks SI):
 *   VH  = ρ·w²/2               snelheidsdruk in de collector bij de aansluiting [bar]
 *   I   = (vo/vi + 3)/(vo/vi + 1)   exponent in ΔP ~ ṁ^I van een verwarmde buis (2 bij constant volume, → 1 bij sterke expansie)
 *   S   = 1,85·(vo/vi + 1)/(vo/vi + 3) = 1,85/I   stabiliteitsfactor
 *   F   = 0,748·(D_coll/d_buis)^0,3 / n_par^0,15   straaleffect in de verzamelcollector
 *   U   = 18·S·VH/ΔP·(…)       debietsonbalans [%] (min. debiet t.o.v. het gemiddelde), per schikking
 *   U > 10 %:  U' = [1 − (1 − U·I/100)^(1/I)]·100    niet-lineaire correctie
 * Profiel langs de collector (positie n = 0…1, gerekend vanaf de inlaat):
 *   p_i(n) = VH_i·[(Nb/N)² − (1 − n)²]                       drukherwinning in de verdeelcollector
 *   p_o(n) = 2,3·F·VH_o·[(Nd/N)² − (1 − n)²]  (S)  of  [(Nc/N)² − n²]  (SO)
 *   ΔP(n)  = ΔP + (p_i − p̄_i) − (p_o − p̄_o),   ṁ(n) = ṁ̄·(ΔP(n)/ΔP)^(1/I)
 * Warmte per buis (blad "EXCHANGE UNBALANCE"): q = q̄·ΔT_log(t_uit)/ΔT_log,gem met vaste gastemperaturen;
 * t_uit volgt uit ṁ·(h(t_uit) − h_in) = q.
 *
 * Verschillen met de sheet:
 *  - de snelheidsdruk wordt exact als ρw²/2 berekend; de sheet gebruikte w²/9274 in psi (0,08 % verschil)
 *  - het profiel kan genormaliseerd worden zodat Σṁ gelijk blijft aan het totale debiet (standaard aan); de sheet
 *    deed dat niet (gemiddelde 0,4 % te laag)
 *  - bij U·I/100 ≥ 1 gaf de sheet een fout; hier wordt U op 100 % begrensd
 *  - aan de gasafgifte kan een factor voor schuine beheizing (Gericke) per positie meegegeven worden
 */

export type HeaderLayout = '1E+1S' | '1E+1SO' | '2E+1SO' | '1E+2S' | '1E+NT' | 'NT+1S' | '2E+3S';

/** snelheidsdruk ρ·w²/2 [bar] voor massastroom m [kg/s], specifiek volume v [m³/kg], binnendiameter d [m] */
export function velocityHead(m: number, v: number, d: number): number {
  const w = (m * v) / ((Math.PI * d * d) / 4);
  return (w * w) / (2 * v) / 1e5;
}
/** snelheid [m/s] */
export const velocity = (m: number, v: number, d: number): number => (m * v) / ((Math.PI * d * d) / 4);

/** exponent I in ΔP ~ ṁ^I (vi, vo: specifiek volume in en uit de buis) */
export const stabilityIndex = (vi: number, vo: number): number => (vo / vi + 3) / (vo / vi + 1);
/** stabiliteitsfactor S = 1,85/I */
export const stabilityFactor = (vi: number, vo: number): number => (1.85 * (vo / vi + 1)) / (vo / vi + 3);
/** straaleffect F in de verzamelcollector */
export const jetFactor = (dHeader: number, dTube: number, tubesParallel: number): number => (0.748 * (dHeader / dTube) ** 0.3) / tubesParallel ** 0.15;

/** niet-lineaire correctie boven 10 % */
export function correctLarge(u: number, I: number): number {
  if (!(u > 10)) return u;
  const a = 1 - (u / 100) * I;
  return a <= 0 ? 100 : (1 - a ** (1 / I)) * 100;
}

export interface UnbalanceInput {
  layout: HeaderLayout;
  /** drukverlies over de buizen [bar] */
  dp: number;
  /** snelheidsdruk in de verdeel- en verzamelcollector bij de aansluiting [bar] (zoals per schikking gedefinieerd,
   *  bv. halve snelheid bij inlaat op beide einden); niet gebruikt waar de schikking die collector niet telt */
  vhIn?: number;
  vhOut?: number;
  /** I, S en F (zie hierboven) */
  I: number;
  S: number;
  F?: number;
}

/**
 * Debietsonbalans U [%]: hoeveel het kleinste buisdebiet onder het gemiddelde ligt (gesloten vormen per schikking,
 * zoals de bladen van de sheet). Geeft ook de ongecorrigeerde waarde terug.
 */
export function flowUnbalance(i: UnbalanceInput): { u: number; raw: number } {
  const vi = i.vhIn ?? 0;
  const vo = i.vhOut ?? 0;
  const F = i.F ?? 1;
  const k = (18 * i.S) / i.dp;
  let raw: number;
  switch (i.layout) {
    case '1E+1S': {
      const r = (2.3 * F * vo) / vi;
      raw = r < 1 ? k * vi * (2 - 2 * r) : k * vi * (r - 1);
      break;
    }
    case '1E+1SO':
    case '2E+3S':
      raw = k * vi * ((2.3 * F * vo) / vi + 2);
      break;
    case '2E+1SO':
      raw = k * vo * (2.3 * F + (2 * vi) / vo);
      break;
    case '1E+2S': {
      const r = (2.3 * F * vo) / vi;
      raw = r <= 0.5 ? k * vi * (2 - 2 * r) : k * vi * (r - 1 - (3 * r) / (1 - 4 * r));
      break;
    }
    case '1E+NT':
      raw = k * vi * 2;
      break;
    case 'NT+1S':
      raw = k * vo * 2.3 * F;
      break;
  }
  raw = Math.max(0, raw);
  return { u: Math.min(100, correctLarge(raw, i.I)), raw };
}

// ── profiel langs de collector ──────────────────────────────────────────────────────────────────────────────────────

export interface ProfileInput {
  /** U-schikking (uitlaat aan de inlaatkant) of Z-schikking (uitlaat aan de overkant) */
  outlet: 'same' | 'opposite' | 'none';
  dp: number;
  vhIn: number;
  vhOut: number;
  I: number;
  F: number;
  /** aantal posities (standaard 11: n = 0; 0,1; …; 1) */
  points?: number;
  /** gemiddeld debiet per buis (in een willekeurige eenheid) */
  mean: number;
  /** som behouden (standaard true) */
  normalize?: boolean;
}

/** Debiet per positie langs de collector. */
export function distribution(p: ProfileInput): { n: number[]; m: number[]; dp: number[] } {
  const N = p.points ?? 11;
  const n = Array.from({ length: N }, (_, k) => k / (N - 1));
  const pi = n.map((x) => p.vhIn * (1 - (1 - x) ** 2));
  const piMean = p.vhIn * (1 - 1 / 3);
  const po = n.map((x) => (p.outlet === 'none' ? 0 : 2.3 * p.F * p.vhOut * (1 - (p.outlet === 'same' ? (1 - x) ** 2 : x * x))));
  const poMean = p.outlet === 'none' ? 0 : 2.3 * p.F * p.vhOut * (1 - 1 / 3);
  const dps = n.map((_, k) => Math.max(1e-9, p.dp + (pi[k] - piMean) - (po[k] - poMean)));
  let m = dps.map((d) => p.mean * (d / p.dp) ** (1 / p.I));
  if (p.normalize ?? true) {
    const avg = m.reduce((a, b) => a + b, 0) / m.length;
    m = m.map((x) => (x * p.mean) / avg);
  }
  return { n, m, dp: dps };
}

// ── warmteopname per buis ───────────────────────────────────────────────────────────────────────────────────────────

const lmtd = (a: number, b: number): number => (Math.abs(a - b) < 1e-9 ? a : (a - b) / Math.log(a / b));

export interface TubeExchange {
  /** gastemperatuur in en uit (tegenstroom: gas in ↔ medium uit) [°C] */
  tGasIn: number;
  tGasOut: number;
  /** medium in [°C] en zijn enthalpie [kJ/kg] */
  tIn: number;
  hIn: number;
  /** gemiddelde warmte per buis [kW] en gemiddelde uittredetemperatuur [°C] (ontwerp) */
  qMean: number;
  tOutMean: number;
  /** enthalpie van het medium bij de uittredetemperatuur [kJ/kg] */
  h: (t: number) => number;
}

/**
 * Uittredetemperatuur [°C] van een buis met debiet m [kg/s] en beheizingsfactor f (1 = gemiddeld):
 * m·(h(t) − h_in) = f·q̄·ΔT_log(t)/ΔT_log,gem  (tegenstroom, gastemperaturen vast).
 */
export function tubeOutletTemperature(x: TubeExchange, m: number, f = 1): number {
  const lm0 = lmtd(x.tGasIn - x.tOutMean, x.tGasOut - x.tIn);
  const g = (t: number): number => m * (x.h(t) - x.hIn) - (f * x.qMean * lmtd(x.tGasIn - t, x.tGasOut - x.tIn)) / lm0;
  let lo = x.tIn + 1e-6;
  let hi = x.tGasIn - 1e-6;
  if (g(lo) > 0) return lo;
  if (g(hi) < 0) return hi;
  for (let k = 0; k < 80 && hi - lo > 1e-7; k++) {
    const mid = 0.5 * (lo + hi);
    if (g(mid) > 0) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

export interface UnbalanceResult {
  /** debietsonbalans [%] */
  u: number;
  /** debiet van de zwakste buis [kg/s] */
  mMin: number;
  /** uittredetemperatuur van de zwakste buis [°C] en het verschil met het gemiddelde ("DT MAX") */
  tMax: number;
  dtMax: number;
}

/** Gevolg van een debietsonbalans U [%] voor de heetste buis (gemiddeld debiet per buis mMean [kg/s]). */
export function exchangeUnbalance(x: TubeExchange, mMean: number, u: number, heatFactor = 1): UnbalanceResult {
  const mMin = mMean * (1 - u / 100);
  const tMax = tubeOutletTemperature(x, mMin, heatFactor);
  return { u, mMin, tMax, dtMax: tMax - x.tOutMean };
}
