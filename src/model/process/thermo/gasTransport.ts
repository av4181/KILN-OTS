/**
 * Transporteigenschappen van rookgas (dynamische viscositeit η, warmtegeleiding λ, Prandtl) voor de
 * warmteoverdrachtsberekeningen van de ketel.
 *
 * Port van de VBA-module "Gassen" uit Worley_Heat_Transfer_Calculation.xlsm:
 *  - η en λ per component als polynoom in t [°C] (gegevens Nederlandse Gasunie / VDI / Perry)
 *  - η van het mengsel volgens Herning-Zipperer:  η = Σ xᵢ·√Mᵢ·ηᵢ / Σ xᵢ·√Mᵢ
 *  - λ van het mengsel volgens Wassiljewa met Mason-Saxena (VDI Da29):  λ = Σ xᵢ·λᵢ / Σⱼ xⱼ·Φᵢⱼ
 * De VBA gebruikte de polynomen tot 1600 °C (η) en 1200 °C (λ) en schakelde daarboven over op een
 * correspondentietoestandsformule; hier worden de polynomen doorgetrokken (afwijking < 3 % tot 1600 °C).
 *
 * Aanvullingen voor de species van thermo.ts die de VBA-polynomen niet had (OTS-schatting, klein aandeel in rookgas):
 * η van HCl en CH4; HF krijgt de waarden van HCl; roet (C) telt niet mee.
 *
 * cp en ρ komen uit thermo.ts (Shomate per species, ideaal gas), zodat warmteoverdracht en energiebalans dezelfde
 * cp gebruiken.
 */
import { MW, NS, SPECIES, cp as cpMol, type Species } from './thermo';

type Poly = readonly [number, number, number, number];

/** η [Pa·s] = a0 + a1·t + a2·t² + a3·t³, t in °C */
const ETA: Record<Species, Poly | null> = {
  O2: [0.0000194, 0.0000000497, -0.0000000000201, 6.02e-15],
  N2: [0.0000165, 0.0000000412, -0.0000000000102, 0],
  CO2: [0.0000137, 0.0000000512, -0.000000000022, 4.6e-15],
  H2O: [0.00000795, 0.0000000442, -0.00000000000594, 0],
  SO2: [0.0000116, 0.0000000464, -0.000000000016, 3.73e-15],
  HCl: [0.0000132, 0.000000046, -0.00000000001, 0], // OTS-schatting
  HF: [0.0000132, 0.000000046, -0.00000000001, 0], // als HCl
  CO: [0.0000168, 0.0000000434, -0.0000000000174, 4.31e-15],
  H2: [0.00000867, 0.0000000176, -0.00000000000252, 0],
  CH4: [0.0000103, 0.000000033, -0.000000000007, 0], // OTS-schatting
  C: null,
};
/** λ [W/(m·K)] = a0 + a1·t + a2·t² + a3·t³, t in °C */
const LAMBDA: Record<Species, Poly | null> = {
  O2: [0.0238, 0.0000772, -0.0000000151, 0],
  N2: [0.0238, 0.0000714, -0.000000021, 0],
  CO2: [0.0147, 0.0000856, -0.0000000165, 0],
  H2O: [0.0159, 0.0000894, 0.0000000277, 0],
  SO2: [0.00866, 0.000052, -0.00000000272, 0],
  HCl: [0.0128, 0.0000476, -0.00000000204, 0],
  HF: [0.0128, 0.0000476, -0.00000000204, 0], // als HCl
  CO: [0.0227, 0.0000725, -0.0000000144, 0],
  H2: [0.163, 0.000491, -0.000000267, 0.000000000125],
  CH4: [0.00312, 0.000133, 0.0000000825, 0],
  C: null,
};
const poly = (a: Poly, t: number): number => a[0] + t * (a[1] + t * (a[2] + t * a[3]));
const T_MIN = -50;
const T_MAX = 1800;
const tClamp = (t: number): number => Math.min(T_MAX, Math.max(T_MIN, t));

/** viscositeit van één component [Pa·s] */
export function etaSpecies(s: Species, tC: number): number {
  const a = ETA[s];
  return a ? poly(a, tClamp(tC)) : 0;
}
/** warmtegeleiding van één component [W/(m·K)] */
export function lambdaSpecies(s: Species, tC: number): number {
  const a = LAMBDA[s];
  return a ? poly(a, tClamp(tC)) : 0;
}

/** samenstelling: molstromen of molfracties in de volgorde van SPECIES (de som hoeft niet 1 te zijn) */
export type Composition = ArrayLike<number>;

/** Transporteigenschappen van een gasmengsel. */
export interface GasProps {
  /** temperatuur [°C] */
  t: number;
  /** dichtheid [kg/m³] bij de opgegeven druk */
  rho: number;
  /** isobare warmtecapaciteit [kJ/(kg·K)] */
  cp: number;
  /** dynamische viscositeit [Pa·s] */
  eta: number;
  /** warmtegeleiding [W/(m·K)] */
  lambda: number;
  /** kinematische viscositeit [m²/s] */
  nu: number;
  /** Prandtl-getal [-] */
  pr: number;
  /** molmassa [kg/kmol] */
  mw: number;
}

const MW_S = SPECIES.map((s) => MW[s]);
const SQRT_MW = MW_S.map(Math.sqrt);
const INCLUDED = SPECIES.map((s) => ETA[s] !== null);

/**
 * Eigenschappen van rookgas met samenstelling n (molstromen of molfracties) bij t [°C] en p [bar].
 * Roet (C) en andere componenten zonder gegevens worden weggelaten en de rest wordt hernormaliseerd.
 */
export function gasProps(n: Composition, tC: number, pBar = 1.01325): GasProps {
  let tot = 0;
  for (let i = 0; i < NS; i++) if (INCLUDED[i] && n[i] > 0) tot += n[i];
  if (!(tot > 0)) throw new RangeError('gasProps: lege samenstelling');
  const x = new Float64Array(NS);
  for (let i = 0; i < NS; i++) x[i] = INCLUDED[i] && n[i] > 0 ? n[i] / tot : 0;

  const eta = new Float64Array(NS);
  const lam = new Float64Array(NS);
  let mw = 0;
  let cpm = 0; // kJ/kmol/K
  let hzNum = 0;
  let hzDen = 0;
  for (let i = 0; i < NS; i++) {
    if (x[i] === 0) continue;
    const s = SPECIES[i];
    eta[i] = etaSpecies(s, tC);
    lam[i] = lambdaSpecies(s, tC);
    mw += x[i] * MW_S[i];
    cpm += x[i] * cpMol(s, tC);
    hzNum += x[i] * SQRT_MW[i] * eta[i];
    hzDen += x[i] * SQRT_MW[i];
  }
  const etaMix = hzNum / hzDen;

  let lamMix = 0;
  for (let i = 0; i < NS; i++) {
    if (x[i] === 0) continue;
    let den = 0;
    for (let j = 0; j < NS; j++) {
      if (x[j] === 0) continue;
      const num = (1 + Math.sqrt(eta[i] / eta[j]) * (MW_S[j] / MW_S[i]) ** 0.25) ** 2;
      den += (x[j] * num) / Math.sqrt(8 + (8 * MW_S[i]) / MW_S[j]);
    }
    lamMix += (x[i] * lam[i]) / den;
  }

  const rho = (pBar * 1e5 * mw) / (8314.462 * (tC + 273.15));
  const cp = cpm / mw;
  return { t: tC, rho, cp, eta: etaMix, lambda: lamMix, nu: etaMix / rho, pr: (cp * 1000 * etaMix) / lamMix, mw };
}

/** hulp: samenstelling uit een object met molfracties, bv. { N2: 0.72, CO2: 0.1, H2O: 0.15, O2: 0.03 } */
export function composition(x: Partial<Record<Species, number>>): Float64Array {
  return Float64Array.from(SPECIES.map((s) => x[s] ?? 0));
}
