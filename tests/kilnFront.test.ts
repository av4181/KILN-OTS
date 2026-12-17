import { describe, expect, it } from 'vitest';
import { buildKilnWorld, KILN_FRONT } from '../src/controller/kilnWorld';

/** hot-run bevindingen (docs/hot-run.md): voeding stoppen en herstarten mag de kiln niet laten trippen */
describe('kiln front override TIC-02001 + front-cold feed block', () => {
  it('feed stop holds the front warm, blocks a cold restart and restarts without a BMS trip', () => {
    const w = buildKilnWorld('hot'); const p = w.plant;
    const front = () => p.ai('TIA-02001').pv;
    for (let t = 0; t < 1200; t++) p.tick(1);
    w.feedAuto.on = false;
    let fMin = 9999, ticMax = 0, blocked = false;
    for (let t = 0; t < 1800; t++) {
      p.tick(1);
      fMin = Math.min(fMin, front()); ticMax = Math.max(ticMax, p.pid('TIC-02001').out);
      if (front() < KILN_FRONT.block) blocked ||= /Kiln front too cold/.test(w.feedBlockReason() ?? '');
    }
    expect(ticMax).toBeGreaterThan(20); // override heeft de brander opgedreven
    expect(fMin).toBeGreaterThan(500); // zonder override: ~450 °C
    if (fMin < KILN_FRONT.block) expect(blocked).toBe(true);
    w.feedAuto.on = true;
    let fMax = 0;
    for (let t = 0; t < 2400; t++) { p.tick(1); fMax = Math.max(fMax, front()); }
    expect(w.rk.seq.step).toBe(95); // geen trip (TIA-02001 HH)
    expect(fMax).toBeLessThan(1120); // TIC-02002 begrenst (HH = trip)
    expect(front()).toBeGreaterThan(KILN_FRONT.release);
  }, 600000);
});
