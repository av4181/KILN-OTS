/**
 * L2-displays voor de water-/stoomkringloop van Struga:
 *   BOILER – P&ID B14.10980-ENG-PRO-PD-0008 rev.02 "Boiler flue gas side": stoomtrommel G-08001, ketel B-08001 (gasweg),
 *            stoomexport met "temperature and pressure reducer", spuivat T-08001, SIS-trips naar de noodschoorsteen
 *   BFW    – P&ID -0007 rev.02 "Boiler feed water system": buffertank T-07001, P-07001A/B, ontgasser DA-07001, P-07005A/B
 * Zelfde opbouw als de andere P&ID-schermen: DCS-bubbels als gems, lokale meters niet.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { fmt, h, makeStage, s, toast } from './dom';
import { aiGem, controlValveGem, motorGem, pidGem, valveGem, type Gem } from './gems';
import { area, connector, heat, line, sig, text, title, valueBox } from './draw';

const W = 1600, H = 900;

function stageOf(): { outer: HTMLElement; stage: HTMLElement; svg: SVGElement; gems: Gem[]; add: (g: Gem) => void; box: (x: number, y: number, w: number, label: string, get: () => string, alarm?: () => boolean) => void } {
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

/** niveauvulling van een liggend vat (rechthoek) */
function levelFill(x: number, y: number, w: number, hgt: number): { el: SVGElement; set(f: number): void } {
  const el = s('rect', { x, y: y + hgt, width: w, height: 0, class: 'lvl-fill' });
  return { el, set: (f) => { const v = Math.max(0, Math.min(1, f)); el.setAttribute('y', String(y + hgt * (1 - v))); el.setAttribute('height', String(hgt * v)); } };
}

// ======================================================================================= BOILER (P&ID 0008)
export const boilerDisplay: DisplayDef = {
  id: 'BOILER', nav: 'Boiler', title: 'WASTE HEAT BOILER B-08001 – STEAM DRUM G-08001 – BLOWDOWN VESSEL T-08001', revisions: ['P&ID B14.10980-ENG-PRO-PD-0008 rev.02'], level: 2, parent: 'HOME',
  units: ['G-08001', 'B-08001', 'T-08001'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, ws = w.ws, b = ws.boiler, bu = w.boiler;
    svg.append(
      area(20, 40, 760, 380, 'G-08001 STEAM DRUM – LEVEL (3-ELEMENT) / PRESSURE'),
      area(790, 40, 790, 380, 'STEAM EXPORT – TEMPERATURE & PRESSURE REDUCER'),
      area(20, 430, 1560, 280, 'B-08001 BOILER FLUE GAS PATH (membrane walls, EV1–EV3, SH1)'),
      area(20, 720, 760, 170, 'T-08001 BLOWDOWN VESSEL'),
      area(790, 720, 790, 170, 'SIS – TO SCC EMERGENCY STACK / SHUT DOWN'),
    );
    // ── trommel ──
    const DX = 300, DY = 210, DW = 420, DH = 80;
    const fill = levelFill(DX, DY, DW, DH);
    svg.append(fill.el, s('rect', { x: DX, y: DY, width: DW, height: DH, rx: 40, class: 'vessel', style: 'fill:none' }), text(DX + DW / 2, DY - 8, 'G-08001', 'k-label', 'middle'));
    const nwl = s('line', { x1: DX, x2: DX + DW, y1: DY + DH / 2, y2: DY + DH / 2, class: 'sig' });
    svg.append(nwl, text(DX + DW + 4, DY + DH / 2 + 4, 'NWL', 'glabel dim'));
    add(aiGem(app, 'LICAS-08001', 40, 60)); add(aiGem(app, 'LT-08002', 40, 98));
    add(aiGem(app, 'LSH-08005', 180, 60)); add(aiGem(app, 'LSL-08006', 180, 98));
    add(pidGem(app, 'LICAS-08002', 40, 130));
    add(pidGem(app, 'FIC-07001', 40, 230));
    add(aiGem(app, 'FI-07001', 40, 300));
    add(controlValveGem(app, 'FIC-07001', 200, 300, { label: 'FCV-08001', pos: () => 100 * ws.inputs.fcv08001, fail: 'FO' }));
    svg.append(line([20, 380, 230, 380, 230, 360], 'water', true), text(30, 372, 'BFW P-07005A/B (PID 0007)', 'glabel dim'));
    svg.append(line([250, 340, 250, 250, DX, 250], 'water', true));
    svg.append(sig([190, 160, 210, 160, 210, 255, 190, 255]), text(196, 210, 'CAS', 'glabel dim'));
    add(aiGem(app, 'PIAS-08001A', 340, 60)); add(aiGem(app, 'PT-08001B', 340, 98));
    add(pidGem(app, 'PICAS-08001B', 500, 60));
    add(aiGem(app, 'QIA-08001', 340, 330)); add(aiGem(app, 'FY-08001', 500, 330));
    box(340, 370, 420, 'Level strategy', () => `${bu.threeElement() ? '3-ELEMENT (FY-08001 + level trim)' : '1-ELEMENT (low load)'} · level ${fmt(bu.level(), 0)} mm`);
    svg.append(line([DX + DW, DY + 20, 790, DY + 20, 790, 100, 820, 100], 'steam', true), text(660, DY + 12, 'to SH1', 'glabel dim'));
    // ── stoomexport ──
    svg.append(line([820, 130, 1560, 130], 'steam', true), text(1555, 122, 'TO EXISTING RENDERING PLANT', 'glabel dim', 'end'));
    svg.append(line([1240, 130, 1240, 260, 1560, 260], 'steam', true), text(1555, 252, 'TO STEAM PREHEATER (PID 0013)', 'glabel dim', 'end'));
    svg.append(line([900, 130, 900, 330, 960, 330], 'steam', true), text(905, 400, 'PCV-08002 → silencer / atmosphere', 'glabel dim'));
    svg.append(s('rect', { x: 820, y: 112, width: 70, height: 36, rx: 16, class: 'vessel' }), text(855, 168, 'reducer', 'glabel dim', 'middle'));
    add(aiGem(app, 'TT-08012', 800, 180)); add(pidGem(app, 'TIC-08012', 800, 208));
    add(controlValveGem(app, 'TIC-08012', 800, 280, { label: 'TCV-08012', pos: () => 100 * ws.inputs.tcv08012, fail: 'FO' }));
    add(aiGem(app, 'PIAS-08007', 960, 60));
    add(controlValveGem(app, 'PICAS-08001B', 960, 140, { label: 'PCV-08001', pos: () => 100 * ws.inputs.pcv08001, fail: 'FC' }));
    add(controlValveGem(app, 'PICAS-08001B', 960, 260, { label: 'PCV-08002', pos: () => 100 * ws.inputs.pcv08002 }));
    add(aiGem(app, 'PIC-08008', 1080, 60)); add(aiGem(app, 'FQI-08001', 1080, 98)); add(aiGem(app, 'TIC-08013', 1220, 60));
    add(valveGem(app, 'XV-08001', 1380, 140));
    add(valveGem(app, 'XV-08002', 1380, 270));
    box(1080, 320, 480, 'Export (rendering / preheater) · vent', () => `${fmt(3.6 * ws.flows.rendering, 1)} / ${fmt(3.6 * ws.flows.preheater, 1)} t/h · vent ${fmt(3.6 * b.out.steam.vent, 2)} t/h · ${fmt(b.out.steam.t, 0)} °C`);
    box(1080, 360, 480, 'Instructor: rendering steam demand', () => `${fmt(100 * ws.inputs.renderingDemand, 0)} % · condensate return ${ws.inputs.condensateReturn ? 'ON' : 'OFF'}`);
    // ── gasweg ──
    const secs = b.cfg.gasPath;
    const GX = 140, GW = 1180, GY = 520, GH = 120;
    const cw = GW / secs.length;
    const cells = secs.map((c, i) => {
      const r = s('rect', { x: GX + i * cw, y: GY, width: cw - 6, height: GH, class: 'k-cell' });
      svg.append(r, text(GX + i * cw + cw / 2 - 3, GY + GH + 16, `${c.id} ${c.kind === 'bank' ? c.role.slice(0, 4) : 'pass'}`, 'glabel dim', 'middle'));
      return r;
    });
    svg.append(line([30, GY + GH / 2, GX, GY + GH / 2], 'flue', true), text(30, GY + GH / 2 - 8, 'FROM SCC (PID 0004)', 'glabel b'));
    svg.append(line([GX + GW, GY + GH / 2, 1570, GY + GH / 2], 'flue', true), text(1565, GY + GH / 2 - 8, 'TO FGT', 'glabel dim', 'end'));
    add(aiGem(app, 'TI-08001', 30, 450));
    const tis = ['TI-08002', 'TI-08003', 'TI-08004', 'TI-08005', 'TI-08006', 'TI-08007'];
    tis.forEach((t, i) => add(aiGem(app, t, 160 + i * 175, 450)));
    add(aiGem(app, 'TIAS-08011', 1330, 450)); add(aiGem(app, 'PIT-08010', 1460, 450));
    add(aiGem(app, 'TI-08006M', 1330, 660)); add(aiGem(app, 'TI-08DEW', 1460, 660));
    add(valveGem(app, 'XV-08004', 40, 640));
    add(valveGem(app, 'XV-08005', 150, 640));
    svg.append(text(150, 708, 'soot blowers (60 s)', 'glabel dim'));
    // ── spuivat ──
    const BX = 300, BY = 740, BW = 60, BH = 130;
    const bfill = levelFill(BX, BY, BW, BH);
    svg.append(bfill.el, s('rect', { x: BX, y: BY, width: BW, height: BH, rx: 10, class: 'vessel', style: 'fill:none' }), text(BX + BW / 2, BY - 4, 'T-08001', 'glabel b', 'middle'));
    add(pidGem(app, 'HC-08224', 40, 740)); add(aiGem(app, 'TI-08009', 40, 810));
    add(aiGem(app, 'LT-08007', 380, 740)); add(pidGem(app, 'LICA-08007', 380, 770));
    add(controlValveGem(app, 'LICA-08007', 550, 790, { label: 'TCV-08003', pos: () => 100 * ws.inputs.tcv08003, fail: 'FO' }));
    box(560, 740, 210, 'Drain / vent', () => `${fmt(3.6 * ws.bdv.out.drain, 2)} / ${fmt(3.6 * ws.bdv.out.vent, 2)} t/h`);
    // ── SIS ──
    add(aiGem(app, 'PIAS-08001', 810, 745)); add(aiGem(app, 'LIAS-08012', 810, 783)); add(aiGem(app, 'LIAS-08013', 810, 821));
    box(960, 745, 600, 'Boiler SIS trip', () => bu.trip() ?? 'none', () => bu.trip() !== null);
    box(960, 785, 600, 'UC-04001 emergency release XV-04001', () => (w.sccu.release.latched ? `OPEN – ${w.sccu.release.cause ?? ''}` : 'closed · armed'), () => w.sccu.release.latched);
    box(960, 825, 600, 'Burner start permissive (DCS)', () => (bu.startPermit() ? 'drum level above AL – burners may start' : 'drum level below AL – burner start blocked'), () => !bu.startPermit());
    svg.append(connector(app, 810, 856, 130, '◄ SCC', 'SCC'), connector(app, 1440, 46, 130, 'BFW ►', 'BFW'));
    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        const L = b.drum.levels;
        fill.set((bu.level() + 400) / 800);
        void L;
        const out = b.out.sections;
        cells.forEach((r, i) => { const x = out[i]; if (x) r.setAttribute('style', `fill:${heat(0.5 * (x.tGasIn + x.tGasOut))}`); });
        bfill.set(ws.bdv.out.level / ws.cfg.blowdownVessel.height);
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
    // buffertank
    const TX = 200, TY = 200, TW = 120, TH = 220;
    const tfill = levelFill(TX, TY, TW, TH);
    svg.append(tfill.el, s('rect', { x: TX, y: TY, width: TW, height: TH, class: 'vessel', style: 'fill:none' }), text(TX + TW / 2, TY - 6, 'T-07001', 'glabel b', 'middle'));
    svg.append(line([30, 130, TX + 20, 130, TX + 20, TY], 'water', true), text(30, 122, 'FROM DEMIN', 'glabel dim'));
    svg.append(line([30, 170, TX + 60, 170, TX + 60, TY], 'water', true), text(30, 162, 'CONDENSATE RETURN', 'glabel dim'));
    add(pidGem(app, 'LICAS-07001', 330, 60));
    add(controlValveGem(app, 'LICAS-07001', 90, 60, { label: 'LCV-07001', pos: () => 100 * ws.inputs.lcv07001, fail: 'FC' }));
    add(aiGem(app, 'LT-07001', 340, 200)); add(aiGem(app, 'TIA-07002', 340, 238)); add(aiGem(app, 'FI-07CR', 340, 276));
    svg.append(line([TX + TW / 2, TY + TH, TX + TW / 2, 470, 500, 470], 'water', true));
    add(motorGem(app, 'P-07001A', 40, 440, 'pump')); add(motorGem(app, 'P-07001B', 150, 440, 'pump'));
    // ontgasser
    const DX = 800, DY = 250, DW = 460, DH = 110;
    const dfill = levelFill(DX, DY, DW, DH);
    svg.append(dfill.el, s('rect', { x: DX, y: DY, width: DW, height: DH, rx: 50, class: 'vessel', style: 'fill:none' }), s('rect', { x: DX + 60, y: DY - 80, width: 60, height: 80, class: 'vessel' }), text(DX + DW / 2, DY + DH + 18, 'DA-07001', 'k-label', 'middle'));
    svg.append(line([500, 470, 560, 470, 560, 300, DX, 300], 'water', true));
    add(controlValveGem(app, 'LICAS-07003', 580, 380, { label: 'LCV-07002', pos: () => 100 * ws.inputs.lcv07002, fail: 'FO' }));
    add(pidGem(app, 'LICAS-07003', 580, 470)); add(aiGem(app, 'LT-07003', 790, 450)); add(aiGem(app, 'LSL-07005', 790, 488)); add(aiGem(app, 'LI-07004', 790, 526));
    svg.append(line([1570, 90, 860, 90, 860, DY - 80], 'steam', true), text(1565, 82, 'FROM LP STEAM NETWORK', 'glabel dim', 'end'));
    svg.append(line([1300, 90, 1300, 330, DX + DW, 330], 'steam', true));
    add(pidGem(app, 'PICA-07007', 580, 60)); add(aiGem(app, 'PT-07007', 580, 130));
    add(controlValveGem(app, 'PICA-07007', 940, 100, { label: 'PCV-07002', pos: () => 100 * ws.inputs.pcv07002, fail: 'FC' }));
    add(pidGem(app, 'TICA-07006', 1330, 200)); add(aiGem(app, 'TT-07006', 1330, 270));
    add(controlValveGem(app, 'TICA-07006', 1320, 110, { label: 'TCV-07003', pos: () => 100 * ws.inputs.tcv07003, fail: 'FC' }));
    add(aiGem(app, 'TICA-07004', 1100, 120)); add(aiGem(app, 'PI-07006', 1100, 158)); add(aiGem(app, 'QI-07O2', 1100, 400));
    box(1100, 440, 460, 'Steam peg / heat / vent', () => `${fmt(3.6 * ws.da.out.peg, 2)} / ${fmt(3.6 * ws.da.out.heat, 2)} / ${fmt(3.6 * ws.da.out.vent, 3)} t/h`);
    box(1100, 480, 460, 'DA pressure / temperature', () => `${fmt(ws.da.out.state.p - 1.013, 2)} barg · ${fmt(ws.da.out.bfwT, 1)} °C ${ws.da.out.state.saturated ? '(saturated)' : '(subcooled)'}`, () => !ws.da.out.state.saturated);
    // voedingswaterpompen
    svg.append(line([DX + DW / 2, DY + DH, DX + DW / 2, 640, 300, 640, 300, 760], 'water', true));
    add(motorGem(app, 'P-07005A', 260, 680, 'pump')); add(motorGem(app, 'P-07005B', 400, 680, 'pump'));
    svg.append(line([500, 760, 1570, 760], 'water', true), text(1565, 752, 'TO STEAM DRUM (PID 0008, FCV-08001)', 'glabel dim', 'end'));
    svg.append(line([900, 760, 900, 840, 1570, 840], 'water', true), text(1565, 832, 'TO TEMPERATURE & PRESSURE REDUCER (TCV-08012)', 'glabel dim', 'end'));
    add(aiGem(app, 'PIAS-07012', 560, 700)); add(aiGem(app, 'TI-07007', 560, 738)); add(aiGem(app, 'FI-07001', 700, 700));
    add(aiGem(app, 'VIA-07001', 40, 790)); add(aiGem(app, 'TIA-07009', 40, 828)); add(aiGem(app, 'VIA-07002', 180, 790)); add(aiGem(app, 'TIA-07010', 180, 828));
    stage.append(h('div', { class: 'fa-cmds', style: 'left:1000px;top:600px' },
      h('button', { class: 'ots-btn', title: 'Automatic start of the standby BFW pump on loss of the duty pump / low discharge pressure', onclick: () => { bf.autoStandby.bfw = !bf.autoStandby.bfw; toast(`BFW standby auto-start ${bf.autoStandby.bfw ? 'ON' : 'OFF'}`, 'info'); } }, 'BFW STANDBY AUTO'),
      h('button', { class: 'ots-btn', title: 'Automatic start of the standby water pump P-07001A/B', onclick: () => { bf.autoStandby.transfer = !bf.autoStandby.transfer; toast(`Water pump standby auto-start ${bf.autoStandby.transfer ? 'ON' : 'OFF'}`, 'info'); } }, 'P-07001 STANDBY AUTO')));
    box(1000, 650, 560, 'Standby auto-start (BFW / water pumps)', () => `${bf.autoStandby.bfw ? 'ON' : 'OFF'} / ${bf.autoStandby.transfer ? 'ON' : 'OFF'}`);
    svg.append(connector(app, 1440, 46, 130, '◄ BOILER', 'BOILER'));
    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        tfill.set(ws.buffer.levelPct / 100);
        dfill.set((ws.da.out.levelMm + 1000) / 2000);
      },
    };
  },
};
