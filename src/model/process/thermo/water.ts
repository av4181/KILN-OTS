/**
 * Stofeigenschappen van water en stoom volgens IAPWS-IF97 (Industrial Formulation 1997, herziene release 2007/2012).
 *
 * Bron en specificatie: de BERTSCH-wasserdampftafel ("Alle Bertsch-Wasserdampffunktionen nach IAPWS-IF97", Kolbitsch
 * 2003) – dezelfde functies, eenheden en geldigheidsgebieden. Coëfficiënten overgenomen uit water97_v13 (B. Spang),
 * dat dezelfde IF97-tabellen bevat. Getoetst aan de officiële verificatietabellen van IF97 (tests/water.test.ts).
 *
 * Eenheden van de publieke functies (zoals in de Excel-add-in):
 *   p bar abs · t °C · h, u kJ/kg · s, cp, cv kJ/(kg·K) · v m³/kg · ρ kg/m³ · w m/s · η Pa·s · λ W/(m·K) · σ N/m
 *   β 1/K · χ 1/bar · κ [-] · x kg/kg
 * Intern rekent IF97 in MPa en K.
 *
 * Gebieden (IF97):
 *   1  vloeistof          273,15 K ≤ T ≤ 623,15 K,  ps(T) ≤ p ≤ 100 MPa
 *   2  damp               273,15 K ≤ T ≤ 1073,15 K, p ≤ ps(T) resp. p ≤ pB23(T)
 *   3  rond het kritisch punt, 623,15 K ≤ T ≤ TB23(p), p ≥ pB23(T)   (Helmholtz-vergelijking, dichtheid iteratief)
 *   4  verzadigingslijn  273,15 K ≤ T ≤ 647,096 K
 *   5  hoge temperatuur   1073,15 K ≤ T ≤ 2273,15 K, p ≤ 50 MPa  (Bertsch: 1997-versie tot 10 MPa; verschil < 0,005 %)
 *
 * Transporteigenschappen zoals Bertsch: viscositeit IAPS 1985 (zonder kritische versterking), warmtegeleiding IAPS 1985
 * (met kritische term), oppervlaktespanning IAPWS 1994. Geldig 0…800 °C, p ≤ 1000 bar.
 *
 * Overzicht Bertsch-functie → deze module:
 *   v, h, u, sw, cp, cv, w, kappa, beta, chi (p,t)   → v(p,t) … of in één keer state(p,t)
 *   ve/vz, he/hz, se/sz, ue/uz, cpe/cpz, cve/cvz, we/wz, etae/etaz, lambdae/lambdaz, kappae/kappaz, betae/betaz, chie/chiz
 *                                                     → satLiquid(p) / satVapour(p) (alle grootheden in één object)
 *   ts(p), ps(t), sigma(t), delta_hv(p)               → ts, ps, sigma, deltaHv
 *   h_nass(p,x), h_nass_ts(ts,x), x_nass(p,h)         → hWet, hWetTs, xWet
 *   T_h(p,h), T_s(p,s), h_s(p,s), s_h(p,h)            → tPH, tPS (geven {t, x}), hPS, sPH
 *   T_isentrop(_h), T_prozess(_h)                     → tIsentropic, tIsentropicH, tProcess, tProcessH
 *   eta(p,t), lambda(p,t)                             → eta, lambda
 * Verschil met Bertsch: buiten het geldigheidsgebied geven de functies geen tekst terug maar gooien ze een RangeError,
 * en de omkeerfuncties geven altijd {t, x} terug (x = null in het eenfasegebied) in plaats van x óf t.
 */

// ── constanten ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** specifieke gasconstante van water [kJ/(kg·K)] */
export const R_W = 0.461526;
/** kritisch punt */
export const T_CRIT = 647.096; // K
export const P_CRIT_BAR = 220.64; // bar
export const RHO_CRIT = 322; // kg/m³
/** tripelpunt */
export const T_TRIPLE = 273.16; // K
export const P_TRIPLE_BAR = 0.00611657; // bar
const TK = 273.15;
const PC = 22.064; // MPa
const T13 = 623.15; // grens gebied 1/3 en ondergrens gebied 3
const P_MAX = 100; // MPa
const P_MAX5 = 50; // MPa
const T_MIN = 273.15;
const T_MAX2 = 1073.15;
const T_MAX5 = 2273.15;
const P_MIN = 611.213e-6; // MPa = ps(273,15 K)

/** Geldigheidsfout: de toestand ligt buiten IF97 of in het tweefasegebied waar een (p,t)-functie geen betekenis heeft. */
export class WaterRangeError extends RangeError {}

// ── coëfficiënten (IAPWS-IF97) ──────────────────────────────────────────────────────────────────────────────────────
// gebied 1
const I1 = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 8, 8, 21, 23, 29, 30, 31, 32];
const J1 = [-2, -1, 0, 1, 2, 3, 4, 5, -9, -7, -1, 0, 1, 3, -3, 0, 1, 3, 17, -4, 0, 6, -5, -2, 10, -8, -11, -6, -29, -31, -38, -39, -40, -41];
const N1 = [0.14632971213167, -0.84548187169114, -3.756360367204, 3.3855169168385, -0.95791963387872, 0.15772038513228, -0.016616417199501, 0.00081214629983568, 0.00028319080123804, -0.00060706301565874, -0.018990068218419, -0.032529748770505, -0.021841717175414, -5.283835796993e-05, -0.00047184321073267, -0.00030001780793026, 4.7661393906987e-05, -4.4141845330846e-06, -7.2694996297594e-16, -3.1679644845054e-05, -2.8270797985312e-06, -8.5205128120103e-10, -2.2425281908e-06, -6.5171222895601e-07, -1.4341729937924e-13, -4.0516996860117e-07, -1.2734301741641e-09, -1.7424871230634e-10, -6.8762131295531e-19, 1.4478307828521e-20, 2.6335781662795e-23, -1.1947622640071e-23, 1.8228094581404e-24, -9.3537087292458e-26];
// gebied 2 (ideaalgasdeel en residueel deel)
const J0_2 = [0, 1, -5, -4, -3, -2, -1, 2, 3];
const N0_2 = [-9.6927686500217, 10.086655968018, -0.005608791128302, 0.071452738081455, -0.40710498223928, 1.4240819171444, -4.383951131945, -0.28408632460772, 0.021268463753307];
const I2 = [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 5, 6, 6, 6, 7, 7, 7, 8, 8, 9, 10, 10, 10, 16, 16, 18, 20, 20, 20, 21, 22, 23, 24, 24, 24];
const J2 = [0, 1, 2, 3, 6, 1, 2, 4, 7, 36, 0, 1, 3, 6, 35, 1, 2, 3, 7, 3, 16, 35, 0, 11, 25, 8, 36, 13, 4, 10, 14, 29, 50, 57, 20, 35, 48, 21, 53, 39, 26, 40, 58];
const N2 = [-0.0017731742473213, -0.017834862292358, -0.045996013696365, -0.057581259083432, -0.05032527872793, -3.3032641670203e-05, -0.00018948987516315, -0.0039392777243355, -0.043797295650573, -2.6674547914087e-05, 2.0481737692309e-08, 4.3870667284435e-07, -3.227767723857e-05, -0.0015033924542148, -0.040668253562649, -7.8847309559367e-10, 1.2790717852285e-08, 4.8225372718507e-07, 2.2922076337661e-06, -1.6714766451061e-11, -0.0021171472321355, -23.895741934104, -5.905956432427e-18, -1.2621808899101e-06, -0.038946842435739, 1.1256211360459e-11, -8.2311340897998, 1.9809712802088e-08, 1.0406965210174e-19, -1.0234747095929e-13, -1.0018179379511e-09, -8.0882908646985e-11, 0.10693031879409, -0.33662250574171, 8.9185845355421e-25, 3.0629316876232e-13, -4.2002467698208e-06, -5.9056029685639e-26, 3.7826947613457e-06, -1.2768608934681e-15, 7.3087610595061e-29, 5.5414715350778e-17, -9.436970724121e-07];
// gebied 3 (Helmholtz; index 0 = n1·ln δ)
const I3 = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 8, 9, 9, 10, 10, 11];
const J3 = [0, 0, 1, 2, 7, 10, 12, 23, 2, 6, 15, 17, 0, 2, 6, 7, 22, 26, 0, 2, 4, 16, 26, 0, 2, 4, 26, 1, 3, 26, 0, 2, 26, 2, 26, 2, 26, 0, 1, 26];
const N3 = [1.0658070028513, -15.732845290239, 20.944396974307, -7.6867707878716, 2.6185947787954, -2.808078114862, 1.2053369696517, -0.0084566812812502, -1.2654315477714, -1.1524407806681, 0.88521043984318, -0.64207765181607, 0.38493460186671, -0.85214708824206, 4.8972281541877, -3.0502617256965, 0.039420536879154, 0.12558408424308, -0.2799932969871, 1.389979956946, -2.018991502357, -0.0082147637173963, -0.47596035734923, 0.0439840744735, -0.44476435428739, 0.90572070719733, 0.70522450087967, 0.10770512626332, -0.32913623258954, -0.50871062041158, -0.022175400873096, 0.094260751665092, 0.16436278447961, -0.013503372241348, -0.014834345352472, 0.00057922953628084, 0.0032308904703711, 8.0964802996215e-05, -0.00016557679795037, -4.4923899061815e-05];
// gebied 4 (verzadigingslijn)
const N4 = [1167.0521452767, -724213.16703206, -17.073846940092, 12020.82470247, -3232555.0322333, 14.91510861353, -4823.2657361591, 405113.40542057, -0.23855557567849, 650.17534844798];
// grens gebied 2/3
const NB23 = [348.05185628969, -1.1671859879975, 0.0010192970039326, 572.54459862746, 13.91883977887];
// viscositeit IAPS 1985
const H0V = [1.0, 0.978197, 0.579829, -0.202354];
const IV = [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 5, 6];
const JV = [0, 1, 4, 5, 0, 1, 2, 3, 0, 1, 2, 0, 1, 2, 3, 0, 3, 1, 3];
const NV = [0.5132047, 0.3205656, -0.7782567, 0.1885447, 0.2151778, 0.7317883, 1.241044, 1.476783, -0.2818107, -1.070786, -1.263184, 0.1778064, 0.460504, 0.2340379, -0.4924179, -0.0417661, 0.1600435, -0.01578386, -0.003629481];
// gebied 5 (herziene release 2007)
const J0_5 = [0, 1, -3, -2, -1, 2];
const N0_5 = [-13.179983674201, 6.8540841634434, -0.024805148933466, 0.36901534980333, -3.1161318213925, -0.32961626538917];
const I5 = [1, 1, 1, 2, 2, 3];
const J5 = [1, 2, 3, 3, 9, 7];
const N5 = [0.15736404855259e-2, 0.90153761673944e-3, -0.50270077677648e-2, 0.22440037409485e-5, -0.41163275453471e-5, 0.37919454822955e-7];

// ── gebied 4: verzadigingslijn ──────────────────────────────────────────────────────────────────────────────────────
/** verzadigingsdruk [MPa] bij T [K] (273,15…647,096 K) */
function psatK(T: number): number {
  const n = N4;
  const th = T + n[8] / (T - n[9]);
  const A = th * th + n[0] * th + n[1];
  const B = n[2] * th * th + n[3] * th + n[4];
  const C = n[5] * th * th + n[6] * th + n[7];
  return (2 * C / (-B + Math.sqrt(B * B - 4 * A * C))) ** 4;
}
/** verzadigingstemperatuur [K] bij p [MPa] (611,213 Pa…22,064 MPa) */
function tsatK(p: number): number {
  const n = N4;
  const b = p ** 0.25;
  const E = b * b + n[2] * b + n[5];
  const F = n[0] * b * b + n[3] * b + n[6];
  const G = n[1] * b * b + n[4] * b + n[7];
  const D = 2 * G / (-F - Math.sqrt(F * F - 4 * E * G));
  return (n[9] + D - Math.sqrt((n[9] + D) ** 2 - 4 * (n[8] + n[9] * D))) / 2;
}

// ── grens gebied 2/3 ────────────────────────────────────────────────────────────────────────────────────────────────
function pB23(T: number): number {
  return NB23[0] + NB23[1] * T + NB23[2] * T * T;
}
function tB23(p: number): number {
  return NB23[3] + Math.sqrt((p - NB23[4]) / NB23[2]);
}

// ── Gibbs-vrije energie (gebieden 1, 2, 5) ──────────────────────────────────────────────────────────────────────────
/** dimensieloze Gibbs-functie γ(π,τ) en haar afgeleiden */
interface Gibbs { g: number; gp: number; gpp: number; gt: number; gtt: number; gpt: number }

function gibbs1(pi: number, tau: number): Gibbs {
  const a = 7.1 - pi, b = tau - 1.222;
  const r: Gibbs = { g: 0, gp: 0, gpp: 0, gt: 0, gtt: 0, gpt: 0 };
  for (let k = 0; k < N1.length; k++) {
    const i = I1[k], j = J1[k], n = N1[k];
    const ai = a ** i, bj = b ** j;
    const ai1 = i ? a ** (i - 1) : 0, bj1 = j ? b ** (j - 1) : 0;
    r.g += n * ai * bj;
    r.gp -= n * i * ai1 * bj;
    r.gpp += n * i * (i - 1) * (i > 1 ? a ** (i - 2) : 0) * bj;
    r.gt += n * ai * j * bj1;
    r.gtt += n * ai * j * (j - 1) * b ** (j - 2);
    r.gpt -= n * i * ai1 * j * bj1;
  }
  return r;
}

/** ideaalgas- plus residueel deel (gebieden 2 en 5) */
function gibbsIdealRes(pi: number, tau: number, J0: number[], N0: number[], I: number[], J: number[], N: number[], tauShift: number): Gibbs {
  const r: Gibbs = { g: Math.log(pi), gp: 1 / pi, gpp: -1 / (pi * pi), gt: 0, gtt: 0, gpt: 0 };
  for (let k = 0; k < N0.length; k++) {
    const j = J0[k], n = N0[k];
    r.g += n * tau ** j;
    r.gt += n * j * tau ** (j - 1);
    r.gtt += n * j * (j - 1) * tau ** (j - 2);
  }
  const b = tau - tauShift;
  for (let k = 0; k < N.length; k++) {
    const i = I[k], j = J[k], n = N[k];
    const pi_i = pi ** i, pi_i1 = pi ** (i - 1);
    const bj = b ** j, bj1 = j ? b ** (j - 1) : 0;
    r.g += n * pi_i * bj;
    r.gp += n * i * pi_i1 * bj;
    r.gpp += n * i * (i - 1) * pi ** (i - 2) * bj;
    r.gt += n * pi_i * j * bj1;
    r.gtt += n * pi_i * j * (j - 1) * (j > 1 ? b ** (j - 2) : 0);
    r.gpt += n * i * pi_i1 * j * bj1;
  }
  return r;
}
const gibbs2 = (pi: number, tau: number): Gibbs => gibbsIdealRes(pi, tau, J0_2, N0_2, I2, J2, N2, 0.5);
const gibbs5 = (pi: number, tau: number): Gibbs => gibbsIdealRes(pi, tau, J0_5, N0_5, I5, J5, N5, 0);

// ── Helmholtz-vrije energie (gebied 3) ──────────────────────────────────────────────────────────────────────────────
interface Helm { f: number; fd: number; fdd: number; ft: number; ftt: number; fdt: number }

function helm3(delta: number, tau: number): Helm {
  const r: Helm = { f: N3[0] * Math.log(delta), fd: N3[0] / delta, fdd: -N3[0] / (delta * delta), ft: 0, ftt: 0, fdt: 0 };
  for (let k = 1; k < N3.length; k++) {
    const i = I3[k], j = J3[k], n = N3[k];
    const di = delta ** i, di1 = i ? delta ** (i - 1) : 0;
    const tj = tau ** j, tj1 = j ? tau ** (j - 1) : 0;
    r.f += n * di * tj;
    r.fd += n * i * di1 * tj;
    r.fdd += n * i * (i - 1) * (i > 1 ? delta ** (i - 2) : 0) * tj;
    r.ft += n * di * j * tj1;
    r.ftt += n * di * j * (j - 1) * (j > 1 ? tau ** (j - 2) : 0);
    r.fdt += n * i * di1 * j * tj1;
  }
  return r;
}
/** druk [MPa] in gebied 3 bij ρ [kg/m³] en T [K] */
function p3(rho: number, T: number): number {
  const d = rho / RHO_CRIT;
  return (rho * R_W * T * d * helm3(d, T_CRIT / T).fd) / 1000;
}

// ── toestand ────────────────────────────────────────────────────────────────────────────────────────────────────────
export type Region = 1 | 2 | 3 | 5;

/** Alle thermodynamische grootheden van één toestand (eenheden zie kop). */
export interface WaterState {
  region: Region;
  /** druk [bar] */
  p: number;
  /** temperatuur [°C] */
  t: number;
  v: number;
  rho: number;
  h: number;
  u: number;
  s: number;
  cp: number;
  cv: number;
  w: number;
  /** isentropenexponent κ = w²/(p·v) */
  kappa: number;
  /** isobare volumeuitzettingscoëfficiënt [1/K] */
  beta: number;
  /** isotherme compressibiliteit [1/bar] */
  chi: number;
}

function fromGibbs(region: Region, p: number, T: number, pStar: number, tStar: number, G: Gibbs): WaterState {
  const pi = p / pStar, tau = tStar / T;
  const RT = R_W * T;
  const v = (RT * pi * G.gp) / (p * 1000); // m³/kg
  const h = RT * tau * G.gt;
  const u = RT * (tau * G.gt - pi * G.gp);
  const s = R_W * (tau * G.gt - G.g);
  const cp = -R_W * tau * tau * G.gtt;
  const a = G.gp - tau * G.gpt;
  const cv = R_W * (-tau * tau * G.gtt + (a * a) / G.gpp);
  const w = Math.sqrt((1000 * RT * G.gp * G.gp) / ((a * a) / (tau * tau * G.gtt) - G.gpp));
  const beta = a / (T * G.gp);
  const chi = -G.gpp / (pStar * G.gp) / 10; // 1/MPa → 1/bar
  return { region, p: p * 10, t: T - TK, v, rho: 1 / v, h, u, s, cp, cv, w, kappa: (w * w) / (p * 1e6 * v), beta, chi };
}

function fromHelm(p: number, T: number, rho: number): WaterState {
  const d = rho / RHO_CRIT, tau = T_CRIT / T;
  const F = helm3(d, tau);
  const RT = R_W * T;
  const h = RT * (tau * F.ft + d * F.fd);
  const u = RT * tau * F.ft;
  const s = R_W * (tau * F.ft - F.f);
  const cv = -R_W * tau * tau * F.ftt;
  const a = d * F.fd - d * tau * F.fdt;
  const b = 2 * d * F.fd + d * d * F.fdd;
  const cp = R_W * (-tau * tau * F.ftt + (a * a) / b);
  const w = Math.sqrt(1000 * RT * (b - (a * a) / (tau * tau * F.ftt)));
  const dpdrho = RT * b; // kPa/(kg/m³)
  const dpdT = rho * R_W * a; // kPa/K
  const chi = 1 / (rho * dpdrho) * 100; // 1/kPa → 1/bar
  const beta = (chi / 100) * dpdT;
  return { region: 3, p: p * 10, t: T - TK, v: 1 / rho, rho, h, u, s, cp, cv, w, kappa: (w * w * rho) / (p * 1e6), beta, chi };
}

/** dichtheid in gebied 3 [kg/m³]: wortel van p3(ρ,T) = p op de vloeistof- of damptak */
function rho3(p: number, T: number, liquid: boolean): number {
  const lo = 50, hi = 800, n = 300;
  let prevR = lo, prevF = p3(lo, T) - p;
  let best: [number, number] | null = null;
  for (let k = 1; k <= n; k++) {
    const r = lo + ((hi - lo) * k) / n;
    const f = p3(r, T) - p;
    if (prevF === 0) { best = [prevR, prevR]; if (!liquid) break; }
    if (prevF * f < 0) {
      best = [prevR, r];
      if (!liquid) break; // damptak: laagste dichtheid
    }
    prevR = r;
    prevF = f;
  }
  if (!best) throw new WaterRangeError(`IF97 gebied 3: geen dichtheid gevonden bij p = ${(p * 10).toFixed(3)} bar, T = ${(T - TK).toFixed(2)} °C`);
  let [a, b] = best;
  let fa = p3(a, T) - p;
  for (let it = 0; it < 200 && b - a > 1e-11 * b; it++) {
    const m = 0.5 * (a + b);
    const fm = p3(m, T) - p;
    if (fm === 0) return m;
    if (fa * fm < 0) b = m;
    else { a = m; fa = fm; }
  }
  return 0.5 * (a + b);
}

/** gebied van (p [MPa], T [K]); exact op de verzadigingslijn: vloeistof */
function regionOf(p: number, T: number): Region {
  if (!(T >= T_MIN - 1e-9) || !(p > 0)) throw new WaterRangeError(`IF97: buiten het geldigheidsgebied (p = ${(p * 10).toPrecision(5)} bar, t = ${(T - TK).toFixed(2)} °C)`);
  if (T > T_MAX2) {
    if (T <= T_MAX5 + 1e-9 && p <= P_MAX5) return 5;
    throw new WaterRangeError(`IF97: buiten het geldigheidsgebied (p = ${(p * 10).toPrecision(5)} bar, t = ${(T - TK).toFixed(2)} °C)`);
  }
  if (p > P_MAX + 1e-12) throw new WaterRangeError(`IF97: p > 1000 bar (${(p * 10).toPrecision(5)} bar)`);
  if (T <= T13) return p >= psatK(T) ? 1 : 2;
  return p > pB23(T) ? 3 : 2;
}

function stateK(p: number, T: number, liquidHint?: boolean): WaterState {
  const reg = regionOf(p, T);
  switch (reg) {
    case 1: return fromGibbs(1, p, T, 16.53, 1386, gibbs1(p / 16.53, 1386 / T));
    case 2: return fromGibbs(2, p, T, 1, 540, gibbs2(p, 540 / T));
    case 5: return fromGibbs(5, p, T, 1, 1000, gibbs5(p, 1000 / T));
    default: {
      const liquid = liquidHint ?? (T < T_CRIT ? p >= psatK(T) : false);
      return fromHelm(p, T, rho3(p, T, liquid));
    }
  }
}

// ── publieke functies (bar, °C) ─────────────────────────────────────────────────────────────────────────────────────
const toMPa = (pBar: number): number => pBar / 10;
const toK = (tC: number): number => tC + TK;

/** IF97-gebied (1, 2, 3 of 5) van (p [bar], t [°C]) */
export function region(p: number, t: number): Region {
  return regionOf(toMPa(p), toK(t));
}

/** Alle grootheden bij (p [bar], t [°C]). Exact op de verzadigingslijn wordt de vloeistof gegeven. */
export function state(p: number, t: number): WaterState {
  return stateK(toMPa(p), toK(t));
}

/** specifiek volume [m³/kg] */
export const v = (p: number, t: number): number => state(p, t).v;
/** dichtheid [kg/m³] */
export const rho = (p: number, t: number): number => state(p, t).rho;
/** specifieke enthalpie [kJ/kg] */
export const h = (p: number, t: number): number => state(p, t).h;
/** specifieke inwendige energie [kJ/kg] */
export const u = (p: number, t: number): number => state(p, t).u;
/** specifieke entropie [kJ/(kg·K)] (Bertsch: sw) */
export const s = (p: number, t: number): number => state(p, t).s;
/** isobare warmtecapaciteit [kJ/(kg·K)] */
export const cp = (p: number, t: number): number => state(p, t).cp;
/** isochore warmtecapaciteit [kJ/(kg·K)] */
export const cv = (p: number, t: number): number => state(p, t).cv;
/** geluidssnelheid [m/s] */
export const w = (p: number, t: number): number => state(p, t).w;
/** isentropenexponent [-] */
export const kappa = (p: number, t: number): number => state(p, t).kappa;
/** isobare volumeuitzettingscoëfficiënt [1/K] */
export const beta = (p: number, t: number): number => state(p, t).beta;
/** isotherme compressibiliteit [1/bar] */
export const chi = (p: number, t: number): number => state(p, t).chi;

/** verzadigingstemperatuur [°C] bij p [bar] (0,00611…220,64 bar) */
export function ts(p: number): number {
  const pm = toMPa(p);
  if (!(pm >= P_MIN * 0.999999) || pm > PC) throw new WaterRangeError(`ts: p buiten 0,00611…220,64 bar (${p} bar)`);
  return tsatK(pm) - TK;
}
/** verzadigingsdruk [bar] bij t [°C] (0…373,946 °C) */
export function ps(t: number): number {
  const T = toK(t);
  if (T < T_MIN - 1e-9 || T > T_CRIT) throw new WaterRangeError(`ps: t buiten 0…373,946 °C (${t} °C)`);
  return psatK(T) * 10;
}

/** verzadigde vloeistof en damp bij p [bar] */
function satPair(p: number): [WaterState, WaterState] {
  const pm = toMPa(p);
  const T = tsatK(pm);
  if (T <= T13) return [fromGibbs(1, pm, T, 16.53, 1386, gibbs1(pm / 16.53, 1386 / T)), fromGibbs(2, pm, T, 1, 540, gibbs2(pm, 540 / T))];
  // boven 623,15 K ligt de verzadigingslijn in gebied 3
  return [fromHelm(pm, T, rho3(pm, T, true)), fromHelm(pm, T, rho3(pm, T, false))];
}
function checkSatP(p: number, name: string): void {
  if (!(p >= P_MIN * 10 * 0.999999) || p > P_CRIT_BAR) throw new WaterRangeError(`${name}: p buiten 0,00611…220,64 bar (${p} bar)`);
}
/** kokende vloeistof bij p [bar] (Bertsch: ve, he, se, ue, cpe, cve, we, kappae, betae, chie) */
export function satLiquid(p: number): WaterState {
  checkSatP(p, 'satLiquid');
  return satPair(p)[0];
}
/** verzadigde damp bij p [bar] (Bertsch: vz, hz, sz, uz, cpz, cvz, wz, kappaz, betaz, chiz) */
export function satVapour(p: number): WaterState {
  checkSatP(p, 'satVapour');
  return satPair(p)[1];
}
/** verdampingsenthalpie [kJ/kg] bij p [bar] (Bertsch: delta_hv) */
export function deltaHv(p: number): number {
  checkSatP(p, 'deltaHv');
  const [l, g] = satPair(p);
  return g.h - l.h;
}
/** enthalpie natte stoom [kJ/kg] bij p [bar] en dampgehalte x (Bertsch: h_nass) */
export function hWet(p: number, x: number): number {
  checkSatP(p, 'hWet');
  if (x < 0 || x > 1) throw new WaterRangeError(`hWet: x buiten 0…1 (${x})`);
  const [l, g] = satPair(p);
  return l.h + x * (g.h - l.h);
}
/** enthalpie natte stoom bij verzadigingstemperatuur ts [°C] (Bertsch: h_nass_ts) */
export function hWetTs(tS: number, x: number): number {
  return hWet(ps(tS), x);
}
/** dampgehalte [kg/kg] bij p [bar] en h [kJ/kg]; < 0 = onderkoeld, > 1 = oververhit (Bertsch: x_nass) */
export function xWet(p: number, hh: number): number {
  checkSatP(p, 'xWet');
  const [l, g] = satPair(p);
  return (hh - l.h) / (g.h - l.h);
}
/** eigenschappen van een nat mengsel (v, h, s, u lineair in x) bij p [bar] */
export function wet(p: number, x: number): { t: number; v: number; rho: number; h: number; s: number; u: number } {
  checkSatP(p, 'wet');
  if (x < 0 || x > 1) throw new WaterRangeError(`wet: x buiten 0…1 (${x})`);
  const [l, g] = satPair(p);
  const vv = l.v + x * (g.v - l.v);
  return { t: l.t, v: vv, rho: 1 / vv, h: l.h + x * (g.h - l.h), s: l.s + x * (g.s - l.s), u: l.u + x * (g.u - l.u) };
}

// ── transporteigenschappen ──────────────────────────────────────────────────────────────────────────────────────────
const T_STAR_TR = 647.226, RHO_STAR_TR = 317.763, ETA_STAR = 55.071e-6, P_STAR_TR = 221.15, LAMBDA_STAR = 0.4945;
const NL0 = [1, 6.978267, 2.599096, -0.998254];
const NL = [
  [1.3293046, -0.40452437, 0.2440949, 0.018660751, -0.12961068, 0.044809953],
  [1.7018363, -2.2156845, 1.6511057, -0.76736002, 0.37283344, -0.1120316],
  [5.2246158, -10.124111, 4.9874687, -0.27297694, -0.43083393, 0.13333849],
  [8.7127675, -9.5000611, 4.3786606, -0.91783782, 0, 0],
  [-1.8525999, 0.9340469, 0, 0, 0, 0],
];
function checkTransport(p: number, t: number, name: string): void {
  const T = toK(t);
  if (T < T_MIN - 1e-9 || T > T_MAX2 || !(p > 0) || p > 1000) throw new WaterRangeError(`${name}: buiten 0…800 °C / 0…1000 bar (p = ${p} bar, t = ${t} °C)`);
}
function etaRhoT(rr: number, T: number): number {
  const delta = rr / RHO_STAR_TR, tau = T_STAR_TR / T;
  let s0 = 0;
  for (let k = 0; k < 4; k++) s0 += H0V[k] * tau ** k;
  const psi0 = tau ** -0.5 / s0;
  let s1 = 0;
  for (let k = 0; k < NV.length; k++) s1 += NV[k] * (delta - 1) ** IV[k] * (tau - 1) ** JV[k];
  return ETA_STAR * psi0 * Math.exp(delta * s1);
}
/** dynamische viscositeit [Pa·s] bij (p [bar], t [°C]) – IAPS 1985 zoals Bertsch */
export function eta(p: number, t: number, st?: WaterState): number {
  checkTransport(p, t, 'eta');
  const x = st ?? state(p, t);
  return etaRhoT(x.rho, toK(t));
}
/** warmtegeleidingscoëfficiënt [W/(m·K)] bij (p [bar], t [°C]) – IAPS 1985 met kritische term, zoals Bertsch */
export function lambda(p: number, t: number, st?: WaterState): number {
  checkTransport(p, t, 'lambda');
  const x = st ?? state(p, t);
  const T = toK(t);
  const delta = x.rho / RHO_STAR_TR, tau = T_STAR_TR / T;
  let a0 = 0;
  for (let k = 0; k < 4; k++) a0 += NL0[k] * tau ** k;
  a0 = tau ** -0.5 / a0;
  let a1 = 0;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 6; j++) a1 += NL[i][j] * (tau - 1) ** i * (delta - 1) ** j;
  a1 = Math.exp(delta * a1);
  // (∂p/∂T)_ρ = β/χ [bar/K] en (∂ρ/∂p)_T = ρ·χ [kg/m³/bar], analytisch uit de toestandsvergelijking
  const dpdT = x.beta / x.chi;
  const drhodp = x.rho * x.chi;
  const a2 = (0.0013848 / (etaRhoT(x.rho, T) / ETA_STAR)) * (tau * delta) ** -2 * ((dpdT * T_STAR_TR) / P_STAR_TR) ** 2 *
    ((delta * drhodp * P_STAR_TR) / RHO_STAR_TR) ** 0.4678 * delta ** 0.5 * Math.exp(-18.66 * (1 / tau - 1) ** 2 - (delta - 1) ** 4);
  return LAMBDA_STAR * (a0 * a1 + a2);
}
/** oppervlaktespanning van de kokende vloeistof [N/m] bij t [°C] (IAPWS 1994) */
export function sigma(t: number): number {
  const T = toK(t);
  if (T < T_TRIPLE - 1e-9 || T > T_CRIT) throw new WaterRangeError(`sigma: t buiten 0,01…373,946 °C (${t} °C)`);
  const th = T / T_CRIT;
  return 0.001 * 235.8 * (1 - th) ** 1.256 * (1 - 0.625 * (1 - th));
}

// ── omkeerfuncties ──────────────────────────────────────────────────────────────────────────────────────────────────
/** resultaat van een omkeerfunctie: t [°C] en x (null in het eenfasegebied, 0…1 in het tweefasegebied) */
export interface TX { t: number; x: number | null }

/** monotone wortel van f op [a, b] (Illinois-variant van regula falsi, met bisectie als vangnet) */
function solveMonotone(f: (x: number) => number, a: number, b: number, tol: number): number {
  let fa = f(a), fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (fa * fb > 0) throw new WaterRangeError('omkeerfunctie: waarde buiten het geldigheidsgebied');
  let side = 0;
  for (let it = 0; it < 200; it++) {
    let c = (a * fb - b * fa) / (fb - fa);
    if (!(c > Math.min(a, b) && c < Math.max(a, b))) c = 0.5 * (a + b);
    const fc = f(c);
    if (Math.abs(b - a) < tol || fc === 0) return c;
    if (fc * fb < 0) {
      a = b; fa = fb; b = c; fb = fc; side = 0;
    } else {
      b = c; fb = fc;
      if (side === -1) fa /= 2;
      side = -1;
    }
    if (Math.abs(b - a) < tol) return 0.5 * (a + b);
  }
  return 0.5 * (a + b);
}

/** T(p, y) voor een grootheid y die langs een isobaar monotoon stijgt met T (h of s) */
function invertPT(p: number, y: number, pick: (st: WaterState) => number, name: string): TX {
  const pm = toMPa(p);
  if (!(pm >= P_MIN * 0.999999) || pm > P_MAX) throw new WaterRangeError(`${name}: p buiten 0,00611…1000 bar (${p} bar)`);
  const tMax = pm <= P_MAX5 ? T_MAX5 : T_MAX2;
  const fT = (T: number, liquid?: boolean): number => pick(stateK(pm, T, liquid)) - y;
  if (pm < PC) {
    const Ts = tsatK(pm);
    const [l, g] = satPair(p);
    const yl = pick(l), yg = pick(g);
    if (y >= yl && y <= yg) return { t: Ts - TK, x: (y - yl) / (yg - yl) };
    if (y < yl) return { t: solveMonotone((T) => fT(T, true), T_MIN, Ts, 1e-7) - TK, x: null };
    return { t: solveMonotone((T) => fT(T, false), Ts, tMax, 1e-7) - TK, x: null };
  }
  return { t: solveMonotone((T) => fT(T), T_MIN, tMax, 1e-7) - TK, x: null };
}

/** temperatuur [°C] en dampgehalte bij (p [bar], h [kJ/kg]) (Bertsch: T_h) */
export function tPH(p: number, hh: number): TX {
  return invertPT(p, hh, (st) => st.h, 'tPH');
}
/** temperatuur [°C] en dampgehalte bij (p [bar], s [kJ/(kg·K)]) (Bertsch: T_s) */
export function tPS(p: number, ss: number): TX {
  return invertPT(p, ss, (st) => st.s, 'tPS');
}
/** enthalpie [kJ/kg] bij (p [bar], s) (Bertsch: h_s) */
export function hPS(p: number, ss: number): number {
  const r = tPS(p, ss);
  return r.x === null ? h(p, r.t) : hWet(p, r.x);
}
/** entropie [kJ/(kg·K)] bij (p [bar], h) (Bertsch: s_h) */
export function sPH(p: number, hh: number): number {
  const r = tPH(p, hh);
  return r.x === null ? s(p, r.t) : wet(p, r.x).s;
}
/** volledige toestand bij (p [bar], h [kJ/kg]); in het tweefasegebied de mengwaarden v, ρ, s, u en x */
export function statePH(p: number, hh: number): { t: number; x: number | null; v: number; rho: number; s: number; u: number } {
  const r = tPH(p, hh);
  if (r.x !== null) {
    const m = wet(p, r.x);
    return { t: r.t, x: r.x, v: m.v, rho: m.rho, s: m.s, u: m.u };
  }
  const st = stateK(toMPa(p), toK(r.t), p < P_CRIT_BAR ? r.t < ts(p) : undefined);
  return { t: r.t, x: null, v: st.v, rho: st.rho, s: st.s, u: st.u };
}

// ── processen ───────────────────────────────────────────────────────────────────────────────────────────────────────
/** eindtoestand na isentrope expansie/compressie van (p1, t1) naar p2 (Bertsch: T_isentrop) */
export function tIsentropic(p1: number, t1: number, p2: number): TX {
  return tPS(p2, s(p1, t1));
}
/** idem, vertrekkend van (p1, h1) (Bertsch: T_isentrop_h) */
export function tIsentropicH(p1: number, h1: number, p2: number): TX {
  return tPS(p2, sPH(p1, h1));
}
function processH(p1: number, h1: number, s1: number, p2: number, etaS: number): TX {
  if (etaS < 0 || etaS > 1) throw new WaterRangeError('isentroop rendement moet tussen 0 en 1 liggen');
  if (etaS === 0 && p2 > p1) throw new WaterRangeError('bij compressie moet het rendement > 0 zijn');
  const hs = hPS(p2, s1);
  const h2 = p1 > p2 ? h1 + etaS * (hs - h1) : h1 + (hs - h1) / etaS;
  return tPH(p2, h2);
}
/** eindtoestand na expansie/compressie met isentroop rendement ηs (Bertsch: T_prozess) */
export function tProcess(p1: number, t1: number, p2: number, etaS: number): TX {
  return processH(p1, h(p1, t1), s(p1, t1), p2, etaS);
}
/** idem, vertrekkend van (p1, h1) (Bertsch: T_prozess_h) */
export function tProcessH(p1: number, h1: number, p2: number, etaS: number): TX {
  return processH(p1, h1, sPH(p1, h1), p2, etaS);
}
