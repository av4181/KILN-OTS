/**
 * Natronloog (NaOH–H2O): stofeigenschappen voor dosering, verdunning, verdamping en sumpchemie.
 *
 * Bron: de Solvay-procesbibliotheek "EVNAOH" (CC Process Engineering, PJR 2004–2006; VBA-module `properties`) en de
 * bijbehorende gegevensbladen. Dezelfde functies zitten als add-in in het Comet-verdampingsblad; de unit-test toont
 * dat deze port die waarden exact reproduceert.
 *
 *  dichtheid     ICT (1928) vol. III p. 79, Solvay-regressie in w en t + waterdichtheid   0…0,5 kg/kg, 0…100 °C (→ 160 °C)
 *                (gemiddelde afwijking t.o.v. de ICT-tabel 0,03 %)
 *  cp            Bertetti & McCabe (1936), McCabe & Wilson (1942); twee regressies (w ≤ 0,46 en w ≥ 0,48) met lineaire
 *                overgang; onder w = 0,04 lineair naar zuiver water (4,186). Afwijking ≤ 1,1 %, gemiddeld 0,12 %.
 *  oplos-        integrale oploswarmte van NaOH(s) bij 25 °C naar een oplossing w [kJ/kg NaOH], Solvay-regressie;
 *  warmte        −1111 kJ/kg bij oneindige verdunning (−44,4 kJ/mol). Het verloop met w volgt NBS 500 binnen ~10 kJ/kg.
 *  enthalpie     h = (1 − w)·4,186·25 + w·hdis(w) + ∫₂₅ᵗ cp dt     [kJ/kg oplossing]
 *                referentie: vloeibaar water 0 °C en vaste NaOH 25 °C. Daarmee is een mengbalans (verdunnen van 50 %-loog,
 *                indampen) gewoon Σ m·h. Toets: McCabe-enthalpiediagram (0…50 %, 0…100 °C) binnen 5 kJ/kg rms.
 *  dampdruk      boven de loog p = a_w·ps(t). Solvay (memo DCRT-PRENG UE 46): a_w = (1 − w)·γ(w, t), 0…100 °C, 0…0,6 kg/kg.
 *                Die regressie is ruw bij lage concentratie (a_w te hoog, kookpuntsverhoging van 10 % loog 6 K i.p.v. ~3 K).
 *                Daarom onder m = 4 mol/kg Pitzer (β0 0,0864, β1 0,253, Cφ 0,0044; Aφ(t)), tussen 4 en 6 mol/kg lineair
 *                overgaand naar Solvay. De temperatuurafhankelijkheid van β0, β1 en Cφ is verwaarloosd (< 0,3 % op a_w
 *                bij 60 °C).
 *  kookpunt      t waarbij p_NaOH(t, w) = p (Gmelin vol. XXI p. 226 bij 1 atm: binnen 3 K tot w = 0,5; bij 0,55 +3,7 K,
 *                daarboven buiten het geldigheidsgebied van de Solvay-regressie)
 *  viscositeit   Solvay Technical Bulletin 6 (1967), tabel 0…50 % en 20…100 °C, als relatieve viscositeit t.o.v. water
 *                (ln-interpolatie) maal η_water(IF97).
 *
 * Eenheden: w kg NaOH/kg oplossing · t °C · p bar abs · h kJ/kg · cp kJ/(kg·K) · ρ kg/m³ · η mPa·s.
 */
import * as W from './water';

export const MW_NAOH = 39.997;
const MW_H2O = 18.015;
const CP_W = 4.186; // kJ/(kg·K) zoals de Solvay-functies

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

// ── dichtheid ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** waterdichtheid van de Solvay-regressie [kg/m³] (1 atm tot 100 °C, verzadigd daarboven; 0…350 °C) */
export function rhoWaterSolvay(t: number): number {
  return -8.6204e-13 * t ** 6 + 7.78411e-10 * t ** 5 - 2.94663e-7 * t ** 4 + 5.87413e-5 * t ** 3 - 0.00860699 * t ** 2 + 0.0837133 * t + 999.663;
}
const RHO = [1195.18412520998, -203.220463653087, -6.15101506511061, 21.5698003132751, 7.74742851863806e-2, -0.320973310113684,
  -3.05216527099316e-4, 1.39627998760209e-3, -50.646333094995, -25.2170399922753, 0.392289512302992, -1.74821545130708e-3] as const;
/** dichtheid van natronloog [kg/m³] */
export function rhoNaOH(w: number, t: number): number {
  const x = w, p = RHO;
  const y = p[0] * x + p[1] * x ** 2 + p[2] * x * t + p[3] * x ** 2 * t + p[4] * x * t ** 2 + p[5] * x ** 2 * t ** 2 + p[6] * x * t ** 3
    + p[7] * x ** 2 * t ** 3 + p[8] * x ** 3 + p[9] * x ** 3 * t + p[10] * x ** 3 * t ** 2 + p[11] * x ** 3 * t ** 3;
  return y + rhoWaterSolvay(t);
}

// ── soortelijke warmte ──────────────────────────────────────────────────────────────────────────────────────────────
const LE = [4.11590989723624, -4.96953463122913, 12.6722587481879, -12.2984681551861, 9.75259742677835e-4, 1.49366621063653e-2,
  4.84851852923456e-2, -0.180608202259753, 2.26702539096662e-6, -1.83005467112974e-4, 6.13585466810378e-5, 6.32891363858525e-4] as const;
const GE = [3.32243772373365, 3.99747137644436, -12.2170277593319, 7.71239674873092, 2.95505113415092e-2, -0.137679554589628,
  0.207790731516469, -0.103962625624257] as const;
const poly3 = (a: number, b: number, c: number, d: number, x: number): number => a + b * x + c * x * x + d * x * x * x;
/** cp voor 0,04 ≤ w ≤ 0,46 (boven 100 °C constant op de waarde bij 100 °C) */
function cpLo(t: number, x: number): number {
  const t0 = Math.min(t, 100), p = LE;
  return poly3(p[0], p[1], p[2], p[3], x) + poly3(p[4], p[5], p[6], p[7], x) * t0 + poly3(p[8], p[9], p[10], p[11], x) * t0 * t0;
}
/** cp voor w ≥ 0,48 */
function cpHi(t: number, x: number): number {
  const p = GE;
  return poly3(p[0], p[1], p[2], p[3], x) + poly3(p[4], p[5], p[6], p[7], x) * t;
}
/** ∫_tref^t cp dt voor 0,04 ≤ w ≤ 0,46 */
function icpLo(t: number, x: number, tr: number): number {
  const p = LE, t0 = Math.min(t, 100);
  let r = poly3(p[0], p[1], p[2], p[3], x) * (t0 - tr) + (poly3(p[4], p[5], p[6], p[7], x) * (t0 ** 2 - tr ** 2)) / 2
    + (poly3(p[8], p[9], p[10], p[11], x) * (t0 ** 3 - tr ** 3)) / 3;
  if (t !== t0) r += cpLo(t0, x) * (t - t0);
  return r;
}
function icpHi(t: number, x: number, tr: number): number {
  const p = GE;
  return poly3(p[0], p[1], p[2], p[3], x) * (t - tr) + (poly3(p[4], p[5], p[6], p[7], x) * (t ** 2 - tr ** 2)) / 2;
}
/** soortelijke warmte van natronloog [kJ/(kg·K)] */
export function cpNaOH(w: number, t: number): number {
  const x = clamp(w, 0, 0.8);
  if (x < 0.04) return (CP_W * (0.04 - x)) / 0.04 + (cpLo(t, 0.04) * x) / 0.04;
  if (x <= 0.46) return cpLo(t, x);
  if (x < 0.48) return (cpLo(t, 0.46) * (0.48 - x)) / 0.02 + (cpHi(t, 0.48) * (x - 0.46)) / 0.02;
  return cpHi(t, x);
}
/** ∫₂₅ᵗ cp dt [kJ/kg] */
function icp25(t: number, x: number): number {
  if (x < 0.04) return (CP_W * (t - 25) * (0.04 - x)) / 0.04 + (icpLo(t, 0.04, 25) * x) / 0.04;
  if (x <= 0.46) return icpLo(t, x, 25);
  if (x < 0.48) return (icpLo(t, 0.46, 25) * (0.48 - x)) / 0.02 + (icpHi(t, 0.48, 25) * (x - 0.46)) / 0.02;
  return icpHi(t, x, 25);
}

// ── oploswarmte en enthalpie ────────────────────────────────────────────────────────────────────────────────────────
/** integrale oploswarmte van NaOH(s) bij 25 °C tot concentratie w [kJ/kg NaOH]; negatief = exotherm */
export function hdisNaOH(w: number): number {
  const x = clamp(w, 0, 1);
  return -1098.57752893652 - 12.4849178936592 * Math.exp(-x / 0.0024) - 124.588553026436 * x - 1662.32808803533 * x ** 2
    + 14779.0386411536 * x ** 3 - 13871.7976915295 * x ** 4;
}
/** verdunningswarmte die vrijkomt bij verdunnen van w1 naar w2 bij 25 °C [kJ/kg NaOH] (positief = warmte vrij) */
export const dilutionHeat = (w1: number, w2: number): number => hdisNaOH(w1) - hdisNaOH(w2);

/** enthalpie van natronloog [kJ/kg oplossing]; referentie vloeibaar water 0 °C en NaOH(s) 25 °C */
export function hNaOH(w: number, t: number): number {
  const x = clamp(w, 0, 0.8);
  return (1 - x) * CP_W * 25 + x * hdisNaOH(x) + icp25(t, x);
}
/** temperatuur bij gegeven enthalpie [°C] (bisectie, −20…250 °C) */
export function tNaOH(w: number, h: number): number {
  let lo = -20, hi = 250;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (hNaOH(w, m) > h) hi = m; else lo = m;
  }
  return (lo + hi) / 2;
}

export interface CausticStream {
  /** massastroom of massa [kg/s of kg] */
  m: number;
  w: number;
  t: number;
}
/** adiabatisch mengen van loogstromen (ook water: w = 0): massa-, NaOH- en enthalpiebalans */
export function mixNaOH(streams: readonly CausticStream[]): CausticStream {
  let m = 0, n = 0, H = 0;
  for (const s of streams) {
    m += s.m;
    n += s.m * s.w;
    H += s.m * hNaOH(s.w, s.t);
  }
  if (m <= 0) return { m: 0, w: 0, t: streams[0]?.t ?? 20 };
  const w = n / m;
  return { m, w, t: tNaOH(w, H / m) };
}

// ── wateractiviteit, dampdruk, kookpunt ─────────────────────────────────────────────────────────────────────────────
/** molaliteit [mol/kg water] */
export const molalityNaOH = (w: number): number => (clamp(w, 0, 0.99) * 1000) / (MW_NAOH * (1 - clamp(w, 0, 0.99)));
/** massafractie bij molaliteit m */
export const wFromMolality = (m: number): number => (m * MW_NAOH) / (1000 + m * MW_NAOH);

/** Solvay (memo UE 46): a_w = (1 − w)·γ(w, t) */
function awSolvay(w: number, t: number): number {
  const a1 = -0.000918986 * t * t + 0.066856511 * t - 0.545488339;
  const a2 = 0.010175139 * t * t - 0.792638313 * t + 11.60366685;
  const a3 = -0.040653038 * t * t + 3.550774331 * t - 92.37532369;
  const a4 = 0.069889893 * t * t - 6.572377857 * t + 183.9587207;
  const a5 = -0.043450766 * t * t + 4.242452625 * t - 112.2709889;
  const g = 1 + a1 * w + a2 * w ** 2 + a3 * w ** 3 + a4 * w ** 4 + a5 * w ** 5;
  return (1 - w) * g;
}
/** Debye-Hückel-parameter Aφ [kg^½/mol^½] (0…100 °C) */
const aPhi = (t: number): number => 0.3767 + 5.097e-4 * t + 3.293e-6 * t * t;
/** osmotische coëfficiënt volgens Pitzer (1:1-elektrolyt NaOH) */
export function phiPitzerNaOH(m: number, t: number): number {
  const sI = Math.sqrt(m);
  const f = (-aPhi(t) * sI) / (1 + 1.2 * sI);
  const B = 0.0864 + 0.253 * Math.exp(-2 * sI);
  return 1 + f + m * B + m * m * 0.0044;
}
/** wateractiviteit boven natronloog [–] */
export function awNaOH(w: number, t: number): number {
  const x = clamp(w, 0, 0.75);
  const m = molalityNaOH(x);
  const tt = clamp(t, 0, 200);
  const pitzer = (mm: number): number => Math.exp((-2 * mm * MW_H2O * phiPitzerNaOH(mm, Math.min(tt, 100))) / 1000);
  if (m <= 4) return pitzer(m);
  if (m >= 6) return awSolvay(x, tt);
  const f = (m - 4) / 2;
  return (1 - f) * pitzer(m) + f * awSolvay(x, tt);
}
/** dampdruk van water boven natronloog [bar] */
export const psNaOH = (t: number, w: number): number => awNaOH(w, t) * W.ps(clamp(t, 0.01, 370));
/** kookpunt van natronloog bij druk p [bar] [°C] */
export function tbNaOH(p: number, w: number): number {
  let lo = 0.01, hi = 370;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (psNaOH(m, w) > p) hi = m; else lo = m;
  }
  return (lo + hi) / 2;
}
/** kookpuntsverhoging t.o.v. zuiver water [K] */
export const bpeNaOH = (w: number, p = 1.01325): number => tbNaOH(p, w) - W.ts(p);

// ── viscositeit ─────────────────────────────────────────────────────────────────────────────────────────────────────
const MU_T = [20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
/** Solvay Bulletin 6: η [mPa·s] per w = 0, 0,05 … 0,50 (rijen) en t = 20 … 100 °C (kolommen) */
const MU = [
  [0.97, 0.78, 0.64, 0.54, 0.46, 0.4, 0.35, 0.315, 0.28],
  [1.31, 1.03, 0.83, 0.69, 0.58, 0.5, 0.43, 0.375, 0.33],
  [1.86, 1.43, 1.14, 0.93, 0.78, 0.66, 0.55, 0.47, 0.4],
  [2.78, 2.07, 1.62, 1.31, 1.08, 0.9, 0.73, 0.62, 0.51],
  [4.43, 3.17, 2.43, 1.93, 1.57, 1.26, 1.03, 0.84, 0.68],
  [7.45, 5.15, 3.76, 2.87, 2.26, 1.8, 1.44, 1.16, 0.94],
  [12.6, 8.43, 5.99, 4.38, 3.28, 2.55, 2.02, 1.62, 1.28],
  [21.6, 13.4, 9.23, 6.41, 4.71, 3.57, 2.79, 2.2, 1.75],
  [38.1, 21.8, 13.5, 9, 6.36, 4.76, 3.69, 2.89, 2.29],
  [68, 32.8, 18.9, 12.1, 8.37, 6.13, 4.62, 3.63, 2.85],
  [120, 47.7, 25.5, 15.8, 10.4, 7.6, 5.6, 4.36, 3.41],
] as const;
/** dynamische viscositeit van natronloog [mPa·s]; relatieve viscositeit uit de tabel × η_water (IF97) */
export function muNaOH(w: number, t: number): number {
  const x = clamp(w, 0, 0.5) / 0.05;
  const i = Math.min(9, Math.floor(x)), fx = x - i;
  const tc = clamp(t, 20, 100);
  const j = Math.min(7, Math.floor((tc - 20) / 10)), ft = (tc - MU_T[j]) / 10;
  const lnRel = (r: number, c: number): number => Math.log(MU[r][c] / MU[0][c]);
  const at = (r: number): number => (1 - ft) * lnRel(r, j) + ft * lnRel(r, j + 1);
  const rel = Math.exp((1 - fx) * at(i) + fx * at(i + 1));
  const tw = clamp(t, 1, 300);
  const p = Math.max(1.01325, W.ps(tw) * 1.01);
  return rel * W.eta(p, tw) * 1000;
}
