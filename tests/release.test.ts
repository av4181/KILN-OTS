import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';

/** UC-04001 noodschoorsteen: reset pas als de oorzaak weg is, met een duidelijke remedie (melding uit K1-tests) */
describe('UC-04001 emergency release reset', () => {
  it('drum pressure SHH with a closed vent: reset refused with remedy, works after opening the vent; burners can then be reset', () => {
    const w = buildKilnWorld('hot'); const p = w.plant;
    for (const t of ['XV-08001', 'XV-08002']) p.dc(t).setSp(0);
    p.pid('PICAS-08001B').setMode('MAN');
    p.pid('PICAS-08001B').setOut(0);
    let t = 0;
    while (t < 3600 && !w.sccu.release.latched) { p.tick(1); t++; }
    expect(w.sccu.release.cause).toMatch(/pressure high-high/);
    for (let i = 0; i < 600; i++) p.tick(1);
    // oorzaak nog actief (afblaas dicht): reset geweigerd met remedie
    const r1 = w.sccu.resetRelease();
    expect(r1.ok).toBe(false);
    expect(r1.reason).toMatch(/vent PCV-08002/);
    expect(w.rk.seq.reset().reason).toMatch(/RESET UC-04001/);
    // afblaas open → druk zakt onder SHH → advisory "reset possible" → reset ok
    p.pid('PICAS-08001B').setOut(100);
    let k = 0;
    while (k < 1800 && w.sccu.releaseActive()) { p.tick(1); k++; }
    expect(w.sccu.releaseActive()).toBeNull();
    p.tick(1);
    expect([...p.alarms.alarms.values()].some((a) => a.active && a.id.includes('RESET_READY'))).toBe(true);
    expect(w.sccu.resetRelease().ok).toBe(true);
    for (let i = 0; i < 30; i++) p.tick(1);
    expect(w.k.xvRelease.pos).toBeLessThan(0.1);
    while (w.rk.seq.step !== 0 && k < 3600) { p.tick(1); k++; }
    expect(w.rk.seq.reset().ok).toBe(true);
    expect(w.scc.seq.reset().ok).toBe(true);
  }, 300000);
});
