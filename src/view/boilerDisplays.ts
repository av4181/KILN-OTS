/**
 * L2/L3-displays voor de water-/stoomkringloop van Struga, getekend naar de P&ID's:
 *   BOILER – B14.10980-ENG-PRO-PD-0008 rev.02 "Boiler flue gas side": stoomtrommel G-08001 boven de ketel, 1e trek
 *            (rookgas van de SCC linksboven), 2e trek, horizontaal deel met EV1–EV3 en SH1, uitlaatkegel en rookgaskanaal
 *            naar beneden (→ quench / rookgasreiniging), trechters met draaischuiven op transporteur C-08001; stoom van de
 *            trommel naar SH1 en via de "temperature and pressure reducer" naar de afnemers; spuivat T-08001; SIS
 *   BFW    – -0007 rev.02 "Boiler feed water system": buffertank T-07001, P-07001A/B, ontgasser DA-07001, P-07005A/B
 * Niveaus als smal rechthoekje met donkerblauwe vulling en percentage (levelGem, zoals in de HDPE OTS). Pompen en kleppen
 * staan ín hun leiding (lineMachineGem / lineValveGem / lineControlValveGem).
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { fmt, h, makeStage, s, toast } from './dom';
import { aiGem, levelGem, lineControlValveGem, lineMachineGem, lineValveGem, pidGem, valveGem, type Gem } from './gems';
import { area, connector, heat, line, text, title, valueBox } from './draw';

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

/** buizenbundel: verticale buislijnen in een rechthoek */
function bundle(x: number, y: number, w: number, ht: number, n: number, uTubes = false): SVGElement[] {
  const out: SVGElement[] = [];
  for (let i = 0; i < n; i++) {
    const xi = x + ((i + 0.5) * w) / n;
    out.push(s('line', { x1: xi, x2: xi, y1: y + 6, y2: y + ht - 6, class: 'tube' }));
  }
  if (uTubes) out.push(s('path', { d: `M${x + 6} ${y + ht - 6} Q${x + w / 2} ${y + ht + 6} ${x + w - 6} ${y + ht - 6}`, class: 'tube', fill: 'none' }));
  return out;
}

/** trechter (naar beneden) met draaischuif onderaan */
function hopper(x0: number, x1: number, yTop: number, yApex: number): SVGElement[] {
  const cx = (x0 + x1) / 2;
  return [
    s('polygon', { points: `${x0},${yTop} ${x1},${yTop} ${cx + 12},${yApex} ${cx - 12},${yApex}`, class: 'vessel' }),
    s('circle', { cx, cy: yApex + 9, r: 8, class: 'vessel' }),
    s('line', { x1: cx - 6, y1: yApex + 3, x2: cx + 6, y2: yApex + 15, class: 'sig' }),
    s('line', { x1: cx, y1: yApex + 17, x2: cx, y2: yApex + 26, class: 'ash' }),
  ];
}

// ======================================================================================= BOILER (P&ID 0008)
export const boilerDisplay: DisplayDef = {
  id: 'BOILER', nav: 'Boiler', title: 'WASTE HEAT BOILER B-08001 – STEAM DRUM G-08001 – BLOWDOWN VESSEL T-08001', revisions: ['P&ID B14.10980-ENG-PRO-PD-0008 rev.02'], level: 2, parent: 'HOME',
  units: ['G-08001', 'B-08001', 'T-08001'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, ws = w.ws, b = ws.boiler, bu = w.boiler;
    svg.append(
      area(20, 40, 1140, 620, 'B-08001 WASTE HEAT BOILER – G-08001 STEAM DRUM (3-element level control)'),
      area(1170, 40, 410, 620, 'STEAM EXPORT – TEMPERATURE & PRESSURE REDUCER'),
      area(20, 690, 700, 200, 'T-08001 BLOWDOWN VESSEL'),
      area(730, 690, 850, 200, 'SIS (PID 0008 rev.02) – TO SCC EMERGENCY STACK / SHUT DOWN'),
    );

    // ── ketellichaam (zoals PD-0008): 1e trek, 2e trek, horizontaal deel, uitlaatkegel ──
    const P1 = { x: 330, w: 170 }, P2 = { x: 500, w: 120 }, HX = { x0: 620, x1: 1050, y0: 300, y1: 500 };
    const yRoof = 260, yBot = 560;
    const cOut = s('polygon', { points: `${HX.x1},${HX.y0} 1090,370 1090,430 ${HX.x1},${HX.y1}`, class: 'k-cell' });
    const cP1 = s('rect', { x: P1.x, y: yRoof, width: P1.w, height: yBot - yRoof, class: 'k-cell' });
    const cP2 = s('rect', { x: P2.x, y: yRoof, width: P2.w, height: yBot - yRoof, class: 'k-cell' });
    const cHx = s('rect', { x: HX.x0, y: HX.y0, width: HX.x1 - HX.x0, height: HX.y1 - HX.y0, class: 'k-cell' });
    svg.append(cOut, cP1, cP2, cHx);
    const banks: Record<string, [number, number, number, boolean]> = { EV1: [640, 80, 8, false], EV2: [750, 80, 6, false], EV3: [860, 80, 6, false], SH1: [960, 80, 4, true] };
    const bankCells: Record<string, SVGElement> = {};
    for (const [id, [x, bw, n, u]] of Object.entries(banks)) {
      const r = s('rect', { x, y: HX.y0 + 8, width: bw, height: HX.y1 - HX.y0 - 16, class: 'k-cell', style: 'stroke-dasharray:3 2' });
      bankCells[id] = r;
      svg.append(r, ...bundle(x, HX.y0 + 8, bw, HX.y1 - HX.y0 - 16, n, u), text(x + bw / 2, HX.y1 - 14, id, 'glabel b', 'middle'));
    }
    svg.append(
      // keerschot 1e/2e trek (gas onderaan om), membraanwanden
      s('line', { x1: P2.x, y1: yRoof, x2: P2.x, y2: yBot - 50, class: 'k-shell' }),
      s('rect', { x: P1.x, y: yRoof, width: P1.w + P2.w, height: yBot - yRoof, class: 'k-shell', style: 'fill:none' }),
      s('path', { d: `M${HX.x0} ${HX.y0} L${HX.x1} ${HX.y0} L1090 370 L1090 430 L${HX.x1} ${HX.y1} L${HX.x0} ${HX.y1}`, class: 'k-shell', style: 'fill:none' }),
      text(P1.x + P1.w / 2, 330, 'B-08001', 'k-label', 'middle'), text(P1.x + P1.w / 2, 350, '1st pass ↓', 'glabel dim', 'middle'), text(P2.x + P2.w / 2, 350, '2nd pass ↑', 'glabel dim', 'middle'),
      // trechters + draaischuiven V-08001…V-08005 op C-08001
      ...hopper(P1.x, P1.x + P1.w, yBot, 600), ...hopper(P2.x, P2.x + P2.w, yBot, 600),
      ...hopper(HX.x0, 760, HX.y1, 560), ...hopper(760, 900, HX.y1, 560), ...hopper(900, HX.x1, HX.y1, 560),
      line([330, 640, 1060, 640], 'conveyorl'), text(700, 656, 'C-08001 conveyor → bottom ash (V-08001…V-08005 rotary valves)', 'glabel dim', 'middle'),
      // rookgas van de SCC linksboven in de 1e trek; uitlaat via de kegel en het kanaal naar beneden
      line([20, 400, P1.x, 400], 'flue', true), text(25, 392, 'FROM SCC FLUE GAS (PID 0004)', 'glabel b'),
      line([1090, 400, 1120, 400, 1120, 675, 1580, 675], 'flue', true), text(1575, 669, 'TO QUENCH / FLUE GAS TREATMENT', 'glabel dim', 'end'),
    );
    // gastemperaturen op hun plaats in de gasweg
    add(aiGem(app, 'TI-08001', 175, 410));
    add(aiGem(app, 'TI-08002', 360, 460));
    add(aiGem(app, 'TI-08003', 505, 270)); add(aiGem(app, 'TI-08005', 700, 270)); add(aiGem(app, 'TI-08007', 880, 410));
    add(aiGem(app, 'TI-08004', 600, 505)); add(aiGem(app, 'TI-08006', 800, 505)); add(aiGem(app, 'TI-08006M', 930, 505));
    add(aiGem(app, 'TIAS-08011', 990, 570)); add(aiGem(app, 'PIT-08010', 990, 600)); add(aiGem(app, 'TI-08DEW', 860, 600));

    // ── stoomtrommel boven de ketel ──
    const DX = 450, DY = 80, DW = 450, DH = 60;
    svg.append(s('rect', { x: DX, y: DY, width: DW, height: DH, rx: 30, class: 'vessel' }), text(DX + DW / 2, DY + DH / 2 + 6, 'G-08001', 'k-label', 'middle'),
      s('line', { x1: DX + 20, x2: DX + DW - 20, y1: DY + DH / 2, y2: DY + DH / 2, class: 'sig' }), text(DX + DW - 22, DY + DH / 2 - 4, 'NWL', 'glabel dim', 'end'));
    add(levelGem(app, 'LICAS-08002', DX + DW + 12, DY, DH, () => 50 + (bu.level() / (b.cfg.drum.diameter * 1000)) * 100));
    // stijgpijpen (wanden/verdampers → trommel) en valpijpen (trommel → onderste collectoren)
    svg.append(
      line([560, yRoof, 560, DY + DH], 'steam', true), line([600, yRoof, 600, DY + DH], 'steam', true),
      line([840, DY + DH, 840, HX.y0], 'water', true), line([870, DY + DH, 870, HX.y0], 'water', true),
      text(565, 250, 'risers', 'glabel dim'), text(835, 250, 'downcomers', 'glabel dim', 'end'),
    );
    add(aiGem(app, 'PIAS-08001A', 640, 160)); add(aiGem(app, 'PT-08001B', 640, 198));
    // voedingswater: BFW (PID 0007) → FCV-08001 → trommel (links)
    svg.append(line([20, 190, 420, 190, 420, 110, DX, 110], 'water', true), text(25, 210, 'BFW (PID 0007)', 'glabel b'));
    add(lineControlValveGem(app, 'FIC-07001', 250, 190, false, 'FCV-08001 FO', () => 100 * ws.inputs.fcv08001));
    add(aiGem(app, 'LICAS-08001', 40, 60)); add(aiGem(app, 'LT-08002', 40, 98));
    add(aiGem(app, 'LSH-08005', 165, 60)); add(aiGem(app, 'LSL-08006', 165, 98));
    add(pidGem(app, 'LICAS-08002', 30, 225));
    add(pidGem(app, 'FIC-07001', 30, 300)); add(aiGem(app, 'FI-07001', 190, 300)); add(aiGem(app, 'QIA-08001', 190, 338));
    box(30, 445, 270, 'Level strategy', () => `${bu.threeElement() ? '3-ELEMENT' : '1-ELEMENT (low load)'} · ${fmt(bu.level(), 0)} mm`);
    // CBD (handklep) en IBD (XV-08004) naar het spuivat
    svg.append(line([DX + 30, DY + DH, DX + 30, 160, 310, 160, 310, 712, 300, 712, 300, 725], 'water', true), text(305, 154, 'CBD', 'glabel dim', 'end'));
    add(lineControlValveGem(app, 'HC-08224', 310, 676, true, 'V-08224 (HC)', () => ws.inputs.cbd * 100));
    svg.append(line([P1.x, 585, 60, 585, 60, 760, 285, 760], 'water', true), text(65, 604, 'IBD from bottom headers', 'glabel dim'));
    add(lineValveGem(app, 'XV-08004', 170, 585, false));
    // stoom: trommel → SH1 → reducer
    svg.append(line([DX + DW - 30, DY, DX + DW - 30, 55, 990, 55, 990, HX.y0 + 8], 'steam', true), line([1025, HX.y0 + 8, 1025, 230, 1200, 230], 'steam', true));
    add(valveGem(app, 'XV-08005', 1050, 150));
    svg.append(text(1052, 146, 'steam to soot blowers', 'glabel dim'));

    // ── stoomexport ──
    add(pidGem(app, 'PICAS-08001B', 1180, 60));
    add(aiGem(app, 'PIAS-08007', 1345, 60)); add(aiGem(app, 'TT-08012', 1345, 98));
    svg.append(s('rect', { x: 1200, y: 215, width: 90, height: 30, rx: 14, class: 'vessel' }), text(1245, 210, 'T&P reducer', 'glabel dim', 'middle'));
    add(pidGem(app, 'TIC-08012', 1420, 140));
    svg.append(line([1580, 285, 1245, 285, 1245, 245], 'water', true), text(1575, 278, 'BFW injection (PID 0007)', 'glabel dim', 'end'));
    add(lineControlValveGem(app, 'TIC-08012', 1400, 285, false, 'TCV-08012 FO', () => 100 * ws.inputs.tcv08012));
    svg.append(line([1290, 230, 1340, 230, 1340, 548], 'steam'));
    svg.append(line([1340, 365, 1580, 365], 'steam', true), text(1575, 382, 'silencer / atmosphere', 'glabel dim', 'end'));
    add(lineControlValveGem(app, 'PICAS-08001B', 1420, 365, false, 'PCV-08002', () => 100 * ws.inputs.pcv08002));
    add(lineControlValveGem(app, 'PICAS-08001B', 1340, 420, true, 'PCV-08001 FC', () => 100 * ws.inputs.pcv08001));
    svg.append(line([1340, 490, 1580, 490], 'steam', true), text(1575, 508, 'TO EXISTING RENDERING PLANT', 'glabel dim', 'end'));
    svg.append(line([1340, 548, 1580, 548], 'steam', true), text(1575, 566, 'TO STEAM PREHEATER (PID 0013)', 'glabel dim', 'end'));
    add(lineValveGem(app, 'XV-08001', 1440, 490, false));
    add(lineValveGem(app, 'XV-08002', 1440, 548, false));
    add(aiGem(app, 'PIC-08008', 1180, 380)); add(aiGem(app, 'FQI-08001', 1180, 418)); add(aiGem(app, 'TIC-08013', 1180, 456)); add(aiGem(app, 'FY-08001', 1180, 494));
    box(1180, 585, 390, 'Export · vent', () => `${fmt(3.6 * ws.flows.rendering, 1)} + ${fmt(3.6 * ws.flows.preheater, 1)} t/h · ${fmt(3.6 * b.out.steam.vent, 2)} t/h`);
    box(1180, 620, 390, 'Instructor: rendering demand', () => `${fmt(100 * ws.inputs.renderingDemand, 0)} % · condensate ${ws.inputs.condensateReturn ? 'ON' : 'OFF'}`);

    // ── spuivat ──
    const BX = 285, BY = 725, BW = 60, BH = 140;
    svg.append(s('rect', { x: BX, y: BY, width: BW, height: BH, rx: 12, class: 'vessel' }), text(BX + BW / 2, BY + BH / 2, 'T-08001', 'glabel b', 'middle'),
      line([BX + BW / 2 + 15, BY, BX + BW / 2 + 15, 700], 'steam', true), text(BX + BW / 2 + 20, 706, 'vent → atmosphere', 'glabel dim'),
      line([BX + BW, 850, 715, 850], 'water', true), text(710, 868, 'TO PIT P-08001', 'glabel dim', 'end'));
    add(levelGem(app, 'LICA-08007', BX + BW + 10, BY, BH, () => (100 * ws.bdv.out.level) / ws.cfg.blowdownVessel.height));
    add(pidGem(app, 'HC-08224', 90, 800));
    add(aiGem(app, 'LT-08007', 420, 712)); add(pidGem(app, 'LICA-08007', 420, 745)); add(aiGem(app, 'TI-08009', 585, 712));
    add(lineControlValveGem(app, 'LICA-08007', 560, 850, false, 'TCV-08003 FO', () => 100 * ws.inputs.tcv08003));
    // ── SIS ──
    add(aiGem(app, 'PIAS-08001', 750, 710)); add(aiGem(app, 'LIAS-08012', 750, 748)); add(aiGem(app, 'LIAS-08013', 750, 786));
    box(900, 710, 660, 'Boiler SIS trip', () => bu.trip() ?? 'none', () => bu.trip() !== null);
    box(900, 748, 660, 'UC-04001 emergency release XV-04001', () => (w.sccu.release.latched ? `OPEN – ${w.sccu.release.cause ?? ''}${w.sccu.releaseActive() ? ' (still active)' : ' (cleared: RESET UC-04001)'}` : 'closed · armed'), () => w.sccu.release.latched);
    box(900, 786, 660, 'Burner start permissive (DCS)', () => (bu.startPermit() ? 'drum level above AL – burners may start' : 'drum level below AL – burner start blocked'), () => !bu.startPermit());
    svg.append(connector(app, 750, 840, 130, '◄ SCC', 'SCC'), connector(app, 900, 840, 130, 'BFW ►', 'BFW'), connector(app, 1050, 840, 130, 'QUENCH ►', 'QUENCH'));

    stage.prepend(svg);
    stage.append(title(this.title, W));
    const cellOf: Record<string, SVGElement> = { P1: cP1, P2: cP2, ...bankCells };
    return {
      el: outer, gems,
      update: () => {
        const out = b.out.sections;
        for (const x of out) { const c = cellOf[x.id]; if (c) c.setAttribute('style', `fill:${heat(0.5 * (x.tGasIn + x.tGasOut))}${x.kind === 'bank' ? ';stroke-dasharray:3 2' : ''}`); }
        const ev1 = out.find((x) => x.id === 'EV1'), last = out[out.length - 1];
        if (ev1 && last) cHx.setAttribute('style', `fill:${heat(0.5 * (ev1.tGasIn + last.tGasOut))}`);
        if (last) cOut.setAttribute('style', `fill:${heat(last.tGasOut)}`);
      },
    };
  },
};

// ======================================================================================= BFW (P&ID 0007)
export const bfwDisplay: DisplayDef = {
  id: 'BFW', nav: 'BFW', title: 'BOILER FEED WATER – BUFFER TANK T-07001 – DEAERATOR DA-07001 – BFW PUMPS P-07005A/B', revisions: ['P&ID B14.10980-ENG-PRO-PD-0007 rev.02'], level: 3, parent: 'BOILER',
  units: ['T-07001', 'DA-07001', 'P-07005'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, ws = w.ws, bf = w.bfw;
    svg.append(
      area(20, 40, 480, 520, 'T-07001 WATER BUFFER TANK + P-07001A/B'),
      area(510, 40, 1070, 520, 'DA-07001 DEAERATOR (LP steam pegging / heating)'),
      area(20, 570, 1560, 320, 'P-07005A/B BOILER FEED WATER PUMPS'),
    );
    // ── buffertank ──
    const TX = 200, TY = 180, TW = 120, TH = 200;
    svg.append(s('rect', { x: TX, y: TY, width: TW, height: TH, class: 'vessel' }), text(TX + TW / 2, TY + TH / 2, 'T-07001', 'glabel b', 'middle'));
    add(levelGem(app, 'LICAS-07001', TX + TW + 10, TY, TH, () => ws.buffer.levelPct));
    svg.append(line([30, 120, TX + 30, 120, TX + 30, TY], 'water', true), text(35, 138, 'FROM DEMIN', 'glabel dim'));
    add(lineControlValveGem(app, 'LICAS-07001', 120, 120, false, 'LCV-07001 FC', () => 100 * ws.inputs.lcv07001));
    svg.append(line([30, 160, TX + 90, 160, TX + 90, TY], 'water', true), text(35, 174, 'CONDENSATE RETURN (rendering)', 'glabel dim'));
    add(pidGem(app, 'LICAS-07001', 345, 60));
    add(aiGem(app, 'LT-07001', 360, 200)); add(aiGem(app, 'TIA-07002', 360, 238)); add(aiGem(app, 'FI-07CR', 360, 276));
    // P-07001A/B parallel: zuigleiding uit T-07001 → pompen → persleiding naar LCV-07002
    svg.append(
      line([TX + TW / 2, TY + TH, TX + TW / 2, 400, 60, 400, 60, 510], 'water'),
      line([60, 440, 440, 440], 'water'), line([60, 510, 440, 510], 'water'),
      line([440, 440, 440, 510], 'water'), line([440, 475, 560, 475, 560, 300, 800, 300], 'water', true),
      text(70, 394, 'suction from T-07001', 'glabel dim'),
    );
    add(lineMachineGem(app, 'P-07001A', 200, 440, 'pump', 'right', { label: 'below' }));
    add(lineMachineGem(app, 'P-07001B', 200, 510, 'pump', 'right', { label: 'below' }));
    add(lineControlValveGem(app, 'LICAS-07003', 560, 390, true, 'LCV-07002 FO', () => 100 * ws.inputs.lcv07002));
    // ── ontgasser ──
    const DX = 800, DY = 250, DW = 460, DH = 110;
    svg.append(s('rect', { x: DX, y: DY, width: DW, height: DH, rx: 50, class: 'vessel' }), s('rect', { x: DX + 40, y: DY - 80, width: 60, height: 80, class: 'vessel' }), text(DX + DW / 2, DY + DH / 2 + 6, 'DA-07001', 'k-label', 'middle'));
    add(levelGem(app, 'LICAS-07003', DX + DW + 12, DY, DH, () => (100 * ws.da.vessel.state.h) / ws.cfg.deaerator.tank.diameter));
    add(pidGem(app, 'LICAS-07003', 590, 440)); add(aiGem(app, 'LT-07003', 790, 390)); add(aiGem(app, 'LSL-07005', 790, 428)); add(aiGem(app, 'LI-07004', 790, 466));
    svg.append(line([1580, 90, 870, 90, 870, DY - 80], 'steam', true), text(1575, 82, 'FROM LP STEAM NETWORK', 'glabel dim', 'end'));
    add(lineControlValveGem(app, 'PICA-07007', 1000, 90, false, 'PCV-07002 FC', () => 100 * ws.inputs.pcv07002));
    svg.append(line([1300, 90, 1300, 390, 1150, 390, 1150, DY + DH], 'steam', true));
    add(lineControlValveGem(app, 'TICA-07006', 1300, 200, true, 'TCV-07003 FC', () => 100 * ws.inputs.tcv07003));
    add(pidGem(app, 'PICA-07007', 590, 60)); add(aiGem(app, 'PT-07007', 590, 130));
    add(pidGem(app, 'TICA-07006', 1340, 230)); add(aiGem(app, 'TT-07006', 1340, 300));
    add(aiGem(app, 'TICA-07004', 1100, 120)); add(aiGem(app, 'PI-07006', 1100, 158)); add(aiGem(app, 'QI-07O2', 1340, 400));
    box(1100, 440, 460, 'Steam peg / heat / vent', () => `${fmt(3.6 * ws.da.out.peg, 2)} / ${fmt(3.6 * ws.da.out.heat, 2)} / ${fmt(3.6 * ws.da.out.vent, 3)} t/h`);
    box(1100, 480, 460, 'DA pressure / temperature', () => `${fmt(ws.da.out.state.p - 1.013, 2)} barg · ${fmt(ws.da.out.bfwT, 1)} °C ${ws.da.out.state.saturated ? '(saturated)' : '(subcooled)'}`, () => !ws.da.out.state.saturated && ws.flows.bfw > 0.5);
    // ── voedingswaterpompen: zuigleiding uit DA-07001 → P-07005A/B → persleiding naar trommel en reducer ──
    svg.append(
      line([1030, DY + DH, 1030, 610, 300, 610, 300, 740], 'water'),
      line([300, 660, 600, 660], 'water'), line([300, 740, 600, 740], 'water'), line([600, 660, 600, 740], 'water'),
      line([600, 700, 1580, 700], 'water', true), text(1575, 692, 'TO STEAM DRUM (PID 0008, FCV-08001)', 'glabel dim', 'end'),
      line([900, 700, 900, 840, 1580, 840], 'water', true), text(1575, 832, 'TO T&P REDUCER (PID 0008, TCV-08012)', 'glabel dim', 'end'),
      text(310, 604, 'suction from DA-07001', 'glabel dim'),
    );
    add(lineMachineGem(app, 'P-07005A', 450, 660, 'pump', 'right', { label: 'below' }));
    add(lineMachineGem(app, 'P-07005B', 450, 740, 'pump', 'right', { label: 'below' }));
    add(aiGem(app, 'PIAS-07012', 640, 630)); add(aiGem(app, 'TI-07007', 760, 630)); add(aiGem(app, 'FI-07001', 1000, 660));
    add(aiGem(app, 'VIA-07001', 40, 640)); add(aiGem(app, 'TIA-07009', 40, 678)); add(aiGem(app, 'VIA-07002', 40, 760)); add(aiGem(app, 'TIA-07010', 40, 798));
    stage.append(h('div', { class: 'fa-cmds', style: 'left:1000px;top:730px' },
      h('button', { class: 'ots-btn', title: 'Automatic start of the standby BFW pump on loss of the duty pump / low discharge pressure', onclick: () => { bf.autoStandby.bfw = !bf.autoStandby.bfw; toast(`BFW standby auto-start ${bf.autoStandby.bfw ? 'ON' : 'OFF'}`, 'info'); } }, 'BFW STANDBY AUTO'),
      h('button', { class: 'ots-btn', title: 'Automatic start of the standby water pump P-07001A/B', onclick: () => { bf.autoStandby.transfer = !bf.autoStandby.transfer; toast(`Water pump standby auto-start ${bf.autoStandby.transfer ? 'ON' : 'OFF'}`, 'info'); } }, 'P-07001 STANDBY AUTO')));
    box(1000, 765, 560, 'Standby auto-start (BFW / water pumps)', () => `${bf.autoStandby.bfw ? 'ON' : 'OFF'} / ${bf.autoStandby.transfer ? 'ON' : 'OFF'}`);
    svg.append(connector(app, 1180, 856, 130, '◄ BOILER', 'BOILER'));
    stage.prepend(svg);
    stage.append(title(this.title, W));
    return { el: outer, gems, update: () => {} };
  },
};
