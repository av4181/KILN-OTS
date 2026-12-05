import type { App } from './app';
import type { Gem } from './gems';
import { feedDisplay, kilnDisplay } from './kilnDisplays';
import { bmsDisplay } from './bmsDisplay';
import { h, makeStage } from './dom';
import { title } from './draw';
import { TrendChart } from './trend';

/** Een procesdisplay (zoals een DeltaV Live-graphic): id, titel, revisie en een bouwfunctie die gems en animaties levert. */
export interface DisplayInstance {
  el: HTMLElement;
  gems: Gem[];
  update(): void;
  dispose?(): void;
}
export interface DisplayDef {
  id: string;
  /** tekst op de navigatieknop */
  nav: string;
  title: string;
  revisions: string[];
  /** unit waarvan het alarmrollup-kleur op de navigatieknop komt */
  unit?: string;
  /** extra units voor alarm-rollup (naast `unit`) */
  units?: string[];
  /** hiërarchieniveau (1 = overzicht … 4 = diagnose, zoals in DeltaV Live display sets) */
  level: 1 | 2 | 3 | 4;
  /** parent-display (voor de UP-pijl en de tab-dropdown) */
  parent?: string;
  build(app: App): DisplayInstance;
}

const trendDisplay: DisplayDef = {
  id: 'TRENDS', nav: 'Trends', title: 'ROTARY KILN TRENDS', revisions: [], level: 2, parent: 'KILN',
  build(app) {
    const W = 1600, H = 900;
    const { outer, stage } = makeStage(W, H);
    const mk = (y: number, ttl: string, paths: [string, number, number][], dashed: string[] = []) => {
      const chart = new TrendChart(app, paths.map((p) => p[0]), { axes: true, height: 200, span: 3600, scales: Object.fromEntries(paths.map((p) => [p[0], [p[1], p[2]] as [number, number]])), dashed: new Set(dashed) });
      stage.append(h('div', { class: 'rx-trend', style: `position:absolute;left:30px;top:${y}px;width:1540px` }, h('div', { class: 'trend-title' }, ttl), chart.el));
      return chart;
    };
    const c = [
      mk(60, 'Temperatures °C (0–1400): TICS-04002 PV / SP (dashed), TIA-02001 kiln front, TI-04001 deashing chamber', [['TICS-04002/PV', 0, 1400], ['TICS-04002/SP', 0, 1400], ['TIA-02001/PV.CV', 0, 1400], ['TI-04001/PV.CV', 0, 1400]], ['TICS-04002/SP']),
      mk(330, 'Air / fuel: FICAS-02001 primary air (0–25000 Nm³/h, SP dashed), FIC-05001 fuel gas (0–800 Nm³/h), O2 AIAS-08004 (0–25 %)', [['FICAS-02001/PV', 0, 25000], ['FICAS-02001/SP', 0, 25000], ['FIC-05001/PV', 0, 800], ['AIAS-08004/PV.CV', 0, 25]], ['FICAS-02001/SP']),
      mk(600, 'Feeding: WIAS-01001 chute weight (0–3000 kg), TIAS-01001 chute temperature (0–200 °C), PICS-02001 kiln pressure (−5…5 mbarg)', [['WIAS-01001/PV.CV', 0, 3000], ['TIAS-01001/PV.CV', 0, 200], ['PICS-02001/PV.CV', -5, 5]]),
    ];
    stage.append(title(this.title, W));
    return { el: outer, gems: [], update: () => c.forEach((x) => x.draw()), dispose: () => c.forEach((x) => x.dispose()) };
  },
};

/** Volgorde = tabvolgorde (P&ID-volgorde: kiln-overzicht → voeding → BMS → trends). */
export const DISPLAYS: DisplayDef[] = [kilnDisplay, feedDisplay, bmsDisplay, trendDisplay];
export const DISPLAY_SET = { name: 'H-02001', home: 'KILN' };
export const displayChildren = (id: string): DisplayDef[] => DISPLAYS.filter((d) => d.parent === id);
