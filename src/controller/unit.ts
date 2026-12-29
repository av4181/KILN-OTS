/**
 * Regelunits: één contract voor alle units van de controllerlaag en een register dat ze als blokken in de geordende
 * lijst van het model opneemt (D-SPICE: model = geordende lijst van blokken, met een status per blok).
 *
 * Bouwvorm van elke unit:
 *
 *   buildXxxUnit(ctx: UnitContext, proc: { …procesmodellen… }, ports?: XxxPorts, cfg?: XxxCfg): XxxUnit
 *
 *   ctx    plant en DCS-bouwdoos (dcsKit)
 *   proc   de procesmodellen die de unit bestuurt (kiln, ketel, rookgasreiniging …)
 *   ports  callbacks naar andere units of naar de rest van de installatie, met een benoemd type per unit
 *   cfg    statische instellingen (tags, setpoints) – voor units met meerdere exemplaren of een tweede installatie
 *
 * Elke unit heeft een naam (= blocktag) en implementeert de levenscyclus die ze nodig heeft: pre (DCS-uitgangen →
 * actuatoren, sequenties, vergrendelingen), post (terugmeldingen), initCold/initHot (begintoestand), trip (reden van
 * een trip voor C&E en first-out).
 *
 * De instructeur kan een unit uitschakelen:
 *   OFF     de logica van de unit (pre/post) loopt niet; haar DCS-modules (AI, PID, toestellen) rekenen verder.
 *           Vergrendelingen, sequenties en schrijfacties naar het veld staan stil – "unit buiten dienst".
 *   FROZEN  ook haar DCS-modules staan stil: alle waarden blijven staan – "controller bevroren".
 * De status is de status van de blokken zelf; snapshots nemen ze dus mee.
 */
import type { Block } from '../model/core/model';
import type { Plant } from '../model/control/plant';
import { dcsKit, type DcsKit } from './dcsKit';

export interface UnitContext {
  readonly plant: Plant;
  readonly kit: DcsKit;
}
export function unitContext(plant: Plant): UnitContext {
  return { plant, kit: dcsKit(plant) };
}

/** begintoestand: omgevingstemperatuur en (warm) het rookgas dat de unit ziet */
export interface InitContext {
  tAmb: number;
  flueGas?: { n: ArrayLike<number>; t: number; p?: number };
}

export interface ControlUnit {
  /** blocktag in het model, bv. BOILER-CTRL */
  readonly name: string;
  readonly description: string;
  /** fase PRE: DCS-uitgangen → actuatoren, sequenties, vergrendelingen */
  pre?(dt: number): void;
  /** fase POST: terugmeldingen van het veld */
  post?(dt: number): void;
  initCold?(c: InitContext): void;
  initHot?(c: InitContext): void;
  /** na de inloop van de begintoestand */
  endInit?(): void;
  /** reden van een actieve trip, of null */
  trip?(): string | null;
}

export type UnitStatus = 'DYNAMIC' | 'OFF' | 'FROZEN';

export interface UnitInfo {
  readonly name: string;
  readonly description: string;
  readonly status: UnitStatus;
  /** blokken van de unitlogica (pre/post) */
  readonly blocks: readonly string[];
  /** DCS-modules die de unit aanmaakte */
  readonly modules: readonly string[];
}

interface Entry {
  unit: ControlUnit;
  blocks: Block[];
  modules: string[];
}

export class UnitRegistry {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly plant: Plant) {}

  /** bouwt een unit en noteert welke DCS-modules ze daarbij aanmaakt (voor FROZEN) */
  build<T extends ControlUnit | null>(fn: () => T): T {
    const before = new Set(this.plant.modules.keys());
    const u = fn();
    if (u) this.add(u, [...this.plant.modules.keys()].filter((t) => !before.has(t)));
    return u;
  }

  /** unit opnemen (zonder blokken); modules = de DCS-modules die bij de unit horen */
  add<T extends ControlUnit>(u: T, modules: readonly string[] = []): T {
    if (this.entries.has(u.name)) throw new Error(`unit ${u.name} bestaat al`);
    this.entries.set(u.name, { unit: u, blocks: [], modules: [...modules] });
    return u;
  }

  /**
   * inline unit: logica die (nog) in de wereldopbouw staat, met een naam zodat ze uit te schakelen is. `modules`: de
   * DCS-modules die erbij horen (modules die al bij een andere unit horen, worden overgeslagen)
   */
  inline(name: string, description: string, pre: (dt: number) => void, modules: readonly string[] = []): ControlUnit {
    const owned = new Set([...this.entries.values()].flatMap((e) => e.modules));
    return this.add({ name, description, pre }, modules.filter((t) => !owned.has(t) && this.plant.modules.has(t)));
  }

  /** de pre-blokken van deze units, in deze volgorde, achteraan in fase PRE */
  pre(...us: ControlUnit[]): void {
    for (const u of us) {
      const e = this.entry(u);
      if (!u.pre) throw new Error(`unit ${u.name} heeft geen pre`);
      const f = u.pre.bind(u);
      e.blocks.push(this.plant.model.add({ tag: u.name, module: 'ControlUnit', description: u.description, execute: f }, { phase: 'PRE' }));
    }
  }

  /** de post-blokken van deze units, in deze volgorde, achteraan in fase POST */
  post(...us: ControlUnit[]): void {
    for (const u of us) {
      const e = this.entry(u);
      if (!u.post) throw new Error(`unit ${u.name} heeft geen post`);
      const f = u.post.bind(u);
      e.blocks.push(this.plant.model.add({ tag: `${u.name}-POST`, module: 'ControlUnit', description: `${u.description} – terugmeldingen`, execute: f }, { phase: 'POST' }));
    }
  }

  get<T extends ControlUnit = ControlUnit>(name: string): T | undefined {
    return this.entries.get(name)?.unit as T | undefined;
  }

  status(name: string): UnitStatus {
    const e = this.entries.get(name);
    if (!e) throw new Error(`onbekende unit ${name}`);
    const s = e.blocks[0]?.status;
    return s === 'OFF' || s === 'FROZEN' ? s : 'DYNAMIC';
  }

  /** units met blokken, in rekenvolgorde (het eerste blok van elke unit) */
  list(): UnitInfo[] {
    const pos = new Map(this.plant.model.blocks().map((b, i) => [b, i] as const));
    const order = (e: Entry): number => pos.get(e.blocks[0]) ?? Infinity;
    return [...this.entries.values()].filter((e) => e.blocks.length > 0).sort((a, b) => order(a) - order(b)).map((e) => ({
      name: e.unit.name,
      description: e.unit.description,
      status: this.status(e.unit.name),
      blocks: e.blocks.map((b) => b.def.tag),
      modules: e.modules,
    }));
  }

  /**
   * unit in of buiten dienst zetten (instructeur). OFF: alleen de unitlogica; FROZEN: ook de DCS-modules van de unit.
   * Wordt gemeld in het journaal.
   */
  setStatus(name: string, s: UnitStatus, user = 'INSTRUCTOR'): { ok: boolean; reason?: string } {
    const e = this.entries.get(name);
    if (!e || e.blocks.length === 0) return { ok: false, reason: `Onbekende unit ${name}` };
    const prev = this.status(name);
    if (prev === s) return { ok: true };
    for (const b of e.blocks) b.status = s === 'DYNAMIC' ? 'DYNAMIC' : s;
    for (const tag of e.modules) {
      const b = this.plant.model.block(tag);
      if (b) b.status = s === 'FROZEN' ? 'FROZEN' : 'DYNAMIC';
    }
    const text = s === 'DYNAMIC' ? 'in dienst' : s === 'OFF' ? 'logica buiten dienst' : 'bevroren (logica en modules)';
    const instr = user === 'INSTRUCTOR';
    this.plant.journal.add({ type: instr ? 'CHANGE' : 'EVENT', category: instr ? 'INSTRUCTOR' : 'SIMULATOR', module: name, parameter: 'UNIT', state: s, desc1: `${e.unit.description}: ${text}`, desc2: user });
    return { ok: true };
  }

  private entry(u: ControlUnit): Entry {
    return this.entries.get(u.name) ?? this.entries.get(this.add(u).name)!;
  }
}
