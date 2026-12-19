/**
 * Droge sorptie van zure gassen op kalkhydraat Ca(OH)2 en natriumbicarbonaat NaHCO3 (referentie: beide in de droge reactor).
 *
 * Reacties (per mol zuur; eq = basenequivalent)
 *   Ca(OH)2 + 2 HCl → CaCl2 + 2 H2O         (1 eq, 1 H2O)        idem HF → CaF2, HBr → CaBr2
 *   Ca(OH)2 + SO2 (+ ½ O2) → CaSO3 / CaSO4 + H2O   (2 eq; fractie fOx geoxideerd)
 *   Ca(OH)2 + SO3 → CaSO4 + H2O             (2 eq)
 *   2 NaHCO3 → Na2CO3 + CO2 + H2O           (thermische activering, Arrhenius; > ~140 °C snel, "popcorn": poreus)
 *   Na2CO3 + 2 HCl → 2 NaCl + CO2 + H2O     (1 eq, ½ CO2, ½ H2O)  idem HF → NaF, HBr → NaBr
 *   Na2CO3 + SO2 + ½ O2 → Na2SO4 + CO2      (2 eq)                 SO3 → Na2SO4 + CO2
 *
 * Kinetiek (OTS, gekalibreerd op de stoichiometrietabel van Rookgassen_MF en de reagensbereiken van de referentie):
 *   per zuur j: NTU_j = Σ_s k_sj(T, H2O) · φ_s(X_s) · B_s · E,   η_j = 1 − exp(−NTU_j)
 *   B_s = beschikbare equivalenten (in vlucht: eq/s; op de filterkoek: eq), E = blootstelling (in vlucht τ/Q, koek 1/Q)
 *   φ(X) = (1 − X/Xmax)^p: de productlaag remt de reactie; kalk haalt ~50–60 % omzetting, bicarbonaat > 90 %.
 *   Kalk werkt beter bij lagere temperatuur en meer vocht; ongeactiveerd NaHCO3 reageert nauwelijks.
 * Zo ontstaan vanzelf: de stoichiometriecurve, het tragere effect van extra kalk (koekvoorraad), de concurrentie
 * HCl ≻ SO2 en het belang van de koek op het doekenfilter.
 */
import { I } from '../thermo/thermo';
import { MW_SOLID, kmol, xH2O, type FlueStream, type Solids } from './stream';

export type Acid = 'HCl' | 'HF' | 'HBr' | 'SO2' | 'SO3';
export const ACIDS: Acid[] = ['HCl', 'HF', 'HBr', 'SO2', 'SO3'];
/** basenequivalenten per mol zuur */
export const EQ: Record<Acid, number> = { HCl: 1, HF: 1, HBr: 1, SO2: 2, SO3: 2 };

export interface SorbentCfg {
  /** snelheidsconstanten bij de referentietoestand [m³/(eq·s)] per zuur */
  kLime: Record<Acid, number>;
  kSoda: Record<Acid, number>;
  /** maximale omzetting en remexponent */
  xMaxLime: number;
  xMaxSoda: number;
  pLime: number;
  pSoda: number;
  /** kalk: temperatuurschaal [K] rond tRef [°C] en referentie-vocht (molfractie H2O) */
  limeTRef: number;
  limeTScale: number;
  limeH2ORef: number;
  /** bicarbonaat: Arrhenius-activering (A [1/s], E [kJ/mol]) en reactiviteit van niet-geactiveerd NaHCO3 [–] */
  decompA: number;
  decompE: number;
  rawFactor: number;
  /** fractie van het met kalk gebonden SO2 dat als CaSO4 eindigt */
  fOx: number;
  /** actieve kool: adsorptieconstante [m³/(kg·s)] voor dioxines, Hg2+ en Hg0 */
  kAC: { PCDD: number; Hg2: number; Hg0: number };
}

export const DEFAULT_SORBENT: SorbentCfg = {
  kLime: { HCl: 0.04, HF: 0.035, HBr: 0.04, SO2: 0.005, SO3: 0.06 },
  kSoda: { HCl: 0.3, HF: 0.25, HBr: 0.3, SO2: 0.14, SO3: 0.45 },
  xMaxLime: 0.6,
  xMaxSoda: 0.9,
  pLime: 1.5,
  pSoda: 1,
  limeTRef: 150,
  limeTScale: 70,
  limeH2ORef: 0.15,
  decompA: 7.3e8,
  decompE: 80,
  rawFactor: 0.05,
  fOx: 0.3,
  kAC: { PCDD: 20, Hg2: 12, Hg0: 6 },
};

/**
 * Adsorptie op actieve kool (referentie: ~5 kg/h, constant): NTU = k·m_AC·E met E zoals bij react (vlucht τ/Q, koek 1/Q).
 * Ketenrekening: 100 mg/Nm³ kool → dioxines 97,5 %, Hg 90 %. De geadsorbeerde massa is verwaarloosbaar en
 * wordt niet als vaste stof bijgehouden. Kool op de koek is brandbaar (hotspot-risico in het filter): nog niet gemodelleerd.
 */
export function adsorb(g: FlueStream, s: Solids, mode: 'flight' | 'cake', tau: number, cfg: SorbentCfg = DEFAULT_SORBENT): void {
  const ac = Math.max(0, s.AC);
  if (!(ac > 0)) return;
  const nt = kmol(g);
  if (nt <= 0) return;
  const Q = (nt * 8.314462 * (g.t + 273.15)) / (g.p * 100);
  const E = mode === 'flight' ? tau / Q : 1 / Q;
  g.tr.PCDD *= Math.exp(-cfg.kAC.PCDD * ac * E);
  g.tr.Hg2 *= Math.exp(-cfg.kAC.Hg2 * ac * E);
  g.tr.Hg0 *= Math.exp(-cfg.kAC.Hg0 * ac * E);
}

const mol = (s: Solids, k: keyof Solids): number => Math.max(0, s[k]) / MW_SOLID[k]; // kmol
/** beschikbare eq [keq] */
export const limeEq = (s: Solids): number => 2 * mol(s, 'CaOH2');
export const sodaEq = (s: Solids): number => 2 * mol(s, 'Na2CO3');
export const rawEq = (s: Solids): number => mol(s, 'NaHCO3');
/** verbruikte eq [keq] (uit de producten) */
const limeUsed = (s: Solids): number => 2 * (mol(s, 'CaCl2') + mol(s, 'CaSO3') + mol(s, 'CaSO4') + mol(s, 'CaF2') + mol(s, 'CaBr2'));
const sodaUsed = (s: Solids): number => mol(s, 'NaCl') + mol(s, 'NaF') + mol(s, 'NaBr') + 2 * mol(s, 'Na2SO4');
export const conversion = (s: Solids): { lime: number; soda: number } => {
  const la = limeEq(s), lu = limeUsed(s), sa = sodaEq(s) + rawEq(s), su = sodaUsed(s);
  return { lime: la + lu > 0 ? lu / (la + lu) : 0, soda: sa + su > 0 ? su / (sa + su) : 0 };
};

/** kmol/s van een zuur in de stroom */
function acidFlow(g: FlueStream, a: Acid): number {
  switch (a) {
    case 'HCl': return g.n[I.HCl];
    case 'HF': return g.n[I.HF];
    case 'SO2': return g.n[I.SO2];
    case 'HBr': return g.tr.HBr;
    case 'SO3': return g.tr.SO3;
  }
}
function takeAcid(g: FlueStream, a: Acid, d: number): void {
  switch (a) {
    case 'HCl': g.n[I.HCl] = Math.max(0, g.n[I.HCl] - d); break;
    case 'HF': g.n[I.HF] = Math.max(0, g.n[I.HF] - d); break;
    case 'SO2': g.n[I.SO2] = Math.max(0, g.n[I.SO2] - d); break;
    case 'HBr': g.tr.HBr = Math.max(0, g.tr.HBr - d); break;
    case 'SO3': g.tr.SO3 = Math.max(0, g.tr.SO3 - d); break;
  }
}

export interface ReactResult {
  /** verwijderd [kmol/s] per zuur */
  removed: Record<Acid, number>;
  /** verbruikte eq [keq/s] kalk en soda */
  eqLime: number;
  eqSoda: number;
  /** geactiveerd bicarbonaat [kmol/s] */
  decomposed: number;
}

/**
 * Laat de zure gassen in g reageren met het sorbens in s.
 *  mode 'flight': s zijn massastromen [kg/s] die met het gas meevliegen; tau = contacttijd [s].
 *  mode 'cake':   s is een voorraad [kg] op de koek; het gas stroomt er door; dt = tijdstap [s].
 * g en s worden aangepast (gas: zuren eraf, H2O/CO2 erbij, O2 eraf; sorbens → producten).
 */
export function react(g: FlueStream, s: Solids, mode: 'flight' | 'cake', tau: number, dt: number, cfg: SorbentCfg = DEFAULT_SORBENT): ReactResult {
  const res: ReactResult = { removed: { HCl: 0, HF: 0, HBr: 0, SO2: 0, SO3: 0 }, eqLime: 0, eqSoda: 0, decomposed: 0 };
  const nt = kmol(g);
  if (nt <= 0) return res;
  const T = g.t;
  const Q = (nt * 8.314462 * (T + 273.15)) / (g.p * 100); // m³/s
  // per seconde (flight) of per tijdstap (cake): massaveranderingen in s krijgen factor sc
  const sc = mode === 'flight' ? 1 : dt;
  // ── activering van bicarbonaat ─────────────────────────────────────────────────────────────────────────────────
  const kd = cfg.decompA * Math.exp((-cfg.decompE * 1000) / (8.314462 * (T + 273.15)));
  const fd = 1 - Math.exp(-kd * (mode === 'flight' ? tau : dt));
  const dec = mol(s, 'NaHCO3') * fd; // kmol (flight: kmol/s)
  if (dec > 0) {
    s.NaHCO3 -= dec * MW_SOLID.NaHCO3;
    s.Na2CO3 += (dec / 2) * MW_SOLID.Na2CO3;
    const rate = dec / sc; // kmol/s
    g.n[I.CO2] += rate / 2;
    g.n[I.H2O] += rate / 2;
    res.decomposed = rate;
  }
  // ── reactiviteit ──────────────────────────────────────────────────────────────────────────────────────────────
  const X = conversion(s);
  const phiL = Math.pow(Math.max(0, 1 - X.lime / cfg.xMaxLime), cfg.pLime);
  const phiS = Math.pow(Math.max(0, 1 - X.soda / cfg.xMaxSoda), cfg.pSoda);
  const fT = Math.min(2, Math.max(0.25, Math.exp(-(T - cfg.limeTRef) / cfg.limeTScale)));
  const fW = Math.min(1.6, Math.max(0.3, Math.sqrt(xH2O(g) / cfg.limeH2ORef)));
  // beschikbare eq [eq] (koek) of [eq/s] (vlucht) – ×1000: keq → eq
  const BL = limeEq(s) * 1000;
  const BS = sodaEq(s) * 1000;
  const BR = rawEq(s) * 1000;
  const E = mode === 'flight' ? tau / Q : 1 / Q;
  let wantL = 0, wantS = 0, wantR = 0; // gevraagde eq [keq/s]
  const plan: { a: Acid; r: number; sL: number; sS: number; sR: number }[] = [];
  for (const a of ACIDS) {
    const F = acidFlow(g, a);
    if (!(F > 0)) continue;
    const aL = cfg.kLime[a] * fT * fW * phiL * BL;
    const aS = cfg.kSoda[a] * phiS * BS;
    const aR = cfg.kSoda[a] * cfg.rawFactor * BR;
    const ntu = (aL + aS + aR) * E;
    if (ntu <= 0) continue;
    const r = F * (1 - Math.exp(-ntu)); // kmol/s
    const tot = aL + aS + aR;
    const p = { a, r, sL: aL / tot, sS: aS / tot, sR: aR / tot };
    plan.push(p);
    wantL += r * EQ[a] * p.sL;
    wantS += r * EQ[a] * p.sS;
    wantR += r * EQ[a] * p.sR;
  }
  // begrenzen op de voorraad
  const capL = wantL * sc > 0 ? Math.min(1, limeEq(s) / (wantL * sc)) : 1;
  const capS = wantS * sc > 0 ? Math.min(1, sodaEq(s) / (wantS * sc)) : 1;
  const capR = wantR * sc > 0 ? Math.min(1, rawEq(s) / (wantR * sc)) : 1;
  for (const p of plan) {
    const rL = p.r * p.sL * capL, rS = p.r * p.sS * capS, rR = p.r * p.sR * capR; // kmol zuur/s
    const r = rL + rS + rR;
    takeAcid(g, p.a, r);
    res.removed[p.a] += r;
    const e = EQ[p.a];
    // kalk
    s.CaOH2 -= ((rL * e) / 2) * MW_SOLID.CaOH2 * sc;
    res.eqLime += rL * e;
    // soda + ruw bicarbonaat (ruw: eerst intern geactiveerd → zelfde eindproducten)
    const naEq = (rS + rR) * e; // keq/s
    s.Na2CO3 -= ((rS * e) / 2) * MW_SOLID.Na2CO3 * sc;
    s.NaHCO3 -= rR * e * MW_SOLID.NaHCO3 * sc;
    if (rR > 0) { g.n[I.CO2] += (rR * e) / 2; g.n[I.H2O] += (rR * e) / 2; }
    res.eqSoda += naEq;
    switch (p.a) {
      case 'HCl':
        s.CaCl2 += (rL / 2) * MW_SOLID.CaCl2 * sc; s.NaCl += (rS + rR) * MW_SOLID.NaCl * sc;
        g.n[I.H2O] += rL + (rS + rR) / 2; g.n[I.CO2] += (rS + rR) / 2; break;
      case 'HF':
        s.CaF2 += (rL / 2) * MW_SOLID.CaF2 * sc; s.NaF += (rS + rR) * MW_SOLID.NaF * sc;
        g.n[I.H2O] += rL + (rS + rR) / 2; g.n[I.CO2] += (rS + rR) / 2; break;
      case 'HBr':
        s.CaBr2 += (rL / 2) * MW_SOLID.CaBr2 * sc; s.NaBr += (rS + rR) * MW_SOLID.NaBr * sc;
        g.n[I.H2O] += rL + (rS + rR) / 2; g.n[I.CO2] += (rS + rR) / 2; break;
      case 'SO2':
        s.CaSO3 += rL * (1 - cfg.fOx) * MW_SOLID.CaSO3 * sc; s.CaSO4 += rL * cfg.fOx * MW_SOLID.CaSO4 * sc;
        s.Na2SO4 += (rS + rR) * MW_SOLID.Na2SO4 * sc;
        g.n[I.H2O] += rL; g.n[I.CO2] += rS + rR; g.n[I.O2] -= (rL * cfg.fOx + (rS + rR)) / 2; break;
      case 'SO3':
        s.CaSO4 += rL * MW_SOLID.CaSO4 * sc; s.Na2SO4 += (rS + rR) * MW_SOLID.Na2SO4 * sc;
        g.n[I.H2O] += rL; g.n[I.CO2] += rS + rR; break;
    }
  }
  for (const k of ['CaOH2', 'Na2CO3', 'NaHCO3'] as const) if (s[k] < 0) s[k] = 0;
  return res;
}

/** stoichiometrische verhouding (SR/NSR) t.o.v. de inkomende zuren: eq sorbens / eq zuur */
export function stoichRatio(g: FlueStream, limeKgS: number, bicarbKgS: number, purityLime = 1, purityBic = 1): { lime: number; soda: number } {
  let eqAcid = 0;
  for (const a of ACIDS) eqAcid += acidFlow(g, a) * EQ[a];
  if (eqAcid <= 0) return { lime: 0, soda: 0 };
  return { lime: ((2 * limeKgS * purityLime) / MW_SOLID.CaOH2) / eqAcid, soda: ((bicarbKgS * purityBic) / MW_SOLID.NaHCO3) / eqAcid };
}
