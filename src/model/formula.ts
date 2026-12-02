/**
 * Chemische formules → atomen (overgenomen uit repo av4181/Combus, engine/formulaParser.ts) en opzoeking van de LHV in de
 * stoffendatabank (Combus producten.json, 408 stoffen, WOTAN; LHV in kJ/kg, MW in kg/kmol).
 */
import db from './compounds.json';

export const ATOMIC: Record<string, number> = {
  C: 12.011,
  H: 1.008,
  O: 15.999,
  N: 14.007,
  S: 32.06,
  Cl: 35.453,
  F: 18.998,
  Br: 79.904,
  Na: 22.99,
  Al: 26.982,
  Si: 28.086,
  P: 30.974,
};

export function parseFormula(formula: string): Record<string, number> {
  const atoms: Record<string, number> = {};
  const s = (formula ?? '').trim();
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch >= 'A' && ch <= 'Z') {
      let el = ch;
      i++;
      while (i < s.length && s[i] >= 'a' && s[i] <= 'z') el += s[i++];
      let num = '';
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) num += s[i++];
      atoms[el] = (atoms[el] ?? 0) + (num === '' ? 1 : parseFloat(num));
    } else i++;
  }
  return atoms;
}

export function molarMass(atoms: Record<string, number>): number {
  let m = 0;
  for (const [el, n] of Object.entries(atoms)) {
    const a = ATOMIC[el];
    if (a === undefined) throw new Error(`Onbekend element '${el}'`);
    m += a * n;
  }
  return m;
}

/** Sleutelvolgorde van de databank: C, H, O, N, S, Cl, Na, Al (bv. methanol = 'CH4O', ammoniak = 'H3N'). */
const KEY_ORDER = ['C', 'H', 'O', 'N', 'S', 'Cl', 'F', 'Br', 'Na', 'Al', 'Si', 'P'];
export function dbKey(atoms: Record<string, number>): string {
  return Object.keys(atoms)
    .filter((e) => atoms[e] > 0)
    .sort((a, b) => KEY_ORDER.indexOf(a) - KEY_ORDER.indexOf(b))
    .map((e) => e + (atoms[e] === 1 ? '' : String(atoms[e])))
    .join('');
}

const LHV_DB = (db as { lhv: Record<string, number> }).lhv;
/** LHV [kJ/kg] uit de databank (null als onbekend of ≤ 0) */
export function lookupLhv(formula: string): number | null {
  const k = dbKey(parseFormula(formula));
  const v = LHV_DB[k];
  return v !== undefined && v > 0 ? v : null;
}
