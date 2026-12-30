/**
 * Waterchemie van de wasvloeistof (polishing scrubber + verzadigingsquench): ideale oplossing (geen activiteits-
 * coëfficiënten; bij de referentie-zoutgehaltes ≤ 5 % een aanvaardbare OTS-benadering).
 *
 * Totalen [mol/kg water]: Na (NaOH, NaHSO3), Cl, Br, F, S(IV) (SO2 + HSO3⁻ + SO3²⁻), S(VI) (HSO4⁻ + SO4²⁻),
 * C (CO2(aq) + HCO3⁻ + CO3²⁻).
 *
 *  pH uit de ladingsbalans (Brent op log[H⁺], core/roots):
 *    Na + H = Cl + Br + F⁻ + HSO3⁻ + 2 SO3²⁻ + HSO4⁻ + 2 SO4²⁻ + HCO3⁻ + 2 CO3²⁻ + OH⁻
 *  evenwichtsconstanten met temperatuurafhankelijkheid (van 't Hoff vanaf 25 °C; Kw volgens Harned-Owen):
 *    H2SO3  pKa1 1,86 (ΔH −17,8 kJ/mol), pKa2 7,17 (−3,7)   HSO4⁻ pKa 1,99 (−22,6)   HF pKa 3,17 (−13,3)
 *    H2CO3* pKa1 6,35 (+9,2), pKa2 10,33 (+14,8)
 *  Henry [mol/(kg·bar)]: SO2 1,23 · e^(3100·(1/T − 1/298)), CO2 0,034 · e^(2400·(1/T − 1/298))
 *  Geleidbaarheid: Σ λ°·c met een eenvoudige correctie voor ionsterkte en +2 %/K.
 *  Redoxpotentiaal (OTS-kalibratie, te toetsen aan inbedrijfstellingsdata): daalt met de S(IV)-concentratie
 *  (bisulfiet) en met de pH.
 */
import { brent } from '../../core/roots';
export interface Liquor {
  Na: number;
  Cl: number;
  Br: number;
  F: number;
  S4: number;
  S6: number;
  C: number;
}

export const zeroLiquor = (): Liquor => ({ Na: 0, Cl: 0, Br: 0, F: 0, S4: 0, S6: 0, C: 0 });

const R = 8.314462;
const LN10 = Math.LN10;
const pK = (pK25: number, dH: number, T: number): number => pK25 + (dH * 1000) / (R * LN10) * (1 / T - 1 / 298.15);
/** pKw (Harned-Owen) */
export const pKw = (T: number): number => 4470.99 / T - 6.0875 + 0.01706 * T;

export interface Speciation {
  pH: number;
  h: number;
  oh: number;
  so2aq: number;
  hso3: number;
  so3: number;
  hso4: number;
  so4: number;
  co2aq: number;
  hco3: number;
  co3: number;
  fm: number;
  /** ionsterkte [mol/kg] */
  I: number;
  /** geleidbaarheid [mS/cm] */
  kappa: number;
  /** redoxpotentiaal [mV] */
  orp: number;
  /** evenwichtsdruk SO2 en CO2 boven de vloeistof [bar] */
  pSO2: number;
  pCO2: number;
}

export function constants(tC: number): { Ka1S: number; Ka2S: number; KaHSO4: number; KaF: number; K1C: number; K2C: number; Kw: number; HSO2: number; HCO2: number } {
  const T = tC + 273.15;
  return {
    Ka1S: 10 ** -pK(1.86, -17.8, T),
    Ka2S: 10 ** -pK(7.17, -3.7, T),
    KaHSO4: 10 ** -pK(1.99, -22.6, T),
    KaF: 10 ** -pK(3.17, -13.3, T),
    K1C: 10 ** -pK(6.35, 9.2, T),
    K2C: 10 ** -pK(10.33, 14.8, T),
    Kw: 10 ** -pKw(T),
    HSO2: 1.23 * Math.exp(3100 * (1 / T - 1 / 298.15)),
    HCO2: 0.034 * Math.exp(2400 * (1 / T - 1 / 298.15)),
  };
}

/** ladingsoverschot (kationen − anionen) bij [H⁺] = h */
function chargeBalance(l: Liquor, h: number, k: ReturnType<typeof constants>): number {
  const dS = h * h + k.Ka1S * h + k.Ka1S * k.Ka2S;
  const dC = h * h + k.K1C * h + k.K1C * k.K2C;
  const anions =
    l.Cl + l.Br +
    (l.F * k.KaF) / (h + k.KaF) +
    (l.S4 * (k.Ka1S * h + 2 * k.Ka1S * k.Ka2S)) / dS +
    (l.S6 * (h + 2 * k.KaHSO4)) / (h + k.KaHSO4) +
    (l.C * (k.K1C * h + 2 * k.K1C * k.K2C)) / dC +
    k.Kw / h;
  return l.Na + h - anions;
}

export interface OrpCfg {
  /** mV bij pH 7 en S(IV) = 1 mmol/kg */
  e0: number;
  /** mV per pH-eenheid en per decade S(IV) */
  perPH: number;
  perDecade: number;
}
export const DEFAULT_ORP: OrpCfg = { e0: 150, perPH: 40, perDecade: 60 };

// limiting molar conductivities [S·cm²/mol] bij 25 °C (per mol ion)
const LAMBDA = { H: 349.8, OH: 198.6, Na: 50.1, Cl: 76.3, Br: 78.1, F: 55.4, HSO3: 50, SO3: 144, HSO4: 52, SO4: 160, HCO3: 44.5, CO3: 138.6 };

export function speciate(l: Liquor, tC: number, orp: OrpCfg = DEFAULT_ORP): Speciation {
  const k = constants(tC);
  // ladingsbalans op log10 h in [−15, 1] (Brent, core/roots); buiten het bereik: het dichtste eindpunt
  const h = 10 ** brent((x) => chargeBalance(l, 10 ** x, k), -15, 1, { xtol: 1e-12, name: 'fgt.pH' }).x;
  const dS = h * h + k.Ka1S * h + k.Ka1S * k.Ka2S;
  const dC = h * h + k.K1C * h + k.K1C * k.K2C;
  const so2aq = (l.S4 * h * h) / dS;
  const hso3 = (l.S4 * k.Ka1S * h) / dS;
  const so3 = (l.S4 * k.Ka1S * k.Ka2S) / dS;
  const hso4 = (l.S6 * h) / (h + k.KaHSO4);
  const so4 = (l.S6 * k.KaHSO4) / (h + k.KaHSO4);
  const co2aq = (l.C * h * h) / dC;
  const hco3 = (l.C * k.K1C * h) / dC;
  const co3 = (l.C * k.K1C * k.K2C) / dC;
  const fm = (l.F * k.KaF) / (h + k.KaF);
  const oh = k.Kw / h;
  const I = 0.5 * (h + oh + l.Na + l.Cl + l.Br + fm + hso3 + 4 * so3 + hso4 + 4 * so4 + hco3 + 4 * co3);
  const sum =
    LAMBDA.H * h + LAMBDA.OH * oh + LAMBDA.Na * l.Na + LAMBDA.Cl * l.Cl + LAMBDA.Br * l.Br + LAMBDA.F * fm +
    LAMBDA.HSO3 * hso3 + LAMBDA.SO3 * so3 + LAMBDA.HSO4 * hso4 + LAMBDA.SO4 * so4 + LAMBDA.HCO3 * hco3 + LAMBDA.CO3 * co3;
  // S/cm = Σλ·c[mol/cm³]; mS/cm = Σλ·c[mol/L] (λ in S·cm²/mol, c in mol/L → ×1e-3 S/cm = mS/cm)
  const kappa = (sum * (1 + 0.02 * (tC - 25))) / (1 + 0.7 * Math.sqrt(I));
  const pH = -Math.log10(h);
  const orpMv = orp.e0 + orp.perPH * (7 - pH) - orp.perDecade * Math.log10(Math.max(l.S4, 1e-7) / 1e-3);
  return { pH, h, oh, so2aq, hso3, so3, hso4, so4, co2aq, hco3, co3, fm, I, kappa, orp: orpMv, pSO2: so2aq / k.HSO2, pCO2: co2aq / k.HCO2 };
}

/** totaal opgeloste zouten [kg/kg water] als ze uitkristalliseren (Na-zouten; overmaat zuur als HCl apart) */
export function dissolvedSalts(l: Liquor): { salt: number; hcl: number } {
  // kg per kg water
  const anionEq = l.Cl + l.Br + l.F + 2 * (l.S4 + l.S6);
  const na = l.Na;
  const used = Math.min(na, anionEq);
  const f = anionEq > 0 ? used / anionEq : 0;
  let m = f * (l.Cl * 58.443 + l.Br * 102.89 + l.F * 41.988 + (l.S4 + l.S6) * 142.04);
  const naLeft = Math.max(0, na - anionEq);
  m += (naLeft / 2) * 105.99; // Na2CO3 / NaOH-overmaat
  const hcl = Math.max(0, anionEq - na); // overmaat zuur (mol/kg) → komt als HCl vrij in de koeltoren
  return { salt: m / 1000, hcl };
}
