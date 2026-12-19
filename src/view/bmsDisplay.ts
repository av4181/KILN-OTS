import type { App } from './app';
import type { DisplayDef } from './displays';
import { confirmButton, fmt, h, makeStage, s, toast } from './dom';
import { aiGem, lineControlValveGem, lineMachineGem, lineValveGem, pidGem, type Gem } from './gems';
import { area, bar, fmtT, lamp, line, panel, text, title } from './draw';
import { STEP_NAMES } from '../model/control/burnerSequence';

const W = 1600, H = 900;

/** startketen (kolom 1), stopketen en TRIP-pad (kolom 2) */
const START_CHAIN = [10, 20, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90, 95];
const STOP_CHAIN = [100, 110, 120, 130, 140, 150];
const TRIP_CHAIN = [1, 0];

/** korte omschrijving van wat de sequentie in elke stap doet (tooltip + infopaneel), met de tags van de brander */
function stepInfo(which: 'rk' | 'scc'): Record<number, string> {
  const n = which === 'rk' ? '05' : '06';
  const fan = which === 'rk' ? 'F-05001 (M-05001) en de primaire lucht F-02001 (M-02001)' : 'F-06001 (M-06001)';
  const t = which === 'rk' ? 'TICS-04002' : 'TICAS-04001';
  const purge = which === 'rk' ? '5 × volume kiln + ontslakkingskamer + SCC bij spoeldebiet (FICAS-02001 + FICAS-05004)' : '5 × volume burner zone + SCC (alle lucht door de SCC)';
  return {
    0: 'TRIP. Alle olieafsluiters dicht. Oorzaak wegnemen en RESET geven.',
    1: 'TRIP met draaiende ventilator: naspoelen (5 volumewisselingen) voor een herstart.',
    10: 'Safe-start check: alle startvoorwaarden moeten groen zijn. START geeft de sequentie vrij.',
    20: `Ventilator ${fan} starten, wachten op terugmelding en luchtdebiet.`,
    30: 'Lucht naar spoelpositie.',
    40: `Voorspoelen: ${purge}, minimum 60 s. Tegelijk valve proving van XV-${n}007/XV-${n}008 via PIAS-${n}006 (fasen A–E, geen ventiel: ontlasten via XV-${n}008 en TCV-${n}001).`,
    50: `Branderlucht naar ontstekingsdebiet, TCV-${n}001 naar laagvuurpositie, waakvlamlucht XV-${n}012 open (voorventileren).`,
    60: `Waakvlam: XV-${n}005/XV-${n}006 open, ontsteker BZY-${n}001 aan. TFI 10 s, bewaking door BA-${n}001 (ionisatie).`,
    65: 'Waakvlam stabiel (ontsteker uit).',
    70: `Hoofdvlam: XV-${n}007/XV-${n}008 open. TFI 10 s, bewaking door BI-${n}001 (IR).`,
    75: 'Hoofdvlam stabiel, waakvlam uit (onderbroken waakvlam).',
    80: `Opwarmen tot 400 °C (${t} in CAS, SP-helling uit de sequentie). Staat ${t} of de luchtkring niet in CAS, dan gaat de sequentie in HOLD.`,
    85: 'Opwarmen tot 700 °C.',
    90: 'Opwarmen tot het setpoint.',
    95: which === 'rk' ? 'Op temperatuur: TICS-04002 in AUTO, AIC-08004 vrijgegeven, afvalvoeding vrijgegeven zodra TIA-02001 ≥ 850 °C.' : 'Op temperatuur: TICAS-04001 in AUTO; de SCC houdt ≥ 850 °C (voorwaarde voor de afvalvoeding).',
    100: which === 'rk' ? 'Stop: afvalvoeding stoppen (luik dicht).' : 'Stop.',
    110: 'Afbouwen naar laagvuur.',
    120: `Olie dicht (XV-${n}007/XV-${n}008); reinigingslucht blaast de olielans leeg.`,
    130: 'Naspoelen.',
    140: 'Afkoelen met lucht.',
    150: 'Ventilator stoppen; terug naar 010.',
    62: `Mislukte ontsteking: waakvlamkleppen dicht, kamer ${seqCfgRetry(which)} s doorblazen met ontstekingslucht, daarna nieuwe poging (max. 3). Na de ontstekingsvrijgavetijd (10 min na het voorspoelen) eerst opnieuw voorspoelen + VPS.`,
    160: `ON/OFF-bedrijf: temperatuur boven de bovengrens → brander uit (olie dicht, lans doorgeblazen, naspoelen); de ventilator blijft draaien. Onder de ondergrens herstart via 040 (voorspoelen + VPS).`,
  };
}

const seqCfgRetry = (which: 'rk' | 'scc'): number => (which === 'rk' ? 60 : 60);

export function makeBmsDisplay(which: 'rk' | 'scc'): DisplayDef {
  const n = which === 'rk' ? '05' : '06';
  const burner = which === 'rk' ? 'B-02001' : 'B-04001';
  const seqTag = which === 'rk' ? 'SEQ-02001' : 'SEQ-04001';
  const tempPid = which === 'rk' ? 'TICS-04002' : 'TICAS-04001';
  const airPid = which === 'rk' ? 'FICAS-02001' : 'FICAS-06008';
  const STEP_INFO = stepInfo(which);
  return {
  id: which === 'rk' ? 'BMS' : 'BMS2', nav: which === 'rk' ? 'BMS kiln' : 'BMS SCC', title: `BURNER MANAGEMENT SYSTEM – ${seqTag} (${burner}, LFO)`, revisions: ['EN 746-2'], unit: burner, units: [burner, which === 'rk' ? 'F-05001' : 'F-06001'], level: 3, parent: which === 'rk' ? 'KILN' : 'SCC',
  build(app) {
    const { outer, stage } = makeStage(W, H);
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'pid-svg' });
    const gems: Gem[] = [];
    const add = (g: Gem) => { gems.push(g); stage.append(g.el); };
    const w = app.cat, bu = w[which], seq = bu.seq, io = bu.io, p = w.plant, sk = bu.skid;

    svg.append(
      area(20, 40, 460, 850, `${seqTag} STEP CHAIN`),
      area(495, 40, 370, 300, 'COMMANDS'),
      area(880, 40, 300, 300, 'PRE-PURGE'),
      area(495, 355, 685, 535, `BURNER ${burner} – LFO DOUBLE BLOCK (no vent)`),
      area(1195, 40, 385, 300, 'START PERMISSIVES (SAFE START)'),
      area(1195, 355, 385, 330, 'TRIP CAUSES (trip) – FIRST-OUT'),
      area(1195, 700, 385, 190, `VALVE PROVING XV-${n}007 / XV-${n}008`),
    );

    // ---------------------------------------------------------------- stappenketen
    const bw = 196, bh = 40;
    const boxes = new Map<number, { g: SVGElement; t: SVGElement }>();
    const stepBox = (n: number, x: number, y: number) => {
      const t = text(x + bw - 8, y + 33, '', 'sb-time', 'end');
      const g = s('g', { class: 'sb' },
        s('rect', { x, y, width: bw, height: bh, rx: 3 }),
        text(x + 8, y + 17, String(n).padStart(3, '0'), 'sb-n'),
        text(x + 8, y + 33, STEP_NAMES[n] ?? '', 'sb-name'), t,
        s('title', {}, `${String(n).padStart(3, '0')} ${STEP_NAMES[n]}\n${STEP_INFO[n] ?? ''}`));
      g.addEventListener('click', () => { info.textContent = `${String(n).padStart(3, '0')} ${STEP_NAMES[n]} – ${STEP_INFO[n] ?? ''}`; });
      svg.append(g);
      boxes.set(n, { g, t });
    };
    const dy = 63, x1 = 36, x2 = 264, y0 = 66;
    START_CHAIN.forEach((n, i) => {
      stepBox(n, x1, y0 + i * dy);
      if (i) svg.append(line([x1 + bw / 2, y0 + (i - 1) * dy + bh, x1 + bw / 2, y0 + i * dy], 'chain', true));
    });
    STOP_CHAIN.forEach((n, i) => {
      stepBox(n, x2, y0 + i * dy);
      if (i) svg.append(line([x2 + bw / 2, y0 + (i - 1) * dy + bh, x2 + bw / 2, y0 + i * dy], 'chain', true));
    });
    // 095 → STOP (100), 150 → 010
    const y95 = y0 + 12 * dy + bh / 2;
    svg.append(
      line([x1 + bw, y95, x1 + bw + 14, y95, x1 + bw + 14, y0 + bh / 2, x2, y0 + bh / 2], 'chain stop', true),
      text(x1 + bw + 18, y95 - 6, 'STOP', 'chain-l'),
      line([x2 + bw / 2, y0 + 5 * dy + bh, x2 + bw / 2, y0 + 5 * dy + bh + 14, x1 + bw + 6, y0 + 5 * dy + bh + 14, x1 + bw + 6, y0 + bh / 2 + 6, x1 + bw, y0 + bh / 2 + 6], 'chain', true),
    );
    // TRIP-pad
    const ym = y0 + 7 * dy + 20;
    svg.append(text(x2, ym - 10, 'TRIP (from any step)', 'chain-l mft'));
    TRIP_CHAIN.forEach((n, i) => {
      stepBox(n, x2, ym + i * dy);
      if (i) svg.append(line([x2 + bw / 2, ym + bh, x2 + bw / 2, ym + dy], 'chain mft', true));
    });
    svg.append(line([x2 + bw, ym + dy + bh / 2, x2 + bw + 8, ym + dy + bh / 2, x2 + bw + 8, ym + 2 * dy + 30], 'chain mft'), text(x2 + 4, ym + 2 * dy + 26, 'RESET → 010', 'chain-l mft'));
    // alternatieve paden: 062 nieuwe ontsteking (vanuit 060), 160 ON/OFF-standby (vanuit 130)
    const ya = ym + 2 * dy + 14;
    svg.append(text(x2, ya - 6, 'Retry / ON-OFF', 'chain-l'));
    stepBox(62, x2, ya);
    stepBox(160, x2, ya + bh + 10);
    const info = h('div', { class: 'sb-info', style: `left:${x2}px;top:${ya + 2 * bh + 20}px;width:${bw}px;min-height:40px` }, 'Klik op een stap voor uitleg.');
    stage.append(info);

    // ---------------------------------------------------------------- commando's
    const cmd = (label: string, cls: string, f: () => void, tip: string) => h('button', { class: `bms-btn ${cls}`, title: tip, onclick: f }, label);
    const res = (r: { ok: boolean; reason?: string }) => { if (!r.ok) toast(r.reason ?? 'Rejected', 'error'); };
    const stepTxt = h('div', { class: 'bms-step' });
    let modeMod: HTMLElement, modeOnOff: HTMLElement;
    const lanceTxt = h('div', { class: 'dvp-line' });
    const stTxt = h('div', { class: 'dvp-line' });
    const rejTxt = h('div', { class: 'dvp-line bad' });
    // noodschoorsteen UC-04001: status, actieve oorzaak + remedie, en reset hier (de branders kunnen pas resetten als XV-04001 dicht is)
    const relTxt = h('div', { class: 'dvp-line bad', style: 'font-size:11px;line-height:1.25;margin-top:6px' });
    const relBtn = h('button', { class: 'bms-btn reset', title: 'Reset UC-04001 and close the emergency release XV-04001 (the cause must be cleared)', onclick: () => {
      const r = w.sccu.resetRelease();
      if (r.ok) toast('UC-04001 reset – XV-04001 closing', 'info'); else toast(r.reason ?? 'Rejected', 'error');
    } }, 'RESET UC-04001');
    const heatTxt = h('div', { class: 'dvp-line' });
    const estop = h('button', { class: 'estop', title: 'BMS emergency stop (latching). Click again to release.', onclick: () => {
      w.esd.s[2] = !w.esd.s[2];
      p.journal.add({ type: 'CHANGE', category: 'OPERATOR', area: p.ctx.area, node: p.ctx.node, unit: 'B-02001', module: 'S3-02001', moduleDesc: 'Emergency stop control room', parameter: 'PV', state: w.esd.s[2] ? 'PRESSED' : 'RELEASED', desc1: app.role });
    } }, 'S3-02001', h('br'), 'E-STOP');
    stage.append(h('div', { class: 'bms-cmd', style: 'left:510px;top:66px;width:340px' },
      stepTxt, stTxt, heatTxt, lanceTxt, rejTxt,
      h('div', { class: 'bms-row' }, h('div', { class: 'bms-btns' },
        cmd('START', 'start', () => res(seq.start()), 'Start the burner sequence (only from 010, all permissives OK)'),
        cmd('STOP', 'stop', () => res(seq.stop()), 'Normal shutdown: waste feed off, low fire, gas off, post-purge, cool down'),
        cmd('RESET', 'reset', () => res(seq.reset()), 'Reset after TRIP (cause must be cleared)'),
        confirmButton('TRIP', 'Manual burner trip – click twice to confirm', () => seq.trip('Handmatige brandertrip (operator)'), { cls: 'bms-btn mft', question: `Manual burner trip of ${burner}?` }),
      ), estop),
      h('div', { class: 'bms-btns', style: 'grid-template-columns:repeat(3,1fr)' },
        modeMod = cmd('MOD', 'mode', () => res(seq.setMode('MOD')), 'Modulating: the temperature controller sets the oil flow (FD 02.10 KBU.MODE = MOD)'),
        modeOnOff = cmd('ON/OFF', 'mode', () => res(seq.setMode('ONOFF')), `ON/OFF at fixed load ${seq.cfg.onOff?.load ?? '–'} %: off above ${seq.cfg.onOff?.off ?? '–'} °C, on below ${seq.cfg.onOff?.on ?? '–'} °C`),
        cmd('PURGE LANCE', 'reset', () => res(seq.purgeLance()), 'Blow the oil lance clean with cleaning air after a TRIP (burner off)'),
      )));

    // ---------------------------------------------------------------- voorspoelen
    const purgeBar = bar(270, 0, 100, [{ v: 100, cls: 'hi', title: '5 volume changes' }]);
    const purgeTime = bar(270, 0, seq.cfg.purgeMinTime * 1.5, [{ v: seq.cfg.purgeMinTime, cls: 'hi', title: 'minimum purge time' }]);
    const airBar = bar(270, 0, 25000, [{ v: seq.cfg.purgeFlow, cls: 'hi', title: 'purge flow' }, { v: seq.cfg.fsll, cls: 'lo', title: 'FSLL' }]);
    const purgeTxt = h('div', { class: 'dvp-line' });
    stage.append(h('div', { class: 'bms-purge', style: 'left:895px;top:66px;width:270px' },
      h('div', { class: 'bl' }, which === 'rk' ? 'Purged volume (5 × kiln + deashing ch. + SCC)' : 'Purged volume (5 × burner zone + SCC)'), purgeBar.el,
      h('div', { class: 'bl' }, `Purge time (min ${seq.cfg.purgeMinTime} s)`), purgeTime.el,
      h('div', { class: 'bl' }, `Air flow ${airPid} (FSLL ${seq.cfg.fsll} Nm³/h)`), airBar.el, purgeTxt, relTxt, relBtn));

    // ---------------------------------------------------------------- brander-mimic (olie, dubbele blokklep zonder ventiel)
    const ym1 = 470, ym2 = 640, xb = 1080;
    svg.append(
      text(515, ym1 - 14, 'Main LFO', 'glabel b'), line([515, ym1, xb - 20, ym1], 'oil', true),
      text(515, ym2 - 14, 'Pilot LFO', 'glabel b'), line([515, ym2, xb - 20, ym2], 'oil', true),
      line([515, 800, xb - 20, 800], 'air', true), text(600, 786, `Burner air F-${n}001 → FCV-${n}003 (FO)`, 'glabel b'),
      ...(which === 'rk' ? [line([515, 730, 940, 730], 'air', true), text(600, 716, 'Primary air F-02001 → kiln front', 'glabel b')] : []),
      s('rect', { x: xb - 20, y: 380, width: 60, height: 470, class: 'windbox' }), text(xb + 10, 870, burner, 'glabel b', 'middle'),
    );
    add(lineValveGem(app, `XV-${n}007`, 620, ym1, false));
    add(lineValveGem(app, `XV-${n}008`, 780, ym1, false));
    add(lineControlValveGem(app, tempPid, 900, ym1, false, `TCV-${n}001`, () => 100 * sk.tcv.vsp));
    add(lineValveGem(app, `XV-${n}005`, 620, ym2, false));
    add(lineValveGem(app, `XV-${n}006`, 780, ym2, false));
    add(lineValveGem(app, `XV-${n}012`, 900, ym2, false));
    add(aiGem(app, `PIAS-${n}005`, 520, ym1 + 28)); add(aiGem(app, `PIAS-${n}006`, 650, ym1 + 28)); add(aiGem(app, `ZI-${n}001`, 940, ym1 + 28));
    add(lineMachineGem(app, `M-${n}001`, 555, 800, 'fan', 'right', { label: 'below' })); add(pidGem(app, which === 'rk' ? 'FICAS-05004' : 'FICAS-06008', 740, 812));
    if (which === 'rk') add(lineMachineGem(app, 'M-02001', 555, 730, 'fan', 'right', { label: 'above' }));
    add(lineValveGem(app, `BZY-${n}001`, 980, 720, true));
    svg.append(text(1004, 724, 'ign.', 'glabel dim'));
    const fl = s('path', { class: 'flame', d: '' });
    svg.append(fl);
    // vlamdetectie: hoofdvlam (IR) en waakvlam (ionisatie)
    const scA = bar(150, 0, 100, [{ v: seq.cfg.flameOn, cls: 'hi', title: 'flame ON threshold' }]);
    const scB = bar(150, 0, 100, [{ v: seq.cfg.flameOn, cls: 'hi', title: 'flame ON threshold' }]);
    const tfi = h('div', { class: 'dvp-line' });
    stage.append(panel(860, 560, 190, 0, 'FLAME DETECTION', h('div', { class: 'bl' }, `BI-${n}001 main (IR)`), scA.el, h('div', { class: 'bl' }, `BA-${n}001 pilot (ion.)`), scB.el, tfi));

    // ---------------------------------------------------------------- permissieven / trips / VPS
    const perms = seq.startPermissives.map((x) => lamp(x.text));
    stage.append(h('div', { class: 'lamps', style: 'left:1205px;top:62px;width:365px;max-height:272px;overflow-y:auto;font-size:11px' }, ...perms.map((l) => l.el)));
    const trips = seq.tripCauses.map((x) => lamp(x.text));
    const foTxt = h('div', { class: 'fo-txt' });
    stage.append(h('div', { class: 'lamps', style: 'left:1205px;top:376px;width:365px;max-height:305px;overflow-y:auto;font-size:11px' }, ...trips.map((l) => l.el), foTxt));
    const phases = ['A', 'B', 'C', 'D', 'E'];
    const phEls = phases.map((ph) => h('div', { class: 'vps-ph', title: ({ A: `Valves closed, TCV-${n}001 open, stabilise`, B: `XV-${n}008 open: depressurise to the burner, test XV-${n}007`, C: `XV-${n}008 closed: no pressure rise (XV-${n}007 tight)`, D: `XV-${n}007 open: pressurise`, E: `XV-${n}007 closed: no pressure decay (XV-${n}008 tight)` } as Record<string, string>)[ph] }, ph));
    const vpsBar = bar(355, 0, 10000, [{ v: seq.cfg.vps.lowLim, cls: 'lo', title: 'low limit' }, { v: seq.cfg.vps.highLim, cls: 'hi', title: 'high limit' }]);
    const vpsTxt = h('div', { class: 'dvp-line' });
    stage.append(h('div', { class: 'bms-vps', style: 'left:1205px;top:724px;width:365px' }, h('div', { class: 'vps-row' }, ...phEls), h('div', { class: 'bl' }, `PIAS-${n}006 between the block valves (mbarg)`), vpsBar.el, vpsTxt));

    stage.prepend(svg);
    stage.append(title(this.title, W));

    const chainOf = (n: number): number[] => (START_CHAIN.includes(n) ? START_CHAIN : STOP_CHAIN.includes(n) ? STOP_CHAIN : TRIP_CHAIN);
    return {
      el: outer, gems,
      update: () => {
        const cur = seq.step;
        const ch = chainOf(cur);
        for (const [n, b] of boxes) {
          const done = chainOf(n) === ch && ch.indexOf(n) >= 0 && ch.indexOf(n) < ch.indexOf(cur);
          const act = n === cur;
          b.g.setAttribute('class', 'sb' + (act ? (seq.tripped ? ' mft' : seq.hold ? ' hold' : ' act') : done ? ' done' : ''));
          b.t.textContent = act ? fmtT(seq.stepTime) : '';
        }
        stepTxt.textContent = `${String(cur).padStart(3, '0')}  ${seq.stepName}`;
        stepTxt.className = 'bms-step' + (seq.tripped ? ' mft' : seq.hold ? ' hold' : cur === 95 ? ' run' : '');
        if (seq.hold) stepTxt.textContent += '  – HOLD';
        stTxt.textContent = `Step time ${fmtT(seq.stepTime)} · flame ${sk.burner.mainFlame ? 'MAIN' : sk.burner.pilotFlame ? 'PILOT' : 'OFF'}${which === 'rk' ? ` · waste ${io.out.wasteRelease ? 'released' : 'blocked'}` : ''}`;
        const hp = seq.cfg.heatProfile;
        heatTxt.textContent = cur >= 80 && cur <= 95 ? `Heat-up: ${tempPid} SP ${fmt(p.pid(tempPid).sp, 0)} °C · PV ${fmt(p.pid(tempPid).pv, 0)} °C (${hp ? `${hp.hold} s @ ${seq.cfg.heat.t1} °C, ${hp.rate1} °C/h → ${seq.cfg.heat.t2} °C, ${hp.rate2} °C/h → SP` : `${seq.cfg.heat.rate} °C/h`})` : '';
        modeMod.classList.toggle('on', seq.mode === 'MOD');
        modeOnOff.classList.toggle('on', seq.mode === 'ONOFF');
        lanceTxt.textContent = `Mode ${seq.mode}${seq.onOffCycle ? ' (cycling)' : ''} · ignition trial ${seq.trial}/${seq.cfg.ignitionTrials ?? 1} · oil lance ${seq.lancePurged ? 'purged' : 'NOT purged'}${seq.lancePurgeLeft > 0 ? ` (purging ${seq.lancePurgeLeft.toFixed(0)} s)` : ''} · λ ${bu.lambda().toFixed(2)}`;
        lanceTxt.className = 'dvp-line' + (seq.lancePurged ? '' : ' bad');
        {
          const r = w.sccu.release, live = w.sccu.releaseActive();
          relTxt.textContent = r.latched ? `Emergency release XV-04001 OPEN (${r.cause ?? ''}). ${live ? `Still active → ${w.sccu.releaseRemedy(live)}` : 'Cause cleared → RESET UC-04001, then RESET the burner.'}` : '';
          relBtn.style.display = r.latched ? '' : 'none';
        }
        rejTxt.textContent = seq.hold ? `HOLD: ${seq.hold}. Zet de kring terug in CAS.` : seq.lastReject ? `Rejected: ${seq.lastReject}` : '';
        estop.classList.toggle('on', w.esd.s[2]);
        // purge
        const pp = 100 * seq.purgeProgress;
        const purging = cur === 40 || cur === 1 || cur === 130;
        purgeBar.set(pp, `${fmt(seq.purgedVolume, 0)} / ${fmt(5 * seq.cfg.purgeVolume, 0)} m³`, pp >= 100 ? 'ok' : purging ? 'busy' : '');
        purgeTime.set(seq.purgeTime, `${fmt(seq.purgeTime, 0)} s`, seq.purgeTime >= seq.cfg.purgeMinTime ? 'ok' : '');
        airBar.set(p.pid(airPid).pv, `${fmt(p.pid(airPid).pv, 0)} Nm³/h`, p.pid(airPid).pv < seq.cfg.fsll ? 'bad' : '');
        purgeTxt.textContent = seq.purgeDone ? 'PURGE COMPLETE' : purging ? 'Purging…' : '';
        // flame
        const b = sk.burner, wob = Math.sin(Date.now() / 90) * 3;
        fl.setAttribute('d', b.mainFlame ? `M${xb + 40},${ym1 - 40} Q${xb + 90},${ym1 + 60 + wob} ${xb + 150},${ym1 + 120} Q${xb + 90},${ym1 + 180 - wob} ${xb + 40},${ym2 + 60} Z`
          : b.pilotFlame ? `M${xb + 40},${ym2 - 10} Q${xb + 60},${ym2 - 12} ${xb + 75},${ym2} Q${xb + 60},${ym2 + 12} ${xb + 40},${ym2 + 10} Z` : '');
        scA.set(io.flameA, `${fmt(io.flameA, 0)} %`, io.flameA >= seq.cfg.flameOn ? 'ok' : '');
        scB.set(io.flameB, `${fmt(io.flameB, 0)} %`, io.flameB >= seq.cfg.flameOn ? 'ok' : '');
        tfi.textContent = cur === 60 || cur === 70 ? `TFI running: ${fmt(seq.stepTime, 1)} s` : '';
        // permissieven
        seq.startPermissives.forEach((x, i) => perms[i]?.set(x.ok ? 'ok' : 'bad'));
        seq.tripCauses.forEach((x, i) => {
          const isFo = seq.tripped && seq.firstOut === x.text;
          trips[i]?.set(isFo ? 'fo' : x.active ? 'bad' : 'ok', isFo ? 'FIRST-OUT' : '');
        });
        foTxt.textContent = seq.tripped ? `First-out: ${seq.firstOut ?? ''}` : seq.lastTrip ? `No TRIP · last trip ${new Date(seq.lastTrip.time).toLocaleTimeString('en-GB')}: ${seq.lastTrip.text}` : 'No TRIP';
        foTxt.classList.toggle('bad', seq.tripped);
        // VPS
        const ph = seq.vpsPhase.charAt(0);
        phEls.forEach((e, i) => {
          const idx = phases.indexOf(ph);
          e.className = 'vps-ph' + (seq.vpsResult === 'PASSED' ? ' ok' : seq.vpsResult === 'FAILED' && phases[i] === ph ? ' bad' : seq.vpsResult === 'RUNNING' && phases[i] === ph ? ' act' : seq.vpsResult === 'RUNNING' && i < idx ? ' ok' : '');
        });
        const pv6 = 1000 * p.ai(`PIAS-${n}006`).pv;
        vpsBar.set(pv6, `${fmt(pv6, 0)} mbarg`, seq.vpsResult === 'FAILED' ? 'bad' : '');
        vpsTxt.textContent = `Result: ${seq.vpsResult}${seq.vpsResult === 'FAILED' ? ` – ${seq.vpsPhase}` : ''}`;
        vpsTxt.className = 'dvp-line' + (seq.vpsResult === 'FAILED' ? ' bad' : seq.vpsResult === 'PASSED' ? ' ok' : '');
      },
    };
  },
};
}
export const bmsDisplay = makeBmsDisplay('rk');
export const bmsSccDisplay = makeBmsDisplay('scc');
