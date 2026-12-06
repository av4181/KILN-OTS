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
    expect(w.bs.burner.mainFlame).toBe(true);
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
