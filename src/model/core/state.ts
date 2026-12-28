/**
 * Serialiseerbare modeltoestand (D-SPICE "values file", handleiding 2.5.7 en 5.3.1).
 *
 * In D-SPICE bewaart elk blok zijn toestanden (tagtype s), in- en uitgangen in een waardenbestand; een snapshot is een
 * kopie daarvan. Hier gebeurt dat generiek: de objectgraaf van het model (blokken, toestellen, netwerken, regelaars,
 * alarmen) wordt vanaf geregistreerde wortels doorlopen en alle gegevens worden gekopieerd. Functies (gedrag) worden
 * niet gekopieerd. Herstellen gebeurt *in place*: bestaande objecten houden hun identiteit, zodat schermen, trends en
 * scenario's die naar een object verwijzen gewoon blijven werken.
 *
 * Regels voor modelcode (anders is de toestand niet volledig):
 *  - geen veranderlijke toestand in closures (`let x` in een fabrieksfunctie die per tik verandert): zet die in een
 *    object en registreer het met `StateRoots.add()`;
 *  - objecten die nooit veranderen (ontwerpgegevens, stoftabellen) mogen bevroren worden (`Object.freeze`) of met
 *    `markConstant()` gemarkeerd: ze worden dan niet gekopieerd;
 *  - logboeken die niet terug in de tijd mogen (journaal, historian) markeer je met `markExcluded()`.
 */

/** Gecodeerde waarde in een snapshot. Getallen, tekst en booleans staan er rechtstreeks in. */
export type SVal = number | string | boolean | null | SUndef | SFun | SNum | SRef | SObj;
interface SUndef { u: 1 }
/** functie (gedrag): niet gekopieerd; bij herstellen blijft de levende functie staan (bv. in een Map of lijst) */
interface SFun { f: 1 }
/** NaN, ±Infinity en −0 (niet uitdrukbaar in JSON) */
interface SNum { n: 'NaN' | 'Inf' | '-Inf' | '-0' }
interface SRef { r: number }
export interface SObj {
  /** volgnummer (voor gedeelde verwijzingen en cycli) */
  id: number;
  /** soort: object, array, typed array, Map, Set, Date */
  k: 'o' | 'a' | 't' | 'm' | 's' | 'd';
  /** klassenaam (prototype) voor objecten en typed arrays; '' = gewoon object */
  c: string;
  /** eigenschappen (o), elementen (a, t), sleutel/waarde-paren (m), elementen (s), tijd (d) */
  v: Record<string, SVal> | SVal[] | [SVal, SVal][] | number;
}

const EXCLUDED = new WeakSet<object>();
const CONSTANT = new WeakSet<object>();
/** Niet opnemen in snapshots en niet herstellen (bv. journaal, historian). */
export function markExcluded<T extends object>(o: T): T {
  EXCLUDED.add(o);
  return o;
}
/** Verandert nooit: niet kopiëren, enkel de verwijzing behouden. */
export function markConstant<T extends object>(o: T): T {
  CONSTANT.add(o);
  return o;
}

type Typed = Float64Array | Float32Array | Int32Array | Uint32Array | Int16Array | Uint16Array | Int8Array | Uint8Array | Uint8ClampedArray;
const isTyped = (o: object): o is Typed => ArrayBuffer.isView(o) && !(o instanceof DataView);
const skip = (o: object): boolean => EXCLUDED.has(o) || CONSTANT.has(o) || Object.isFrozen(o);
const rec = (o: object): Record<string, unknown> => o as Record<string, unknown>;

/** Prototypes die tijdens het opnemen gezien werden, per klassenaam (nodig om een snapshot uit JSON te herstellen). */
export class ProtoRegistry {
  private byName = new Map<string, object>();
  private byProto = new Map<object, string>();
  /**
   * sleutel van het prototype van o: de klassennaam, of `naam#2`, `naam#3` … als een andere klasse met dezelfde naam
   * al geregistreerd is (bv. Source in het gasnetwerk en in het elektrisch net)
   */
  note(o: object): string {
    const p: unknown = Object.getPrototypeOf(o);
    if (p === null || p === Object.prototype || p === Array.prototype) return '';
    const proto = p as object;
    const known = this.byProto.get(proto);
    if (known !== undefined) return known;
    const name = (p as { constructor?: { name?: string } }).constructor?.name ?? '';
    if (!name) return '';
    let key = name;
    for (let i = 2; this.byName.has(key); i++) key = `${name}#${i}`;
    this.byName.set(key, proto);
    this.byProto.set(proto, key);
    return key;
  }
  get(name: string): object | undefined {
    return this.byName.get(name);
  }
}

function encNum(x: number): number | SNum {
  if (Number.isNaN(x)) return { n: 'NaN' };
  if (x === Infinity) return { n: 'Inf' };
  if (x === -Infinity) return { n: '-Inf' };
  if (Object.is(x, -0)) return { n: '-0' };
  return x;
}
function decNum(s: SNum): number {
  return s.n === 'NaN' ? NaN : s.n === 'Inf' ? Infinity : s.n === '-Inf' ? -Infinity : -0;
}
const isObj = (v: SVal): v is SObj => typeof v === 'object' && v !== null && 'k' in v;
const isRef = (v: SVal): v is SRef => typeof v === 'object' && v !== null && 'r' in v;
const isNum = (v: SVal): v is SNum => typeof v === 'object' && v !== null && 'n' in v;
const isUndef = (v: SVal): v is SUndef => typeof v === 'object' && v !== null && 'u' in v;
const isFun = (v: SVal): v is SFun => typeof v === 'object' && v !== null && 'f' in v;

/** Neemt de toestand op van een verzameling wortels. Constante/uitgesloten objecten worden als verwijzing bewaard. */
export class StateWriter {
  private ids = new Map<object, number>();
  /** constante objecten die tijdens het opnemen als verwijzing bewaard zijn (id → object) */
  readonly constants = new Map<number, object>();
  constructor(readonly protos: ProtoRegistry) {}

  value(x: unknown): SVal {
    if (x === undefined) return { u: 1 };
    if (x === null || typeof x === 'string' || typeof x === 'boolean') return x;
    if (typeof x === 'number') return encNum(x);
    if (typeof x === 'bigint') return Number(x);
    if (typeof x === 'function') return { f: 1 };
    if (typeof x === 'symbol') return { u: 1 };
    const o = x as object;
    const seen = this.ids.get(o);
    if (seen !== undefined) return { r: seen };
    const id = this.ids.size;
    this.ids.set(o, id);
    if (skip(o)) {
      this.constants.set(id, o);
      return { id, k: 'o', c: '#const', v: {} };
    }
    if (Array.isArray(o)) return { id, k: 'a', c: '', v: o.map((e) => this.value(e)) };
    if (isTyped(o)) return { id, k: 't', c: o.constructor.name, v: Array.from(o, (e) => encNum(e) as SVal) };
    if (o instanceof Map) return { id, k: 'm', c: '', v: Array.from(o, ([key, val]) => [this.value(key), this.value(val)] as [SVal, SVal]) };
    if (o instanceof Set) return { id, k: 's', c: '', v: Array.from(o, (e) => this.value(e)) };
    if (o instanceof Date) return { id, k: 'd', c: '', v: o.getTime() };
    const c = this.protos.note(o);
    const v: Record<string, SVal> = {};
    for (const key of Object.keys(o)) {
      const val = rec(o)[key];
      if (typeof val === 'function') continue;
      v[key] = this.value(val);
    }
    return { id, k: 'o', c, v };
  }
}

const TYPED: Record<string, (n: number) => Typed> = {
  Float64Array: (n) => new Float64Array(n), Float32Array: (n) => new Float32Array(n), Int32Array: (n) => new Int32Array(n),
  Uint32Array: (n) => new Uint32Array(n), Int16Array: (n) => new Int16Array(n), Uint16Array: (n) => new Uint16Array(n),
  Int8Array: (n) => new Int8Array(n), Uint8Array: (n) => new Uint8Array(n), Uint8ClampedArray: (n) => new Uint8ClampedArray(n),
};

/**
 * Herstelt een opgenomen toestand in de levende objectgraaf. Bestaande objecten worden in place bijgewerkt;
 * objecten die er sindsdien bijgekomen of verdwenen zijn, worden aangemaakt of verwijderd.
 */
export class StateReader {
  private live = new Map<number, unknown>();
  constructor(
    readonly protos: ProtoRegistry,
    private constants: Map<number, object> = new Map(),
  ) {}

  /** nieuwe waarde maken uit een gecodeerde waarde (geen levend tegenhanger) */
  build(s: SVal): unknown {
    if (s === null || typeof s === 'string' || typeof s === 'boolean' || typeof s === 'number') return s;
    if (isUndef(s) || isFun(s)) return undefined;
    if (isNum(s)) return decNum(s);
    if (isRef(s)) return this.live.get(s.r);
    if (s.c === '#const') {
      const c = this.constants.get(s.id);
      this.live.set(s.id, c);
      return c;
    }
    switch (s.k) {
      case 'a': {
        const a: unknown[] = [];
        this.live.set(s.id, a);
        for (const e of s.v as SVal[]) a.push(this.build(e));
        return a;
      }
      case 't': {
        const src = s.v as SVal[];
        const t = (TYPED[s.c] ?? TYPED.Float64Array)(src.length);
        src.forEach((e, i) => { t[i] = isNum(e) ? decNum(e) : Number(e); });
        this.live.set(s.id, t);
        return t;
      }
      case 'm': {
        const m = new Map<unknown, unknown>();
        this.live.set(s.id, m);
        for (const [key, val] of s.v as [SVal, SVal][]) m.set(this.build(key), this.build(val));
        return m;
      }
      case 's': {
        const st = new Set<unknown>();
        this.live.set(s.id, st);
        for (const e of s.v as SVal[]) st.add(this.build(e));
        return st;
      }
      case 'd': {
        const d = new Date(s.v as number);
        this.live.set(s.id, d);
        return d;
      }
      default: {
        const proto = s.c ? this.protos.get(s.c) : undefined;
        const o: object = Object.create(proto ?? Object.prototype);
        this.live.set(s.id, o);
        for (const [key, val] of Object.entries(s.v as Record<string, SVal>)) rec(o)[key] = this.build(val);
        return o;
      }
    }
  }

  /**
   * Waarde `s` in place in `cur` herstellen als dat kan (zelfde soort object); anders een nieuwe waarde teruggeven.
   * De teruggegeven waarde moet de beller toewijzen.
   */
  apply(cur: unknown, s: SVal): unknown {
    if (isFun(s)) return typeof cur === 'function' ? cur : undefined;
    if (isRef(s)) return this.live.get(s.r);
    if (!isObj(s)) return this.build(s);
    if (s.c === '#const') {
      const c = this.constants.get(s.id) ?? cur;
      this.live.set(s.id, c);
      return c;
    }
    if (cur === null || typeof cur !== 'object' || EXCLUDED.has(cur)) {
      if (cur !== null && typeof cur === 'object' && EXCLUDED.has(cur)) { this.live.set(s.id, cur); return cur; }
      return this.build(s);
    }
    switch (s.k) {
      case 'a': {
        if (!Array.isArray(cur)) return this.build(s);
        this.live.set(s.id, cur);
        const src = s.v as SVal[];
        const next = src.map((e, i) => this.apply(i < cur.length ? cur[i] : undefined, e));
        cur.length = 0;
        for (const e of next) cur.push(e);
        return cur;
      }
      case 't': {
        const src = s.v as SVal[];
        if (!isTyped(cur) || cur.length !== src.length || cur.constructor.name !== s.c) return this.build(s);
        this.live.set(s.id, cur);
        src.forEach((e, i) => { cur[i] = isNum(e) ? decNum(e) : Number(e); });
        return cur;
      }
      case 'm': {
        if (!(cur instanceof Map)) return this.build(s);
        this.live.set(s.id, cur);
        const entries = s.v as [SVal, SVal][];
        const old = new Map(cur);
        const oldKeys = [...old.keys()];
        cur.clear();
        for (const [i, [ks, vs]] of entries.entries()) {
          // objectsleutels: op positie koppelen aan de bestaande sleutel (identiteit behouden)
          const key = isObj(ks) ? this.apply(oldKeys[i], ks) : this.build(ks);
          cur.set(key, this.apply(old.get(key), vs));
        }
        return cur;
      }
      case 's': {
        if (!(cur instanceof Set)) return this.build(s);
        this.live.set(s.id, cur);
        const vals = (s.v as SVal[]).map((e) => this.build(e));
        cur.clear();
        for (const e of vals) cur.add(e);
        return cur;
      }
      case 'd': {
        if (!(cur instanceof Date)) return this.build(s);
        cur.setTime(s.v as number);
        this.live.set(s.id, cur);
        return cur;
      }
      default: {
        if (Array.isArray(cur) || cur instanceof Map || cur instanceof Set || isTyped(cur)) return this.build(s);
        const want = s.c ? this.protos.get(s.c) : undefined;
        if (want && Object.getPrototypeOf(cur) !== want) return this.build(s);
        this.live.set(s.id, cur);
        const props = s.v as Record<string, SVal>;
        const o = rec(cur);
        for (const key of Object.keys(o)) {
          if (!(key in props) && typeof o[key] !== 'function') {
            const d = Object.getOwnPropertyDescriptor(cur, key);
            if (d?.configurable && d.writable) delete o[key];
          }
        }
        for (const [key, val] of Object.entries(props)) {
          const d = Object.getOwnPropertyDescriptor(cur, key);
          if (d && !d.writable && !d.set) {
            // readonly-veld: enkel in place bijwerken (de verwijzing zelf verandert niet)
            if (d.value !== null && typeof d.value === 'object') this.apply(d.value, val);
            continue;
          }
          o[key] = this.apply(o[key], val);
        }
        return cur;
      }
    }
  }
}

/** Opgenomen toestand van alle wortels. */
export interface StateImage {
  schemaVersion: number;
  roots: Record<string, SVal>;
}
export const STATE_SCHEMA_VERSION = 1;

/**
 * Wortels van de modeltoestand. Alles wat vanaf een wortel bereikbaar is, wordt opgenomen; de volgorde van registreren
 * bepaalt de volgorde van doorlopen en moet bij opnemen en herstellen gelijk zijn.
 */
export class StateRoots {
  private roots = new Map<string, object>();
  readonly protos = new ProtoRegistry();
  constructor() {
    // het register zelf hoort niet bij de modeltoestand (anders herstelt een snapshot zijn eigen lijst van wortels)
    markExcluded(this);
  }

  add<T extends object>(name: string, o: T): T {
    if (this.roots.has(name)) throw new Error(`state root ${name} bestaat al`);
    this.roots.set(name, o);
    return o;
  }
  names(): string[] {
    return [...this.roots.keys()];
  }
  /** opnemen; `constants` hoort bij deze opname (verwijzingen naar objecten die niet gekopieerd zijn) */
  capture(): { image: StateImage; constants: Map<number, object> } {
    const w = new StateWriter(this.protos);
    const roots: Record<string, SVal> = {};
    for (const [name, o] of this.roots) roots[name] = w.value(o);
    return { image: { schemaVersion: STATE_SCHEMA_VERSION, roots }, constants: w.constants };
  }
  /** herstellen; zonder `constants` (bv. uit een bestand) blijven de levende constante objecten behouden */
  restore(img: StateImage, constants: Map<number, object> = new Map()): void {
    if (img.schemaVersion !== STATE_SCHEMA_VERSION) throw new Error(`snapshot schema ${img.schemaVersion} ≠ ${STATE_SCHEMA_VERSION}`);
    const r = new StateReader(this.protos, constants);
    for (const [name, o] of this.roots) {
      const s = img.roots[name];
      if (s === undefined) throw new Error(`snapshot mist wortel ${name}`);
      r.apply(o, s);
    }
  }
}

/** Diepe gelijkheid van twee opnames (voor tests en diagnose); geeft het eerste verschil terug of null. */
export function firstDifference(a: SVal, b: SVal, path = ''): string | null {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return Object.is(a, b) ? null : `${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`;
  }
  if (isObj(a) && isObj(b)) {
    if (a.k !== b.k || a.c !== b.c) return `${path}: soort ${a.k}/${a.c} ≠ ${b.k}/${b.c}`;
    if (Array.isArray(a.v) && Array.isArray(b.v)) {
      if (a.v.length !== b.v.length) return `${path}: lengte ${a.v.length} ≠ ${b.v.length}`;
      for (let i = 0; i < a.v.length; i++) {
        const ai = a.v[i] as SVal | [SVal, SVal];
        const bi = b.v[i] as SVal | [SVal, SVal];
        if (Array.isArray(ai) && Array.isArray(bi)) {
          const key = JSON.stringify(ai[0]);
          const d = firstDifference(ai[1], bi[1], `${path}[${key}]`);
          if (d) return d;
        } else {
          const d = firstDifference(ai as SVal, bi as SVal, `${path}[${i}]`);
          if (d) return d;
        }
      }
      return null;
    }
    if (typeof a.v === 'object' && typeof b.v === 'object' && !Array.isArray(a.v) && !Array.isArray(b.v)) {
      const ka = Object.keys(a.v);
      const kb = Object.keys(b.v);
      if (ka.join() !== kb.join()) return `${path}: sleutels verschillen (${ka.filter((k) => !kb.includes(k)).concat(kb.filter((k) => !ka.includes(k))).join(', ')})`;
      for (const k of ka) {
        const d = firstDifference((a.v as Record<string, SVal>)[k], (b.v as Record<string, SVal>)[k], `${path}.${k}`);
        if (d) return d;
      }
      return null;
    }
    return a.v === b.v ? null : `${path}: ${String(a.v)} ≠ ${String(b.v)}`;
  }
  return JSON.stringify(a) === JSON.stringify(b) ? null : `${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`;
}
