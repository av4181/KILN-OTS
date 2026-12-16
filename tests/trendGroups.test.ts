import { describe, expect, it } from 'vitest';
import { buildKilnWorld } from '../src/controller/kilnWorld';
import { TREND_GROUPS, penPath } from '../src/view/trendGroups';

describe('trendgroepen', () => {
  it('elke pen verwijst naar een geregistreerde historian-reeks', () => {
    const w = buildKilnWorld('hot');
    w.plant.tick(2);
    const missing = TREND_GROUPS.flatMap((g) => g.pens.map((p) => `${g.id}:${penPath(p)}`)).filter((x) => !w.plant.historian.params.has(x.split(':')[1]));
    expect(missing).toEqual([]);
  });
  it('ketel- en voedingswatergroepen aanwezig, maximaal 8 pennen per groep', () => {
    for (const id of ['BFW', 'DA', 'DRUM', 'BOILER', 'FGT']) expect(TREND_GROUPS.some((g) => g.id === id)).toBe(true);
    for (const g of TREND_GROUPS) expect(g.pens.length).toBeLessThanOrEqual(8);
  });
});
