/**
 * Procesdisplays rotary kiln Struga (DeltaV Live-stijl), opgebouwd volgens de P&ID's:
 *   FEED – P&ID B14.10980-ENG-PRO-PD-0001 "Solid waste feeding": bakkenliften, vatenlader, apron feeder, voedingschute,
 *          pusher, kiln-luik en hydraulische groep.
 *   KILN – P&ID B14.10980-ENG-PRO-PD-0002 "Rotary kiln": kiln H-02001, steunbrander B-02001, F-02001 primaire lucht,
 *          F-02002 afdichtingslucht, kilnaandrijving; links naar de SCC (PID 0004), lansen (0003) en branders (0005/0006).
 * Alleen DCS/SPLC-signalen (vierkante bubbels) staan op het scherm; lokale meters (PI/TI in een cirkel) niet.
 * Eindschakelaars staan als terugmeldlampje (groen = actief) bij hun apparaat.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import { fmt, h, makeStage, s, toast } from './dom';
import { aiGem, controlValveGem, emGem, lineMachineGem, motorGem, pidGem, valveGem, type Gem } from './gems';
import { area, connector, heat, line, panel, pts, sig, text, title, valueBox } from './draw';

const W = 1600, H = 900;

/** gem voor een brandersequentie (SEQ-02001 kiln / SEQ-04001 SCC): staptekst, kleur volgens toestand; klik opent het BMS-display */
export function seqGem(app: App, x: number, y: number, w = 260, which: 'rk' | 'scc' = 'rk'): Gem {
  const seq = app.cat[which].seq;
  const target = which === 'rk' ? 'BMS' : 'BMS2';
  const st = h('div', { class: 'seq-st' });
  const fo = h('div', { class: 'seq-fo' });
  const el = h('div', { class: 'gem gem-seq', style: `left:${x}px;top:${y}px;width:${w}px`, title: `${seq.tag} burner sequence – click: BMS display` },
    h('div', { class: 'bhead' }, h('span', { class: 'btag' }, seq.tag), h('span', { class: 'bmode' }, 'BMS')), st, fo);
  el.addEventListener('click', () => app.showDisplay(target));
  return {
    el,
    refresh: () => {
      st.textContent = `${String(seq.step).padStart(3, '0')}  ${seq.stepName}`;
      fo.textContent = seq.tripped ? `First-out: ${seq.firstOut ?? ''}` : seq.vpsResult === 'RUNNING' ? `Valve proving fase ${seq.vpsPhase}` : '';
      el.classList.toggle('mft', seq.tripped);
      el.classList.toggle('run', !seq.tripped && seq.step === 95);
      el.classList.toggle('busy', !seq.tripped && seq.step > 10 && seq.step !== 95);
      el.classList.toggle('hold', !!seq.hold);
      if (seq.hold) fo.textContent = `HOLD: ${seq.hold}`;
    },
  };
}

/** eindschakelaar (DCS-ingang): lampje + tag; `get` = schakelaar actief */
export function zs(tag: string, x: number, y: number, get: () => boolean, tip = '', alarm = false): Gem {
  const dot = h('span', { class: 'zs-dot' });
  const el = h('div', { class: 'zs', style: `left:${x}px;top:${y}px`, title: `${tag}${tip ? ` – ${tip}` : ''}` }, dot, h('span', { class: 'zs-t' }, tag));
  return { el, refresh: () => { const v = get(); dot.className = 'zs-dot' + (v ? (alarm ? ' alm' : ' on') : ''); } };
}

const fill = (x: number, y: number, w: number, ht: number, cls = 'lvl-fill'): SVGElement => s('rect', { x, y, width: w, height: ht, class: cls });
const setFill = (r: SVGElement, x: number, yBottom: number, w: number, ht: number, frac: number): void => {
  const f = Math.max(0, Math.min(1, frac));
  r.setAttribute('x', String(x)); r.setAttribute('width', String(w));
  r.setAttribute('y', String(yBottom - ht * f)); r.setAttribute('height', String(ht * f));
};

// ======================================================================================= FEED (P&ID 0001)
export const feedDisplay: DisplayDef = {
  id: 'FEED', nav: 'Feed', title: 'SOLID WASTE FEEDING – C-01001 / C-01002 / C-01003 / C-01004 / C-01005', revisions: ['P&ID B14.10980-ENG-PRO-PD-0001 rev.02'], level: 2, parent: 'HOME',
  units: ['C-01002', 'C-01005', 'C-01001', 'C-01003', 'C-01004', 'P-01001'],
  build(app) {
    const { outer, stage } = makeStage(W, H);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
    const gems: Gem[] = [];
    const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
    const w = app.cat, f = w.feed, p = w.plant;
    svg.append(
      area(20, 40, 300, 610, 'C-01001 DRUMS SIDE LOADING ELEVATOR'),
      area(330, 40, 640, 610, 'C-01002 APRON FEEDER – C-01005 FEEDING CHUTE'),
      area(980, 40, 320, 610, 'C-01003 / C-01004 BIN ELEVATORS (MEDICAL)'),
      area(20, 660, 520, 230, 'HYDRAULIC PACKAGE P-01001-A/B'),
      area(550, 660, 750, 230, 'FEEDING SEQUENCES'),
      area(1310, 40, 280, 850, 'FEED STATUS'),
    );

    // ── apron feeder: trechter + transporteur ──
    svg.append(
      text(512, 76, 'FROM BUNKER (crane, client)', 'glabel dim'), line([500, 62, 500, 82], 'waste', true),
      s('polygon', { points: pts([400, 84, 610, 84, 570, 148, 440, 148]), class: 'vessel' }),
      text(505, 120, 'C-01002', 'glabel b', 'middle'),
      s('rect', { x: 420, y: 152, width: 270, height: 26, rx: 13, class: 'conveyor' }),
      s('circle', { cx: 433, cy: 165, r: 9, class: 'roll' }), s('circle', { cx: 677, cy: 165, r: 9, class: 'roll' }),
      line([340, 100, 400, 100], 'water', true), text(340, 94, 'Industrial water', 'glabel dim'),
    );
    const hopperFill = fill(0, 0, 0, 0);
    svg.append(hopperFill);
    const apronBelt = s('line', { x1: 430, y1: 155, x2: 680, y2: 155, class: 'belt' });
    svg.append(apronBelt);
    add(valveGem(app, 'XV-01041', 335, 104));
    add(motorGem(app, 'M-01001', 345, 182, 'motor'));
    add(motorGem(app, 'M-01002', 450, 182, 'motor'));
    add(pidGem(app, 'SIC-01001', 360, 274));

    // ── chute ──
    const cx0 = 690, cx1 = 770, yTop = 180, yUf = 250, yLf = 360, yBot = 470;
    svg.append(
      s('rect', { x: cx0, y: yTop, width: cx1 - cx0, height: yBot - yTop, class: 'vessel' }),
      text(cx0 + 40, yTop + 14, 'C-01005', 'glabel b', 'middle'),
    );
    const topFill = fill(0, 0, 0, 0), midFill = fill(0, 0, 0, 0);
    svg.append(topFill, midFill);
    const flap = (y: number): SVGElement[] => [s('line', { class: 'flap', x1: cx0, y1: y, x2: cx0 + 38, y2: y }), s('line', { class: 'flap', x1: cx1, y1: y, x2: cx1 - 38, y2: y })];
    const uFlaps = flap(yUf), lFlaps = flap(yLf);
    svg.append(...uFlaps, ...lFlaps);
    add(valveGem(app, 'XV-01001', 585, yUf - 30));
    add(valveGem(app, 'XV-01005', 585, yLf - 30));
    add(zs('ZSO-01001', 600, yUf + 34, () => f.upper[0].atHi, 'upper flap cyl. 1 open')); add(zs('ZC-01002', 600, yUf + 48, () => f.upper[0].atLo, 'upper flap cyl. 1 closed'));
    add(zs('ZSO-01004', 778, yUf - 22, () => f.upper[1].atHi, 'upper flap cyl. 2 open')); add(zs('ZC-01003', 778, yUf - 8, () => f.upper[1].atLo, 'upper flap cyl. 2 closed'));
    add(zs('ZSO-01005', 600, yLf + 34, () => f.lower[0].atHi, 'lower flap cyl. 1 open')); add(zs('ZC-01006', 600, yLf + 48, () => f.lower[0].atLo, 'lower flap cyl. 1 closed'));
    add(zs('ZSO-01008', 778, yLf + 8, () => f.lower[1].atHi, 'lower flap cyl. 2 open')); add(zs('ZC-01007', 778, yLf + 22, () => f.lower[1].atLo, 'lower flap cyl. 2 closed'));
    add(aiGem(app, 'LIAS-01001', 855, 176));
    add(aiGem(app, 'WIAS-01001', 855, 214));
    add(aiGem(app, 'TIAS-01001A', 848, 256));
    add(aiGem(app, 'TIAS-01001B', 848, 294));
    add(aiGem(app, 'TIAS-01001', 848, 332));
    svg.append(sig([855, 193, 772, 193]), sig([855, 231, 772, 231]));
    // stoom
    svg.append(line([965, 430, 945, 430, 945, 412, cx1, 412], 'steam', true), text(962, 446, 'LP steam', 'glabel dim', 'end'),
      line([945, 430, 945, 615, 650, 615, 650, 542], 'steam', true));
    add(valveGem(app, 'XV-01042', 850, 384));
    add(valveGem(app, 'XV-01043', 690, 585));

    // ── pusher-sectie, ram en kiln-luik ──
    const px0 = 560, px1 = 905, py0 = 470, py1 = 540;
    svg.append(s('rect', { x: px0, y: py0, width: px1 - px0, height: py1 - py0, class: 'vessel' }), text(px0 + 6, py1 - 6, 'pusher section', 'glabel dim'));
    const zoneFill = fill(0, 0, 0, 0);
    svg.append(zoneFill);
    const ramPlate = s('rect', { x: px0, y: py0 + 4, width: 10, height: py1 - py0 - 8, class: 'ram' });
    const ramRod = s('line', { x1: 470, y1: (py0 + py1) / 2, x2: px0, y2: (py0 + py1) / 2, class: 'rod' });
    svg.append(s('rect', { x: 420, y: py0 + 18, width: 50, height: 34, class: 'cyl' }), ramRod, ramPlate);
    const hatchBlade = s('rect', { x: px1 - 6, y: py0, width: 10, height: py1 - py0, class: 'hatch' });
    svg.append(hatchBlade);
    add(valveGem(app, 'XY-01009', 400, 548));
    add(zs('ZSO-01009', 500, 552, () => f.ramRetracted, 'pusher retracted')); add(zs('ZC-01010', 500, 566, () => f.ramForward, 'pusher forward'));
    add(valveGem(app, 'XV-01011', 760, 548));
    add(zs('ZSO-01011', 858, 552, () => f.hatchOpen, 'kiln hatch open')); add(zs('ZC-01012', 858, 566, () => f.hatchClosed, 'kiln hatch closed'));
    stage.append((() => { const c = h('div'); return c; })());
    svg.append(connector(app, 910, py0 - 20, 110, 'KILN H-02001', 'KILN', true));

    // ── vatenlader C-01001 ──
    const ex0 = 130, ex1 = 210, eTop = 290, eBot = 600;
    svg.append(s('rect', { x: ex0, y: eTop, width: ex1 - ex0, height: eBot - eTop, class: 'shaft' }), text(170, eTop - 8, 'C-01001', 'glabel b', 'middle'));
    const platform = s('rect', { x: ex0 + 4, y: 0, width: ex1 - ex0 - 8, height: 6, class: 'platform' });
    const drum = s('rect', { x: ex0 + 18, y: 0, width: 44, height: 50, rx: 4, class: 'drum' });
    svg.append(platform, drum);
    svg.append(line([30, 620, ex0, 620], 'conveyorl', true), text(30, 640, 'FROM DRUMS WASTE', 'glabel dim'));
    const queueTxt = text(30, 608, '', 'glabel dim');
    svg.append(queueTxt);
    // vatenram boven + glijbaan naar de schuifdeur
    const dRamRod = s('line', { x1: 90, y1: eTop + 25, x2: ex0, y2: eTop + 25, class: 'rod' });
    svg.append(s('rect', { x: 40, y: eTop + 10, width: 50, height: 30, class: 'cyl' }), dRamRod,
      line([ex1, eTop + 30, 600, py0 - 8], 'waste', true));
    const door = s('rect', { x: 585, y: py0 - 6, width: 60, height: 8, class: 'hatch' });
    svg.append(door);
    add(motorGem(app, 'M-01003', 30, 500, 'motor'));
    add(valveGem(app, 'C-01001', 220, 470));
    add(valveGem(app, 'XY-01015', 30, 200));
    add(valveGem(app, 'XV-01013', 450, 350));
    add(aiGem(app, 'WIS-01002', 214, 560));
    add(zs('ZSO-01015', 130, 216, () => f.drumRamRetracted, 'drum ram retracted')); add(zs('ZC-01016', 130, 230, () => f.drumRamForward, 'drum ram forward'));
    add(zs('ZSO-01013', 470, 414, () => f.doorOpen, 'sliding door open')); add(zs('ZC-01014', 470, 428, () => f.doorClosed, 'sliding door closed'));
    add(zs('ZSH-01017', 220, 296, () => f.drumLiftTop, 'elevator top'));
    add(zs('ZSB-01018', 220, 312, () => f.drumPresent, 'drum on platform'));
    add(zs('ZSL-01020', 220, 540, () => f.drumLiftBottom, 'elevator bottom'));
    add(zs('ZSA-01019', 30, 580, () => f.drumAtConveyor, 'drum at conveyor'));
    add(zs('ZSA-01021', 220, 328, () => true, 'elevator safety OK'));

    // ── bakkenliften ──
    const binDraw = f.bins.map((b, i) => {
      const x0 = i === 0 ? 1000 : 1150, x1 = x0 + 60, tTop = 150, tBot = 560;
      const tag = i === 0 ? 'C-01003' : 'C-01004';
      svg.append(s('rect', { x: x0, y: tTop, width: x1 - x0, height: tBot - tTop, class: 'shaft' }), text(x0 + 30, tTop - 8, tag, 'glabel b', 'middle'));
      const bin = s('rect', { x: x0 + 8, y: 0, width: 44, height: 40, class: 'drum bin' });
      svg.append(bin);
      const q = text(x0 + 30, tBot + 40, '', 'glabel dim', 'middle');
      svg.append(q, text(x0 + 30, tBot + 26, 'FROM MEDICAL WASTE', 'glabel dim', 'middle'));
      return { b, bin, q, tTop, tBot, x0 };
    });
    svg.append(line([1000, 136, 640, 136, 600, 100], 'waste dashed', true), line([1150, 128, 1100, 128, 1100, 136], 'waste dashed'), text(820, 130, 'NO PIPE (tipping into C-01002)', 'glabel dim', 'middle'));
    const binTags = [
      { flap: 'XV-01023', fo: 'ZSO-01023', fc: 'ZC-01024', clamp: 'XY-01025', co: 'ZSO-01025', cc: 'ZC-01026', zsh: 'ZSH-01027', zsb: 'ZSB-01028', zsl: 'ZSL-01030', zsa: 'ZSA-01031', wi: 'WIA-01003' },
      { flap: 'XV-01032', fo: 'ZSO-01032', fc: 'ZC-01033', clamp: 'XY-01034', co: 'ZSO-01034', cc: 'ZC-01035', zsh: 'ZSH-01036', zsb: 'ZSB-01037', zsl: 'ZSL-01039', zsa: 'ZSA-01038', wi: 'WIA-01004' },
    ];
    binTags.forEach((t, i) => {
      const b = f.bins[i], gx = i === 0 ? 1062 : 1212;
      add(valveGem(app, t.flap, gx - (i === 0 ? 0 : 0), 160));
      add(zs(t.fo, gx, 222, () => b.flap.atHi, 'hopper flap open')); add(zs(t.fc, gx, 236, () => b.flap.atLo, 'hopper flap closed'));
      add(valveGem(app, t.clamp, gx, 262));
      add(zs(t.co, gx, 324, () => b.clamp.atLo, 'clamp released')); add(zs(t.cc, gx, 338, () => b.clamp.atHi, 'bin clamped'));
      add(valveGem(app, i === 0 ? 'C-01003' : 'C-01004', gx, 364));
      add(zs(t.zsh, gx, 426, () => b.lift.atHi, 'elevator top / tipped')); add(zs(t.zsl, gx, 440, () => b.lift.atLo, 'elevator bottom'));
      add(zs(t.zsb, gx, 454, () => b.binPresent, 'bin present')); add(zs(t.zsa, gx, 468, () => !b.safetyOk, 'elevator safety tripped', true));
      add(aiGem(app, t.wi, gx - 10, 490));
    });

    // ── hydrauliek ──
    svg.append(s('rect', { x: 40, y: 700, width: 120, height: 90, class: 'vessel' }), text(100, 750, 'oil tank', 'glabel dim', 'middle'),
      line([160, 720, 420, 720], 'oil'), line([160, 820, 420, 820], 'oil'), line([420, 720, 420, 860, 500, 860], 'oil', true), text(498, 852, 'to cylinders', 'glabel dim', 'end'));
    add(lineMachineGem(app, 'M-01001-A', 215, 720, 'pump', 'right', { label: 'above' }));
    add(lineMachineGem(app, 'M-01001-B', 215, 820, 'pump', 'right', { label: 'above' }));
    add(aiGem(app, 'PIA-01001', 290, 734));
    add(aiGem(app, 'TIAS-01003', 290, 772));
    svg.append(text(300, 830, 'P-01001-A / B hydraulic oil pumps', 'glabel dim'));

    // ── sequenties ──
    add(emGem(app, 'EM-01005', 565, 690));
    add(emGem(app, 'EM-01001', 565, 750));
    add(emGem(app, 'EM-01003', 565, 810));
    add(emGem(app, 'EM-01004', 765, 810));
    const autoBtn = h('button', { class: 'bms-btn start', onclick: () => { w.feedAuto.on = !w.feedAuto.on; w.feedAuto.timer = 1e6; { const why = w.feedAuto.on ? w.feedBlockReason() : null; if (why) toast(`AUTO ON – waiting: ${why}`, 'error'); } p.journal.add({ type: 'CHANGE', category: 'OPERATOR', area: p.ctx.area, node: p.ctx.node, unit: 'C-01005', module: 'EM-01005', moduleDesc: 'Feeding cycle auto', parameter: 'AUTO', state: w.feedAuto.on ? 'ON' : 'OFF', desc1: app.role }); } }, 'AUTO');
    const num = (get: () => number, set: (v: number) => void, min: number, max: number, step: number) => {
      const i = h('input', { type: 'number', class: 'fa-num', min, max, step, value: String(get()), onchange: () => { const v = Math.min(max, Math.max(min, Number(i.value))); set(v); i.value = String(v); } });
      return i;
    };
    const stepsBox = h('div', { class: 'em-steps' });
    const autoTxt = h('div', { class: 'dvp-line' });
    stage.append(panel(770, 676, 520, 0, 'EM-01005 FEEDING CYCLE – AUTOMATIC FEEDING',
      h('div', { class: 'fa-row' }, autoBtn,
        h('span', null, 'cycles/h'), num(() => w.feedAuto.perHour, (v) => (w.feedAuto.perHour = v), 1, 30, 1),
        h('span', null, 'batch WIAS-01001 [kg]'), num(() => w.feedAuto.batchKg, (v) => (w.feedAuto.batchKg = v), 20, 800, 10)),
      autoTxt, stepsBox));
    /** EM-commando met terugmelding: weigering of ontbrekende vrijgave als toast */
    const emRun = (tag: string, cmd: string, needsRelease = false) => () => {
      const why = needsRelease ? w.feedBlockReason() : null;
      if (why) { toast(`${tag} ${cmd} not started: ${why}`, 'error'); return; }
      const r = p.em(tag).run(cmd);
      if (!r.ok) toast(`${tag} ${cmd}: ${r.reason ?? 'rejected'}`, 'error');
    };
    stage.append(h('div', { class: 'fa-cmds', style: 'left:975px;top:858px' },
      h('button', { class: 'ots-btn', title: 'EM-01001 LOAD: one drum from the conveyor into the pusher section', onclick: emRun('EM-01001', 'LOAD') }, 'Load drum'),
      h('button', { class: 'ots-btn', title: 'EM-01003 TIP', onclick: emRun('EM-01003', 'TIP') }, 'Tip C-01003'),
      h('button', { class: 'ots-btn', title: 'EM-01004 TIP', onclick: emRun('EM-01004', 'TIP') }, 'Tip C-01004'),
      h('button', { class: 'ots-btn', title: 'EM-01005 single feeding cycle (needs the feeding permissive from SEQ-02001)', onclick: emRun('EM-01005', 'CYCLE', true) }, 'Single cycle')));

    // ── status ──
    const vb = (y: number, label: string, get: () => string, tip = '', alarm?: () => boolean) => { const v = valueBox(1325, y, 250, label, get, { title: tip, alarm }); stage.append(v.el); gems.push(v); };
    vb(70, 'Hopper C-01002', () => `${fmt(f.hopperKg, 0)} kg`, 'Apron feeder hopper inventory (model value, CCTV on site)');
    vb(106, 'Between flaps', () => `${fmt(f.midKg, 0)} kg`, 'Batch between upper and lower flaps (model value)');
    vb(142, 'Pusher section', () => `${fmt(f.zoneKg, 0)} kg`, 'Batch in front of the pusher (model value)');
    vb(178, 'Hydraulic pressure', () => `${fmt(f.hydP, 0)} bar`);
    vb(214, 'Pushes', () => `${f.pushes}`, 'Number of completed pusher strokes');
    vb(286, 'Bunker waste', () => Object.entries(f.blend).map(([id, x]) => `${id} ${fmt((100 * x) / (Object.values(f.blend).reduce((a2, b2) => a2 + b2, 0) || 1), 0)}%`).join(' '), 'Crane mix into the apron feeder hopper – click "Waste composition" to change');
    vb(250, 'Feed rate (20 min avg)', () => `${fmt(w.k.solidFeedAvg, 0)} kg/h`, 'Solid waste into the kiln, 20-minute average');
    vb(322, 'Feeding permissive', () => (w.io.out.wasteRelease ? 'RELEASED' : 'BLOCKED'), 'SEQ-02001 in RUN and kiln at temperature', () => !w.io.out.wasteRelease);
    stage.append(h('div', { class: 'zs-legend', style: 'left:1325px;top:366px;width:250px' },
      h('div', null, h('span', { class: 'zs-dot on' }), ' limit switch active'), h('div', null, h('span', { class: 'zs-dot' }), ' limit switch not active'),
      h('div', { class: 'dim' }, 'Provisional actuator tags (XV/XY-010xx, C-010xx, EM-010xx): P&ID 0001 shows only the limit switches.')));
    stage.append(h('button', { class: 'ots-btn fe-open', style: 'position:absolute;left:1325px;top:430px;width:250px', onclick: () => app.openFuelEditor(Object.keys(f.blend)[0]) }, 'Waste composition …'));
    add(seqGem(app, 1325, 470, 250));
    svg.append(connector(app, 1325, 540, 120, 'ROTARY KILN ►', 'KILN'), connector(app, 1455, 540, 120, 'BMS ►', 'BMS'));

    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        // trechter, chute, pusher
        setFill(hopperFill, 445, 146, 120, 58, f.hopperKg / f.cfg.hopperMaxKg);
        hopperFill.setAttribute('class', 'lvl-fill');
        setFill(topFill, cx0 + 2, yUf - 1, cx1 - cx0 - 4, yUf - yTop - 4, f.topLevel / 100);
        setFill(midFill, cx0 + 2, yLf - 1, cx1 - cx0 - 4, yLf - yUf - 4, f.midKg / 600);
        const zl = Math.min(1, f.zoneLevel / 100);
        const ramX = px0 + (px1 - px0 - 10) * f.ram.pos;
        zoneFill.setAttribute('x', String(ramX + 10)); zoneFill.setAttribute('width', String(Math.max(0, px1 - 8 - ramX - 10)));
        zoneFill.setAttribute('y', String(py1 - 2 - (py1 - py0 - 6) * zl)); zoneFill.setAttribute('height', String((py1 - py0 - 6) * zl));
        ramPlate.setAttribute('x', String(ramX)); ramRod.setAttribute('x2', String(ramX));
        hatchBlade.setAttribute('y', String(py0 - (py1 - py0) * f.hatch.pos)); hatchBlade.setAttribute('class', 'hatch' + (f.hatch.pos > 0.02 ? ' open' : ''));
        const ang = (c: { pos: number }) => 80 * c.pos;
        const rot = (el: SVGElement, x: number, y: number, a: number) => el.setAttribute('transform', `rotate(${a} ${x} ${y})`);
        rot(uFlaps[0], cx0, yUf, ang(f.upper[0])); rot(uFlaps[1], cx1, yUf, -ang(f.upper[1]));
        rot(lFlaps[0], cx0, yLf, ang(f.lower[0])); rot(lFlaps[1], cx1, yLf, -ang(f.lower[1]));
        apronBelt.setAttribute('class', 'belt' + (f.apronRun && f.apron2Run ? ' run' : ''));
        // vatenlader
        const py = eBot - 6 - (eBot - eTop - 40) * f.drumLift.pos;
        platform.setAttribute('y', String(py));
        drum.setAttribute('y', String(py - 50));
        drum.setAttribute('x', String(ex0 + 18 + 60 * f.drumRam.pos));
        drum.style.display = f.drumOnPlatform ? '' : 'none';
        dRamRod.setAttribute('x2', String(ex0 + 70 * f.drumRam.pos));
        door.setAttribute('x', String(585 - 55 * f.door.pos));
        queueTxt.textContent = f.drumQueue.length ? `${f.drumQueue.length} drum(s) waiting` : '';
        for (const d of binDraw) {
          const by = d.tBot - 44 - (d.tBot - d.tTop - 50) * d.b.lift.pos;
          d.bin.setAttribute('y', String(by));
          d.bin.style.display = d.b.binPresent ? '' : 'none';
          d.bin.setAttribute('transform', d.b.lift.pos > 0.95 ? `rotate(-120 ${d.x0 + 30} ${by + 20})` : '');
          d.q.textContent = d.b.queue.length ? `${d.b.queue.length} bin(s) waiting` : '';
        }
        // EM-01005 stappen
        const e = p.em('EM-01005');
        autoBtn.textContent = w.feedAuto.on ? 'AUTO ON' : 'AUTO OFF';
        autoBtn.className = 'bms-btn ' + (w.feedAuto.on ? 'start on' : 'stop');
        const next = Math.max(0, 3600 / w.feedAuto.perHour - w.feedAuto.timer);
        autoTxt.textContent = `${e.state}${e.state === 'Running' ? ` – step ${e.stepIndex + 1}/${e.stepLabels.length}` : ''}${e.errorText ? ` – ${e.errorText}` : ''}` +
          (w.feedAuto.on && e.state !== 'Running'
            ? next > 0 ? ` · next cycle in ${fmt(next, 0)} s` : app.plant.ai('WIAS-01001').pv < 0.95 * w.feedAuto.batchKg ? ` · waiting for batch (WIAS-01001 ${fmt(app.plant.ai('WIAS-01001').pv, 0)} / ${fmt(w.feedAuto.batchKg, 0)} kg – raise apron speed SIC-01001)` : ''
            : '');
        { const why = w.feedBlockReason(); if (why && e.state !== 'Running') autoTxt.textContent += ` · blocked: ${why}`; }
        autoTxt.className = 'dvp-line' + (e.state === 'Failed' || w.feedBlockReason() ? ' bad' : '');
        const cur = e.stepLabels.find((x) => x.status === 'active' || x.status === 'failed');
        stepsBox.textContent = cur ? `▶ ${cur.label}` : e.state === 'Complete' ? '✔ cycle complete' : '';
      },
    };
  },
};

// ======================================================================================= KILN (P&ID 0002)
export const kilnDisplay: DisplayDef = {
  id: 'KILN', nav: 'Rotary kiln', title: 'ROTARY KILN H-02001 – SUPPORT BURNER B-02001 – AIR FANS F-02001 / F-02002', revisions: ['P&ID B14.10980-ENG-PRO-PD-0002 rev.02'], level: 2, parent: 'HOME',
  units: ['H-02001', 'F-02001', 'F-02002', 'B-02001', 'F-05001', 'I-04001'],
  build(app) {
    const { outer, stage } = makeStage(W, H);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
    const gems: Gem[] = [];
    const add = (g: Gem): void => { gems.push(g); stage.append(g.el); };
    const w = app.cat, k = w.k, p = w.plant;
    svg.append(
      area(20, 40, 290, 640, 'KILN FRONT – PRESSURE / TEMPERATURE / BURNER'),
      area(320, 40, 860, 520, 'H-02001 ROTARY KILN'),
      area(1190, 40, 400, 640, 'KILN OUTLET → SCC I-04001 (PID 0004)'),
      area(320, 570, 860, 110, 'DRIVE / ROTATION / EMERGENCY STOPS'),
      area(20, 690, 1570, 200, 'F-02001 RK PRIMARY COMBUSTION AIR FAN  –  F-02002 RK SEALING COOLING AIR BLOWER'),
    );
    // ── kiln ──
    const n = k.kiln.n, X0 = 380, X1 = 1110, yT0 = 170, yT1 = 200, yB0 = 330, yB1 = 360;
    const cells: SVGElement[] = [];
    for (let i = 0; i < n; i++) {
      const a = X0 + ((X1 - X0) * i) / n, b = X0 + ((X1 - X0) * (i + 1)) / n;
      const ta = yT0 + ((yT1 - yT0) * i) / n, tb = yT0 + ((yT1 - yT0) * (i + 1)) / n;
      const ba = yB0 + ((yB1 - yB0) * i) / n, bb = yB0 + ((yB1 - yB0) * (i + 1)) / n;
      const c = s('polygon', { points: pts([a, ta, b, tb, b, bb, a, ba]), class: 'k-cell' });
      cells.push(c);
      svg.append(c);
    }
    const bed = s('polygon', { points: '', class: 'k-bed' });
    svg.append(bed,
      s('polygon', { points: pts([X0, yT0, X1, yT1, X1, yB1, X0, yB0]), class: 'k-shell' }),
      s('rect', { x: 470, y: yT0 - 14, width: 14, height: yB0 - yT0 + 30, class: 'tyre' }), s('rect', { x: 960, y: yT0 - 6, width: 14, height: yB0 - yT0 + 30, class: 'tyre' }),
      s('rect', { x: 330, y: 130, width: 50, height: 290, class: 'frontwall' }), text(355, 125, 'front', 'glabel dim', 'middle'),
      text(745, 265, 'H-02001', 'k-label', 'middle'),
    );
    const tProfile = s('text', { x: 745, y: 150, 'text-anchor': 'middle', class: 'glabel' });
    svg.append(tProfile);
    const flame = s('path', { class: 'flame', d: '' });
    svg.append(flame);
    // brander + lansen (detail op RK BURNER / LANCES)
    svg.append(
      line([210, 268, 330, 268], 'oil', true), text(215, 262, 'LFO B-02001 (PID 0005)', 'glabel dim'),
      line([210, 300, 330, 300], 'liq', true), text(215, 294, 'L-02003 HCV / halogen (0005)', 'glabel dim'),
      line([210, 380, 330, 380], 'liq', true), text(215, 374, 'L-02001 LCV liquid (0003)', 'glabel dim'),
      line([210, 405, 330, 405], 'liq', true), text(215, 399, 'L-02002 pasty waste (0003)', 'glabel dim'),
      text(360, 285, 'B-02001', 'glabel b'),
      connector(app, 200, 320, 110, 'RK BURNER ►', 'RKBURNER'), connector(app, 200, 412, 110, 'LANCES ►', 'RKLANCES'),
    );
    stage.append(h('button', { class: 'ots-btn', style: 'position:absolute;left:570px;top:72px', onclick: () => app.openFuelEditor(Object.keys(w.feed.blend)[0]) }, 'Waste composition …'));
    svg.append(connector(app, 395, 70, 160, '◄ FEED (PID 0001)', 'FEED'), line([475, 94, 475, 130, 385, 150], 'waste dashed', true));
    // linkerkolom
    add(pidGem(app, 'PIC-02006', 40, 60));
    svg.append(connector(app, 196, 70, 100, 'ID FAN ►', 'IDF'));
    add(aiGem(app, 'PI-02001A', 40, 132)); add(aiGem(app, 'PI-02001B', 40, 170)); add(aiGem(app, 'PI-02001C', 40, 208));
    add(aiGem(app, 'PICS-02001', 175, 170));
    svg.append(sig([158, 149, 166, 149, 166, 187, 175, 187]), sig([158, 225, 166, 225, 166, 187]));
    add(aiGem(app, 'TI-02001A', 40, 430)); add(aiGem(app, 'TI-02001B', 40, 468)); add(aiGem(app, 'TI-02001C', 40, 506));
    add(aiGem(app, 'TIA-02001', 175, 468));
    svg.append(sig([158, 447, 166, 447, 166, 485, 175, 485]), sig([158, 523, 166, 523, 166, 485]));
    // TIC-02001: kiln front low-temperature override → TY-02001 high select met TICS-04002 (OTS, zie docs/hot-run.md)
    add(pidGem(app, 'TIC-02001', 40, 290));
    svg.append(sig([215, 468, 215, 354]));
    add(seqGem(app, 30, 560, 270));
    add(aiGem(app, 'FIA-05003', 30, 615));
    svg.append(connector(app, 190, 625, 110, 'BMS ►', 'BMS'));
    // ── uitlaat → SCC (detail op het SCC-display) ──
    svg.append(
      s('rect', { x: 1120, y: 120, width: 170, height: 420, class: 'deash' }),
      s('polygon', { points: pts([1150, 540, 1260, 540, 1235, 600, 1175, 600]), class: 'deash' }),
      text(1205, 112, 'SCC I-04001 (kiln zone)', 'glabel b', 'middle'),
      line([1290, 150, 1380, 150, 1380, 100, 1560, 100], 'flue', true), text(1560, 92, 'SCC OUTLET → BOILER (PID 0008)', 'glabel dim', 'end'),
      line([1205, 600, 1205, 650, 1300, 650], 'ash', true), text(1305, 655, 'C-04001 submerged ash conveyor', 'glabel dim'),
      connector(app, 1430, 560, 140, 'SCC ►', 'SCC'), connector(app, 1430, 520, 140, 'ANALYSIS ►', 'ANALYSIS'),
    );
    const dcFill = s('rect', { x: 1124, y: 124, width: 162, height: 412, class: 'k-cell' });
    svg.append(dcFill);
    add(aiGem(app, 'TIA-04002A', 1300, 200)); add(aiGem(app, 'TIA-04002B', 1300, 238)); add(aiGem(app, 'TIA-04002C', 1300, 276));
    add(pidGem(app, 'TICS-04002', 1430, 200));
    svg.append(sig([1418, 217, 1430, 217]), sig([1418, 255, 1424, 255, 1424, 217]), sig([1418, 293, 1424, 293, 1424, 255]));
    add(pidGem(app, 'TICAS-04001', 1430, 120));
    add(seqGem(app, 1300, 400, 270, 'scc'));
    add(aiGem(app, 'LIAS-04001', 1300, 600));
    add(aiGem(app, 'AIAS-08004', 1430, 300));
    add(pidGem(app, 'AIC-08004', 1430, 345));
    svg.append(text(1430, 292, 'boiler outlet O2 (PID 0008)', 'glabel dim'));
    // ── aandrijving / rotatie / noodstoppen ──
    add(aiGem(app, 'SAL-02001', 335, 588)); add(aiGem(app, 'GA-02001', 335, 628));
    add(motorGem(app, 'M-02003', 670, 588, 'motor')); add(motorGem(app, 'M-02004', 765, 588, 'motor'));
    add(pidGem(app, 'SIC-02003', 860, 600));
    // kilnsequentie EM-02001 (FD 02.2 §2.1): afdichtingslucht → waarschuwingslamp 15 s → aandrijving → toerentalprogramma
    add(emGem(app, 'EM-02001', 465, 588));
    add(zs('XA-02001', 337, 666, () => app.plant.dc('XA-02001').sp === 1, 'Warning light "kiln starts rotating"', true));
    // ── SIS-markering: aandrijving en rotatiebewaking zijn deel van SIF-02001 (kiln draait niet terwijl heet → brandertrip) ──
    const sisBadge = (x: number, y: number, tip: string) => stage.append(h('div', { class: 'sis-badge', style: `left:${x}px;top:${y}px`, title: tip }, 'SIS'));
    sisBadge(395, 583, 'SAL-02001 is a SIS input of SIF-02001 (kiln rotation monitoring)');
    sisBadge(735, 584, 'M-02003 drive: kiln rotation is safety-relevant (SIF-02001)');
    sisBadge(830, 584, 'M-02004 drive: kiln rotation is safety-relevant (SIF-02001)');
    const sifState = h('div', { class: 'sif-state' });
    const sifBar = h('div', { class: 'sif-bar' }, h('div', { class: 'sif-fill' }));
    const sif = h('div', { class: 'sif-panel', style: 'left:420px;top:470px', title: 'Safety instrumented function SIF-02001 (FD 02.2, BMS): kiln not rotating while hot (SAL-02001 < 0.05 rpm and TIA-02001/TICS-04002 > 500 °C) for 60 s → trip of both burners B-02001 and B-04001 and feeding blocked' },
      h('div', { class: 'sif-head' }, h('span', { class: 'sis-badge inl' }, 'SIS'), ' SIF-02001 kiln rotation while hot'),
      h('div', { class: 'sif-txt' }, 'SAL-02001 < 0.05 rpm & T > 500 °C · 60 s → trip B-02001 + B-04001'),
      sifState, sifBar);
    stage.append(sif);
    gems.push({ el: sif, refresh: () => {
      const n = w.notes as { sifHot: boolean; sifT: number };
      const tripped = n.sifT >= 60;
      const counting = n.sifT > 0 && !tripped;
      sif.classList.toggle('trip', tripped); sif.classList.toggle('pre', counting);
      sifState.textContent = tripped ? 'TRIPPED – burners off' : counting ? `PRE-TRIP – ${fmt(60 - n.sifT, 0)} s to burner trip` : n.sifHot ? 'ARMED (kiln hot) – healthy' : 'not armed (kiln < 500 °C)';
      (sifBar.firstChild as HTMLElement).style.width = `${Math.min(100, (100 * n.sifT) / 60)}%`;
    } });
    const kRun = (c: string) => () => { const r = app.plant.em('EM-02001').run(c); if (!r.ok) toast(`EM-02001 ${c}: ${r.reason ?? 'rejected'}`, 'error'); };
    stage.append(h('div', { class: 'fa-cmds', style: 'left:465px;top:644px;transform:scale(.85);transform-origin:left top' },
      h('button', { class: 'ots-btn', title: 'Start kiln rotation (sealing air, warning light 15 s, drives, speed program)', onclick: kRun('START') }, 'START'),
      h('button', { class: 'ots-btn', title: 'Stop kiln rotation (only below 300 °C)', onclick: kRun('STOP') }, 'STOP'),
      h('button', { class: 'ots-btn', title: 'Forced stop of the kiln drives (emergency only: kiln bends when hot)', onclick: kRun('FORCED_STOP') }, 'FORCED STOP')));
    const estops = (['S1-02001 left', 'S2-02001 right', 'S3-02001 control room'] as const).map((lbl, i) => {
      const b = h('button', { class: 'estop small', title: `${lbl} – emergency stop (latching). Click again to release.`, onclick: () => {
        w.esd.s[i] = !w.esd.s[i];
        p.journal.add({ type: 'CHANGE', category: 'OPERATOR', area: p.ctx.area, node: p.ctx.node, unit: 'H-02001', module: lbl.split(' ')[0], moduleDesc: `Emergency stop ${lbl}`, parameter: 'PV', state: w.esd.s[i] ? 'PRESSED' : 'RELEASED', desc1: app.role });
      } }, lbl.split(' ')[0]);
      stage.append(h('div', { style: `position:absolute;left:${1015 + i * 55}px;top:600px;transform:scale(.8);transform-origin:left top` }, b));
      return b;
    });
    // ── primaire lucht F-02001 (van rechts naar links, zoals op de P&ID) ──
    const yA = 830;
    svg.append(line([1160, yA, 330, yA, 330, 420], 'air', true), text(1165, yA - 6, 'atmosphere (silencer)', 'glabel dim'),
      line([1580, 870, 1580, 672, 1100, 672, 1100, 365], 'air', true), text(1575, 884, 'atmosphere', 'glabel dim', 'end'));
    add(lineMachineGem(app, 'M-02001', 1100, yA, 'fan', 'left', { label: 'below' }));
    add(pidGem(app, 'SIC-02002', 850, 705));
    add(aiGem(app, 'VIA-02002', 1120, 714)); add(aiGem(app, 'TIAS-02003', 1120, 752));
    add(controlValveGem(app, 'FICAS-02001', 880, 785, { label: 'TCV-02001', pos: () => 100 * k.tv2304.pos, fail: 'FO' }));
    add(aiGem(app, 'PIA-02005', 720, 790));
    add(pidGem(app, 'FICAS-02001', 520, 760));
    add(aiGem(app, 'PICAS-02004', 385, 755)); add(aiGem(app, 'PIAS-02003', 385, 795));
    svg.append(sig([1430, 230, 1440, 230, 1440, 690, 925, 690, 925, 705]), sig([1505, 362, 1520, 362, 1520, 690]),
      sig([670, 790, 700, 790, 700, 770, 850, 770, 850, 742]), sig([670, 800, 880, 800]));
    const fy = valueBox(600, 712, 240, 'FY-02001 air demand', () => `${fmt(p.pid('FICAS-02001').sp, 0)} Nm³/h`, { title: 'λ·stoich. air of the waste (20-min avg) + fuel × AFR + max(extra air TICS-04002 < 50 %, AIC-08004)' });
    stage.append(fy.el); gems.push(fy);
    // ── afdichtingslucht F-02002 ──
    add(lineMachineGem(app, 'M-02002', 1580, 770, 'fan', 'up', { label: 'left' }));
    add(pidGem(app, 'SIC-02001', 1300, 700));
    add(aiGem(app, 'PIA-02002', 1300, 776)); add(aiGem(app, 'VIA-02001', 1300, 818)); add(aiGem(app, 'TIAS-02002', 1440, 818));
    svg.append(text(1300, 875, 'F-02002 sealing cooling air', 'glabel b'), text(340, 742, 'F-02001 → H-02001 front panel', 'glabel b'), text(1060, 880, 'F-02001', 'glabel b'));

    stage.prepend(svg);
    stage.append(title(this.title, W));
    return {
      el: outer, gems,
      update: () => {
        const kl = k.kiln;
        for (let i = 0; i < n; i++) cells[i].setAttribute('style', `fill:${heat(kl.Tg[i])}`);
        dcFill.setAttribute('style', `fill:${heat(k.dc1.T)}`);
        tProfile.textContent = `gas ${fmt(kl.Tg[0], 0)} → ${fmt(kl.Tg[n - 1], 0)} °C · bed ${fmt(kl.Tb[0], 0)} → ${fmt(kl.Tb[n - 1], 0)} °C · holdup ${fmt(kl.holdup, 1)} %`;
        // bed onderaan, dikte volgens de vulgraad
        const hb = 10 + 8 * Math.min(15, kl.holdup);
        bed.setAttribute('points', pts([X0, yB0 - hb, X1, yB1 - hb * 0.6, X1, yB1, X0, yB0]));
        const b = w.rk.skid.burner;
        const kk = Math.max(0.25, Math.min(1, b.firingKW / 6000));
        const L = 40 + 220 * kk, Wf = 10 + 18 * kk, wob = Math.sin(Date.now() / 90) * 3, yb = 268;
        flame.setAttribute('d', b.mainFlame ? `M380,${yb - Wf} Q${380 + L * 0.5},${yb - Wf * 1.3} ${380 + L},${yb + wob} Q${380 + L * 0.5},${yb + Wf * 1.3} 380,${yb + Wf} Z`
          : b.pilotFlame ? `M380,${yb - 5} Q395,${yb - 6} 410,${yb} Q395,${yb + 6} 380,${yb + 5} Z` : '');
        estops.forEach((e, i) => e.classList.toggle('on', w.esd.s[i]));
      },
    };
  },
};
