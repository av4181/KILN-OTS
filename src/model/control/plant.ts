import { AlarmManager } from './alarms';
import type { AnalogInput } from './ai';
import { SimClock, makeRng } from './clock';
import type { SimContext } from './context';
import type { DiscreteDevice } from './discrete';
import type { EquipmentModule } from './em';
import { Historian } from './historian';
import { Journal } from './journal';
import type { Pid } from './pid';
import type { AlarmDef, SimModule } from './types';
import { CauseEffect, compare, type CeConfig } from './ce';
import { Diagram, type DiagramConfig } from './fb/diagram';
import { OverrideSelector } from './override';
import { Model, type Block, type BlockOpts } from '../core/model';
import { MalfunctionManager } from '../core/malfunctions';
import { SteadyStateIdentifier, type SteadySignal } from '../core/steady';
import { NetworkRegistry, type NetworkReport, type NonConvergence } from '../core/networks';
import { SnapshotManager } from '../core/snapshots';
import { StateRoots, markExcluded } from '../core/state';
import { resolvePath, type Tag, type TagValue } from '../core/tags';
import { SolverStats, withSolverStats, type SolverFailure } from '../core/roots';

export interface UnitDef {
  tag: string;
  description: string;
  area: string;
  modules: string[];
}

export interface NodeStatus {
  name: string;
  type: 'Controller' | 'Workstation';
  primaryOk: boolean;
  secondaryOk: boolean;
}

/**
 * Container voor alle simulatie-objecten van één scenario.
 *
 * Opbouw zoals D-SPICE / K-Spice: `model` is de geordende lijst van blokken (proces- en IO-blokken in fase PRE, de
 * regelmodules in fase CONTROL, terugmeldingen in fase POST); `state` bevat de wortels van de modeltoestand
 * (snapshots); `networks` de druk-debietnetwerken; `snapshots` de ringbuffer en de startcondities.
 */
export class Plant {
  readonly clock = new SimClock();
  readonly journal = new Journal(this.clock);
  readonly alarms = new AlarmManager(this.clock, this.journal);
  readonly historian = new Historian();
  readonly modules = new Map<string, SimModule>();
  readonly units: UnitDef[] = [];
  readonly nodes: NodeStatus[] = [];
  readonly areas: string[] = [];
  readonly ctx: SimContext;
  user = 'OPERATOR';
  /** geordende lijst van blokken */
  readonly model = new Model();
  /** wortels van de serialiseerbare modeltoestand */
  readonly state = new StateRoots();
  /** druk-debietnetwerken (convergentie, Overview | P/F Networks) */
  readonly networks = new NetworkRegistry();
  /** convergentie van alle nulpuntsolvers (core/roots) tijdens de tijdstappen van deze plant */
  readonly solvers = new SolverStats();
  /** snapshots en startcondities (geladen kan enkel als het model bevroren is) */
  readonly snapshots: SnapshotManager;
  /** uitvoeringstoestand van de simulator (geen modeltoestand: een snapshot laden verandert ze niet) */
  private readonly exec = markExcluded({ frozen: false });
  /** model bevroren (Freeze): `tick` rekent niet en de klok staat stil */
  get frozen(): boolean {
    return this.exec.frozen;
  }
  set frozen(v: boolean) {
    this.exec.frozen = v;
  }
  /** bij niet-convergentie van een netwerk het model bevriezen (Runtime error message options = Enabled) */
  freezeOnNonConvergence = false;
  private histAcc = 0;
  private hookSeq = 0;
  private convLog = new Map<string, number>();
  private nodeDefs = new Map<string, AlarmDef>();
  /** regeldiagrammen (functieblokken als configuratie) */
  readonly diagrams = new Map<string, Diagram>();
  /** cause & effect-matrices */
  readonly causeEffects = new Map<string, CauseEffect>();
  /** override-selectors */
  readonly overrides = new Map<string, OverrideSelector>();
  /** storingsbeheer van de instructeur (register, planning met vertraging en ramp) */
  readonly malfunctions = new MalfunctionManager();
  /** stationariteitsbewaking */
  readonly steadyStates = new Map<string, SteadyStateIdentifier>();

  constructor(
    readonly name: string,
    seed = 42,
    area = 'PLANT_AREA_A',
    node = 'CTLR1',
  ) {
    this.ctx = {
      clock: this.clock,
      alarms: this.alarms,
      journal: this.journal,
      rng: makeRng(seed),
      user: () => this.user,
      area,
      node,
    };
    this.alarms.user = () => this.user;
    this.areas.push(area);
    // logboeken lopen niet terug in de tijd; de historian wordt na een herstelling ingekort
    markExcluded(this.journal);
    markExcluded(this.historian);
    this.snapshots = markExcluded(new SnapshotManager(this.state, this.clock, () => this.frozen));
    this.snapshots.afterRestore.push((s) => {
      this.historian.truncateAfter(s.simTime);
      this.journal.add({ type: 'EVENT', category: 'SIMULATOR', module: 'SNAPSHOT', parameter: s.kind.toUpperCase(), state: 'LOADED', desc1: `${s.name} #${s.id}`, desc2: `t = ${Math.round(s.elapsed)} s` });
    });
    this.networks.listeners.push((e) => this.nonConvergence(e));
    this.solvers.onFailure = (f) => this.solverFailure(f);
    this.malfunctions.logger = (tag, id, state, text) =>
      this.journal.add({ type: 'EVENT', category: 'MALFUNCTION', area: this.ctx.area, node: this.ctx.node, module: tag, parameter: id, state, desc1: this.user, desc2: text });
    this.state.add('plant', this);
    this.state.add('rng', (this.ctx.rng as { state?: object }).state ?? {});
  }

  /** niet-convergentie melden: journaalregel (max. één per netwerk per minuut procestijd), optioneel bevriezen */
  private nonConvergence(e: NonConvergence): void {
    const last = this.convLog.get(e.network) ?? -Infinity;
    if (this.clock.elapsed - last >= 60) {
      this.convLog.set(e.network, this.clock.elapsed);
      this.journal.add({ type: 'EVENT', category: 'SIMULATOR', module: e.network, parameter: 'NETWORK', state: 'NOT CONVERGED', desc1: `residual ${e.residual.toExponential(2)} kg/s after ${e.iterations} iterations`, desc2: e.worstNode ? `worst node ${e.worstNode}` : '' });
    }
    if (this.freezeOnNonConvergence) this.frozen = true;
  }

  private solverFailure(f: SolverFailure): void {
    const key = `solver:${f.solver}`;
    const last = this.convLog.get(key) ?? -Infinity;
    if (this.clock.elapsed - last < 60) return;
    this.convLog.set(key, this.clock.elapsed);
    const why = f.reason === 'no-bracket' ? 'no sign change in interval' : f.reason === 'non-finite' ? 'non-finite value' : `${f.iterations} iterations`;
    this.journal.add({ type: 'EVENT', category: 'SIMULATOR', module: f.solver, parameter: 'SOLVER', state: 'NOT CONVERGED', desc1: `${f.method}: ${why}, residual ${f.residual.toExponential(2)}`, desc2: `x = ${f.x.toPrecision(6)}` });
  }

  /** druk-debietnetwerk registreren; niet-convergentie wordt gemeld */
  addNetwork(n: NetworkReport & { onNonConvergence: ((e: NonConvergence) => void) | null }): void {
    this.networks.add(n);
    n.onNonConvergence = (e) => this.networks.report(e);
  }

  /** proces- of hulpblok toevoegen aan het model (fase PRE tenzij anders gevraagd) */
  addBlock(def: Parameters<Model['add']>[0], opts: BlockOpts = {}): Block {
    return this.model.add(def, { phase: 'PRE', ...opts });
  }

  /** alle tags van een blok */
  tagsOf(block: string): Tag[] {
    return this.model.block(block)?.tags() ?? [];
  }
  /**
   * tag lezen: `BLOK:tag` (afgeleide of expliciete tag) of `BLOK:pad.naar[0].veld` (rechtstreeks in het doelobject)
   */
  readTag(address: string): TagValue | undefined {
    const r = this.findTag(address);
    if (r) return r.get();
    const p = this.pathOf(address);
    const v = p ? p.parent[p.key] : undefined;
    return typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? v : undefined;
  }
  /** tag schrijven (zie readTag); geeft false als de tag niet bestaat of niet schrijfbaar is */
  writeTag(address: string, v: TagValue): boolean {
    const r = this.findTag(address);
    if (r) {
      if (!r.set || r.type === 'o') return false;
      r.set(v);
      return true;
    }
    const p = this.pathOf(address);
    if (!p || !(p.key in p.parent)) return false;
    p.parent[p.key] = v;
    return true;
  }
  /**
   * verwijzing naar een tag, één keer opgezocht: voor blokken die elke rekenstap lezen of schrijven (diagrammen,
   * C&E). Geeft null als de tag niet bestaat. Schrijven naar een uitgang (type o) lukt niet.
   */
  tagRef(address: string): { get(): TagValue | undefined; set(v: TagValue): boolean } | null {
    const t = this.findTag(address);
    if (t) return { get: () => t.get(), set: (v) => { if (!t.set || t.type === 'o') return false; t.set(v); return true; } };
    const [b, path] = address.split(':');
    const target = this.model.block(b)?.def.target;
    if (!target || !path) return null;
    const first = resolvePath(target, path);
    if (!first || !(first.key in first.parent)) return null;
    const prim = (v: unknown): v is TagValue => typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string';
    return {
      get: () => { const p = resolvePath(target, path); const v = p ? p.parent[p.key] : undefined; return prim(v) ? v : undefined; },
      set: (v) => { const p = resolvePath(target, path); if (!p || !(p.key in p.parent)) return false; p.parent[p.key] = v; return true; },
    };
  }

  /**
   * regeldiagram toevoegen (functieblokken als JSON, zie fb/diagram.ts). Het diagram wordt een blok in fase CONTROL,
   * na de regelmodules die er al zijn, en zijn uitgangen en parameters zijn tags (`TAG:blok.uitgang`).
   */
  addDiagram(cfg: DiagramConfig, opts: BlockOpts = {}): Diagram {
    if (this.model.block(cfg.tag)) throw new Error(`blok ${cfg.tag} bestaat al`);
    const d = new Diagram(cfg, this);
    this.diagrams.set(d.tag, d);
    this.model.add({ tag: d.tag, module: 'Diagram', description: d.description, execute: (dt) => d.execute(dt), tags: () => d.tags() }, { phase: 'CONTROL', ...opts });
    return d;
  }

  /**
   * cause & effect-matrix toevoegen, als object of als configuratie (oorzaken als tagvergelijking, effecten die naar
   * tags schrijven). Wordt een blok in fase CONTROL; wijzigingen gaan naar het journaal.
   * Tags: `cause.<id>`, `effect.<id>`, `inhibit.<id>` en `override.<id>` (de laatste twee schrijfbaar).
   */
  addCauseEffect(ceOrCfg: CauseEffect | CeConfig, opts: BlockOpts = {}): CauseEffect {
    const ce = ceOrCfg instanceof CauseEffect ? ceOrCfg : this.buildCe(ceOrCfg);
    if (this.model.block(ce.title)) throw new Error(`blok ${ce.title} bestaat al`);
    ce.logger = (kind, id, state, text, reason, user) =>
      this.journal.add({ type: kind === 'INHIBIT' || kind === 'OVERRIDE' || kind === 'RESET' ? 'CHANGE' : 'EVENT', category: 'C&E', area: this.ctx.area, node: this.ctx.node, module: ce.title, parameter: `${kind} ${id}`, state, desc1: user || this.user, desc2: reason ? `${text} – reason: ${reason}` : text });
    this.causeEffects.set(ce.title, ce);
    const tags = (): Tag[] => [
      ...ce.causes.map((c): Tag => ({ name: `cause.${c.id}`, type: 'o', description: c.text, get: () => ce.causeActive(c.id) })),
      ...ce.effects.map((e): Tag => ({ name: `effect.${e.id}`, type: 'o', description: e.text, get: () => ce.effectActive(e.id) })),
      ...ce.causes.map((c): Tag => ({ name: `inhibit.${c.id}`, type: 'i', get: () => ce.inhibited.has(c.id), set: (v) => ce.setInhibit(c.id, Boolean(v)) })),
      ...ce.effects.map((e): Tag => ({ name: `override.${e.id}`, type: 'i', get: () => ce.overridden.has(e.id), set: (v) => ce.setOverride(e.id, Boolean(v)) })),
    ];
    this.model.add({ tag: ce.title, module: 'CauseAndEffect', description: ce.title, execute: (dt) => ce.update(dt), tags }, { phase: 'CONTROL', ...opts });
    return ce;
  }

  private buildCe(cfg: CeConfig): CauseEffect {
    const ce = new CauseEffect(cfg.title);
    const problems: string[] = [];
    for (const e of cfg.effects) ce.addEffect(e.id, e.text ?? e.id, !!e.latch, { explain: e.explain, protected: e.protected });
    for (const c of cfg.causes) {
      let derived: (() => boolean) | undefined;
      if (c.tag) {
        const r = this.tagRef(c.tag);
        if (!r) problems.push(`oorzaak ${c.id}: tag ${c.tag} bestaat niet`);
        else {
          const op = c.op ?? '==', ref = c.value ?? 1;
          derived = () => { const v = r.get(); const x = typeof v === 'boolean' ? (v ? 1 : 0) : typeof v === 'number' ? v : NaN; return compare(x, op, ref); };
        }
      }
      try { ce.addCause(c.id, c.text, c.effects, derived, c.delay, { explain: c.explain, protected: c.protected, tag: c.tag }); } catch (e) { problems.push(`oorzaak ${c.id}: ${(e as Error).message}`); }
    }
    for (const w of cfg.writes ?? []) {
      const r = this.tagRef(w.to);
      if (!r) { problems.push(`effect ${w.effect}: tag ${w.to} bestaat niet`); continue; }
      if (!ce.effects.some((e) => e.id === w.effect)) { problems.push(`schrijfregel: effect ${w.effect} bestaat niet`); continue; }
      ce.actions.push({ effect: w.effect, apply: () => { const cur = r.get(); r.set(typeof cur === 'boolean' ? Boolean(w.value) : Number(w.value)); } });
    }
    if (problems.length) throw new Error(`C&E ${cfg.title}: ${problems.join('; ')}`);
    return ce;
  }

  /** override-selector over regelaars (laagste of hoogste uitgang); blok in fase CONTROL na de regelaars */
  addOverride(tag: string, mode: 'LOW' | 'HIGH', pids: Pid[], opts: BlockOpts = {}): OverrideSelector {
    const o = new OverrideSelector(tag, mode, pids);
    this.overrides.set(tag, o);
    this.model.add({ tag, module: 'SelectSwitch', description: `override ${mode}: ${pids.map((p) => p.tag).join(', ')}`, execute: () => o.execute(), target: o }, { phase: 'CONTROL', ...opts });
    return o;
  }

  /**
   * stationariteitsbewaking op tags (`BLOK:tag` met tolerantie); blok in fase POST.
   * Tags: `steady` en per signaal `range[i]`.
   */
  addSteadyState(tag: string, signals: { address: string; tolerance: number }[], window = 300, interval = 5): SteadyStateIdentifier {
    const sigs: SteadySignal[] = signals.map((x) => {
      const r = this.tagRef(x.address);
      if (!r) throw new Error(`${tag}: tag ${x.address} bestaat niet`);
      return { name: x.address, tolerance: x.tolerance, get: () => { const v = r.get(); return typeof v === 'number' ? v : typeof v === 'boolean' ? +v : NaN; } };
    });
    const ss = new SteadyStateIdentifier(sigs, window, interval);
    this.steadyStates.set(tag, ss);
    this.model.add({ tag, module: 'SteadyStateIdentifier', description: 'stationariteit', execute: (dt) => ss.tick(dt), target: ss }, { phase: 'POST' });
    return ss;
  }

  private findTag(address: string): Tag | undefined {
    const [b, name] = address.split(':');
    return name === undefined ? undefined : this.tagsOf(b).find((t) => t.name === name);
  }
  private pathOf(address: string): ReturnType<typeof resolvePath> {
    const [b, path] = address.split(':');
    const target = this.model.block(b)?.def.target;
    return target && path ? resolvePath(target, path) : null;
  }

  addModule<T extends SimModule>(m: T): T {
    this.modules.set(m.tag, m);
    this.model.add({ tag: m.tag, module: m.kind, description: m.description, execute: (dt) => m.update(dt), target: m }, { phase: 'CONTROL' });
    return m;
  }
  addNode(n: NodeStatus): void {
    this.nodes.push(n);
    this.nodeDefs.set(n.name, {
      module: n.name,
      param: 'COMM',
      description: `${n.type} ${n.name} communication`,
      unit: '',
      area: '',
      node: n.name,
      type: 'HARDWARE',
      priority: 'ADVISORY',
    });
  }
  /** blok in fase PRE (vóór het regelsysteem); `tag` geeft het blok een naam, anders HOOK-PRE-n */
  onPre(f: (dt: number) => void, tag?: string, opts: BlockOpts = {}): Block {
    return this.model.add({ tag: tag ?? `HOOK-PRE-${++this.hookSeq}`, module: 'Hook', execute: f }, { ...opts, phase: 'PRE' });
  }
  /** blok in fase POST (na het regelsysteem) */
  onPost(f: (dt: number) => void, tag?: string, opts: BlockOpts = {}): Block {
    return this.model.add({ tag: tag ?? `HOOK-POST-${++this.hookSeq}`, module: 'Hook', execute: f }, { ...opts, phase: 'POST' });
  }

  mod(tag: string): SimModule | undefined {
    return this.modules.get(tag);
  }
  ai(tag: string): AnalogInput {
    return this.modules.get(tag) as AnalogInput;
  }
  dc(tag: string): DiscreteDevice {
    return this.modules.get(tag) as DiscreteDevice;
  }
  pid(tag: string): Pid {
    return this.modules.get(tag) as Pid;
  }
  em(tag: string): EquipmentModule {
    return this.modules.get(tag) as EquipmentModule;
  }
  unitOf(tag: string): UnitDef | undefined {
    return this.units.find((u) => u.modules.includes(tag));
  }

  /** één tijdstap van `dt` seconden: alle blokken in volgorde, daarna systeemtaken (communicatie, alarmen, klok) */
  tick(dt: number): void {
    if (this.frozen) return;
    this.malfunctions.tick(dt);
    withSolverStats(this.solvers, () => this.model.execute(dt));
    for (const n of this.nodes) {
      const bad = !n.primaryOk || !n.secondaryOk;
      const msg = !n.primaryOk && !n.secondaryOk ? 'Communication lost (both networks)' : !n.primaryOk ? 'Primary network failure' : 'Secondary network failure';
      this.alarms.set({ ...this.nodeDefs.get(n.name)!, priority: !n.primaryOk && !n.secondaryOk ? 'CRITICAL' : 'ADVISORY' }, bad, msg, null);
    }
    this.alarms.housekeeping();
    this.clock.advance(dt);
    this.histAcc += dt;
    while (this.histAcc >= 2) {
      this.histAcc -= 2;
      this.historian.sample(this.clock.now());
    }
    this.snapshots.tick(dt);
  }
}
