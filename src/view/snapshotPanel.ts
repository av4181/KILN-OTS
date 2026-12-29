/**
 * Instructeursstation – snapshots, startcondities en modelstatus (D-SPICE Control | Snapshots, Overview | P/F Networks).
 * Alleen een extra sectie in de instructeurslade; de rest van de view is ongewijzigd.
 */
import type { Simulator } from '../controller/simulator';
import { h, toast } from './dom';

const mmss = (s: number): string => {
  const t = Math.max(0, Math.round(s));
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  return `${hh ? `${hh}:` : ''}${String(mm).padStart(hh ? 2 : 1, '0')}:${String(t % 60).padStart(2, '0')}`;
};

export interface SnapshotPanelHost {
  readonly sim: Simulator;
  /** na laden: schermen bijwerken (pauzeknop, waarden) */
  afterLoad(): void;
  logInstructor(what: string, value: string): void;
}

export function buildSnapshotSection(host: SnapshotPanelHost): HTMLElement {
  const plant = (): Simulator['world']['plant'] => host.sim.world.plant;
  const snapSel = h('select', { class: 'inst-wide' });
  const icSel = h('select', { class: 'inst-wide' });
  const icName = h('input', { type: 'text', placeholder: 'naam startconditie', value: 'IC-1' });
  const icProt = h('input', { type: 'checkbox' });
  const autoSel = h('select', {
    onchange: () => { plant().snapshots.autoInterval = Number(autoSel.value); host.logInstructor('Auto-snapshot interval', `${autoSel.value} s`); },
  }, ...[0, 60, 300, 600, 1800].map((s) => h('option', { value: String(s), selected: plant().snapshots.autoInterval === s }, s ? `elke ${s / 60} min` : 'uit')));
  const status = h('div', { class: 'inst-note' });

  const fill = (): void => {
    const sn = plant().snapshots;
    snapSel.replaceChildren(...sn.list().map((s) => h('option', { value: String(s.id) }, `#${s.id} ${s.kind === 'auto' ? 'auto' : s.name} – t ${mmss(s.elapsed)}`)));
    icSel.replaceChildren(...sn.initialConditions().map((s) => h('option', { value: String(s.id) }, `${s.name}${s.protected ? ' 🔒' : ''} – t ${mmss(s.elapsed)}`)));
    const nets = plant().networks.list().map((n) => `${n.name}: ${n.converged ? 'OK' : 'NIET GECONVERGEERD'} (${n.iterations} it., ${n.residual.toExponential(1)} kg/s${n.failures ? `, ${n.failures}× fout` : ''})`);
    const bad = plant().solvers.list().filter((e) => e.failures > 0).map((e) => `${e.solver} ${e.failures}×`);
    const solvers = `solvers: ${bad.length ? `NIET GECONVERGEERD ${bad.join(', ')}` : 'OK'}`;
    status.textContent = `Model ${plant().frozen ? 'BEVROREN' : 'loopt'} · ${plant().model.blocks().length} blokken · ${nets.join(' · ')} · ${solvers}`;
  };
  const act = (label: string, fn: () => string): void => {
    try {
      const msg = fn();
      host.logInstructor(label, msg);
      toast(msg);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    fill();
  };
  const load = (id: number): string => {
    const s = host.sim.loadSnapshot(id);
    host.afterLoad();
    return `${s.name} geladen (t ${mmss(s.elapsed)}) – model bevroren, druk op Resume`;
  };
  const btn = (label: string, fn: () => string) => h('button', { class: 'ots-btn', onclick: () => act(label, fn) }, label);
  const fileIn = h('input', {
    type: 'file', accept: '.json', class: 'hidden',
    onchange: async () => {
      const f = fileIn.files?.[0];
      if (!f) return;
      const txt = await f.text();
      act('Startconditie importeren', () => `${plant().snapshots.importJson(txt, f.name.replace(/\.json$/, '')).name} geïmporteerd`);
      fileIn.value = '';
    },
  });
  const download = (): string => {
    const id = Number(icSel.value || snapSel.value);
    if (!id) throw new Error('geen snapshot gekozen');
    const json = plant().snapshots.exportJson(id);
    const a = h('a', { href: URL.createObjectURL(new Blob([json], { type: 'application/json' })), download: `kiln-ots-${id}.json` });
    a.click();
    return `snapshot #${id} bewaard als bestand`;
  };

  const sec = h('details', { class: 'inst-grp', open: true, ontoggle: fill },
    h('summary', null, 'Snapshots en startcondities'),
    status,
    h('div', { class: 'inst-row' },
      btn('Snapshot nu', () => `snapshot #${host.sim.snapshot('Manual').id} genomen`),
      btn('Terug 1 min', () => { const s = host.sim.backtrack(60); host.afterLoad(); return s ? `teruggespoeld naar t ${mmss(s.elapsed)}` : 'geen snapshot van ≥ 1 min oud'; }),
      btn('Terug 5 min', () => { const s = host.sim.backtrack(300); host.afterLoad(); return s ? `teruggespoeld naar t ${mmss(s.elapsed)}` : 'geen snapshot van ≥ 5 min oud'; })),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Automatisch'), autoSel),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Ringbuffer'), snapSel),
    h('div', { class: 'inst-row' }, btn('Snapshot laden', () => load(Number(snapSel.value)))),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Startcondities'), icSel),
    h('div', { class: 'inst-row' },
      btn('IC laden', () => load(Number(icSel.value))),
      btn('Als bestand', download),
      h('button', { class: 'ots-btn', onclick: () => fileIn.click() }, 'Bestand inlezen'), fileIn),
    h('div', { class: 'inst-row' }, icName, h('label', { class: 'inst-chk' }, icProt, ' beschermd'),
      btn('Huidige toestand als IC', () => `startconditie ${plant().snapshots.saveIc(icName.value.trim() || 'IC', icProt.checked).name} bewaard`)),
  );
  fill();
  return sec;
}
