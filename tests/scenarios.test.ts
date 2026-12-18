import { describe, expect, it } from 'vitest';
import { ScenarioEngine } from '../src/training/engine';
import { SCENARIOS } from '../src/training/library';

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

  it('K1 volledige koude opstart: black plant, branderstart geweigerd zonder trek/quench; ideale operator tot de hoofdvlam', () => {
    let blockedBefore: string[] = [];
    const done = (e: ScenarioEngine, id: string): boolean => e.results.find((r) => r.id === id)!.doneAt !== null;
    const e = run('K1-COLDSTART', (e, t) => {
      const p = e.t.plant, w = e.t, n = w.notes;
      if (t === 1) blockedBefore = w.rk.seq.startPermissives.filter((x) => !x.ok).map((x) => x.text);
      if (t === 10) { p.dc('P-07001A').setSp(1); p.pid('LICAS-07003').setMode('AUTO'); }
      if (t === 20) { p.pid('PICA-07007').setMode('AUTO'); p.pid('TICA-07006').setMode('AUTO'); }
      if (t === 30) { p.pid('LICAS-07003').setSp(0); p.pid('PICA-07007').setSp(0.4); p.pid('TICA-07006').setSp(105); }
      if (t === 40) { p.dc('P-07005A').setSp(1); p.pid('FIC-07001').setMode('CAS'); p.pid('LICAS-08002').setMode('AUTO'); }
      if (t === 60) { p.pid('LICAS-08002').setSp(-50); p.pid('PICAS-08001B').setOut(100); }
      if (done(e, 'vent') && !n.b) { n.b = true; p.dc('P-12001-A').setSp(1); p.dc('P-12002-A').setSp(1); p.dc('P-09001-A').setSp(1); }
      if (done(e, 'qw') && !n.c) { n.c = true; p.dc('M-14001').setSp(1); }
      if (done(e, 'idf') && !n.d) { n.d = true; p.pid('PIC-02006').setMode('AUTO'); }
      if (done(e, 'press') && !n.e) { n.e = true; w.fgtu.hgfStart(); }
      if (done(e, 'hgf') && !n.f) { n.f = true; p.dc('M-02002').setSp(1); p.dc('M-02003').setSp(1); p.dc('M-02004').setSp(1); }
      if (n.f && !n.f2 && p.dc('M-02003').pv === 1 && p.pid('SIC-02003').setOut(40).ok) n.f2 = true;
      if (done(e, 'drive') && !n.g) { n.g = true; w.rk.seq.start(); }
    }, 4 * 3600);
    expect(blockedBefore).toEqual(expect.arrayContaining(['ID fan F-14001 in service (M-14001, PID 0014)', 'Scrubber quench pump running (P-12002-A/B, PID 0012)']));
    const upTo = e.def.actions.findIndex((a) => a.id === 'flame');
    expect(e.results.slice(0, upTo + 1).map((r) => [r.id, r.doneAt !== null])).toEqual(e.def.actions.slice(0, upTo + 1).map((a) => [a.id, true]));
    expect([...e.penaltyHits.keys()]).toEqual([]);
  }, 600000);

  it('K6 wisselende stoomafname: ideale operator haalt alle acties zonder SIS of straf', () => {
    const e = run('K6-STEAMDEMAND', (e, t) => {
      if (t === 1290) e.t.feedAuto.perHour = 10;
      if (t === 2250) e.t.feedAuto.perHour = 20;
      if (t === 2900) e.t.feedAuto.perHour = 24;
    }, 3600);
    expect(e.results.map((r) => [r.id, r.doneAt !== null])).toEqual(e.def.actions.map((a) => [a.id, true]));
    expect([...e.penaltyHits]).toEqual([]);
  }, 180000);

  it('K6 zonder ingrijpen: afblaas vangt de turbinetrip op, maar de operatorpunten blijven uit', () => {
    const e = run('K6-STEAMDEMAND', () => {}, 1800);
    expect(e.results.find((r) => r.id === 'vent')?.doneAt).not.toBeNull();
    expect(e.results.find((r) => r.id === 'reduce')?.doneAt).toBeNull();
    expect(e.t.boiler.trip()).toBeNull();
  }, 180000);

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
