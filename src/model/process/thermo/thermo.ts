/**
 * Thermodynamica van het rookgas (ideaal gas, enthalpie t.o.v. 25 °C, water als damp).
 *
 *  - cp/h: Shomate-coëfficiënten NIST WebBook (overgenomen uit repo av4181/Combus, engine/thermodynamics.ts),
 *    aangevuld met HF (NIST) en roet/teer "C" (vaste koolstof, cp ≈ grafiet).
 *  - Reactiewarmte wordt NIET via vormingsenthalpieën gerekend maar expliciet via de onderste verbrandingswaarde (LHV)
 *    van de brandbare species (CO, H2, CH4, C). Zo sluit de energiebalans altijd op de LHV van de brandstof.
 *
 * Interne eenheden: kmol/s, kJ/kmol, K of °C (aangegeven), kW.
 */

export const T_REF_C = 25;
export const R_GAS = 8.314462; // kJ/kmol/K
export const SIGMA = 5.670374e-11; // kW/m²/K⁴
export const V_MOL_N = 22.414; // Nm³/kmol (0 °C, 1,01325 bar)
export const H_FG_WATER = 44010; // kJ/kmol verdampingswarmte water bij 25 °C (2442 kJ/kg)
export const CP_WATER_LIQ = 4.18; // kJ/kg/K
export const K = (tc: number): number => tc + 273.15;

/** Volgorde van de gasspecies in alle vectoren. "C" = roet/teer (brandbaar, slecht mengbaar). */
export const SPECIES = ['O2', 'N2', 'CO2', 'H2O', 'SO2', 'HCl', 'HF', 'CO', 'H2', 'CH4', 'C'] as const;
export type Species = (typeof SPECIES)[number];
export const NS = SPECIES.length;
export const I: Record<Species, number> = Object.fromEntries(SPECIES.map((s, i) => [s, i])) as Record<Species, number>;

export const MW: Record<Species, number> = {
  O2: 31.9988,
  N2: 28.0134,
  CO2: 44.0098,
  H2O: 18.0152,
  SO2: 64.0588,
  HCl: 36.4609,
  HF: 20.0063,
  CO: 28.0104,
  H2: 2.0158,
  CH4: 16.0426,
  C: 12.011,
};
export const MW_VEC = Float64Array.from(SPECIES.map((s) => MW[s]));

/** Onderste verbrandingswaarde per species [kJ/kmol] (producten CO2, H2O-damp). */
export const LHV_SPECIES: Partial<Record<Species, number>> = {
  CO: 282990,
  H2: 241820,
  CH4: 802310,
  C: 393510,
};
/** O2-behoefte [kmol O2 / kmol] voor volledige oxidatie */
export const O2_DEMAND: Partial<Record<Species, number>> = { CO: 0.5, H2: 0.5, CH4: 2, C: 1 };
export const COMBUSTIBLES: Species[] = ['CO', 'H2', 'CH4', 'C'];

interface Shomate {
  Tmax: number; // K/1000
  A: number;
  B: number;
  C: number;
  D: number;
  E: number;
  F: number;
}
// E-termen (−E/t²) staan bij NIST in de cp-formule; de Combus-tabel had E = 0 → hier aangevuld waar relevant.
const SH: Record<Species, Shomate[]> = {
  CO2: [
    { Tmax: 1.2, A: 24.99735, B: 55.18696, C: -33.69137, D: 7.948387, E: -0.136638, F: -403.6075 },
    { Tmax: 6.0, A: 58.16639, B: 2.720074, C: -0.492289, D: 0.038844, E: -6.447293, F: -425.9186 },
  ],
  H2O: [
    { Tmax: 1.7, A: 30.092, B: 6.832514, C: 6.793435, D: -2.53448, E: 0.082139, F: -250.881 },
    { Tmax: 6.0, A: 41.96426, B: 8.622053, C: -1.49978, D: 0.098119, E: -11.15764, F: -272.1797 },
  ],
  O2: [
    { Tmax: 0.7, A: 31.32234, B: -20.23531, C: 57.86644, D: -36.50624, E: -0.007374, F: -8.903471 },
    { Tmax: 2.0, A: 30.03235, B: 8.772972, C: -3.988133, D: 0.788313, E: -0.741599, F: -11.32468 },
    { Tmax: 6.0, A: 20.91111, B: 10.72071, C: -2.020498, D: 0.146449, E: 9.245722, F: 5.337651 },
  ],
  N2: [
    { Tmax: 0.5, A: 28.98641, B: 1.853978, C: -9.647459, D: 16.63537, E: 0.000117, F: -8.671914 },
    { Tmax: 2.0, A: 19.50583, B: 19.88705, C: -8.598535, D: 1.369784, E: 0.527601, F: -4.935202 },
    { Tmax: 6.0, A: 35.51872, B: 1.128728, C: -0.196103, D: 0.014662, E: -4.55376, F: -18.97091 },
  ],
  SO2: [
    { Tmax: 1.2, A: 21.43049, B: 74.35094, C: -57.75217, D: 16.35534, E: 0.086731, F: -305.7688 },
    { Tmax: 6.0, A: 57.48188, B: 1.009328, C: -0.07629, D: 0.005174, E: -4.045401, F: -324.414 },
  ],
  HCl: [
    { Tmax: 1.2, A: 32.12392, B: -13.45805, C: 19.86852, D: -6.853936, E: -0.049672, F: -101.6206 },
    { Tmax: 6.0, A: 31.91923, B: 3.203184, C: -0.541539, D: 0.035925, E: -3.438525, F: -108.015 },
  ],
  // HF: alleen het lage bereik (298–1100 K), geëxtrapoleerd – minor species
  HF: [{ Tmax: 6.0, A: 30.11693, B: -3.24661, C: 2.868116, D: -0.45418, E: -0.024753, F: -281.4502 }],
  CO: [
    { Tmax: 1.3, A: 25.56759, B: 6.09613, C: 4.054656, D: -2.671301, E: 0.131021, F: -118.0089 },
    { Tmax: 6.0, A: 35.1507, B: 1.300095, C: -0.205921, D: 0.01355, E: -3.28278, F: -127.8375 },
  ],
  H2: [
    { Tmax: 1.0, A: 33.066178, B: -11.363417, C: 11.432816, D: -2.772874, E: -0.158558, F: -9.980797 },
    { Tmax: 2.5, A: 18.563083, B: 12.257357, C: -2.859786, D: 0.268238, E: 1.97799, F: -1.147438 },
    { Tmax: 6.0, A: 43.41356, B: -4.293079, C: 1.272428, D: -0.096876, E: -20.533862, F: -38.515158 },
  ],
  CH4: [
    { Tmax: 1.3, A: -0.703029, B: 108.4773, C: -42.52157, D: 5.862788, E: 0.678565, F: -76.84376 },
    { Tmax: 6.0, A: 85.81217, B: 11.26467, C: -2.114146, D: 0.13819, E: -26.42221, F: -153.5327 },
  ],
  // grafiet (vaste fase) als benadering voor roet/teer
  C: [{ Tmax: 6.0, A: 4.2, B: 17.7, C: 0, D: 0, E: 0, F: 0 }], // cp ≈ 9,5 (298 K) … 22 (1000 K) kJ/kmol/K
};

function range(s: Species, t: number): Shomate {
  const rows = SH[s];
  for (const r of rows) if (t <= r.Tmax) return r;
  return rows[rows.length - 1];
}
/** cp [kJ/kmol/K] */
export function cp(s: Species, tC: number): number {
  const t = Math.max(0.25, K(tC) / 1000);
  const c = range(s, t);
  return c.A + c.B * t + c.C * t * t + c.D * t * t * t + c.E / (t * t);
}
function hAbs(s: Species, tC: number): number {
  const t = Math.max(0.25, K(tC) / 1000);
  const c = range(s, t);
  return (c.A * t + (c.B * t * t) / 2 + (c.C * t ** 3) / 3 + (c.D * t ** 4) / 4 - c.E / t + c.F) * 1000;
}
const H_REF = SPECIES.map((s) => hAbs(s, T_REF_C));
/** voelbare enthalpie [kJ/kmol] t.o.v. 25 °C */
export function hs(s: Species, tC: number): number {
  return hAbs(s, tC) - H_REF[I[s]];
}

/** Enthalpie-tabel (stappen van 5 K, lineaire interpolatie) voor snelheid: −50 … 2500 °C. */
const TAB_T0 = -50;
const TAB_DT = 5;
const TAB_N = 511;
const TAB = SPECIES.map((s) => Float64Array.from({ length: TAB_N }, (_, k) => hs(s, TAB_T0 + k * TAB_DT)));
export function hsFast(i: number, tC: number): number {
  const x = (tC - TAB_T0) / TAB_DT;
  if (x <= 0) return TAB[i][0] + (tC - TAB_T0) * 29;
  const k = Math.min(TAB_N - 2, Math.floor(x));
  const f = Math.min(1.5, x - k);
  return TAB[i][k] + f * (TAB[i][k + 1] - TAB[i][k]);
}

/** Voelbare enthalpiestroom [kW] van een gasvector n [kmol/s] bij tC. */
export function hFlow(n: ArrayLike<number>, tC: number): number {
  let h = 0;
  for (let i = 0; i < NS; i++) if (n[i] !== 0) h += n[i] * hsFast(i, tC);
  return h;
}
/** cp-stroom [kW/K] */
export function cpFlow(n: ArrayLike<number>, tC: number): number {
  return (hFlow(n, tC + 1) - hFlow(n, tC - 1)) / 2;
}

/**
 * Temperatuur waarbij de voelbare enthalpie van n gelijk is aan H [kW]; f(T) mag een extra T-afhankelijke term zijn
 * (bv. warmteafgifte aan wand en bed): los H_out(T) + loss(T) = H op met beveiligde Newton (bisectie-fallback).
 */
export function solveT(n: ArrayLike<number>, H: number, loss: (t: number) => number = () => 0, guess = 800, lo = -40, hi = 2400): number {
  let ntot = 0;
  for (let i = 0; i < NS; i++) ntot += n[i];
  if (ntot <= 1e-12) return guess;
  const f = (t: number): number => hFlow(n, t) + loss(t) - H;
  let a = lo;
  let b = hi;
  let fa = f(a);
  let fb = f(b);
  if (fa >= 0) return a;
  if (fb <= 0) return b;
  let t = Math.min(hi - 1, Math.max(lo + 1, guess));
  for (let it = 0; it < 40; it++) {
    const ft = f(t);
    if (Math.abs(ft) < 1e-6 * (Math.abs(H) + 1)) return t;
    if (ft > 0) {
      b = t;
      fb = ft;
    } else {
      a = t;
      fa = ft;
    }
    const d = (f(t + 0.5) - ft) / 0.5;
    let tn = d > 0 ? t - ft / d : NaN;
    if (!(tn > a && tn < b)) tn = (a + b) / 2;
    if (Math.abs(tn - t) < 1e-4) return tn;
    t = tn;
  }
  return t;
}

// ── gasvectoren ───────────────────────────────────────────────────────────────
export type Vec = Float64Array;
export const vec = (): Vec => new Float64Array(NS);
export function addTo(a: Vec, b: ArrayLike<number>, f = 1): Vec {
  for (let i = 0; i < NS; i++) a[i] += f * b[i];
  return a;
}
export function total(n: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < NS; i++) s += n[i];
  return s;
}
export function massFlow(n: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < NS; i++) s += n[i] * MW_VEC[i];
  return s;
}
/** molfractie (nat) */
export function x(n: ArrayLike<number>, s: Species): number {
  const t = total(n);
  return t > 0 ? n[I[s]] / t : 0;
}
/** molfractie droog */
export function xDry(n: ArrayLike<number>, s: Species): number {
  const t = total(n) - n[I.H2O];
  return t > 0 ? n[I[s]] / t : 0;
}
export function mwMix(n: ArrayLike<number>): number {
  const t = total(n);
  return t > 0 ? massFlow(n) / t : 28.96;
}
/** dichtheid [kg/m³] bij tC en absolute druk p [Pa] */
export function density(mw: number, tC: number, p = 101325): number {
  return (p * mw) / (R_GAS * 1000 * K(tC));
}
/** kmol/s → Nm³/h */
export const nm3h = (kmols: number): number => kmols * V_MOL_N * 3600;

// ── lucht ─────────────────────────────────────────────────────────────────────
/** Samenstelling vochtige lucht per kmol droge lucht (O2 20,95 %, rest N2 incl. Ar), vocht in g/Nm³ droge lucht. */
export function airVec(kmolDry: number, humidity_g_Nm3 = 8): Vec {
  const v = vec();
  v[I.O2] = 0.2095 * kmolDry;
  v[I.N2] = 0.7905 * kmolDry;
  v[I.H2O] = ((humidity_g_Nm3 / 1000) * V_MOL_N * kmolDry) / MW.H2O;
  return v;
}
/** kg/s vochtige lucht → kmol/s droge lucht */
export function airKgToKmolDry(kgs: number, humidity_g_Nm3 = 8): number {
  const per = airVec(1, humidity_g_Nm3);
  return kgs / massFlow(per);
}

/**
 * Gasfase-oxidatie in één goed gemengde zone. eta = fractie van de brandbare species die oxideert (zelfde fractie voor
 * alle species, roet trager). Geeft vrijgekomen warmte [kW] terug en past n in-place aan.
 */
export function oxidize(n: Vec, eta: number, sootFactor = 0.6): number {
  if (eta <= 0) return 0;
  let q = 0;
  for (const s of COMBUSTIBLES) {
    const i = I[s];
    if (n[i] <= 0) continue;
    const e = s === 'C' ? eta * sootFactor : eta;
    const r = n[i] * Math.min(1, e);
    n[i] -= r;
    n[I.O2] -= r * (O2_DEMAND[s] ?? 0);
    if (s === 'CO') n[I.CO2] += r;
    else if (s === 'H2') n[I.H2O] += r;
    else if (s === 'CH4') {
      n[I.CO2] += r;
      n[I.H2O] += 2 * r;
    } else if (s === 'C') n[I.CO2] += r;
    q += r * (LHV_SPECIES[s] ?? 0);
  }
  if (n[I.O2] < 0) n[I.O2] = 0;
  return q;
}
/** O2-behoefte [kmol/s] voor volledige oxidatie van de brandbare species in n */
export function o2Demand(n: ArrayLike<number>): number {
  let d = 0;
  for (const s of COMBUSTIBLES) d += n[I[s]] * (O2_DEMAND[s] ?? 0);
  return d;
}
/** chemisch gebonden energie (LHV) van de brandbare species in n [kW] */
export function chemFlow(n: ArrayLike<number>): number {
  let q = 0;
  for (const s of COMBUSTIBLES) q += n[I[s]] * (LHV_SPECIES[s] ?? 0);
  return q;
}

/**
 * Oxidatiefractie in een zone: menging (φ = O2-aanbod/behoefte, gladde minimumfunctie) × ontstekings-/kinetiekfactor (T).
 *   s(φ) = φ / (1 + φⁿ)^(1/n)  → ≈ φ bij zuurstoftekort, → 1 bij overmaat; bij φ = 1 blijft ≈ 8 % onverbrand (n = 8).
 *   f(T): 0 onder tLo, 1 boven tHi (smoothstep) – CO/H2/CH4 branden pas stabiel boven ≈ 700 °C.
 */
export function oxidationEta(o2: number, demand: number, tC: number, mix = 0.98, tLo = 520, tHi = 760, n = 8): number {
  if (demand <= 1e-15) return 0;
  const phi = Math.max(0, o2 / demand);
  const s = phi / Math.pow(1 + Math.pow(phi, n), 1 / n);
  const u = Math.min(1, Math.max(0, (tC - tLo) / (tHi - tLo)));
  const fT = u * u * (3 - 2 * u);
  return Math.min(1, Math.max(0, mix * s * fT));
}

/** Gasstraling (grijs gas, Hottel/Leckner-benadering): ε = 1 − exp(−(k_g·(x_CO2+x_H2O) + k_s·x_roet·1000 + k_p)·L) */
export function gasEmissivity(n: ArrayLike<number>, beamLength: number, kParticles = 0.04): number {
  const t = total(n);
  if (t <= 0) return 0.05;
  const xg = (n[I.CO2] + n[I.H2O]) / t;
  const xs = n[I.C] / t;
  const kappa = 1.1 * xg + 60 * xs + kParticles;
  return Math.min(0.92, Math.max(0.05, 1 - Math.exp(-kappa * beamLength)));
}
