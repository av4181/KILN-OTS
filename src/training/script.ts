/**
 * Scenarioscripts als configuratie (de tegenhanger van K-Spice MCL voor training).
 *
 * Een scenario is JSON: briefing, opstartgids (fasen, opstartblad, kernwaarden), stappen met uitleg, acties bij de
 * start van een stap en voorwaarden, strafpunten en een tijdlijn. `compileScenario` maakt er een gewone `ScenarioDef`
 * van, zodat de bestaande engine, de gids en de schermen ongewijzigd blijven.
 *
 * Voorwaarden zijn korte uitdrukkingen:
 *   FICAS-02001:target == "CAS"                       tag van het model (BLOK:veld), tekst tussen aanhalingstekens
 *   ema(FICAS-02001:pv, 120) > base(air0) + 1500      gefilterde waarde (τ 120 s) t.o.v. een basiswaarde van de stap
 *   world:fgtu.cleaning.manualRound                   pad in de wereld; `world:boiler.trip()` roept een functie zonder argumenten op
 *   ui("opened:display:FEED")                         wat de trainee in de HMI deed (geopend scherm, faceplate, trend)
 *   steptime() >= 1200                                seconden sinds het begin van de stap
 *   peak(name)                                        gevolgde maximum- of minimumwaarde (actie `track`)
 *   ever(x)                                           x was sinds de scenariostart ooit waar
 *   ended(x)                                          x was waar en is daarna weer onwaar geworden (bv. een sequentie die afliep)
 *   and, or, not, + − * /, < <= > >= == !=, abs(), min(), max()
 * Een voorwaarde met `latch: true` blijft waar zodra ze één keer waar was (bv. "XV-08005 geopend").
 *
 * Acties (bij de start van een stap of op de tijdlijn):
 *   { "set": "BOILER:inputs.renderingDemand", "value": 0.6 }      tag of world-pad schrijven
 *   { "waste": "SW1", "lhv": 20, "moisture": 12, "ash": 8 }        afvalsamenstelling uit stookwaarde, vocht en as
 *   { "restoreWaste": "SW1" }                                       oorspronkelijke samenstelling terug
 *   { "baseline": { "air0": "ema(FICAS-02001:pv, 120)" } }          basiswaarden vastleggen
 *   { "track": { "peak": "PIC-08008:pv" }, "mode": "max" }          maximum (of minimum) volgen vanaf nu
 *   { "stopTrack": ["peak"] }
 *   { "malfunction": { "tag": "B-08001", "id": "evapLeak", "value": 1, "delay": 120, "ramp": 600 } }
 *   { "unit": "BOILER-CTRL", "status": "OFF" }        regelunit buiten dienst ("DYNAMIC" | "OFF" | "FROZEN")
 *   { "drum": { "fuel": "PKG", "kg": 350 } }          vat aanleveren op de vatenlift C-01001 (de operator laadt het met EM-01001)
 *   { "clearMalfunctions": true }
 */
import type { GuideDef, GuidePhase, GuideStep, ScenarioDef, ScenarioEngine, TimelineEvent, World } from './engine';
import type { TagValue } from '../model/core/tags';
import type { FuelSpec } from '../model/process/thermo/fuel';

// ════════════════════════════════════════════════════════════════════════════════════════════════ JSON-vorm
export type ScriptAction =
  | { set: string; value: number | boolean | string }
  | { waste: string; lhv: number; moisture: number; ash: number }
  | { restoreWaste: string }
  | { baseline: Record<string, string> }
  | { track: Record<string, string>; mode?: 'max' | 'min' }
  | { stopTrack: string[] }
  | { malfunction: { tag: string; id: string; value: number; delay?: number; ramp?: number } }
  | { clearMalfunctions: true }
  | { unit: string; status: 'DYNAMIC' | 'OFF' | 'FROZEN' }
  | { drum: { fuel?: string; kg: number } };

export type ScriptCond =
  | { label: string; expr: string; latch?: boolean }
  | { label?: string; ui: string }
  | { display: string; name?: string }
  | { faceplate: string }
  | { trend: string; title: string };

export interface ScriptStep {
  id: string;
  phase: string;
  title: string;
  doit: string;
  why: string;
  watch?: string[];
  screen?: string;
  caution?: string;
  ref?: string;
  confirm?: boolean;
  points?: number;
  /** tijdvenster t.o.v. de scenariostart [s]; standaard 0 … maxTime */
  from?: number;
  until?: number;
  onStart?: ScriptAction[];
  conds: ScriptCond[];
}

export interface ScenarioScript {
  id: string;
  title: string;
  level: ScenarioDef['level'];
  initial?: 'cold' | 'hot';
  briefing: string;
  instructorNote: string;
  maxTime: number;
  speedHint?: number;
  guide?: { title?: string; strict?: boolean; intro: string; phases: GuidePhase[]; sheet: { label: string; value: string }[]; keyTags: string[] };
  steps: ScriptStep[];
  timeline?: { at: number; label: string; actions: ScriptAction[] }[];
  penalties?: { id: string; text: string; points: number; when: string }[];
}

// ════════════════════════════════════════════════════════════════════════════════════════════════ uitdrukkingen
type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'tag'; v: string }
  | { k: 'world'; path: string; call: boolean }
  | { k: 'fn'; name: string; args: Node[] }
  | { k: 'un'; op: '-' | 'not'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node };

const FUNCS: Record<string, [number, number]> = {
  ema: [2, 2], ever: [1, 1], ended: [1, 1], base: [1, 1], peak: [1, 1], ui: [1, 1], steptime: [0, 0], abs: [1, 1], min: [2, 9], max: [2, 9],
};

export class ScriptError extends Error {}

function tokenize(src: string): string[] {
  const re = /\s*(world:[A-Za-z0-9_.[\]]+(?:\(\))?|[A-Za-z0-9][A-Za-z0-9_-]*:[A-Za-z0-9_.[\]]+|\d+(?:\.\d+)?(?:e[-+]?\d+)?|"[^"]*"|<=|>=|==|!=|[A-Za-z_][A-Za-z0-9_]*|[-+*/()<>,])\s*/y;
  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new ScriptError(`onbekend teken bij "${src.slice(i, i + 12)}"`);
    out.push(m[1]);
    i = re.lastIndex;
  }
  return out;
}

/** uitdrukking ontleden; gooit ScriptError met de plaats van de fout */
export function parseExpr(src: string): Node {
  const tk = tokenize(src);
  let p = 0;
  const peek = (): string | undefined => tk[p];
  const take = (s?: string): string => {
    const t = tk[p];
    if (t === undefined || (s !== undefined && t !== s)) throw new ScriptError(`verwacht ${s ?? 'meer'} in "${src}"`);
    p++;
    return t;
  };
  const or = (): Node => { let a = and(); while (peek() === 'or') { take(); a = { k: 'bin', op: 'or', a, b: and() }; } return a; };
  const and = (): Node => { let a = not(); while (peek() === 'and') { take(); a = { k: 'bin', op: 'and', a, b: not() }; } return a; };
  const not = (): Node => (peek() === 'not' ? (take(), { k: 'un', op: 'not', a: not() }) : cmp());
  const cmp = (): Node => {
    const a = sum();
    const o = peek();
    if (o && ['<', '<=', '>', '>=', '==', '!='].includes(o)) { take(); return { k: 'bin', op: o, a, b: sum() }; }
    return a;
  };
  const sum = (): Node => { let a = prod(); while (peek() === '+' || peek() === '-') { const op = take(); a = { k: 'bin', op, a, b: prod() }; } return a; };
  const prod = (): Node => { let a = unary(); while (peek() === '*' || peek() === '/') { const op = take(); a = { k: 'bin', op, a, b: unary() }; } return a; };
  const unary = (): Node => (peek() === '-' ? (take(), { k: 'un', op: '-', a: unary() }) : primary());
  const primary = (): Node => {
    const t = take();
    if (t === '(') { const e = or(); take(')'); return e; }
    if (/^\d/.test(t) && !t.includes(':')) return { k: 'num', v: Number(t) };
    if (t.startsWith('"')) return { k: 'str', v: t.slice(1, -1) };
    if (t === 'true' || t === 'false') return { k: 'bool', v: t === 'true' };
    if (t.startsWith('world:')) { const call = t.endsWith('()'); return { k: 'world', path: t.slice(6, call ? -2 : undefined), call }; }
    if (t.includes(':')) return { k: 'tag', v: t };
    if (FUNCS[t] && peek() === '(') {
      take('(');
      const args: Node[] = [];
      if (peek() !== ')') { args.push(or()); while (peek() === ',') { take(); args.push(or()); } }
      take(')');
      const [lo, hi] = FUNCS[t];
      if (args.length < lo || args.length > hi) throw new ScriptError(`${t}() verwacht ${lo === hi ? lo : `${lo}–${hi}`} argumenten in "${src}"`);
      if (t === 'ema' && args[0].k !== 'tag' && args[0].k !== 'world') throw new ScriptError(`ema() verwacht een tag in "${src}"`);
      return { k: 'fn', name: t, args };
    }
    // kale naam als argument van base()/peak(): als tekst
    if (/^[A-Za-z_]\w*$/.test(t)) return { k: 'str', v: t };
    throw new ScriptError(`onverwacht "${t}" in "${src}"`);
  };
  const e = or();
  if (p !== tk.length) throw new ScriptError(`onverwacht "${tk[p]}" in "${src}"`);
  return e;
}

/** alle tags en world-paden in een uitdrukking */
function refs(n: Node, out: { tags: Set<string>; world: Set<string> }): void {
  if (n.k === 'tag') out.tags.add(n.v);
  else if (n.k === 'world') out.world.add(n.path);
  else if (n.k === 'fn') n.args.forEach((a) => refs(a, out));
  else if (n.k === 'un') refs(n.a, out);
  else if (n.k === 'bin') { refs(n.a, out); refs(n.b, out); }
}

// ════════════════════════════════════════════════════════════════════════════════════════════════ looptijd
interface Runtime {
  t: World;
  engine: ScenarioEngine | null;
  tags: Map<string, { get(): TagValue | undefined; set(v: TagValue): boolean }>;
  filters: Map<string, { src: Node; tau: number; v: number | null }>;
  base: Map<string, number>;
  tracks: Map<string, { src: Node; mode: 'max' | 'min'; v: number; on: boolean }>;
  latched: Set<string>;
  stepStart: Map<string, number>;
  waste: Map<string, FuelSpec>;
  /** toestand van ever()/ended() per aanroep */
  memo: Map<Node, { seen: boolean; done: boolean }>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function worldPath(t: World, path: string): { parent: Record<string, unknown>; key: string } | null {
  const parts = path.match(/[^.[\]]+/g);
  if (!parts) return null;
  let cur: unknown = t;
  for (let i = 0; i < parts.length - 1; i++) { if (!isObj(cur)) return null; cur = cur[parts[i]]; }
  return isObj(cur) ? { parent: cur, key: parts[parts.length - 1] } : null;
}
function readWorld(t: World, path: string, call: boolean): TagValue | undefined {
  const r = worldPath(t, path);
  if (!r) return undefined;
  let v = r.parent[r.key];
  if (call) {
    if (typeof v !== 'function') return undefined;
    v = (v as (this: unknown) => unknown).call(r.parent);
    if (v === null) return 'null';
  }
  return typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? v : v === null ? 'null' : undefined;
}

const toNum = (v: TagValue | undefined): number => (typeof v === 'number' ? v : typeof v === 'boolean' ? +v : NaN);
const truthy = (v: TagValue | undefined): boolean => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 && !Number.isNaN(v) : v !== undefined && v !== '' && v !== 'null');
const filterKey = (n: Node, tau: number): string => `${n.k === 'tag' ? n.v : n.k === 'world' ? `world:${n.path}` : '?'}|${tau}`;

function evaluate(n: Node, rt: Runtime, stepId: string | null): TagValue | undefined {
  switch (n.k) {
    case 'num': return n.v;
    case 'str': return n.v;
    case 'bool': return n.v;
    case 'tag': return rt.tags.get(n.v)?.get();
    case 'world': return readWorld(rt.t, n.path, n.call);
    case 'un': return n.op === '-' ? -toNum(evaluate(n.a, rt, stepId)) : !truthy(evaluate(n.a, rt, stepId));
    case 'fn': {
      const a = (i: number): TagValue | undefined => evaluate(n.args[i], rt, stepId);
      switch (n.name) {
        case 'ema': {
          const f = rt.filters.get(filterKey(n.args[0], toNum(a(1))));
          return f && f.v !== null ? f.v : toNum(a(0));
        }
        case 'ever': return rt.memo.get(n)?.seen ?? false;
        case 'ended': return rt.memo.get(n)?.done ?? false;
        case 'base': return rt.base.get(String(a(0))) ?? NaN;
        case 'peak': return rt.tracks.get(String(a(0)))?.v ?? NaN;
        case 'ui': return rt.t.notes[`ui:${String(a(0))}`] === true;
        case 'steptime': return stepId !== null && rt.stepStart.has(stepId) ? rt.t.plant.clock.now() / 1000 - rt.stepStart.get(stepId)! : 0;
        case 'abs': return Math.abs(toNum(a(0)));
        case 'min': return Math.min(...n.args.map((_, i) => toNum(a(i))));
        case 'max': return Math.max(...n.args.map((_, i) => toNum(a(i))));
      }
      return undefined;
    }
    case 'bin': {
      if (n.op === 'and') return truthy(evaluate(n.a, rt, stepId)) && truthy(evaluate(n.b, rt, stepId));
      if (n.op === 'or') return truthy(evaluate(n.a, rt, stepId)) || truthy(evaluate(n.b, rt, stepId));
      const x = evaluate(n.a, rt, stepId), y = evaluate(n.b, rt, stepId);
      if (n.op === '==') return typeof x === 'string' || typeof y === 'string' ? String(x) === String(y) : toNum(x) === toNum(y);
      if (n.op === '!=') return typeof x === 'string' || typeof y === 'string' ? String(x) !== String(y) : toNum(x) !== toNum(y);
      const u = toNum(x), v = toNum(y);
      switch (n.op) {
        case '+': return u + v;
        case '-': return u - v;
        case '*': return u * v;
        case '/': return u / v;
        case '<': return u < v;
        case '<=': return u <= v;
        case '>': return u > v;
        case '>=': return u >= v;
      }
      return undefined;
    }
  }
}

// ════════════════════════════════════════════════════════════════════════════════════════════════ compileren
interface CompiledCond { label: string; node: Node; latch: boolean; key: string }

function condOf(c: ScriptCond, stepId: string, i: number): CompiledCond {
  const key = `${stepId}#${i}`;
  if ('expr' in c) return { label: c.label, node: parseExpr(c.expr), latch: !!c.latch, key };
  if ('ui' in c) return { label: c.label ?? `HMI: ${c.ui}`, node: { k: 'fn', name: 'ui', args: [{ k: 'str', v: c.ui }] }, latch: false, key };
  if ('display' in c) return { label: `Scherm ${c.name ?? c.display} geopend`, node: { k: 'fn', name: 'ui', args: [{ k: 'str', v: `opened:display:${c.display}` }] }, latch: false, key };
  if ('faceplate' in c) return { label: `Faceplate ${c.faceplate} geopend`, node: { k: 'fn', name: 'ui', args: [{ k: 'str', v: `opened:faceplate:${c.faceplate}` }] }, latch: false, key };
  return { label: `Trendgroep "${c.title}" geopend`, node: { k: 'fn', name: 'ui', args: [{ k: 'str', v: `opened:trend:${c.trend}` }] }, latch: false, key };
}

/** alle ema()-aanroepen (voor de filters) */
function emas(n: Node, out: { src: Node; tau: number }[]): void {
  if (n.k === 'fn') {
    if (n.name === 'ema') {
      const tau = n.args[1].k === 'num' ? n.args[1].v : NaN;
      if (!Number.isFinite(tau)) throw new ScriptError('ema(): de tijdconstante moet een getal zijn');
      out.push({ src: n.args[0], tau });
    }
    n.args.forEach((a) => emas(a, out));
  } else if (n.k === 'un') emas(n.a, out);
  else if (n.k === 'bin') { emas(n.a, out); emas(n.b, out); }
}

/** alle ever()/ended()-aanroepen */
function memos(n: Node, out: Node[]): void {
  if (n.k === 'fn') { if (n.name === 'ever' || n.name === 'ended') out.push(n); n.args.forEach((a) => memos(a, out)); }
  else if (n.k === 'un') memos(n.a, out);
  else if (n.k === 'bin') { memos(n.a, out); memos(n.b, out); }
}

/** zet een scenarioscript om naar een ScenarioDef; syntaxfouten worden meteen gemeld, onbekende tags bij de start */
export function compileScenario(s: ScenarioScript): ScenarioDef {
  const problems: string[] = [];
  const nodes: Node[] = [];
  const parse = (src: string, where: string): Node => {
    try { const n = parseExpr(src); nodes.push(n); return n; } catch (e) { problems.push(`${where}: ${(e as Error).message}`); return { k: 'bool', v: false }; }
  };
  const ids = new Set<string>();
  const steps = s.steps.map((st) => {
    if (ids.has(st.id)) problems.push(`stap ${st.id} komt twee keer voor`);
    ids.add(st.id);
    if (s.guide && !s.guide.phases.some((p) => p.id === st.phase)) problems.push(`stap ${st.id}: fase ${st.phase} bestaat niet`);
    const conds = st.conds.map((c, i) => {
      try { const cc = condOf(c, st.id, i); nodes.push(cc.node); return cc; } catch (e) { problems.push(`stap ${st.id}, voorwaarde ${i + 1}: ${(e as Error).message}`); return condOf({ label: '?', ui: '?' }, st.id, i); }
    });
    const actions = (st.onStart ?? []).map((a) => compileAction(a, `stap ${st.id}`, parse, problems));
    return { st, conds, actions };
  });
  const timeline = (s.timeline ?? []).map((ev, i) => ({ ev, actions: ev.actions.map((a) => compileAction(a, `tijdlijn ${i + 1}`, parse, problems)) }));
  const penalties = (s.penalties ?? []).map((p) => ({ p, node: parse(p.when, `strafpunt ${p.id}`) }));
  const filterSpecs: { src: Node; tau: number }[] = [];
  for (const n of nodes) {
    try { emas(n, filterSpecs); } catch (e) { problems.push((e as Error).message); }
  }
  const memoNodes: Node[] = [];
  nodes.forEach((n) => memos(n, memoNodes));
  if (problems.length) throw new ScriptError(`scenario ${s.id}: ${problems.join('; ')}`);

  const runtimes = new WeakMap<World, Runtime>();
  const rtOf = (t: World): Runtime => {
    const rt = runtimes.get(t);
    if (!rt) throw new ScriptError(`scenario ${s.id}: niet gestart op deze wereld`);
    return rt;
  };
  const condOk = (rt: Runtime, c: CompiledCond, stepId: string): boolean => {
    if (c.latch && rt.latched.has(c.key)) return true;
    const ok = truthy(evaluate(c.node, rt, stepId));
    if (ok && c.latch) rt.latched.add(c.key);
    return ok;
  };
  const stepDone = (rt: Runtime, i: number, e?: ScenarioEngine): boolean => {
    const { st, conds } = steps[i];
    return conds.every((c) => condOk(rt, c, st.id)) && (!st.confirm || !!e?.confirmed.has(st.id));
  };

  const setup = (t: World): void => {
    const rt: Runtime = { t, engine: null, tags: new Map(), filters: new Map(), base: new Map(), tracks: new Map(), latched: new Set(), stepStart: new Map(), waste: new Map(), memo: new Map() };
    const all = { tags: new Set<string>(), world: new Set<string>() };
    nodes.forEach((n) => refs(n, all));
    for (const st of s.steps) for (const a of st.onStart ?? []) if ('set' in a && !a.set.startsWith('world:')) all.tags.add(a.set);
    for (const ev of s.timeline ?? []) for (const a of ev.actions) if ('set' in a && !a.set.startsWith('world:')) all.tags.add(a.set);
    const missing: string[] = [];
    for (const tag of all.tags) {
      const r = t.plant.tagRef(tag);
      if (r) rt.tags.set(tag, r);
      else missing.push(tag);
    }
    for (const w of all.world) if (!worldPath(t, w)) missing.push(`world:${w}`);
    if (missing.length) throw new ScriptError(`scenario ${s.id}: onbekende tags ${missing.join(', ')}`);
    for (const f of filterSpecs) rt.filters.set(filterKey(f.src, f.tau), { src: f.src, tau: f.tau, v: null });
    for (const m of memoNodes) rt.memo.set(m, { seen: false, done: false });
    runtimes.set(t, rt);
    // elke rekenstap: filters, gevolgde extremen en vergrendelde voorwaarden van de lopende stap bijwerken
    t.plant.onPost((dt: number) => {
      for (const f of rt.filters.values()) {
        const x = toNum(evaluate(f.src, rt, null));
        f.v = f.v === null ? x : f.v + Math.min(1, dt / f.tau) * (x - f.v);
      }
      for (const [m, st] of rt.memo) {
        if (m.k !== 'fn') continue;
        const on = truthy(evaluate(m.args[0], rt, null));
        if (on) st.seen = true;
        else if (st.seen) st.done = true;
      }
      for (const tr of rt.tracks.values()) {
        if (!tr.on) continue;
        const x = toNum(evaluate(tr.src, rt, null));
        if (Number.isNaN(x)) continue;
        tr.v = Number.isNaN(tr.v) ? x : tr.mode === 'max' ? Math.max(tr.v, x) : Math.min(tr.v, x);
      }
      const e = rt.engine;
      if (e && !e.finished) {
        const i = e.current;
        if (i < steps.length && rt.stepStart.has(steps[i].st.id)) for (const c of steps[i].conds) if (c.latch) condOk(rt, c, steps[i].st.id);
      }
    });
  };

  const runActions = (t: World, acts: RunAction[]): void => { const rt = rtOf(t); for (const a of acts) a(rt); };

  const def: ScenarioDef = {
    id: s.id,
    title: s.title,
    level: s.level,
    initial: s.initial,
    setup,
    briefing: s.briefing,
    instructorNote: s.instructorNote,
    timeline: timeline.map(({ ev, actions }): TimelineEvent => ({ at: ev.at, label: ev.label, apply: (t, frac) => { if (frac >= 1) runActions(t, actions); } })),
    actions: steps.map(({ st, actions }, i) => ({
      id: st.id, text: st.title, hint: st.doit, why: st.why, points: st.points ?? 5, from: st.from ?? 0, until: st.until ?? s.maxTime,
      onStart: (t: World) => { const rt = rtOf(t); rt.stepStart.set(st.id, t.plant.clock.now() / 1000); runActions(t, actions); },
      check: (t: World, e?: ScenarioEngine) => { const rt = rtOf(t); if (e) rt.engine = e; return stepDone(rt, i, e); },
    })),
    penalties: penalties.map(({ p, node }) => ({ id: p.id, text: p.text, points: p.points, check: (t: World) => truthy(evaluate(node, rtOf(t), null)) })),
    maxTime: s.maxTime,
    speedHint: s.speedHint,
  };
  if (s.guide) {
    const g: GuideDef = {
      title: s.guide.title, strict: s.guide.strict, intro: s.guide.intro, phases: s.guide.phases, sheet: s.guide.sheet, keyTags: s.guide.keyTags,
      steps: steps.map(({ st, conds }, i): GuideStep => ({
        id: st.id, phase: st.phase, title: st.title, doit: st.doit, why: st.why, watch: st.watch, screen: st.screen, caution: st.caution, ref: st.ref, confirm: st.confirm, points: st.points,
        conds: conds.map((c) => ({ label: c.label, ok: (t: World) => condOk(rtOf(t), c, st.id) })),
        check: (t: World, e: ScenarioEngine) => { const rt = rtOf(t); rt.engine = e; return stepDone(rt, i, e); },
      })),
    };
    def.guide = g;
  }
  return def;
}

type RunAction = (rt: Runtime) => void;

function compileAction(a: ScriptAction, where: string, parse: (src: string, where: string) => Node, problems: string[]): RunAction {
  if ('set' in a) {
    const target = a.set, value = a.value;
    return (rt) => {
      if (target.startsWith('world:')) {
        const r = worldPath(rt.t, target.slice(6));
        if (r) r.parent[r.key] = value;
      } else rt.tags.get(target)?.set(value);
    };
  }
  if ('waste' in a) {
    const { waste, lhv, moisture, ash } = a;
    return (rt) => {
      if (!rt.waste.has(waste)) rt.waste.set(waste, structuredClone(rt.t.k.fuels.get(waste).spec));
      rt.t.k.fuels.setFromLHV(waste, lhv, moisture, ash);
    };
  }
  if ('restoreWaste' in a) {
    const id = a.restoreWaste;
    return (rt) => { const sp = rt.waste.get(id); if (sp) rt.t.k.fuels.set(sp); };
  }
  if ('baseline' in a) {
    const entries = Object.entries(a.baseline).map(([k, src]) => [k, parse(src, `${where}, basis ${k}`)] as const);
    return (rt) => { for (const [k, n] of entries) rt.base.set(k, toNum(evaluate(n, rt, null))); };
  }
  if ('track' in a) {
    const mode = a.mode ?? 'max';
    const entries = Object.entries(a.track).map(([k, src]) => [k, parse(src, `${where}, track ${k}`)] as const);
    return (rt) => { for (const [k, n] of entries) rt.tracks.set(k, { src: n, mode, v: toNum(evaluate(n, rt, null)), on: true }); };
  }
  if ('stopTrack' in a) {
    const keys = a.stopTrack;
    return (rt) => { for (const k of keys) { const tr = rt.tracks.get(k); if (tr) tr.on = false; } };
  }
  if ('malfunction' in a) {
    const m = a.malfunction;
    return (rt) => { rt.t.plant.malfunctions.schedule(m.tag, m.id, m.value, { delay: m.delay, ramp: m.ramp }); };
  }
  if ('clearMalfunctions' in a) return (rt) => rt.t.plant.malfunctions.clearAll();
  if ('drum' in a) {
    const { fuel, kg } = a.drum;
    if (!(kg > 0)) problems.push(`${where}: vatgewicht ${String(kg)} kg`);
    return (rt) => { rt.t.feed.addDrum(fuel ?? rt.t.feed.drumFuel, kg); };
  }
  if ('unit' in a) {
    const { unit, status } = a;
    if (!['DYNAMIC', 'OFF', 'FROZEN'].includes(status)) problems.push(`${where}: unitstatus ${String(status)} (DYNAMIC, OFF of FROZEN)`);
    return (rt) => { rt.t.units.setStatus(unit, status, 'SCENARIO'); };
  }
  problems.push(`${where}: onbekende actie ${JSON.stringify(a)}`);
  return () => {};
}
