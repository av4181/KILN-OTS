/**
 * L2-displays van de natte rookgasreiniging en de trek, naar de Struga-P&ID's:
 *   SCRUBBER – B14.10980-ENG-PRO-PD-0012 rev.02 "GGH, quench and polishing scrubber": GGH1 E-12001 (ruw gas van het
 *              doekenfilter bovenaan in, naar de quench; schoon gas van de scrubber onderaan in, naar GGH2), scrubber quench
 *              T-12002 met de noodwatertank T-12001 (XV-12001/12002), caustic scrubber R-12001 met demister, sproeikrans en
 *              sump, P-12002-A/B (quench) en P-12001-A/B (caustic) met pH-, geleidbaarheids- en spuiregeling.
 *   IDF      – PD-0014 rev.02 "Chimney": ID-fan F-14001 met de HS-motor M-14001 (elektrische gegevens, lagers, trillingen,
 *              wikkeling, startregel) en de schouw T-14001 met de emissiemetingen.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { fmt, h, makeStage, s } from './dom';
import { aiGem, levelGem, lineMachineGem, lineValveGem, lineControlValveGem, pidGem, type Gem } from './gems';
import { area, connector, heat, line, panel, sig, text, title, valueBox } from './draw';
import { IDF_PROT } from '../controller/idFanUnit';
import { SCRUB_SP } from '../controller/scrubberUnit';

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

// ======================================================================================= SCRUBBER (P&ID 0012)
export const scrubberDisplay: DisplayDef = {
  id: 'SCRUBBER', nav: 'Scrubber', title: 'GGH1 E-12001 – SCRUBBER QUENCH T-12002 – CAUSTIC SCRUBBER R-12001 – EMERGENCY WATER TANK T-12001', revisions: ['P&ID B14.10980-ENG-PRO-PD-0012 rev.02'], level: 2, parent: 'HOME',
  units: ['R-12001'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, f = w.fgt, sc = f.scrubber, gh = f.ggh, tk = f.emTank, su = w.fgtu.scrub;
    svg.append(
      area(20, 40, 560, 520, 'E-12001 / T-12001'),
      area(590, 40, 600, 850, 'T-12002 SCRUBBER QUENCH – R-12001 CAUSTIC SCRUBBER'),
      area(20, 570, 560, 320, 'P-12002-A/B SCRUBBER QUENCH PUMPS'),
      area(1200, 150, 380, 740, 'P-12001-A/B – pH / CONDUCTIVITY / BLOWDOWN'),
    );

    // ── GGH1 ──
    const GX = 200, GY = 90, GW = 130, GH = 210;
    const ggh = s('rect', { x: GX, y: GY, width: GW, height: GH, class: 'vessel' });
    svg.append(ggh);
    for (let i = 1; i < 8; i++) svg.append(s('line', { x1: GX + (GW * i) / 8, y1: GY + 14, x2: GX + (GW * i) / 8, y2: GY + GH - 14, class: 'k-shell' }));
    svg.append(
      text(GX + GW + 8, GY + GH + 4, 'E-12001', 'k-label'), text(GX + GW + 8, GY + GH + 20, 'GGH1', 'glabel dim'),
      // ruw gas: van het doekenfilter bovenaan in, onderaan uit naar de quench
      line([20, 62, GX + GW / 2, 62, GX + GW / 2, GY], 'flue', true), text(160, 56, 'FROM BHF (PID 0011a)', 'glabel b'),
      line([GX + GW / 2, GY + GH, GX + GW / 2, 330, 640, 330, 640, 360], 'flue', true),
      // schoon gas: van de kolom onderaan rechts in, bovenaan rechts uit naar GGH2
      line([990, 200, 990, 175, 360, 175, 360, GY + GH - 40, GX + GW, GY + GH - 40], 'flue', true),
      line([GX + GW, GY + 40, 1590, GY + 40], 'flue', true), text(1585, GY + 32, 'CLEAN GAS → GGH2 (PID 0013) → ID FAN', 'glabel b', 'end'),
    );
    svg.append(connector(app, 1440, 50, 140, 'ID FAN / STACK ►', 'IDF'), connector(app, 1290, 50, 140, '◄ BAG FILTER', 'BHF'));
    add(aiGem(app, 'TIA-12005', 420, GY + 6)); add(aiGem(app, 'PIAS-12010', 560, GY + 6));
    add(aiGem(app, 'PIA-12009', 400, 190)); add(aiGem(app, 'PDIA-12003', 400, 228));
    add(aiGem(app, 'PDIA-12002', 40, 100)); add(aiGem(app, 'PIA-12005', 40, 300));
    svg.append(sig([158, 111, GX, 111]), sig([158, 311, GX + GW / 2, 311]));
    box(30, 145, 160, 'Duty', () => `${fmt(gh.out.duty, 0)} kW`);
    box(30, 180, 160, 'Wall', () => `${fmt(gh.out.tWall, 0)} °C`);
    box(30, 215, 160, 'Raw', () => `${fmt(gh.out.tHotIn, 0)}→${fmt(gh.out.tHotOut, 0)}`);
    box(30, 250, 160, 'Clean', () => `${fmt(gh.out.tColdIn, 0)}→${fmt(gh.out.tColdOut, 0)}`, () => gh.out.tColdOut < 85);

    // ── T-12001 noodwatertank ──
    const TX = 90, TY = 400, TW = 110, TH = 130;
    svg.append(
      s('rect', { x: TX, y: TY, width: TW, height: TH, rx: 18, class: 'vessel' }), text(TX + TW / 2, TY + TH / 2 + 4, 'T-12001', 'glabel b', 'middle'),
      line([20, 372, TX + 80, 372, TX + 80, TY], 'air', true), text(24, 392, 'COMPR. AIR (0018)', 'glabel dim'),
      line([20, 545, 60, 545, 60, TY + 20, TX, TY + 20], 'water', true), text(66, 548, 'IND. WATER (0018)', 'glabel dim'),
      // twee parallelle noodwaterleidingen naar de quench
      line([TX + TW, TY + TH - 22, 560, TY + TH - 22, 560, 470, 600, 470], 'water', true),
      line([TX + TW, TY + TH - 2, 540, TY + TH - 2, 540, TY + TH - 22], 'water'),
    );
    add(lineValveGem(app, 'V-12101', 115, 372, false));
    add(lineValveGem(app, 'V-12401', 60, 505, true));
    add(lineValveGem(app, 'XV-12001', 300, TY + TH - 22, false));
    add(lineValveGem(app, 'XV-12002', 420, TY + TH - 2, false));
    add(levelGem(app, 'LIAS-12002', TX + TW + 6, TY, TH, () => tk.out.levelPct));
    add(aiGem(app, 'LIAS-12002', 240, 380)); add(aiGem(app, 'PIAS-12011', 380, 380)); add(aiGem(app, 'LSL-12001', 240, 418));
    add(aiGem(app, 'FI-12006', 380, 418));
    box(220, 690, 350, 'UIC-12001 emergency water', () => (su.emergency.active ? `OPEN – ${su.emergency.reason}` : 'closed · armed'), () => su.emergency.active);

    // ── T-12002 quench ──
    const QX = 600, QY = 360, QW = 80, QH = 210;
    const quench = s('rect', { x: QX, y: QY, width: QW, height: QH, class: 'k-cell' });
    svg.append(quench, s('rect', { x: QX, y: QY, width: QW, height: QH, class: 'k-shell', style: 'fill:none' }),
      text(QX + QW / 2, QY + QH / 2, 'T-12002', 'glabel b', 'middle'), text(QX + QW / 2, QY + QH / 2 + 16, 'QUENCH', 'glabel dim', 'middle'),
      // gas naar de kolom onderaan
      line([QX + QW / 2, QY + QH, QX + QW / 2, 600, 900, 600], 'flue', true),
    );
    const qSpray = s('polygon', { points: `${QX + QW / 2},${QY + 32} ${QX + 12},${QY + 90} ${QX + QW - 12},${QY + 90}`, style: 'fill:#4aa3df;opacity:0.5' });
    const emSpray = s('polygon', { points: `${QX},${470} ${QX + 30},${455} ${QX + 30},${485}`, style: 'fill:#e07a2c;opacity:0' });
    svg.append(qSpray, emSpray);
    add(aiGem(app, 'TIA-12001', 700, 300));
    const tqY = [620, 658, 696];
    (['TICAS-12002', 'TICAS-12003', 'TICAS-12004'] as const).forEach((t, k) => add(aiGem(app, t, 610, tqY[k])));
    add(aiGem(app, 'UY-12001', 760, 658));
    svg.append(sig([728, 631, 745, 631, 745, 707, 728, 707]), sig([728, 669, 760, 669]), text(760, 712, '2oo3 → UIC-12001', 'glabel dim'));

    // ── R-12001 kolom ──
    const CX = 900, CW = 180, CT = 200, CB = 780;
    const cGas = s('rect', { x: CX, y: CT, width: CW, height: 520, class: 'k-cell' });
    const sumpFill = s('rect', { x: CX, y: 700, width: CW, height: CB - 700, style: 'fill:#9cc6ea' });
    svg.append(cGas, sumpFill,
      s('rect', { x: CX, y: CT, width: CW, height: CB - CT, rx: 10, class: 'k-shell', style: 'fill:none' }),
      // demister, sproeikrans, pakking
      s('rect', { x: CX + 4, y: 225, width: CW - 8, height: 20, style: 'fill:url(#none);fill:#d8dde6;stroke:#4c5563' }), text(CX + CW / 2, 239, 'demister', 'glabel dim', 'middle'),
      s('line', { x1: CX + 10, y1: 262, x2: CX + CW - 10, y2: 262, class: 'k-shell' }),
      s('line', { x1: CX + 10, y1: 310, x2: CX + CW - 10, y2: 310, class: 'k-shell' }),
      s('rect', { x: CX + 4, y: 340, width: CW - 8, height: 190, style: 'fill:#e5e0cf;stroke:#4c5563' }),
      s('path', { d: `M${CX + 4} 340 L${CX + CW - 4} 530 M${CX + CW - 4} 340 L${CX + 4} 530`, class: 'k-shell' }),
      text(CX - 6, 440, 'PACKING', 'glabel dim', 'end'),
      text(CX + CW / 2, 640, 'R-12001', 'k-label', 'middle'), text(CX + CW / 2, 658, 'CAUSTIC SCRUBBER', 'glabel dim', 'middle'),
      // schoon gas bovenaan uit
      line([990, CT, 990, 175], 'flue'),
      // demisterspoeling en make-up (industriewater van rechts)
      line([1200, 262, CX + CW, 262], 'water', true), text(1196, 252, 'IND. W.', 'glabel dim', 'end'),
      line([1200, 690, CX + CW, 690], 'water', true), text(1196, 680, 'IND. W.', 'glabel dim', 'end'),
    );
    const cSpray = s('g', { style: 'opacity:0.6' }, ...[0, 1, 2, 3, 4].map((i) => s('polygon', { points: `${CX + 22 + i * 34},${316} ${CX + 10 + i * 34},${336} ${CX + 34 + i * 34},${336}`, style: 'fill:#4aa3df' })));
    const wSpray = s('g', { style: 'opacity:0' }, ...[0, 1, 2, 3, 4].map((i) => s('polygon', { points: `${CX + 22 + i * 34},${262} ${CX + 10 + i * 34},${248} ${CX + 34 + i * 34},${248}`, style: 'fill:#4aa3df' })));
    svg.append(cSpray, wSpray);
    add(lineValveGem(app, 'XV-12003', 1115, 262, false));
    add(lineValveGem(app, 'XV-12004', 1115, 690, false));
    add(levelGem(app, 'LICAS-12004', CX - 24, 640, 140, () => sc.out.levelPct));
    add(aiGem(app, 'PDIAS-12006', 1090, 190)); add(aiGem(app, 'PDIA-12007', 1090, 420)); add(aiGem(app, 'PIA-12008', 760, 560));
    add(aiGem(app, 'LICAS-12004', 1090, 720)); add(aiGem(app, 'LSL-12003', 1090, 758));
    box(600, 745, 270, 'Demister wash', () => (su.wash.left > 0 ? `ON ${fmt(su.wash.left, 0)} s` : `in ${fmt(Math.max(0, SCRUB_SP.washEvery - su.wash.since) / 60, 0)} min`));
    box(600, 780, 270, 'Make-up XV-12004', () => (su.xvMakeup.position > 0.5 ? 'open' : 'closed'));
    box(600, 815, 270, 'Flooding · L/G', () => `${fmt(100 * sc.out.flooding, 0)} % · ${fmt(sc.out.lg, 1)}`, () => sc.out.flooding > 0.8);
    box(900, 830, 290, 'Absorbed HCl / SO2', () => `${fmt(sc.out.absorbed.HCl * 36.46 * 3600, 1)} / ${fmt(sc.out.absorbed.SO2 * 64.06 * 3600, 1)} kg/h`);
    box(900, 795, 290, 'Liquor T · gas out', () => `${fmt(sc.out.tLiquor, 1)} · ${fmt(sc.out.tOut, 1)} °C`);

    // ── P-12002-A/B quench pumps (zuigen uit de sump) ──
    svg.append(
      line([CX + 40, CB, CX + 40, 872, 360, 872], 'water'),
      line([360, 872, 360, 780], 'water'), line([360, 780, 300, 780], 'water'), line([360, 840, 300, 840], 'water'),
      line([230, 780, 160, 780, 160, 840], 'water'), line([230, 840, 160, 840], 'water'),
      line([160, 780, 160, 620, 560, 620, 560, 395, QX, 395], 'water', true),
    );
    add(lineMachineGem(app, 'P-12002-A', 265, 780, 'pump', 'left', { label: 'above' }));
    add(lineMachineGem(app, 'P-12002-B', 265, 840, 'pump', 'left', { label: 'below' }));
    add(aiGem(app, 'FSA-12003', 380, 600)); add(aiGem(app, 'PIAS-12003', 40, 640));
    box(30, 690, 180, 'Running', () => `${su.quenchPumps.filter((d) => d.position > 0.9).length} pump(s)`);

    // ── P-12001-A/B caustic pumps → sproeikrans; pH, geleidbaarheid, spui ──
    svg.append(
      line([CX + 140, CB, CX + 140, 886, 1300, 886, 1300, 860], 'water'),
      line([1300, 800, 1300, 860], 'water'), line([1300, 800, 1340, 800], 'water'), line([1300, 860, 1340, 860], 'water'),
      line([1410, 800, 1460, 800, 1460, 860, 1410, 860], 'water'),
      line([1460, 800, 1460, 540, 1230, 540, 1230, 310, CX + CW, 310], 'water', true),
      // NaOH (PID 0019) in de persleiding
      line([1590, 600, 1460, 600], 'liq', true), text(1588, 592, 'NaOH (0019)', 'glabel dim', 'end'),
      // spui → T-09002 (PID 0009)
      line([1460, 720, 1590, 720], 'water', true), text(1588, 712, 'TO T-09002', 'glabel dim', 'end'),
    );
    add(lineMachineGem(app, 'P-12001-A', 1375, 800, 'pump', 'right', { label: 'above' }));
    add(lineMachineGem(app, 'P-12001-B', 1375, 860, 'pump', 'right', { label: 'below' }));
    add(lineControlValveGem(app, 'FIC-12005', 1488, 720, false, 'FCV-12005', () => su.bdFic.out));
    add(aiGem(app, 'FIA-12004', 1250, 470)); add(aiGem(app, 'FIA-12002', 1470, 625));
    add(pidGem(app, 'AICA-12004', 1215, 175)); add(aiGem(app, 'AT-12001', 1385, 175)); add(aiGem(app, 'AT-12004', 1385, 213));
    add(pidGem(app, 'AIC-12002', 1215, 260)); add(aiGem(app, 'AT-12002', 1385, 260));
    add(pidGem(app, 'FIC-12005', 1215, 345));
    svg.append(sig([1290, 322, 1290, 345]), text(1372, 370, 'CAS ← AIC-12002 (min–max, note 3)', 'glabel dim'));
    box(1215, 420, 355, 'NaOH (100 %) · liquor', () => `${fmt(sc.out.naohKgH, 1)} kg/h · ${fmt(1000 * sc.out.tds, 0)} g/kg salt`);

    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        ggh.setAttribute('style', `fill:${heat(gh.out.tWall)}`);
        quench.setAttribute('style', `fill:${heat(sc.out.tQuenchOut)}`);
        cGas.setAttribute('style', `fill:${heat(sc.out.tOut)}`);
        const lv = Math.max(0, Math.min(1, sc.out.levelPct / 100));
        sumpFill.setAttribute('y', String(CB - 140 * lv)); sumpFill.setAttribute('height', String(140 * lv));
        qSpray.style.opacity = sc.inputs.quenchFlow > 0 ? '0.55' : '0';
        emSpray.style.opacity = tk.out.flow > 0.05 ? '0.8' : '0';
        cSpray.style.opacity = sc.inputs.scrubberFlow > 0 ? '0.6' : '0';
        wSpray.style.opacity = sc.inputs.demisterWash ? '0.7' : '0';
      },
    };
  },
};

// ======================================================================================= ID FAN + STACK (P&ID 0014)
export const idfDisplay: DisplayDef = {
  id: 'IDF', nav: 'ID fan / Stack', title: 'ID FAN F-14001 (HV MOTOR M-14001) – STACK T-14001', revisions: ['P&ID B14.10980-ENG-PRO-PD-0014 rev.02'], level: 2, parent: 'HOME',
  units: ['F-14001', 'T-14001'],
  build(app) {
    const { outer, stage, svg, gems, add, box } = stageOf();
    const w = app.cat, k = w.k, u = w.idfu, hv = u.hv, o = hv.out, f = w.fgt;
    svg.append(
      area(20, 40, 940, 850, 'F-14001 ID FAN – M-14001 HV MOTOR 6 kV / 355 kW WITH VSD'),
      area(970, 40, 610, 850, 'T-14001 STACK – EMISSION MONITORING'),
    );
    // ── rookgasleiding: GGH2 → ID-fan → schouw ──
    const FY = 640, FX = 520;
    svg.append(
      line([20, FY, FX - 26, FY], 'flue'), line([FX + 26, FY, 1395, FY], 'flue', true),
      text(26, FY + 22, 'FROM GGH2 (PID 0013)', 'glabel b'),
      text(FX - 34, FY + 50, 'F-14001 ID FAN', 'glabel b', 'end'),
      line([FX, FY + 30, FX, 760], 'water'), text(FX + 8, 770, 'drain V-14103 → IPW', 'glabel dim'),
    );
    add(lineMachineGem(app, 'M-14001', FX, FY, 'fan', 'right', { label: 'above' }));
    add(aiGem(app, 'PIA-14001', 150, FY - 60)); svg.append(sig([210, FY - 38, 210, FY]));
    // motor + lagers + trillingen (boven de ventilator)
    add(aiGem(app, 'TIA-14001', 300, 470)); add(aiGem(app, 'VIA-14001', 300, 510));
    add(aiGem(app, 'TIA-14003', 440, 470)); add(aiGem(app, 'SI-14001', 440, 510));
    add(aiGem(app, 'TIA-14002', 600, 470)); add(aiGem(app, 'VIA-14002', 600, 510));
    svg.append(text(359, 462, 'BEARING MOTOR SIDE', 'glabel dim', 'middle'), text(499, 462, 'WINDING · SPEED', 'glabel dim', 'middle'), text(659, 462, 'BEARING FAN SIDE', 'glabel dim', 'middle'),
      sig([359, 532, 359, 560, FX - 10, 560, FX - 10, FY - 24]), sig([659, 532, 659, 560, FX + 10, 560, FX + 10, FY - 24]));
    // regeling: PIC-02006 (kilndruk) → SIC-14001 (VSD)
    add(pidGem(app, 'PIC-02006', 40, 70)); add(pidGem(app, 'SIC-14001', 220, 70));
    svg.append(sig([190, 101, 220, 101]), sig([295, 132, 295, 200, 395, 200, 395, FY - 20, FX - 26, FY - 20]), text(300, 192, 'SP → VSD', 'glabel dim'));
    svg.append(connector(app, 40, 145, 150, '◄ ROTARY KILN', 'KILN'), connector(app, 40, 175, 150, '◄ SCRUBBER', 'SCRUBBER'));

    // ── elektrische gegevens (zoals de reactorpompen van de HDPE-OTS) ──
    add(aiGem(app, 'II-14001', 420, 70)); add(aiGem(app, 'JI-14001', 560, 70)); add(aiGem(app, 'EI-14001', 700, 70));
    const lampRow = (lbl: string) => { const v = h('span', { class: 'vb-v' }); return { el: h('div', { class: 'el-row' }, h('span', { class: 'el-k' }, lbl), v), v }; };
    const rows = {
      cos: lampRow('cos φ (motor)'), hz: lampRow('Frequency'), line: lampRow('Line power (VSD input)'), rated: lampRow('Rated current I_n'),
      load: lampRow('Load'), starts: lampRow('Starts last hour'), inhibit: lampRow('Restart inhibit'), prot: lampRow('Protection'), last: lampRow('Last trip'),
    };
    const pnl = panel(420, 115, 520, 0, 'M-14001 – HV MOTOR / VSD', ...Object.values(rows).map((r) => r.el));
    stage.append(pnl);
    box(40, 230, 340, 'Fan: shaft power · flow', () => `${fmt(k.fIdf.power, 0)} kW · ${fmt(k.fIdf.q * 3600, 0)} m³/h`);
    box(40, 265, 340, 'Fan: Δp · gas', () => `${fmt((k.fIdf.to.p - k.fIdf.from.p) / 100, 1)} mbar · ${fmt(k.idfGas?.t ?? 0, 0)} °C`);
    box(40, 300, 340, 'Kiln draught reserve', () => `${fmt(100 - 100 * k.fIdf.speed, 0)} % speed`, () => k.fIdf.speed > 0.95);
    box(40, 335, 340, 'Motor status', () => (u.running() ? 'RUNNING' : u.motor.blockOn ? 'TRIPPED' : 'STOPPED'), () => !u.running());

    // ── schouw ──
    const SX = 1395, ST = 100, SB = 830;
    svg.append(
      s('rect', { x: SX, y: ST, width: 90, height: SB - ST, class: 'vessel' }),
      s('rect', { x: SX - 15, y: SB, width: 120, height: 14, class: 'vessel' }),
      text(SX + 45, 760, 'T-14001', 'glabel b', 'middle'), text(SX + 45, 776, 'STACK', 'glabel dim', 'middle'),
      line([SX + 45, ST, SX + 45, 60], 'flue', true),
    );
    const plume = s('path', { d: `M${SX + 20} 58 q 25 -20 50 0 q 20 -15 40 -5`, style: 'fill:none;stroke:#b8c3d3;stroke-width:6;opacity:0.6' });
    svg.append(plume);
    const ae = (tag: string, y: number, lab: string) => { add(aiGem(app, tag, 1210, y)); svg.append(text(1335, y + 15, lab, 'glabel dim'), sig([1330, y + 11, SX, y + 11])); };
    add(aiGem(app, 'FI-14001', 1000, 100)); add(aiGem(app, 'TI-14001', 1000, 140)); add(aiGem(app, 'PI-14001', 1000, 180));
    ae('AI-14001', 100, 'dust'); ae('AI-14002', 140, 'TOC'); ae('AI-14003', 180, 'O2'); ae('AI-14004', 220, 'CO');
    ae('AI-14005', 260, 'SO2'); ae('AI-14006', 300, 'HCl'); ae('AICA-14007', 340, 'NOx'); ae('AI-14008', 380, 'H2O');
    ae('AI-14009', 420, 'HF'); ae('AI-14010', 460, 'Cd+Tl'); ae('AI-14011', 500, 'Hg'); ae('AI-14012', 540, 'metals');
    svg.append(text(1000, 252, 'mg/Nm³ dry @', 'glabel dim'), text(1000, 268, `${fmt(100 * f.cfg.inlet.o2Ref, 0)} % O2 (FGT model)`, 'glabel dim'));
    box(1000, 600, 360, 'PCDD/F sampling (semi-cont.)', () => `${fmt(f.emissions('stack').PCDD, 3)} ng/Nm³`);
    box(1000, 690, 360, 'deNOx NH3 (PID 0015)', () => 'not modelled');
    svg.append(text(1000, 300, 'AICA-14007 → NH3 (PID 0015)', 'glabel dim'));

    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        rows.cos.v.textContent = fmt(o.cosPhi, 2);
        rows.hz.v.textContent = `${fmt(o.freq, 1)} Hz`;
        rows.line.v.textContent = `${fmt(o.pLine, 0)} kW`;
        rows.rated.v.textContent = `${fmt(hv.iN, 1)} A @ ${hv.cfg.uN} kV · ${hv.cfg.pN} kW · ${hv.cfg.rpmN} rpm`;
        rows.load.v.textContent = `${fmt((100 * o.current) / hv.iN, 0)} % I_n · ${fmt((100 * o.pEl) / hv.cfg.pN, 0)} % P_n`;
        rows.starts.v.textContent = `${o.startsLastHour} (${o.hot ? 'hot' : 'cold'} motor – max ${o.hot ? IDF_PROT.startsHot : IDF_PROT.startsCold}/h)`;
        rows.inhibit.v.textContent = u.inhibit() ?? 'no';
        const blk = u.motor.blocking.map((c) => c.id).join(', ');
        rows.prot.v.textContent = blk ? `TRIP: ${blk}` : 'healthy';
        rows.last.v.textContent = u.lastTrip.text || '–';
        plume.style.opacity = k.fIdf.running ? '0.6' : '0';
      },
    };
  },
};
