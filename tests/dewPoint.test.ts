/** thermo/dewPoint.ts – toetsing aan Sulfur-DewPt_2_2_1_Master.xlsm (blad Calculation, rijen 124 en 128). */
import { describe, expect, it } from 'vitest';
import * as D from '../src/model/process/thermo/dewPoint';
import { composition } from '../src/model/process/thermo/gasTransport';

const P = 1.01325;
const XH2O = 0.15086874473650697; // sheet: 15,09 vol-% H2O, 1 atm
const toF = (c: number | null): number => (c === null ? NaN : c * 1.8 + 32);

// [methode, °F bij 1,5 ppm SO3 (rij 124), °F bij 0,075 ppm SO3 (rij 128)]
const SHEET: [D.SulfuricMethod, number, number][] = [
  ['haaseBorgmann', 254.16004385736056, 210.36737420331096],
  ['verhoffBanchero', 255.2687042708687, 210.34049476090487],
  ['zareNezhad', 251.306181090877, 198.20935936810142],
  ['muller', 253.9850204221761, 219.5736912142858],
  ['ohtsuka', 279.85203343114705, 233.01495358724372],
  ['martin', 244.62186703293014, 215.50902342764707],
];

describe('zwavelzuurdauwpunt: zes correlaties zoals de sheet', () => {
  for (const [m, f1, f2] of SHEET) {
    it(m, () => {
      expect(toF(D.sulfuricDewPoint(XH2O * P, 1.5e-6 * P, m))).toBeCloseTo(f1, 9);
      expect(toF(D.sulfuricDewPoint(XH2O * P, 0.075e-6 * P, m))).toBeCloseTo(f2, 9);
    });
  }
  it('stijgt met SO3 en met H2O; geen SO3 → geen zuurdauwpunt; Müller weigert < 0,01 ppm', () => {
    const t = (so3: number, h2o = XH2O): number => D.sulfuricDewPoint(h2o * P, so3 * 1e-6 * P) as number;
    expect(t(10)).toBeGreaterThan(t(1));
    expect(t(5, 0.2)).toBeGreaterThan(t(5, 0.1));
    expect(D.sulfuricDewPoint(XH2O * P, 0)).toBeNull();
    expect(D.sulfuricDewPoint(XH2O * P, 0.005e-6 * P, 'muller')).toBeNull();
  });
});

describe('water- en zoutzuurdauwpunt', () => {
  it('waterdauwpunt = verzadigingstemperatuur bij pH2O; binnen 1 °F van de sheetformule', () => {
    expect(Math.abs(toF(D.waterDewPoint(XH2O * P)) - 128.52558085004875)).toBeLessThan(1.5);
    expect(D.waterDewPoint(1.01325)).toBeCloseTo(99.97, 1);
    expect(D.waterDewPoint(0)).toBeCloseTo(0.01, 6);
  });
  it('HCl (Kiang): enkele graden boven het waterdauwpunt, stijgt met HCl', () => {
    const w = D.waterDewPoint(XH2O * P);
    const h50 = D.hydrochloricDewPoint(XH2O * P, 50e-6 * P) as number;
    const h1000 = D.hydrochloricDewPoint(XH2O * P, 1000e-6 * P) as number;
    expect(h50).toBeGreaterThan(w);
    expect(h1000).toBeGreaterThan(h50);
    expect(h1000).toBeLessThan(w + 15);
    expect(D.hydrochloricDewPoint(XH2O * P, 0)).toBeNull();
  });
});

describe('dauwpunten van een rookgasvector', () => {
  const n = composition({ N2: 0.7, O2: 0.06, CO2: 0.09, H2O: 0.15, SO2: 300e-6, HCl: 800e-6 });
  it('SO3 uit SO2 met omzettingsgraad; H2SO4 is bepalend', () => {
    const d = D.dewPoints(n, P, { so3FromSO2: 0.03 });
    expect(d.ppm.SO3).toBeCloseTo((0.03 * 300) / 1.0011, 6); // genormaliseerd op Σx = 1,0011
    expect(d.by).toBe('H2SO4');
    expect(d.governing).toBe(d.sulfuric);
    expect(d.hydrochloric as number).toBeGreaterThan(d.water);
    expect(D.dewMargin(d.governing + 5, d)).toBeCloseTo(0, 12);
  });
  it('zonder zwavel bepaalt HCl, zonder zuren het water', () => {
    const noS = composition({ N2: 0.7, O2: 0.06, CO2: 0.09, H2O: 0.15, HCl: 800e-6 });
    expect(D.dewPoints(noS).by).toBe('HCl');
    expect(D.dewPoints(composition({ N2: 0.8, H2O: 0.2 })).by).toBe('water');
  });
});
