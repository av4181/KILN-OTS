/**
 * Stofeigenschappen van droge lucht als ideaal gas volgens FDBR (Fachverband Dampfkessel-, Behälter- und
 * Rohrleitungsbau), port van "Alle Bertsch-Luftfunktionen nach FDBR" (Kolbitsch 2004).
 *
 * cp, h en s komen uit 7-coëfficiënten-polynomen (NASA-vorm) in T [K], met een overgang bij 1000 K; viscositeit en
 * warmtegeleiding zijn polynomen in t [°C]. Molaire massa 28,965 kg/kmol, R = 8,314472/28,965 = 0,28705 kJ/(kg·K).
 *
 * Eenheden (zoals in de Excel-add-in): p bar abs · t °C · h kJ/kg · s, cp, cv kJ/(kg·K) · v m³/kg · w m/s · η Pa·s ·
 * λ W/(m·K). Geldigheid 270…5000 K (−3,15…4726,85 °C).
 *
 * Gebruik naast thermo.ts: thermo.ts rekent met gasmengsels per species (verbranding, rookgas); deze module geeft
 * de eigenschappen van zuivere lucht in één aanroep, bv. voor ventilatoren, luchtvoorwarmers en de transportgrootheden
 * (η, λ) die een warmteoverdrachtscorrelatie nodig heeft.
 *
 * Bertsch → deze module:
 *   cp_luft, cv_luft, h_luft, s_luft, v_luft, kappa_luft, w_luft, eta_luft, lambda_luft, h_Bildung_luft
 *     → cpAir, cvAir, hAir, sAir, vAir, kappaAir, wAir, etaAir, lambdaAir, hFormationAir
 *   T_h_luft, T_s_luft, h_s_luft, s_h_luft → tAirH, tAirS, hAirS, sAirH
 *   T_isentrop_luft(_h), T_prozess_luft(_h) → tAirIsentropic, tAirIsentropicH, tAirProcess, tAirProcessH
 * Verschillen met de VBA: buiten het geldigheidsgebied een RangeError in plaats van een tekst; v_luft wijzigde in VBA
 * de druk van de aanroeper (ByRef p × 10⁵) en T_s_luft gaf (T1 + T1)/2 – beide hier niet overgenomen.
 */

/** molaire massa lucht [kg/kmol] */
export const MW_AIR = 28.965;
/** normdichtheid lucht [kg/Nm³] (0 °C, 1,01325 bar) */
export const RHO_N_AIR = 1.293;
const R_MOL = 8.314472; // kJ/(kmol·K)
/** specifieke gasconstante lucht [kJ/(kg·K)] */
export const R_AIR = R_MOL / MW_AIR;
const P_N = 1.01325; // bar
const T_N = 273.15;
const T_LO = 270;
const T_HI = 5000;
const T_SWITCH = 1000;

// NASA-coëfficiënten (a1…a5 cp/R, a6 bildungs-, a8 enthalpieconstante, a7 entropieconstante) voor T ≤ 1000 K en erboven
const LO = { a: [3.688152, -0.001566047, 0.000003867168, -0.000000002501655, 4.894408e-13], hf: -1074.723, s0: 2.650909, h0: -971.9348 };
const HI = { a: [3.009466, 0.001413089, -0.0000005361771, 9.739583e-11, -6.714825e-15], hf: -968.3644, s0: 5.819316, h0: -865.5674 };

export class AirRangeError extends RangeError {}

function kelvin(t: number): number {
  const T = t + T_N;
  if (!(T >= T_LO - 1e-9 && T <= T_HI + 1e-9)) throw new AirRangeError(`lucht: t buiten ${T_LO - T_N}…${T_HI - T_N} °C (${t} °C)`);
  return T;
}
const coef = (T: number) => (T <= T_SWITCH ? LO : HI);

/** isobare warmtecapaciteit [kJ/(kg·K)] */
export function cpAir(t: number): number {
  const T = kelvin(t);
  const [a1, a2, a3, a4, a5] = coef(T).a;
  return ((((a5 * T + a4) * T + a3) * T + a2) * T + a1) * R_AIR;
}
/** isochore warmtecapaciteit [kJ/(kg·K)] */
export function cvAir(t: number): number {
  return cpAir(t) - R_AIR;
}
/** specifieke enthalpie [kJ/kg] (nulpunt van FDBR: ≈ 0 bij 0 °C) */
export function hAir(t: number): number {
  const T = kelvin(t);
  const c = coef(T);
  const [a1, a2, a3, a4, a5] = c.a;
  return (((((a5 / 5) * T + a4 / 4) * T + a3 / 3) * T + a2 / 2) * T + a1) * T * R_AIR + c.h0 * R_AIR;
}
/** bildungsenthalpie (absolute enthalpie, referentie 298,15 K elementen) [kJ/kg] */
export function hFormationAir(t: number): number {
  const T = kelvin(t);
  const c = coef(T);
  const [a1, a2, a3, a4, a5] = c.a;
  return (((((a5 / 5) * T + a4 / 4) * T + a3 / 3) * T + a2 / 2) * T + a1) * T * R_AIR + c.hf * R_AIR;
}
/** specifieke entropie [kJ/(kg·K)] bij p [bar] en t [°C] */
export function sAir(p: number, t: number): number {
  if (!(p > 0)) throw new AirRangeError(`lucht: p moet > 0 zijn (${p} bar)`);
  const T = kelvin(t);
  const c = coef(T);
  const [a1, a2, a3, a4, a5] = c.a;
  return (a1 * Math.log(T) + ((((a5 / 4) * T + a4 / 3) * T + a3 / 2) * T + a2) * T + c.s0 - Math.log(p / P_N)) * R_AIR;
}
/** specifiek volume [m³/kg] (ideaal gas) */
export function vAir(p: number, t: number): number {
  if (!(p > 0)) throw new AirRangeError(`lucht: p moet > 0 zijn (${p} bar)`);
  return (R_AIR * (t + T_N)) / (p * 100);
}
/** dichtheid [kg/m³] */
export function rhoAir(p: number, t: number): number {
  return 1 / vAir(p, t);
}
/** isentropenexponent κ = cp/cv */
export function kappaAir(t: number): number {
  const c = cpAir(t);
  return c / (c - R_AIR);
}
/** geluidssnelheid [m/s] */
export function wAir(t: number): number {
  return Math.sqrt(kappaAir(t) * R_AIR * 1000 * (t + T_N));
}
/** dynamische viscositeit [Pa·s] (polynoom in t [°C]) */
export function etaAir(t: number): number {
  kelvin(t);
  return (((((1.027747e-15 * t - 6.74497e-12) * t + 0.00000001811235) * t - 0.00002745836) * t + 0.0463604) * t + 17.14237) * 1e-6;
}
/** warmtegeleidingscoëfficiënt [W/(m·K)] (polynoom in t [°C]) */
export function lambdaAir(t: number): number {
  kelvin(t);
  return ((((-2.86443e-19 * t + 1.60998e-15) * t - 1.924248e-12) * t - 0.000000007690843) * t + 0.00006535367) * t + 0.02498583;
}
/** Prandtl-getal [-] */
export function prAir(t: number): number {
  return (etaAir(t) * cpAir(t) * 1000) / lambdaAir(t);
}

// ── omkeerfuncties ──────────────────────────────────────────────────────────────────────────────────────────────────
const tMin = T_LO - T_N, tMax = T_HI - T_N;

/** temperatuur [°C] bij h [kJ/kg] (Newton met cp = dh/dT, zoals de VBA) */
export function tAirH(h: number): number {
  const h0 = hAir(tMin), h1 = hAir(tMax);
  if (h < h0 || h > h1) throw new AirRangeError(`lucht: h buiten ${h0.toFixed(1)}…${h1.toFixed(1)} kJ/kg (${h})`);
  let t = tMin + ((tMax - tMin) * (h - h0)) / (h1 - h0);
  for (let it = 0; it < 60; it++) {
    const tn = Math.min(tMax, Math.max(tMin, t - (hAir(t) - h) / cpAir(t)));
    if (Math.abs(tn - t) < 1e-9) return tn;
    t = tn;
  }
  return t;
}
/** temperatuur [°C] bij p [bar] en s [kJ/(kg·K)] (bisectie, zoals de VBA) */
export function tAirS(p: number, s: number): number {
  let a = tMin, b = tMax;
  const sa = sAir(p, a), sb = sAir(p, b);
  if (s < sa || s > sb) throw new AirRangeError(`lucht: s buiten ${sa.toFixed(4)}…${sb.toFixed(4)} kJ/(kg·K) bij ${p} bar`);
  while (b - a > 1e-9) {
    const m = 0.5 * (a + b);
    if (s > sAir(p, m)) a = m;
    else b = m;
  }
  return 0.5 * (a + b);
}
/** enthalpie [kJ/kg] bij p [bar] en s */
export function hAirS(p: number, s: number): number {
  return hAir(tAirS(p, s));
}
/** entropie [kJ/(kg·K)] bij p [bar] en h */
export function sAirH(p: number, h: number): number {
  return sAir(p, tAirH(h));
}
/** eindtemperatuur [°C] na isentrope expansie/compressie van (p1, t1) naar p2 */
export function tAirIsentropic(p1: number, t1: number, p2: number): number {
  return tAirS(p2, sAir(p1, t1));
}
/** idem, vertrekkend van (p1, h1) */
export function tAirIsentropicH(p1: number, h1: number, p2: number): number {
  return tAirS(p2, sAirH(p1, h1));
}
function process(p1: number, h1: number, tIs: number, p2: number, etaS: number): number {
  if (etaS < 0 || etaS > 1) throw new AirRangeError('isentroop rendement moet tussen 0 en 1 liggen');
  if (etaS === 0 && p2 > p1) throw new AirRangeError('bij compressie moet het rendement > 0 zijn');
  const hIs = hAir(tIs);
  return tAirH(p1 > p2 ? h1 + etaS * (hIs - h1) : h1 + (hIs - h1) / etaS);
}
/** eindtemperatuur [°C] na expansie/compressie met isentroop rendement ηs (bv. een ventilator of compressor) */
export function tAirProcess(p1: number, t1: number, p2: number, etaS: number): number {
  return process(p1, hAir(t1), tAirIsentropic(p1, t1, p2), p2, etaS);
}
/** idem, vertrekkend van (p1, h1) */
export function tAirProcessH(p1: number, h1: number, p2: number, etaS: number): number {
  return process(p1, h1, tAirIsentropicH(p1, h1, p2), p2, etaS);
}
