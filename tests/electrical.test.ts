/**
 * Fase 4 naar K-Spice: elektrische verdeling (net, borden, MCC's, schakelaars) en asynchrone motoren
 * (aanloopstroom, beveiligingen, onderspanning, startbeperking), gekoppeld aan de DCS-toestellen.
 */
import { describe, expect, it } from 'vitest';
import { ElectricalSystem, type ElectricalCfg } from '../src/model/process/electrical/electrical';
import { buildKilnWorld } from '../src/controller/kilnWorld';

function net(extra: Partial<ElectricalCfg> = {}) {
  const cfg: ElectricalCfg = {
    sources: [{ tag: 'GRID', volt: 20000 }],
    buses: [
      { tag: 'MSB', kind: 'Switchboard', volt: 400, from: 'GRID', breaker: 'Q1', ratedA: 1000, z: 0.06 },
      { tag: 'MCC', kind: 'MCC', volt: 400, from: 'MSB', breaker: 'Q2', ratedA: 400, z: 0.02, ocPickup: 1.5, ocDelay: 2 },
    ],
    motors: [
      { tag: 'DOL', bus: 'MCC', kw: 30, volt: 400, start: 'DOL', runup: 4 },
      { tag: 'VSD', bus: 'MCC', kw: 30, volt: 400, start: 'VSD' },
      { tag: 'HV', bus: 'MSB', kw: 75, volt: 400, start: 'DOL', maxStartsHour: 2 },
    ],
    ...extra,
  };
  const el = new ElectricalSystem(cfg);
  const cmd = new Map<string, boolean>();
  for (const m of el.motors.values()) m.command = () => cmd.get(m.cfg.tag) ?? false;
  const run = (s: number) => { for (let i = 0; i < s * 4; i++) el.step(0.25); };
  return { el, cmd, run, m: (t: string) => el.motors.get(t)!, b: (t: string) => el.buses.get(t)! };
}

describe('asynchrone motor', () => {
  it('directe start: 6 × In bij de start, daarna de lastsroom; VSD zonder stroompiek', () => {
    const { cmd, run, m } = net();
    const dol = m('DOL'), vsd = m('VSD');
    expect(dol.ratedA).toBeCloseTo(30000 / (Math.sqrt(3) * 400 * 0.85 * 0.93), 6);
    cmd.set('DOL', true).set('VSD', true);
    run(0.25);
    expect(dol.current / dol.ratedA).toBeGreaterThan(5.5);
    expect(vsd.current / vsd.ratedA).toBeLessThan(1.15);
    run(5);
    expect(dol.current / dol.ratedA).toBeCloseTo(0.8, 6);
  });
  it('beveiligingen: aardfout meteen, fase-uitval thermisch na enkele minuten, geblokkeerde rotor, reset', () => {
    const { cmd, run, m } = net();
    const d = m('DOL');
    cmd.set('DOL', true);
    run(10);
    d.setMalfunction('earthFault', 1);
    run(0.25);
    expect([d.on, d.trip]).toEqual([false, 'Aardfout (50N)']);
    expect(d.reset()).toBe(false);
    d.setMalfunction('earthFault', 0);
    expect(d.reset()).toBe(true);
    cmd.set('DOL', false); run(0.25); cmd.set('DOL', true); run(10);
    d.setMalfunction('phaseLoss', 1);
    run(300);
    expect(d.trip).toBeNull();
    let t = 300;
    while (!d.trip && t < 2000) { run(1); t++; }
    expect(t).toBeGreaterThan(450);
    expect(t).toBeLessThan(700);
    expect(d.trip).toBe('Thermische overbelasting (49)');
    expect(d.reset()).toBe(false); // nog te warm
    d.setMalfunction('phaseLoss', 0);
    cmd.set('DOL', false);
    run(900);
    expect(d.reset()).toBe(true);
    const v = m('VSD');
    v.setMalfunction('lockedRotor', 1);
    cmd.set('VSD', true);
    run(16.5);
    expect(v.trip).toBeNull();
    run(1);
    expect(v.trip).toBe('Geblokkeerde rotor (51LR)');
  });
  it('startbeperking per uur (HS-motor)', () => {
    const { cmd, run, m } = net();
    const hv = m('HV');
    for (let i = 0; i < 2; i++) { cmd.set('HV', true); run(30); cmd.set('HV', false); run(30); }
    expect(hv.startsLastHour).toBe(2);
    expect(hv.unavailable).toBe('Startbeperking: max. 2 starts per uur');
    cmd.set('HV', true); run(5);
    expect(hv.on).toBe(false);
    cmd.set('HV', false);
    run(3600);
    expect(hv.unavailable).toBeNull();
  });
});

describe('net, borden en schakelaars', () => {
  it('spanningsval bij een directe start, overstroom van de inkomende schakelaar', () => {
    const { cmd, run, b, m, el } = net();
    cmd.set('HV', true);
    run(0.5);
    expect(b('MSB').v).toBeLessThan(0.97);
    run(10);
    expect(b('MSB').v).toBeGreaterThan(0.98);
    m('DOL').setMalfunction('overload', 2);
    m('VSD').setMalfunction('overload', 2);
    cmd.set('DOL', true).set('VSD', true);
    run(1);
    // 2 × 0,8 × 2 × In ≈ 3,2 × 57 A ≈ 175 A < 600 A: geen trip; met een geblokkeerde rotor wel
    expect(b('MCC').closed).toBe(true);
    m('DOL').setMalfunction('lockedRotor', 1);
    m('VSD').setMalfunction('lockedRotor', 1);
    cmd.set('DOL', false).set('VSD', false); run(0.5);
    m('VSD').cfg.startFactor = 6;
    cmd.set('DOL', true).set('VSD', true);
    run(3);
    expect(b('MCC').trip).toBe('Overstroom inkomende schakelaar Q2 (51)');
    expect([b('MCC').energised, m('DOL').on]).toEqual([false, false]);
    expect(el.malfunctionables().length).toBe(6);
  });
  it('aardfout op een MCC: inkomende schakelaar open, sluit pas na het wegnemen van de fout', () => {
    const { run, b } = net();
    const mcc = b('MCC');
    mcc.setMalfunction('earthFault', 1);
    run(0.25);
    expect([mcc.closed, mcc.trip, mcc.energised]).toEqual([false, 'Aardfout op het bord (50N)', false]);
    expect(mcc.close()).toBe(false);
    mcc.setMalfunction('earthFault', 0);
    mcc.setMalfunction('open', 0);
    run(0.25);
    expect([mcc.closed, mcc.energised]).toEqual([true, true]);
  });
  it('spanningsdip: contactoren vallen af en blijven af; VSD overbrugt een korte dip, niet een lange', () => {
    const { cmd, run, m, el } = net();
    cmd.set('DOL', true).set('VSD', true);
    run(10);
    const grid = el.sources.get('GRID')!;
    grid.setMalfunction('dipDuration', 0.1);
    grid.setMalfunction('dip', 0.5);
    run(0.25);
    run(2);
    expect([m('DOL').on, m('DOL').dropped, m('VSD').on]).toEqual([false, true, true]);
    expect(m('DOL').unavailable).toMatch(/Onderspanning/);
    cmd.set('DOL', false); run(0.25);
    expect(m('DOL').unavailable).toBeNull();
    grid.setMalfunction('dipDuration', 1);
    grid.setMalfunction('dip', 0.5);
    run(2);
    expect(m('VSD').on).toBe(false);
  });
  it('configuratiefouten', () => {
    expect(() => new ElectricalSystem({ sources: [], buses: [{ tag: 'A', kind: 'MCC', volt: 400, from: 'X', breaker: 'Q', ratedA: 1 }], motors: [{ tag: 'M', bus: 'B', kw: 1, volt: 400, start: 'DOL' }] }))
      .toThrow(/A: voeding X onbekend.*motor M: bord B onbekend/);
  });
});

describe('koppeling met de DCS op de Struga-installatie', () => {
  it('MCC spanningsloos: motor tript met first-out, alarm, start geweigerd met reden; terug na sluiten', () => {
    const w = buildKilnWorld();
    const p = w.plant;
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) p.tick(0.25); };
    expect(w.el.motors.size).toBe(49);
    expect(p.malfunctions.list().filter((x) => x.group === 'Elektrisch').length).toBe(1 + 5 + 49);
    expect(w.k.malfunctionables().map((m) => m.tag)).toEqual(expect.arrayContaining(['GRID-20KV', 'HV-01', 'MSB-01', 'MCC-01', 'MCC-02', 'MCC-03']));
    const pump = p.dc('P-07001A');
    pump.setSp(1);
    run(10);
    expect(pump.pv).toBe(1);
    expect(pump.current).toBeGreaterThan(0);
    p.malfunctions.set('MCC-02', 'open', 1);
    run(1);
    expect([pump.sp, pump.pv, pump.firstOut]).toEqual([0, 0, 'PWR']);
    expect(p.alarms.alarms.get('MCC-02/UV_ALM')?.active).toBe(true);
    const r = pump.setSp(1);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/Geen voeding: MCC-02 spanningsloos/);
    p.malfunctions.set('MCC-02', 'open', 0);
    run(1);
    expect(pump.setSp(1).ok).toBe(true);
    run(10);
    expect(pump.pv).toBe(1);
    expect(p.alarms.alarms.get('MCC-02/UV_ALM')?.active ?? false).toBe(false);
    const ev = p.journal.records.filter((x) => x.category === 'ELECTRICAL').map((x) => `${x.module} ${x.state}`);
    expect(ev).toEqual(expect.arrayContaining(['MCC-02 OPEN', 'MCC-02 CLOSED']));
  });
  it('warme installatie, spanningsdip 0,5 pu 200 ms: directe starters vallen af, frequentieregelaars blijven, branders trippen', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) p.tick(0.25); };
    run(60);
    const on0 = [...w.el.motors.values()].filter((m) => m.on).length;
    p.malfunctions.set('GRID-20KV', 'dip', 0.5);
    run(5);
    const on1 = [...w.el.motors.values()].filter((m) => m.on);
    expect(on1.length).toBeLessThan(on0 - 15);
    expect(w.el.motors.get('M-14001')!.on && w.el.motors.get('M-04001')!.on).toBe(true);
    expect(w.idfu.running()).toBe(true);
    expect(w.seq.tripped).toBe(true);
    expect(p.dc('M-02001').firstOut).toBe('PWR');
  });
});
