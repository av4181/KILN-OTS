/**
 * C&E-01005 afvalvoeding: de vrijgave van de voeding als echte cause & effect-matrix. Zonder overbrugging zelfde
 * meldingen als voorheen; inhibits en overrides werken door op de voeding, altijd met een reden; veiligheidsfuncties
 * zijn niet te overbruggen; overbruggingen gaan mee in snapshots.
 */
import { describe, expect, it } from 'vitest';
import { buildKilnWorld, type KilnWorld } from '../src/controller/kilnWorld';

const run = (w: KilnWorld, s: number) => { for (let i = 0; i < s * 4; i++) w.plant.tick(0.25); };

describe('C&E-01005 afvalvoeding', () => {
  it('koude installatie: matrix, beschermde oorzaken, melding = eerste actieve oorzaak in volgorde', () => {
    const w = buildKilnWorld();
    const ce = w.plant.causeEffects.get('CE-01005')!;
    expect([ce.causes.length, ce.effects.map((e) => e.id)]).toEqual([23, ['HATCH', 'RELEASE']]);
    expect(ce.causes.filter((c) => c.protected).map((c) => c.id)).toEqual(['ESD_FIELD', 'ESD_BMS', 'SCC_RELEASE', 'BMS_KILN_TRIP', 'BMS_KILN_RUN', 'BMS_SCC_TRIP']);
    expect(ce.causes.every((c) => (c.explain ?? '').length > 40)).toBe(true);
    run(w, 2);
    const first = ce.causes.find((c) => ce.causeRaw(c.id))!;
    expect(w.feedBlockReason()).toBe(first.detail!());
    expect(first.id).toBe('BMS_KILN_RUN');
    expect(ce.setInhibit('BMS_KILN_RUN', true, 'test met een lange reden', 'X')).toBe(false);
    expect(ce.setOverride('HATCH', true, 'test met een lange reden', 'X')).toBe(false);
    expect(ce.effectActive('HATCH') && ce.effectActive('RELEASE')).toBe(true);
    expect(w.plant.readTag('CE-01005:effect.RELEASE')).toBe(true);
  });

  it('warme installatie: inhibit met reden werkt door op de voeding en staat in het journaal; snapshot bewaart de overbrugging', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const ce = p.causeEffects.get('CE-01005')!;
    run(w, 30);
    expect(w.feedBlockReason()).toBeNull();
    expect(ce.effectActive('RELEASE')).toBe(false);
    p.dc('M-04002').setSp(0);
    run(w, 10);
    expect(w.feedBlockReason()).toBe('Wet ash conveyor C-04001 (M-04002) not running');
    expect(ce.effectActive('RELEASE')).toBe(true);
    expect(ce.firstCause('RELEASE')).toBe('Wet ash conveyor C-04001 not running');
    expect(ce.setInhibit('WAC_OFF', true, 'Conveyor chain repair, ash removed by hand, shift leader agreed', 'SHIFT LEADER')).toBe(true);
    run(w, 1);
    expect(w.feedBlockReason()).toBeNull();
    expect(ce.effectActive('RELEASE')).toBe(false);
    const j = p.journal.records.filter((r) => r.module === 'CE-01005' && r.parameter === 'INHIBIT WAC_OFF');
    expect(j.map((r) => [r.state, r.desc1])).toEqual([['ON', 'SHIFT LEADER']]);
    expect(j[0].desc2).toMatch(/reason: Conveyor chain repair/);
    const snap = p.snapshots.take('met inhibit');
    ce.setInhibit('WAC_OFF', false, '', 'SHIFT LEADER');
    run(w, 1);
    expect(w.feedBlockReason()).toMatch(/Wet ash conveyor/);
    p.frozen = true;
    p.snapshots.load(snap.id);
    p.frozen = false;
    expect(ce.inhibited.has('WAC_OFF')).toBe(true);
    expect(ce.notes.get('inhibit:WAC_OFF')?.reason).toMatch(/Conveyor chain repair/);
    expect(w.feedBlockReason()).toBeNull();
  });

  it('override van de vrijgave: zachte oorzaken tellen niet meer, veiligheidsoorzaken wel', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    const ce = p.causeEffects.get('CE-01005')!;
    run(w, 30);
    p.dc('M-04002').setSp(0);
    run(w, 10);
    expect(w.feedBlockReason()).toMatch(/Wet ash conveyor/);
    expect(ce.setOverride('RELEASE', true, 'Test of the override during a supervised trial', 'INSTRUCTOR')).toBe(true);
    run(w, 1);
    expect(w.feedBlockReason()).toBeNull();
    expect(p.dc('XV-01011').blocking.map((c) => c.id)).not.toContain('PERM');
    w.esd.s[0] = true;
    run(w, 1);
    expect(w.feedBlockReason()).toMatch(/Emergency stop S1-02001/);
    expect(ce.effectActive('HATCH')).toBe(true);
    w.esd.s[0] = false;
    ce.setOverride('RELEASE', false, '', 'INSTRUCTOR');
    run(w, 1);
    // na de noodstop blijft de voeding geblokkeerd door veiligheidsfuncties (noodschoorsteen, BMS) tot ze gereset zijn
    expect(ce.causes.find((c) => c.protected && ce.causeRaw(c.id))).toBeDefined();
    expect(w.feedBlockReason()).not.toBeNull();
  });
});
