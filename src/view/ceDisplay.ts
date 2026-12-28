/**
 * Cause & effect display (zoals de "Cause and effect display" van een DCS/SIS-engineeringstation, en K-Spice
 * CauseAndEffectChart).
 *
 * Links de matrix: per oorzaak de live toestand, de toelichting (meetwaarde en grens) en het kruis per effect; de
 * first-out per effect; onderaan de toestand van elk effect. Rechts de uitleg bij de geselecteerde oorzaak of het
 * geselecteerde effect: waarom ze bestaat, wat het risico is bij een overbrugging, en het formulier om te inhiberen of
 * te overbruggen – altijd met een geschreven reden (wie, wanneer, waarom gaat naar het journaal). Daaronder het
 * register van alle actieve overbruggingen. Veiligheidsfuncties (noodstop, BMS, SIS) kunnen niet overbrugd worden.
 */
import type { App } from './app';
import type { DisplayDef } from './displays';
import type { CauseEffect } from '../model/control/ce';
import { h, makeStage, toast } from './dom';
import { title } from './draw';

const MIN_REASON = 10;

const mmss = (s: number): string => {
  const m = Math.floor(Math.max(0, s) / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min ${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')} s`;
};

export const ceDisplay: DisplayDef = {
  id: 'CE', nav: 'Cause & effect', title: 'CAUSE & EFFECT', level: 3, parent: 'FEED', unit: 'C-01005',
  build(app: App) {
    const W = 1600, H = 900;
    const { outer, stage } = makeStage(W, H);
    stage.append(title(this.title, W));
    const plant = app.plant;
    const list = (): CauseEffect[] => [...plant.causeEffects.values()];
    let ce: CauseEffect | undefined = list()[0];
    let sel: { kind: 'cause' | 'effect'; id: string } | null = null;

    const tabs = h('div', { class: 'ce-tabs' });
    const matrix = h('div', { class: 'ce-matrix' });
    const side = h('div', { class: 'ce-side' });
    const detail = h('div', { class: 'ce-detail' });
    const register = h('div', { class: 'ce-register' });
    side.append(h('div', { class: 'dvp-h' }, 'DETAILS AND EXPLANATION'), detail, h('div', { class: 'dvp-h' }, 'ACTIVE BYPASSES (INHIBITS AND OVERRIDES)'), register);
    stage.append(h('div', { class: 'ce-wrap' }, tabs, matrix), side);

    // ── matrix ────────────────────────────────────────────────────────────────────────────────────────────────────
    let rows: { id: string; tr: HTMLElement; state: HTMLElement; live: HTMLElement; inh: HTMLElement; cells: HTMLElement[] }[] = [];
    let effState: HTMLElement[] = [];
    let effHead: HTMLElement[] = [];
    let effTitle: HTMLElement | null = null;

    const buildTabs = (): void => {
      tabs.replaceChildren(...list().map((c) => h('button', { class: `ce-tab${c === ce ? ' on' : ''}`, onclick: () => { ce = c; sel = null; buildMatrix(); buildTabs(); } }, c.title)));
      if (!list().length) tabs.append(h('span', { class: 'ce-empty' }, 'No cause & effect matrices configured.'));
    };

    const buildMatrix = (): void => {
      matrix.replaceChildren();
      rows = []; effState = []; effHead = [];
      if (!ce) return;
      const c = ce;
      effTitle = h('div', { class: 'ce-title' }, c.description || c.title);
      const head = h('tr', null,
        h('th', { class: 'ce-no' }, '#'), h('th', { class: 'ce-cause' }, 'CAUSE'), h('th', { class: 'ce-live' }, 'LIVE / LIMIT'), h('th', { class: 'ce-st' }, 'STATE'), h('th', { class: 'ce-inh' }, 'INH'),
        ...c.effects.map((e, j) => {
          const th = h('th', { class: 'ce-eff', title: e.text, onclick: () => { sel = { kind: 'effect', id: e.id }; renderDetail(); } }, h('div', { class: 'ce-effid' }, `E${j + 1}`), h('div', { class: 'ce-efftxt' }, e.text));
          effHead.push(th);
          return th;
        }));
      const body = h('tbody');
      c.causes.forEach((cause, i) => {
        const state = h('td', { class: 'ce-st' });
        const live = h('td', { class: 'ce-live' });
        const inh = h('td', { class: 'ce-inh' }, cause.protected ? '🔒' : '');
        const cells = c.effects.map((e) => h('td', { class: 'ce-x' }, c.linked(cause.id, e.id) ? '×' : ''));
        const tr = h('tr', { class: 'ce-row', onclick: () => { sel = { kind: 'cause', id: cause.id }; renderDetail(); } },
          h('td', { class: 'ce-no' }, String(i + 1)), h('td', { class: 'ce-cause', title: cause.explain ?? '' }, cause.text), live, state, inh, ...cells);
        rows.push({ id: cause.id, tr, state, live, inh, cells });
        body.append(tr);
      });
      const foot = h('tr', { class: 'ce-foot' }, h('td', { colspan: 5, class: 'ce-footlbl' }, 'EFFECT STATE'),
        ...c.effects.map((e) => { const td = h('td', { class: 'ce-effst', onclick: () => { sel = { kind: 'effect', id: e.id }; renderDetail(); } }); effState.push(td); return td; }));
      matrix.append(effTitle, h('table', { class: 'ce-table' }, h('thead', null, head), body, h('tfoot', null, foot)),
        h('div', { class: 'ce-legend' }, 'Red = cause active and blocking · amber = active but inhibited (bypassed) · FO = first-out · 🔒 = safety function, cannot be bypassed · click a row or an effect for the explanation.'));
      renderDetail();
    };

    // ── uitleg en formulier ────────────────────────────────────────────────────────────────────────────────────────
    const reason = h('textarea', { class: 'ce-reason', rows: 3, placeholder: `Reason (required, at least ${MIN_REASON} characters): why, who agreed, until when …` });
    const act = h('button', { class: 'tbtn primary ce-act' });
    const actHint = h('div', { class: 'ce-hint' });
    reason.addEventListener('input', () => updateForm());

    const user = (): string => `${app.role}`;
    const updateForm = (): void => {
      if (!ce || !sel) return;
      const needs = act.dataset.needs === '1';
      act.disabled = needs && reason.value.trim().length < MIN_REASON;
      actHint.textContent = needs && act.disabled ? `Write a reason of at least ${MIN_REASON} characters to continue.` : '';
    };

    const renderDetail = (): void => {
      detail.replaceChildren();
      if (!ce || !sel) {
        detail.append(h('p', { class: 'ce-p dim' }, 'Select a cause (row) or an effect (column) to see why it exists, what it protects against and what a bypass means.'));
        return;
      }
      const c = ce;
      reason.value = '';
      if (sel.kind === 'cause') {
        const cause = c.causes.find((x) => x.id === sel!.id);
        if (!cause) return;
        const on = c.inhibited.has(cause.id);
        const note = c.notes.get(`inhibit:${cause.id}`);
        detail.append(
          h('div', { class: 'ce-dtitle' }, `CAUSE ${c.causes.indexOf(cause) + 1}: ${cause.text}`),
          cause.tag ? h('div', { class: 'ce-p dim' }, `Tag: ${cause.tag} · effects: ${c.effects.filter((e) => c.linked(cause.id, e.id)).map((e) => e.text).join('; ')}`) : '',
          h('div', { class: 'ce-sub' }, 'WHY THIS CAUSE EXISTS'),
          h('p', { class: 'ce-p' }, cause.explain ?? 'No explanation configured.'),
          h('div', { class: 'ce-sub' }, 'LIVE'),
          h('p', { class: `ce-p ${c.causeRaw(cause.id) ? 'bad' : 'ok'}`, 'data-live': cause.id }, cause.detail?.() ?? (c.causeRaw(cause.id) ? 'Active' : 'Normal')),
        );
        if (cause.protected) {
          detail.append(h('p', { class: 'ce-p ce-lock' }, '🔒 Safety function (emergency stop / BMS / SIS): cannot be inhibited. Remove the cause in the plant.'));
          return;
        }
        if (on) {
          detail.append(h('div', { class: 'ce-sub warn' }, 'INHIBITED'),
            h('p', { class: 'ce-p' }, `By ${note?.user || '?'}, ${mmss(c.time - (note?.time ?? c.time))} ago.`),
            h('p', { class: 'ce-p ce-quote' }, `“${note?.reason || '—'}”`));
          act.textContent = 'Remove inhibit';
          act.dataset.needs = '0';
          act.onclick = () => { c.setInhibit(cause.id, false, '', user()); toast(`${c.title}: inhibit ${cause.id} removed`); renderDetail(); renderRegister(); };
          detail.append(act, actHint);
        } else {
          detail.append(h('div', { class: 'ce-sub' }, 'INHIBIT THIS CAUSE'),
            h('p', { class: 'ce-p dim' }, 'The cause is then ignored by the logic. Only with a written reason; remove the inhibit as soon as possible.'),
            reason);
          act.textContent = 'Inhibit cause';
          act.dataset.needs = '1';
          act.onclick = () => {
            const r = reason.value.trim();
            if (r.length < MIN_REASON) return;
            if (c.setInhibit(cause.id, true, r, user())) toast(`${c.title}: cause ${cause.id} inhibited`, 'error');
            renderDetail(); renderRegister();
          };
          detail.append(act, actHint);
        }
      } else {
        const eff = c.effects.find((x) => x.id === sel!.id);
        if (!eff) return;
        const on = c.overridden.has(eff.id);
        const note = c.notes.get(`override:${eff.id}`);
        const fo = c.firstCause(eff.id);
        detail.append(
          h('div', { class: 'ce-dtitle' }, `EFFECT E${c.effects.indexOf(eff) + 1}: ${eff.text}`),
          h('div', { class: 'ce-sub' }, 'WHAT THIS EFFECT DOES'),
          h('p', { class: 'ce-p' }, eff.explain ?? 'No explanation configured.'),
          h('div', { class: 'ce-sub' }, 'LIVE'),
          h('p', { class: `ce-p ${c.effectActive(eff.id) ? 'bad' : 'ok'}`, 'data-eff': eff.id }, c.effectActive(eff.id) ? `ACTIVE – first-out: ${fo ?? '?'}` : on ? 'OVERRIDDEN – the effect is forced inactive' : 'Not active'),
        );
        if (eff.protected) {
          detail.append(h('p', { class: 'ce-p ce-lock' }, '🔒 Safety function: this effect cannot be overridden.'));
          return;
        }
        if (on) {
          detail.append(h('div', { class: 'ce-sub warn' }, 'OVERRIDDEN'),
            h('p', { class: 'ce-p' }, `By ${note?.user || '?'}, ${mmss(c.time - (note?.time ?? c.time))} ago.`),
            h('p', { class: 'ce-p ce-quote' }, `“${note?.reason || '—'}”`));
          act.textContent = 'Remove override';
          act.dataset.needs = '0';
          act.onclick = () => { c.setOverride(eff.id, false, '', user()); toast(`${c.title}: override ${eff.id} removed`); renderDetail(); renderRegister(); };
          detail.append(act, actHint);
        } else {
          const causes = c.causes.filter((x) => c.linked(x.id, eff.id) && !x.protected).length;
          detail.append(h('div', { class: 'ce-sub' }, 'OVERRIDE THIS EFFECT'),
            h('p', { class: 'ce-p dim' }, `The effect is forced inactive: ${causes} non-safety cause(s) no longer act on it. Safety causes keep acting through their own effects. Only with a written reason.`),
            reason);
          act.textContent = 'Override effect';
          act.dataset.needs = '1';
          act.onclick = () => {
            const r = reason.value.trim();
            if (r.length < MIN_REASON) return;
            if (c.setOverride(eff.id, true, r, user())) toast(`${c.title}: effect ${eff.id} overridden`, 'error');
            renderDetail(); renderRegister();
          };
          detail.append(act, actHint);
        }
      }
      updateForm();
    };

    // ── register ───────────────────────────────────────────────────────────────────────────────────────────────────
    const renderRegister = (): void => {
      register.replaceChildren();
      let n = 0;
      for (const c of list()) {
        for (const [key, note] of c.notes) {
          const [kind, id] = key.split(':');
          const item = kind === 'inhibit' ? c.causes.find((x) => x.id === id)?.text : c.effects.find((x) => x.id === id)?.text;
          n++;
          register.append(h('div', { class: 'ce-reg', onclick: () => { ce = c; buildTabs(); buildMatrix(); sel = { kind: kind === 'inhibit' ? 'cause' : 'effect', id }; renderDetail(); } },
            h('div', { class: 'ce-reg-h' }, `${c.title} · ${kind === 'inhibit' ? 'INHIBIT' : 'OVERRIDE'} · ${item ?? id}`),
            h('div', { class: 'ce-reg-m' }, `${note.user || '?'} · ${mmss(c.time - note.time)} ago`),
            h('div', { class: 'ce-reg-r' }, `“${note.reason}”`)));
        }
      }
      if (!n) register.append(h('p', { class: 'ce-p dim' }, 'No active bypasses.'));
    };

    // ── live bijwerken ─────────────────────────────────────────────────────────────────────────────────────────────
    let regKey = '';
    const update = (): void => {
      if (!ce) return;
      const c = ce;
      const fo = new Map(c.effects.map((e) => [e.id, c.firstCause(e.id)]));
      rows.forEach((r) => {
        const cause = c.causes.find((x) => x.id === r.id)!;
        const raw = c.causeRaw(r.id), inh = c.inhibited.has(r.id);
        r.tr.className = `ce-row${raw && !inh ? ' act' : ''}${raw && inh ? ' inhib' : ''}${sel?.kind === 'cause' && sel.id === r.id ? ' sel' : ''}`;
        r.state.textContent = raw ? (inh ? 'ACTIVE (INH)' : 'ACTIVE') : 'NORMAL';
        r.live.textContent = raw ? (cause.detail?.() ?? '') : '';
        r.live.title = r.live.textContent;
        r.inh.textContent = cause.protected ? '🔒' : inh ? 'INH' : '';
        c.effects.forEach((e, j) => {
          const linked = c.linked(r.id, e.id);
          r.cells[j].className = `ce-x${linked && raw && !inh ? ' hot' : ''}`;
          r.cells[j].textContent = linked ? (fo.get(e.id) === cause.text && c.effectActive(e.id) ? 'FO' : '×') : '';
        });
      });
      c.effects.forEach((e, j) => {
        const act = c.effectActive(e.id), ov = c.overridden.has(e.id);
        effState[j].className = `ce-effst${act ? ' act' : ov ? ' ovr' : ' ok'}`;
        effState[j].textContent = act ? 'ACTIVE' : ov ? 'OVERRIDDEN' : 'NOT ACTIVE';
        effHead[j].className = `ce-eff${sel?.kind === 'effect' && sel.id === e.id ? ' sel' : ''}${ov ? ' ovr' : ''}`;
      });
      const live = detail.querySelector<HTMLElement>('[data-live]');
      if (live && sel?.kind === 'cause') {
        const cause = c.causes.find((x) => x.id === sel!.id);
        if (cause) { const raw = c.causeRaw(cause.id); live.textContent = cause.detail?.() ?? (raw ? 'Active' : 'Normal'); live.className = `ce-p ${raw ? 'bad' : 'ok'}`; }
      }
      const le = detail.querySelector<HTMLElement>('[data-eff]');
      if (le && sel?.kind === 'effect') {
        const a = c.effectActive(sel.id), ov = c.overridden.has(sel.id);
        le.textContent = a ? `ACTIVE – first-out: ${c.firstCause(sel.id) ?? '?'}` : ov ? 'OVERRIDDEN – the effect is forced inactive' : 'Not active';
        le.className = `ce-p ${a ? 'bad' : 'ok'}`;
      }
      // register: tijden bijwerken (en opnieuw opbouwen als er iets bijkwam of wegging)
      const key = list().map((x) => [...x.notes.keys()].join(',')).join('|') + Math.floor(c.time / 10);
      if (key !== regKey) { regKey = key; renderRegister(); }
    };

    buildTabs();
    buildMatrix();
    renderRegister();
    update();
    return { el: outer, gems: [], update };
  },
};
