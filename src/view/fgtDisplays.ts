/**
 * L2-displays van de rookgasreiniging, getekend naar de Struga-P&ID's:
 *   QUENCH – B14.10980-ENG-PRO-PD-0009 rev.02 "Quench column": EV cooler T-09001 (rookgas van de ketel bovenaan via de
 *            kegel, vier spray guns die door de kegelwand steken en naar beneden sproeien, uitlaat zijdelings naar de
 *            droge reactor), lanswater per lans (TCV/FICA/PIA) en verstuivingslucht (FIA/PI) achter PCV-09002,
 *            bodemkegel met draaischuif M-09001, blowdown water holding tank T-09002 met P-09001-A/B, SIS TIAS-09008.
 *   REACTOR – PD-0010 rev.02 "Reactor and residue": venturireactor R-10001 (rookgas van de EV cooler onderaan, reagentia
 *            uit het doseersysteem PID 0016 via V-10101, recirculatie via V-10102, uitlaat naar het doekenfilter),
 *            baghouse bottom ash hopper T-10001, recirculatie F-10002/V-10002, transport F-10001/V-10001 naar de
 *            vliegassilo T-10002 met uitlaad naar de vrachtwagen; lijnpanelen START/STOP/FORCE STOP/RESET.
 * Nog niet in het homescherm (de blokjes van de rookgasreiniging komen er pas als alle units er zijn).
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { fmt, h, makeStage, s, toast } from './dom';
import { aiGem, levelGem, lineControlValveGem, lineMachineGem, lineValveGem, motorGem, pidGem, type Gem } from './gems';
import { area, connector, heat, line, sig, text, title, valueBox } from './draw';

const W = 1600, H = 900;

function stageOf() {
  const { outer, stage } = makeStage(W, H);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
  const gems: Gem[] = [];
  const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
  const box = (x: number, y: number, w: number, label: string, get: () => string, alarm?: () => boolean): void => {
    const v = valueBox(x, y, w, label, get, alarm ? { alarm } : {});
    stage.append(v.el);
    gems.push(v as unknown as Gem);
  };
  return { outer, stage, svg, gems, add, box };
}

// ======================================================================================= QUENCH (P&ID 0009)
export const quenchDisplay: DisplayDef = {
  id: 'QUENCH', nav: 'Quench', title: 'QUENCH COLUMN T-09001 (EV COOLER) – BLOWDOWN WATER TANK T-09002 – PUMPS P-09001-A/B', revisions: ['P&ID B14.10980-ENG-PRO-PD-0009 rev.02'], level: 2, parent: 'HOME',
  units: ['T-09001', 'T-09002'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, f = w.fgt, g = f.gct, qw = f.qw, fu = w.fgtu;
    svg.append(
      area(20, 40, 980, 850, 'T-09001 QUENCH COLUMN / EV COOLER – SPRAY GUNS 1…4'),
      area(1010, 40, 570, 430, 'SIS (PID 0009 rev.02) – TO SCC EMERGENCY STACK (PID 0004) / SHUTDOWN'),
      area(1010, 480, 570, 410, 'T-09002 BLOWDOWN WATER HOLDING TANK + P-09001-A/B'),
    );

    // ── kolom: inlaat bovenaan, kegel, cilinder in cellen, bodemkegel ──
    const CX = 520, R = 120, yCone = 110, yCyl = 330, yBot = 720, yApex = 790, rTop = 50;
    const wallL = (y: number): number => CX - rTop - ((y - yCone) * (R - rTop)) / (yCyl - yCone);
    const wallR = (y: number): number => 2 * CX - wallL(y);
    const cone = s('polygon', { points: `${CX - rTop},${yCone} ${CX + rTop},${yCone} ${CX + R},${yCyl} ${CX - R},${yCyl}`, class: 'k-cell' });
    svg.append(cone);
    const nC = g.out.tCells.length;
    const cells: SVGElement[] = [];
    for (let i = 0; i < nC; i++) {
      const y0 = yCyl + ((yBot - yCyl) * i) / nC;
      const r = s('rect', { x: CX - R, y: y0, width: 2 * R, height: (yBot - yCyl) / nC + 0.5, class: 'k-cell' });
      cells.push(r); svg.append(r);
    }
    svg.append(
      s('path', { d: `M${CX - rTop} ${yCone} L${CX - R} ${yCyl} L${CX - R} ${yBot} L${CX - 14} ${yApex} L${CX + 14} ${yApex} L${CX + R} ${yBot} L${CX + R} ${yCyl} L${CX + rTop} ${yCone}`, class: 'k-shell', style: 'fill:none' }),
      s('polygon', { points: `${CX - R},${yBot} ${CX + R},${yBot} ${CX + 14},${yApex} ${CX - 14},${yApex}`, class: 'vessel' }),
      text(CX, 500, 'T-09001', 'k-label', 'middle'), text(CX, 520, 'EV COOLER', 'glabel dim', 'middle'),
      // rookgas van de ketel (PID 0008) bovenaan in het midden
      line([CX, 40, CX, yCone], 'flue', true), text(CX - 8, 82, 'FROM WASTE HEAT BOILER (PID 0008)', 'glabel b', 'end'),
      // uitlaat zijdelings onderaan naar de droge reactor
      line([CX + R, 680, 1000, 680], 'flue', true),
      // draaischuif V-09001 en afvoer naar de bak
      line([CX, yApex, CX, 820], 'ash'), text(CX, 884, '→ bin (V-09501 slide valve, V-09001 rotary valve)', 'glabel dim', 'middle'),
    );
    svg.append(connector(app, 860, 694, 136, 'TO DRY REACTOR ►'));
    add(motorGem(app, 'M-09001', CX - 48, 795));
    add(aiGem(app, 'LAH-09002', 300, 735)); add(aiGem(app, 'SAL-09001', 300, 773));

    // ── spray guns: door de kegelwand, sproeien naar beneden ──
    const LY = [170, 270];
    const lanceDefs = [
      { k: 0, side: -1, y: LY[0] }, { k: 1, side: -1, y: LY[1] },
      { k: 2, side: 1, y: LY[0] }, { k: 3, side: 1, y: LY[1] },
    ];
    const sprays: SVGElement[] = [];
    const tcvTag = (k: number): string => `TCV-0900${k + 1} FO`;
    // persleiding van de pompen: links (x=40) en rechts (x=980) omhoog naar de lansen
    svg.append(line([1060, 870, 40, 870, 40, LY[0]], 'water'), line([980, 870, 980, LY[0]], 'water'));
    // verstuivingslucht: utility (PID 0019) → PCV-09002 → luchtcollector bovenaan, valpijpen naar elke lans
    const xAirL = 405, xAirR = 635;
    svg.append(
      line([1000, 95, xAirL, 95, xAirL, LY[1]], 'air'), line([xAirR, 95, xAirR, LY[1]], 'air'),
      text(995, 88, 'AIR PID 0019', 'glabel dim', 'end'),
      s('path', { d: 'M850 85 L850 105 L870 95 Z M890 85 L890 105 L870 95 Z', class: 'vbody' }),
      s('path', { d: 'M870 95 L870 80 M860 80 L880 80', class: 'vstem' }), text(870, 122, 'PCV-09002 (self-acting)', 'glabel dim', 'middle'),
    );
    for (const d of lanceDefs) {
      const xWall = d.side < 0 ? wallL(d.y) : wallR(d.y);
      const xTip = xWall - d.side * 45;              // lans steekt ~45 px de kolom in
      const xHdr = d.side < 0 ? 40 : 980;
      // water: collector → TCV → lans; lucht sluit aan net buiten de wand
      svg.append(
        line([xHdr, d.y, xTip, d.y, xTip, d.y + 14], 'water'),
        s('line', { x1: xWall - d.side * 2, y1: d.y - 6, x2: xWall - d.side * 2, y2: d.y + 6, class: 'k-shell' }),  // wanddoorvoer
        s('rect', { x: xTip - 4, y: d.y + 12, width: 8, height: 6, class: 'vessel' }),                               // nozzle
        text(xTip, d.y - 6, `SG-${d.k + 1}`, 'glabel dim', 'middle'),
      );
      const sp = s('polygon', { points: `${xTip},${d.y + 18} ${xTip - 26},${d.y + 78} ${xTip + 26},${d.y + 78}`, style: 'fill:#4aa3df;opacity:0;stroke:#4aa3df;stroke-dasharray:2 3' });
      sprays.push(sp); svg.append(sp);
      add(lineControlValveGem(app, 'TICA-09006', d.side < 0 ? 95 : 925, d.y, false, tcvTag(d.k), () => 100 * (qw.inputs.inService[d.k] ? qw.inputs.tcv[d.k] : 0)));
      const gx = d.side < 0 ? [150, 275] : [652, 777];
      const n = (b: number): string => String(b + d.k).padStart(2, '0');
      add(aiGem(app, `FICA-090${n(5)}`, gx[0], d.y - 40)); add(aiGem(app, `PIA-090${n(9)}`, gx[1], d.y - 40));
      add(aiGem(app, `FIA-090${n(1)}`, gx[0], d.y + 8)); add(aiGem(app, `PI-090${n(5)}`, gx[1], d.y + 8));
    }
    add(aiGem(app, 'PIA-09004', 665, 48)); add(aiGem(app, 'PI-09003', 790, 48));
    add(aiGem(app, 'TIA-09001', CX + 12, 48));

    // ── kolomtemperaturen, uitlaatregeling ──
    add(aiGem(app, 'TIA-09002', 255, 400)); svg.append(sig([373, 418, CX - R, 418]));
    add(aiGem(app, 'TIA-09003', 660, 400)); svg.append(sig([CX + R, 418, 660, 418]));
    add(aiGem(app, 'TIA-09004', 660, 540)); svg.append(sig([CX + R, 558, 660, 558]));
    add(aiGem(app, 'TT-09006', 700, 640)); add(aiGem(app, 'PIA-09013', 700, 700));
    add(pidGem(app, 'TICA-09006', 830, 570));
    svg.append(text(905, 650, '→ TCV-09001…09004', 'glabel dim', 'middle'));
    box(60, 470, 300, 'Water / evaporated', () => `${fmt(3.6 * g.out.water, 2)} / ${fmt(3.6 * g.out.evaporated, 2)} t/h`);
    box(60, 505, 300, 'D32 · evaporation height', () => `${fmt(g.out.d32[0], 0)} µm · ${fmt(g.out.evapHeight, 1)} m`, () => g.out.d32[0] > 60);
    box(60, 540, 300, 'Wet bottom', () => `${fmt(3600 * g.out.wetBottom, 0)} kg/h`, () => g.out.wetBottom > 0.005);
    box(60, 575, 300, 'Wall – acid dew point', () => `${fmt(g.out.wallMargin, 0)} K margin`, () => g.out.wallMargin < 10 && g.out.water > 0.05);
    box(60, 610, 300, 'Gas velocity · residence', () => `${fmt(g.out.velocity, 1)} m/s · ${fmt(g.out.residence, 1)} s`);
    box(60, 645, 300, 'Column Δp · hopper', () => `${fmt(g.out.dp, 0)} Pa · ${fmt(g.out.hopper, 0)} kg`, () => g.out.hopperHigh);

    // ── SIS ──
    add(aiGem(app, 'TIA-09005A', 1030, 75)); add(aiGem(app, 'TIA-09005B', 1030, 113)); add(aiGem(app, 'TIA-09005C', 1030, 151));
    add(aiGem(app, 'TIAS-09008', 1200, 113));
    svg.append(sig([1148, 93, 1170, 93, 1170, 186, 1148, 186]), sig([1148, 131, 1200, 131]),
      text(1260, 175, '2oo3 · SHH 260 °C · AH 230 °C', 'glabel dim', 'middle'));
    box(1030, 210, 530, 'FGT SIS trip', () => fu.trip() ?? 'none', () => fu.trip() !== null);
    box(1030, 248, 530, 'UC-04001 emergency release XV-04001', () => (w.sccu.release.latched ? `OPEN – ${w.sccu.release.cause ?? ''}` : 'closed · armed'), () => w.sccu.release.latched);
    box(1030, 300, 530, 'Lances in service', () => qw.inputs.inService.map((x, k) => `SG-${k + 1} ${x ? 'IN' : 'OUT'}`).join(' · '), () => qw.inputs.inService.some((x) => !x));
    box(1030, 338, 530, 'Atomising air total', () => `${fmt((qw.out.air.reduce((a, b) => a + b, 0) / 1.293) * 3600, 0)} Nm³/h · ${fmt(qw.out.airP, 1)} barg`);
    svg.append(connector(app, 1030, 420, 140, '◄ BOILER', 'BOILER'), connector(app, 1180, 420, 140, '◄ HOME', 'HOME'));

    // ── T-09002 + pompen ──
    const TX = 1260, TY = 590, TW = 120, TH = 150;
    svg.append(
      s('rect', { x: TX, y: TY, width: TW, height: TH, class: 'vessel' }), text(TX + TW / 2, TY + TH / 2, 'T-09002', 'glabel b', 'middle'),
      // inlaten bovenaan
      line([1580, 515, 1290, 515, 1290, TY], 'water', true), text(1575, 509, 'BLOWDOWN FROM SCRUBBER (PID 0012)', 'glabel dim', 'end'),
      line([1580, 555, 1350, 555, 1350, TY], 'water', true), text(1575, 573, 'IND. WATER (PID 0018)', 'glabel dim', 'end'),
      // overloop
      line([TX + TW, 610, 1580, 610], 'water', true), text(1575, 628, 'OVERFLOW → IPW', 'glabel dim', 'end'),
      // zuigleiding → P-09001-A/B (parallel) → persleiding naar de lansen
      line([TX + TW / 2, TY + TH, TX + TW / 2, 760, 1230, 760, 1230, 840], 'water'),
      line([1230, 780, 1060, 780], 'water'), line([1230, 840, 1060, 840], 'water'), line([1060, 780, 1060, 870], 'water'),
      text(TX + TW / 2 + 6, 752, 'suction', 'glabel dim'),
      // spillback PCV-09001 terug naar de tank
      line([1060, 780, 1060, 650, TX, 650], 'water', true),
    );
    add(levelGem(app, 'LIAS-09001', TX - 34, TY, TH, () => qw.out.levelPct));
    add(lineValveGem(app, 'XV-09001', 1400, 555, false));
    add(lineMachineGem(app, 'P-09001-A', 1150, 780, 'pump', 'left', { label: 'above' }));
    add(lineMachineGem(app, 'P-09001-B', 1150, 840, 'pump', 'left', { label: 'below' }));
    add(lineControlValveGem(app, 'PICAS-09014', 1140, 650, false, 'PCV-09001 FC', () => 100 * qw.inputs.spill));
    add(pidGem(app, 'PICAS-09014', 1030, 496));
    add(aiGem(app, 'LIAS-09001', 1400, 650)); add(aiGem(app, 'TI-12006', 1400, 690));
    add(aiGem(app, 'PI-12001A', 1400, 750)); add(aiGem(app, 'PI-12001B', 1400, 790));
    box(1250, 840, 320, 'Make-up', () => `XV ${qw.inputs.makeup ? 'open' : 'closed'} · spill ${fmt(3.6 * qw.out.spill, 1)} t/h`);

    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        cone.setAttribute('style', `fill:${heat(f.at.inlet.t)}`);
        for (let i = 0; i < nC; i++) cells[i].setAttribute('style', `fill:${heat(g.out.tCells[i])}`);
        for (let k = 0; k < sprays.length; k++) {
          const m = qw.inputs.inService[k] ? qw.out.lance[k] ?? 0 : 0;
          sprays[k].style.opacity = String(Math.min(0.75, (m / 0.25) * 0.6));
        }
      },
    };
  },
};

// ======================================================================================= REACTOR (P&ID 0010)
/** eenvoudige handklep (vlinder) in een leiding, met tag eronder */
function handValve(x: number, y: number, tag: string): SVGElement[] {
  return [s('path', { d: `M${x - 10} ${y - 7} L${x - 10} ${y + 7} L${x} ${y} Z M${x + 10} ${y - 7} L${x + 10} ${y + 7} L${x} ${y} Z`, class: 'vbody' }), text(x, y + 22, tag, 'glabel dim', 'middle')];
}
/** draaischuif (rotary valve) op een verticale leiding */
function rotaryValve(x: number, y: number): SVGElement[] {
  return [s('circle', { cx: x, cy: y, r: 13, class: 'vessel' }), s('path', { d: `M${x - 9} ${y - 9} L${x + 9} ${y + 9} M${x + 9} ${y - 9} L${x - 9} ${y + 9} M${x - 13} ${y} L${x + 13} ${y}`, class: 'sig' })];
}

export const reactorDisplay: DisplayDef = {
  id: 'REACTOR', nav: 'Reactor', title: 'DRY REACTOR R-10001 – BAGHOUSE ASH HOPPER T-10001 – FLY ASH SILO T-10002', revisions: ['P&ID B14.10980-ENG-PRO-PD-0010 rev.02'], level: 2, parent: 'HOME',
  units: ['R-10001', 'T-10001', 'T-10002'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, f = w.fgt, r = f.reactor, res = f.residue, fu = w.fgtu;
    svg.append(
      area(20, 40, 540, 850, 'R-10001 DRY REACTOR – REAGENTS (dosing system PID 0016)'),
      area(570, 40, 510, 620, 'T-10001 BAGHOUSE BOTTOM ASH HOPPER – F-10001 / F-10002'),
      area(1090, 40, 490, 620, 'T-10002 FLY ASH STORAGE SILO'),
      area(570, 670, 1010, 220, 'LINE SEQUENCES (DCS)'),
    );

    // ── reactor: buitenkolom met binnenbuis, venturi onderaan ──
    const neckY = 610;
    const inner = s('rect', { x: 380, y: 140, width: 40, height: 400, class: 'k-cell' });
    const venturi = s('polygon', { points: `380,540 420,540 412,${neckY - 15} 412,${neckY + 15} 435,680 435,770 365,770 365,680 388,${neckY + 15} 388,${neckY - 15}`, class: 'k-cell' });
    svg.append(
      s('rect', { x: 330, y: 120, width: 140, height: 420, rx: 6, class: 'vessel' }), inner, venturi,
      s('line', { x1: 380, y1: 140, x2: 380, y2: 540, class: 'k-shell' }), s('line', { x1: 420, y1: 140, x2: 420, y2: 540, class: 'k-shell' }),
      text(400, 110, 'R-10001', 'k-label', 'middle'), text(450, 330, '↓', 'glabel dim', 'middle'), text(350, 330, '↓', 'glabel dim', 'middle'), text(400, 300, '↑', 'glabel b', 'middle'),
      // rookgas van de EV cooler onderaan
      line([400, 862, 400, 770], 'flue', true), text(392, 820, 'FROM EV COOLER (PID 0009)', 'glabel b', 'end'),
      // uitlaat naar het filter
      line([470, 480, 556, 480], 'flue', true),
      // reagentia (PID 0016) links in de hals, recirculatie rechts
      line([20, neckY, 388, neckY], 'conveyorl', true), text(25, neckY - 8, 'FROM DOSING SYSTEM PAC & LIME (PID 0016)', 'glabel dim'),
      ...handValve(300, neckY, 'V-10101'),
      line([1030, neckY, 412, neckY], 'conveyorl', true), ...handValve(500, neckY, 'V-10102'),
    );
    svg.append(connector(app, 476, 492, 80, 'BHF ►'), connector(app, 330, 866, 140, '◄ QUENCH', 'QUENCH'));
    add(pidGem(app, 'FIC-46030', 30, 60)); add(aiGem(app, 'FI-46030', 190, 72));
    add(pidGem(app, 'FIC-46031', 30, 135)); add(aiGem(app, 'FI-46031', 190, 147));
    add(pidGem(app, 'AIC-46032', 30, 210)); add(aiGem(app, 'AI-46032', 190, 222));
    add(pidGem(app, 'FIC-46033', 30, 285)); add(aiGem(app, 'FI-46033', 190, 297));
    box(30, 370, 290, 'τ · v neck', () => `${fmt(r.out.residence, 1)} s · ${fmt(r.out.vNeck, 1)} m/s`, () => r.out.residence < 2 && r.out.vNeck > 1);
    box(30, 405, 290, 'Reactor Δp', () => `${fmt(r.out.dp, 0)} Pa`);
    box(30, 440, 290, 'SR lime · NSR bicarb', () => `${fmt(r.out.sr.lime, 2)} · ${fmt(r.out.sr.soda, 2)}`);
    box(30, 475, 290, 'Recirculated residue', () => `${fmt(3.6 * r.out.recirc, 2)} t/h`);
    add(aiGem(app, 'TI-46034', 190, 520)); svg.append(sig([308, 538, 330, 538]));
    svg.append(text(30, 700, 'Dosing tags are provisional (SANO style) until P&ID 0016.', 'glabel dim'));

    // ── T-10001 ──
    const HX0 = 700, HX1 = 900, HY0 = 210, HY1 = 300, HYA = 400;
    svg.append(
      line([800, 60, 800, HY0], 'conveyorl', true), text(810, 84, 'FROM BHF CONVEYORS (PID 0011b)', 'glabel dim'),
      ...rotaryValve(800, 140),
      s('polygon', { points: `${HX0},${HY0} ${HX1},${HY0} ${HX1},${HY1} 840,${HYA} 760,${HYA} ${HX0},${HY1}`, class: 'vessel' }),
      s('line', { x1: 800, y1: HY0, x2: 800, y2: HYA, class: 'sig' }), text(845, 280, 'T-10001', 'glabel b', 'middle'),
      s('path', { d: `M${HX1} 222 l6 4 l-6 4 l6 4 l-6 4 l6 4`, class: 'sig', fill: 'none' }), text(HX1 + 10, 240, 'E', 'glabel dim'),
      // uitlaten: links V-10001 → transport (y 530), rechts V-10002 → recirculatie (y 610)
      line([775, HYA, 775, 530], 'conveyorl'), ...rotaryValve(775, 450),
      line([825, HYA, 825, 522], 'conveyorl'), line([825, 538, 825, neckY], 'conveyorl'), ...rotaryValve(825, 450),
      line([600, 530, 1230, 530, 1230, 190, 1260, 190], 'conveyorl', true),
      text(585, 524, 'air', 'glabel dim'), text(1075, 604, 'air', 'glabel dim', 'end'),
    );
    add(motorGem(app, 'M-10003', 690, 95)); add(aiGem(app, 'SALL-10001', 850, 110));
    add(aiGem(app, 'LSH-10001', 580, 250)); add(aiGem(app, 'PIA-10003', 955, 200)); add(aiGem(app, 'TS-10001', 955, 240));
    add(aiGem(app, 'TI-10001', 955, 280)); add(aiGem(app, 'LSL-10002', 955, 330));
    add(motorGem(app, 'M-10001', 620, 380)); add(motorGem(app, 'M-10002', 850, 370));
    add(aiGem(app, 'SAL-10003', 580, 300)); add(aiGem(app, 'SAL-10004', 955, 470));
    add(lineMachineGem(app, 'M-10004', 640, 530, 'fan', 'right', { label: 'above' }));
    add(lineMachineGem(app, 'M-10005', 1030, neckY, 'fan', 'left', { label: 'above' }));
    svg.append(text(640, 568, 'F-10001', 'glabel dim', 'middle'), text(1030, neckY + 38, 'F-10002', 'glabel dim', 'middle'));
    add(aiGem(app, 'PIAS-10001', 690, 545)); add(aiGem(app, 'PIAS-10002', 870, 565));
    

    // ── T-10002 ──
    const SX0 = 1260, SX1 = 1420, SY0 = 160, SY1 = 440;
    const siloFill = s('rect', { x: SX0 + 2, y: SY1, width: SX1 - SX0 - 4, height: 0, style: 'fill:#b8ad9a' });
    svg.append(
      s('rect', { x: SX0, y: SY0, width: SX1 - SX0, height: SY1 - SY0, class: 'vessel' }), siloFill,
      s('polygon', { points: `${SX0},${SY1} ${SX1},${SY1} 1360,520 1320,520`, class: 'vessel' }),
      s('rect', { x: 1300, y: 115, width: 80, height: 45, class: 'vessel' }), ...[0, 1, 2, 3, 4, 5].map((k) => s('line', { x1: 1308 + k * 13, y1: 120, x2: 1308 + k * 13, y2: 155, class: 'tube' })),
      text(1340, 300, 'T-10002', 'k-label', 'middle'), text(1340, 108, 'bin vent filter · PSV-10001', 'glabel dim', 'middle'),
      line([1100, 90, 1340, 90, 1340, 115], 'air'), text(1105, 84, 'COMPRESSED AIR (PID 0019) V-10103', 'glabel dim'),
      s('rect', { x: 1450, y: 60, width: 120, height: 40, class: 'vessel' }), text(1510, 85, 'Cleaning controller', 'glabel dim', 'middle'),
      sig([1380, 130, 1450, 80]),
      line([1340, 520, 1340, 600], 'conveyorl', true), text(1345, 534, 'V-10501', 'glabel dim'),
    );
    const truck = s('rect', { x: 1290, y: 605, width: 100, height: 0, style: 'fill:#b8ad9a' });
    svg.append(s('rect', { x: 1290, y: 605, width: 100, height: 40, class: 'vessel', style: 'fill:none' }), truck, text(1395, 640, 'TRUCK', 'glabel dim'));
    add(levelGem(app, 'LI-10004', SX1 + 10, SY0, SY1 - SY0, () => res.out.siloPct));
    add(aiGem(app, 'PI-10001', 1450, 112)); add(aiGem(app, 'MO-10001', 1450, 150));
    add(aiGem(app, 'LI-10004', 1100, 230)); add(aiGem(app, 'LSH-10003', 1100, 270)); add(aiGem(app, 'WT-10001', 1100, 310));
    add(motorGem(app, 'M-10006', 1130, 440)); add(motorGem(app, 'M-10007', 1460, 440));
    add(lineValveGem(app, 'XV-10001', 1340, 565, true)); add(motorGem(app, 'M-10008', 1460, 545));
    add(aiGem(app, 'LSH-10008', 1100, 560)); add(aiGem(app, 'WI-10002', 1100, 600));

    // ── lijnpanelen ──
    const panel = (x: number, head: string, status: () => string, bad: () => boolean, extra: [string, () => string], buttons: [string, string, () => { ok: boolean; reason?: string } | void][]): void => {
      svg.append(s('rect', { x, y: 690, width: 320, height: 190, class: 'area-r' }), text(x + 8, 708, head, 'glabel b'));
      box(x + 10, 718, 300, 'Status', status, bad);
      box(x + 10, 754, 300, extra[0], extra[1]);
      stage.append(h('div', { class: 'fa-cmds', style: `left:${x + 10}px;top:800px;flex-wrap:wrap;width:300px` },
        ...buttons.map(([lbl, tip, fn]) => h('button', { class: 'ots-btn', title: tip, onclick: () => { const r = fn(); if (r && !r.ok) toast(r.reason ?? 'rejected', 'error'); } }, lbl))));
    };
    const lineBtns = (l: typeof fu.recircLine): [string, string, () => { ok: boolean; reason?: string } | void][] => [
      ['START', 'Blower on, wait for conveying pressure, then rotary valve on', () => l.start()],
      ['STOP', 'Rotary valve off, purge the line, then blower off', () => l.stop()],
      ['FORCE STOP', 'Everything off immediately (line may stay full)', () => l.forceStop()],
      ['RESET', 'Reset the line fault (only when the cause is gone)', () => l.reset()],
    ];
    panel(580, 'RECIRCULATION TO R-10001 (F-10002 / V-10002)', () => fu.recircLine.status, () => fu.recircLine.state === 'FAULT',
      ['Residue to reactor', () => `${fmt(3.6 * res.out.recirc, 2)} t/h · ${fmt(res.out.pRecirc, 0)} mbarg`], lineBtns(fu.recircLine));
    panel(915, 'TRANSPORT TO SILO (F-10001 / V-10001)', () => fu.transferLine.status, () => fu.transferLine.state === 'FAULT',
      ['Residue to silo', () => `${fmt(3.6 * res.out.transfer, 2)} t/h · ${fmt(res.out.pTransfer, 0)} mbarg`], lineBtns(fu.transferLine));
    panel(1250, 'TRUCK LOADING (local control panel)', () => fu.loading.state, () => fu.loading.state === 'TRUCK FULL',
      ['Loaded / silo', () => `${fmt(res.out.truckKg / 1000, 1)} t / ${fmt(res.out.siloKg / 1000, 1)} t`], [
        ['LOAD TRUCK', 'Lower bellow (M-10008), open XV-10001, start dischargers M-10006/M-10007', () => { fu.loading.start(); }],
        ['STOP', 'Stop dischargers, close XV-10001, raise bellow', () => { fu.loading.stop(); }],
      ]);

    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        inner.setAttribute('style', `fill:${heat(r.out.tOut)}`);
        venturi.setAttribute('style', `fill:${heat(f.at.gct.t)}`);
        const hgt = ((SY1 - SY0) * Math.min(100, res.out.siloPct)) / 100;
        siloFill.setAttribute('y', String(SY1 - hgt)); siloFill.setAttribute('height', String(hgt));
        const th = (40 * Math.min(1, res.out.truckKg / f.cfg.residue.truck));
        truck.setAttribute('y', String(645 - th)); truck.setAttribute('height', String(th));
      },
    };
  },
};
