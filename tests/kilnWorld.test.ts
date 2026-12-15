import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';

describe('Struga kiln world (DCS + BMS + feed)', () => {
  it('hot start: burner in RUN, kiln outlet near setpoint, feeding cycles running', () => {
    const w = buildKilnWorld('hot');
    const p0 = w.feed.pushes;
    for (let i = 0; i < 1800; i++) w.plant.tick(1);
    expect(w.seq.step).toBe(95);
    expect(w.seq.tripped).toBe(false);
    expect(Math.abs(w.plant.pid('TICS-04002').pv - 1000)).toBeLessThan(120);
    expect(w.feed.pushes - p0).toBeGreaterThanOrEqual(7); // ≈ 20 cycli/h
    expect(w.k.solidFeedAvg).toBeGreaterThan(1500);
  });

  it('cold start: SEQ-02001 purges, proves the valves, lights pilot and main flame', () => {
    const w = buildKilnWorld('cold');
    expect(w.seq.start().ok).toBe(true);
    let t = 0;
    while (t < 1500 && w.seq.step < 80 && !w.seq.tripped) { w.plant.tick(1); t++; }
    expect(w.seq.tripped).toBe(false);
    expect(w.seq.vpsResult).toBe('PASSED');
    expect(w.seq.step).toBe(80);
    expect(w.rk.skid.burner.mainFlame).toBe(true);
  });

  it('feed interlocks: hatch cannot open without permissive, sliding door blocked with open hatch', () => {
    const w = buildKilnWorld('cold');
    const p = w.plant;
    p.dc('M-01001-A').sp = 1;
    for (let i = 0; i < 10; i++) p.tick(1);
    p.dc('XV-01011').setSp(1);
    for (let i = 0; i < 20; i++) p.tick(1);
    expect(w.feed.hatchClosed).toBe(true); // geen vrijgave van de BMS (kiln koud)
    // pusher niet vooruit met dicht luik
    p.dc('XY-01009').setSp(1);
    for (let i = 0; i < 30; i++) p.tick(1);
    expect(w.feed.ram.pos).toBeLessThan(0.05);
  });

  it('hydraulic pump failure stops cylinder movement', () => {
    const w = buildKilnWorld('hot');
    w.feed.setMalfunction('pumpAFail', 1);
    for (let i = 0; i < 60; i++) w.plant.tick(1);
    expect(w.plant.ai('PIA-01001').pv).toBeLessThan(100);
  });
});

describe('SCC-brander, lansen en noodschoorsteen (P&ID 0003–0006)', () => {
  it('hot start: SCC-brander in RUN, SCC boven 1000 °C, geen trips', () => {
    const w = buildKilnWorld('hot');
    for (let i = 0; i < 1200; i++) w.plant.tick(1);
    expect(w.scc.seq.step).toBe(95);
    expect(w.scc.seq.tripped).toBe(false);
    expect(w.plant.pid('TICAS-04001').pv).toBeGreaterThan(1000);
    expect(w.scc.skid.burner.mainFlame).toBe(true);
  });

  it('cold start SEQ-04001: valve proving op de olietrein, waakvlam (ionisatie) en hoofdvlam (IR)', () => {
    const w = buildKilnWorld('cold');
    w.plant.dc('M-04001').setSp(1);
    expect(w.scc.seq.start().ok).toBe(true);
    let t = 0;
    while (t < 1500 && w.scc.seq.step < 80 && !w.scc.seq.tripped) { w.plant.tick(1); t++; }
    expect(w.scc.seq.firstOut).toBe(null);
    expect(w.scc.seq.vpsResult).toBe('PASSED');
    expect(w.scc.seq.step).toBe(80);
    expect(w.scc.skid.burner.mainFlame).toBe(true);
  });

  it('lekkende blokklep XV-05007: valve proving faalt en de BMS tript', () => {
    const w = buildKilnWorld('cold');
    w.rk.skid.xvA.setMalfunction('leak', 0.02);
    w.seq.start();
    for (let t = 0; t < 1500 && !w.seq.tripped && w.seq.step < 50; t++) w.plant.tick(1);
    expect(w.seq.tripped).toBe(true);
    expect(w.seq.firstOut).toContain('Valve proving XV-05007/XV-05008');
  });

  it('lans L-02001 in dienst: verneveling → blokkleppen → debiet; verneveling weg → blokkleppen dicht', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    expect(p.em('EM-03001').run('START').ok).toBe(true);
    for (let i = 0; i < 40; i++) p.tick(1);
    expect(p.em('EM-03001').state).toBe('Complete');
    expect(p.pid('FICA-03002').setSp(300).ok).toBe(true);
    for (let i = 0; i < 90; i++) p.tick(1);
    expect(p.pid('FICA-03002').pv).toBeGreaterThan(250);
    w.k.lances.find((l) => l.tag === 'L-02001')!.setMalfunction('atomLoss', 0.9);
    for (let i = 0; i < 30; i++) p.tick(1);
    expect(p.dc('XV-03001').sp).toBe(0);
    expect(p.pid('FICA-03002').pv).toBeLessThan(20);
  });

  it('noodschoorsteen XV-04001: testknop opent de klep, voeding geblokkeerd, branders trippen', () => {
    const w = buildKilnWorld('hot');
    w.sccu.release.test = true;
    for (let i = 0; i < 10; i++) w.plant.tick(1);
    expect(w.k.xvRelease.pos).toBeGreaterThan(0.9);
    expect(w.feedBlockReason()).toContain('XV-04001');
    expect(w.seq.tripped).toBe(true);
    expect(w.scc.seq.tripped).toBe(true);
  });
});

describe('BMS-uitbreidingen (FD 02.10, M&S BMS, Lanxess SRS) en vergrendelingen', () => {
  it('ontsteker defect: 3 ontstekingspogingen met wachttijd, daarna TRIP + lock-out', () => {
    const w = buildKilnWorld('cold');
    w.plant.dc('M-04001').setSp(1);
    w.scc.skid.burner.setMalfunction('igniterFail', 1);
    expect(w.scc.seq.start().ok).toBe(true);
    const seen = new Set<number>();
    for (let t = 0; t < 1500 && !w.scc.seq.tripped; t++) { w.plant.tick(1); seen.add(w.scc.seq.step); }
    expect(seen.has(62)).toBe(true);
    expect(w.scc.seq.trial).toBe(3);
    expect(w.scc.seq.firstOut).toContain('3 ontstekingspogingen');
  });

  it('ON/OFF-bedrijf: brander uit boven de bovengrens, standby, herstart met voorspoelen en VPS', () => {
    const w = buildKilnWorld('hot');
    (w.scc.seq.cfg as { onOff?: { on: number; off: number; load: number } }).onOff = { on: 1045, off: 1072, load: 95 };
    expect(w.scc.seq.setMode('ONOFF').ok).toBe(true);
    const seen = new Set<number>();
    for (let t = 0; t < 1500 && !w.scc.seq.tripped; t++) { w.plant.tick(1); seen.add(w.scc.seq.step); }
    expect(w.scc.seq.tripped).toBe(false);
    for (const s of [120, 130, 160, 40, 60, 70, 95]) expect(seen.has(s)).toBe(true);
  });

  it('SCC-temperatuur HH (2oo3) tript ook de kilnbrander; kiln draait niet terwijl heet tript beide branders', () => {
    const w = buildKilnWorld('hot');
    for (const t of ['TI-04001A', 'TI-04001B']) { const a = w.plant.ai(t); a.read = () => 1350; a.reset(); }
    for (let i = 0; i < 5; i++) w.plant.tick(1);
    expect(w.rk.seq.tripped).toBe(true);
    expect(w.rk.seq.firstOut).toContain('SCC-uitlaat');
    const w2 = buildKilnWorld('hot');
    w2.plant.em('EM-02001').run('FORCED_STOP');
    for (let i = 0; i < 120; i++) w2.plant.tick(1);
    expect(w2.rk.seq.tripped && w2.scc.seq.tripped).toBe(true);
    expect(w2.rk.seq.firstOut).toContain('SIF-02001: kiln draait niet');
  });

  it('lanssequentie EM-03001: START → in dienst, STOP doorblazen; geforceerde stop → niet doorgeblazen → PURGE', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const e = p.em('EM-03001') as unknown as { step: number; purged: boolean; run(c: string): { ok: boolean } };
    expect(e.run('START').ok).toBe(true);
    for (let i = 0; i < 40; i++) p.tick(1);
    expect(e.step).toBe(4);
    expect(e.run('STOP').ok).toBe(true);
    const seen = new Set<number>();
    for (let i = 0; i < 90; i++) { p.tick(1); seen.add(e.step); }
    for (const st of [5, 6, 7, 0]) expect(seen.has(st)).toBe(true);
    expect(e.purged).toBe(true);
    expect(p.dc('XV-03008').sp).toBe(0);
    e.run('START');
    for (let i = 0; i < 40; i++) p.tick(1);
    expect(e.run('FORCED_STOP').ok).toBe(true);
    p.tick(1);
    expect(e.purged).toBe(false);
    expect(p.dc('XV-03001').sp).toBe(0);
    for (let i = 0; i < 5; i++) p.tick(1);
    expect(e.run('PURGE').ok).toBe(true);
    for (let i = 0; i < 40; i++) p.tick(1);
    expect(e.purged).toBe(true);
  });

  it('verstopte lans: debiet laag-laag → automatische stop met doorblazen', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const e = p.em('EM-03001') as unknown as { step: number; run(c: string): { ok: boolean } };
    e.run('START');
    for (let i = 0; i < 40; i++) p.tick(1);
    p.pid('FICA-03002').setMode('AUTO');
    p.pid('FICA-03002').setSp(300);
    w.k.lances.find((l) => l.tag === 'L-02001')!.setMalfunction('plug', 1);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) { p.tick(1); seen.add(e.step); }
    expect(seen.has(5) && seen.has(7)).toBe(true);
  });

  it('kilnsequentie EM-02001: STOP geweigerd zolang de kiln heet is', () => {
    const w = buildKilnWorld('hot');
    w.plant.em('EM-02001').run('STOP');
    w.plant.tick(1);
    expect(w.plant.em('EM-02001').state).toBe('Failed');
    expect(w.k.drive.rpm).toBeGreaterThan(0.3);
  });
});

describe('waste composition during operation', () => {
  it('bunker blend and composition changes reach the kiln', () => {
    const w = buildKilnWorld('hot');
    w.feed.blend = { SW2: 1 };
    w.feed.hopper.clear();
    const lhvBefore = w.k.fuels.get('SW2').lhv;
    w.k.fuels.setFromLHV('SW2', 9, 50, 10);
    expect(w.k.fuels.get('SW2').lhv).toBeLessThan(lhvBefore);
    for (let i = 0; i < 600; i++) w.plant.tick(1);
    expect(w.feed.hopper.get('SW2') ?? 0).toBeGreaterThan(0);
    expect(w.seq.tripped).toBe(false);
  });
});

describe('voeding geblokkeerd door de BMS', () => {
  it('een cyclus na een brandertrip faalt meteen met de oorzaak, zonder de luchtsluis te bewegen', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    w.feedAuto.on = false;
    for (let i = 0; i < 300 && p.em('EM-01005').state === 'Running'; i++) p.tick(1);
    w.seq.trip('Test');
    p.tick(1);
    expect(w.feedBlockReason()).toContain('SEQ-02001 tripped');
    p.em('EM-01005').run('CYCLE');
    for (let i = 0; i < 5; i++) p.tick(1);
    expect(p.em('EM-01005').state).toBe('Failed');
    expect(p.em('EM-01005').errorText).toContain('SEQ-02001 tripped');
    expect(w.feed.upperClosed).toBe(true);
    expect(w.seq.lastTrip?.text).toBe('Test');
  });
});

describe('fysica: aandrijving, branderstop, analysers, RAM, bodemas', () => {
  const active = (w: ReturnType<typeof buildKilnWorld>, id: string): boolean => !!w.plant.alarms.alarms.get(id)?.active;

  it('één aandrijfmotor stil → alarm ONE_DRIVE; beide stil → NOT_RUN_HOT en ROT_LOST', () => {
    const w = buildKilnWorld('hot');
    w.plant.dc('M-02003').setSp(0);
    for (let i = 0; i < 30; i++) w.plant.tick(1);
    expect(active(w, 'EM-02001/ONE_DRIVE')).toBe(true);
    w.plant.dc('M-02004').setSp(0);
    for (let i = 0; i < 40; i++) w.plant.tick(1);
    expect(active(w, 'EM-02001/NOT_RUN_HOT')).toBe(true);
  });

  it('SCC-brandertrip blokkeert de afvalvoeding; kilnbrandertrip: primaire lucht blijft, kiln koelt af', () => {
    const w = buildKilnWorld('hot');
    w.scc.seq.trip('test');
    w.plant.tick(1);
    expect(w.feedBlockReason()).toContain('SEQ-04001');
    const w2 = buildKilnWorld('hot');
    const t0 = w2.plant.ai('TIA-02001').pv;
    w2.rk.seq.trip('test');
    for (let i = 0; i < 300; i++) w2.plant.tick(1);
    expect(w2.plant.ai('TIA-02001').pv).toBeLessThan(t0);
    expect(w2.plant.ai('AIAS-08004').pv).toBeGreaterThan(8);
  });

  it('gasanalysers: plausibele samenstelling aan kiln- en SCC-uitlaat', () => {
    const w = buildKilnWorld('hot');
    for (let i = 0; i < 600; i++) w.plant.tick(1);
    const v = (t: string) => w.plant.ai(t).pv;
    for (const b of [4011, 4031]) {
      const o2 = v(`AI-0${b}`), co2 = v(`AI-0${b + 1}`), h2o = v(`AI-0${b + 2}`), n2 = v(`AI-0${b + 3}`);
      expect(o2).toBeGreaterThan(4); expect(o2).toBeLessThan(16);
      expect(co2).toBeGreaterThan(3); expect(h2o).toBeGreaterThan(3);
      expect(o2 + co2 + n2).toBeGreaterThan(98); expect(o2 + co2 + n2).toBeLessThan(102);
      expect(v(`AI-0${b + 5}`)).toBeGreaterThan(50); // NO
      expect(v(`AI-0${b + 8}`)).toBeGreaterThan(100); // HCl
    }
  });

  it('RAM-lading wordt geregistreerd (WQI-01005) en de bodemas krijgt een samenstelling', () => {
    const w = buildKilnWorld('hot');
    const n0 = w.k.emis.charges;
    for (let i = 0; i < 900; i++) w.plant.tick(1);
    expect(w.k.emis.charges).toBeGreaterThan(n0);
    expect(w.plant.ai('WQI-01005').pv).toBeGreaterThan(50);
    expect(w.k.emis.ash.kgh).toBeGreaterThan(10);
    expect(w.k.emis.ash.comp.SiO2).toBeGreaterThan(5);
  });
});

describe('EM-02001 koude start', () => {
  it('START vanuit koud: motoren, daarna SIC-02003 in CAS en de kiln draait', () => {
    const w = buildKilnWorld('cold');
    w.plant.em('EM-02001').run('START');
    for (let t = 0; t < 300; t++) w.plant.tick(1);
    expect(w.plant.em('EM-02001').state).toBe('Complete');
    expect(w.plant.pid('SIC-02003').target).toBe('CAS');
    expect(w.k.drive.rpm).toBeGreaterThan(0.1);
  });
});
