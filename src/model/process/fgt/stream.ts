/**
 * Rookgasstroom door de rookgasreiniging (FGT): gasvector (thermo.SPECIES, kmol/s) + sporen + vaste stof + druppels.
 *
 *  - gas:    O2 N2 CO2 H2O SO2 HCl HF (CO H2 CH4 C) – zoals in de kiln en de ketel [kmol/s]
 *  - sporen: SO3 en HBr [kmol/s], Hg0 (metallisch) en Hg2 (geoxideerd, HgCl2/HgBr2) [kg/s], PCDD/F [ng I-TEQ/s],
 *            NO, NO2 en NH3 [kmol/s] (stikstofoxiden uit de verbranding, ammoniakslip van een DeNOx).
 *            Ze zijn te klein om de energie- of molbalans van het gas te beïnvloeden en worden daarom apart gedragen.
 *  - vaste stof [kg/s]: vliegas + reactieproducten + niet-gereageerd sorbens + gekristalliseerde zouten
 *  - druppels [kg/s]: niet-verdampt water (natte bodem van de koeltoren)
 *
 * De voelbare warmte van stof en sporen wordt verwaarloosd (stof ~3 g/Nm³ → < 0,3 % van de gaswarmte).
 *
 * Emissies worden zoals in de FGT-specificatie uitgedrukt in mg/Nm³ droog bij een referentie-O2 (referentie 7 %, EU-richtlijn
 * 2010/75 voor afvalverbranding 11 %), 0 °C / 1,01325 bar. SO3 telt bij SOx mee als SO2.
 */
import { I, MW_VEC, MW, NS, V_MOL_N, hFlow, type Vec } from '../thermo/thermo';

/** atmosferische druk [bar abs] */
export const P_ATM_FGT = 1.01325;
const P_ATM = P_ATM_FGT;

export const TRACES = ['SO3', 'HBr', 'Hg0', 'Hg2', 'PCDD', 'NO', 'NO2', 'NH3'] as const;
export type Trace = (typeof TRACES)[number];
/** eenheid per spoor: kmol/s voor SO3/HBr, kg/s voor Hg, ng I-TEQ/s voor PCDD/F */
export const TRACE_UNIT: Record<Trace, 'kmol' | 'kg' | 'ng'> = { SO3: 'kmol', HBr: 'kmol', Hg0: 'kg', Hg2: 'kg', PCDD: 'ng', NO: 'kmol', NO2: 'kmol', NH3: 'kmol' };
export const MW_TRACE = { SO3: 80.063, HBr: 80.912, NO: 30.006, NO2: 46.006, NH3: 17.031 } as const;

export const SOLIDS = [
  'ash', 'CaOH2', 'CaCl2', 'CaSO3', 'CaSO4', 'CaF2', 'CaBr2',
  'NaHCO3', 'Na2CO3', 'NaCl', 'Na2SO4', 'NaF', 'NaBr', 'salt', 'AC',
] as const;
export type Solid = (typeof SOLIDS)[number];
/** molmassa's [kg/kmol] ('salt' = mengsel uit de wasserspui, als NaCl gerekend; 'AC' = actieve kool) */
export const MW_SOLID: Record<Solid, number> = {
  ash: 100, CaOH2: 74.093, CaCl2: 110.98, CaSO3: 120.14, CaSO4: 136.14, CaF2: 78.075, CaBr2: 199.89,
  NaHCO3: 84.007, Na2CO3: 105.99, NaCl: 58.443, Na2SO4: 142.04, NaF: 41.988, NaBr: 102.89, salt: 58.443, AC: 12.011,
};

export type Traces = Record<Trace, number>;
export type Solids = Record<Solid, number>;

export const zeroTraces = (): Traces => ({ SO3: 0, HBr: 0, Hg0: 0, Hg2: 0, PCDD: 0, NO: 0, NO2: 0, NH3: 0 });
export const zeroSolids = (): Solids => Object.fromEntries(SOLIDS.map((s) => [s, 0])) as Solids;
export const solidsTotal = (s: Solids): number => SOLIDS.reduce((a, k) => a + s[k], 0);

export interface FlueStream {
  /** gas [kmol/s] in de volgorde van thermo.SPECIES */
  n: Vec;
  /** temperatuur [°C] */
  t: number;
  /** druk [bar abs] */
  p: number;
  tr: Traces;
  s: Solids;
  /** niet-verdampte druppels [kg/s] */
  liq: number;
}

export function emptyStream(t = 20, p = P_ATM): FlueStream {
  return { n: new Float64Array(NS), t, p, tr: zeroTraces(), s: zeroSolids(), liq: 0 };
}
export function cloneStream(a: FlueStream): FlueStream {
  return { n: Float64Array.from(a.n), t: a.t, p: a.p, tr: { ...a.tr }, s: { ...a.s }, liq: a.liq };
}

/** totale gasstroom [kmol/s] (zonder roet) */
export function kmol(st: FlueStream): number {
  let s = 0;
  for (let i = 0; i < NS; i++) if (i !== I.C) s += Math.max(0, st.n[i]);
  return s;
}
export const kmolDry = (st: FlueStream): number => kmol(st) - Math.max(0, st.n[I.H2O]);
/** normaal volumestroom nat [Nm³/s] */
export const nm3 = (st: FlueStream): number => kmol(st) * V_MOL_N;
export const nm3Dry = (st: FlueStream): number => kmolDry(st) * V_MOL_N;
/** werkelijk volumestroom [m³/s] bij t en p */
export const am3 = (st: FlueStream): number => (kmol(st) * 8.314462 * (st.t + 273.15)) / (st.p * 100);
/** gasdichtheid [kg/m³] */
export function rhoGas(st: FlueStream): number {
  const nt = kmol(st);
  if (nt <= 0) return 1.2;
  let m = 0;
  for (let i = 0; i < NS; i++) if (i !== I.C) m += Math.max(0, st.n[i]) * MW_VEC[i];
  return ((m / nt) * st.p * 100) / (8.314462 * (st.t + 273.15));
}
/** massastroom gas [kg/s] */
export function kgGas(st: FlueStream): number {
  let m = 0;
  for (let i = 0; i < NS; i++) m += Math.max(0, st.n[i]) * MW_VEC[i];
  return m;
}
/** molfractie H2O nat */
export const xH2O = (st: FlueStream): number => {
  const t = kmol(st);
  return t > 0 ? Math.max(0, st.n[I.H2O]) / t : 0;
};
/** O2 droog [vol-fractie] */
export const o2Dry = (st: FlueStream): number => {
  const d = kmolDry(st);
  return d > 0 ? Math.max(0, st.n[I.O2]) / d : 0;
};

/** voelbare enthalpiestroom van het gas [kW] t.o.v. 25 °C (zonder verdampingswarmte; zie gct.ts) */
export const hGas = (st: FlueStream, t = st.t): number => hFlow(st.n, t);

/** mengen (adiabatisch): b wordt bij a opgeteld; temperatuur uit de enthalpiebalans */
export function mixInto(a: FlueStream, b: FlueStream): FlueStream {
  const h = hFlow(a.n, a.t) + hFlow(b.n, b.t);
  for (let i = 0; i < NS; i++) a.n[i] += b.n[i];
  for (const k of TRACES) a.tr[k] += b.tr[k];
  for (const k of SOLIDS) a.s[k] += b.s[k];
  a.liq += b.liq;
  a.t = solveGasT(a.n, h, a.t);
  return a;
}

/** temperatuur bij voelbare enthalpie H [kW]: Newton op hFlow (snel en monotoon in het FGT-bereik) */
export function solveGasT(n: ArrayLike<number>, H: number, guess = 150): number {
  let t = guess;
  for (let k = 0; k < 30; k++) {
    const f = hFlow(n, t) - H;
    const c = (hFlow(n, t + 0.5) - hFlow(n, t - 0.5)) || 1e-9;
    const dt = f / c;
    t -= Math.max(-200, Math.min(200, dt));
    if (Math.abs(dt) < 1e-6) break;
  }
  return t;
}

// ── emissies ──────────────────────────────────────────────────────────────────────────────────────────────────────

export type EmissionKey = 'HCl' | 'SO2' | 'SOx' | 'HF' | 'HBr' | 'dust' | 'Hg' | 'PCDD' | 'CO' | 'NOx' | 'NH3';

/** omrekenfactor naar referentie-O2: c_ref = c_droog · (21 − O2ref)/(21 − O2droog) */
export function refFactor(st: FlueStream, o2Ref: number): number {
  const o2 = 100 * o2Dry(st);
  return o2 >= 20.5 ? 0 : (21 - 100 * o2Ref) / (21 - o2);
}

/**
 * Concentratie [mg/Nm³ droog bij o2Ref] (PCDD/F in ng I-TEQ/Nm³). SOx = SO2 + SO3 als SO2.
 */
export function emission(st: FlueStream, key: EmissionKey, o2Ref = 0.07): number {
  const v = nm3Dry(st);
  if (v <= 1e-9) return 0;
  const f = refFactor(st, o2Ref);
  const mg = (kgs: number): number => ((kgs * 1e6) / v) * f;
  switch (key) {
    case 'HCl': return mg(st.n[I.HCl] * MW.HCl);
    case 'HF': return mg(st.n[I.HF] * MW.HF);
    case 'SO2': return mg(st.n[I.SO2] * MW.SO2);
    case 'SOx': return mg((st.n[I.SO2] + st.tr.SO3) * MW.SO2);
    case 'HBr': return mg(st.tr.HBr * MW_TRACE.HBr);
    case 'CO': return mg(st.n[I.CO] * MW.CO);
    case 'NOx': return mg((st.tr.NO + st.tr.NO2) * MW_TRACE.NO2); // als NO2 (IED)
    case 'NH3': return mg(st.tr.NH3 * MW_TRACE.NH3);
    case 'dust': return mg(solidsTotal(st.s));
    case 'Hg': return mg(st.tr.Hg0 + st.tr.Hg2);
    case 'PCDD': return (st.tr.PCDD / v) * f;
  }
}

/** inverse: massastroom [kg/s] (PCDD: ng/s) bij een concentratie c [mg/Nm³ droog bij o2Ref] */
export function fromEmission(st: FlueStream, c: number, o2Ref = 0.07): number {
  const f = refFactor(st, o2Ref);
  return f > 0 ? (c * nm3Dry(st)) / f / 1e6 : 0;
}

export const EMISSION_KEYS: EmissionKey[] = ['HCl', 'SO2', 'SOx', 'HF', 'HBr', 'dust', 'Hg', 'PCDD', 'NOx', 'NH3'];
export function emissions(st: FlueStream, o2Ref = 0.07): Record<EmissionKey, number> {
  return Object.fromEntries(EMISSION_KEYS.map((k) => [k, emission(st, k, o2Ref)]).concat([['CO', emission(st, 'CO', o2Ref)]])) as Record<EmissionKey, number>;
}

/** elementbalans (kmol/s of kg/s) voor tests: Cl, S, F, Br in gas, sporen en vaste stof */
export function elements(st: FlueStream): { Cl: number; S: number; F: number; Br: number; Ca: number; Na: number } {
  const s = st.s;
  const k = (x: Solid): number => s[x] / MW_SOLID[x];
  return {
    Cl: st.n[I.HCl] + 2 * k('CaCl2') + k('NaCl') + k('salt'),
    S: st.n[I.SO2] + st.tr.SO3 + k('CaSO3') + k('CaSO4') + k('Na2SO4'),
    F: st.n[I.HF] + 2 * k('CaF2') + k('NaF'),
    Br: st.tr.HBr + 2 * k('CaBr2') + k('NaBr'),
    Ca: k('CaOH2') + k('CaCl2') + k('CaSO3') + k('CaSO4') + k('CaF2') + k('CaBr2'),
    Na: k('NaHCO3') + 2 * k('Na2CO3') + k('NaCl') + 2 * k('Na2SO4') + k('NaF') + k('NaBr') + k('salt'),
  };
}
