/**
 * Modelkern naar het voorbeeld van D-SPICE / K-Spice: geordende blokken met status en uitvoeringsinterval, threads,
 * tags per blok, serialiseerbare toestand, snapshots/startcondities en de druk-debietnetwerken met convergentiemelding.
 */
import { describe, expect, it } from 'vitest';
import { Model } from '../src/model/core/model';
import { StateRoots, firstDifference, markConstant } from '../src/model/core/state';
import { tagsOf } from '../src/model/core/tags';
import { buildKilnWorld, type KilnWorld } from '../src/controller/kilnWorld';
import { Simulator } from '../src/controller/simulator';

describe('Model: geordende blokken, status, interval en threads', () => {
  it('voert blokken uit per fase in volgorde van toevoegen', () => {
    const m = new Model();
    const log: string[] = [];
    m.add({ tag: 'C1', module: 'X', execute: () => log.push('C1') }, { phase: 'CONTROL' });
    m.add({ tag: 'P1', module: 'X', execute: () => log.push('P1') }, { phase: 'PRE' });
    m.add({ tag: 'Z1', module: 'X', execute: () => log.push('Z1') }, { phase: 'POST' });
    m.add({ tag: 'P2', module: 'X', execute: () => log.push('P2') }, { phase: 'PRE' });
    m.execute(1);
    expect(log).toEqual(['P1', 'P2', 'C1', 'Z1']);
    m.moveBefore('P2', 'P1');
    log.length = 0;
    m.execute(1);
    expect(log).toEqual(['P2', 'P1', 'C1', 'Z1']);
  });
  it('status: bevroren en uit worden overgeslagen, initialiseren gebeurt één keer', () => {
    const m = new Model();
    let n = 0;
    let init = 0;
    const b = m.add({ tag: 'B', module: 'X', execute: () => n++, initialise: () => init++ }, { status: 'INITIALISE' });
    m.execute(1);
    m.execute(1);
    expect([init, n, b.status]).toEqual([1, 2, 'DYNAMIC']);
    m.setStatus('B', 'FROZEN');
    m.execute(1);
    m.setStatus('B', 'OFF');
    m.execute(1);
    expect(n).toBe(2);
  });
  it('eigen interval en thread: het blok rekent met de opgebouwde tijd', () => {
    const m = new Model();
    const seen: number[] = [];
    const thr: number[] = [];
    m.add({ tag: 'SLOW', module: 'X', execute: (dt) => seen.push(dt) }, { interval: 1 });
    m.thread({ name: 'T', interval: 0.5 });
    m.add({ tag: 'T1', module: 'X', execute: (dt) => thr.push(dt) }, { thread: 'T' });
    m.add({ tag: 'T2', module: 'X', execute: (dt) => thr.push(-dt) }, { thread: 'T' });
    for (let i = 0; i < 8; i++) m.execute(0.25);
    expect(seen).toEqual([1, 1]);
    expect(thr).toEqual([0.5, -0.5, 0.5, -0.5, 0.5, -0.5, 0.5, -0.5]);
  });
});

describe('Toestand: twee klassen met dezelfde naam', () => {
  it('herstelt elk object met zijn eigen prototype', () => {
    const A = (() => { class Source { a = 1; f(): string { return 'gas'; } } return Source; })();
    const B = (() => { class Source { b = 2; g(): string { return 'el'; } } return Source; })();
    const roots = new StateRoots();
    const st = { x: new A(), y: new B() };
    roots.add('s', st);
    const img = roots.capture();
    st.x.a = 5;
    st.y.b = 7;
    roots.restore(img.image, img.constants);
    expect([st.x.f(), st.y.g(), st.x.a, st.y.b]).toEqual(['gas', 'el', 1, 2]);
  });
});

describe('Tags per blok', () => {
  class Dev {
    cfg = { cv: 120, stroke: 10 };
    pos = 0.3;
    open = true;
    malf = 0;
    get flow(): number { return this.pos * 2; }
    malfunctions() { return [{ id: 'stick', label: 'Stick' }]; }
    getMalfunction(): number { return this.malf; }
    setMalfunction(_id: string, v: number): void { this.malf = v; }
  }
  it('leidt tagtypes af: parameter, toestand, ingang (malfunctie), uitgang', () => {
    const d = new Dev();
    const t = tagsOf(d);
    const type = (n: string) => t.find((x) => x.name === n)?.type;
    expect([type('cfg.cv'), type('pos'), type('open'), type('malf.stick'), type('flow')]).toEqual(['p', 's', 's', 'i', 'o']);
    t.find((x) => x.name === 'malf.stick')!.set!(1);
    expect(d.malf).toBe(1);
  });
});

describe('Serialiseerbare toestand', () => {
  class Node { p = 1; next: Node | null = null; tbl = new Float64Array([1, 2]); hooks = [() => 1]; }
  it('herstelt in place: identiteit, cycli, Map/Set, typed arrays, functies in lijsten', () => {
    const roots = new StateRoots();
    const a = new Node();
    const b = new Node();
    a.next = b;
    b.next = a;
    const constant = markConstant({ big: [1, 2, 3] });
    const box = { a, m: new Map<string, Node>([['b', b]]), s: new Set(['x']), c: constant, n: NaN, neg: -0, inf: Infinity, u: undefined as number | undefined };
    roots.add('box', box);
    const { image, constants } = roots.capture();
    const hook = a.hooks[0];
    a.p = 9; b.tbl[1] = 7; box.m.set('extra', a); box.s.add('y'); box.n = 1; box.neg = 0; box.inf = 0; box.u = 3; a.hooks.push(() => 2);
    roots.restore(image, constants);
    expect(box.a).toBe(a);
    expect(a.next).toBe(b);
    expect(b.next).toBe(a);
    expect([a.p, b.tbl[1], [...box.m.keys()], [...box.s]]).toEqual([1, 2, ['b'], ['x']]);
    expect(box.m.get('b')).toBe(b);
    expect(Number.isNaN(box.n) && Object.is(box.neg, -0) && box.inf === Infinity && box.u === undefined).toBe(true);
    expect(box.c).toBe(constant);
    expect(a.hooks).toEqual([hook]);
  });
  it('JSON heen en terug geeft dezelfde opname', () => {
    const roots = new StateRoots();
    roots.add('x', { a: [1, { b: new Map([[1, 'z']]) }], t: new Float64Array([NaN, 2]) });
    const { image } = roots.capture();
    const back = JSON.parse(JSON.stringify(image));
    expect(firstDifference(image.roots.x, back.roots.x)).toBeNull();
  });
});

const run = (w: KilnWorld, n: number, dt = 0.25): void => { for (let i = 0; i < n; i++) w.plant.tick(dt); };
const image = (w: KilnWorld) => w.plant.state.capture().image;
const diff = (a: ReturnType<typeof image>, b: ReturnType<typeof image>): string | null => {
  for (const k of Object.keys(a.roots)) {
    const d = firstDifference(a.roots[k], b.roots[k], k);
    if (d) return d;
  }
  return null;
};

describe('Snapshots en startcondities op de installatie', () => {
  const w = buildKilnWorld('cold');
  const p = w.plant;
  p.snapshots.autoInterval = 0;

  it('model bestaat uit benoemde blokken: proces, regelsysteem, terugmeldingen; ketel en FGT in een thread', () => {
    const tags = p.model.blocks().map((b) => b.tag);
    for (const t of ['DCS-OUT', 'FEED', 'KILN', 'BOILER', 'FGT', 'BOILER-OUT', 'DCS-IN', 'FICAS-02001']) expect(tags).toContain(t);
    expect(tags.indexOf('KILN')).toBeLessThan(tags.indexOf('FICAS-02001'));
    expect(tags.indexOf('FICAS-02001')).toBeLessThan(tags.indexOf('DCS-IN'));
    expect(p.model.block('BOILER')!.thread).toBe('WATER-STEAM');
    expect(p.model.threadList()[0].name).toBe('WATER-STEAM');
  });

  it('tags lezen en schrijven met BLOK:tag', () => {
    expect(typeof p.readTag('KILN:drive.rpm')).toBe('number');
    expect(p.writeTag('FICAS-02001:sp', 1234)).toBe(true);
    expect(p.pid('FICAS-02001').sp).toBe(1234);
    expect(p.tagsOf('FICAS-02001').some((t) => t.name === 'sp' && t.type === 's')).toBe(true);
    expect(p.writeTag('BESTAAT-NIET:x', 1)).toBe(false);
  });

  it('laden kan enkel als het model bevroren is; daarna rekent het model exact hetzelfde verder', () => {
    run(w, 40);
    const s = p.snapshots.take('voor');
    run(w, 200);
    const a = image(w);
    const tA = p.clock.elapsed;
    expect(() => p.snapshots.load(s.id)).toThrow(/bevriezen/);
    p.frozen = true;
    p.snapshots.load(s.id);
    p.frozen = false;
    run(w, 200);
    expect(p.clock.elapsed).toBeCloseTo(tA, 9);
    expect(diff(a, image(w))).toBeNull();
  });

  it('historian wordt ingekort en het laden komt in het journaal', () => {
    run(w, 80);
    const s = p.snapshots.take('h');
    run(w, 80);
    p.frozen = true;
    p.snapshots.load(s.id);
    p.frozen = false;
    const ts = p.historian.times;
    expect(ts[ts.length - 1]).toBeLessThanOrEqual(p.clock.now());
    expect(p.journal.records.some((r) => r.module === 'SNAPSHOT' && r.state === 'LOADED')).toBe(true);
  });

  it('ringbuffer, terugspoelen, beschermde startconditie, export/import', () => {
    p.snapshots.ringSize = 3;
    for (let i = 0; i < 5; i++) { run(w, 8); p.snapshots.take(`r${i}`); }
    expect(p.snapshots.list().map((s) => s.name)).toEqual(['r4', 'r3', 'r2']);
    const ic = p.snapshots.saveIc('IC-TEST', true);
    expect(() => p.snapshots.saveIc('IC-TEST')).toThrow(/beschermd/);
    run(w, 40);
    const a = image(w);
    p.frozen = true;
    expect(p.snapshots.backtrack(5)?.name).toBe('r4');
    // export → import → laden geeft dezelfde toestand als de IC
    const json = p.snapshots.exportJson(ic.id);
    const imp = p.snapshots.importJson(json, 'IC-FILE');
    p.snapshots.load(ic.id);
    const fromIc = image(w);
    p.snapshots.load(imp.id);
    expect(diff(fromIc, image(w))).toBeNull();
    p.frozen = false;
    void a;
  });
});

describe('Druk-debietnetwerken: registratie en niet-convergentie', () => {
  it('netwerken zijn geregistreerd; niet-convergentie komt in het journaal en kan het model bevriezen', () => {
    const w = buildKilnWorld('cold');
    const p = w.plant;
    const names = p.networks.list().map((n) => n.name);
    expect(names).toEqual(['FLUE-GAS', `${w.k.kbu.tag}-GAS`, `${w.k.sbu.tag}-GAS`]);
    run(w, 4);
    expect(w.k.net.converged).toBe(true);
    expect(w.k.net.iterations).toBeGreaterThanOrEqual(0);
    w.k.net.settings = { ...w.k.net.settings, maxIterations: 1, tolerance: 1e-30 };
    p.freezeOnNonConvergence = true;
    run(w, 2);
    expect(w.k.net.converged).toBe(false);
    expect(w.k.net.failures).toBeGreaterThan(0);
    expect(p.frozen).toBe(true);
    expect(p.journal.records.some((r) => r.module === 'FLUE-GAS' && r.state === 'NOT CONVERGED')).toBe(true);
  });
});

describe('Simulator: vaste stap en bevriezen', () => {
  it('rekent met een vaste stap van 0,25 s (tot 20×) en 1 s bij 50×; pauze bevriest het model', () => {
    const sim = new Simulator('cold');
    const p = sim.world.plant;
    const t0 = p.clock.elapsed;
    sim.advance(0.1);
    expect(p.clock.elapsed).toBe(t0);
    sim.advance(0.15);
    expect(p.clock.elapsed).toBeCloseTo(t0 + 0.25, 9);
    sim.speed = 20;
    expect(sim.maxStep).toBe(0.25);
    sim.advance(0.1);
    expect(p.clock.elapsed).toBeCloseTo(t0 + 2.25, 9);
    sim.speed = 50;
    expect(sim.maxStep).toBe(1);
    sim.paused = true;
    expect(p.frozen).toBe(true);
    sim.advance(0.1);
    expect(p.clock.elapsed).toBeCloseTo(t0 + 2.25, 9);
    p.tick(1);
    expect(p.clock.elapsed).toBeCloseTo(t0 + 2.25, 9);
  });
});
