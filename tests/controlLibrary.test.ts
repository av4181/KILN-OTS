/**
 * Fase 1: functieblokbibliotheek, regeldiagrammen als configuratie, cause & effect, alarmen
 * (onderdrukken, blokkeren, vergrendelen, vertraging) en PID-uitbreidingen (gain scheduling, error-squared, override).
 */
import { describe, expect, it } from 'vitest';
import { FB_TYPES, createFb, type FbInstance, type Params } from '../src/model/control/fb/blocks';
import { DiagramError } from '../src/model/control/fb/diagram';
import { CauseEffect } from '../src/model/control/ce';
import { Plant } from '../src/model/control/plant';
import { Pid, type PidCfg } from '../src/model/control/pid';
import type { AlarmDef } from '../src/model/control/types';
import { addDemoLogic } from '../src/controller/config/demoLogic';
import { buildKilnWorld } from '../src/controller/kilnWorld';

/** één blok los uitvoeren */
function fb(type: string, params: Params = {}) {
  const f = createFb('X', type, params);
  const spec = FB_TYPES[type];
  return {
    f,
    run(inputs: Record<string, number> = {}, inv: number[] = [], dt = 0.25): FbInstance {
      f.in = { ...spec.inputs, ...inputs };
      f.inv = inv;
      spec.exec(f, dt);
      return f;
    },
  };
}
/** n stappen met dezelfde ingangen; geeft de uitgang `out` per stap */
function series(b: ReturnType<typeof fb>, n: number, inputs: Record<string, number>, o = 'out', dt = 0.25): number[] {
  return Array.from({ length: n }, () => b.run(inputs, [], dt).o[o]);
}

describe('functieblokken: logica en latches', () => {
  it('poorten met inversie per ingang en op de uitgang', () => {
    const tt = (t: string, inv: number[], p: Params = {}) => fb(t, p).run({}, inv).o.out;
    expect([tt('And', [1, 1, 1]), tt('And', [1, 0, 1]), tt('Or', [0, 0, 1]), tt('Nor', [0, 0]), tt('Nand', [1, 1])]).toEqual([1, 0, 1, 1, 0]);
    expect([tt('Xor', [1, 0]), tt('Xor', [1, 1]), tt('Xor', [1, 1, 1])]).toEqual([1, 0, 1]);
    expect(tt('And', [1, 0], { invert: [1] })).toBe(1);
    expect(tt('Or', [0, 0], { invertOutput: true })).toBe(1);
    expect(tt('LogicOperator', [1, 0], { op: 'or' })).toBe(1);
    expect(fb('Invert').run({ in: 0.7 }).o.out).toBe(0);
  });
  it('set/reset: set dominant tegenover reset dominant; flipflop en D-latch', () => {
    const sr = fb('SetReset'), sr2 = fb('SetReset2');
    expect([sr.run({ set: 1, reset: 1 }).o.out, sr2.run({ set: 1, reset: 1 }).o.out]).toEqual([1, 0]);
    expect(sr.run({}).o.out).toBe(1);
    expect(sr.run({ reset: 1 }).o.out).toBe(0);
    const ff = fb('SetResetLatch');
    expect([0, 1, 1, 0, 1, 0].map((x) => ff.run({ in: x }).o.out)).toEqual([0, 1, 1, 1, 0, 0]);
    const d = fb('DLatch');
    d.run({ d: 7, clk: 0 });
    expect(d.run({ d: 7, clk: 1 }).o.out).toBe(7);
    expect(d.run({ d: 9, clk: 1 }).o.out).toBe(7);
  });
});

describe('functieblokken: timers', () => {
  it('in- en uitschakelvertraging', () => {
    const on = fb('TimerOn', { delay: 1 });
    expect(series(on, 5, { in: 1 })).toEqual([0, 0, 0, 1, 1]);
    expect(on.run({ in: 0 }).o.out).toBe(0);
    const off = fb('TimerOff', { delay: 0.5 });
    off.run({ in: 1 });
    expect(series(off, 3, { in: 0 })).toEqual([1, 0, 0]);
  });
  it('puls, vertraagde puls, oscillator, teller en bedrijfsuren', () => {
    const p = fb('PulseDuration', { duration: 0.5 });
    expect([1, 1, 1, 0, 1].map((x) => p.run({ in: x }).o.out)).toEqual([1, 1, 0, 0, 1]);
    const dp = fb('DelayedPulse', { delay: 0.5, duration: 0.5 });
    expect([1, 0, 0, 0, 0, 0].map((x) => dp.run({ in: x }).o.out)).toEqual([0, 0, 1, 1, 0, 0]);
    const osc = fb('Oscillator', { period: 1, onTime: 0.25 });
    expect(series(osc, 8, { enable: 1 })).toEqual([1, 0, 0, 0, 1, 0, 0, 0]);
    const c = fb('Counter', { preset: 2 });
    expect([1, 0, 1, 1, 0].map((x) => c.run({ count: x }).o.done)).toEqual([0, 0, 1, 1, 1]);
    expect(c.run({ reset: 1 }).o.count).toBe(0);
    const t = fb('Timer', { preset: 1 });
    expect(series(t, 4, { run: 1 }, 'done')).toEqual([0, 0, 0, 1]);
  });
});

describe('functieblokken: vergelijken, rekenen, signaal, selectie', () => {
  it('vergelijkers met hysterese', () => {
    const h = fb('CompareHigh', { limit: 100, hysteresis: 5 });
    expect([99, 100, 97, 94].map((x) => h.run({ in: x }).o.out)).toEqual([0, 1, 1, 0]);
    const l = fb('CompareLow', { limit: 10, hysteresis: 2 });
    expect([11, 10, 11.5, 12.5].map((x) => l.run({ in: x }).o.out)).toEqual([0, 1, 1, 0]);
    const s = fb('AnalogSwitch', { on: 8, off: 2 });
    expect([5, 8, 5, 2, 5].map((x) => s.run({ in: x }).o.out)).toEqual([0, 1, 1, 0, 0]);
    expect(fb('CompareInputs', { tolerance: 0.1 }).run({ a: 1.05, b: 1 }).o.eq).toBe(1);
  });
  it('een parameter kan bedraad worden (ingang met dezelfde naam)', () => {
    const h = fb('CompareHigh', { limit: 100 });
    expect(h.run({ in: 60, limit: 50 }).o.out).toBe(1);
  });
  it('rekenen', () => {
    const m = (t: string, inv: number[]) => fb(t).run({}, inv).o.out;
    expect([m('Add', [1, 2, 3]), m('Multiply', [2, 3]), m('Median', [5, 900, 7]), m('Average', [1, NaN, 3]), m('Max', [1, NaN, 3])]).toEqual([6, 6, 7, 2, 3]);
    expect(fb('Division').run({ a: 1, b: 0 }).o).toMatchObject({ out: 0, error: 1 });
    expect(fb('Limit', { lo: 0, hi: 10 }).run({ in: 12 }).o).toMatchObject({ out: 10, high: 1 });
    expect(fb('CurveFit', { x: [0, 50, 100], y: [0, 80, 100] }).run({ in: 75 }).o.out).toBeCloseTo(90);
    expect(fb('ArithmeticOperator', { op: '^' }).run({ a: 2, b: 10 }).o.out).toBe(1024);
    expect(fb('SquareRoot').run({ in: -4 }).o.out).toBe(0);
  });
  it('signaal: ramp, filter, integrator, sample & hold, vertraging, helling', () => {
    const r = fb('Ramp', { rateUp: 2, rateDown: 1 });
    r.run({ in: 0 });
    expect(series(r, 3, { in: 10 }, 'out', 1)).toEqual([2, 4, 6]);
    const lp = fb('LowPassFilter', { tau: 10 });
    lp.run({ in: 0 });
    let y = 0;
    for (let i = 0; i < 400; i++) y = lp.run({ in: 1 }, [], 0.025).o.out;
    expect(y).toBeGreaterThan(0.62);
    expect(y).toBeLessThan(0.64);
    const it = fb('Integrator', { gain: 2 });
    it.run({ in: 0 });
    expect(series(it, 4, { in: 1 }, 'out', 0.5).at(-1)).toBe(4);
    const sh = fb('SampleAndHold');
    sh.run({ in: 3 });
    expect(sh.run({ in: 5, hold: 1 }).o.out).toBe(3);
    const d = fb('TimeStepDelay');
    expect([1, 2, 3].map((x) => d.run({ in: x }).o.out)).toEqual([1, 1, 2]);
    const roc = fb('RateOfChange', { tau: 0 });
    roc.run({ in: 0 }, [], 1);
    expect(roc.run({ in: 5 }, [], 1).o.out).toBe(5);
  });
  it('selectie, split range, stemming met slecht kanaal, startlogica', () => {
    expect(fb('SelectSwitch', { mode: 'LOW' }).run({}, [5, 2, 9]).o).toMatchObject({ out: 2, selected: 1 });
    expect(fb('SelectSwitch', { mode: 'MAN', index: 2 }).run({}, [5, 2, 9]).o.out).toBe(9);
    expect(fb('SplitRange').run({ in: 75 }).o).toMatchObject({ a: 100, b: 50 });
    expect(fb('SplitRange', { aReverse: true }).run({ in: 25 }).o.a).toBe(50);
    const v = (inv: number[], p: Params = {}) => fb('VotingLogic', { m: 2, limit: 1000, badLo: 0, badHi: 1600, ...p }).run({}, inv).o;
    expect(v([1010, 990, 1020])).toMatchObject({ out: 1, votes: 2 });
    expect(v([1010, 990, 980]).out).toBe(0);
    // één kanaal slecht: IGNORE → 1oo2, TRIP → telt als stem
    expect(v([1010, 990, -5])).toMatchObject({ out: 1, bad: 1 });
    expect(v([990, 990, NaN]).out).toBe(0);
    expect(v([1010, 990, NaN], { badMode: 'TRIP' }).out).toBe(1);
    expect(fb('VotingLogic', { m: 2 }).run({}, [1, 0, 1]).o.out).toBe(1);
    const s = fb('StartLogic');
    expect(s.run({ start: 1, permit: 0 }).o).toMatchObject({ run: 0, blocked: 1 });
    s.run({});
    expect(s.run({ start: 1 }).o.run).toBe(1);
    expect(s.run({ trip: 1 }).o).toMatchObject({ run: 0, tripped: 1 });
    s.run({});
    expect(s.run({ start: 1 }).o.run).toBe(0);
    s.run({ reset: 1 });
    s.run({});
    expect(s.run({ start: 1 }).o.run).toBe(1);
  });
  it('elk bloktype heeft een beschrijving en rekent met standaardingangen zonder fout', () => {
    expect(Object.keys(FB_TYPES).length).toBeGreaterThanOrEqual(50);
    for (const [t, spec] of Object.entries(FB_TYPES)) {
      expect(spec.description.length, t).toBeGreaterThan(5);
      const b = fb(t);
      for (let i = 0; i < 3; i++) b.run({}, spec.variadic ? [1, 2, 3] : []);
      for (const o of spec.outputs) expect(typeof b.f.o[o], `${t}.${o}`).toBe('number');
    }
    expect(() => createFb('X', 'Bestaatniet')).toThrow(/onbekend bloktype/);
    expect(() => createFb('X', 'TimerOn', { dealy: 3 })).toThrow(/onbekende parameter dealy/);
  });
});

/** kleine plant met één procesblok om tags te lezen en te schrijven */
function testPlant() {
  const plant = new Plant('TEST');
  const proc = { level: 50, pump: false, sp: 0, text: 'x' };
  plant.addBlock({ tag: 'TANK', module: 'Test', execute: () => {}, target: proc });
  return { plant, proc };
}

describe('regeldiagram als configuratie', () => {
  it('leest tags, rekent in volgorde, schrijft naar tags (boolean en getal) en stelt tags ter beschikking', () => {
    const { plant, proc } = testPlant();
    const d = plant.addDiagram({
      tag: 'LOGIC',
      blocks: [
        { id: 'hi', type: 'CompareHigh', params: { limit: 80, hysteresis: 5 }, in: { in: 'TANK:level' } },
        { id: 'dly', type: 'TimerOn', params: { delay: 0.5 }, in: { in: 'hi' } },
        { id: 'sp', type: 'Multiply', in: { in: ['TANK:level', 2] } },
      ],
      writes: [{ from: 'dly', to: 'TANK:pump' }, { from: 'sp.out', to: 'TANK:sp', onChange: true }],
    });
    plant.tick(0.25);
    expect([proc.pump, proc.sp]).toEqual([false, 100]);
    proc.level = 85;
    for (let i = 0; i < 3; i++) plant.tick(0.25);
    expect(proc.pump).toBe(true);
    expect(plant.readTag('LOGIC:hi.out')).toBe(1);
    // onChange: operator past het doel aan, het diagram overschrijft niet zolang de bron gelijk blijft
    proc.sp = 1;
    plant.tick(0.25);
    expect(proc.sp).toBe(1);
    // parameter aanpassen via een tag
    expect(plant.writeTag('LOGIC:hi.limit', 90)).toBe(true);
    expect(d.fb('hi')!.p.limit).toBe(90);
    proc.level = 86;
    plant.tick(0.25);
    expect(plant.readTag('LOGIC:hi.out')).toBe(1); // hysterese: 86 > 90 − 5
    proc.level = 84;
    plant.tick(0.25);
    expect(plant.readTag('LOGIC:hi.out')).toBe(0);
  });
  it('terugkoppeling: een verwijzing naar een later blok leest de vorige rekenstap', () => {
    const { plant } = testPlant();
    plant.addDiagram({
      tag: 'CNT',
      blocks: [
        { id: 'sum', type: 'Add', in: { in: ['hold', 1] } },
        { id: 'hold', type: 'SampleAndHold', in: { in: 'sum' } },
      ],
    });
    for (let i = 0; i < 4; i++) plant.tick(0.25);
    expect(plant.readTag('CNT:sum.out')).toBe(4);
  });
  it('schrijft alleen als `when` waar is', () => {
    const { plant, proc } = testPlant();
    plant.addDiagram({ tag: 'W', blocks: [{ id: 'k', type: 'Parameter', params: { value: 42 } }, { id: 'en', type: 'Parameter', params: { value: 0 } }], writes: [{ from: 'k', to: 'TANK:sp', when: 'en' }] });
    plant.tick(0.25);
    expect(proc.sp).toBe(0);
    plant.writeTag('W:en.value', 1);
    plant.tick(0.25);
    expect(proc.sp).toBe(42);
  });
  it('alle fouten in de configuratie worden samen gemeld', () => {
    const { plant } = testPlant();
    let err: DiagramError | null = null;
    try {
      plant.addDiagram({
        tag: 'BAD',
        blocks: [
          { id: 'a', type: 'Nope' },
          { id: 'b', type: 'TimerOn', in: { in: 'TANK:bestaatniet', foo: 1 } },
          { id: 'c', type: 'And', in: { in: ['b.blub', 'z'] } },
          { id: 'c', type: 'Or' },
        ],
        writes: [{ from: 'b', to: 'TANK:nergens' }],
      });
    } catch (e) {
      err = e as DiagramError;
    }
    expect(err).toBeInstanceOf(DiagramError);
    const text = err!.problems.join('\n');
    for (const s of ['onbekend bloktype Nope', 'tag TANK:bestaatniet bestaat niet', 'geen ingang of parameter foo', 'geen uitgang blub', 'blok z bestaat niet', 'twee keer', 'TANK:nergens']) expect(text).toContain(s);
    expect(plant.model.block('BAD')).toBeUndefined();
  });
  it('de toestand van de blokken gaat mee in een snapshot', () => {
    const { plant, proc } = testPlant();
    plant.addDiagram({ tag: 'T', blocks: [{ id: 't', type: 'Timer', params: { preset: 100 }, in: { run: 1 } }] });
    for (let i = 0; i < 8; i++) plant.tick(0.25);
    const snap = plant.snapshots.take('x');
    for (let i = 0; i < 8; i++) plant.tick(0.25);
    expect(plant.readTag('T:t.elapsed')).toBe(4);
    plant.frozen = true;
    plant.snapshots.load(snap.id);
    expect(plant.readTag('T:t.elapsed')).toBe(2);
    expect(proc.level).toBe(50);
  });
});

describe('cause & effect', () => {
  it('zonder update() werkt de matrix zoals voorheen', () => {
    let hot = false;
    const ce = new CauseEffect('C').addEffect('E1', 'stop').addCause('C1', 'te heet', ['E1'], () => hot);
    expect(ce.effectActive('E1')).toBe(false);
    hot = true;
    expect([ce.effectActive('E1'), ce.firstCause('E1')]).toEqual([true, 'te heet']);
  });
  it('vertraging, inhibit, vergrendeling, reset, override, first-out in de tijd en journaal', () => {
    const { plant, proc } = testPlant();
    const ce = plant.addCauseEffect({
      title: 'CE-1',
      effects: [{ id: 'STOP', text: 'Pomp stop', latch: true }, { id: 'ALARM', text: 'Claxon' }],
      causes: [
        { id: 'HI', text: 'Niveau hoog', tag: 'TANK:level', op: '>', value: 80, delay: 1, effects: ['STOP', 'ALARM'] },
        { id: 'ESD', text: 'Noodstop', effects: ['STOP'] },
      ],
      writes: [{ effect: 'STOP', to: 'TANK:pump', value: false }],
    });
    proc.pump = true;
    proc.level = 90;
    plant.tick(0.25);
    expect(ce.effectActive('STOP')).toBe(false); // vertraging 1 s
    for (let i = 0; i < 4; i++) plant.tick(0.25);
    expect([ce.effectActive('STOP'), proc.pump]).toEqual([true, false]);
    ce.setManual('ESD', true);
    plant.tick(0.25);
    expect(ce.firstCause('STOP')).toBe('Niveau hoog'); // first-out: eerst actief, niet eerst in de lijst
    // vergrendeld: blijft na het wegvallen van de oorzaken; reset lukt pas als geen oorzaak meer actief is
    proc.level = 50;
    plant.tick(0.25);
    expect(ce.reset('STOP')).toBe(false);
    ce.setManual('ESD', false);
    plant.tick(0.25);
    expect([ce.effectActive('STOP'), ce.effectActive('ALARM')]).toEqual([true, false]);
    expect(ce.firstCause('STOP')).toBe('Niveau hoog');
    expect(ce.resetAll()).toEqual([]);
    plant.tick(0.25);
    expect(ce.effectActive('STOP')).toBe(false);
    // inhibit: oorzaak genegeerd; override: effect geforceerd inactief (ook als tag)
    plant.writeTag('CE-1:inhibit.HI', true);
    proc.level = 95;
    for (let i = 0; i < 8; i++) plant.tick(0.25);
    expect(plant.readTag('CE-1:effect.ALARM')).toBe(false);
    ce.setInhibit('HI', false);
    ce.setOverride('ALARM', true);
    for (let i = 0; i < 8; i++) plant.tick(0.25);
    expect([ce.effectActive('STOP'), ce.effectActive('ALARM')]).toEqual([true, false]);
    const log = plant.journal.records.filter((r) => r.module === 'CE-1').map((r) => `${r.parameter} ${r.state}`);
    for (const s of ['CAUSE HI ACTIVE', 'EFFECT STOP ACTIVE', 'RESET STOP DONE', 'INHIBIT HI ON', 'OVERRIDE ALARM ON']) expect(log).toContain(s);
  });
  it('configuratiefouten worden gemeld', () => {
    const { plant } = testPlant();
    expect(() => plant.addCauseEffect({ title: 'X', effects: [{ id: 'E' }], causes: [{ id: 'C', text: 'c', tag: 'TANK:nope', effects: ['E', 'F'] }] })).toThrow(/TANK:nope.*unknown effect F/);
  });
});

describe('analoge alarmen (onderdrukken, blokkeren, vergrendelen, vertraging)', () => {
  const def = (extra: Partial<AlarmDef> = {}): AlarmDef => ({ module: 'TI-1', param: 'HI_ALM', description: 'test', unit: 'U', area: 'A', node: 'N', type: 'PROCESS', priority: 'WARNING', ...extra });
  const run = (plant: Plant, seconds: number, cond: boolean, d: AlarmDef) => {
    for (let t = 0; t < seconds; t += 0.25) { plant.clock.advance(0.25); plant.alarms.set(d, cond, 'msg', 1); }
  };
  it('in- en uitschakelvertraging', () => {
    const plant = new Plant('A');
    const d = def({ onDelay: 2, offDelay: 1 });
    run(plant, 1.75, true, d);
    expect(plant.alarms.alarms.get('TI-1/HI_ALM')?.active ?? false).toBe(false);
    run(plant, 0.5, true, d);
    expect(plant.alarms.alarms.get('TI-1/HI_ALM')!.active).toBe(true);
    run(plant, 0.5, false, d);
    expect(plant.alarms.alarms.get('TI-1/HI_ALM')!.active).toBe(true);
    run(plant, 0.75, false, d);
    expect(plant.alarms.alarms.get('TI-1/HI_ALM')!.active).toBe(false);
  });
  it('vergrendeld alarm blijft tot reset', () => {
    const plant = new Plant('A');
    const d = def({ latch: true });
    run(plant, 0.25, true, d);
    run(plant, 0.25, false, d);
    const a = plant.alarms.alarms.get('TI-1/HI_ALM')!;
    expect([a.active, a.latched]).toEqual([true, true]);
    plant.alarms.ack(a.id);
    expect(plant.alarms.alarms.has(a.id)).toBe(true);
    expect(plant.alarms.resetLatch(a.id)).toBe(true);
    expect(plant.alarms.alarms.has(a.id)).toBe(false);
  });
  it('onderdrukken verbergt maar blijft werken; blokkeren negeert de conditie', () => {
    const plant = new Plant('A');
    const d = def();
    plant.alarms.suppress('TI-1/HI_ALM', true);
    run(plant, 0.25, true, d);
    expect(plant.alarms.alarms.get('TI-1/HI_ALM')!.active).toBe(true);
    expect(plant.alarms.visible().length).toBe(0);
    plant.alarms.suppress('TI-1/HI_ALM', false);
    expect(plant.alarms.visible().length).toBe(1);
    plant.alarms.disable('TI-1/HI_ALM', true);
    run(plant, 0.25, true, d);
    expect(plant.alarms.alarms.get('TI-1/HI_ALM')?.active ?? false).toBe(false);
    const states = plant.journal.records.filter((r) => r.module === 'TI-1').map((r) => r.state);
    for (const s of ['SUPPRESSED', 'UNSUPPRESSED', 'DISABLED']) expect(states).toContain(s);
  });
});

describe('PID-uitbreidingen en override-regeling', () => {
  /** eerste-orde proces: y' = (K·u − y)/tau */
  function loop(cfg: Partial<PidCfg> = {}, sp = 50) {
    const plant = new Plant('P');
    const proc = { y: 0 };
    const pid = new Pid(plant.ctx, 'TIC-1', 'test', 'U', 'degC', 0, 100, () => ({ pv: proc.y, status: 'GOOD' }), [], { kp: 1, ti: 20, direct: false, ...cfg }, { sp, out: 0, mode: 'AUTO' });
    plant.addBlock({ tag: 'PROC', module: 'Test', execute: (dt) => { proc.y += ((pid.out - proc.y) * dt) / 10; }, target: proc });
    plant.addModule(pid);
    return { plant, proc, pid };
  }
  it('zonder opties is kpNow exact kp', () => {
    const { plant, pid } = loop();
    for (let i = 0; i < 20; i++) plant.tick(0.25);
    expect(pid.kpNow).toBe(1);
  });
  it('gain scheduling en error-squared', () => {
    let load = 0;
    const a = loop({ kpSchedule: { x: [0, 100], kp: [0.5, 2.5], source: () => load } });
    load = 50;
    a.plant.tick(0.25);
    expect(a.pid.kpNow).toBeCloseTo(1.5);
    const b = loop({ errSquared: true }, 50);
    b.plant.tick(0.25);
    const far = b.pid.kpNow;
    for (let i = 0; i < 2000; i++) b.plant.tick(0.25);
    expect(far).toBeGreaterThan(0.4);
    expect(b.pid.kpNow).toBeLessThan(0.1);
    expect(Math.abs(b.proc.y - 50)).toBeLessThan(5);
  });
  it('override LOW: limietregelaar neemt stootvrij over, zonder windup van de niet-geselecteerde', () => {
    const plant = new Plant('O');
    const proc = { p: 0, amps: 0, valve: 0 };
    const mk = (tag: string, pv: () => number, sp: number) =>
      plant.addModule(new Pid(plant.ctx, tag, tag, 'U', 'x', 0, 100, () => ({ pv: pv(), status: 'GOOD' }), [], { kp: 0.5, ti: 10, direct: false }, { sp, out: 0, mode: 'AUTO' }));
    // druk wil 60 → klep ~60 %; stroom stijgt met de klep (amps = 1.2 × klep), limiet 50 → klep ~42 %
    const pic = mk('PIC', () => proc.p, 60);
    const iic = mk('IIC', () => proc.amps, 50);
    const sel = plant.addOverride('PY', 'LOW', [pic, iic]);
    plant.addBlock({ tag: 'PROC', module: 'Test', target: proc, execute: (dt) => { proc.valve = sel.out; proc.p += ((proc.valve - proc.p) * dt) / 5; proc.amps += ((1.2 * proc.valve - proc.amps) * dt) / 5; } }, { phase: 'POST' });
    let maxStep = 0;
    let prev = sel.out;
    for (let i = 0; i < 4000; i++) {
      plant.tick(0.25);
      maxStep = Math.max(maxStep, Math.abs(sel.out - prev));
      prev = sel.out;
    }
    expect(sel.selectedTag).toBe('IIC');
    expect(proc.amps).toBeCloseTo(50, 0);
    expect(pic.overridden).toBe(true);
    // geen windup: de drukregelaar staat op de geselecteerde uitgang, niet op 100 %
    expect(Math.abs(pic.out - sel.out)).toBeLessThan(1);
    // limiet omhoog → drukregelaar neemt terug over, stootvrij
    iic.setSp(90);
    maxStep = 0;
    for (let i = 0; i < 4000; i++) { plant.tick(0.25); maxStep = Math.max(maxStep, Math.abs(sel.out - prev)); prev = sel.out; }
    expect(sel.selectedTag).toBe('PIC');
    expect(proc.p).toBeCloseTo(60, 0);
    expect(maxStep).toBeLessThan(5);
  });
});

describe('voorbeeldlogica op de installatie', () => {
  it('laadt zonder fouten, rekent op echte tags en spreekt de C&E aan', () => {
    const world = buildKilnWorld();
    const plant = world.plant;
    addDemoLogic(plant);
    for (let i = 0; i < 4 * 70; i++) plant.tick(0.25);
    const pv = ['TI-04001A', 'TI-04001B', 'TI-04001C'].map((t) => Number(plant.readTag(`${t}:pv`))).sort((a, b) => a - b);
    expect(Number(plant.readTag('DEMO-SCC:med.out'))).toBeCloseTo(pv[1], 6);
    // koude installatie: SCC onder 850 °C, na 60 s vertraging → afvalvoeding stop, vergrendeld
    const ce = plant.causeEffects.get('DEMO-CE')!;
    expect(ce.effectActive('FEED_STOP')).toBe(true);
    expect(ce.firstCause('FEED_STOP')).toBe('SCC-temperatuur onder 850 °C');
    expect(plant.readTag('DEMO-CE:effect.SBU_MIN')).toBe(false);
  });
});
