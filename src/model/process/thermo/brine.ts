/**
 * Zoutoplossingen (wasvloeistof, pekel): dichtheid van gemengde Na/Ca-zouten en de dampdruk boven NaCl-pekel.
 *
 * Bron: Solvay-blad "Bloc évaporation NaOH idéale" (VBA-functies `densité` en `psat_saumure`).
 *
 *  dichtheid   additiviteit van schijnbare molaire volumes φ_i(t, I) (Masson/Redlich-vorm):
 *                ρ = (1000 + Σ m_i·M_i) / (1000/ρ_w + Σ m_i·φ_i)       [g/cm³; m_i mol/kg water]
 *              geldig 10…80 °C en ionsterkte < 6 mol/kg (NaOH alleen tot 400 g/kg en 100 °C), nauwkeurigheid ~0,001.
 *              Bruikbaar voor de sump van de scrubber (NaCl, Na2SO4 – Na2SO3 rekenen we als Na2SO4 –, Na2CO3, NaOH).
 *  dampdruk    pekel (memo DCRT-PRENG UE 46): p = (1 − x)·(1 + 0,580385·x − 1,657258·x²)·ps(t), 0…100 °C, x ≤ 0,25 kg/kg.
 *
 * Eenheden: concentraties g/kg oplossing · t °C · ρ kg/m³ · p bar abs.
 */
import * as W from './water';

export interface SaltLoad {
  NaCl?: number;
  Na2SO4?: number;
  NaOH?: number;
  Na2CO3?: number;
  CaCl2?: number;
}
const MW = { NaCl: 58.44, Na2SO4: 142.03, NaOH: 40, Na2CO3: 105.99, CaCl2: 110.986 } as const;
/** ladingsfactor voor de ionsterkte: ½·Σ ν_i z_i² per mol zout */
const IZ = { NaCl: 1, Na2SO4: 3, NaOH: 1, Na2CO3: 3, CaCl2: 3 } as const;

/** waterdichtheid van het Solvay-blad [g/cm³] */
function rhoWater(t: number): number {
  if (t < 10) return (99983.9 + 6.83155 * t - 0.906488 * t ** 2 + 0.0077381 * t ** 3 + 0.0000595238 * t ** 4) * 1e-5;
  if (t > 100) return 1e-5 * (136462 - 1175.94 * t + 13.5709 * t ** 2 - 0.0732643 * t ** 3 + 0.000145238 * t ** 4);
  return 1e-5 * (100000 + 3.61943 * t - 0.699768 * t ** 2 + 0.00348039 * t ** 3 - 0.0000100806 * t ** 4);
}

/** schijnbaar molair volume [cm³/mol] per zout bij t [°C] en ionsterkte I [mol/kg] */
function phiV(salt: keyof typeof MW, t: number, I: number): number {
  const sI = Math.sqrt(I);
  switch (salt) {
    case 'NaCl':
      return (-15.7693 / t + 15.0535 + 0.1079 * t - 0.0008947 * t ** 2 + 6.504e-7 * t ** 3) + (6.4258 / t + 1.9664 - 0.01079 * t - 7.663e-6 * t ** 2 + 1.062e-6 * t ** 3) * sI;
    case 'Na2SO4':
      return (11.3755 - 0.20278 * t + 0.001923 * t ** 2) * sI + (-1.92153 + 0.621549 * t - 0.00559 * t ** 2);
    case 'NaOH':
      return (-11.077 + 0.19861 * t - 0.0016767 * t ** 2) + (6.4796 - 0.0831 * t + 0.0007077 * t ** 2) * sI + (-0.3617 + 0.01009 * t - 0.000085 * t ** 2) * I;
    case 'Na2CO3':
      return (-16.3903 + 0.516987 * t - 0.004353 * t ** 2 + 1.286e-6 * t ** 3) + (9.968834 - 0.14561 * t + 0.00090686 * t ** 2 + 3.3476e-6 * t ** 3) * sI;
    case 'CaCl2':
      return (14.76079 + 0.1976 * t - 0.0020833 * t ** 2) + (3.83392 - 0.032774 * t + 0.000396 * t ** 2) * sI;
  }
}

/** dichtheid van een zoutoplossing [kg/m³]; c in g zout per kg oplossing */
export function rhoBrine(t: number, c: SaltLoad): number {
  const keys = Object.keys(MW) as (keyof typeof MW)[];
  const water = 1000 - keys.reduce((a, k) => a + (c[k] ?? 0), 0); // g water per kg oplossing
  if (water <= 0) return NaN;
  const tt = Math.max(1, t); // φ_NaCl heeft een 1/t-term
  let I = 0, num = 1000, den = 1000 / rhoWater(t);
  const m: Partial<Record<keyof typeof MW, number>> = {};
  for (const k of keys) {
    const mk = (((c[k] ?? 0) / MW[k]) * 1000) / water;
    m[k] = mk;
    I += IZ[k] * mk;
  }
  for (const k of keys) {
    const mk = m[k] ?? 0;
    if (mk <= 0) continue;
    num += mk * MW[k];
    den += mk * phiV(k, tt, I);
  }
  return (num / den) * 1000;
}

/** wateractiviteit boven NaCl-pekel, x = kg NaCl/kg oplossing (≤ 0,26) */
export const awNaCl = (x: number): number => (1 - x) * (1 + 0.580385406 * x - 1.657257984 * x * x);
/** dampdruk boven NaCl-pekel [bar] */
export const psNaCl = (t: number, x: number): number => awNaCl(Math.min(0.27, Math.max(0, x))) * W.ps(Math.min(370, Math.max(0.01, t)));
