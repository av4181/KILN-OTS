/**
 * Regelunits: contract, register, volgorde in het model, uitschakelen door de instructeur (OFF / FROZEN), snapshots,
 * journaal en de scenarioactie.
 */
import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { compileScenario } from '../src/training/script';

const run = (w: ReturnType<typeof buildKilnWorld>, s: number) => { for (let i = 0; i < s * 4; i++) w.plant.tick(0.25); };

describe('regelunits: contract en register', () => {
  const w = buildKilnWorld('hot');
  const p = w.plant;

  it('elke unit is een blok met een naam en omschrijving; vaste volgorde in fase PRE', () => {
    const names = w.units.list().map((u) => u.name);
    expect(names).toEqual(expect.arrayContaining([
      'BASE-CTRL', 'RK-BURNER', 'SCC-BURNER', 'KILN-CTRL', 'SCC-CTRL', 'BFW-CTRL', 'FGT-CTRL', 'BOILER-CTRL', 'ANALYSERS',
      'L-02001-CTRL', 'L-02002-CTRL', 'L-02003A-CTRL', 'L-02003B-CTRL', 'L-04001-CTRL', 'L-04002A-CTRL', 'L-04002B-CTRL', 'FEED-CTRL', 'IDF-CTRL',
    ]));
    expect(names).toHaveLength(18);
    for (const u of w.units.list()) {
      expect(u.description.length).toBeGreaterThan(5);
      for (const b of u.blocks) expect(p.model.block(b)?.def.module).toBe('ControlUnit');
    }
    const pre = p.model.blocks().filter((b) => b.phase === 'PRE').map((b) => b.def.tag);
    expect(pre.slice(0, pre.indexOf('FEED'))).toEqual([
      'BASE-CTRL', 'RK-BURNER', 'SCC-BURNER', 'KILN-CTRL', 'SCC-CTRL', 'BFW-CTRL', 'FGT-CTRL', 'BOILER-CTRL', 'ANALYSERS', 'METEO',
      'L-02001-CTRL', 'L-02002-CTRL', 'L-02003A-CTRL', 'L-02003B-CTRL', 'L-04001-CTRL', 'L-04002A-CTRL', 'L-04002B-CTRL', 'FEED-CTRL', 'IDF-CTRL', 'DCS-OUT',
    ]);
    const post = p.model.blocks().filter((b) => b.phase === 'POST').map((b) => b.def.tag);
    expect(post.indexOf('BFW-CTRL-POST')).toBeLessThan(post.indexOf('DCS-IN'));
    expect(post.indexOf('L-04002B-CTRL-POST')).toBeLessThan(post.indexOf('DCS-IN'));
  });

  it('elke DCS-module hoort bij hoogstens één unit; de units bezitten hun eigen modules', () => {
    const owner = new Map<string, string>();
    for (const u of w.units.list()) for (const m of u.modules) {
      expect(owner.get(m), `${m} bij twee units`).toBeUndefined();
      owner.set(m, u.name);
    }
    expect(owner.get('LICAS-08002')).toBe('BOILER-CTRL');
    expect(owner.get('II-14001')).toBe('IDF-CTRL');
    expect(owner.get('SEQ-02001')).toBe('RK-BURNER');
    expect(owner.get('FSA-12003')).toBe('FGT-CTRL');
    expect(owner.get('LIAS-01001')).toBe('FEED-CTRL');
    expect(owner.get('M-02001')).toBe('KILN-CTRL');
    expect(w.units.get('FGT-CTRL')).toBe(w.fgtu);
  });
});

describe('regelunits: uitschakelen door de instructeur', () => {
  it('OFF: de unitlogica stopt, haar modules rekenen verder; FROZEN: ook de modules staan stil', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    run(w, 5);
    const pre = p.model.block('BOILER-CTRL')!, post = p.model.block('BOILER-CTRL-POST')!, pid = p.model.block('LICAS-08002')!;
    expect(w.units.setStatus('BOILER-CTRL', 'OFF')).toEqual({ ok: true });
    const [a0, b0, c0] = [pre.execCount, post.execCount, pid.execCount];
    run(w, 10);
    expect([pre.execCount - a0, post.execCount - b0]).toEqual([0, 0]);
    expect(pid.execCount - c0).toBe(40);
    expect(w.units.status('BOILER-CTRL')).toBe('OFF');

    w.units.setStatus('BOILER-CTRL', 'FROZEN');
    const lic = p.pid('LICAS-08002');
    const [pv0, c1] = [lic.pv, pid.execCount];
    run(w, 30);
    expect(pid.execCount).toBe(c1);
    expect(lic.pv).toBe(pv0);

    w.units.setStatus('BOILER-CTRL', 'DYNAMIC');
    run(w, 30);
    expect(lic.pv).not.toBe(pv0);
    expect(pid.execCount - c1).toBe(120);
    expect(p.model.block('BOILER-CTRL')!.status).toBe('DYNAMIC');
  });

  it('logica uit heeft echt gevolg: zonder FEED-CTRL start de automatische voedingscyclus niet', () => {
    const started = (status: 'DYNAMIC' | 'OFF'): boolean => {
      const w = buildKilnWorld('hot');
      run(w, 5);
      w.units.setStatus('FEED-CTRL', status);
      w.feedAuto.on = true;
      w.feedAuto.timer = 1e6;
      let ran = false;
      for (let i = 0; i < 120; i++) { run(w, 1); if (w.plant.em('EM-01005').state === 'Running') ran = true; }
      return ran;
    };
    expect(started('DYNAMIC')).toBe(true);
    expect(started('OFF')).toBe(false);
  });

  it('de status zit in de snapshot; journaal; onbekende unit geweigerd', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    run(w, 2);
    w.units.setStatus('IDF-CTRL', 'FROZEN', 'INSTRUCTOR');
    const snap = p.snapshots.take('test');
    w.units.setStatus('IDF-CTRL', 'DYNAMIC', 'INSTRUCTOR');
    expect(w.units.status('IDF-CTRL')).toBe('DYNAMIC');
    p.frozen = true;
    p.snapshots.load(snap.id);
    p.frozen = false;
    expect(w.units.status('IDF-CTRL')).toBe('FROZEN');
    expect(p.model.block('II-14001')!.status).toBe('FROZEN');
    const recs = p.journal.records.filter((r) => r.parameter === 'UNIT');
    expect(recs[0]).toMatchObject({ module: 'IDF-CTRL', state: 'FROZEN', type: 'CHANGE', category: 'INSTRUCTOR' });
    expect(w.units.setStatus('BESTAAT-NIET', 'OFF').ok).toBe(false);
  });

  it('scenarioactie { unit, status } op de tijdlijn', () => {
    const w = buildKilnWorld('hot');
    const def = compileScenario({
      id: 'U1', title: 'unit', level: 'basis', briefing: '', instructorNote: '', maxTime: 600,
      guide: { intro: '', phases: [{ id: 'A', title: 'A', why: '' }], sheet: [], keyTags: [] },
      steps: [],
      timeline: [{ at: 60, label: 'ketellogica valt uit', actions: [{ unit: 'BOILER-CTRL', status: 'OFF' }] }],
    });
    def.setup?.(w);
    def.timeline![0].apply(w, 1);
    expect(w.units.status('BOILER-CTRL')).toBe('OFF');
    expect(w.plant.journal.records.some((r) => r.parameter === 'UNIT' && r.desc2 === 'SCENARIO')).toBe(true);
  });
});
