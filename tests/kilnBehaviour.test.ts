/**
 * Kilngedrag (K8): bedregime volgens Froude, mantelscanner en storing "bekleding beschadigd", warmtebelasting, lekkend
 * rookgas bij overdruk, de scenarioactie `drum`, en het volledige scenario K8 met een bot-trainee.
 */
import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { Wall, DENSE_REFRACTORY, INSULATING, STEEL } from '../src/model/process/kiln/wall';
import { BED_REGIME_LABEL } from '../src/model/process/kiln/kiln';
import { ScenarioEngine } from '../src/training/engine';
import { K8_SCRIPT } from '../src/training/library';
import { resetNoise } from '../src/model/process/core/instruments';
import { k8Bot } from './helpers/k8bot';

const tick = (w: ReturnType<typeof buildKilnWorld>, s: number) => { for (let i = 0; i < s * 4; i++) w.plant.tick(0.25); };

describe('bedregime (Boateng: Froude)', () => {
  it('0,2 en 0,4 tpm glijden, 0,8 tpm rollen; stilstand = 0', () => {
    const w = buildKilnWorld('hot');
    const K = w.k.kiln;
    const at = (rpm: number) => { K.rpm = rpm; return [K.bedRegime, BED_REGIME_LABEL[K.bedRegime]]; };
    expect(at(0)).toEqual([0, 'stilstand']);
    expect(at(0.2)).toEqual([2, 'glijden (slumping)']);
    expect(at(0.4)).toEqual([2, 'glijden (slumping)']);
    expect(at(0.8)).toEqual([3, 'rollen']);
    K.rpm = 0.8;
    expect(K.froude).toBeCloseTo(((2 * Math.PI * 0.8) / 60) ** 2 * (K.cfg.D / 2) / 9.81, 12);
  });
});

describe('bekleding en mantelscanner', () => {
  it('beschadiging verlaagt weerstand en capaciteit van de bekleding, niet van de mantel; 0 = exact het origineel', () => {
    const mk = () => new Wall(10, [DENSE_REFRACTORY(0.25, 3), INSULATING(0.05), STEEL(0.03)], 'horizontal', 1.15, 20);
    const a = mk(), b = mk();
    a.setSteady(900); b.setDamage(1); b.setDamage(0); b.setSteady(900);
    expect(b.tShell).toBe(a.tShell);
    const c = mk(); c.setDamage(1); c.setSteady(900);
    expect(c.tShell).toBeGreaterThan(a.tShell + 150);
  });
  it('storing refr3: alleen zone 3 warmt op, traag (minuten), HI-alarm na ± een kwartier', () => {
    const w = buildKilnWorld('hot');
    const p = w.plant;
    tick(w, 10);
    const z = [1, 2, 3, 4, 5].map((i) => p.ai(`TI-021${String(i).padStart(2, '0')}`).pv);
    expect(Math.max(...z)).toBeLessThan(220);
    expect(p.malfunctions.list().find((m) => m.tag === 'KILN')!.defs.map((d) => d.id)).toEqual(['ring', 'refr1', 'refr2', 'refr3', 'refr4', 'refr5']);
    p.malfunctions.set('KILN', 'refr3', 1);
    tick(w, 300);
    expect(p.ai('TI-02103').pv).toBeGreaterThan(z[2] + 30);
    expect(p.ai('TI-02103').pv).toBeLessThan(300);
    expect(Math.abs(p.ai('TI-02102').pv - z[1])).toBeLessThan(3);
    tick(w, 1200);
    expect(p.ai('TI-02103').pv).toBeGreaterThan(300);
    expect(p.alarms.forModule('TI-02103').some((a) => a.active)).toBe(true);
  }, 300_000);
});

describe('warmtebelasting, verblijftijd en lekkend rookgas', () => {
  it('QI, TQI en LQI zijn plausibel; een vat zonder voorbereiding geeft overdruk en lekgas, met voorbereiding niet', () => {
    const run = (prep: boolean) => {
      const w = buildKilnWorld('hot');
      const p = w.plant;
      tick(w, 30);
      expect(p.ai('QI-02001').pv).toBeGreaterThan(30);
      expect(p.ai('QI-02001').pv).toBeLessThan(207);
      expect(p.ai('TQI-02001').pv).toBeCloseTo(72.7, 0);
      expect(p.ai('FI-02001F').pv).toBe(0);
      if (prep) { p.pid('PIC-02006').setSp(-2.5); p.pid('SIC-02003').setMode('AUTO'); p.pid('SIC-02003').setSp(0.2); tick(w, 240); }
      w.feed.addDrum('PKG', 350);
      w.feedAuto.on = true;
      p.em('EM-01001').run('LOAD');
      let pMax = -9, fug = 0;
      for (let s = 0; s < 900; s++) { tick(w, 1); pMax = Math.max(pMax, p.ai('PICS-02001').pv); fug = Math.max(fug, p.ai('FI-02001F').pv); }
      return { pMax, fug };
    };
    const raw = run(false), prep = run(true);
    expect(raw.pMax).toBeGreaterThan(0);
    expect(raw.fug).toBeGreaterThan(100);
    expect(prep.pMax).toBeLessThan(-0.5);
    expect(prep.fug).toBeLessThan(raw.fug / 3);
  }, 400_000);
});

describe('scenario K8', () => {
  it('compileert; de gids heeft zes fasen en elke stap een uitleg', () => {
    expect(K8_SCRIPT.id).toBe('K8-KILN');
    expect(K8_SCRIPT.guide!.phases.map((p) => p.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    for (const s of K8_SCRIPT.guide!.steps) expect((s.why ?? '').length).toBeGreaterThan(40);
  });
  it('een correcte trainee doorloopt K8 volledig, zonder strafpunten', () => {
    resetNoise();
    const e = new ScenarioEngine(K8_SCRIPT, buildKilnWorld('hot'));
    const bot = k8Bot(e);
    const step = (s: number) => { for (let i = 0; i < s * 4; i++) { e.t.plant.tick(0.25); if (i % 2 === 1) bot(); } };
    while (!e.finished && e.elapsed < 9000) step(30);
    const open = e.results.filter((r) => r.doneAt === null).map((r) => r.id);
    expect(open).toEqual([]);
    expect([...e.penaltyHits.keys()]).toEqual([]);
    expect(e.finished).toBe(true);
  }, 900_000);
});
