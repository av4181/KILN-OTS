/**
 * Gasanalyse (QT-04010 kiln-uitlaat, QT-04030 SCC-uitlaat) en een inschatting van de bodemas aan de kiln-uitlaat.
 * Hangt niet in de L1–L4-boom (zoals Trends): bereikbaar via Home en de knoppen op het kiln- en SCC-display.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { fmt, h, makeStage, s } from './dom';
import { aiGem, type Gem } from './gems';
import { area, connector, text, title, valueBox } from './draw';
import { ANALYSERS, ANALYSER_KEYS } from '../controller/analyzerUnit';
import { ASH_COMPONENTS, toRefO2 } from '../model/process/plant/emissions';

const W = 1600, H = 900;
const MG_KEYS = new Set(['CO', 'NO', 'NO2', 'SO2', 'HCl', 'HF']);

export const analysisDisplay: DisplayDef = {
  id: 'ANALYSIS', nav: 'Analysis', title: 'GAS ANALYSIS KILN / SCC OUTLET – BOTTOM ASH ESTIMATE', revisions: ['OTS'], level: 2,
  units: ['QT-ANALYSERS'],
  build(app) {
    const { outer, stage } = makeStage(W, H);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
    const gems: Gem[] = [];
    const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
    const w = app.cat, e = w.k.emis;
    const upd: (() => void)[] = [];
    ANALYSERS.forEach((set, j) => {
      const x0 = 20 + j * 790;
      svg.append(area(x0, 40, 770, 500, `${set.qt} – ${set.title.toUpperCase()}`));
      svg.append(text(x0 + 20, 74, 'Component', 'glabel b'), text(x0 + 250, 74, 'Measured (FTIR)', 'glabel b'), text(x0 + 420, 74, '@ 11 % O2 dry', 'glabel b'), text(x0 + 560, 74, 'Model (no delay)', 'glabel b'));
      ANALYSER_KEYS.forEach((k, i) => {
        const y = 86 + i * 42;
        const tag = set.tags[k];
        const ai = app.plant.ai(tag);
        svg.append(text(x0 + 20, y + 22, `${k}`, 'glabel b'), text(x0 + 80, y + 22, ai.eu, 'glabel dim'));
        add(aiGem(app, tag, x0 + 250, y));
        const norm = h('div', { class: 'an-norm', style: `left:${x0 + 420}px;top:${y + 8}px` });
        const model = h('div', { class: 'an-norm dim', style: `left:${x0 + 560}px;top:${y + 8}px` });
        stage.append(norm, model);
        upd.push(() => {
          const o2 = app.plant.ai(set.tags.O2).pv;
          norm.textContent = MG_KEYS.has(k) ? `${fmt(toRefO2(ai.pv, o2), 0)} mg/Nm³` : '';
          const m = (set.id === 'kiln' ? e.kiln : e.scc)[k];
          model.textContent = `${fmt(m, MG_KEYS.has(k) ? 0 : 2)}`;
        });
      });
      const nox = valueBox(x0 + 20, 510 - 4, 360, 'NOx as NO2 @ 11 % O2', () => {
        const a = app.plant.ai(set.tags.NO).pv * (46.006 / 30.006) + app.plant.ai(set.tags.NO2).pv;
        return `${fmt(toRefO2(a, app.plant.ai(set.tags.O2).pv), 0)} mg/Nm³`;
      });
      stage.append(nox.el); gems.push(nox);
      const fl = valueBox(x0 + 400, 510 - 4, 350, 'Dry flue gas (model)', () => `${fmt((set.id === 'kiln' ? e.kiln : e.scc).dryNm3h, 0)} Nm³/h`);
      stage.append(fl.el); gems.push(fl);
    });

    // ── bodemas ──
    svg.append(area(20, 550, 1560, 340, 'BOTTOM ASH AT THE KILN OUTLET → C-04001 (estimate: mineral ash per waste type + unburnt from the kiln model)'));
    const vb = (x: number, y: number, label: string, get: () => string, alarm?: () => boolean, tip?: string) => { const v = valueBox(x, y, 330, label, get, { alarm, title: tip }); stage.append(v.el); gems.push(v); };
    vb(40, 580, 'Bottom ash (dry)', () => `${fmt(e.ash.kgh, 0)} kg/h`);
    vb(40, 620, 'Temperature at the kiln outlet', () => `${fmt(e.ash.T, 0)} °C`);
    vb(40, 660, 'TOC (unburnt carbon)', () => `${fmt(e.ash.TOC, 2)} %`, () => e.ash.TOC >= 3, 'IED art. 50(1): TOC < 3 %');
    vb(40, 700, 'Loss on ignition (LOI)', () => `${fmt(e.ash.LOI, 2)} %`, () => e.ash.LOI >= 5, 'IED art. 50(1): LOI < 5 %');
    vb(40, 740, 'Molten fraction (slag)', () => `${fmt(e.ash.slag, 1)} %`, () => e.ash.slag > 30, 'Slag above the ash fusion temperature: risk of ring formation');
    vb(40, 780, 'Burnout (TOC < 3 % or LOI < 5 %)', () => (e.ash.TOC < 3 || e.ash.LOI < 5 ? 'OK' : 'NOT OK'), () => !(e.ash.TOC < 3 || e.ash.LOI < 5));
    const src = h('div', { class: 'an-src', style: 'left:40px;top:830px;width:330px' });
    stage.append(src);
    // oxidetabel met balken
    const tb = h('div', { class: 'an-ash', style: 'left:400px;top:600px;width:1160px' });
    const rows = ASH_COMPONENTS.map((c) => {
      const bar = h('span', { class: 'an-bar' });
      const val = h('span', { class: 'an-v' });
      const metal = c === 'Zn' || c === 'Cu' || c === 'Pb';
      tb.append(h('div', { class: 'an-row' }, h('span', { class: 'an-k' }, c), h('span', { class: 'an-track' }, bar), val));
      return { c, bar, val, metal };
    });
    stage.append(tb);
    svg.append(connector(app, 1300, 556, 130, '◄ ROTARY KILN', 'KILN'), connector(app, 1440, 556, 130, 'SCC ►', 'SCC'));
    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        for (const u of upd) u();
        for (const r of rows) {
          const v = e.ash.comp[r.c];
          r.val.textContent = r.metal ? `${fmt(v, 0)} mg/kg` : `${fmt(v, 2)} %`;
          r.bar.style.width = `${Math.min(100, r.metal ? v / 100 : v * 1.5)}%`;
        }
        src.textContent = 'Ash from: ' + Object.entries(e.ash.sources).map(([k, v]) => `${k} ${fmt(v, 0)} %`).join(' · ');
      },
    };
  },
};
