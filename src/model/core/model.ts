/**
 * Modelkern naar het voorbeeld van D-SPICE / K-Spice (handleiding 2.4, 2.5, 4.13, 5.4):
 *
 *  - een model is een **geordende lijst van blokken**; elk blok is een instantie van een module (algoritme);
 *  - elk blok heeft een **status**: initialiseren, steady state, dynamisch, bevroren of uit;
 *  - elk blok heeft een eigen **uitvoeringsinterval** (0 = elke tijdstap); blokken kunnen samen een **thread** vormen
 *    met één interval, bepaald door de thread (bv. de ketel en de rookgasreiniging die met 1 s rekenen);
 *  - elk blok stelt **tags** ter beschikking met een vast tagtype (parameter, toestand, ingang, uitgang …), aan te
 *    spreken als `BLOK:tag` (handleiding 2.5.6).
 */
import { tagsOf, type Tag } from './tags';

/** Blokstatus (handleiding 5.4.2: initialise, run steady, run dynamic; daarnaast bevroren en uit). */
export type BlockStatus = 'INITIALISE' | 'STEADY' | 'DYNAMIC' | 'FROZEN' | 'OFF';

/** Uitvoeringsfase binnen één tijdstap: eerst de proces-/IO-blokken, dan het regelsysteem, dan de terugmeldingen. */
export type Phase = 'PRE' | 'CONTROL' | 'POST';
const PHASE_ORDER: Record<Phase, number> = { PRE: 0, CONTROL: 1, POST: 2 };

export interface BlockDef {
  /** unieke naam (blocktag), bv. KILN, FIC-02001, BOILER */
  tag: string;
  /** module (type algoritme), bv. RotaryKiln, PID, AnalogInput, Hook */
  module: string;
  description?: string;
  /** dynamische berekening over `dt` seconden */
  execute(dt: number): void;
  /** eenmalige initialisatie (status INITIALISE → daarna DYNAMIC) */
  initialise?(): void;
  /** berekening in steady-state-modus; zonder eigen steady-methode wordt dynamisch gerekend */
  steady?(dt: number): void;
  /** object waarvan de tags automatisch afgeleid worden (zie tags.ts) */
  target?: object;
  /** expliciete tags (aanvullend op of in plaats van de afgeleide) */
  tags?(): Tag[];
}

export interface BlockOpts {
  phase?: Phase;
  /** uitvoeringsinterval [s]; 0 = elke tijdstap */
  interval?: number;
  /** naam van de thread waartoe het blok behoort (het thread-interval geldt dan) */
  thread?: string;
  status?: BlockStatus;
}

export class Block {
  status: BlockStatus;
  interval: number;
  thread: string | null;
  readonly phase: Phase;
  /** opgebouwde tijd sinds de laatste uitvoering (bij interval > 0) */
  acc = 0;
  /** aantal uitvoeringen en gecumuleerde rekentijd [ms] (diagnose, Overview | Block Explorer) */
  execCount = 0;
  cpuMs = 0;
  constructor(
    readonly def: BlockDef,
    opts: BlockOpts,
    readonly seq: number,
  ) {
    this.phase = opts.phase ?? 'CONTROL';
    this.interval = opts.interval ?? 0;
    this.thread = opts.thread ?? null;
    this.status = opts.status ?? 'DYNAMIC';
  }
  get tag(): string {
    return this.def.tag;
  }
  get module(): string {
    return this.def.module;
  }
  /** alle tags van het blok: expliciete plus automatisch afgeleide */
  tags(): Tag[] {
    const own = this.def.tags?.() ?? [];
    const auto = this.def.target ? tagsOf(this.def.target) : [];
    const seen = new Set(own.map((t) => t.name));
    return own.concat(auto.filter((t) => !seen.has(t.name)));
  }
}

export interface ThreadDef {
  name: string;
  /** uitvoeringsinterval van de thread [s] */
  interval: number;
  description?: string;
}

class Thread {
  acc = 0;
  /** in deze tijdstap uit te voeren met dit dt (null = niet) */
  fire: number | null = null;
  constructor(readonly def: ThreadDef) {}
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Model {
  private list: Block[] = [];
  private byTag = new Map<string, Block>();
  private threads = new Map<string, Thread>();
  private seq = 0;
  /** rekentijd per blok meten (kleine overhead) */
  profile = false;

  /** blok toevoegen; de volgorde binnen een fase is de volgorde van toevoegen (handleiding 2.5.1) */
  add(def: BlockDef, opts: BlockOpts = {}): Block {
    if (this.byTag.has(def.tag)) throw new Error(`blok ${def.tag} bestaat al`);
    if (opts.thread && !this.threads.has(opts.thread)) throw new Error(`thread ${opts.thread} bestaat niet`);
    const b = new Block(def, opts, this.seq++);
    this.byTag.set(def.tag, b);
    // stabiel invoegen op fase
    const rank = PHASE_ORDER[b.phase];
    let i = this.list.length;
    while (i > 0 && PHASE_ORDER[this.list[i - 1].phase] > rank) i--;
    this.list.splice(i, 0, b);
    return b;
  }
  thread(def: ThreadDef): void {
    this.threads.set(def.name, new Thread(def));
  }
  threadList(): ThreadDef[] {
    return [...this.threads.values()].map((t) => t.def);
  }
  /** blokken in uitvoeringsvolgorde */
  blocks(): readonly Block[] {
    return this.list;
  }
  block(tag: string): Block | undefined {
    return this.byTag.get(tag);
  }
  /** blok verplaatsen in de uitvoeringsvolgorde (Edit | Reorder Blocks) – binnen dezelfde fase */
  moveBefore(tag: string, before: string): void {
    const b = this.byTag.get(tag);
    const t = this.byTag.get(before);
    if (!b || !t || b.phase !== t.phase) throw new Error(`kan ${tag} niet vóór ${before} plaatsen`);
    this.list.splice(this.list.indexOf(b), 1);
    this.list.splice(this.list.indexOf(t), 0, b);
  }
  setStatus(tag: string, s: BlockStatus): void {
    const b = this.byTag.get(tag);
    if (!b) throw new Error(`onbekend blok ${tag}`);
    b.status = s;
  }

  /** één tijdstap: alle blokken in volgorde, volgens status en interval */
  execute(dt: number): void {
    for (const t of this.threads.values()) {
      t.acc += dt;
      if (t.acc >= t.def.interval - 1e-9) {
        t.fire = t.acc;
        t.acc = 0;
      } else t.fire = null;
    }
    for (const b of this.list) {
      if (b.status === 'OFF' || b.status === 'FROZEN') continue;
      let h: number;
      if (b.thread) {
        const f = this.threads.get(b.thread)!.fire;
        if (f === null) continue;
        h = f;
      } else if (b.interval > 0) {
        b.acc += dt;
        if (b.acc < b.interval - 1e-9) continue;
        h = b.acc;
        b.acc = 0;
      } else h = dt;
      const t0 = this.profile ? now() : 0;
      if (b.status === 'INITIALISE') {
        b.def.initialise?.();
        b.status = 'DYNAMIC';
      }
      if (b.status === 'STEADY' && b.def.steady) b.def.steady(h);
      else b.def.execute(h);
      b.execCount++;
      if (this.profile) b.cpuMs += now() - t0;
    }
  }
}
