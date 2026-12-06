/**
 * Architectuurregel (MVC): pijlen wijzen alleen naar beneden.
 *   view → training → controller → model/control  en  model/process
 * model/process en model/control importeren niets buiten zichzelf; de controller niets van training of view.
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
  return r.split('/')[0];
};
/** welke lagen elke laag mag importeren (naast zichzelf) */
const ALLOWED: Record<string, string[]> = {
  process: [],
  control: [],
  model: ['process', 'control'],
  controller: ['process', 'control'],
  training: ['controller', 'process', 'control'],
  view: ['training', 'controller', 'process', 'control', 'model'],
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
