/**
 * Fase 3a: scenarioscripts als configuratie. Uitdrukkingen, acties, foutmeldingen, en het bewijs dat K7 als JSON
 * exact zo verloopt als de oorspronkelijke TypeScript-versie.
 */
import { describe, expect, it } from 'vitest';
import { compileScenario, parseExpr, ScriptError, type ScenarioScript } from '../src/training/script';
import { ScenarioEngine, type World } from '../src/training/engine';
import { K7_SCRIPT, K7_TS } from '../src/training/library';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { k7Bot } from './helpers/k7bot';
import { resetNoise } from '../src/model/process/core/instruments';

/** klein scenario op de koude installatie */
const mini = (over: Partial<ScenarioScript> = {}): ScenarioScript => ({
  id: 'T1', title: 'test', level: 'basis', briefing: '', instructorNote: '', maxTime: 600,
  guide: { intro: '', phases: [{ id: 'A', title: 'A', why: '' }], sheet: [], keyTags: [] },
  steps: [], ...over,
});
const run = (e: ScenarioEngine, s: number, each?: () => void) => {
  for (let i = 0; i < s * 4; i++) { e.t.plant.tick(0.25); if (i % 2 === 1) each?.(); }
};

describe('uitdrukkingen', () => {
  it('ontleedt tags, world-paden, functies, tekst en voorrang', () => {
    expect(parseExpr('1 + 2 * 3 > 6 and not false')).toMatchObject({ k: 'bin', op: 'and' });
    expect(parseExpr('FICAS-02001:target == "CAS"')).toMatchObject({ k: 'bin', op: '==', a: { k: 'tag', v: 'FICAS-02001:target' }, b: { k: 'str', v: 'CAS' } });
    expect(parseExpr('world:boiler.trip()')).toEqual({ k: 'world', path: 'boiler.trip', call: true });
    expect(parseExpr('ema(KILN:kiln.Tg[0], 60) - base(t0)')).toMatchObject({ k: 'bin', op: '-', a: { k: 'fn', name: 'ema' }, b: { k: 'fn', name: 'base', args: [{ k: 'str', v: 't0' }] } });
    expect(parseExpr('peak(peak)')).toMatchObject({ k: 'fn', name: 'peak', args: [{ k: 'str', v: 'peak' }] });
  });
  it('geeft duidelijke fouten', () => {
    expect(() => parseExpr('1 +')).toThrow(ScriptError);
    expect(() => parseExpr('ema(3, 4)')).toThrow(/ema\(\) verwacht een tag/);
    expect(() => parseExpr('min(1)')).toThrow(/2–9 argumenten/);
    expect(() => parseExpr('a ; b')).toThrow(/onbekend teken/);
  });
});

describe('scenarioscript: stappen, acties, strafpunten, fouten', () => {
  it('basis, gefilterde waarde, set, ever/ended, latch, steptime, track, tijdlijn met storing, strafpunt', () => {
    const def = compileScenario(mini({
      steps: [
        { id: 's1', phase: 'A', title: 'Basis en set', doit: '', why: '',
          onStart: [{ set: 'world:notes.y', value: -20 }, { baseline: { lvl: 'world:notes.y' } }, { set: 'TIC-08012:cfg.kp', value: 0.7 }],
          conds: [{ label: 'SP 30 mm hoger dan de basis', expr: 'world:notes.y >= base(lvl) + 30 and TIC-08012:cfg.kp == 0.7' }] },
        { id: 's2', phase: 'A', title: 'Ever en latch', doit: '', why: '',
          conds: [{ label: 'ooit vlag', expr: 'ever(world:notes.flag == 1)' }, { label: 'vlag gezien (latch)', expr: 'world:notes.flag2 == 1', latch: true }, { label: 'tijd', expr: 'steptime() >= 5' }] },
        { id: 's3', phase: 'A', title: 'Track', doit: '', why: '', onStart: [{ track: { hi: 'world:notes.x' }, mode: 'max' }],
          conds: [{ label: 'piek ≥ 7', expr: 'peak(hi) >= 7 and world:notes.x < 3' }] },
      ],
      timeline: [{ at: 1, label: 'lek', actions: [{ malfunction: { tag: 'B-08001', id: 'evapLeak', value: 0.5, ramp: 10 } }] }],
      penalties: [{ id: 'p', text: 'x te hoog', points: 3, when: 'world:notes.x > 8' }],
    }));
    const e = new ScenarioEngine(def);
    const t: World = e.t;
    run(e, 2);
    expect(e.current).toBe(0);
    t.notes.y = 15;
    run(e, 1);
    expect(e.current).toBe(1);
    t.notes.flag = 1;
    t.notes.flag2 = 1;
    run(e, 0.5);
    t.notes.flag = 0;
    t.notes.flag2 = 0;
    run(e, 6);
    expect(e.current).toBe(2);
    for (const x of [1, 7, 9, 2]) { t.notes.x = x; run(e, 1); }
    expect(e.finished).toBe(true);
    expect(e.penaltyHits.has('p')).toBe(true);
    expect(t.ws.boiler.evapLeak).toBe(0.5);
    expect(e.def.guide!.steps[0].conds![0].label).toBe('SP 30 mm hoger dan de basis');
  });
  it('alle configuratiefouten samen; onbekende tags bij de start', () => {
    expect(() => compileScenario(mini({
      steps: [
        { id: 'a', phase: 'X', title: '', doit: '', why: '', conds: [{ label: 'l', expr: '1 +' }] },
        { id: 'a', phase: 'A', title: '', doit: '', why: '', conds: [], onStart: [{ baseline: { k: 'ema(3, 2)' } }] },
      ],
      penalties: [{ id: 'p', text: '', points: 1, when: 'ema(TI-1:pv, x)' }],
    }))).toThrow(/fase X bestaat niet.*verwacht meer.*komt twee keer voor.*ema\(\) verwacht een tag.*tijdconstante moet een getal zijn/);
    const def = compileScenario(mini({ steps: [{ id: 's', phase: 'A', title: '', doit: '', why: '', conds: [{ label: 'x', expr: 'BESTAATNIET:pv > 1 and world:nergens.x' }] }] }));
    expect(() => new ScenarioEngine(def)).toThrow(/onbekende tags BESTAATNIET:pv, world:nergens.x/);
  });
  it('afvalsamenstelling wijzigen en terugzetten', () => {
    const def = compileScenario(mini({
      steps: [
        { id: 'w', phase: 'A', title: '', doit: '', why: '', onStart: [{ waste: 'SW1', lhv: 20, moisture: 12, ash: 8 }], conds: [{ label: 't', expr: 'steptime() >= 1' }] },
        { id: 'r', phase: 'A', title: '', doit: '', why: '', onStart: [{ restoreWaste: 'SW1' }], conds: [{ label: 't', expr: 'steptime() >= 1' }] },
      ],
    }));
    const e = new ScenarioEngine(def);
    const lhv0 = e.t.k.fuels.get('SW1').lhv;
    run(e, 1);
    const lhv1 = e.t.k.fuels.get('SW1').lhv;
    run(e, 3);
    expect(lhv1).not.toBeCloseTo(lhv0, 0);
    expect(e.t.k.fuels.get('SW1').lhv).toBe(lhv0);
  });
});

describe('K7 als scenarioscript', () => {
  it('zelfde teksten, voorwaarden en punten als de TypeScript-versie', () => {
    const a = K7_TS, b = K7_SCRIPT;
    expect(b.actions.map((x) => [x.id, x.text, x.hint, x.why, x.points])).toEqual(a.actions.map((x) => [x.id, x.text, x.hint, x.why, x.points]));
    expect(b.guide!.steps.map((s) => [s.id, s.phase, s.screen, s.caution, s.watch, s.confirm, s.conds!.map((c) => c.label)]))
      .toEqual(a.guide!.steps.map((s) => [s.id, s.phase, s.screen, s.caution, s.watch, s.confirm, s.conds!.map((c) => c.label)]));
    expect(b.guide!.phases).toEqual(a.guide!.phases);
    expect(b.penalties.map((p) => [p.id, p.text, p.points])).toEqual(a.penalties.map((p) => [p.id, p.text, p.points]));
    expect([b.briefing, b.instructorNote, b.maxTime, b.initial]).toEqual([a.briefing, a.instructorNote, a.maxTime, a.initial]);
  });
  it('dezelfde trainee doorloopt beide versies: elke stap op exact dezelfde seconde, zelfde score', () => {
    const go = (def: typeof K7_TS) => {
      resetNoise(); // de meetruis is gedeeld door alle werelden in één proces: beide runs vanaf hetzelfde zaad
      const e = new ScenarioEngine(def, buildKilnWorld('hot'));
      const bot = k7Bot(e);
      while (!e.finished && e.elapsed < 7200) run(e, 30, bot);
      return { done: e.results.map((r) => [r.id, r.doneAt]), score: e.percent, pen: [...e.penaltyHits.keys()], finished: e.finished };
    };
    const ts = go(K7_TS);
    const js = go(K7_SCRIPT);
    expect(ts.finished).toBe(true);
    expect(ts.score).toBe(100);
    expect(js).toEqual(ts);
  }, 600_000);
});
