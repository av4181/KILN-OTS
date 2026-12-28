/**
 * Tags per blok (handleiding 2.5.6–2.5.7). Een tag heeft een naam, een type en een waarde; aanspreken met
 * `BLOK:tag`, met `.` voor deelvelden en `[i]` voor elementen, bv. `KILN:kiln.Tg[0]` of `FICAS-02001:sp`.
 *
 * Tagtypes zoals in D-SPICE:
 *   p parameter (tijdsonafhankelijk, ontwerpgegevens)   s toestand (state)          i ingang (o.a. malfuncties)
 *   o uitgang (afgeleide grootheid, alleen lezen)         m algoritmeparameter        c communicatiesignaal
 *   d werkvariabele (niet bewaard)                        b blokdefinitie (grootte)
 *
 * Voor bestaande objecten worden de tags automatisch afgeleid: velden van deelobjecten `cfg`, `d`, `design`, `config`
 * en `params` zijn parameters; malfuncties (via `malfunctions()`) zijn ingangen; getters op het prototype zijn
 * uitgangen; alle andere getallen, booleans en teksten zijn toestanden.
 */
export type TagType = 'p' | 's' | 'i' | 'o' | 'm' | 'c' | 'd' | 'b';
export type TagValue = number | boolean | string;

export interface Tag {
  name: string;
  type: TagType;
  unit?: string;
  description?: string;
  get(): TagValue;
  set?(v: TagValue): void;
}

const PARAM_GROUPS = new Set(['cfg', 'd', 'design', 'config', 'params']);
const rec = (o: object): Record<string, unknown> => o as Record<string, unknown>;
const isPrim = (v: unknown): v is TagValue => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string';

interface MalfSource {
  malfunctions(): { id: string; label: string; unit?: string }[];
  getMalfunction(id: string): number;
  setMalfunction(id: string, v: number): void;
}
const hasMalf = (o: object): o is MalfSource =>
  typeof rec(o).malfunctions === 'function' && typeof rec(o).getMalfunction === 'function' && typeof rec(o).setMalfunction === 'function';

function fieldTag(o: Record<string, unknown>, key: string, type: TagType, prefix = ''): Tag {
  return {
    name: prefix + key,
    type,
    get: () => o[key] as TagValue,
    set: (v) => { o[key] = v; },
  };
}

/** automatisch afgeleide tags van een object (één niveau diep, plus parametergroepen en getallenreeksen) */
export function tagsOf(target: object): Tag[] {
  const out: Tag[] = [];
  const o = rec(target);
  if (hasMalf(target)) {
    for (const m of target.malfunctions()) {
      out.push({ name: `malf.${m.id}`, type: 'i', unit: m.unit, description: m.label, get: () => target.getMalfunction(m.id), set: (v) => target.setMalfunction(m.id, Number(v)) });
    }
  }
  for (const key of Object.keys(o)) {
    const v = o[key];
    if (isPrim(v)) out.push(fieldTag(o, key, 's'));
    else if (v && typeof v === 'object' && !Array.isArray(v) && PARAM_GROUPS.has(key)) {
      const g = rec(v);
      for (const k of Object.keys(g)) if (isPrim(g[k])) out.push(fieldTag(g, k, 'p', `${key}.`));
    } else if (Array.isArray(v) || v instanceof Float64Array) {
      const arr = v as ArrayLike<unknown>;
      if (arr.length > 0 && arr.length <= 64 && typeof arr[0] === 'number') {
        for (let i = 0; i < arr.length; i++) {
          const a = arr as { [i: number]: unknown };
          out.push({ name: `${key}[${i}]`, type: 's', get: () => a[i] as TagValue, set: (x) => { a[i] = x; } });
        }
      }
    }
  }
  // getters op het prototype → uitgangen
  let p: unknown = Object.getPrototypeOf(target);
  const seen = new Set<string>();
  while (p && p !== Object.prototype) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) {
      if (!d.get || seen.has(k) || k === 'constructor') continue;
      seen.add(k);
      out.push({ name: k, type: 'o', get: () => { const v = rec(target)[k]; return isPrim(v) ? v : String(v); } });
    }
    p = Object.getPrototypeOf(p);
  }
  return out;
}

/** pad `a.b[2].c` binnen een object oplossen tot (ouder, sleutel) */
export function resolvePath(root: object, path: string): { parent: Record<string, unknown>; key: string } | null {
  const parts = path.match(/[^.[\]]+/g);
  if (!parts) return null;
  let cur: unknown = root;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur === null || typeof cur !== 'object') return null;
    cur = rec(cur)[parts[i]];
  }
  if (cur === null || typeof cur !== 'object') return null;
  return { parent: rec(cur), key: parts[parts.length - 1] };
}
