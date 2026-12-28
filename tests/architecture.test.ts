/**
 * Architectuurregel (MVC): pijlen wijzen alleen naar beneden.
 *   view → training → controller → model/control  en  model/process
 * model/core (modelkern) importeert niets; model/process en model/control enkel de kern; de controller niets van training of view.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const SRC = resolve(__dirname, '../src');
const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : []; });
const layer = (p: string): string => {
  const r = relative(SRC, p).replace(/\\/g, '/');
  if (r.startsWith('model/process/')) return 'process';
  if (r.startsWith('model/control/')) return 'control';
  if (r.startsWith('model/core/')) return 'core';
  return r.split('/')[0];
};
/** welke lagen elke laag mag importeren (naast zichzelf) */
const ALLOWED: Record<string, string[]> = {
  // model/core = de modelkern (blokken, tags, toestand, snapshots, netwerkregister): afhankelijk van niets
  core: [],
  process: ['core'],
  control: ['core'],
  model: ['process', 'control', 'core'],
  controller: ['process', 'control', 'core'],
  training: ['controller', 'process', 'control', 'core'],
  view: ['training', 'controller', 'process', 'control', 'model', 'core'],
  'main.ts': ['view'],
};

describe('architectuur', () => {
  it('imports volgen de laagvolgorde view → training → controller → model', () => {
    const bad: string[] = [];
    for (const f of files(SRC)) {
      const from = layer(f);
      for (const m of readFileSync(f, 'utf8').matchAll(/from\s+'(\.[^']+)'/g)) {
        const to = layer(resolve(dirname(f), m[1]));
        if (to !== from && !(ALLOWED[from] ?? []).includes(to)) bad.push(`${relative(SRC, f)} → ${m[1]}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

/**
 * Typeveiligheid (Effective TypeScript, "track your type coverage"): geen `any`, geen @ts-ignore,
 * en dubbele assertions (`as unknown as`) alleen op de toegelaten plekken (verborgen in een goed getypeerde helper).
 */
describe('typeveiligheid', () => {
  const ALLOWED_DOUBLE_CAST = ['view/dom.ts']; // h(): DOM-eigenschappen toewijzen
  const all = files(SRC).map((p) => ({ rel: relative(SRC, p).replace(/\\/g, '/'), src: readFileSync(p, 'utf8') }));
  it('geen any of @ts-ignore', () => {
    const bad = all.filter((f) => /(:\s*any\b|\bas any\b|<any>|any\[\]|@ts-(ignore|nocheck))/.test(f.src)).map((f) => f.rel);
    expect(bad).toEqual([]);
  });
  it('"as unknown as" alleen in toegelaten helpers', () => {
    const bad = all.filter((f) => f.src.includes('as unknown as') && !ALLOWED_DOUBLE_CAST.includes(f.rel)).map((f) => f.rel);
    expect(bad).toEqual([]);
  });
});
