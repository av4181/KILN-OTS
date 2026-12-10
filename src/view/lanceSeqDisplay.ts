/**
 * L4-sequentiedisplay per vloeistoflans (één per lijn: EM-03001 … EM-06002), in de stijl van de Europem-sequentiediagrammen
 * (FD 2181-439-CL-02.7 SCR/SNCR): stappenketen met transitievoorwaarden C1 … C9 / C99, commando's, startvoorwaarden,
 * stopvoorwaarden en vergrendelingen (geforceerde stop), plus de lijn zelf onderaan.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { h, makeStage, s, toast } from './dom';
import { aiGem, lineControlValveGem, lineValveGem, pidGem, type Gem } from './gems';
import { area, fmtT, lamp, line, text, title } from './draw';
import { LANCE_STEP_NAMES, type LanceSequence } from '../model/control/lanceSequence';
import type { LanceUnit } from '../controller/lanceUnit';

const W = 1600, H = 900;

/** wat elke stap doet (tooltip en infopaneel) */
const STEP_INFO: Record<number, string> = {
  0: 'Initialisatie: blokkleppen dicht, debietregelaar volgt 0 %, STOP gereset. Klaar zodra de startvoorwaarden OK zijn.',
  1: 'Startvoorwaarden OK – wacht op START (operator).',
  2: 'Vernevelingslucht openen (en de vernevelingsregelaar vrijgeven). Zonder verneveling geen vloeistof: slechte verbranding, druppels op de bekleding.',
  3: 'Dubbele blokklep openen. Doorgaan zodra beide kleppen open terugmelden en de aanvoerdruk er is.',
  4: 'In dienst: de debietregelaar FICA is vrij (CAS vanuit de temperatuurregeling of AUTO met operator-SP).',
  5: 'Stop: debietregelaar naar 0 %, wachten tot het debiet < 3 % is.',
  6: 'Blokkleppen sluiten (terugmelding ZSC).',
  7: 'Lans doorblazen met vernevelingslucht (30 s): geen vloeistof in de lans laten staan (verkoken, verstoppen).',
  8: 'Vernevelingslucht dicht, tenzij de andere lijn van dezelfde lans ze nog gebruikt. Terug naar 0.',
};

export function makeLanceSeqDisplay(lineId: string, parent: string): DisplayDef {
  return {
    id: `LS-${lineId}`, nav: `${lineId} seq`, title: `LANCE SEQUENCE ${lineId}`, revisions: ['FD 2181-439-CL-02.7 (pattern)'], level: 4, parent,
    units: [lineId.replace(/[AB]$/, '')],
    build(app) {
      const { outer, stage } = makeStage(W, H);
      const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
      const gems: Gem[] = [];
      const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
      const u = app.cat.lances.find((x: LanceUnit) => x.line.id === lineId)!;
      const L = u.line, t = L.tags, l = L.lanceObj;
      const seq = u.em as LanceSequence;
      svg.append(
        area(20, 40, 520, 850, `${L.em} STEP CHAIN`),
        area(555, 40, 330, 300, 'COMMANDS'),
        area(900, 40, 680, 300, 'START CONDITIONS (C1)'),
        area(555, 355, 520, 230, 'STOP CONDITIONS → step 5 (with lance purge)'),
        area(1090, 355, 490, 230, 'FORCED STOP / INTERLOCKS → step 0'),
        area(555, 600, 1025, 290, `${L.lance} ${L.name.toUpperCase()} – P&ID ${L.pid}`),
      );
      // ── stappenketen ────────────────────────────────────────────────────────────────────────────────────────────────
      const bw = 300, bh = 40, x = 40, y0 = 66, dy = 88;
      const boxes = new Map<number, { g: SVGElement; tm: SVGElement }>();
      const tr = new Map<string, SVGElement>();
      const info = h('div', { class: 'sb-info', style: 'left:360px;top:70px;width:165px' }, 'Klik op een stap voor uitleg.');
      const order = [0, 1, 2, 3, 4, 5, 6, 7, 8];
      const yOf = (n: number): number => y0 + n * dy;
      for (const n of order) {
        const y = yOf(n);
        const tm = text(x + bw - 8, y + 33, '', 'sb-time', 'end');
        const g = s('g', { class: 'sb' }, s('rect', { x, y, width: bw, height: bh, rx: 3 }), text(x + 8, y + 17, `Step ${n}`, 'sb-n'), text(x + 8, y + 33, LANCE_STEP_NAMES[n], 'sb-name'), tm, s('title', {}, STEP_INFO[n]));
        g.addEventListener('click', () => { info.textContent = `Step ${n} ${LANCE_STEP_NAMES[n]} – ${STEP_INFO[n]}`; });
        svg.append(g);
        boxes.set(n, { g, tm });
      }
      // transities (balkje + id + tekst) tussen opeenvolgende stappen
      const trans = seq.transitions;
      const trY = (from: number): number => yOf(from) + bh + (dy - bh) / 2;
      for (const c of trans) {
        if (c.id === 'C99' || c.id === 'C9') continue;
        const y = trY(c.from);
        svg.append(line([x + bw / 2, yOf(c.from) + bh, x + bw / 2, yOf(c.to)], 'chain', true));
        const bar = s('rect', { x: x + bw / 2 - 16, y: y - 3, width: 32, height: 6, class: 'tr-bar' });
        svg.append(bar, text(x + bw / 2 + 22, y + 4, c.id, 'chain-l'));
        tr.set(c.id, bar);
      }
      // C9 (8 → 0) en C99 (1 → 0)
      const yb = yOf(8) + bh;
      svg.append(line([x + bw / 2, yb, x + bw / 2, yb + 18, x - 12, yb + 18, x - 12, y0 + bh / 2, x, y0 + bh / 2], 'chain', true), text(x - 8, yb + 32, 'C9 → step 0', 'chain-l'));
      svg.append(line([x + bw, yOf(1) + bh / 2, x + bw + 10, yOf(1) + bh / 2, x + bw + 10, y0 + bh / 2, x + bw, y0 + bh / 2], 'chain stop', true), text(x + bw + 12, yOf(1) - 4, 'C99', 'chain-l'));
      // PURGE: 0 → 7
      svg.append(text(x + bw + 12, yOf(7) + 24, 'PURGE (from 0)', 'chain-l'));
      stage.append(info);
      // transitielegenda
      const legend = h('div', { class: 'lamps', style: 'left:360px;top:200px;width:170px;font-size:10px' });
      const trLamps = trans.map((c) => { const lp = lamp(`${c.id}: ${c.text}`); legend.append(lp.el); return lp; });
      stage.append(legend);

      // ── commando's ──────────────────────────────────────────────────────────────────────────────────────────────────
      const res = (r: { ok: boolean; reason?: string }) => { if (!r.ok) toast(r.reason ?? 'Rejected', 'error'); };
      const cmd = (label: string, cls: string, c: string, tip: string) => h('button', { class: `bms-btn ${cls}`, title: tip, onclick: () => res(seq.run(c)) }, label);
      const stepTxt = h('div', { class: 'bms-step' });
      const stTxt = h('div', { class: 'dvp-line' });
      const purgeTxt = h('div', { class: 'dvp-line' });
      const rejTxt = h('div', { class: 'dvp-line bad' });
      stage.append(h('div', { class: 'bms-cmd', style: 'left:570px;top:66px;width:300px' },
        stepTxt, stTxt, purgeTxt, rejTxt,
        h('div', { class: 'bms-btns' },
          cmd('START', 'start', 'START', 'Start the lance (from step 0/1, start conditions OK)'),
          cmd('STOP', 'stop', 'STOP', 'Normal stop: flow to zero, block valves closed, lance purged with atomising air'),
          cmd('PURGE', 'reset', 'PURGE', 'Purge the lance with atomising air (after a forced stop)'),
          cmd('FORCED STOP', 'mft', 'FORCED_STOP', 'Forced stop: block valves closed immediately, lance not purged'))));

      // ── voorwaarden ─────────────────────────────────────────────────────────────────────────────────────────────────
      const startL = seq.io.startConds().map((c) => lamp(c.text));
      stage.append(h('div', { class: 'lamps', style: 'left:915px;top:64px;width:650px' }, ...startL.map((x) => x.el)));
      const stopL = seq.io.stopConds.map((c) => lamp(c.text));
      stage.append(h('div', { class: 'lamps', style: 'left:570px;top:380px;width:490px' }, lamp('Operator STOP').el, ...stopL.map((x) => x.el)));
      const tripL = seq.io.tripConds.map((c) => lamp(c.text));
      const foTxt = h('div', { class: 'fo-txt' });
      stage.append(h('div', { class: 'lamps', style: 'left:1105px;top:380px;width:460px' }, ...tripL.map((x) => x.el), foTxt));

      // ── lijn ────────────────────────────────────────────────────────────────────────────────────────────────────────
      const y = 700, x0 = 575, xe = 1440;
      svg.append(line([x0, y, xe, y], 'liq', true), text(x0, y + 22, 'LIQUID WASTE (TIALOC / CLIENT)', 'glabel b'), text(xe + 6, y + 4, `→ ${L.lance}`, 'glabel b'));
      add(aiGem(app, t.piaSup, x0 + 40, y - 60));
      add(lineValveGem(app, t.xvA, x0 + 200, y, false));
      add(lineValveGem(app, t.xvB, x0 + 300, y, false));
      add(pidGem(app, t.fica, x0 + 360, y - 78));
      add(lineControlValveGem(app, t.fica, x0 + 560, y, false, t.fcv, () => 100 * l.fvPos));
      add(aiGem(app, t.piaLance, x0 + 640, y - 60));
      const a = L.atom;
      if (a) {
        const ya = y + 110;
        svg.append(line([x0, ya, xe - 20, ya, xe - 20, y + 6], 'air', true), text(x0, ya - 8, a.shared ? `Atomising air (shared with ${a.shared.id})` : 'Atomising air (PCV 3 barg)', 'glabel dim'));
        add(lineValveGem(app, a.shared?.atom?.xv ?? a.xv, x0 + 200, ya, false));
        const ft = a.shared?.atom?.fic ?? a.fic;
        if (app.plant.mod(ft)?.kind === 'PID') add(pidGem(app, ft, x0 + 360, ya - 74));
        else add(aiGem(app, ft, x0 + 360, ya - 58));
        if (a.fcv) add(lineControlValveGem(app, a.fic, x0 + 560, ya, false, a.fcv, () => 100 * l.atomFvPos));
        if (a.pias) add(aiGem(app, a.pias, x0 + 640, ya - 58));
      } else svg.append(text(x0, y + 60, 'No atomising air on this lance (pasty waste): no lance purge.', 'glabel dim'));

      stage.prepend(svg);
      stage.append(title(this.title + ` – ${L.name} (${L.lance})`, W));
      return {
        el: outer, gems,
        update: () => {
          const cur = seq.step, failed = seq.state === 'Failed';
          for (const [n, b] of boxes) {
            const act = n === cur;
            b.g.setAttribute('class', 'sb' + (act ? (failed && cur === 0 ? ' mft' : ' act') : n < cur ? ' done' : ''));
            b.tm.textContent = act ? fmtT(seq.stepTime) : '';
          }
          const tl = seq.transitions;
          tl.forEach((c, i) => {
            trLamps[i]?.set(c.ok ? 'ok' : 'off');
            tr.get(c.id)?.setAttribute('class', 'tr-bar' + (c.ok ? ' ok' : ''));
          });
          stepTxt.textContent = `Step ${cur}  ${seq.stepName}`;
          stepTxt.className = 'bms-step' + (failed ? ' mft' : cur === 4 ? ' run' : '');
          stTxt.textContent = `Command ${seq.target} · ${seq.state} · ${fmtT(seq.stepTime)} · ${l.kgh.toFixed(0)} kg/h`;
          purgeTxt.textContent = seq.purged ? 'Lance purged' : 'Lance NOT purged – run PURGE before a long stop';
          purgeTxt.className = 'dvp-line' + (seq.purged ? ' ok' : ' bad');
          rejTxt.textContent = seq.lastReject ? `Rejected: ${seq.lastReject}` : '';
          seq.io.startConds().forEach((c, i) => startL[i]?.set(c.ok ? 'ok' : 'bad'));
          seq.io.stopConds.forEach((c, i) => stopL[i]?.set(c.active() ? 'bad' : 'ok'));
          seq.io.tripConds.forEach((c, i) => {
            const fo = failed && seq.firstOut === c.text;
            const live = cur >= 2 && cur <= 6;
            tripL[i]?.set(fo ? 'fo' : c.active() ? (live || c.id === 'ESD' ? 'bad' : 'off') : 'ok', fo ? 'FIRST-OUT' : c.active() && !live && c.id !== 'ESD' ? '(not armed)' : '');
          });
          foTxt.textContent = failed ? `Forced stop: ${seq.firstOut ?? ''}` : 'No forced stop';
          foTxt.classList.toggle('bad', failed);
        },
      };
    },
  };
}

/** alle lansreeksen met hun L3-ouder */
export const LANCE_SEQ_DISPLAYS: DisplayDef[] = [
  makeLanceSeqDisplay('L-02001', 'RKLANCES'),
  makeLanceSeqDisplay('L-02002', 'RKLANCES'),
  makeLanceSeqDisplay('L-02003A', 'RKBURNER'),
  makeLanceSeqDisplay('L-02003B', 'RKBURNER'),
  makeLanceSeqDisplay('L-04001', 'SCCLANCES'),
  makeLanceSeqDisplay('L-04002A', 'SCCBURNER'),
  makeLanceSeqDisplay('L-04002B', 'SCCBURNER'),
];
