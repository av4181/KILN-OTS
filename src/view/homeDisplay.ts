/**
 * L1 – overzicht (home) van de Struga-lijn: voeding → draaitrommeloven → naverbrander → ketel → rookgasreiniging
 * (EV-koeler, reactor + kalk, doekenfilter, scrubber, ID-fan, schouw; elk blok opent zijn L2-display), met de kernwaarden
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
  id: 'HOME', nav: 'Home', title: 'STRUGA ROTARY KILN LINE – OVERVIEW', revisions: ['P&ID 0001–0016'], level: 1,
  units: ['H-02001', 'I-04001', 'G-08001', 'B-08001', 'T-09001', 'R-10001', 'S-11001', 'R-12001', 'F-14001', 'T-14001'],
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
    const sccR = block(940, 90, 150, 250, 'SCC I-04001', 'SCC', 'k-cell');
    svg.append(line([860, 290, 940, 290], 'oil', true), text(870, 284, 'B-04001', 'glabel dim'));
    svg.append(line([860, 320, 940, 320], 'liq', true), text(870, 314, 'L-04001/2', 'glabel dim'));
    svg.append(line([1015, 340, 1015, 362], 'ash', true));
    block(960, 362, 110, 20, '', 'SCC', 'deash');
    svg.append(text(954, 377, 'C-04001', 'glabel dim', 'end'));
    // ── ketel B-08001 (vorm zoals PD-0008, verkleind): trommel boven, 1e/2e trek, horizontaal deel, uitlaatkegel ──
    // daarachter komt later de quench en de rookgasreiniging (plaats vrijgehouden)
    const bx = 1130, by = 70;
    const boilerCells = {
      p1: s('rect', { x: bx, y: by + 45, width: 48, height: 115, class: 'k-cell' }),
      p2: s('rect', { x: bx + 48, y: by + 45, width: 32, height: 115, class: 'k-cell' }),
      hx: s('polygon', { points: `${bx + 80},${by + 60} ${bx + 175},${by + 60} ${bx + 190},${by + 85} ${bx + 190},${by + 105} ${bx + 175},${by + 125} ${bx + 80},${by + 125}`, class: 'k-cell' }),
    };
    const boilerG = s('g', { class: 'home-blk', style: 'cursor:pointer' },
      boilerCells.p1, boilerCells.p2, boilerCells.hx,
      s('line', { x1: bx + 48, y1: by + 45, x2: bx + 48, y2: by + 145, class: 'k-shell', style: 'stroke-width:1.5' }),
      ...[0, 1, 2, 3].map((i) => s('line', { x1: bx + 95 + 20 * i, y1: by + 66, x2: bx + 95 + 20 * i, y2: by + 119, class: 'tube' })),
      ...[[bx, bx + 48], [bx + 48, bx + 80], [bx + 80, bx + 128], [bx + 128, bx + 175]].map(([a, c]) => s('polygon', { points: `${a},${a < bx + 80 ? by + 160 : by + 125} ${c},${a < bx + 80 ? by + 160 : by + 125} ${(a + c) / 2 + 4},${by + 178} ${(a + c) / 2 - 4},${by + 178}`, class: 'vessel' })),
      s('rect', { x: bx + 25, y: by, width: 120, height: 24, rx: 12, class: 'vessel' }),
      s('line', { x1: bx + 40, y1: by + 24, x2: bx + 40, y2: by + 45, class: 'sig' }), s('line', { x1: bx + 130, y1: by + 24, x2: bx + 130, y2: by + 60, class: 'sig' }),
      text(bx + 85, by + 16, 'G-08001', 'glabel dim', 'middle'),
      text(bx + 95, by + 200, 'BOILER B-08001', 'glabel b', 'middle'));
    boilerG.addEventListener('click', () => app.showDisplay('BOILER'));
    const drumLvl = s('rect', { x: bx + 148, y: by, width: 7, height: 24, class: 'lvl-track' });
    const drumFill = s('rect', { x: bx + 148, y: by + 24, width: 7, height: 0, style: 'fill:#17357a' });
    svg.append(boilerG, drumLvl, drumFill);
    svg.append(line([1090, 110, 1110, 110, 1110, by + 70, bx, by + 70], 'flue', true));
    // ── rookgasreiniging (vereenvoudigd, van rechts naar links): EV-koeler → reactor → doekenfilter → scrubber → ID-fan → schouw ──
    svg.append(line([bx + 190, by + 95, 1340, by + 95, 1340, 465, 1090, 465], 'flue', true));
    const FY0 = 420, FH = 90;
    const fgtVal: { el: SVGElement; get: () => string }[] = [];
    const fgtBlock = (x: number, bw: number, label: string, target: string, get: () => string, body?: SVGElement[]): SVGElement => {
      const r = s('rect', { x, y: FY0, width: bw, height: FH, class: 'k-cell', style: 'cursor:pointer' });
      const v = text(x + bw / 2, FY0 + FH + 32, '', 'glabel dim', 'middle');
      const g = s('g', { class: 'home-blk', style: 'cursor:pointer' }, r, ...(body ?? []), text(x + bw / 2, FY0 + FH + 16, label, 'glabel b', 'middle'), v);
      g.addEventListener('click', () => app.showDisplay(target));
      svg.append(g);
      fgtVal.push({ el: v, get });
      return r;
    };
    const evR = fgtBlock(1000, 90, 'EV COOLER T-09001', 'QUENCH', () => `${fmt(w.plant.ai('TT-09006').pv, 0)} °C`,
      [0, 1, 2].map((i) => s('polygon', { points: `${1025 + 20 * i},${FY0 + 12} ${1019 + 20 * i},${FY0 + 26} ${1031 + 20 * i},${FY0 + 26}`, style: 'fill:#4aa3df;opacity:0.7;pointer-events:none' })));
    svg.append(line([1000, 465, 950, 465], 'flue', true));
    const reR = fgtBlock(870, 80, 'REACTOR R-10001', 'REACTOR', () => `lime ${fmt(w.plant.pid('FIC-16021').pv, 0)} kg/h`);
    // kalk naar de reactor
    const limeG = s('g', { class: 'home-blk', style: 'cursor:pointer' }, s('rect', { x: 875, y: 384, width: 70, height: 20, class: 'vessel' }), text(910, 398, 'LIME', 'glabel b', 'middle'));
    limeG.addEventListener('click', () => app.showDisplay('LIME'));
    svg.append(limeG, line([910, 404, 910, FY0], 'ash', true));
    svg.append(line([870, 465, 830, 465], 'flue', true));
    const bhR = fgtBlock(700, 130, 'BAG FILTER S-11001', 'BHF', () => `ΔP ${fmt(w.plant.ai('PDIS-11007').pv, 1)} mbar`,
      [0, 1, 2, 3, 4, 5].map((i) => s('line', { x1: 714 + 20 * i, y1: FY0 + 14, x2: 714 + 20 * i, y2: FY0 + FH - 14, class: 'k-shell', style: 'pointer-events:none' })));
    svg.append(line([700, 465, 660, 465], 'flue', true));
    const scR = fgtBlock(560, 100, 'SCRUBBER R-12001', 'SCRUBBER', () => `pH ${fmt(w.plant.pid('AICA-12004').pv, 1)} · ${fmt(w.plant.ai('UY-12001').pv, 0)} °C`,
      [s('rect', { x: 568, y: FY0 + 8, width: 30, height: FH - 16, class: 'vessel', style: 'pointer-events:none' }), s('rect', { x: 612, y: FY0 + 8, width: 40, height: FH - 16, class: 'vessel', style: 'pointer-events:none' })]);
    svg.append(line([560, 465, 512, 465], 'flue', true));
    const fanC = s('circle', { cx: 480, cy: 465, r: 30, class: 'k-cell' });
    const fanG = s('g', { class: 'home-blk', style: 'cursor:pointer' }, fanC,
      s('path', { d: 'M480 465 L480 440 M480 465 L502 478 M480 465 L458 478', class: 'k-shell', style: 'pointer-events:none' }),
      text(480, FY0 + FH + 16, 'ID FAN F-14001', 'glabel b', 'middle'));
    const fanV = text(480, FY0 + FH + 32, '', 'glabel dim', 'middle');
    fanG.append(fanV);
    fanG.addEventListener('click', () => app.showDisplay('IDF'));
    svg.append(fanG, line([450, 465, 379, 465], 'flue', true));
    const stG = s('g', { class: 'home-blk', style: 'cursor:pointer' }, s('rect', { x: 345, y: 392, width: 34, height: 118, class: 'vessel' }), text(362, FY0 + FH + 16, 'STACK T-14001', 'glabel b', 'middle'));
    const stV = text(362, FY0 + FH + 32, '', 'glabel dim', 'middle');
    stG.append(stV);
    stG.addEventListener('click', () => app.showDisplay('IDF'));
    svg.append(stG);
    // waarden
    add(pidGem(app, 'TICS-04002', 520, 80));
    add(aiGem(app, 'TIA-02001', 360, 100));
    add(aiGem(app, 'PICS-02001', 360, 140));
    add(aiGem(app, 'LICAS-08001', 1100, 285)); add(aiGem(app, 'FY-08001', 1210, 285)); add(aiGem(app, 'AIAS-08004', 1360, 285));
    add(pidGem(app, 'TICAS-04001', 1110, 320));
    add(aiGem(app, 'FIA-05003', 420, 330)); add(aiGem(app, 'FIA-06003', 700, 330));
    add(seqGem(app, 60, 440, 250, 'rk'));
    add(seqGem(app, 1100, 392, 230, 'scc'));
    const vb = (x: number, y: number, lbl: string, val: () => string, alarm?: () => boolean) => { const v = valueBox(x, y, 205, lbl, val, { alarm }); stage.append(v.el); gems.push(v); };
    vb(1370, 320, 'Feed 20 min', () => `${fmt(k.solidFeedAvg, 0)} kg/h`);
    vb(1370, 357, 'Feeding permissive', () => (w.io.out.wasteRelease && !w.feedBlockReason() ? 'RELEASED' : 'BLOCKED'), () => !w.io.out.wasteRelease);
    vb(1370, 394, 'SCC residence', () => `${fmt(k.scc.residence, 1)} s`, () => k.scc.T < 850);
    vb(1370, 431, 'Emergency release', () => (w.sccu.release.latched ? 'OPEN' : 'closed'), () => w.sccu.release.latched);
    vb(1370, 468, 'Boiler steam', () => `${fmt(3.6 * w.ws.flows.export, 1)} t/h`);
    vb(1370, 505, 'Boiler SIS', () => w.boiler.trip() ? 'TRIP' : 'ok', () => w.boiler.trip() !== null);

    // ── windroos (zoals het overzicht van Lanxess): windrichting = waar de wind vandaan komt, snelheid en buitentemperatuur ──
    const cx = 112, cy = 138, R = 40;
    const rose = s('g', { class: 'rose' },
      s('circle', { cx, cy, r: R, class: 'rose-c' }), s('circle', { cx, cy, r: R * 0.55, class: 'rose-c2' }),
      ...[0, 45, 90, 135, 180, 225, 270, 315].map((a) => s('line', { x1: cx + Math.sin((a * Math.PI) / 180) * R * (a % 90 ? 0.82 : 0.7), y1: cy - Math.cos((a * Math.PI) / 180) * R * (a % 90 ? 0.82 : 0.7), x2: cx + Math.sin((a * Math.PI) / 180) * R, y2: cy - Math.cos((a * Math.PI) / 180) * R, class: 'rose-t' })),
      text(cx, cy - R - 6, 'N', 'rose-l', 'middle'), text(cx + R + 10, cy + 5, 'O', 'rose-l', 'middle'), text(cx, cy + R + 16, 'Z', 'rose-l', 'middle'), text(cx - R - 10, cy + 5, 'W', 'rose-l', 'middle'));
    const arrow = s('path', { class: 'rose-a', d: `M${cx} ${cy - R + 6} L${cx - 9} ${cy - R + 26} L${cx - 3} ${cy - R + 24} L${cx - 3} ${cy + R * 0.45} L${cx + 3} ${cy + R * 0.45} L${cx + 3} ${cy - R + 24} L${cx + 9} ${cy - R + 26} Z` });
    rose.append(arrow);
    svg.append(rose);
    add(aiGem(app, 'SI-09001', 180, 80)); add(aiGem(app, 'TI-09001', 180, 118)); add(aiGem(app, 'ZI-09001', 180, 156));
    const windTxt = text(305, 96, '', 'glabel b', 'start');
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
        const f = w.fgt;
        evR.setAttribute('style', `cursor:pointer;fill:${heat(f.gct.out.tOut)}`);
        reR.setAttribute('style', `cursor:pointer;fill:${heat(f.at.reactor.t)}`);
        bhR.setAttribute('style', `cursor:pointer;fill:${heat(f.at.baghouse.t)}`);
        scR.setAttribute('style', `cursor:pointer;fill:${heat(f.scrubber.out.tOut)}`);
        fanC.setAttribute('style', `cursor:pointer;fill:${w.idfu.running() ? '#b9e3c2' : '#e8eaee'}`);
        for (const v of fgtVal) v.el.textContent = v.get();
        fanV.textContent = w.idfu.running() ? `${fmt(100 * k.fIdf.speed, 0)} % · ${fmt(w.idfu.hv.out.current, 0)} A` : 'STOPPED';
        stV.textContent = `HCl ${fmt(w.plant.ai('AI-14006').pv, 1)} · dust ${fmt(w.plant.ai('AI-14001').pv, 1)}`;
        const secs = w.ws.boiler.out.sections;
        const tMid = (id: string): number => { const x = secs.find((q) => q.id === id); return x ? 0.5 * (x.tGasIn + x.tGasOut) : 20; };
        boilerCells.p1.setAttribute('style', `fill:${heat(tMid('P1'))}`);
        boilerCells.p2.setAttribute('style', `fill:${heat(tMid('P2'))}`);
        boilerCells.hx.setAttribute('style', `fill:${heat(0.5 * (tMid('EV1') + tMid('SH1')))}`);
        const lv = Math.max(0, Math.min(1, 0.5 + w.boiler.level() / (w.ws.boiler.cfg.drum.diameter * 1000)));
        drumFill.setAttribute('y', String(by + 24 * (1 - lv))); drumFill.setAttribute('height', String(24 * lv));
        const dir = app.plant.ai('ZI-09001').pv;
        // de pijl wijst in de richting waarin de wind waait (van "dir" naar het tegenovergestelde punt)
        arrow.setAttribute('transform', `rotate(${dir + 180} ${cx} ${cy})`);
        windTxt.textContent = `from ${COMPASS[Math.round(dir / 22.5) % 16]} ${dir.toFixed(0)}°`;
      },
    };
  },
};
