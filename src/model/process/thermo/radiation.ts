/**
 * Straling in vuurhaarden: overgenomen uit de VBA-bibliotheek van de Seghers-ontwerpsheets
 * (TRADEBE_EFW_HMB_Model_Rev0.xls, module met vlem/emalo/emsic/emslak/kslak/krw/absgas/epsgas/epsstof).
 *
 * Bronnen zoals in de VBA vermeld:
 *  - FDBR-Handbuch Wärme- und Strömungstechnik (mei 1972): gasemissiviteit en -absorptiviteit (pg. 7.1.3-1 e.v.),
 *    vlamemissiviteit (tabel 7.1.2-5), slakken/stofaanslag (tabel 7.1.2-4)
 *  - Incropera & De Witt, Fundamentals of Heat and Mass Transfer (pg. A28/A29): Al2O3- en SiC-steen
 *  - VDI-Wärmeatlas (pg. Kd1 e.v.): stofbeladen rookgas
 *
 * Getoetst tegen de VBA zelf (uitgevoerd in LibreOffice): tests/radiation.test.ts + tests/radiation.vba.json.
 *
 * Verschillen met de VBA, allemaal buiten het geldigheidsgebied (de VBA gaf daar tekst of een fout terug, de simulator
 * moet altijd een getal hebben):
 *  - tabellen worden aan de rand vastgeklemd i.p.v. "Outside table region"
 *  - gas met heel weinig CO2/H2O (p·S onder de FDBR-grens, bv. zuivere lucht bij een koude opstart): ε lineair in p·S
 *    (optisch dun gas) vanaf de waarde op de grens
 *  - krw: bij 350 °C las de VBA kk(12) (bestaat niet) → nu kk(7)
 *  - vlem onder S = 2 m: lineair naar 0 bij S = 0 (OTS-aanvulling)
 *
 * Eenheden: temperaturen in °C, drukken in bar, straallengte S in m. S = 0,85 · 4 · V / A (FDBR, "gleichwertige Schichtdicke").
 */

export const P_ATM_BAR = 1.01325;

/** equivalente straallengte volgens FDBR: S = 0,85 · 4 · V / A  [m] */
export function beamLength(volume: number, area: number): number {
  return area > 0 ? (0.85 * 4 * volume) / area : 0;
}

/** equivalente straallengte van een cilinder (kiln) met diameter D: V/A = D/4 → S = 0,85 · D */
export const beamCylinder = (D: number): number => 0.85 * D;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** lineaire interpolatie in een tabel met gehele index (zoals de VBA: em(Int(x)) + (em(Int(x)+1) − em(Int(x)))·frac) */
function table(em: Record<number, number>, x: number, lo: number, hi: number): number {
  const xc = clamp(x, lo, hi);
  const i = Math.floor(xc);
  if (i >= hi) return em[hi];
  return em[i] + (em[i + 1] - em[i]) * (xc - i);
}

// ── vlam, wanden, slakken ────────────────────────────────────────────────────────

const VLEM: Record<number, number> = { 2: 0.58, 3: 0.68, 4: 0.75, 5: 0.78, 6: 0.8, 7: 0.805, 8: 0.81 };
/** vlamemissiviteit [-] in functie van de equivalente straallengte S [m] van de vuurhaard (FDBR tabel 7.1.2-5) */
export function vlem(S: number): number {
  if (S >= 8) return VLEM[8] + 0.005 * (S - 8);
  if (S >= 2) return table(VLEM, S, 2, 8);
  return VLEM[2] * Math.max(0, S) / 2; // OTS: onder het tabelgebied lineair naar 0
}

const EMALO: Record<number, number> = {
  5: 0.505, 6: 0.47, 7: 0.435, 8: 0.4, 9: 0.365, 10: 0.33, 11: 0.3175, 12: 0.305, 13: 0.2925, 14: 0.28, 15: 0.305, 16: 0.33,
};
/** emissiviteit van Al2O3-steen of -beton [-], wandtemperatuur T [°C] (Incropera A28). Let op: invoer in °C, niet in K. */
export function emalo(T: number): number {
  const tau = (T + 273.15) / 100;
  if (tau >= 16) return EMALO[16] + 0.025 * (tau - 16);
  return table(EMALO, tau, 5, 16);
}

/** emissiviteit van SiC-steen [-], T [°C] (Incropera A29): 0,87 tot 1000 K, dan lineair (0,85 bij 1500 K) */
export function emsic(T: number): number {
  const tk = clamp(T + 273.15, 500, 2000);
  return tk <= 1000 ? 0.87 : 0.87 + ((0.85 - 0.87) * (tk - 1000)) / (1500 - 1000);
}

const EMSLAK: Record<number, number> = { 2: 0.94, 3: 0.87, 4: 0.82, 5: 0.77, 6: 0.74, 7: 0.73, 8: 0.72, 9: 0.71, 10: 0.7, 11: 0.7, 12: 0.7 };
/** emissiviteit van slakken of stofaanslag [-], T [°C] (FDBR tabel 7.1.2-4) */
export function emslak(T: number): number {
  return table(EMSLAK, T / 100, 2, 12);
}

/** geleidbaarheid van slakaanbakkingen [W/mK] (Didier Comprit 115, quasi onafhankelijk van T) */
export function kslak(_T: number): number {
  return 0.7;
}

const KRW: Record<number, number> = { 1: 0.038, 2: 0.045, 3: 0.055, 4: 0.066, 5: 0.079, 6: 0.095, 7: 0.113 };
/** geleidbaarheid van rotswol [W/mK], T [°C], tabel 50–350 °C */
export function krw(T: number): number {
  return table(KRW, T / 50, 1, 7);
}

/** soort wandoppervlak voor de straling: tabel of vaste waarde */
export type Surface = 'slag' | 'alumina' | 'sic' | number;
export function surfaceEmissivity(s: Surface, T: number): number {
  if (typeof s === 'number') return s;
  return s === 'slag' ? emslak(T) : s === 'alumina' ? emalo(T) : emsic(T);
}

// ── gasstraling (FDBR) ──────────────────────────────────────────────────────────

const BB = [
  [9.251678, -12.36747, 4.651082, -0.895778, 0.0675751],
  [-0.8223788, -2.185974, -0.6456738, 0.6616497, -0.1284776],
  [-0.07554106, 1.094427, 0.551318, -0.6138884, 0.1322147],
  [-0.1085291, 0.01166288, -0.4130704, 0.2840023, -0.0550267],
];
const AA = [
  [2.098241, -3.795075, 0.6781069, -0.0511078],
  [-0.2773659, 4.498492, -0.7764357, 0.0603041],
  [-0.8322904, -4.270969, 0.8167222, -0.06376593],
  [0.09007335, 0.9808888, -0.1995687, 0.008693815],
];
/** geldigheidsgrenzen p·S [bar·m] van de correlaties */
const PS_MIN_CO2 = 0.3e-3;
const PS_MIN_H2O = 1.5e-3;

/** ε* = tk⁻⁴ · exp( Σ_i c[0][i]·tk^−i + Σ_j x^j · Σ_i c[j][i]·tk^i ),  x = (p·S)^−0,125 */
function epsStar(c: number[][], pS: number, tk: number): number {
  const x = pS ** -0.125;
  let h = 0;
  for (let j = 1; j < 4; j++) {
    let s = 0;
    let tp = 1;
    for (let i = 0; i < c[j].length; i++) {
      s += c[j][i] * tp;
      tp *= tk;
    }
    h += x ** j * s;
  }
  let tp = 1;
  for (let i = 0; i < c[0].length; i++) {
    h += c[0][i] / tp;
    tp *= tk;
  }
  return Math.exp(h) / tk ** 4;
}
const fCO2 = (pS: number, p: number): number => Math.exp((0.222 / Math.sqrt(pS + 0.035)) * (1 / Math.log(2.8) - 1 / Math.log(p + 1.8)));
const fH2O = (pS: number, ph2o: number, p: number): number =>
  Math.exp(0.842036 * Math.cbrt(0.23 / (0.23 + pS)) * (1 / 0.75 - 2 / (0.5 + ph2o + p)));

/** bijdrage van één gas: buiten de p·S-grens lineair (optisch dun) */
function single(pS: number, psMin: number, f: (pS: number) => number): number {
  if (!(pS > 0)) return 0;
  return pS >= psMin ? f(pS) : (f(psMin) * pS) / psMin;
}
/** correctie voor overlapping van de CO2- en H2O-banden */
const overlap = (tK: number): number => (tK > 1200 ? 1 : tK / 1200);
const tClamp = (t: number): number => clamp(t, 0, 2500);

/**
 * Emissiviteit van een CO2/H2O-mengsel [-] (FDBR 7.1.3).
 * @param pco2 partieeldruk CO2 [bar]  @param ph2o partieeldruk H2O [bar]  @param tgas [°C]  @param S straallengte [m]  @param p totaaldruk [bar]
 */
export function epsgas(pco2: number, ph2o: number, tgas: number, S: number, p = P_ATM_BAR): number {
  const tg = tClamp(tgas);
  const tk = (tg + 273.15) / 1000;
  const eC = single(pco2 * S, PS_MIN_CO2, (ps) => epsStar(BB, ps, tk) * fCO2(ps, p));
  const eW = single(ph2o * S, PS_MIN_H2O, (ps) => epsStar(AA, ps, tk) * fH2O(ps, ph2o, p));
  return clamp(eC + eW - eC * eW * overlap(tg + 273.15), 0, 0.99);
}

/**
 * Absorptiviteit van het gas [-] voor straling van een wand op twand (FDBR 7.1.3): emissiviteit bij de wandtemperatuur en
 * p·S·Tw/Tg, maal (Tg/Tw)^0,65 (CO2) of ^0,45 (H2O).
 */
export function absgas(pco2: number, ph2o: number, tgas: number, twand: number, S: number, p = P_ATM_BAR): number {
  const tg = tClamp(tgas);
  const tw = tClamp(twand);
  const r = (tw + 273.15) / (tg + 273.15);
  const tk = (tw + 273.15) / 1000;
  const aC = single(pco2 * r * S, PS_MIN_CO2, (ps) => epsStar(BB, ps, tk) * (1 / r) ** 0.65 * fCO2(pco2 * S, p));
  const aW = single(ph2o * r * S, PS_MIN_H2O, (ps) => epsStar(AA, ps, tk) * (1 / r) ** 0.45 * fH2O(ph2o * S, ph2o, p));
  return clamp(aC + aW - aC * aW * overlap(tw + 273.15), 0, 0.99);
}

/**
 * Emissiviteit van stofbeladen rookgas [-] (VDI Kd, vereenvoudigd, Qabs = 0,257 zoals bij roosterverbranding).
 * @param Bp stofbelading [kg/m³ werkelijk]  @param S [m]  @param dp gemiddelde deeltjesgrootte [m]  @param rhop deeltjesdichtheid [kg/m³]
 * Geldig voor Bp·S ≤ 0,05 kg/m²; de VBA weigerde ε > 0,4.
 */
export function epsstof(Bp: number, S: number, dp: number, rhop: number): number {
  if (!(Bp > 0) || !(dp > 0)) return 0;
  const k = 0.257 * dp ** (-1 / 3);
  return 1 - Math.exp(((-k * 3) / (2 * rhop)) * dp ** (-2 / 3) * Bp * S);
}

// ── gebruik in de zones van het model ─────────────────────────────────────────

/** stof in het rookgas (OTS-aanname per zone) */
export interface DustCfg {
  /** stofbelading [kg/Nm³] */
  loadNm3: number;
  /** gemiddelde deeltjesgrootte [m] */
  dp: number;
  /** deeltjesdichtheid [kg/m³] */
  rho: number;
}
export const NO_DUST: DustCfg = { loadNm3: 0, dp: 50e-6, rho: 2500 };

/** grijze roetstraling: ε = 1 − exp(−k·x_roet·S), k per m en per molfractie (OTS-aanname, zoals voorheen) */
export const K_SOOT = 60;

/**
 * Stralingseigenschappen van een gasvolume met CO2/H2O, roet, stof en (deels) lichtgevende vlam.
 * Combinatie van onafhankelijke "grijze" bijdragen: 1 − ε = (1 − ε_gas)(1 − ε_roet)(1 − ε_stof);
 * in het vlamgedeelte φ geldt de FDBR-vlamemissiviteit (lichtgevende vlam: grijs, α = ε).
 */
export interface GasRad {
  /** molfracties en totaaldruk */
  xCO2: number;
  xH2O: number;
  xSoot: number;
  pBar: number;
  /** straallengte [m] */
  S: number;
  /** stofbelading [kg/Nm³] en deeltjes */
  dust: DustCfg;
  /** vlamfractie van het volume [0..1] */
  flame: number;
}

function grey(r: GasRad, tg: number): number {
  const eS = r.xSoot > 0 ? 1 - Math.exp(-K_SOOT * r.xSoot * r.S) : 0;
  const bp = (r.dust.loadNm3 * 273.15) / (tClamp(tg) + 273.15);
  const eD = Math.min(0.4, epsstof(bp, r.S, r.dust.dp, r.dust.rho));
  return 1 - (1 - eS) * (1 - eD);
}

/** emissiviteit van het gasvolume bij tg [°C] */
export function emissivity(r: GasRad, tg: number): number {
  const eg = epsgas(r.xCO2 * r.pBar, r.xH2O * r.pBar, tg, r.S, r.pBar);
  const e = 1 - (1 - eg) * (1 - grey(r, tg));
  return r.flame > 0 ? e + (Math.max(e, vlem(r.S)) - e) * r.flame : e;
}

/** absorptiviteit van het gasvolume (tg) voor straling van een oppervlak op ts [°C] */
export function absorptivity(r: GasRad, tg: number, ts: number): number {
  const ag = absgas(r.xCO2 * r.pBar, r.xH2O * r.pBar, tg, ts, r.S, r.pBar);
  const a = 1 - (1 - ag) * (1 - grey(r, tg));
  return r.flame > 0 ? a + (Math.max(a, vlem(r.S)) - a) * r.flame : a;
}

const SIGMA_KW = 5.670374e-11; // kW/m²/K⁴
const K4 = (t: number): number => (t + 273.15) ** 4;

/**
 * Netto stralingsstroom gas → oppervlak [kW/m²] (FDBR/Hottel): q = σ·(ε_s + 1)/2 · (ε_g(Tg)·Tg⁴ − α_g(Tg,Ts)·Ts⁴).
 * De factor (ε_s + 1)/2 is de gebruikelijke benadering voor een grijze wand in een gesloten ruimte.
 */
export function gasToSurface(r: GasRad, tg: number, ts: number, epsSurface: number): number {
  return SIGMA_KW * ((epsSurface + 1) / 2) * (emissivity(r, tg) * K4(tg) - absorptivity(r, tg, ts) * K4(ts));
}
