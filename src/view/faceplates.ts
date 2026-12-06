import type { AnalogInput } from '../model/control/ai';
import type { DiscreteDevice } from '../model/control/discrete';
import type { EquipmentModule } from '../model/control/em';
import type { Pid } from '../model/control/pid';
import type { Mode } from '../model/control/types';
import { AlarmTable } from './alarmUi';
import type { App } from './app';
import { NumField, clear, fmt, h, toast, type Child } from './dom';
import { ICONS } from './icons';
import { TrendChart, penPaths } from './trend';
import type { View } from './wm';

export interface FaceplateDef {
  title: string;
  view: View;
  w?: number;
}

export function buildFaceplate(app: App, tag: string): FaceplateDef | null {
  const m = app.plant.mod(tag);
  if (!m) return null;
  switch (m.kind) {
    case 'AI': return { title: tag, view: aiFaceplate(app, app.plant.ai(tag)), w: 250 };
    case 'DC': { const d = app.plant.dc(tag); return d.kindLabel === 'MOTOR' ? { title: tag, view: motorFaceplate(app, d), w: 290 } : { title: tag, view: discreteFaceplate(app, d), w: 250 }; }
    case 'PID': return { title: tag, view: pidFaceplate(app, app.plant.pid(tag)), w: 270 };
    case 'EM': return { title: tag, view: emFaceplate(app, app.plant.em(tag)), w: 270 };
    default: return null;
  }
}

// ------------------------------------------------------------ gedeelde bouwstenen (DeltaV Live faceplate)
function head(app: App, tag: string): HTMLElement {
  return h('div', { class: 'fpl-head' }, h('div', { class: 'fpl-tag' }, tag), h('div', { class: 'fpl-desc' }, app.plant.mod(tag)?.description ?? ''));
}

/** vijf ronde snelkoppelingen onder in het faceplate: detail, primary control, Control Studio, Process History View, alarmen bevestigen */
function shortcuts(app: App, tag: string, opts: { detail?: boolean } = {}): HTMLElement {
  const btn = (icon: string, title: string, f: (() => void) | null) => {
    const b = h('button', { class: 'fpl-sc', title, disabled: !f, onclick: f ?? undefined });
    b.innerHTML = ICONS[icon];
    return b;
  };
  return h('div', { class: 'fpl-shortcuts' },
    btn('detail', opts.detail ? 'Open the module’s detail display' : 'No detail display for this module', opts.detail ? () => app.openDetail(tag) : null),
    btn('primary', 'Open the module’s primary control display', () => app.gotoModule(tag)),
    btn('studio', 'Open the module in Control Studio (not available for operators)', null),
    btn('phv', 'Open Process History View (chart + events)', () => app.openPhv({ module: tag })),
    btn('ack', 'Acknowledge all alarms visible in the faceplate', () => { app.alarms.ackMany(app.alarms.forModule(tag).map((a) => a.id)); app.flag('acked'); }),
  );
}

function alarmList(app: App, tag: string): AlarmTable {
  return new AlarmTable(app, () => app.alarms.forModule(tag), ['ack', 'param', 'help'], { compact: true, empty: '' });
}

const lblRow = (k: string, v: HTMLElement | string): HTMLElement => h('div', { class: 'fpl-kv' }, h('span', { class: 'fpl-k' }, k), h('span', { class: 'fpl-v' }, v));

function modeLine(target: string, actual: string): string {
  return target === actual ? actual : `! ${actual}`;
}

/** moduswissel: transparante select over het mode-label (target klein, actual groot) */
function modeBox(options: string[], get: () => { target: string; actual: string }, set: (m: string) => void): { el: HTMLElement; refresh: () => void } {
  const tgt = h('div', { class: 'fpl-mode-t' });
  const act = h('div', { class: 'fpl-mode-a' });
  const sel = h('select', { class: 'fpl-mode-sel', title: 'Change target mode', onchange: () => set(sel.value) }, ...options.map((m) => h('option', { value: m }, m)));
  return {
    el: h('div', { class: 'fpl-mode' }, tgt, act, sel),
    refresh: () => {
      const m = get();
      tgt.textContent = m.target;
      act.textContent = modeLine(m.target, m.actual);
      act.classList.toggle('abn', m.target !== m.actual);
      if (document.activeElement !== sel) sel.value = m.target;
    },
  };
}

// ------------------------------------------------------------ discreet (klep / motor)
function discreteFaceplate(app: App, d: DiscreteDevice): View {
  const pv = h('div', { class: 'fpl-pv' });
  const reject = h('div', { class: 'reject hidden' });
  const noPermit = h('div', { class: 'nopermit hidden' }, '⊘ No permit');
  const btns = ([0, 1] as const).map((v) =>
    h('button', { class: 'fpl-state', onclick: () => {
      const r = d.setSp(v);
      if (!r.ok) toast(r.reason ?? 'Write rejected', 'error');
      app.flag(`sp:${d.tag}`);
    } }, d.cfg.spNames[v]));
  const mode = modeBox(['AUTO', 'CAS', 'OOS'], () => ({ target: d.target, actual: d.actual }), (m) => { d.setMode(m as 'AUTO' | 'CAS' | 'OOS'); app.flag(`mode:${d.tag}`); });
  const accept = h('input', { type: 'checkbox', onchange: () => { d.accept = accept.checked; } });
  const limit = h('span');
  const elapsed = h('span');
  const state = h('span');
  const fail = h('span');
  const alist = alarmList(app, d.tag);
  const el = h('div', { class: 'faceplate fpl' },
    head(app, d.tag), pv, noPermit,
    h('div', { class: 'fpl-mid' }, h('div', { class: 'fpl-states' }, ...btns), mode.el),
    reject,
    h('label', { class: 'fpl-accept' }, accept, ' Accept'),
    h('div', { class: 'fpl-sec' }, 'State Transition'),
    lblRow('Time Limit', limit), lblRow('Elapsed Time', elapsed),
    h('div', { class: 'fpl-sec' }, 'Device State'), h('div', { class: 'fpl-state-txt' }, state),
    h('div', { class: 'fpl-sec' }, 'Fail Alarm'), h('div', { class: 'fpl-state-txt' }, fail),
    alist.el,
    shortcuts(app, d.tag, { detail: d.kindLabel === 'MOTOR' }));
  return {
    el,
    refresh: () => {
      const p = d.pv;
      pv.textContent = p === null ? 'IN TRANSIT' : d.cfg.pvNames[p];
      pv.className = 'fpl-pv' + (p === null ? ' transit' : '');
      btns.forEach((b, v) => {
        b.classList.toggle('sp', d.sp === v);
        b.disabled = d.target !== 'AUTO';
      });
      mode.refresh();
      accept.checked = d.accept;
      limit.textContent = `${d.cfg.timeLimit} s`;
      elapsed.textContent = `${d.elapsed.toFixed(1)} s`;
      state.textContent = d.deviceState;
      fail.textContent = d.failText;
      fail.className = d.failActive ? 'bad' : '';
      noPermit.classList.toggle('hidden', !d.noPermit);
      reject.classList.toggle('hidden', !d.lastReject);
      if (d.lastReject) reject.textContent = d.lastReject.text;
      alist.refresh();
    },
  };
}


// ------------------------------------------------------------ motor / pomp (DeltaV Live: STOP/START, LOCAL/REMOTE, Modelock Override, states)
function motorFaceplate(app: App, d: DiscreteDevice): View {
  const act = (f: () => { ok: boolean; reason?: string }) => { const r = f(); if (!r.ok) toast(r.reason ?? 'Write rejected', 'error'); app.flag(`sp:${d.tag}`); };
  const title = h('div', { class: 'mfp-state' });
  const stopB = h('button', { class: 'mfp-cmd stop', title: 'Stop the motor', onclick: () => act(() => d.setSp(0)) }, 'STOP');
  const startB = h('button', { class: 'mfp-cmd start', title: 'Start the motor', onclick: () => act(() => d.setSp(1)) }, 'START');
  const locB = h('button', { class: 'mfp-cmd loc', title: 'Toggle LOCAL / REMOTE', onclick: () => { d.local = !d.local; app.flag(`local:${d.tag}`); } }, 'LOCAL');
  const cur = h('span', { class: 'mfp-val' }), spd = h('span', { class: 'mfp-val' });
  const autoB = h('button', { class: 'mfp-mode', title: 'Set mode AUTO (operator control)', onclick: () => { d.setMode('AUTO'); app.flag(`mode:${d.tag}`); } }, 'AUTO');
  const casB = h('button', { class: 'mfp-mode', title: 'Set mode CAS (control from the sequence / equipment module)', onclick: () => { d.setMode('CAS'); app.flag(`mode:${d.tag}`); } }, 'CAS');
  const modeTxt = h('span', { class: 'mfp-modetxt' });
  const lock = h('input', { type: 'checkbox', onchange: () => { d.modelockOverride = lock.checked; app.flag(`modelock:${d.tag}`); } });
  const dev = h('div', { class: 'mfp-st' }), op = h('div', { class: 'mfp-st' }), fail = h('div', { class: 'mfp-st' });
  const reset = h('button', { class: 'mfp-reset', title: 'Reset the failure state / first-out', onclick: () => act(() => d.resetFail()) }, 'Reset');
  const owner = h('div', { class: 'mfp-owner' });
  const barFill = h('div', { class: 'mfp-barfill' }), barTxt = h('div', { class: 'mfp-bartxt' });
  const trend = h('div', { class: 'mfp-trend' }, h('div', { class: 'mfp-tscale' }, h('span', null, '1.0'), h('span', null, '-1.0')), h('div', { class: 'mfp-bar' }, barFill, barTxt));
  const alist = alarmList(app, d.tag);
  const el = h('div', { class: 'faceplate fpl mfp' },
    head(app, d.tag), title,
    stopB, startB, locB,
    h('div', { class: 'mfp-meters' }, h('div', null, h('span', { class: 'mfp-k' }, 'Current'), cur, h('span', { class: 'mfp-u' }, 'A')), h('div', null, h('span', { class: 'mfp-k' }, 'Speed'), spd, h('span', { class: 'mfp-u' }, 'RPM'))),
    h('div', { class: 'mfp-modes' }, modeTxt, autoB, casB),
    h('label', { class: 'mfp-lock' }, lock, ' Modelock Override'),
    h('div', { class: 'mfp-sec' }, 'Device State'), dev,
    h('div', { class: 'mfp-sec' }, 'Operation State'), op,
    h('div', { class: 'mfp-sec' }, 'Failure State'), h('div', { class: 'mfp-failrow' }, fail, reset),
    owner, trend,
    h('div', { class: 'mfp-alhead' }, h('span', null, 'Ack'), h('span', null, 'Alarm'), h('span', null, 'Help')),
    alist.el,
    shortcuts(app, d.tag, { detail: true }));
  return {
    el,
    refresh: () => {
      const pv = d.pv, failed = d.failActive, ilk = d.interlocked;
      const run = d.sp === 1;
      title.textContent = ilk ? 'INTERLOCKED' : failed ? 'FAILED' : pv === null ? (run ? 'STARTING' : 'STOPPING') : pv === 1 ? 'RUNNING' : 'STOPPED';
      title.className = 'mfp-state' + (failed || ilk ? ' bad' : pv === 1 ? ' run' : '');
      const canCmd = !d.local && (d.target === 'AUTO' || d.modelockOverride);
      stopB.disabled = !canCmd; startB.disabled = !canCmd;
      stopB.classList.toggle('on', d.sp === 0); startB.classList.toggle('on', d.sp === 1);
      locB.textContent = d.local ? 'LOCAL' : 'REMOTE';
      locB.classList.toggle('local', d.local);
      cur.textContent = d.current.toFixed(1); spd.textContent = d.speedRpm.toFixed(1);
      autoB.disabled = d.local; casB.disabled = d.local;
      autoB.classList.toggle('tgt', d.target === 'AUTO'); casB.classList.toggle('tgt', d.target === 'CAS');
      modeTxt.textContent = d.local ? 'LO' : d.actual === 'LO' ? 'LO' : d.target;
      lock.checked = d.modelockOverride;
      dev.textContent = ilk ? 'Interlocked' : failed ? 'Failed' : pv === null ? (run ? 'Starting' : 'Stopping') : pv === 1 ? 'Confirmed Running' : 'Confirmed Stopped';
      op.textContent = d.local || d.target === 'OOS' ? 'Tracking' : 'Normal';
      fail.textContent = failed ? (run ? 'Start confirm time' : 'Stop confirm time') : ilk ? 'Interlock active' : 'Clear';
      fail.classList.toggle('bad', failed || ilk);
      owner.textContent = `Owned by:   Unit: ${d.unit}`;
      barFill.style.height = pv === 1 ? '50%' : pv === 0 ? '50%' : '25%';
      barFill.style.top = pv === 1 ? '0' : '50%';
      barTxt.textContent = pv === 1 ? 'RUNNING' : pv === 0 ? 'STOPPED' : 'IN TRANSIT';
      alist.refresh();
    },
  };
}

// ------------------------------------------------------------ verticale balk met schaal, SP-marker en alarmgrenzen
function vbar(lo: number, hi: number, limits: { limit: number; param: string; priority: string }[]) {
  const fill = h('div', { class: 'fpl-fill' });
  const sp = h('div', { class: 'fpl-spmark', title: 'Setpoint' });
  const bar = h('div', { class: 'fpl-vbar' }, fill);
  for (const l of limits) {
    const m = h('div', { class: `fpl-lim ${l.priority.toLowerCase()}`, title: `${l.param} ${l.limit}` });
    m.style.bottom = ((l.limit - lo) / (hi - lo)) * 100 + '%';
    bar.append(m);
  }
  const scale = h('div', { class: 'fpl-vscale' }, h('span', null, String(hi)), h('span', null, String(lo)));
  const el = h('div', { class: 'fpl-vwrap' }, scale, bar, sp);
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  return {
    el, bar,
    set: (pv: number, spv?: number) => {
      fill.style.height = pct(pv) + '%';
      sp.style.display = spv === undefined ? 'none' : '';
      if (spv !== undefined) sp.style.bottom = `calc(${pct(spv)}% - 5px)`;
    },
  };
}

// ------------------------------------------------------------ analoge ingang
function aiFaceplate(app: App, a: AnalogInput): View {
  const pv = h('div', { class: 'fpl-pv num' });
  const bar = vbar(a.lo, a.hi, a.limits.specs);
  const trend = new TrendChart(app, penPaths(app, a.tag), { axes: false, height: 70, span: 600 });
  const alist = alarmList(app, a.tag);
  const el = h('div', { class: 'faceplate fpl' },
    head(app, a.tag),
    h('div', { class: 'fpl-vals' }, h('div', { class: 'fpl-val' }, pv, h('div', { class: 'fpl-eu' }, a.eu))),
    h('div', { class: 'fpl-mid' }, bar.el, h('div', { class: 'fpl-hint' }, 'Analog input – display only')),
    h('div', { class: 'fpl-trend' }, trend.el),
    alist.el, shortcuts(app, a.tag));
  return {
    el,
    refresh: () => {
      pv.textContent = fmt(a.pv, 1);
      pv.classList.toggle('bad', a.status === 'BAD');
      bar.set(a.pv);
      trend.draw();
      alist.refresh();
    },
    dispose: () => trend.dispose(),
  };
}

// ------------------------------------------------------------ PID
function pidFaceplate(app: App, p: Pid): View {
  const pv = h('div', { class: 'fpl-pv num' });
  const spField = new NumField(() => p.sp, (v) => { const r = p.setSp(v); if (!r.ok) toast(r.reason!, 'error'); else app.flag(`sp:${p.tag}`); },
    { width: 56, decimals: p.hi <= 100 ? 1 : 0, enabled: () => p.actual === 'AUTO' });
  const outField = new NumField(() => p.out, (v) => { const r = p.setOut(v); if (!r.ok) toast(r.reason!, 'error'); else app.flag(`out:${p.tag}`); },
    { width: 56, decimals: 1, enabled: () => p.actual === 'MAN' });
  outField.el.classList.add('fpl-out-in');
  const step = p.span / 100;
  const slew = (dir: number) => h('button', { class: 'fpl-slew', title: dir > 0 ? 'Increase SP' : 'Decrease SP', onclick: () => { const r = p.setSp(p.sp + dir * step); if (!r.ok) toast(r.reason!, 'error'); } }, dir > 0 ? '▲' : '▼');
  const modes: Mode[] = p.primary || p.casSpProvider ? ['AUTO', 'MAN', 'CAS', 'OOS'] : ['AUTO', 'MAN', 'OOS'];
  const mode = modeBox(modes, () => ({ target: p.target, actual: p.actual }), (m) => {
    const r = p.setMode(m as Mode);
    if (!r.ok) toast(r.reason!, 'error');
    app.flag(`mode:${p.tag}`);
  });
  const modeBtns = modes.map((m) => h('button', { title: `Set target mode ${m}`, onclick: () => { const r = p.setMode(m); if (!r.ok) toast(r.reason!, 'error'); app.flag(`mode:${p.tag}`); } }, m));
  const modeStack = h('div', { class: 'fpl-modestack' }, ...modeBtns);
  const bypass = p.primary ? h('input', { type: 'checkbox', onchange: () => p.setBypass(bypass!.checked) }) : null;
  const bar = vbar(p.lo, p.hi, p.limits.specs);
  // SP verslepen op de balk (SP slider)
  const dragSp = (e: PointerEvent) => {
    if (p.actual !== 'AUTO') return;
    const r = bar.bar.getBoundingClientRect();
    const f = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const res = p.setSp(p.lo + f * p.span);
    if (!res.ok) toast(res.reason!, 'error');
  };
  bar.bar.addEventListener('pointerdown', (e) => {
    bar.bar.setPointerCapture(e.pointerId);
    dragSp(e);
    const mv = (ev: PointerEvent) => dragSp(ev);
    const up = () => { bar.bar.removeEventListener('pointermove', mv); bar.bar.removeEventListener('pointerup', up); };
    bar.bar.addEventListener('pointermove', mv);
    bar.bar.addEventListener('pointerup', up);
  });
  bar.bar.title = 'Click or drag to set the setpoint (AUTO)';
  const outFill = h('div', { class: 'fpl-ofill' });
  const outBar = h('div', { class: 'fpl-hbar' }, outFill);
  const trend = new TrendChart(app, penPaths(app, p.tag), { axes: false, height: 70, span: 600 });
  const alist = alarmList(app, p.tag);
  const el = h('div', { class: 'faceplate fpl' },
    head(app, p.tag),
    h('div', { class: 'fpl-vals' },
      h('div', { class: 'fpl-val' }, pv, h('div', { class: 'fpl-eu' }, p.eu)),
      h('div', { class: 'fpl-val out' }, outField.el, h('div', { class: 'fpl-eu' }, '%'))),
    h('div', { class: 'fpl-mid pid' },
      h('div', { class: 'fpl-sp' }, slew(1), spField.el, slew(-1)),
      bar.el, modeStack),
    h('div', { class: 'fpl-hwrap' }, h('span', null, '0.0'), outBar, h('span', null, '100.0')),
    h('div', { class: 'fpl-trend' }, trend.el),
    bypass ? h('label', { class: 'fpl-accept' }, bypass, ' Cascade BYPASS') : null,
    h('div', { class: 'fpl-owner' }, 'Owned by: ', h('br'), `Unit: ${p.unit}`),
    alist.el, shortcuts(app, p.tag, { detail: true }));
  return {
    el,
    refresh: () => {
      pv.textContent = fmt(p.pv, 1);
      pv.classList.toggle('bad', p.pvBad);
      spField.refresh();
      outField.refresh();
      mode.refresh();
      modes.forEach((m, i) => { const b = modeBtns[i]; b.className = (p.target === m ? 'tgt ' : '') + (p.actual === m ? 'act' : '') + (p.actual === m && p.target !== p.actual ? ' abn' : ''); });
      if (bypass) bypass.checked = p.bypass;
      bar.set(p.pv, p.sp);
      outFill.style.width = Math.max(0, Math.min(100, p.out)) + '%';
      trend.draw();
      alist.refresh();
    },
    dispose: () => trend.dispose(),
  };
}

// ------------------------------------------------------------ Equipment Module
function emFaceplate(app: App, e: EquipmentModule): View {
  const target = h('div', { class: 'fpl-em-t' });
  const pv = h('div', { class: 'fpl-em-p' });
  const sel = h('select', { class: 'fpl-cmd' }, ...e.commandNames.map((c) => h('option', { value: c }, c)));
  const run = h('button', { class: 'fpl-btn', onclick: () => {
    const r = e.run(sel.value);
    if (!r.ok) toast(r.reason!, 'error');
    app.flag(`em:${sel.value}`);
  } }, 'Run');
  const restart = h('button', { class: 'fpl-btn wide', title: 'Aborts the running command and restarts it', onclick: () => {
    const r = e.restart();
    if (!r.ok) toast(r.reason!, 'error');
  } }, 'Restart Current Command');
  const st = h('span');
  const time = h('span');
  const err = h('span');
  const mx = h('span');
  const errText = h('div', { class: 'reject hidden' });
  const steps = h('ol', { class: 'emsteps' });
  const alist = alarmList(app, e.tag);
  const el = h('div', { class: 'faceplate fpl' },
    head(app, e.tag), target, pv,
    h('div', { class: 'fpl-sec' }, 'Run Command'),
    h('div', { class: 'fpl-runrow' }, sel, run), restart,
    h('div', { class: 'fpl-states-info' }, lblRow('State', st), lblRow('Time', time), lblRow('Error', err), lblRow('Max Time Expired', mx)),
    errText, steps, alist.el, shortcuts(app, e.tag));
  let sig = '';
  return {
    el,
    refresh: () => {
      target.textContent = e.target;
      pv.textContent = e.pv;
      st.textContent = e.state;
      time.textContent = e.time.toFixed(2);
      err.textContent = String(e.error);
      mx.textContent = String(e.maxTimeExpired);
      errText.classList.toggle('hidden', !e.errorText);
      errText.textContent = e.errorText;
      run.disabled = e.state === 'Running';
      const labels = e.stepLabels;
      const s2 = labels.map((x) => x.status).join(',') + e.state;
      if (s2 !== sig) {
        sig = s2;
        clear(steps);
        for (const l of labels) steps.append(h('li', { class: 'step ' + l.status }, l.label));
      }
      alist.refresh();
    },
  };
}

function row(label: string, value: Child): HTMLElement {
  return h('div', { class: 'kv' }, h('span', { class: 'k' }, label), h('span', { class: 'v' }, value));
}

// ------------------------------------------------------------ detail (motor interlocks)
export function buildMotorDetail(app: App, tag: string): View {
  const d = app.plant.dc(tag);
  const tbody = h('tbody');
  const state = h('span', { class: 'v strong' });
  const info = h('div', { class: 'fp-grid' });
  const reset = h('button', { class: 'tbtn primary', onclick: () => {
    const r = d.resetFirstOut();
    if (!r.ok) toast(r.reason!, 'error');
    else app.flag(`reset:${tag}`);
  } }, 'Reset');
  const el = h('div', { class: 'detail' },
    h('div', { class: 'detail-title' }, `${tag} – Detail`),
    info,
    h('table', { class: 'conds' },
      h('thead', null, h('tr', null, h('th', null, 'First out'), h('th', null, 'Permissive / interlock condition'), h('th', null, 'Active'), h('th', null, 'Bypass'))), tbody),
    h('div', { class: 'toolbar' }, reset, h('span', { class: 'hint' }, 'First-out is cleared with Reset once the conditions are no longer active. Bypass needs Supervisor privilege.')));
  const built = new Map<string, { tr: HTMLElement; fo: HTMLElement; act: HTMLElement; cb: HTMLInputElement }>();
  return {
    el,
    refresh: () => {
      if (!built.size) {
        for (const c of d.conditions) {
          const fo = h('td', { class: 'fo' });
          const act = h('td', null);
          const cb = h('input', { type: 'checkbox', onchange: () => { d.setBypass(c.id, cb.checked); app.flag('bypass'); } });
          const tr = h('tr', null, fo, h('td', { class: 'ctext' }, c.text), act, h('td', null, cb));
          tbody.append(tr);
          built.set(c.id, { tr, fo, act, cb });
        }
      }
      for (const c of d.conditions) {
        const b = built.get(c.id)!;
        const active = c.blocking() && !c.bypassed;
        b.tr.className = active ? 'active' : '';
        b.fo.textContent = d.firstOut === c.id ? '➤' : '';
        b.act.textContent = c.blocking() ? 'ACTIVE' : '—';
        b.cb.checked = c.bypassed;
        b.cb.disabled = !app.can('bypass');
        b.cb.title = app.can('bypass') ? '' : 'Bypass requires Supervisor privilege';
      }
      clear(info);
      info.append(
        row('PV', d.pv === null ? 'IN TRANSIT' : d.cfg.pvNames[d.pv]),
        row('SP', d.cfg.spNames[d.sp]),
        row('Device state', d.deviceState),
        row('Mode', d.target));
      void state;
    },
  };
}

// ------------------------------------------------------------ detail van een PID: Tuning (DeltaV Live: Gain, Reset, Rate, filters, limieten, structuur)
export function buildPidDetail(app: App, tag: string): View {
  const p = app.plant.pid(tag);
  const r = (k: string, v: string): HTMLElement => h('tr', null, h('td', { class: 'k' }, k), h('td', { class: 'v' }, v));
  const col = (rows: [string, string][]): HTMLElement => h('table', { class: 'det-tune' }, h('tbody', null, ...rows.map(([k, v]) => r(k, v))));
  const out = p.cfg.direct ? 'Increase to Close' : 'Increase to Open';
  const el = h('div', { class: 'detail' },
    h('div', { class: 'fpl-head' }, h('div', { class: 'fpl-tag' }, tag), h('div', { class: 'fpl-desc' }, p.description)),
    h('div', { class: 'fpl-sec' }, 'Tuning'),
    h('div', { class: 'det-tune-grid' },
      col([['Gain', fmt(p.cfg.kp, 2)], ['Reset', `${fmt(p.cfg.ti, 1)} s`], ['Rate', `${fmt(p.cfg.td ?? 0, 1)} s`], ['PV Filter TC', '0.0 s'], ['SP Filter TC', '0.00 s'], ['SP Rate UP', `${fmt(p.cfg.spRateUp ?? 0, 3)} EU/s`], ['SP Rate DN', `${fmt(p.cfg.spRateDn ?? 0, 3)} EU/s`]]),
      col([['Out Hi Lim', fmt(p.outHi, 1)], ['Out Lo Lim', fmt(p.outLo, 1)], ['ARW Hi Lim', fmt(p.outHi, 1)], ['ARW Lo Lim', fmt(p.outLo, 1)], ['SP Hi Lim', fmt(p.spMax, 3)], ['SP Lo Lim', fmt(p.spMin, 3)], ['I Deadband', fmt(p.cfg.deadband ?? 0, 3)]])),
    h('div', { class: 'det-structure' },
      h('div', null, h('b', null, p.cfg.onOff ? 'On/Off action with hysteresis' : (p.cfg.td ?? 0) > 0 ? 'PID action on error' : 'PI action on error')),
      h('div', null, `PID Action: ${p.cfg.direct ? 'Direct' : 'Reverse'}`),
      h('div', null, `PID Output: ${out}`),
      h('div', null, `Mode: target ${p.target}, actual ${p.actual}${p.primary ? ' · cascade secondary of ' + p.primary.tag : ''}`)),
    h('div', { class: 'hint' }, 'Tuning parameters are read-only for operators (engineer privilege required).'));
  return { el, refresh: () => {} };
}
