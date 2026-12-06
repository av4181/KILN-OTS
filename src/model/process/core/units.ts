/** Eenheden en constanten (SI intern). Bronnen: D-SPICE Valve.pdf, PipeFlow.pdf, Filter.pdf. */
export const G = 9.80665; // m/s²
export const P_ATM = 101325; // Pa
export const BAR = 1e5;
/** Conversie Cv [gpm/√psi] → Av [m²]; Valve.pdf geeft 2.4e-5 (nauwkeurig 2.399817e-5). */
export const C1 = 2.4e-5;
export const GAL_PER_M3 = 264.172052;
export const GPM_PER_M3S = 15850.3231;
export const m3sToGpm = (q: number): number => q * GPM_PER_M3S;
export const gpmToM3s = (q: number): number => q / GPM_PER_M3S;
export const galToM3 = (g: number): number => g / GAL_PER_M3;
export const m3ToGal = (v: number): number => v * GAL_PER_M3;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// ── gas en temperatuur (overgenomen uit het TO-101-model bij het samenvoegen) ──
export const T0 = 273.15; // K
export const R_KJ = 8.314462618; // kJ/kmol/K
/** normaal-m³ per kmol (0 °C, 1,01325 bar) ≈ 22,414 */
export const NM3_PER_KMOL = ((R_KJ * T0) / P_ATM) * 1000;
export const cToK = (c: number): number => c + T0;
export const kToC = (k: number): number => k - T0;
/** psig → Pa abs */
export const psig = (p: number): number => P_ATM + p * 6894.757;
