/**
 * Fase 2 naar K-Spice: standaardstoringen per toesteltype (kleppen, transmitters), ketel- en doekenfilterstoringen,
 * storingsbeheer met vertraging en ramp, terugkoppelblokken voor hulpsystemen en stationariteitsbewaking.
 */
import { describe, expect, it } from 'vitest';
import { Valve } from '../src/model/process/gas/valve';
import { Damper } from '../src/model/process/gas/gasnet';
import { GasValve } from '../src/model/process/burner/gasValve';
import { Transmitter } from '../src/model/process/core/instruments';
import { Plant } from '../src/model/control/plant';
import { addFieldResponse } from '../src/controller/fieldResponses';
import { buildKilnWorld } from '../src/controller/kilnWorld';

/** stand na n stappen van 0,25 s */
const strokeValve = (v: Valve, n: number): number => { for (let i = 0; i < n; i++) v.prepare(0.25); return v.vsp; };

describe('standaardstoringen van kleppen (ControlValve)', () => {
  it('zonder storing: zelfde slag als voorheen (10 s volle slag)', () => {
    const v = new Valve('FV-1', { cv: 100, openTime: 10, closeTime: 10 });
    v.signal = 1;
    expect(strokeValve(v, 8)).toBeCloseTo(0.2, 12);
    expect(v.malfunctions().map((d) => d.id)).toEqual(['airFail', 'stuck', 'leak', 'forcedPos', 'slow', 'deadband', 'bias']);
  });
  it('vast op stand, trage aandrijving, stiction en positionerafwijking', () => {
    const a = new Valve('FV-A', { cv: 100, openTime: 10, closeTime: 10 });
    a.setMalfunction('forcedPos', 30);
    a.signal = 1;
    expect(strokeValve(a, 40)).toBeCloseTo(0.3, 9);
    a.signal = 0;
    expect(strokeValve(a, 40)).toBeCloseTo(0.3, 9);
    a.setMalfunction('forcedPos', -1);
    expect(strokeValve(a, 40)).toBe(0);

    const s = new Valve('FV-S', { cv: 100, openTime: 10, closeTime: 10 });
    s.setMalfunction('slow', 4);
    s.signal = 1;
    expect(strokeValve(s, 8)).toBeCloseTo(0.05, 12);

    const d = new Valve('FV-D', { cv: 100, openTime: 1, closeTime: 1 });
    d.setMalfunction('deadband', 5);
    d.signal = 0.03;
    expect(strokeValve(d, 20)).toBe(0); // kleiner dan de dode band: beweegt niet
    d.signal = 0.5;
    expect(strokeValve(d, 20)).toBeCloseTo(0.45, 9); // blijft de dode band achter
    d.signal = 0.48;
    expect(strokeValve(d, 20)).toBeCloseTo(0.45, 9);

    const b = new Valve('FV-B', { cv: 100, openTime: 1, closeTime: 1 });
    b.setMalfunction('bias', 10);
    b.signal = 0.5;
    expect(strokeValve(b, 20)).toBeCloseTo(0.6, 9);
    expect(b.getMalfunction('bias')).toBe(10);
  });
  it('dezelfde set op dempers en gaskleppen', () => {
    const dm = new Damper('TV-1', { avMax: 1, strokeTime: 10 });
    dm.setMalfunction('slow', 2);
    dm.cmd = 1;
    for (let i = 0; i < 8; i++) dm.prepare(0.25);
    expect(dm.pos).toBeCloseTo(0.1, 12);
    dm.setMalfunction('forcedPos', 50);
    for (let i = 0; i < 200; i++) dm.prepare(0.25);
    expect(dm.pos).toBeCloseTo(0.5, 9);
    const gv = new GasValve('XV-1', { cv: 10, openTime: 2, closeTime: 2 });
    gv.setMalfunction('bias', -20);
    gv.signal = 0.5;
    for (let i = 0; i < 40; i++) gv.step(0.25);
    expect(gv.vsp).toBeCloseTo(0.3, 9);
    expect(dm.malfunctions().length).toBe(7);
    expect(gv.malfunctions().length).toBe(7);
  });
});

describe('standaardstoringen van transmitters (FieldTransmitter, SignalManipulator)', () => {
  const tx = () => { const t = new Transmitter('TT-1', 'test', 'degC', 0, 1000, 0, 0, 500); return t; };
  it('zonder storing: de meting volgt exact', () => {
    const t = tx();
    t.update(612.5, 0.25);
    expect(t.value).toBe(612.5);
  });
  it('spanfout, dode band en vertraging', () => {
    const s = tx();
    s.setMalfunction('span', 10);
    s.update(600, 0.25);
    expect(s.value).toBeCloseTo(660, 9);
    const d = tx();
    d.setMalfunction('deadband', 1); // 10 °C
    d.update(508, 0.25);
    expect(d.value).toBe(500);
    d.update(512, 0.25);
    expect(d.value).toBe(512);
    const l = tx();
    l.setMalfunction('delay', 2);
    const seen: number[] = [];
    for (let i = 0; i < 16; i++) { l.update(i < 1 ? 500 : 700, 0.25); seen.push(l.value); }
    expect(seen.slice(0, 8).every((v) => v === 500)).toBe(true);
    expect(seen.at(-1)).toBe(700);
    expect(l.malfunctions().map((m) => m.id)).toEqual(['bias', 'drift', 'fail', 'noise', 'span', 'deadband', 'delay']);
  });
});

describe('storingsbeheer: register, vertraging, ramp, journaal, snapshot', () => {
  class Dev {
    tag = 'P-1';
    leak = 0;
    on = false;
    malfunctions() { return [{ id: 'leak', label: 'Lek', min: 0, max: 10, default: 0, unit: 'kg/s' }, { id: 'trip', label: 'Trip', min: 0, max: 1, default: 0 }]; }
    setMalfunction(id: string, v: number) { if (id === 'leak') this.leak = v; else this.on = v >= 0.5; }
    getMalfunction(id: string) { return id === 'leak' ? this.leak : +this.on; }
  }
  it('plant met vertraging en ramp, alles terug normaal', () => {
    const plant = new Plant('M');
    const dev = new Dev();
    plant.addBlock({ tag: 'P-1', module: 'Test', execute: () => {}, target: dev });
    plant.malfunctions.register(dev, 'Pompen');
    plant.malfunctions.schedule('P-1', 'leak', 4, { delay: 10, ramp: 20 });
    const at = (s: number) => { for (let i = 0; i < s * 4; i++) plant.tick(0.25); return dev.leak; };
    expect(at(10)).toBe(0);
    expect(at(10)).toBeCloseTo(2, 9);
    expect(at(10)).toBe(4);
    expect(plant.malfunctions.scheduled.length).toBe(0);
    plant.malfunctions.set('P-1', 'trip', 1);
    expect(plant.malfunctions.active().map((a) => a.id)).toEqual(['leak', 'trip']);
    expect(plant.readTag('P-1:malf.leak')).toBe(4);
    plant.malfunctions.clearAll();
    expect([dev.leak, dev.on]).toEqual([0, false]);
    const states = plant.journal.records.filter((r) => r.category === 'MALFUNCTION').map((r) => `${r.parameter} ${r.state}`);
    expect(states).toEqual(['leak SCHEDULED', 'leak ACTIVE', 'trip ACTIVE', 'leak CLEARED', 'trip CLEARED']);
    expect(() => plant.malfunctions.set('P-1', 'nope', 1)).toThrow(/geen storing nope/);
    expect(() => plant.malfunctions.set('X', 'leak', 1)).toThrow(/geen toestel/);
  });
  it('een geplande storing loopt na een snapshot verder waar ze was', () => {
    const plant = new Plant('M');
    const dev = new Dev();
    plant.addBlock({ tag: 'P-1', module: 'Test', execute: () => {}, target: dev });
    plant.malfunctions.register(dev);
    plant.malfunctions.schedule('P-1', 'leak', 10, { ramp: 10 });
    for (let i = 0; i < 12; i++) plant.tick(0.25);
    const snap = plant.snapshots.take('m');
    for (let i = 0; i < 12; i++) plant.tick(0.25);
    const ref = dev.leak;
    plant.frozen = true;
    plant.snapshots.load(snap.id);
    plant.frozen = false;
    expect(dev.leak).toBeCloseTo(3, 9);
    for (let i = 0; i < 12; i++) plant.tick(0.25);
    expect(dev.leak).toBeCloseTo(ref, 9);
  });
});

describe('terugkoppelblokken voor hulpsystemen (BinaryFeedback / AnalogFeedback)', () => {
  function setup() {
    const plant = new Plant('F');
    const dcs = { cmd: false, running: false, pressure: 0, pos: 0 };
    plant.addBlock({ tag: 'DCS', module: 'Test', execute: () => {}, target: dcs });
    const fr = addFieldResponse(plant, { tag: 'P-14003', description: 'Smeeroliepomp', command: 'DCS:cmd', startDelay: 2, stopDelay: 1, on: 2.5, off: 0, tau: 1, unit: 'bar', writes: [{ from: 'feedback', to: 'DCS:running' }, { from: 'value', to: 'DCS:pressure' }] });
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) plant.tick(0.25); };
    return { plant, dcs, fr, run };
  }
  it('looptijd, terugmelding, analoge waarde en stoppen', () => {
    const { dcs, run, plant } = setup();
    dcs.cmd = true;
    run(1.75);
    expect(dcs.running).toBe(false);
    run(0.5);
    expect(dcs.running).toBe(true);
    run(10);
    expect(dcs.pressure).toBeCloseTo(2.5, 2);
    expect(plant.readTag('P-14003:measured')).toBeCloseTo(2.5, 2);
    dcs.cmd = false;
    run(1.25);
    expect(dcs.running).toBe(false);
  });
  it('storingen: start niet, trip vergrendeld, terugmelding weg, afwijking', () => {
    const { dcs, fr, run, plant } = setup();
    plant.malfunctions.set('P-14003', 'failToStart', 1);
    dcs.cmd = true;
    run(5);
    expect(dcs.running).toBe(false);
    plant.malfunctions.set('P-14003', 'failToStart', 0);
    run(3);
    expect(dcs.running).toBe(true);
    plant.malfunctions.set('P-14003', 'trip', 1);
    run(0.5);
    plant.malfunctions.set('P-14003', 'trip', 0);
    run(5);
    expect(dcs.running).toBe(false); // vergrendeld tot het commando wegvalt
    dcs.cmd = false;
    run(1);
    dcs.cmd = true;
    run(3);
    expect(dcs.running).toBe(true);
    plant.malfunctions.set('P-14003', 'feedbackLost', 1);
    run(0.5);
    expect([fr.running, dcs.running]).toEqual([true, false]);
    plant.malfunctions.set('P-14003', 'valueBias', -1);
    run(8);
    expect(dcs.pressure).toBeCloseTo(1.5, 1);
    expect(plant.malfunctions.list().find((x) => x.tag === 'P-14003')!.group).toBe('Terugkoppeling hulpsystemen');
  });
  it('configuratiefouten', () => {
    const plant = new Plant('F');
    expect(() => addFieldResponse(plant, { tag: 'X', command: 'NOPE:cmd', writes: [{ from: 'running', to: 'NOPE:x' }] })).toThrow(/NOPE:cmd bestaat niet.*NOPE:x/);
  });
});

describe('stationariteitsbewaking (SteadyStateIdentifier)', () => {
  it('stationair als elk signaal binnen zijn tolerantie blijft over het venster', () => {
    const plant = new Plant('S');
    const proc = { t: 0, x: 100 };
    plant.addBlock({ tag: 'PROC', module: 'Test', target: proc, execute: (dt) => { proc.t += dt; if (proc.t < 60) proc.x += dt; } });
    const ss = plant.addSteadyState('SS', [{ address: 'PROC:x', tolerance: 0.5 }], 30, 5);
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) plant.tick(0.25); };
    run(50);
    expect(ss.steady).toBe(false);
    expect(ss.blocking()).toEqual(['PROC:x']);
    run(45);
    expect(ss.steady).toBe(true);
    expect(plant.readTag('SS:steady')).toBe(true);
  });
});

describe('storingen op de Struga-installatie', () => {
  it('register per groep; ketel en doekenfilter ook bij de instructeur', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const groups = new Set(p.malfunctions.list().map((x) => x.group));
    for (const g of ['Transmitters', 'Kleppen en dempers', 'Ventilatoren', 'Motoren', 'Branders', 'Afvalvoeding', 'Proces']) expect(groups).toContain(g);
    expect(w.k.malfunctionables().map((m) => m.tag)).toEqual(expect.arrayContaining(['B-08001', 'S-11001']));
    expect(p.malfunctions.active()).toEqual([]);
    const run = (s: number) => { for (let i = 0; i < s * 4; i++) p.tick(0.25); };
    run(60);
    const b = w.ws.boiler;
    const base = { steam: b.out.steam.m, fw: b.out.feedwater.m, tOut: b.out.gas.tOut, dust: Number(p.readTag('AIA-46043:pv')) };
    // pijplek: stoom daalt terwijl de voeding blijft (verschil ≈ lek), rookgas na de ketel kouder
    p.malfunctions.schedule('B-08001', 'evapLeak', 1, { ramp: 30 });
    run(300);
    expect(b.leakNow).toBeGreaterThan(0.9);
    expect(b.out.steam.m).toBeLessThan(base.steam - 0.6);
    expect(b.out.feedwater.m - b.out.steam.m).toBeGreaterThan(0.6);
    expect(b.out.gas.tOut).toBeLessThan(base.tOut - 5);
    p.malfunctions.clearAll();
    // doekbreuk: stof na het filter omhoog
    p.malfunctions.set('S-11001', 'bagLeak1', 0.1);
    run(120);
    expect(Number(p.readTag('AIA-46043:pv'))).toBeGreaterThan(base.dust + 20);
  });
});
