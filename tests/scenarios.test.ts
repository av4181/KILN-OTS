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
    expect(blockedBefore).toEqual(expect.arrayContaining(['ID fan F-14001 in service (M-14001)', 'Scrubber quench pump running (P-12002-A/B)']));
    const upTo = e.def.actions.findIndex((a) => a.id === 'flame');
    expect(e.results.slice(0, upTo + 1).map((r) => [r.id, r.doneAt !== null])).toEqual(e.def.actions.slice(0, upTo + 1).map((a) => [a.id, true]));
    expect([...e.penaltyHits.keys()]).toEqual([]);
  }, 600000);

  it('K6 wisselende stoomafname: ideale operator haalt alle acties zonder SIS of straf', () => {
    const e = run('K6-STEAMDEMAND', (e, t) => {
      if (t === 1290) e.t.feedAuto.perHour = 8;
      if (t === 2250) e.t.feedAuto.perHour = 12;
      if (t === 2900) e.t.feedAuto.perHour = 16;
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

describe('K7 rondleiding hot plant', () => {
  it('ideale operator: elke stap wordt afgevinkt zonder strafpunten', () => {
    const def = SCENARIOS.find((s) => s.id === 'K7-TOUR')!;
    expect(def.guide?.steps.length).toBe(def.actions.length);
    const e = new ScenarioEngine(def);
    const w = e.t, p = w.plant, n = w.notes;
    const ui = (...k: string[]): void => { for (const x of k) n[`ui:${x}`] = true; };
    const cur = (): string => e.def.actions[e.current]?.id ?? 'END';
    const did = new Set<string>();
    const once = (id: string, f: () => void): void => { if (!did.has(id)) { did.add(id); f(); } };
    const base: Record<string, number> = {};
    let soot = 0;
    for (let t = 0; t < 4 * 3600 && !e.finished; t++) {
      switch (cur()) {
        case 'feed': ui('opened:display:FEED', 'opened:trend:FEED'); break;
        case 'waste': ui('opened:fuels', 'opened:trend:AIR', 'opened:trend:DRUM'); break;
        case 'kiln': ui('opened:display:KILN', 'opened:faceplate:FICAS-02001', 'opened:trend:KILN'); break;
        case 'airup': once('airup', () => { base.air = p.pid('FICAS-02001').pv; p.pid('FICAS-02001').setMode('AUTO'); });
          if (p.pid('FICAS-02001').actual === 'AUTO') p.pid('FICAS-02001').setSp(base.air + 2500); break;
        case 'airdown': p.pid('FICAS-02001').setSp(base.air - 2500); break;
        case 'aircas': p.pid('FICAS-02001').setMode('CAS'); break;
        case 'scc': ui('opened:display:SCC', 'opened:faceplate:AIC-04001', 'opened:trend:SCC'); break;
        case 'sccair': p.pid('AIC-04001').setMode('MAN'); if (p.pid('AIC-04001').actual === 'MAN') p.pid('AIC-04001').setOut(60); break;
        case 'sccauto': p.pid('AIC-04001').setMode('AUTO'); break;
        case 'boiler': ui('opened:display:BOILER', 'opened:trend:DRUM', 'opened:trend:BOILER'); break;
        case 'drumsp': p.pid('PICAS-08001B').setSp(37.5); break;
        case 'drumback': p.pid('PICAS-08001B').setSp(39.5); break;
        case 'export': ui('opened:faceplate:PIC-08008'); break;
        case 'soot': if (soot === 0) { w.boiler.xvSoot.setSp(1); soot = t; } else if (t - soot > 90) w.boiler.xvSoot.setSp(0); break;
        case 'steamt': ui('opened:faceplate:TIC-08012', 'opened:faceplate:FIC-07001'); e.confirm('steamt'); break;
        case 'quench': ui('opened:display:QUENCH', 'opened:faceplate:LIAS-09001', 'opened:trend:QUENCH'); e.confirm('quench'); break;
        case 'reactor': ui('opened:display:REACTOR', 'opened:trend:EMIS', 'opened:faceplate:AIC-16030'); break;
        case 'lime': p.pid('AIC-16030').setSp(30); break;
        case 'limeback': p.pid('AIC-16030').setSp(50); break;
        case 'bhf': ui('opened:display:BHF', 'opened:faceplate:PDIS-11007', 'opened:display:BHFCLEAN'); break;
        case 'clean': once('clean', () => w.fgtu.initiateClean()); break;
        case 'scrub': ui('opened:display:SCRUBBER', 'opened:faceplate:AICA-12004', 'opened:faceplate:AIC-12002', 'opened:trend:SCRUB'); break;
        case 'ph': p.pid('AICA-12004').setSp(7.5); break;
        case 'phback': p.pid('AICA-12004').setSp(7); break;
        case 'spui': p.pid('AIC-12002').setSp(50); break;
        case 'spuiback': p.pid('AIC-12002').setSp(80); break;
        case 'idf': ui('opened:display:IDF', 'opened:faceplate:PIC-02006', 'opened:trend:DRAFT'); break;
        case 'draft': p.pid('PIC-02006').setSp(-2); break;
        case 'draftback': p.pid('PIC-02006').setSp(-1); break;
      }
      p.tick(1);
    }
    expect(e.results.filter((r) => r.doneAt === null).map((r) => r.id)).toEqual([]);
    expect([...e.penaltyHits.keys()]).toEqual([]);
    expect(w.k.fuels.get('SW1').lhv).toBeLessThan(16000); // samenstelling teruggezet
  }, 600000);
});

describe('K9 scrubber in bedrijf', () => {
  it('ideale operator: elke storing wordt opgevangen zonder strafpunten', () => {
    const def = SCENARIOS.find((x) => x.id === 'K9-SCRUBBER')!;
    expect(def.guide?.steps.length).toBe(def.actions.length);
    const e = new ScenarioEngine(def);
    const w = e.t, p = w.plant, n = w.notes;
    const ui = (...k: string[]): void => { for (const x of k) n[`ui:${x}`] = true; };
    const cur = (): string => e.def.actions[e.current]?.id ?? 'END';
    const since: Record<string, number> = {};
    const age = (id: string, t: number): number => t - (since[id] ??= t);
    const seen: string[] = [];
    let emergency = false;
    for (let t = 0; t < 3 * 3600 && !e.finished; t++) {
      const c = cur();
      if (seen[seen.length - 1] !== c) seen.push(c);
      switch (c) {
        case 'over': ui('opened:display:SCRUBBER', 'opened:faceplate:AICA-12004', 'opened:trend:SCRUBOPS'); break;
        case 'limits': e.confirm('limits'); break;
        case 'quench': {
          if (w.fgtu.scrub.emergency.active) emergency = true;
          if (age('quench', t) === 30) { // de operator reageert na een halve minuut
            const b = p.dc('P-12002-B');
            b.local = false;
            b.setSp(1);
            p.dc('P-12002-A').setSp(0);
          }
          break;
        }
        case 'repairA': {
          const v = p.dc('V-12401');
          const lvl = p.ai('LIAS-12002').pv;
          if (lvl < 86 && n['k9:refillSeen'] !== true) v.setSp(1);
          if (lvl >= 86) v.setSp(0);
          break;
        }
        case 'acid': ui('opened:display:REACTOR'); break;
        case 'drift': {
          const pid = p.pid('AICA-12004');
          if (n['k9:driftSeen'] === true && pid.target !== 'MAN') pid.setMode('MAN');
          if (pid.target === 'MAN') pid.setOut(Math.max(3, Number(n['k9:out0'])));
          break;
        }
        case 'driftfix': {
          const pid = p.pid('AICA-12004');
          if (Math.abs(p.ai('AT-12001').pv - p.ai('AT-12004').pv) < 0.1) { pid.setMode('AUTO'); pid.setSp(7); }
          break;
        }
        case 'wrap': e.confirm('wrap'); break;
      }
      p.tick(1);
    }
    expect(seen).toEqual(def.actions.map((a) => a.id));
    expect(emergency).toBe(true);
    expect(e.results.filter((r) => r.doneAt === null).map((r) => r.id)).toEqual([]);
    expect([...e.penaltyHits.keys()]).toEqual([]);
    expect(w.k.fuels.get('SW1').spec.ultimate?.Cl).toBeLessThan(3); // samenstelling teruggezet
    expect(p.ai('AT-12001').fault).toBe('NONE');
  }, 900000);
});


describe('K10 rookgasreiniging', () => {
  it('ideale operator: elke situatie wordt opgevangen zonder strafpunten', () => {
    const def = SCENARIOS.find((x) => x.id === 'K10-FGT')!;
    expect(def.guide?.steps.length).toBe(def.actions.length);
    const e = new ScenarioEngine(def);
    const w = e.t, p = w.plant, n = w.notes;
    const ui = (...k: string[]): void => { for (const x of k) n[`ui:${x}`] = true; };
    const cur = (): string => e.def.actions[e.current]?.id ?? 'END';
    const since: Record<string, number> = {};
    const age = (id: string, t: number): number => t - (since[id] ??= t);
    const seen: string[] = [];
    let probe = 0, probeT = 0, wetMax = 0;
    for (let t = 0; t < 3 * 3600 && !e.finished; t++) {
      const c = cur();
      if (seen[seen.length - 1] !== c) seen.push(c);
      switch (c) {
        case 'over': ui('opened:display:QUENCH', 'opened:faceplate:TICA-09006', 'opened:trend:FGTOPS'); break;
        case 'limits': e.confirm('limits'); break;
        case 'airloss':
          wetMax = Math.max(wetMax, p.ai('LI-09016').pv);
          if (age('airloss', t) === 60) p.pid('TICA-09006').setSp(215);
          break;
        case 'airback': p.pid('TICA-09006').setSp(195); break;
        case 'bagleak': {
          ui('opened:display:BHF');
          if (age('bagleak', t) < 30) break; // eerst het alarm zien
          // compartimenten één voor één afzetten; na 2 min kijken of het stof gezakt is
          if (probeT === 0) { w.fgtu.setCompMode(probe, 'OUT'); probeT = t; }
          else if (t - probeT >= 120 && p.ai('AIA-46043').pv >= 10) { w.fgtu.setCompMode(probe, 'IN'); probe++; probeT = 0; }
          break;
        }
        case 'bagfix': w.fgtu.setCompMode(3, 'IN'); break;
        case 'colder': ui('opened:display:REACTOR'); p.pid('TICA-09006').setSp(170); break;
        case 'back195': p.pid('TICA-09006').setSp(195); break;
        case 'wrap': e.confirm('wrap'); break;
      }
      p.tick(1);
    }
    expect(seen).toEqual(def.actions.map((a) => a.id));
    expect(wetMax).toBeGreaterThan(100); // natte bodem zonder verstuivingslucht
    expect(probe).toBe(3); // compartiment 4 gevonden
    expect(e.results.filter((r) => r.doneAt === null).map((r) => r.id)).toEqual([]);
    expect([...e.penaltyHits.keys()]).toEqual([]);
    expect(w.fgt.qw.inputs.airSet).toBe(w.fgt.cfg.quenchWater.airNom);
    expect(w.fgt.baghouse.getMalfunction('bagLeak4')).toBe(0);
  }, 900000);
});
