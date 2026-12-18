/**
 * L3-displays (DeltaV Live-stijl) voor de Struga P&ID's 0003–0006:
 *   LANCES     – B14.10980-ENG-PRO-PD-0003 "RK & SCC lances feeding": L-02001 (RK LCV), L-04001 (SCC LCV), L-02002 (RK pasteus)
 *   SCC        – -0004 "SCC + deashing": I-04001, F-04001, noodschoorsteen XV-04001, C-04001 natte ontslakker
 *   RKBURNER   – -0005 "RK burners": L-02003 (HCV + HCV halogeen), LFO-skid 1, B-02001, F-05001
 *   SCCBURNER  – -0006 "SCC burners": L-04002, LFO-skid 2, B-04001, F-06001
 * Alleen DCS/SPLC-signalen (vierkante bubbels) staan op het scherm; lokale meters (PI/FI/PCV in een cirkel) als dunne tekst.
 * Eindschakelaars ZSO/ZSC staan als terugmeldlampje (groen = actief) bij hun klep.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { confirmButton, fmt, h, makeStage, s, toast } from './dom';
import { aiGem, controlValveGem, emGem, lineControlValveGem, lineMachineGem, lineValveGem, motorGem, pidGem, valveGem, type Gem } from './gems';
import { area, connector, heat, line, panel, sig, text, title, valueBox } from './draw';
import { seqGem, zs } from './kilnDisplays';
import type { LanceUnit } from '../controller/lanceUnit';
import type { BurnerUnit } from '../controller/burnerUnit';

const W = 1600, H = 900;

type Add = (g: Gem) => void;

/** START/STOP-knoppen van een equipment module (met toast bij weigering) */
function emButtons(app: App, tag: string, x: number, y: number): HTMLElement {
  const run = (cmd: string) => () => {
    const r = app.plant.em(tag).run(cmd);
    if (!r.ok) toast(`${tag} ${cmd}: ${r.reason ?? 'rejected'}`, 'error');
    else toast(`${tag} ${cmd} started`, 'info');
  };
  return h('div', { class: 'fa-cmds', style: `left:${x}px;top:${y}px` },
    h('button', { class: 'ots-btn', title: `${tag} START`, onclick: run('START') }, 'START'),
    h('button', { class: 'ots-btn', title: `${tag} STOP`, onclick: run('STOP') }, 'STOP'));
}

/** ZSO/ZSC-lampjes van een aan/uit-klep */
function limitLamps(add: Add, xv: string, x: number, y: number, pos: () => number): void {
  const n = xv.replace(/^XV-/, '');
  add(zs(`ZSO-${n}`, x, y, () => pos() > 0.97, `${xv} open`));
  add(zs(`ZSC-${n}`, x, y + 14, () => pos() < 0.03, `${xv} closed`));
}

/**
 * één vloeistoflijn naar een lans: aanvoer → PIA → XV-a → XV-b → FICA/FCV → PIA → lans; optioneel vernevelingslucht eronder.
 * `xEnd` = waar de lijn de lans/brander bereikt.
 */
function lanceRow(app: App, svg: SVGElement, stage: HTMLElement, add: Add, u: LanceUnit, x0: number, y: number, xEnd: number, opts: { from: string; atomRow?: boolean; emX?: number } = { from: '' }): void {
  const L = u.line, t = L.tags, l = L.lanceObj;
  svg.append(
    line([x0, y, xEnd, y], 'liq', true),
    text(x0, y - 8, opts.from, 'glabel b'),
    text(x0, y + 16, `${l.cfg.name ?? L.name} · ${l.cfg.fuelId}`, 'glabel dim'),
  );
  add(aiGem(app, t.piaSup, x0 + 90, y - 62));
  svg.append(sig([x0 + 150, y - 27, x0 + 150, y]));
  add(lineValveGem(app, t.xvA, x0 + 260, y, false));
  limitLamps(add, t.xvA, x0 + 232, y + 26, () => l.hvPos);
  add(lineValveGem(app, t.xvB, x0 + 360, y, false));
  limitLamps(add, t.xvB, x0 + 332, y + 26, () => l.hv2Pos);
  add(pidGem(app, t.fica, x0 + 410, y - 76));
  svg.append(sig([x0 + 485, y - 14, x0 + 485, y - 4, x0 + 580, y - 4]));
  add(lineControlValveGem(app, t.fica, x0 + 600, y, false, t.fcv, () => 100 * l.fvPos));
  add(aiGem(app, t.piaLance, x0 + 660, y - 62));
  svg.append(sig([x0 + 720, y - 27, x0 + 720, y]));
  const a = L.atom;
  if (a && opts.atomRow !== false && !a.shared) {
    const ya = y + 92;
    svg.append(line([x0, ya, xEnd, ya, xEnd, y + 8], 'air', true), text(x0, ya - 8, `Atomizing air (PCV ${a.fcv ? '3 barg' : 'local'})`, 'glabel dim'));
    add(lineValveGem(app, a.xv, x0 + 260, ya, false));
    limitLamps(add, a.xv, x0 + 232, ya + 26, () => l.atomXvPos);
    if (a.fcv) {
      add(pidGem(app, a.fic, x0 + 425, ya - 72));
      add(lineControlValveGem(app, a.fic, x0 + 600, ya, false, a.fcv, () => 100 * l.atomFvPos));
    } else add(aiGem(app, a.fic, x0 + 425, ya - 58));
    if (a.pias) add(aiGem(app, a.pias, x0 + 660, ya - 58));
  }
  add(emGem(app, L.em, opts.emX ?? x0 + 760, y - 70));
  svg.append(connector(app, (opts.emX ?? x0 + 760) + 194, y - 70, 46, 'SEQ ►', `LS-${L.id}`));
  stage.append(emButtons(app, L.em, (opts.emX ?? x0 + 760) + 2, y - 14));
  const st = valueBox((opts.emX ?? x0 + 760), y + 24, 190, `${L.id} status`, () => {
    const perm = L.permissive();
    return u.inService() ? `IN SERVICE ${fmt(100 * l.quality, 0)} %` : perm ? 'NOT PERMITTED' : 'READY';
  }, { title: 'Lance permissive: ' + 'chamber at temperature / burner flame', alarm: () => u.inService() && l.quality < 0.5 });
  stage.append(st.el);
  add(st);
}

/** lans-symbool aan het einde van een lijn */
function lanceSymbol(svg: SVGElement, x: number, y: number, tag: string, sub: string): void {
  svg.append(
    s('rect', { x, y: y - 6, width: 120, height: 12, class: 'vessel' }),
    s('rect', { x: x + 120, y: y - 3, width: 8, height: 6, class: 'vessel' }),
    text(x + 4, y - 12, tag, 'glabel b'),
    text(x + 4, y + 24, sub, 'glabel dim'),
  );
}

// ======================================================================================= LANCES (P&ID 0003)
interface LanceRowDef { id: string; area: string; from: string; to: string; cool: string; conns: [string, string][] }
const LANCE_ROWS: LanceRowDef[] = [
  { id: 'L-02001', area: 'L-02001 RK LCV WASTE LANCE  –  cascade SP from TICS-04002 (RK outlet, PID 0004)', from: 'LCV LIQUID (TIALOC / CLIENT)', to: '→ RK front (H-02001)', cool: 'Cooling air F-05001 (PID 0005) – FT-03001 local', conns: [['ROTARY KILN ►', 'KILN'], ['RK BURNER ►', 'RKBURNER']] },
  { id: 'L-02002', area: 'L-02002 RK PASTY WASTE LANCE  –  cascade SP from TICS-04002', from: 'PASTY WASTE (TIALOC / CLIENT)', to: '→ RK front (H-02001)', cool: 'Cooling air F-05001 (PID 0005) – FT-03007 local', conns: [['ROTARY KILN ►', 'KILN'], ['RK BURNER ►', 'RKBURNER']] },
  { id: 'L-04001', area: 'L-04001 SCC LCV WASTE LANCE  –  cascade SP from TICAS-04001 (SCC outlet, PID 0004)', from: 'LCV LIQUID (TIALOC / CLIENT)', to: '→ SCC burner zone (I-04001)', cool: 'Cooling air F-06001 (PID 0006) – FT-03004 local', conns: [['SCC ►', 'SCC'], ['SCC BURNER ►', 'SCCBURNER']] },
];

/** lansen-display: alle P&ID 0003-lansen (L2) of enkel die van de kiln / de SCC (L3) */
function makeLancesDisplay(scope: 'all' | 'rk' | 'scc'): DisplayDef {
  const rows = LANCE_ROWS.filter((r) => scope === 'all' || (scope === 'rk' ? r.id.startsWith('L-02') : r.id.startsWith('L-04')));
  const ids = rows.map((r) => r.id);
  return {
    id: scope === 'all' ? 'LANCES' : scope === 'rk' ? 'RKLANCES' : 'SCCLANCES',
    nav: scope === 'all' ? 'RK SCC Lances' : scope === 'rk' ? 'RK lances' : 'SCC lances',
    title: `${scope === 'all' ? 'RK & SCC' : scope === 'rk' ? 'ROTARY KILN' : 'SCC'} LIQUID LANCES FEEDING – ${ids.join(' / ')}`,
    revisions: ['P&ID B14.10980-ENG-PRO-PD-0003 rev.02'],
    level: scope === 'all' ? 2 : 3, parent: scope === 'all' ? 'HOME' : scope === 'rk' ? 'KILN' : 'SCC',
    units: ids,
    build(app) {
      const { outer, stage } = makeStage(W, H);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
      const gems: Gem[] = [];
      const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
      const w = app.cat;
      const unit = (id: string) => w.lances.find((u) => u.line.id === id)!;
      const xEnd = 1260;
      rows.forEach((r, i) => {
        const y0 = 40 + 285 * i, y = y0 + 120;
        svg.append(area(20, y0, 1560, 275, r.area));
        lanceRow(app, svg, stage, add, unit(r.id), 40, y, xEnd, { from: r.from, emX: 1000 });
        lanceSymbol(svg, xEnd, y, r.id, r.to);
        svg.append(line([1240, y - 60, 1300, y - 60, 1300, y - 6], 'air', true), text(1240, y - 66, r.cool, 'glabel dim'));
        r.conns.forEach(([lbl, tgt], j) => svg.append(connector(app, 1445, y - 10 + 40 * j, 130, lbl, tgt)));
      });
      if (scope !== 'all') {
        const yN = 40 + 285 * rows.length + 10;
        const others = scope === 'rk' ? 'L-02003 (HCV / HCV halogen) is on the RK burner display (P&ID 0005).' : 'L-04002 (HCV / HCV halogen) is on the SCC burner display (P&ID 0006).';
        svg.append(text(40, yN + 16, others, 'glabel dim'), connector(app, 40, yN + 30, 170, 'ALL LANCES ►', 'LANCES'));
      }
      stage.prepend(svg);
      stage.append(title(this.title, W));
      return { el: outer, gems, update: () => undefined };
    },
  };
}
export const lancesDisplay = makeLancesDisplay('all');
export const rkLancesDisplay = makeLancesDisplay('rk');
export const sccLancesDisplay = makeLancesDisplay('scc');

// ======================================================================================= SCC (P&ID 0004)
export const sccDisplay: DisplayDef = {
  id: 'SCC', nav: 'SCC', title: 'SECONDARY COMBUSTION CHAMBER I-04001 + DEASHING C-04001 – F-04001', revisions: ['P&ID B14.10980-ENG-PRO-PD-0004 rev.01'], level: 2, parent: 'HOME',
  units: ['I-04001', 'F-04001', 'C-04001', 'B-04001', 'F-06001'],
  build(app) {
    const { outer, stage } = makeStage(W, H);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
    const gems: Gem[] = [];
    const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
    const w = app.cat, k = w.k, p = w.plant;
    svg.append(
      area(20, 40, 440, 600, 'INLET: ROTARY KILN / BURNER / LANCE'),
      area(470, 40, 420, 720, 'I-04001 SECONDARY COMBUSTION CHAMBER'),
      area(900, 40, 680, 380, 'SCC OUTLET – TEMPERATURE / PRESSURE (2oo3)'),
      area(900, 430, 680, 330, 'F-04001 SCC COMBUSTION AIR FAN'),
      area(20, 650, 440, 240, 'EMERGENCY RELEASE XV-04001'),
      area(470, 770, 1110, 120, 'C-04001 SUBMERGED ASH CONVEYOR'),
    );
    // ── kamer ──
    const X0 = 580, X1 = 780;
    const zTop = s('rect', { x: X0, y: 110, width: X1 - X0, height: 320, class: 'k-cell' });
    const zBur = s('rect', { x: X0, y: 430, width: X1 - X0, height: 150, class: 'k-cell' });
    const zLow = s('rect', { x: X0, y: 580, width: X1 - X0, height: 150, class: 'k-cell' });
    svg.append(zTop, zBur, zLow,
      s('rect', { x: X0, y: 110, width: X1 - X0, height: 620, class: 'k-shell', style: 'fill:none' }),
      text(680, 270, 'I-04001', 'k-label', 'middle'), text(680, 290, 'effective zone (> 2 s)', 'glabel dim', 'middle'),
      text(680, 505, 'burner zone', 'glabel dim', 'middle'), text(680, 655, 'kiln zone', 'glabel dim', 'middle'),
      // uitlaat naar de ketel
      line([X1, 140, 900, 140, 900, 90, 1560, 90], 'flue', true), text(1555, 82, 'TO BOILER FLUE GAS (PID 0008)', 'glabel dim', 'end'),
      // noodschoorsteen
      s('rect', { x: 660, y: 64, width: 40, height: 46, class: 'vessel' }), text(706, 90, 'emergency stack', 'glabel dim'),
      // ingang kiln
      line([40, 650, X0, 650], 'flue', true), text(45, 642, 'FROM RK FLUE GAS (PID 0002)', 'glabel b'),
      // as naar de ontslakker
      line([680, 730, 680, 800], 'ash', true),
    );
    const sccFlame = s('path', { class: 'flame', d: '' });
    svg.append(sccFlame);
    // brander en lans (connectors naar de detailschermen)
    svg.append(line([40, 500, X0, 500], 'oil', true), text(45, 492, 'B-04001 SCC support burner (LFO + HCV, PID 0006)', 'glabel b'));
    svg.append(line([40, 460, X0, 460], 'liq', true), text(45, 452, 'L-04001 SCC LCV lance (PID 0003)', 'glabel b'));
    svg.append(connector(app, 300, 510, 130, 'SCC BURNER ►', 'SCCBURNER'), connector(app, 300, 420, 140, 'SCC LANCES ►', 'SCCLANCES'), connector(app, 300, 660, 140, '◄ ROTARY KILN', 'KILN'));
    add(seqGem(app, 40, 540, 250, 'scc'));
    svg.append(connector(app, 300, 545, 140, 'BMS SCC ►', 'BMS2'), connector(app, 1300, 46, 140, 'ANALYSIS ►', 'ANALYSIS'), connector(app, 1450, 46, 130, 'BOILER ►', 'BOILER'));
    add(pidGem(app, 'FICA-03005', 40, 360));
    // ── kiln-uitlaat (onderste zone) ──
    add(aiGem(app, 'TIA-04002A', 800, 590)); add(aiGem(app, 'TIA-04002B', 800, 628)); add(aiGem(app, 'TIA-04002C', 800, 666));
    add(pidGem(app, 'TICS-04002', 40, 260));
    svg.append(sig([800, 625, 790, 625]), text(40, 250, '→ SIC-02002 (PID 0002) / TCV-05001 (PID 0005)', 'glabel dim'));
    // ── SCC uitlaat ──
    add(aiGem(app, 'TI-04001A', 920, 130)); add(aiGem(app, 'TI-04001B', 920, 168)); add(aiGem(app, 'TI-04001C', 920, 206));
    add(pidGem(app, 'TICAS-04001', 1070, 150));
    svg.append(sig([1038, 147, 1050, 147, 1050, 185, 1070, 185]), sig([1038, 223, 1050, 223, 1050, 185]), text(1230, 180, '→ B-04001 TCV-06001 / SIC-06001 (PID 0006)', 'glabel dim'));
    add(aiGem(app, 'TI-04001', 920, 260));
    add(aiGem(app, 'PI-04001A', 920, 300)); add(aiGem(app, 'PI-04001B', 920, 338)); add(aiGem(app, 'PI-04001C', 920, 376));
    add(aiGem(app, 'PICA-04001', 1070, 336));
    add(aiGem(app, 'AIAS-08004', 1300, 260));
    svg.append(text(1300, 252, 'O2 boiler outlet (PID 0008, SIS)', 'glabel dim'));
    const resid = valueBox(1260, 320, 300, 'Residence > 850 °C', () => `${fmt(k.scc.residence, 1)} s · ${fmt(k.scc.T, 0)} °C`, { alarm: () => k.scc.T < 850 || k.scc.residence < 2 });
    stage.append(resid.el); gems.push(resid);
    // ── F-04001 ──
    const yF = 560;
    svg.append(line([1560, yF, X1, yF, X1, 470], 'air', true), text(1555, yF - 8, 'atmosphere', 'glabel dim', 'end'));
    svg.append(line([X1 + 2, 455, X1 + 22, 455], 'air', true), line([X1 + 2, 485, X1 + 22, 485], 'air', true), text(X1 + 6, 446, 'nozzles V-04302/03', 'glabel dim'));
    add(lineMachineGem(app, 'M-04001', 1465, yF, 'fan', 'left', { label: 'below' }));
    add(pidGem(app, 'SIC-04001', 1210, 470));
    add(pidGem(app, 'AIC-04001', 1380, 470));
    svg.append(text(1210, 455, 'SY-04001 = max(AIC-04001, TIC-04001, 30 %) → SIC-04001', 'glabel dim'));
    add(controlValveGem(app, 'TIC-04001', 1000, 470, { label: 'TCV-04001', pos: () => 100 * k.oScaNz.pos, fail: 'FO' }));
    add(aiGem(app, 'TZI-04001', 1000, 580));
    add(pidGem(app, 'TIC-04001', 1040, 640));
    add(aiGem(app, 'PICA-04002', 1300, 650));
    const scaF = valueBox(1210, 580, 235, 'SCC combustion air (FT, model)', () => `${fmt(k.kpi.scaNm3h, 0)} Nm³/h`);
    stage.append(scaF.el); gems.push(scaF);
    // ── noodschoorsteen ──
    add(valveGem(app, 'XV-04001', 40, 690));
    add(zs('ZSO-04001', 150, 690, () => k.xvRelease.pos > 0.97, 'emergency release open', true));
    add(zs('ZSC-04001', 150, 704, () => k.xvRelease.pos < 0.03, 'emergency release closed'));
    const rel = valueBox(40, 770, 400, 'UC-04001 emergency release logic', () => (w.sccu.release.latched ? `OPEN – ${w.sccu.release.cause ?? ''}` : 'closed · armed'), { alarm: () => w.sccu.release.latched });
    stage.append(rel.el); gems.push(rel);
    stage.append(h('div', { class: 'fa-cmds', style: 'left:240px;top:690px' },
      confirmButton('HS-04001 TEST', 'HS-04001 test emergency button (note 1): opens XV-04001. Both burners trip and feeding stops. Click twice to confirm.', () => {
        w.sccu.release.test = true;
        toast('HS-04001 test: XV-04001 opening – burners trip', 'info');
        setTimeout(() => { w.sccu.release.test = false; }, 3000);
      }, { question: 'Test emergency release XV-04001? Both burners trip and feeding stops' }),
      h('button', { class: 'ots-btn', title: 'Reset UC-04001 and close XV-04001 (cause must be cleared)', onclick: () => {
        if (w.esd.s.some(Boolean) || w.esd.hs100) { toast('Emergency stop still active', 'error'); return; }
        w.sccu.release.latched = false;
        w.sccu.release.cause = null;
        toast('UC-04001 reset – XV-04001 closing', 'info');
      } }, 'RESET / CLOSE')));
    // ── C-04001 ontslakker ──
    const yW = 820;
    const water = s('rect', { x: 540, y: yW, width: 0, height: 0, class: 'lvl-fill' });
    svg.append(
      s('polygon', { points: '500,800 900,800 950,880 500,880', class: 'vessel' }), water,
      line([520, 870, 880, 870, 940, 810], 'conveyorl'),
      text(560, 812, 'C-04001', 'glabel b'),
      line([1580, 880, 960, 880, 960, 850], 'water', true), text(1300, 784, 'industrial water make-up (PID 0018) via XV-04002', 'glabel dim'),
      line([940, 806, 1000, 790], 'ash', true), text(1005, 795, 'ash container', 'glabel dim'),
    );
    add(motorGem(app, 'M-04002', 1000, 800, 'motor'));
    add(pidGem(app, 'SIC-04002', 1110, 805));
    add(aiGem(app, 'SIAS-04001', 1270, 790)); add(aiGem(app, 'LIAS-04001', 1270, 828));
    add(aiGem(app, 'LSH-04002', 1400, 790)); add(aiGem(app, 'LSL-04001', 1400, 828));
    add(valveGem(app, 'XV-04002', 1505, 795));
    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        zTop.setAttribute('style', `fill:${heat(k.scc.T)}`);
        zBur.setAttribute('style', `fill:${heat(k.dc2.T)}`);
        zLow.setAttribute('style', `fill:${heat(k.dc1.T)}`);
        const b = w.scc.skid.burner, kk = Math.max(0.25, Math.min(1, b.firingKW / 6000)), L = 30 + 120 * kk, Wf = 8 + 14 * kk, yb = 500;
        sccFlame.setAttribute('d', b.mainFlame ? `M${X0},${yb - Wf} Q${X0 + L * 0.5},${yb - Wf * 1.3} ${X0 + L},${yb} Q${X0 + L * 0.5},${yb + Wf * 1.3} ${X0},${yb + Wf} Z`
          : b.pilotFlame ? `M${X0},${yb - 4} Q${X0 + 12},${yb - 5} ${X0 + 24},${yb} Q${X0 + 12},${yb + 5} ${X0},${yb + 4} Z` : '');
        const lv = Math.max(0, Math.min(1, k.wac.level / 100));
        water.setAttribute('y', String(880 - 70 * lv)); water.setAttribute('height', String(70 * lv)); water.setAttribute('width', '400');
        void p;
      },
    };
  },
};

// ======================================================================================= BRANDERS (P&ID 0005 / 0006)
function burnerDisplay(which: 'rk' | 'scc'): DisplayDef {
  const n = which === 'rk' ? '05' : '06';
  const burner = which === 'rk' ? 'B-02001' : 'B-04001';
  const lance = which === 'rk' ? 'L-02003' : 'L-04002';
  const fanTag = `F-${n}001`;
  const airTag = which === 'rk' ? 'FICAS-05004' : 'FICAS-06008';
  const tempPid = which === 'rk' ? 'TICS-04002' : 'TICAS-04001';
  const p7 = which === 'rk' ? 'PIAS-05007' : 'PIA-06007';
  return {
    id: which === 'rk' ? 'RKBURNER' : 'SCCBURNER', nav: which === 'rk' ? 'RK burner' : 'SCC burner',
    title: `${which === 'rk' ? 'RK' : 'SCC'} BURNER ${burner} – HCV LANCE ${lance} – LFO SKID ${which === 'rk' ? 1 : 2} – ${fanTag}`,
    revisions: [`P&ID B14.10980-ENG-PRO-PD-000${which === 'rk' ? 5 : 6} rev.02`], level: 3, parent: which === 'rk' ? 'KILN' : 'SCC',
    units: [burner, fanTag, lance],
    build(app) {
      const { outer, stage } = makeStage(W, H);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
      const gems: Gem[] = [];
      const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
      const w = app.cat, k = w.k;
      const bu: BurnerUnit = w[which];
      const sk = bu.skid;
      const lines = w.lances.filter((u) => u.line.lance === lance);
      svg.append(
        area(20, 40, 1180, 330, `${lance} ${which === 'rk' ? 'RK' : 'SCC'} HCV WASTE LANCE (HCV liquid / HCV liquid halogen)  –  cascade SP from ${tempPid}`),
        area(20, 380, 1180, 510, `SKID ${which === 'rk' ? 1 : 2} – FUEL SKID ${which === 'rk' ? 'KILN' : 'SCC'} SUPPORT BURNER (LFO)`),
        area(1210, 40, 370, 330, `${fanTag} ${which === 'rk' ? 'RK' : 'SCC'} BURNER COMBUSTION AIR FAN`),
        area(1210, 380, 370, 510, `${burner} ${which === 'rk' ? 'RK' : 'SCC'} SUPPORT BURNER`),
      );
      // ── HCV-lijnen ──
      const xB = 1240; // windkast
      lanceRow(app, svg, stage, add, lines[0], 40, 140, xB, { from: `HCV LIQUID (${which === 'rk' ? 'TIALOC / CLIENT' : 'PID 0005'})`, emX: 1000, atomRow: false });
      lanceRow(app, svg, stage, add, lines[1], 40, 260, xB, { from: `HCV LIQUID HALOGEN (${which === 'rk' ? 'TIALOC / CLIENT' : 'PID 0005'})`, emX: 1000, atomRow: false });
      const a = lines[0].line.atom!;
      const ya = 345;
      svg.append(line([40, ya, xB, ya], 'air', true), text(40, ya - 8, `Atomizing air ${lance} – PCV-${n}004 local (compressed air PID 0003)`, 'glabel dim'));
      add(lineValveGem(app, a.xv, 900, ya, false));
      limitLamps(add, a.xv, 940, ya - 30, () => lines[0].line.lanceObj.atomXvPos);
      add(aiGem(app, a.fic, 640, ya - 22));
      if (a.pias) add(aiGem(app, a.pias, 480, ya - 22));
      // ── skid ──
      const yIn = 455;
      svg.append(line([40, yIn, 1000, yIn], 'air', true), text(40, yIn - 8, 'COMPRESSED AIR (PID 0003)', 'glabel b'));
      add(lineValveGem(app, `XV-${n}010`, 230, yIn, false));
      limitLamps(add, `XV-${n}010`, 202, yIn + 26, () => sk.airSup.vsp);
      // reinigingslucht
      const yC = 530;
      svg.append(line([300, yIn, 300, yC, xB, yC], 'air', true), text(310, yC - 8, `CLEANING AIR – PCV-${n}001 local`, 'glabel dim'));
      add(lineValveGem(app, `XV-${n}011`, 420, yC, false));
      limitLamps(add, `XV-${n}011`, 392, yC + 26, () => sk.cleanXv.vsp);
      add(pidGem(app, `FICAS-${n}005`, 500, yC - 74));
      add(lineControlValveGem(app, `FICAS-${n}005`, 700, yC, false, `FCV-${n}004`, () => 100 * sk.cleanFcv.vsp));
      // waakvlamlucht
      const yP = 615;
      svg.append(line([300, yC, 300, yP, xB, yP], 'air', true), text(310, yP - 8, `PILOT COMBUSTION AIR – PCV-${n}002 local`, 'glabel dim'));
      add(lineValveGem(app, `XV-${n}012`, 420, yP, false));
      limitLamps(add, `XV-${n}012`, 392, yP + 26, () => sk.pilotAirXv.vsp);
      add(pidGem(app, `FICAS-${n}006`, 500, yP - 74));
      add(lineControlValveGem(app, `FICAS-${n}006`, 700, yP, false, `FCV-${n}005`, () => 100 * sk.pilotAirFcv.vsp));
      // LFO
      const yO = 800, yPi = 690;
      svg.append(line([40, yO, xB, yO], 'oil', true), text(40, yO - 8, 'FROM LIGHT FUEL OIL DISTRIBUTION (PID 0018)', 'glabel b'), text(40, yO + 18, `PCV-${n}003 local · LFO`, 'glabel dim'));
      add(aiGem(app, `FIA-${n}003`, 150, yO - 64));
      add(aiGem(app, `PIAS-${n}005`, 300, yO - 64));
      add(lineValveGem(app, `XV-${n}007`, 430, yO, false));
      limitLamps(add, `XV-${n}007`, 402, yO + 26, () => sk.xvA.vsp);
      add(aiGem(app, `PIAS-${n}006`, 520, yO + 50));
      add(lineValveGem(app, `XV-${n}008`, 640, yO, false));
      limitLamps(add, `XV-${n}008`, 612, yO + 26, () => sk.xvB.vsp);
      add(aiGem(app, p7, 680, yO - 64));
      add(lineControlValveGem(app, tempPid, 900, yO, false, `TCV-${n}001`, () => 100 * sk.tcv.vsp));
      add(aiGem(app, `ZI-${n}001`, 950, yO + 30));
      svg.append(text(860, yO - 34, `← ${tempPid}`, 'glabel dim'));
      // waakvlamolie
      svg.append(line([520, yO, 520, yPi, xB, yPi], 'oil', true), text(530, yPi - 8, 'PILOT LFO', 'glabel dim'));
      add(lineValveGem(app, `XV-${n}005`, 640, yPi, false));
      limitLamps(add, `XV-${n}005`, 612, yPi + 26, () => sk.pilotA.vsp);
      add(lineValveGem(app, `XV-${n}006`, 760, yPi, false));
      limitLamps(add, `XV-${n}006`, 732, yPi + 26, () => sk.pilotB.vsp);
      add(lineValveGem(app, `BZY-${n}001`, 900, yPi - 40, true));
      // ── brander ──
      svg.append(s('rect', { x: xB, y: 400, width: 60, height: 470, class: 'windbox' }), text(xB + 30, 885, burner, 'glabel b', 'middle'),
        s('rect', { x: xB + 60, y: 560, width: 30, height: 150, class: 'vessel' }));
      const fl = s('path', { class: 'flame', d: '' });
      svg.append(fl);
      add(aiGem(app, `BI-${n}001`, 1440, 420)); add(aiGem(app, `BA-${n}001`, 1440, 460));
      add(seqGem(app, 1310, 760, 260, which));
      svg.append(connector(app, 1310, 830, 120, 'BMS ►', which === 'rk' ? 'BMS' : 'BMS2'), connector(app, 1440, 830, 130, which === 'rk' ? '◄ ROTARY KILN' : '◄ SCC', which === 'rk' ? 'KILN' : 'SCC'),
        connector(app, 1310, 400, 120, 'LANCES ►', which === 'rk' ? 'RKLANCES' : 'SCCLANCES'));
      // ── ventilator ──
      const yAir = 330;
      svg.append(line([1570, 110, 1570, yAir, xB + 30, yAir, xB + 30, 400], 'air', true), text(1565, 100, 'atmosphere', 'glabel dim', 'end'));
      add(lineMachineGem(app, `M-${n}001`, 1570, 240, 'fan', 'down', { label: 'above' }));
      add(pidGem(app, `SIC-${n}001`, 1225, 60));
      add(pidGem(app, `PICAS-${n}009`, 1225, 128));
      add(pidGem(app, airTag, 1225, 196));
      add(aiGem(app, `PIAS-${n}008`, 1400, 160)); add(aiGem(app, `TIAS-${n}001`, 1400, 200));
      add(controlValveGem(app, airTag, 1400, yAir - 26, { label: `FCV-${n}003`, pos: () => 100 * (which === 'rk' ? k.oKbuReg.pos : k.oSbuReg.pos), fail: 'FO' }));
      const firing = valueBox(1310, 500, 260, 'Firing', () => `${fmt(sk.firingKW / 1000, 2)} MW · ${fmt(sk.oilKgh, 0)} kg/h`, { alarm: () => sk.burner.phi > 1.1 && sk.burner.mainFlame });
      stage.append(firing.el); gems.push(firing);
      stage.prepend(svg);
      stage.append(title(this.title, W));
      return {
        el: outer, gems,
        update: () => {
          const b = sk.burner, kk = Math.max(0.25, Math.min(1, b.firingKW / 6000)), L = 40 + 180 * kk, Wf = 10 + 18 * kk, yb = 635, x = xB + 90, wob = Math.sin(Date.now() / 90) * 3;
          fl.setAttribute('d', b.mainFlame ? `M${x},${yb - Wf} Q${x + L * 0.5},${yb - Wf * 1.3} ${x + L},${yb + wob} Q${x + L * 0.5},${yb + Wf * 1.3} ${x},${yb + Wf} Z`
            : b.pilotFlame ? `M${x},${yb - 5} Q${x + 15},${yb - 6} ${x + 30},${yb} Q${x + 15},${yb + 6} ${x},${yb + 5} Z` : '');
        },
      };
    },
  };
}
export const rkBurnerDisplay = burnerDisplay('rk');
export const sccBurnerDisplay = burnerDisplay('scc');
void panel;
