/**
 * Voorbeeld van regel- en vergrendelingslogica als configuratie (geen code), op echte tags van de Struga-installatie.
 *
 * Dit is hoe de logica van een klant ingelezen kan worden: een regeldiagram (functieblokken) en een cause & effect-
 * matrix, beide gewone JSON. Dit voorbeeld leest alleen en schrijft niets naar de installatie; het wordt niet
 * standaard geladen. Inladen: `addDemoLogic(world.plant)`.
 */
import type { DiagramConfig } from '../../model/control/fb/diagram';
import type { CeConfig } from '../../model/control/ce';
import type { Plant } from '../../model/control/plant';

/** SCC-temperatuur: 2oo3-mediaan, hoog-hoog-stemming met degradatie bij een slecht kanaal, vertraging en trend */
export const DEMO_SCC: DiagramConfig = {
  tag: 'DEMO-SCC',
  description: 'SCC-temperatuur 2oo3 (voorbeeld van een diagram als configuratie)',
  blocks: [
    { id: 'med', type: 'Median', description: '2oo3-mediaan van TT-04001A/B/C', in: { in: ['TI-04001A:pv', 'TI-04001B:pv', 'TI-04001C:pv'] } },
    {
      id: 'hh', type: 'VotingLogic', description: 'hoog-hoog 2oo3, slecht kanaal (buiten 0–1600 °C) → 1oo2',
      params: { m: 2, limit: 1250, high: true, badLo: 0, badHi: 1600, badMode: 'IGNORE' },
      in: { in: ['TI-04001A:pv', 'TI-04001B:pv', 'TI-04001C:pv'] },
    },
    { id: 'hhDelay', type: 'TimerOn', description: '2 s bevestiging', params: { delay: 2 }, in: { in: 'hh' } },
    { id: 'low', type: 'CompareLow', description: 'onder 850 °C (wettelijke minimumtemperatuur, 2 s)', params: { limit: 850, hysteresis: 10 }, in: { in: 'med' } },
    { id: 'rate', type: 'RateOfChange', description: 'stijgsnelheid in °C/s, gefilterd', params: { tau: 10 }, in: { in: 'med' } },
    { id: 'rateMin', type: 'Multiply', description: 'naar °C/min', in: { in: ['rate', 60] } },
  ],
};

/** cause & effect: trips van de oven en de naverbrandingskamer (voorbeeld; de echte trips zitten in de units) */
export const DEMO_CE: CeConfig = {
  title: 'DEMO-CE',
  effects: [
    { id: 'FEED_STOP', text: 'Afvalvoeding stop', latch: true },
    { id: 'SBU_MIN', text: 'Steunbrander naar minimum' },
  ],
  causes: [
    { id: 'SCC_HH', text: 'SCC-temperatuur hoog-hoog (2oo3)', tag: 'DEMO-SCC:hhDelay.out', op: '==', value: 1, effects: ['FEED_STOP', 'SBU_MIN'] },
    { id: 'SCC_LOW', text: 'SCC-temperatuur onder 850 °C', tag: 'DEMO-SCC:low.out', op: '==', value: 1, delay: 60, effects: ['FEED_STOP'] },
    { id: 'KILN_P_HI', text: 'Ovendruk hoog (PICS-02001 > 2 mbar)', tag: 'PICS-02001:pv', op: '>', value: 2, delay: 5, effects: ['FEED_STOP'] },
  ],
};

export function addDemoLogic(plant: Plant): void {
  plant.addDiagram(DEMO_SCC);
  plant.addCauseEffect(DEMO_CE);
}
