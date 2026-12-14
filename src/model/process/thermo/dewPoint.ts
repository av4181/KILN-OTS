/**
 * Dauwpunten van rookgas: water, zwavelzuur (H2SO4 uit SO3) en zoutzuur (HCl).
 *
 * Belangrijk aan de koude kant van de ketel (economiser, luchtvoorwarmer, schouw): onder het zuurdauwpunt
 * condenseert zuur op de buiswand → corrosie. De relevante temperatuur is de wandtemperatuur aan de rookgaszijde
 * (bij een economiser ≈ voedingswatertemperatuur), niet de gastemperatuur.
 *
 * Zwavelzuur – bron: Sulfur-DewPt_2_2_1_Master.xlsm (blad Calculation, rijen 120–169); zes correlaties naast elkaar:
 *   Verhoff & Banchero (standaard, ook de waarde die de sheet als resultaat toont)
 *       1000/T = 2,276 − 0,02943·ln pH2O − 0,0858·ln pSO3 + 0,0062·ln pH2O·ln pSO3      T in K, p in mmHg
 *   Haase & Borgmann   t = 255 + 27,6·log pH2O + 18,7·log pSO3                            t in °C, p in atm
 *   Müller             t = 203,25 + 27,6·log pH2O + 10,83·log pSO3 + 1,06·(log pSO3 + 8)^2,19   (atm; SO3 > 0,01 ppm)
 *   ZareNezhad         t = 150 + 11,664·ln pSO3 + 8,1328·ln pH2O − 0,383226·ln pSO3·ln pH2O      (mmHg)
 *   Ohtsuka            t = 20·log(SO3 [vol-%]) + 2·H2O [vol-%] + 184
 *   Martin             tabel in °F per pH2O = 20…120 mmHg, lineair geïnterpoleerd
 *   Ontwerpmarge volgens de sheet ("Per 94_NT_027"): +5 °C.
 * Zoutzuur – niet in de sheet; literatuur: Y.H. Kiang, "Predicting dewpoints of acid gases", Chem. Eng. 88 (1981):
 *       1000/T = 3,7368 − 0,1591·ln pH2O − 0,0326·ln pHCl + 0,00269·ln pH2O·ln pHCl       T in K, p in mmHg
 *   (geldig ongeveer pH2O 2…760 mmHg, pHCl 10⁻⁴…10 mmHg). Te verifiëren tegen een eigen bron als die er is.
 * Water: verzadigingstemperatuur bij de partieeldruk van H2O (IAPWS-IF97, water.ts). De sheet gebruikte
 *   t[°F] = 198,6 + 31,3·ln(kg H2O/kg droog gas) (afwijking < 1 °F bij 15 % H2O).
 *
 * SO3 is geen species in thermo.ts: het volgt uit SO2 met een omzettingsgraad (in de sheet 5 % voor een gasturbine;
 * in verbrandingsovens typisch 1…5 %, hoger bij katalytische oppervlakken en V2O5-houdende as). De omzetting is een
 * parameter van de verbruiker (ketel, schouw), niet van deze module.
 *
 * Wat in de sheet staat maar hier bewust ontbreekt: de verbrandingsrekening van de gasturbine en de naverbrander, de
 * SO2→SO3-omzetting in de CO- en SCR-katalysator en de reductie van SO3 door ammoniumbisulfaat (NH4HSO4) bij
 * NH3-slip. Dat zijn procesketens, geen stofeigenschappen; de ammoniumbisulfaatvorming kan later bij de SCR/SNCR komen.
 *
 * Eenheden: drukken in bar (totaal en partieel), temperaturen in °C, concentraties als molfractie of ppmv.
 */
import { I, type Species } from './thermo';
import * as W from './water';

const ATM = 1.01325; // bar
const MMHG = ATM / 760; // bar per mmHg
const fToC = (f: number): number => (f - 32) / 1.8;

export type SulfuricMethod = 'verhoffBanchero' | 'haaseBorgmann' | 'muller' | 'zareNezhad' | 'ohtsuka' | 'martin';

/** ontwerpmarge boven het zuurdauwpunt [K] (sheet: +5 °C / +9 °F) */
export const ACID_DEW_MARGIN = 5;

// ── water ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** waterdauwpunt [°C] bij partieeldruk pH2O [bar] (onder het tripelpunt: 0,01 °C, rijp i.p.v. dauw) */
export function waterDewPoint(pH2O: number): number {
  if (!(pH2O > W.P_TRIPLE_BAR)) return W.T_TRIPLE - 273.15;
  return W.ts(Math.min(pH2O, W.P_CRIT_BAR - 1e-6));
}

// ── zwavelzuur ───────────────────────────────────────────────────────────────────────────────────────────────────────

const MARTIN: [number, number, number][] = [
  // pH2O [mmHg], a, b:  t[°F] = a + b·ln(SO3 [ppm])
  [20, 177.06, 14.37],
  [40, 200.64, 12.26],
  [60, 219.86, 10.87],
  [80, 230.76, 10.64],
  [100, 238.05, 9.96],
  [120, 241.64, 9.63],
];

/**
 * Zwavelzuurdauwpunt [°C] bij partieeldrukken pH2O en pSO3 [bar]. Geeft null als er geen SO3 is (geen zuurdauwpunt).
 * pSO3 is de partieeldruk van SO3 + H2SO4-damp samen.
 */
export function sulfuricDewPoint(pH2O: number, pSO3: number, method: SulfuricMethod = 'verhoffBanchero'): number | null {
  if (!(pSO3 > 0) || !(pH2O > 0)) return null;
  const wAtm = pH2O / ATM;
  const sAtm = pSO3 / ATM;
  const wMm = pH2O / MMHG;
  const sMm = pSO3 / MMHG;
  switch (method) {
    case 'verhoffBanchero':
      return 1e5 / (227.6 - 2.943 * Math.log(wMm) - 8.58 * Math.log(sMm) + 0.62 * Math.log(wMm) * Math.log(sMm)) - 273;
    case 'haaseBorgmann':
      return 255 + 27.6 * Math.log10(wAtm) + 18.7 * Math.log10(sAtm);
    case 'muller':
      if (sAtm < 1e-8) return null; // "for SO3 concentrations less than 0.01 ppm, the equation bombs"
      return 203.25 + 27.6 * Math.log10(wAtm) + 10.83 * Math.log10(sAtm) + 1.06 * Math.abs(Math.log10(sAtm) + 8) ** 2.19;
    case 'zareNezhad':
      return 150 + 11.664 * Math.log(sMm) + 8.1328 * Math.log(wMm) - 0.383226 * Math.log(sMm) * Math.log(wMm);
    case 'ohtsuka':
      return 20 * Math.log10(sAtm * 100) + 2 * wAtm * 100 + 184;
    case 'martin': {
      const ppm = sAtm * 1e6;
      const x = Math.min(120, Math.max(20, wMm));
      let k = MARTIN.findIndex((r) => r[0] > x) - 1;
      if (k < 0) k = MARTIN.length - 2;
      const [x1, a1, b1] = MARTIN[k];
      const [x2, a2, b2] = MARTIN[k + 1];
      const y1 = a1 + b1 * Math.log(ppm);
      const y2 = a2 + b2 * Math.log(ppm);
      return fToC(y1 + ((y2 - y1) * (x - x1)) / (x2 - x1));
    }
  }
}

// ── zoutzuur ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** HCl-dauwpunt [°C] bij partieeldrukken pH2O en pHCl [bar] (Kiang 1981); null zonder HCl */
export function hydrochloricDewPoint(pH2O: number, pHCl: number): number | null {
  if (!(pHCl > 0) || !(pH2O > 0)) return null;
  const w = Math.log(pH2O / MMHG);
  const h = Math.log(pHCl / MMHG);
  return 1000 / (3.7368 - 0.1591 * w - 0.0326 * h + 0.00269 * w * h) - 273.15;
}

// ── alles samen voor een rookgasvector ────────────────────────────────────────────────────────────────────────────────

export interface DewPointOptions {
  /** fractie van SO2 die als SO3 aanwezig is [0…1]; standaard 0,02 */
  so3FromSO2?: number;
  /** of rechtstreeks de SO3-molfractie (gaat voor so3FromSO2) */
  xSO3?: number;
  method?: SulfuricMethod;
}

export interface DewPoints {
  /** waterdauwpunt [°C] */
  water: number;
  /** zwavelzuurdauwpunt [°C] of null zonder SO3 */
  sulfuric: number | null;
  /** zoutzuurdauwpunt [°C] of null zonder HCl */
  hydrochloric: number | null;
  /** hoogste van de drie: de minimale wandtemperatuur (zonder marge) */
  governing: number;
  /** welk dauwpunt bepalend is */
  by: 'water' | 'H2SO4' | 'HCl';
  /** concentraties [ppmv, nat] */
  ppm: { H2O: number; SO2: number; SO3: number; HCl: number };
}

const frac = (n: ArrayLike<number>, s: Species, tot: number): number => (tot > 0 ? Math.max(0, n[I[s]]) / tot : 0);

/**
 * Dauwpunten van een rookgas met samenstelling n (molstromen of molfracties in de volgorde van thermo.SPECIES) bij
 * totaaldruk pBar. Roet (C) telt niet mee in de noemer.
 */
export function dewPoints(n: ArrayLike<number>, pBar = ATM, o: DewPointOptions = {}): DewPoints {
  let tot = 0;
  for (let i = 0; i < n.length; i++) if (i !== I.C && n[i] > 0) tot += n[i];
  const xH2O = frac(n, 'H2O', tot);
  const xSO2 = frac(n, 'SO2', tot);
  const xHCl = frac(n, 'HCl', tot);
  const xSO3 = o.xSO3 ?? xSO2 * (o.so3FromSO2 ?? 0.02);
  const water = waterDewPoint(xH2O * pBar);
  const sulfuric = sulfuricDewPoint(xH2O * pBar, xSO3 * pBar, o.method);
  const hydrochloric = hydrochloricDewPoint(xH2O * pBar, xHCl * pBar);
  let governing = water;
  let by: DewPoints['by'] = 'water';
  if (sulfuric !== null && sulfuric > governing) {
    governing = sulfuric;
    by = 'H2SO4';
  }
  if (hydrochloric !== null && hydrochloric > governing) {
    governing = hydrochloric;
    by = 'HCl';
  }
  return { water, sulfuric, hydrochloric, governing, by, ppm: { H2O: xH2O * 1e6, SO2: xSO2 * 1e6, SO3: xSO3 * 1e6, HCl: xHCl * 1e6 } };
}

/** marge van een wandtemperatuur t.o.v. het bepalende dauwpunt inclusief ontwerpmarge [K] (negatief = corrosiegevaar) */
export const dewMargin = (tWall: number, d: Pick<DewPoints, 'governing'>, margin = ACID_DEW_MARGIN): number => tWall - (d.governing + margin);
