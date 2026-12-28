/**
 * Regeldiagram: een geordende lijst functieblokken, als data beschreven (JSON), zoals een K-Spice-model of een
 * DCS/PLC-functieblokschema. Zo kan de regelstrategie of de vergrendelingslogica van een klant ingelezen worden
 * zonder code te schrijven.
 *
 * Een verwijzing is
 *   - een getal of boolean (constante),
 *   - `id` of `id.uitgang` van een blok in hetzelfde diagram (eerste uitgang als de uitgang ontbreekt), of
 *   - een tag van het model: `BLOK:tag` of `BLOK:pad[0].veld` (bevat altijd een dubbele punt).
 * Een blok dat naar een later blok verwijst, leest diens uitgang van de vorige rekenstap (terugkoppeling), zoals in
 * K-Spice waar de uitvoeringsvolgorde bepaalt wat "nu" en wat "vorige stap" is.
 *
 * Elk blok stelt tags ter beschikking: `DIAGRAM:id.uitgang` (uitgang) en `DIAGRAM:id.parameter` (aanpasbaar).
 */
import type { Tag, TagValue } from '../../core/tags';
import { FB_TYPES, createFb, type FbInstance, type Params } from './blocks';

export type Ref = number | boolean | string;

export interface FbConfig {
  id: string;
  type: string;
  description?: string;
  params?: Params;
  /** bedrading per ingang; `in` mag een lijst zijn bij blokken met variabel aantal ingangen */
  in?: Record<string, Ref | Ref[]>;
}
export interface WriteConfig {
  /** bron: blokuitgang of tag */
  from: Ref;
  /** doel: tag van het model */
  to: string;
  /** alleen schrijven als deze verwijzing waar is */
  when?: Ref;
  /** alleen schrijven als de bron verandert (de operator kan het doel tussendoor zelf aanpassen) */
  onChange?: boolean;
}
export interface DiagramConfig {
  tag: string;
  description?: string;
  blocks: FbConfig[];
  writes?: WriteConfig[];
}

/** wat het diagram van het model nodig heeft: tags lezen en schrijven */
export interface TagAccess {
  tagRef(address: string): { get(): TagValue | undefined; set(v: TagValue): boolean } | null;
}

type Reader = () => number;
const toNum = (v: TagValue | undefined): number => (typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : NaN);

export class DiagramError extends Error {
  constructor(readonly diagram: string, readonly problems: string[]) {
    super(`diagram ${diagram}: ${problems.join('; ')}`);
  }
}

export class Diagram {
  readonly tag: string;
  readonly description: string;
  readonly fbs: FbInstance[] = [];
  /** laatste geschreven waarde per schrijfregel (voor onChange) */
  readonly lastWrite: number[] = [];
  private wiring: { named: [string, Reader][]; variadic: Reader[] }[] = [];
  private writers: { from: Reader; when: Reader | null; set: (v: number) => boolean; onChange: boolean }[] = [];
  private index = new Map<string, FbInstance>();

  constructor(readonly config: DiagramConfig, access: TagAccess) {
    this.tag = config.tag;
    this.description = config.description ?? '';
    const problems: string[] = [];
    const ids = new Set<string>();
    for (const b of config.blocks) {
      if (ids.has(b.id)) problems.push(`blok ${b.id} komt twee keer voor`);
      if (b.id.includes(':') || b.id.includes('.')) problems.push(`blok ${b.id}: geen ':' of '.' in een blok-id`);
      ids.add(b.id);
      try {
        const f = createFb(b.id, b.type, b.params ?? {});
        this.fbs.push(f);
        this.index.set(b.id, f);
      } catch (e) {
        problems.push((e as Error).message);
      }
    }
    const reader = (r: Ref, where: string): Reader => {
      if (typeof r === 'number') return () => r;
      if (typeof r === 'boolean') return r ? () => 1 : () => 0;
      if (r.includes(':')) {
        const t = access.tagRef(r);
        if (!t) { problems.push(`${where}: tag ${r} bestaat niet`); return () => NaN; }
        return () => toNum(t.get());
      }
      const [id, out] = r.split('.');
      const f = this.index.get(id);
      if (!f) { problems.push(`${where}: blok ${id} bestaat niet`); return () => NaN; }
      const spec = FB_TYPES[f.type];
      const o = out ?? spec.outputs[0];
      if (!spec.outputs.includes(o)) { problems.push(`${where}: ${f.type} heeft geen uitgang ${o}`); return () => NaN; }
      return () => f.o[o];
    };
    for (const b of config.blocks) {
      const f = this.index.get(b.id);
      const w = { named: [] as [string, Reader][], variadic: [] as Reader[] };
      this.wiring.push(w);
      if (!f) continue;
      const spec = FB_TYPES[f.type];
      for (const [k, v] of Object.entries(b.in ?? {})) {
        const where = `${b.id}.${k}`;
        if (Array.isArray(v)) {
          if (k !== 'in' || !spec.variadic) { problems.push(`${where}: alleen 'in' van een blok met variabel aantal ingangen mag een lijst zijn`); continue; }
          v.forEach((r, i) => w.variadic.push(reader(r, `${where}[${i}]`)));
        } else if (k in spec.inputs || k in spec.params) {
          w.named.push([k, reader(v, where)]);
        } else if (k === 'in' && spec.variadic) {
          w.variadic.push(reader(v, where));
        } else problems.push(`${where}: ${f.type} heeft geen ingang of parameter ${k}`);
      }
    }
    (config.writes ?? []).forEach((wc, i) => {
      const where = `schrijfregel ${i + 1} (${wc.to})`;
      const t = access.tagRef(wc.to);
      if (!t) { problems.push(`${where}: tag bestaat niet`); return; }
      const set = (v: number): boolean => {
        const cur = t.get();
        if (typeof cur === 'boolean') return t.set(v >= 0.5);
        if (typeof cur === 'string' || cur === undefined) return false;
        return t.set(v);
      };
      this.writers.push({ from: reader(wc.from, where), when: wc.when === undefined ? null : reader(wc.when, `${where} when`), set, onChange: !!wc.onChange });
      this.lastWrite.push(NaN);
    });
    if (problems.length) throw new DiagramError(this.tag, problems);
  }

  fb(id: string): FbInstance | undefined {
    return this.index.get(id);
  }
  /** uitgang lezen: `id` of `id.uitgang` */
  out(ref: string): number {
    const [id, o] = ref.split('.');
    const f = this.index.get(id);
    return f ? f.o[o ?? FB_TYPES[f.type].outputs[0]] : NaN;
  }

  execute(dt: number): void {
    for (let i = 0; i < this.fbs.length; i++) {
      const f = this.fbs[i];
      const spec = FB_TYPES[f.type];
      const w = this.wiring[i];
      for (const k in spec.inputs) f.in[k] = spec.inputs[k];
      for (const [k, r] of w.named) f.in[k] = r();
      f.inv.length = w.variadic.length;
      for (let j = 0; j < w.variadic.length; j++) f.inv[j] = w.variadic[j]();
      spec.exec(f, dt);
    }
    this.writers.forEach((w, i) => {
      if (w.when && w.when() < 0.5) return;
      const v = w.from();
      if (!Number.isFinite(v)) return;
      if (w.onChange && v === this.lastWrite[i]) return;
      this.lastWrite[i] = v;
      w.set(v);
    });
  }

  /** tags: uitgangen (o) en numerieke/booleaanse parameters (p) per blok */
  tags(): Tag[] {
    const out: Tag[] = [];
    for (const f of this.fbs) {
      for (const o of FB_TYPES[f.type].outputs) out.push({ name: `${f.id}.${o}`, type: 'o', get: () => f.o[o] });
      for (const [k, v] of Object.entries(f.p)) {
        if (typeof v !== 'number' && typeof v !== 'boolean') continue;
        out.push({ name: `${f.id}.${k}`, type: 'p', get: () => f.p[k] as TagValue, set: (x) => { f.p[k] = typeof v === 'boolean' ? Boolean(x) : Number(x); } });
      }
    }
    return out;
  }
}
