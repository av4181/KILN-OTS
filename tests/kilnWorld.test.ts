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
