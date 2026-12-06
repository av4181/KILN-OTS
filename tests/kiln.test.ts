import { describe, expect, it } from 'vitest';
import { brunnerResidence, holdingRate, segmentAngle } from '../src/model/process/kiln/kiln';
import { shellLoss, Wall, DENSE_REFRACTORY, INSULATING, STEEL } from '../src/model/process/kiln/wall';
import { DESIGN } from '../src/model/process/plant/design';
import { FuelLibrary } from '../src/model/process/thermo/fuel';

describe('kiln-ontwerp (OPLEIDING Rotary kiln incineration systems, Braindump Europem)', () => {
  it('Brunner-voorbeeld: 8 ft × 25 ft, 45°, 2,39°, 1,25 rpm → 12,5 min', () => {
    expect(brunnerResidence(45, 1, 25, 2.39, 1.25, 8)).toBeCloseTo(12.5, 0);
  });
  it('vullingsgraad-voorbeeld: 10,58 ft³/min, 12,5 min, 1257 ft³ → 10,5 %', () => {
    expect(holdingRate(10.58, 12.5, 1257)).toBeCloseTo(10.5, 1);
  });
  it('segmenthoek: (θ − sin θ)/2π = f', () => {
    for (const f of [0.05, 0.12, 0.3]) {
      const th = segmentAngle(f);
      expect((th - Math.sin(th)) / (2 * Math.PI)).toBeCloseTo(f, 6);
    }
  });
  it('referentie-kiln voldoet aan de braindump-criteria', () => {
    const k = DESIGN.kiln;
    expect(k.L / k.D).toBeGreaterThanOrEqual(4);
    expect(k.L / k.D).toBeLessThanOrEqual(5);
    expect(k.slopeDeg).toBeGreaterThanOrEqual(1);
    expect(brunnerResidence(k.beta, k.Z, k.L, k.slopeDeg, 0.4, k.D)).toBeGreaterThan(60); // ≥ 45, liefst 60 min
    const lib = new FuelLibrary();
    const V = (Math.PI * k.D ** 2 * k.L) / 4;
    const A = (Math.PI * k.D ** 2) / 4;
    // bij 3800 kg/h SW1 valt de kiln in het venster 170–220 kW/m³ en 1600–2000 kW/m² (±5 %)
    const kw = (3800 / 3600) * lib.get('SW1').lhv;
    expect(kw / V).toBeGreaterThan(160);
    expect(kw / V).toBeLessThan(220);
    expect(kw / A).toBeLessThan(2100);
    // vullingsgraad (Brunner) bij 3000 kg/h, 450 kg/m³, 0,4 rpm: ashing-venster 7,5–15 %
    const R = holdingRate(3000 / 450 / 60, brunnerResidence(k.beta, k.Z, k.L, k.slopeDeg, 0.4, k.D), V);
    expect(R).toBeGreaterThan(7.5);
    expect(R).toBeLessThan(15);
  });
});

describe('bekleding en mantelverlies', () => {
  it('mantelverlies volgens de braindump-tabel (horizontale cilinder)', () => {
    expect(shellLoss(200, 'horizontal')).toBeCloseTo(3.061, 2);
    expect(shellLoss(300, 'vertical')).toBeCloseTo(7.369, 2);
    expect(shellLoss(700, 'horizontal')).toBeGreaterThan(27.185);
  });
  it('stationair profiel: geleiding = mantelverlies, en blijft stationair', () => {
    const w = new Wall(10, [DENSE_REFRACTORY(0.25, 3), INSULATING(0.05), STEEL(0.03)], 'horizontal', 1.2);
    w.setSteady(1000);
    const q = w.qLoss;
    for (let i = 0; i < 3600; i++) w.step(q, 1);
    expect(w.tFace).toBeCloseTo(1000, -1);
    expect(w.tShell).toBeGreaterThan(100);
    expect(w.tShell).toBeLessThan(300);
  });
  it('opwarmtijd: lege bekleding heeft uren nodig (opwarmcurves FD part 10)', () => {
    const w = new Wall(10, [DENSE_REFRACTORY(0.25, 3), INSULATING(0.05), STEEL(0.03)], 'horizontal', 1.2);
    for (let i = 0; i < 3600; i++) w.step(10 * 15, 1); // 15 kW/m²
    expect(w.T[w.nodes - 2]).toBeLessThan(200); // diepere lagen nog koud na 1 h
    expect(w.tFace).toBeGreaterThan(400);
  });
});
