/**
 * Instructeursstation – regelunits in of buiten dienst (D-SPICE: blokstatus). Alleen een extra sectie in de
 * instructeurslade; de rest van de view is ongewijzigd.
 *
 *   In dienst    normaal
 *   Logica uit   de unitlogica (sequenties, vergrendelingen, schrijfacties naar het veld) loopt niet;
 *                metingen en regelaars van de unit rekenen verder
 *   Bevroren     ook de metingen, regelaars en toestellen van de unit staan stil: alle waarden blijven staan
 */
import type { Simulator } from '../controller/simulator';
import type { UnitStatus } from '../controller/unit';
import { h, toast } from './dom';

export interface UnitPanelHost {
  readonly sim: Simulator;
}

const LABEL: Record<UnitStatus, string> = { DYNAMIC: 'In dienst', OFF: 'Logica uit', FROZEN: 'Bevroren' };

export function buildUnitSection(host: UnitPanelHost): HTMLElement {
  const units = (): Simulator['world']['units'] => host.sim.world.units;
  const list = h('div', null);
  const note = h('div', { class: 'inst-note' });

  const fill = (): void => {
    const all = units().list();
    const out = all.filter((u) => u.status !== 'DYNAMIC');
    note.textContent = out.length
      ? `${out.length} van ${all.length} units buiten dienst: ${out.map((u) => `${u.name} (${LABEL[u.status].toLowerCase()})`).join(', ')}`
      : `Alle ${all.length} units in dienst. "Logica uit": sequenties, vergrendelingen en schrijfacties naar het veld stoppen; metingen en regelaars lopen door. "Bevroren": ook de metingen en regelaars van de unit blijven staan.`;
    list.replaceChildren(...all.map((u) => {
      const sel = h('select', {
        title: `${u.description} – ${u.modules.length} DCS-modules`,
        onchange: () => {
          const r = units().setStatus(u.name, sel.value as UnitStatus, 'INSTRUCTOR');
          if (r.ok) toast(`${u.name}: ${LABEL[sel.value as UnitStatus]}`, 'info');
          else toast(r.reason ?? 'Geweigerd', 'error');
          fill();
        },
      }, ...(['DYNAMIC', 'OFF', 'FROZEN'] as const).map((s) => h('option', { value: s, selected: u.status === s }, LABEL[s])));
      return h('div', { class: 'kv', title: u.description },
        h('span', { class: 'k', style: u.status === 'DYNAMIC' ? '' : 'color:#b91c1c;font-weight:700' }, u.name), sel);
    }));
  };

  const sec = h('details', { class: 'inst-grp', ontoggle: fill },
    h('summary', null, 'Regelunits in / buiten dienst'),
    note,
    list,
    h('div', { class: 'inst-row' },
      h('button', { class: 'ots-btn', onclick: () => {
        for (const u of units().list()) if (u.status !== 'DYNAMIC') units().setStatus(u.name, 'DYNAMIC', 'INSTRUCTOR');
        toast('Alle units in dienst', 'info');
        fill();
      } }, 'Alles in dienst'),
      h('button', { class: 'ots-btn', onclick: fill }, 'Vernieuwen')));
  fill();
  return sec;
}
