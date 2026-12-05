import { describe, expect, it } from 'vitest';
import { ScenarioEngine } from '../src/scenarios/engine';
import { SCENARIOS } from '../src/scenarios/library';

/** "ideale operator": voert de stappen van de gids uit en controleert dat elke stap afgevinkt wordt */
const run = (id: string, ops: (e: ScenarioEngine, t: number) => void, secs: number): ScenarioEngine => {
  const e = new ScenarioEngine(SCENARIOS.find((s) => s.id === id)!);
  for (let t = 0; t < secs && !e.finished; t++) { ops(e, t); e.t.plant.tick(1); }
  return e;
};

describe('geleide scenario\'s', () => {
  it('K1–K3 hebben een gids met één uitlegstap per actie', () => {
    for (const id of ['K1-COLDSTART', 'K2-FEED', 'K3-CHUTEFIRE']) {
      const d = SCENARIOS.find((s) => s.id === id)!;
      expect(d.guide?.steps.length).toBe(d.actions.length);
    }
  });

  it('K2 voeding in dienst: alle stappen afgevinkt', () => {
    const e = run('K2-FEED', (e, t) => {
      const p = e.t.plant;
      if (t === 10) p.dc('M-01001-A').setSp(1);
      if (t === 30) { p.dc('M-01002').setSp(1); p.dc('M-01001').setSp(1); }
      if (e.results[4].doneAt !== null && !e.t.notes.sc) { e.t.notes.sc = true; p.em('EM-01005').run('CYCLE'); }
      if (e.results[5].doneAt !== null) e.t.feedAuto.on = true;
    }, 4800);
    expect(e.results.every((r) => r.doneAt !== null)).toBe(true);
    expect(e.penaltyHits.size).toBe(0);
  });

  it('K3 brand in de chute: alle stappen afgevinkt', () => {
    const e = run('K3-CHUTEFIRE', (e, t) => {
      const p = e.t.plant;
      const a = p.alarms.alarms.get('TIAS-01001/HI_ALM');
      if (a && !a.acked) p.alarms.ack(a.id);
      if (a && !e.t.notes.x) { e.t.notes.x = true; e.t.feedAuto.on = false; p.dc('XV-01042').setSp(1); p.dc('XV-01043').setSp(1); }
      if (t > 900 && p.ai('TIAS-01001').pv < 60 && e.t.feed.fire < 0.05 && e.t.notes.x && !e.t.notes.y) { e.t.notes.y = true; p.dc('XV-01042').setSp(0); p.dc('XV-01043').setSp(0); }
      if (e.t.notes.y && t > 1000 && !e.t.feedAuto.on) { p.dc('M-01001').resetFirstOut(); p.dc('M-01001').setSp(1); e.t.feedAuto.on = true; }
    }, 3600);
    expect(e.results.every((r) => r.doneAt !== null)).toBe(true);
  });
});
