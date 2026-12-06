import { describe, expect, it } from 'vitest';
import { FuelLibrary, compositionFromLHV, resolveFuel } from '../src/model/process/thermo/fuel';
import { LHV_SPECIES, SPECIES } from '../src/model/process/thermo/thermo';

describe('brandstoffen met instelbare samenstelling', () => {
  const lib = new FuelLibrary();
  it('aardgas: 9,6 Nm³ lucht/Nm³ (FD part 10 "Burners.Stoichiometric") en ≈ 36 MJ/Nm³', () => {
    const ng = lib.get('NG');
    expect(ng.airStoichNm3PerNm3).toBeGreaterThan(9.5);
    expect(ng.airStoichNm3PerNm3).toBeLessThan(9.75);
    expect(ng.lhvNm3 / 1000).toBeCloseTo(36.2, 0);
  });
  it('"copy composition": papierrejet 14,35 MJ/kg bij 37 % vocht (Blue Paper)', () => {
    const c = compositionFromLHV(14.35, 37, 9);
    const f = resolveFuel({ id: 'x', name: 'x', phase: 'solid', basis: 'ultimate', ultimate: c.ultimate });
    expect(f.lhv / 1000).toBeCloseTo(14.35, 1);
    expect(lib.get('SW2').lhv / 1000).toBeCloseTo(14.35, 1);
  });
  it('moleculaire component uit de stoffendatabank (tolueen ≈ 40,6 MJ/kg)', () => {
    const f = resolveFuel({ id: 't', name: 'tolueen', phase: 'liquid', basis: 'components', components: [{ formula: 'C7H8', pct: 100 }] });
    expect(f.lhv / 1000).toBeGreaterThan(40);
    expect(f.lhv / 1000).toBeLessThan(41.5);
    expect(f.warnings).toEqual([]);
  });
  it('energiesluiting van de opsplitsing: Σ LHV(species) + qPyro + char = LHV + latente warmte', () => {
    for (const f of lib.list()) {
      let q = 0;
      SPECIES.forEach((s, i) => (q += f.volProducts[i] * ((LHV_SPECIES as Record<string, number>)[s] ?? 0)));
      const total = (q + f.qPyro) * f.vol + f.charC * (393510 / 12.011);
      expect(total).toBeCloseTo(f.lhv + 2442.9 * f.w.H2O * (f.spec.phase === 'gas' ? 0 : 1), -1);
    }
  });
  it('samenstelling wijzigen tijdens bedrijf: LHV en luchtbehoefte volgen', () => {
    const l = new FuelLibrary();
    const before = l.get('SW1');
    const after = l.update('SW1', { ultimate: { ...before.spec.ultimate!, C: 44, H2O: 10, ash: 24.4 } });
    expect(after.lhv).toBeGreaterThan(before.lhv * 1.2);
    expect(after.airStoichKg).toBeGreaterThan(before.airStoichKg);
    expect(l.version).toBeGreaterThan(0);
  });
  it('HHV-override (Leiddraad: invullen als de berekende LHV sterk afwijkt) met waarschuwing', () => {
    const l = new FuelLibrary();
    const f = l.update('SW1', { hhvOverride: 25 });
    expect(f.hhv).toBe(25000);
    expect(f.warnings.some((w) => w.includes('HHV-override'))).toBe(true);
  });
  it('validatie: negatieve waarden geweigerd, som ≠ 100 genormaliseerd', () => {
    expect(() => resolveFuel({ id: 'x', name: 'x', phase: 'solid', basis: 'ultimate', ultimate: { C: -1, H: 5, O: 10, N: 0, S: 0, Cl: 0, F: 0, H2O: 10, ash: 76 } })).toThrow();
    const f = resolveFuel({ id: 'x', name: 'x', phase: 'solid', basis: 'ultimate', ultimate: { C: 50, H: 6, O: 40, N: 0, S: 0, Cl: 0, F: 0, H2O: 10, ash: 10 } });
    expect(f.warnings[0]).toContain('genormaliseerd');
  });
  it('gasvormige brandstof met eigen samenstelling (afvalgas)', () => {
    const l = new FuelLibrary();
    const wg = l.update('WG', { components: [{ formula: 'H2', pct: 40 }, { formula: 'N2', pct: 60 }] });
    expect(wg.lhvNm3 / 1000).toBeCloseTo(0.4 * 10.78, 1);
  });
});
