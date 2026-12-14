/**
 * L1 – overzicht (home) van de Struga-lijn: voeding → draaitrommeloven → naverbrander → ketel, met de kernwaarden
 * en een navigatieblok naar elk display van de display set.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { DISPLAYS, displayChildren } from './displays';
import { fmt, h, makeStage, s } from './dom';
import { aiGem, pidGem, type Gem } from './gems';
import { area, connector, heat, line, text, title, valueBox } from './draw';
import { seqGem } from './kilnDisplays';

const W = 1600, H = 900;

export const homeDisplay: DisplayDef = {
  id: 'HOME', nav: 'Home', title: 'STRUGA ROTARY KILN LINE – OVERVIEW', revisions: ['P&ID 0001–0006'], level: 1,
  units: ['H-02001', 'I-04001'],
  build(app) {
    const { outer, stage } = makeStage(W, H);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
    const gems: Gem[] = [];
    const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
    const w = app.cat, k = w.k;
    svg.append(area(20, 40, 1560, 520, 'PROCESS OVERVIEW (click a unit to open its display)'), area(20, 570, 1560, 320, 'DISPLAYS'));

    // ── klikbare procesblokken ──
    const block = (x: number, y: number, bw: number, bh: number, label: string, target: string, cls = 'vessel'): SVGElement => {
      const r = s('rect', { x, y, width: bw, height: bh, class: cls, style: 'cursor:pointer' });
      const g = s('g', { class: 'home-blk' }, r, text(x + bw / 2, y + bh + 16, label, 'glabel b', 'middle'));
      g.addEventListener('click', () => app.showDisplay(target));
      svg.append(g);
      return r;
    };
    // voeding
    block(60, 200, 160, 130, 'FEED C-01001…C-01005', 'FEED');
    svg.append(line([220, 265, 340, 265], 'ash', true));
    // kiln (schuin)
    const kilnR = block(340, 220, 520, 90, 'ROTARY KILN H-02001', 'KILN', 'k-cell');
    // brander + lansen kiln
    svg.append(line([250, 350, 340, 350, 340, 300], 'oil', true), text(250, 344, 'B-02001', 'glabel dim'));
    svg.append(line([250, 380, 360, 380, 360, 300], 'liq', true), text(250, 374, 'L-02001/2/3', 'glabel dim'));
    // SCC
    svg.append(line([860, 265, 940, 265], 'flue', true));
    const sccR = block(940, 90, 150, 360, 'SCC I-04001', 'SCC', 'k-cell');
    svg.append(line([1090, 110, 1300, 110], 'flue', true), text(1300, 104, 'BOILER (PID 0008)', 'glabel dim', 'end'), connector(app, 1310, 96, 120, 'BOILER ►', 'BOILER'));
    svg.append(line([800, 360, 940, 360], 'oil', true), text(800, 354, 'B-04001', 'glabel dim'));
    svg.append(line([800, 390, 940, 390], 'liq', true), text(800, 384, 'L-04001/2', 'glabel dim'));
    svg.append(line([1015, 450, 1015, 500], 'ash', true));
    block(960, 500, 110, 26, '', 'SCC', 'deash');
    svg.append(text(1080, 518, 'C-04001 wet ash', 'glabel dim'));
    // waarden
    add(pidGem(app, 'TICS-04002', 520, 80));
    add(aiGem(app, 'TIA-02001', 360, 100));
    add(aiGem(app, 'PICS-02001', 360, 140));
    add(pidGem(app, 'TICAS-04001', 1110, 160));
    add(aiGem(app, 'AIAS-08004', 1110, 240));
    add(aiGem(app, 'FIA-05003', 420, 400)); add(aiGem(app, 'FIA-06003', 600, 400));
    add(seqGem(app, 60, 440, 250, 'rk'));
    add(seqGem(app, 1110, 300, 250, 'scc'));
    const vb = (x: number, y: number, lbl: string, val: () => string, alarm?: () => boolean) => { const v = valueBox(x, y, 300, lbl, val, { alarm }); stage.append(v.el); gems.push(v); };
    vb(1260, 300 + 70, 'Solid waste feed (20 min)', () => `${fmt(k.solidFeedAvg, 0)} kg/h`);
    vb(1260, 410, 'Feeding permissive', () => (w.io.out.wasteRelease && !w.feedBlockReason() ? 'RELEASED' : 'BLOCKED'), () => !w.io.out.wasteRelease);
    vb(1260, 450, 'SCC residence > 850 °C', () => `${fmt(k.scc.residence, 1)} s`, () => k.scc.T < 850);
    vb(1260, 490, 'Emergency release XV-04001', () => (w.sccu.release.latched ? 'OPEN' : 'closed'), () => w.sccu.release.latched);

    // ── windroos (zoals het overzicht van Lanxess): windrichting = waar de wind vandaan komt, snelheid en buitentemperatuur ──
    const cx = 1490, cy = 150, R = 58;
    const rose = s('g', { class: 'rose' },
      s('circle', { cx, cy, r: R, class: 'rose-c' }), s('circle', { cx, cy, r: R * 0.55, class: 'rose-c2' }),
      ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => s('line', { x1: cx + Math.sin((a * Math.PI) / 180) * R * (a % 90 ? 0.82 : 0.7), y1: cy - Math.cos((a * Math.PI) / 180) * R * (a % 90 ? 0.82 : 0.7), x2: cx + Math.sin((a * Math.PI) / 180) * R, y2: cy - Math.cos((a * Math.PI) / 180) * R, class: 'rose-t' })),
      text(cx, cy - R - 6, 'N', 'rose-l', 'middle'), text(cx + R + 10, cy + 5, 'O', 'rose-l', 'middle'), text(cx, cy + R + 16, 'Z', 'rose-l', 'middle'), text(cx - R - 10, cy + 5, 'W', 'rose-l', 'middle'));
    const arrow = s('path', { class: 'rose-a', d: `M${cx} ${cy - R + 6} L${cx - 9} ${cy - R + 26} L${cx - 3} ${cy - R + 24} L${cx - 3} ${cy + R * 0.45} L${cx + 3} ${cy + R * 0.45} L${cx + 3} ${cy - R + 24} L${cx + 9} ${cy - R + 26} Z` });
    rose.append(arrow);
    svg.append(rose, text(cx, 46 + 6, 'Wind (Belgium, OTS)', 'glabel dim', 'middle'));
    add(aiGem(app, 'SI-09001', 1340, 236)); add(aiGem(app, 'TI-09001', 1462, 236)); add(aiGem(app, 'ZI-09001', 1340, 274));
    const windTxt = text(1464, 300, '', 'glabel b', 'start');
    svg.append(windTxt);
    const COMPASS = ['N', 'NNO', 'NO', 'ONO', 'O', 'OZO', 'ZO', 'ZZO', 'Z', 'ZZW', 'ZW', 'WZW', 'W', 'WNW', 'NW', 'NNW'];

    // ── navigatieblok: elk display van de set ──
    const nav = h('div', { class: 'home-nav', style: 'position:absolute;left:40px;top:600px;width:1520px' });
    for (const l2 of displayChildren('HOME')) {
      const col = h('div', { class: 'home-col' },
        h('button', { class: 'home-l2', onclick: () => app.showDisplay(l2.id) }, h('b', null, l2.nav), h('span', null, l2.title)),
        ...displayChildren(l2.id).flatMap((l3) => [
          h('button', { class: 'home-l3', onclick: () => app.showDisplay(l3.id) }, h('b', null, l3.nav), h('span', null, l3.title)),
          ...(displayChildren(l3.id).length ? [h('div', { class: 'home-l4row' }, ...displayChildren(l3.id).map((l4) => h('button', { class: 'home-l4', title: l4.title, onclick: () => app.showDisplay(l4.id) }, l4.nav)))] : []),
        ]));
      nav.append(col);
    }
    const extra = DISPLAYS.filter((d) => d.parent === undefined && d.id !== 'HOME');
    if (extra.length) nav.append(h('div', { class: 'home-col' }, ...extra.map((d) => h('button', { class: 'home-l2', onclick: () => app.showDisplay(d.id) }, h('b', null, d.nav), h('span', null, d.title)))));
    stage.append(nav);
    stage.prepend(svg);
    stage.append(title(this.title, W));
    void connector;
    return {
      el: outer, gems,
      update: () => {
        kilnR.setAttribute('style', `cursor:pointer;fill:${heat(w.plant.pid('TICS-04002').pv)}`);
        sccR.setAttribute('style', `cursor:pointer;fill:${heat(k.scc.T)}`);
        const dir = app.plant.ai('ZI-09001').pv;
        // de pijl wijst in de richting waarin de wind waait (van "dir" naar het tegenovergestelde punt)
        arrow.setAttribute('transform', `rotate(${dir + 180} ${cx} ${cy})`);
        windTxt.textContent = `from ${COMPASS[Math.round(dir / 22.5) % 16]} ${dir.toFixed(0)}°`;
      },
    };
  },
};
