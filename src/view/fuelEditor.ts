/**
 * Venster "Afvalsamenstelling" (overgenomen uit de modelmonitor van v0.1, nu in de DeltaV Live-shell):
 *  - welke afvalsoort gaat waar naartoe: bunkermengsel (apron feeder), vaten (C-01001), bakken medisch afval (C-01003/4)
 *  - per brandstof de berekende eigenschappen (LHV/HHV, stoichiometrische lucht, vocht, as, Cl, …)
 *  - samenstelling wijzigen: elementaire analyse (vast) of componenten (vloeibaar/gas), of "copy composition" uit een LHV
 * Wijzigingen werken meteen door in het model (FuelLibrary), ook tijdens bedrijf, en komen in het Event Journal.
 */
import type { App } from './app';
import { clear, fmt, h } from './dom';
import type { View } from './wm';
import { ELEMENTS, type Ultimate } from '../model/process/thermo/fuel';

export function buildFuelEditor(app: App, start?: string): View {
  const w = app.cat, lib = w.k.fuels, f = w.feed;
  const log = (param: string, value: string): void => {
    const p = w.plant;
    p.journal.add({ type: 'CHANGE', category: 'OPERATOR', area: p.ctx.area, node: p.ctx.node, unit: 'C-01005', module: 'FUELS', moduleDesc: 'Waste / fuel composition', parameter: param, state: value, desc1: app.role });
  };
  const solids = (): string[] => lib.list().filter((x) => x.spec.phase === 'solid').map((x) => x.spec.id);
  const label = (id: string): string => `${id} – ${lib.get(id).spec.name}`;

  // ── waar gaat welk afval naartoe ──
  const routing = h('div', { class: 'fe-sec' });
  const buildRouting = (): void => {
    clear(routing);
    const tot = Object.values(f.blend).reduce((a, b) => a + b, 0) || 1;
    const rows = solids().map((id) => {
      const i = h('input', { type: 'number', class: 'fe-num', min: 0, max: 100, step: 5, value: String(Math.round((100 * (f.blend[id] ?? 0)) / tot)) });
      return { id, i, row: h('tr', null, h('td', null, label(id)), h('td', null, i, ' %')) };
    });
    const apply = h('button', { class: 'ots-btn', onclick: () => {
      const b: Record<string, number> = {};
      for (const r of rows) { const v = Math.max(0, Number(r.i.value) || 0); if (v > 0) b[r.id] = v; }
      if (!Object.keys(b).length) return;
      f.blend = b;
      log('BUNKER_BLEND', Object.entries(b).map(([k, v]) => `${k} ${v}%`).join(', '));
      buildRouting();
    } }, 'Apply blend');
    const sel = (get: () => string, set: (v: string) => void, param: string) => {
      const s = h('select', { onchange: () => { set(s.value); log(param, s.value); } }, ...solids().map((id) => h('option', { value: id, selected: get() === id }, label(id))));
      return s;
    };
    routing.append(
      h('div', { class: 'fe-h' }, 'WASTE ROUTING (solid waste)'),
      h('div', { class: 'fe-sub' }, 'Bunker → apron feeder C-01002 (crane mix, mass-%)'),
      h('table', { class: 'fe-tab' }, h('tbody', null, ...rows.map((r) => r.row))), apply,
      h('div', { class: 'fe-row' }, h('span', { class: 'fe-k' }, 'Drums C-01001'), sel(() => f.drumFuel, (v) => (f.drumFuel = v), 'DRUM_FUEL')),
      h('div', { class: 'fe-row' }, h('span', { class: 'fe-k' }, 'Bins C-01003/C-01004'), sel(() => f.binFuel, (v) => (f.binFuel = v), 'BIN_FUEL')),
      h('div', { class: 'fe-note' }, 'Liquid lances (P&ID 0003) and the burner fuel train (P&ID 0005) are not yet on the HMI; their fuels (LHC, LLC, SLU, NG) can be edited below.'),
    );
  };

  // ── samenstelling per brandstof ──
  const sel = h('select', { onchange: () => show() }, ...lib.list().map((x) => h('option', { value: x.spec.id, selected: x.spec.id === (start ?? 'SW1') }, `${x.spec.id} – ${x.spec.name} (${x.spec.phase})`)));
  const props = h('div');
  const editor = h('div');
  const msg = h('div', { class: 'fe-warn' });
  const kv = (k: string, v: string) => h('tr', null, h('td', { class: 'fe-k' }, k), h('td', { class: 'fe-v' }, v));
  const show = (): void => {
    clear(props); clear(editor); msg.textContent = '';
    const x = lib.get(sel.value), sp = x.spec;
    const pct = (v: number) => `${fmt(100 * v, 2)} %`;
    props.append(h('table', { class: 'fe-tab props' }, h('tbody', null,
      kv('LHV (as received)', `${fmt(x.lhv / 1000, 2)} MJ/kg${sp.phase === 'gas' ? ` · ${fmt(x.lhvNm3 / 1000, 2)} MJ/Nm³` : ''}`),
      kv('HHV', `${fmt(x.hhv / 1000, 2)} MJ/kg${sp.hhvOverride ? ' (override)' : ''}`),
      kv('Stoich. air', sp.phase === 'gas' ? `${fmt(x.airStoichNm3PerNm3, 2)} Nm³/Nm³` : `${fmt(x.airStoichNm3, 2)} Nm³/kg · ${fmt(x.airStoichKg, 2)} kg/kg`),
      kv('Moisture / ash', `${pct(x.w.H2O)} / ${pct(x.w.ash)}`),
      kv('C / H / O', `${pct(x.w.C)} / ${pct(x.w.H)} / ${pct(x.w.O)}`),
      kv('N / S / Cl / F', `${pct(x.w.N)} / ${pct(x.w.S)} / ${pct(x.w.Cl)} / ${pct(x.w.F)}`),
      sp.phase === 'solid' ? kv('Volatiles / fixed C', `${pct(x.vol)} / ${pct(x.charC)}`) : kv('Molar mass', sp.phase === 'gas' ? `${fmt(x.mw, 2)} kg/kmol` : '–'),
      kv(sp.phase === 'solid' ? 'Bulk density' : 'Density', `${fmt(x.density, 0)} kg/m³`),
      sp.phase === 'solid' ? kv('Ash fusion T', `${fmt(x.ashFusionT, 0)} °C`) : kv('Feed T', `${fmt(x.T, 0)} °C`),
    )));
    const apply = (patch: Parameters<typeof lib.update>[1], what: string): void => {
      try { lib.update(sp.id, patch); log(`${sp.id}.${what}`, 'CHANGED'); show(); buildRouting(); } catch (e) { msg.textContent = `⚠ ${(e as Error).message}`; }
    };
    if (sp.basis === 'ultimate' && sp.ultimate) {
      const u = { ...sp.ultimate } as Ultimate;
      const sum = h('span', { class: 'fe-sum' });
      const upd = () => { const s = (Object.values(u) as number[]).reduce((a, b) => a + b, 0); sum.textContent = `Σ = ${fmt(s, 1)} %`; sum.classList.toggle('bad', Math.abs(s - 100) > 0.5); };
      const inputs = ([...ELEMENTS, 'H2O', 'ash'] as (keyof Ultimate)[]).map((k) => h('label', { class: 'fe-cell' }, h('span', null, k), h('input', { type: 'number', class: 'fe-num', step: 0.1, value: String(u[k]), oninput: (e: Event) => { u[k] = Number((e.target as HTMLInputElement).value); upd(); } })));
      upd();
      const fc = h('input', { type: 'number', class: 'fe-num', step: 0.5, value: String(sp.fixedCarbon ?? 0) });
      const dens = h('input', { type: 'number', class: 'fe-num', step: 10, value: String(sp.density ?? 400) });
      editor.append(
        h('div', { class: 'fe-h' }, 'ULTIMATE ANALYSIS (as received, mass-%)'),
        h('div', { class: 'fe-grid' }, ...inputs), sum,
        h('div', { class: 'fe-row' }, h('span', { class: 'fe-k' }, 'Fixed carbon [%]'), fc, h('span', { class: 'fe-k' }, 'Bulk density [kg/m³]'), dens),
        h('button', { class: 'ots-btn', onclick: () => apply({ ultimate: u, fixedCarbon: Number(fc.value), density: Number(dens.value) }, 'ULTIMATE') }, 'Apply composition'),
      );
      const iL = h('input', { type: 'number', class: 'fe-num', step: 0.1, value: String(Math.round(x.lhv / 100) / 10) });
      const iW = h('input', { type: 'number', class: 'fe-num', step: 1, value: String(sp.ultimate.H2O) });
      const iA = h('input', { type: 'number', class: 'fe-num', step: 1, value: String(sp.ultimate.ash) });
      editor.append(
        h('div', { class: 'fe-h' }, 'COPY COMPOSITION FROM LHV'),
        h('div', { class: 'fe-row' }, 'LHV', iL, 'MJ/kg · moisture', iW, '% · ash', iA, '%',
          h('button', { class: 'ots-btn', onclick: () => { try { lib.setFromLHV(sp.id, Number(iL.value), Number(iW.value), Number(iA.value)); log(`${sp.id}.FROM_LHV`, `${iL.value} MJ/kg`); show(); } catch (e) { msg.textContent = `⚠ ${(e as Error).message}`; } } }, 'Copy composition')),
      );
    } else if (sp.components) {
      const comps = sp.components.map((c) => ({ ...c }));
      const rows = h('tbody');
      const draw = (): void => {
        clear(rows);
        comps.forEach((c, i) => rows.append(h('tr', null,
          h('td', null, h('input', { class: 'fe-formula', value: c.formula, onchange: (e: Event) => (c.formula = (e.target as HTMLInputElement).value.trim()) })),
          h('td', null, h('input', { type: 'number', class: 'fe-num', step: 0.1, value: String(c.pct), onchange: (e: Event) => (c.pct = Number((e.target as HTMLInputElement).value)) })),
          h('td', null, c.name ?? ''),
          h('td', null, h('button', { class: 'ots-btn', title: 'Remove', onclick: () => { comps.splice(i, 1); draw(); } }, '×')))));
      };
      draw();
      editor.append(
        h('div', { class: 'fe-h' }, `COMPONENTS (${sp.phase === 'gas' ? 'mol' : 'mass'}-%)`),
        h('table', { class: 'fe-tab' }, h('thead', null, h('tr', null, h('th', null, 'Formula'), h('th', null, '%'), h('th', null, 'Name'), h('th', null, ''))), rows),
        h('div', { class: 'fe-row' },
          h('button', { class: 'ots-btn', onclick: () => { comps.push({ formula: 'H2O', pct: 0 }); draw(); } }, '+ component'),
          h('button', { class: 'ots-btn', onclick: () => apply({ components: comps.filter((c) => c.formula) }, 'COMPONENTS') }, 'Apply composition')),
      );
    }
    if (x.warnings.length) msg.textContent = '⚠ ' + x.warnings.join(' · ');
  };
  buildRouting();
  show();
  const el = h('div', { class: 'fe' }, routing,
    h('div', { class: 'fe-sec' }, h('div', { class: 'fe-h' }, 'COMPOSITION'), sel, props, editor, msg));
  return { el, refresh: () => {} };
}
