/**
 * Brandstoffen met door de gebruiker instelbare samenstelling: vast afval, vloeibaar afval / slib en gasvormige brandstoffen.
 *
 * Twee manieren om een samenstelling op te geven (zoals in de EFW-sheet, zie LEIDDRAAD_SEGHERS_SHEETS):
 *  1. basis 'ultimate'  : elementaire analyse "as received" (massa-%): C, H, O, N, S, Cl, F, H2O, as  → LHV berekend
 *     (Channiwala-Parikh). Wijkt die sterk af van de gekende waarde → `hhvOverride` invullen (HHV as received, MJ/kg).
 *  2. basis 'components': moleculaire componenten (vloeistof: massa-%, gas: mol-%), bv. C7H8 35 %, H2O 10 %.
 *     LHV per component uit de stoffendatabank (Combus/WOTAN) of anders Channiwala-Parikh op de formule.
 *  3. Geen samenstelling gekend → `compositionFromLHV()` ("copy composition"): kiest een samenstelling tussen een
 *     cellulose-achtige en een kunststof-achtige referentie (DAF) zodat de LHV klopt bij het opgegeven vocht en as.
 *
 * Voor het kiln-model wordt elke brandstof (per kg as received) opgesplitst in:
 *   water  ·  as  ·  vaste koolstof (char, alleen vaste stoffen)  ·  vluchtige pool (rest van C, H, O, N, S, Cl, F).
 * De vluchtige pool wordt bij vrijzetting omgezet in gelumpte species (CO, CH4, H2, roet C, H2O, HCl, HF, SO2, N2) volgens
 * vaste regels; het verschil tussen de LHV van de pool en de LHV van die species komt vrij als `qPyro` (energiebalans sluit).
 */
import { ATOMIC, lookupLhv, molarMass, parseFormula } from './formula';
import { H_FG_WATER, I, LHV_SPECIES, MW, SPECIES, V_MOL_N, airVec, massFlow, vec, type Species, type Vec } from './thermo';

export type Phase = 'solid' | 'liquid' | 'gas';
export const ELEMENTS = ['C', 'H', 'O', 'N', 'S', 'Cl', 'F'] as const;
export type Element = (typeof ELEMENTS)[number];

/** Elementaire analyse as received [massa-%] – som = 100 */
export interface Ultimate {
  C: number;
  H: number;
  O: number;
  N: number;
  S: number;
  Cl: number;
  F: number;
  H2O: number;
  ash: number;
}
export interface Component {
  formula: string; // bv. 'C7H8', 'CH2Cl2', 'H2O', 'CH4'
  pct: number; // vloeistof: massa-%, gas: mol-%
  name?: string;
}
export interface FuelSpec {
  id: string;
  name: string;
  phase: Phase;
  basis: 'ultimate' | 'components';
  ultimate?: Ultimate;
  components?: Component[];
  /** extra as (massa-%) bij basis 'components' (vloeistoffen met zouten/vaste stof) */
  ashPct?: number;
  /** HHV as received [MJ/kg] die de berekening overschrijft (leeg = berekend) */
  hhvOverride?: number | null;
  /** vaste koolstof / char-opbrengst [massa-% as received] – alleen vaste stoffen */
  fixedCarbon?: number;
  /** vaste stof: stortgewicht kg/m³; vloeistof: dichtheid kg/m³ */
  density?: number;
  /** smelttemperatuur van de as [°C] – slakvorming boven deze temperatuur */
  ashFusionT?: number;
  /** devolatilisatiekinetiek: k = A·exp(−E/RT) [1/s], E in kJ/mol */
  pyro?: { A: number; E: number };
  /** aanvoertemperatuur [°C] */
  T?: number;
}

export interface ResolvedFuel {
  spec: FuelSpec;
  /** massafracties as received (som 1) */
  w: Record<Element | 'H2O' | 'ash', number>;
  hhv: number; // kJ/kg as received
  lhv: number; // kJ/kg as received (gebruikt)
  lhvCalc: number; // kJ/kg zonder override
  /** kmol O2 per kg brandstof (stoichiometrisch) */
  o2Stoich: number;
  airStoichKg: number; // kg droge lucht / kg
  airStoichNm3: number; // Nm³ droge lucht / kg
  /** char (vaste C) kg/kg, vluchtige pool kg/kg */
  charC: number;
  vol: number;
  /** gelumpte producten van 1 kg vluchtige pool [kmol/kg] en de bijhorende vrijzettingswarmte [kJ/kg pool] */
  volProducts: Vec;
  qPyro: number;
  /** volledige verbrandingsproducten van 1 kg brandstof (water als damp) [kmol/kg]; O2 negatief = verbruik */
  burnProducts: Vec;
  /** gas: molmassa [kg/kmol], LHV [kJ/Nm³], stoich. lucht [Nm³/Nm³] */
  mw: number;
  lhvNm3: number;
  airStoichNm3PerNm3: number;
  density: number;
  ashFusionT: number;
  pyro: { A: number; E: number };
  T: number;
  warnings: string[];
}

const C_CHAR_LHV = (LHV_SPECIES.C ?? 393510) / 12.011; // kJ/kg C → CO2
const HFG_KG = H_FG_WATER / MW.H2O; // 2442 kJ/kg

/** Channiwala & Parikh (2002): HHV [MJ/kg, droge basis] uit massa-% droog. Geldig voor vaste, vloeibare en gasvormige brandstoffen. */
export function hhvChanniwala(d: { C: number; H: number; O: number; N: number; S: number; ash: number }): number {
  return 0.3491 * d.C + 1.1783 * d.H + 0.1005 * d.S - 0.1034 * d.O - 0.0151 * d.N - 0.0211 * d.ash;
}

function emptyW(): Record<Element | 'H2O' | 'ash', number> {
  return { C: 0, H: 0, O: 0, N: 0, S: 0, Cl: 0, F: 0, H2O: 0, ash: 0 };
}

/** LHV [kJ/kg as received] uit een elementaire samenstelling (fracties) – water in vloeibare vorm. */
function lhvFromW(w: Record<Element | 'H2O' | 'ash', number>, hhvArMJ?: number | null): { hhv: number; lhv: number } {
  const dry = 1 - w.H2O;
  let hhvAr: number;
  if (hhvArMJ != null && hhvArMJ > 0) hhvAr = hhvArMJ * 1000;
  else if (dry <= 1e-9) hhvAr = 0;
  else {
    const p = (k: Element | 'ash'): number => (100 * w[k]) / dry;
    hhvAr = hhvChanniwala({ C: p('C'), H: p('H'), O: p('O') + p('Cl') * 0 + p('F') * 0, N: p('N'), S: p('S'), ash: p('ash') }) * 1000 * dry;
  }
  const lhv = hhvAr - HFG_KG * (w.H2O + (w.H * MW.H2O) / (2 * ATOMIC.H));
  return { hhv: hhvAr, lhv };
}

/** stoichiometrische O2 [kmol/kg] (Cl en F binden H als HCl/HF) */
function o2Of(w: Record<Element | 'H2O' | 'ash', number>): number {
  const hFree = w.H / ATOMIC.H - w.Cl / ATOMIC.Cl - w.F / ATOMIC.F;
  return w.C / ATOMIC.C + hFree / 4 + w.S / ATOMIC.S - w.O / (2 * ATOMIC.O);
}

/**
 * Gelumpte vluchtige producten [kmol] van een elementaire massa-verzameling m [kg]:
 *   1) Cl → HCl, F → HF (nemen H)   2) S → SO2 (neemt O2 uit het gas: negatieve O2)   3) N → N2
 *   4) O → CO (met C), rest O → H2O (met H), rest O → O2   5) rest C → CH4 (met H/4), rest C → roet/teer 'C'   6) rest H → H2
 */
export function lumpElements(m: Partial<Record<Element, number>>): Vec {
  const v = vec();
  let c = (m.C ?? 0) / ATOMIC.C;
  let h = (m.H ?? 0) / ATOMIC.H;
  let o = (m.O ?? 0) / ATOMIC.O;
  const n = (m.N ?? 0) / ATOMIC.N;
  const s = (m.S ?? 0) / ATOMIC.S;
  const cl = (m.Cl ?? 0) / ATOMIC.Cl;
  const f = (m.F ?? 0) / ATOMIC.F;
  v[I.HCl] = cl;
  v[I.HF] = f;
  h -= cl + f; // kan negatief worden bij extreem H-arme stoffen (CCl4): het tekort wordt uit de H2-pool "geleend"
  v[I.SO2] = s;
  v[I.O2] -= s;
  v[I.N2] = n / 2;
  const co = Math.min(c, o);
  v[I.CO] = co;
  c -= co;
  o -= co;
  if (o > 0) {
    const h2o = Math.min(o, Math.max(0, h) / 2);
    v[I.H2O] += h2o;
    o -= h2o;
    h -= 2 * h2o;
    if (o > 0) v[I.O2] += o / 2;
  }
  const ch4 = Math.min(c, Math.max(0, h) / 4);
  v[I.CH4] = ch4;
  c -= ch4;
  h -= 4 * ch4;
  v[I.C] = c;
  v[I.H2] = h / 2; // negatief = H-tekort (Cl-rijke stoffen) → wordt gecompenseerd via qPyro
  return v;
}

function lhvOfVec(v: ArrayLike<number>): number {
  let q = 0;
  for (const s of ['CO', 'H2', 'CH4', 'C'] as Species[]) q += v[I[s]] * (LHV_SPECIES[s] ?? 0);
  q -= Math.min(0, v[I.O2]) * 0; // O2-verbruik door S zit in de pool-LHV
  return q;
}

const GAS_DIRECT: Species[] = ['CH4', 'CO', 'H2', 'CO2', 'N2', 'O2', 'H2O', 'SO2', 'HCl', 'HF'];

export const DEFAULT_PYRO = {
  cellulosic: { A: 1.3e8, E: 140 }, // Chan et al. (1985), pine wood – Lombardi et al. 2013, tabel 2
  plastic: { A: 1e15, E: 240 }, // PE-pyrolyse
  fast: { A: 1e3, E: 50 }, // solvent-gedrenkte verpakking / vaten (snelle vrijzetting)
  liquid: { A: 5e3, E: 55 }, // druppels op het bed (slechte verneveling)
};

export function resolveFuel(spec: FuelSpec): ResolvedFuel {
  const warnings: string[] = [];
  const w = emptyW();
  let directGas = vec(); // kmol/kg: species die rechtstreeks overgenomen worden
  let lhvComp = 0; // kJ/kg uit componenten
  let mwGas = 0;
  const poolMass: Partial<Record<Element, number>> = {}; // kg/kg niet-direct component-elementen

  if (spec.basis === 'ultimate') {
    const u = spec.ultimate;
    if (!u) throw new Error(`${spec.id}: ultimate-analyse ontbreekt`);
    const keys = [...ELEMENTS, 'H2O', 'ash'] as const;
    for (const k of keys) {
      const val = (u as unknown as Record<string, number>)[k];
      if (!(val >= 0)) throw new Error(`${spec.id}: ${k} moet ≥ 0 zijn`);
    }
    const sum = keys.reduce((s, k) => s + (u as unknown as Record<string, number>)[k], 0);
    if (Math.abs(sum - 100) > 0.5) warnings.push(`som = ${sum.toFixed(2)} % → genormaliseerd naar 100 %`);
    for (const k of keys) w[k] = (u as unknown as Record<string, number>)[k] / sum;
  } else {
    const comps = spec.components ?? [];
    if (!comps.length) throw new Error(`${spec.id}: geen componenten`);
    const sum = comps.reduce((s, c) => s + c.pct, 0);
    if (comps.some((c) => !(c.pct >= 0))) throw new Error(`${spec.id}: negatief percentage`);
    const ashFrac = spec.phase === 'gas' ? 0 : Math.max(0, spec.ashPct ?? 0) / 100;
    if (Math.abs(sum + ashFrac * 100 - 100) > 0.5) warnings.push(`som = ${(sum + ashFrac * 100).toFixed(2)} % → genormaliseerd`);
    // massafracties per component
    const parsed = comps.map((c) => {
      const atoms = parseFormula(c.formula);
      const mw = molarMass(atoms);
      return { c, atoms, mw };
    });
    let massFr: number[];
    if (spec.phase === 'gas') {
      const mt = parsed.reduce((s, p) => s + p.c.pct * p.mw, 0);
      massFr = parsed.map((p) => (p.c.pct * p.mw) / mt);
      mwGas = mt / sum;
    } else {
      const scale = (1 - ashFrac) / sum;
      massFr = parsed.map((p) => p.c.pct * scale);
    }
    w.ash = ashFrac / (spec.phase === 'gas' ? 1 : 1);
    parsed.forEach((p, k) => {
      const mf = massFr[k];
      const isWater = p.c.formula.trim() === 'H2O';
      // elementen
      for (const [el, n] of Object.entries(p.atoms)) {
        if (!(ELEMENTS as readonly string[]).includes(el)) {
          // Na, Al … → as
          w.ash += (mf * ATOMIC[el] * n) / p.mw;
          continue;
        }
        if (isWater && spec.phase !== 'gas') continue;
        w[el as Element] += (mf * ATOMIC[el] * n) / p.mw;
      }
      if (isWater && spec.phase !== 'gas') {
        w.H2O += mf;
        return;
      }
      // LHV
      const key = p.c.formula.trim() as Species;
      let lhvC: number | null = (SPECIES as readonly string[]).includes(key) ? (LHV_SPECIES[key] ?? 0) / MW[key] : lookupLhv(p.c.formula);
      if (lhvC === null) {
        const a = p.atoms;
        const mass = (el: string): number => (100 * ATOMIC[el] * (a[el] ?? 0)) / p.mw;
        const hhv = hhvChanniwala({ C: mass('C'), H: mass('H'), O: mass('O'), N: mass('N'), S: mass('S'), ash: 0 }) * 1000;
        lhvC = hhv - (HFG_KG * mass('H') * MW.H2O) / (2 * ATOMIC.H * 100);
        warnings.push(`${p.c.formula}: LHV niet in databank → Channiwala-Parikh (${(lhvC / 1000).toFixed(1)} MJ/kg)`);
      }
      lhvComp += mf * lhvC;
      // decompositie: gas-species direct, rest via elementregels
      if (spec.phase === 'gas' && (GAS_DIRECT as string[]).includes(key)) directGas[I[key]] += mf / MW[key];
      else for (const [el, n] of Object.entries(p.atoms)) if ((ELEMENTS as readonly string[]).includes(el)) poolMass[el as Element] = (poolMass[el as Element] ?? 0) + (mf * ATOMIC[el] * n) / p.mw;
    });
    if (spec.phase !== 'gas') lhvComp -= HFG_KG * w.H2O;
  }

  const fromW = lhvFromW(w, spec.hhvOverride);
  let lhvCalc = spec.basis === 'components' ? lhvComp : fromW.lhv;
  let hhv = spec.basis === 'components' ? lhvComp + HFG_KG * (w.H2O + (w.H * MW.H2O) / (2 * ATOMIC.H)) : fromW.hhv;
  let lhv = lhvCalc;
  if (spec.hhvOverride != null && spec.hhvOverride > 0) {
    hhv = spec.hhvOverride * 1000;
    lhv = hhv - HFG_KG * (w.H2O + (w.H * MW.H2O) / (2 * ATOMIC.H));
    if (spec.basis === 'ultimate') lhvCalc = lhvFromW(w).lhv;
  }

  const o2 = o2Of(w);
  const airKmol = o2 / 0.2095;
  const air = airVec(1, 0);
  const airMW = massFlow(air);

  // char / vluchtige pool
  const charC = spec.phase === 'solid' ? Math.min(w.C, Math.max(0, spec.fixedCarbon ?? 0) / 100) : 0;
  const vol = Math.max(0, 1 - w.H2O - w.ash - charC);
  // energie van de vluchtige pool (kJ per kg brandstof): LHV + latente warmte water − char
  const eOrg = lhv + HFG_KG * w.H2O;
  const eVol = eOrg - charC * C_CHAR_LHV;
  // producten van de pool per kg brandstof
  let prod: Vec;
  if (spec.basis === 'components') {
    prod = lumpElements(poolMass);
    for (let i = 0; i < prod.length; i++) prod[i] += directGas[i];
    if (spec.phase === 'gas') prod[I.H2O] += 0; // water in gas zit al in directGas
  } else {
    const m: Partial<Record<Element, number>> = {};
    for (const el of ELEMENTS) m[el] = w[el];
    m.C = w.C - charC;
    prod = lumpElements(m);
  }
  const qPool = eVol - lhvOfVec(prod); // kJ per kg brandstof
  const volProducts = vec();
  let qPyro = 0;
  if (vol > 1e-9) {
    for (let i = 0; i < prod.length; i++) volProducts[i] = prod[i] / vol;
    qPyro = qPool / vol;
  }

  // volledige verbranding (per kg brandstof)
  const burn = vec();
  burn[I.CO2] = w.C / ATOMIC.C;
  const hFree = w.H / ATOMIC.H - w.Cl / ATOMIC.Cl - w.F / ATOMIC.F;
  burn[I.H2O] = hFree / 2 + w.H2O / MW.H2O;
  burn[I.SO2] = w.S / ATOMIC.S;
  burn[I.HCl] = w.Cl / ATOMIC.Cl;
  burn[I.HF] = w.F / ATOMIC.F;
  burn[I.N2] = w.N / (2 * ATOMIC.N);
  burn[I.O2] = -o2;
  if (spec.phase === 'gas' && spec.basis === 'components') {
    // inerte gassen (N2, CO2, H2O) zitten al in de elementen; O2 in het brandstofgas verlaagt de behoefte (zit in o2Of)
  }

  const isGas = spec.phase === 'gas';
  const mw = isGas ? mwGas || 18 : 0;
  const lhvNm3 = isGas ? (lhv * mw) / V_MOL_N : 0;
  const airNm3PerNm3 = isGas ? (airKmol * mw) : 0; // kmol lucht per kmol gas = Nm³/Nm³

  if (spec.phase === 'solid' && charC < (spec.fixedCarbon ?? 0) / 100 - 1e-9) warnings.push('fixedCarbon > C: begrensd tot C');
  if (lhv < 0) warnings.push('LHV < 0: autotherme verbranding niet mogelijk (bijstook nodig)');
  if (spec.hhvOverride && Math.abs(lhv - lhvCalc) / Math.max(1, Math.abs(lhvCalc)) > 0.15)
    warnings.push(`HHV-override wijkt ${(((lhv - lhvCalc) / Math.abs(lhvCalc)) * 100).toFixed(0)} % af van de berekende LHV – samenstelling nakijken`);

  return {
    spec,
    w,
    hhv,
    lhv,
    lhvCalc,
    o2Stoich: o2,
    airStoichKg: airKmol * airMW,
    airStoichNm3: airKmol * V_MOL_N,
    charC,
    vol,
    volProducts,
    qPyro,
    burnProducts: burn,
    mw,
    lhvNm3,
    airStoichNm3PerNm3: airNm3PerNm3,
    density: spec.density ?? (spec.phase === 'solid' ? 400 : spec.phase === 'liquid' ? 1000 : isGas ? 0 : 0),
    ashFusionT: spec.ashFusionT ?? 1150,
    pyro: spec.pyro ?? (spec.phase === 'solid' ? DEFAULT_PYRO.cellulosic : DEFAULT_PYRO.liquid),
    T: spec.T ?? 20,
    warnings,
  };
}

// ── "copy composition": samenstelling uit LHV ────────────────────────────────────
/** referentie-DAF-samenstellingen (massa-% droog en asvrij) */
export const DAF_CELLULOSIC = { C: 50.5, H: 6.2, O: 42.3, N: 0.6, S: 0.1, Cl: 0.3, F: 0 };
export const DAF_PLASTIC = { C: 83.0, H: 12.5, O: 2.0, N: 0.3, S: 0.2, Cl: 2.0, F: 0 };

/**
 * Samenstelling (as received) die bij het opgegeven vocht [%] en as [%] de gevraagde LHV [MJ/kg] oplevert. De DAF-samenstelling
 * wordt lineair gemengd tussen cellulose-achtig (x = 0) en kunststof-achtig (x = 1). Is de LHV ook met x = 0/1 niet haalbaar,
 * dan wordt het asgehalte aangepast (melding in `note`).
 */
export function compositionFromLHV(lhvMJ: number, moisturePct: number, ashPct: number): { ultimate: Ultimate; blend: number; note?: string } {
  const W = moisturePct / 100;
  let A = ashPct / 100;
  const build = (x: number, a: number): Ultimate => {
    const comb = Math.max(0, 1 - W - a);
    const d = (k: keyof typeof DAF_CELLULOSIC): number => ((1 - x) * DAF_CELLULOSIC[k] + x * DAF_PLASTIC[k]) * comb;
    return { C: d('C'), H: d('H'), O: d('O'), N: d('N'), S: d('S'), Cl: d('Cl'), F: d('F'), H2O: W * 100, ash: a * 100 };
  };
  const lhvOf = (u: Ultimate): number => resolveFuel({ id: '_', name: '_', phase: 'solid', basis: 'ultimate', ultimate: u }).lhv / 1000;
  let note: string | undefined;
  const lo = lhvOf(build(0, A));
  const hi = lhvOf(build(1, A));
  let x: number;
  if (lhvMJ < lo) {
    x = 0;
    // meer as tot de LHV klopt
    let a0 = A;
    let a1 = 1 - W;
    for (let i = 0; i < 60; i++) {
      const m = (a0 + a1) / 2;
      if (lhvOf(build(0, m)) > lhvMJ) a0 = m;
      else a1 = m;
    }
    note = `asgehalte aangepast van ${ashPct} % naar ${(a0 * 100).toFixed(1)} %`;
    A = a0;
  } else if (lhvMJ > hi) {
    x = 1;
    let a0 = 0;
    let a1 = A;
    for (let i = 0; i < 60; i++) {
      const m = (a0 + a1) / 2;
      if (lhvOf(build(1, m)) > lhvMJ) a0 = m;
      else a1 = m;
    }
    A = a0;
    note = lhvOf(build(1, A)) < lhvMJ - 0.05 ? 'LHV niet haalbaar bij dit vochtgehalte (max. kunststof-DAF)' : `asgehalte aangepast naar ${(A * 100).toFixed(1)} %`;
  } else {
    let a0 = 0;
    let a1 = 1;
    for (let i = 0; i < 60; i++) {
      const m = (a0 + a1) / 2;
      if (lhvOf(build(m, A)) < lhvMJ) a0 = m;
      else a1 = m;
    }
    x = (a0 + a1) / 2;
  }
  const u = build(x, A);
  const r = (v: number): number => Math.round(v * 1000) / 1000;
  return { ultimate: { C: r(u.C), H: r(u.H), O: r(u.O), N: r(u.N), S: r(u.S), Cl: r(u.Cl), F: r(u.F), H2O: r(u.H2O), ash: r(u.ash) }, blend: x, note };
}

// ── bibliotheek ─────────────────────────────────────────────────────────────────
/** Standaardbrandstoffen. Alle waarden zijn OTS-aannames tenzij anders vermeld; de gebruiker past ze aan via FuelLibrary.set/update. */
export function defaultFuels(): FuelSpec[] {
  const paper = compositionFromLHV(14.35, 37, 9); // Blue Paper: 14,35 MJ/kg @ 37 % vocht (Operator Training, dia 5)
  return [
    {
      id: 'SW1',
      name: 'Gevaarlijk vast afval (mix)',
      phase: 'solid',
      basis: 'ultimate',
      ultimate: { C: 34, H: 4.6, O: 13, N: 0.8, S: 0.6, Cl: 2.5, F: 0.1, H2O: 20, ash: 24.4 },
      fixedCarbon: 5,
      density: 450,
      ashFusionT: 1150,
      pyro: DEFAULT_PYRO.cellulosic,
    },
    {
      id: 'SW2',
      name: 'Papierrejet (Blue Paper, uit LHV)',
      phase: 'solid',
      basis: 'ultimate',
      ultimate: paper.ultimate,
      fixedCarbon: 6,
      density: 180,
      ashFusionT: 1180,
      pyro: DEFAULT_PYRO.cellulosic,
    },
    {
      id: 'SW3',
      name: 'Verontreinigde grond / verpakking',
      phase: 'solid',
      basis: 'ultimate',
      ultimate: { C: 10, H: 1.2, O: 5, N: 0.2, S: 0.3, Cl: 0.5, F: 0, H2O: 15, ash: 67.8 },
      fixedCarbon: 1,
      density: 1300,
      ashFusionT: 1250,
      pyro: DEFAULT_PYRO.cellulosic,
    },
    {
      id: 'PKG',
      name: 'Vat met solventresidu (pakket)',
      phase: 'solid',
      basis: 'ultimate',
      ultimate: { C: 58, H: 8, O: 8, N: 0.5, S: 0.5, Cl: 3, F: 0, H2O: 4, ash: 18 },
      fixedCarbon: 2,
      density: 600,
      ashFusionT: 1400,
      pyro: DEFAULT_PYRO.fast,
    },
    {
      // Struga: medisch afval via de bakkenliften C-01003/C-01004 (OTS-aanname: kunststof + textiel + vocht, PVC-chloor)
      id: 'MED',
      name: 'Medisch afval (bakken EN 840)',
      phase: 'solid',
      basis: 'ultimate',
      ultimate: { C: 42, H: 6, O: 18, N: 0.6, S: 0.2, Cl: 1.5, F: 0, H2O: 22, ash: 9.7 },
      fixedCarbon: 4,
      density: 220,
      ashFusionT: 1150,
      pyro: DEFAULT_PYRO.fast,
    },
    {
      id: 'LHC',
      name: 'Hoogcalorisch vloeibaar afval (solventen)',
      phase: 'liquid',
      basis: 'components',
      components: [
        { formula: 'C7H8', pct: 35, name: 'tolueen' },
        { formula: 'C8H10', pct: 20, name: 'xyleen' },
        { formula: 'C3H6O', pct: 15, name: 'aceton' },
        { formula: 'CH4O', pct: 10, name: 'methanol' },
        { formula: 'CH2Cl2', pct: 5, name: 'dichloormethaan' },
        { formula: 'H2O', pct: 14, name: 'water' },
      ],
      ashPct: 1,
      density: 900,
      pyro: DEFAULT_PYRO.liquid,
    },
    {
      id: 'LLC',
      name: 'Laagcalorisch vloeibaar afval (waterig)',
      phase: 'liquid',
      basis: 'components',
      components: [
        { formula: 'H2O', pct: 80, name: 'water' },
        { formula: 'CH4O', pct: 8, name: 'methanol' },
        { formula: 'C2H6O', pct: 5, name: 'ethanol' },
        { formula: 'C2H4O2', pct: 5, name: 'azijnzuur' },
      ],
      ashPct: 2,
      density: 1010,
      pyro: DEFAULT_PYRO.liquid,
    },
    {
      id: 'LHX',
      name: 'Hoogcalorisch vloeibaar afval, gehalogeneerd (HCV halogen, Struga P&ID 0005/0006)',
      phase: 'liquid',
      basis: 'components',
      components: [
        { formula: 'C7H8', pct: 30, name: 'tolueen' },
        { formula: 'C2HCl3', pct: 20, name: 'trichloorethyleen' },
        { formula: 'CH2Cl2', pct: 15, name: 'dichloormethaan' },
        { formula: 'C3H6O', pct: 15, name: 'aceton' },
        { formula: 'C2Cl4', pct: 10, name: 'perchloorethyleen' },
        { formula: 'H2O', pct: 10, name: 'water' },
      ],
      ashPct: 0.5,
      density: 1150,
      pyro: DEFAULT_PYRO.liquid,
    },
    {
      id: 'LFO',
      name: 'Lichte stookolie (LFO, steunbranders Struga, P&ID 0018)',
      phase: 'liquid',
      basis: 'ultimate',
      ultimate: { C: 86.1, H: 13.4, O: 0.2, N: 0.02, S: 0.1, Cl: 0, F: 0, H2O: 0.05, ash: 0.13 },
      density: 840,
      pyro: DEFAULT_PYRO.liquid,
    },
    {
      id: 'SLU',
      name: 'Slib (pompbaar)',
      phase: 'liquid',
      basis: 'ultimate',
      ultimate: { C: 15, H: 2, O: 9, N: 1, S: 0.5, Cl: 0.3, F: 0, H2O: 60, ash: 12.2 },
      density: 1100,
      ashFusionT: 1150,
      pyro: DEFAULT_PYRO.cellulosic,
    },
    {
      id: 'NG',
      name: 'Aardgas (stoich. lucht ≈ 9,6 Nm³/Nm³ zoals FD part 10)',
      phase: 'gas',
      basis: 'components',
      components: [
        { formula: 'CH4', pct: 92.0 },
        { formula: 'C2H6', pct: 3.8 },
        { formula: 'C3H8', pct: 0.7 },
        { formula: 'C4H10', pct: 0.2 },
        { formula: 'CO2', pct: 1.0 },
        { formula: 'N2', pct: 2.3 },
      ],
    },
    {
      id: 'WG',
      name: 'Afvalgas / ventgas',
      phase: 'gas',
      basis: 'components',
      components: [
        { formula: 'N2', pct: 68 },
        { formula: 'H2', pct: 10 },
        { formula: 'CO', pct: 6 },
        { formula: 'CH4', pct: 6 },
        { formula: 'CO2', pct: 8 },
        { formula: 'O2', pct: 2 },
      ],
    },
  ];
}

export class FuelLibrary {
  private map = new Map<string, ResolvedFuel>();
  /** wijzigingsteller – modules die afgeleide data cachen kunnen hierop letten */
  version = 0;
  constructor(specs: FuelSpec[] = defaultFuels()) {
    for (const s of specs) this.set(s);
  }
  get(id: string): ResolvedFuel {
    const f = this.map.get(id);
    if (!f) throw new Error(`Onbekende brandstof '${id}'`);
    return f;
  }
  has(id: string): boolean {
    return this.map.has(id);
  }
  list(): ResolvedFuel[] {
    return [...this.map.values()];
  }
  /** toevoegen of vervangen; geeft de berekende eigenschappen terug (LHV, lucht, waarschuwingen) */
  set(spec: FuelSpec): ResolvedFuel {
    const r = resolveFuel(structuredClone(spec));
    this.map.set(spec.id, r);
    this.version++;
    return r;
  }
  /** gedeeltelijke wijziging, bv. update('SW1', { ultimate: {...}, hhvOverride: 16 }) */
  update(id: string, patch: Partial<FuelSpec>): ResolvedFuel {
    const old = this.get(id).spec;
    return this.set({ ...old, ...patch, id });
  }
  /** samenstelling vervangen door "copy composition" uit een LHV */
  setFromLHV(id: string, lhvMJ: number, moisturePct: number, ashPct: number): ResolvedFuel {
    const c = compositionFromLHV(lhvMJ, moisturePct, ashPct);
    const r = this.update(id, { basis: 'ultimate', ultimate: c.ultimate, components: undefined, hhvOverride: null });
    if (c.note) r.warnings.push(c.note);
    return r;
  }
  specs(): FuelSpec[] {
    return this.list().map((f) => structuredClone(f.spec));
  }
}

/** kg/s gasvormige brandstof ↔ Nm³/h */
export const gasNm3hToKgs = (f: ResolvedFuel, nm3h: number): number => (nm3h / V_MOL_N / 3600) * f.mw;
export const gasKgsToNm3h = (f: ResolvedFuel, kgs: number): number => (f.mw > 0 ? (kgs / f.mw) * V_MOL_N * 3600 : 0);
