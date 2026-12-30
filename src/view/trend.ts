import { fmtTime } from '../model/control/clock';
import type { App } from './app';
import { clear, fmt, h, toast } from './dom';
import type { View } from './wm';

export const COLORS = ['#1565c0', '#2e7d32', '#c62828', '#ef6c00', '#6a1b9a', '#00838f', '#8d6e63', '#455a64'];

export function penPaths(app: App, moduleTag: string): string[] {
  const out: string[] = [];
  for (const p of app.plant.historian.params.values()) {
    if (p.module === moduleTag) out.push(p.path);
  }
  return out;
}

/** waarde op een as netjes opmaken: decimalen naargelang de spanne */
function axisFmt(v: number, span: number): string {
  const d = span >= 100 ? 0 : span >= 10 ? 1 : span >= 1 ? 2 : 3;
  const r = Number(v.toFixed(d));
  return (Object.is(r, -0) ? 0 : r).toFixed(d);
}

/**
 * Trendgrafiek met per schaal een eigen Y-as (in de kleur van de pen; pennen met dezelfde schaal en eenheid delen één as)
 * en een cursor: bewegen = waarden op dat tijdstip in een pop-up, klikken = cursor vastzetten / loslaten.
 */
export class TrendChart {
  readonly el: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ro: ResizeObserver;
  span: number;
  private axes: boolean;
  scales: Record<string, [number, number]>;
  dashed: Set<string>;
  /** leesbare pennamen voor de pop-up (standaard het historian-pad) */
  labels: Record<string, string>;
  /** cursor: relatieve x (0..1) bij hoveren, of een vast tijdstip na klikken */
  private hoverX: number | null = null;
  private pinnedT: number | null = null;
  private plot = { l: 0, t: 0, w: 1, h: 1, t0: 0, t1: 1 };

  constructor(
    private app: App,
    public paths: string[],
    opts: { axes?: boolean; height?: number; span?: number; scales?: Record<string, [number, number]>; dashed?: Set<string>; labels?: Record<string, string> } = {},
  ) {
    this.axes = opts.axes ?? true;
    this.scales = opts.scales ?? {};
    this.dashed = opts.dashed ?? new Set();
    this.labels = opts.labels ?? {};
    this.span = opts.span ?? 300;
    this.canvas = h('canvas', { class: 'trend-canvas', style: `height:${opts.height ?? 180}px` });
    this.el = h('div', { class: 'trend-box' }, this.canvas);
    this.ro = new ResizeObserver(() => this.draw());
    this.ro.observe(this.el);
    if (this.axes) {
      this.canvas.style.cursor = 'crosshair';
      this.canvas.addEventListener('mousemove', (e) => { this.hoverX = this.relX(e); if (this.pinnedT === null) this.draw(); });
      this.canvas.addEventListener('mouseleave', () => { this.hoverX = null; if (this.pinnedT === null) this.draw(); });
      this.canvas.addEventListener('click', (e) => {
        const x = this.relX(e);
        if (this.pinnedT !== null || x === null) this.pinnedT = null;
        else this.pinnedT = this.plot.t0 + x * (this.plot.t1 - this.plot.t0);
        this.draw();
      });
    }
  }

  private relX(e: MouseEvent): number | null {
    const r = this.canvas.getBoundingClientRect();
    const x = (e.clientX - r.left - this.plot.l) / this.plot.w;
    return x >= 0 && x <= 1 ? x : null;
  }

  private scaleOf(path: string): [number, number] {
    const meta = this.app.plant.historian.params.get(path);
    return this.scales[path] ?? [meta?.lo ?? 0, meta?.hi ?? 100];
  }

  /** assen: één per unieke (lo, hi, eenheid); idx = de pennen (kleurindex) op die as */
  private axisGroups(): { lo: number; hi: number; eu: string; idx: number[] }[] {
    const out: { lo: number; hi: number; eu: string; idx: number[] }[] = [];
    this.paths.forEach((path, i) => {
      const [lo, hi] = this.scaleOf(path);
      const eu = this.app.plant.historian.params.get(path)?.eu ?? '';
      const g = out.find((a) => a.lo === lo && a.hi === hi && a.eu === eu);
      if (g) g.idx.push(i); else out.push({ lo, hi, eu, idx: [i] });
    });
    return out;
  }

  draw(): void {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(120, Math.floor(rect.width));
    const ht = Math.max(60, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;
    if (this.canvas.width !== w * dpr || this.canvas.height !== ht * dpr) {
      this.canvas.width = w * dpr;
      this.canvas.height = ht * dpr;
    }
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, ht);

    const groups = this.axes ? this.axisGroups() : [];
    ctx.font = '10px system-ui, sans-serif';
    // breedte per as: langste label + ruimte
    const axW = groups.map((g) => {
      const span = g.hi - g.lo;
      const lab = [g.lo, g.hi, (g.lo + g.hi) / 2].map((v) => ctx.measureText(axisFmt(v, span)).width);
      return Math.max(30, Math.max(...lab, ctx.measureText(g.eu).width) + 10);
    });
    const padL = this.axes ? Math.max(42, axW.reduce((a, b) => a + b, 0) + 4) : 4;
    const padR = 8;
    const padT = this.axes ? 16 : 8;
    const padB = this.axes ? 20 : 4;
    const pw = Math.max(10, w - padL - padR);
    const ph = Math.max(10, ht - padT - padB);

    // Grid
    ctx.strokeStyle = '#dde3ea';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (ph * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();
    }

    const hist = this.app.plant.historian;
    const t1 = this.app.plant.clock.now();
    const t0 = t1 - this.span * 1000;
    this.plot = { l: padL, t: padT, w: pw, h: ph, t0, t1 };
    const [i0, i1] = hist.range(t0, t1);

    this.paths.forEach((path, idx) => {
      const meta = hist.params.get(path);
      const series = hist.series.get(path);
      if (!meta || !series) return;
      const [sLo, sHi] = this.scaleOf(path);
      const spanVal = sHi - sLo || 1;
      ctx.strokeStyle = COLORS[idx % COLORS.length];
      ctx.lineWidth = 1.6;
      ctx.setLineDash(this.dashed.has(path) ? [5, 4] : []);
      ctx.beginPath();
      let started = false;
      for (let i = i0; i < i1; i++) {
        const v = series[i];
        if (Number.isNaN(v)) {
          started = false;
          continue;
        }
        const x = padL + ((hist.times[i] - t0) / (this.span * 1000)) * pw;
        const norm = Math.max(0, Math.min(1, (v - sLo) / spanVal));
        const y = padT + ph * (1 - norm);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    });

    if (!this.axes) return;

    // Y-assen: van rechts (tegen de grafiek) naar links, elk in de kleur van zijn (eerste) pen
    let xr = padL - 2;
    groups.forEach((g, gi) => {
      const col = COLORS[g.idx[0] % COLORS.length];
      const x = xr;
      const span = g.hi - g.lo;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + ph); ctx.stroke();
      ctx.fillStyle = col;
      ctx.textAlign = 'right';
      for (let i = 0; i <= 4; i++) {
        const y = padT + (ph * i) / 4;
        ctx.beginPath(); ctx.moveTo(x - 3, y); ctx.lineTo(x, y); ctx.stroke();
        const v = g.hi - (span * i) / 4;
        ctx.fillText(axisFmt(v, span), x - 4, Math.min(padT + ph, Math.max(padT + 8, y + 3)));
      }
      ctx.fillText(g.eu, x - 2, padT - 5);
      // gedeelde as: kleurstreepjes van de andere pennen
      g.idx.slice(1).forEach((pi, k) => { ctx.fillStyle = COLORS[pi % COLORS.length]; ctx.fillRect(x - 3 - 6 * (k + 1), padT + ph + 3, 5, 3); });
      xr -= axW[gi];
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(fmtTime(t0), padL, ht - 5);
    const endTxt = fmtTime(t1);
    ctx.fillText(endTxt, padL + pw - ctx.measureText(endTxt).width, ht - 5);

    // cursor + pop-up
    if (this.pinnedT !== null && (this.pinnedT < t0 || this.pinnedT > t1)) this.pinnedT = null;
    const tc = this.pinnedT ?? (this.hoverX !== null ? t0 + this.hoverX * (t1 - t0) : null);
    if (tc === null || i1 <= i0) return;
    // dichtstbijzijnde sample (binair zoeken)
    let a = i0, b = i1 - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (hist.times[m] < tc) a = m; else b = m; }
    const si = Math.abs(hist.times[a] - tc) <= Math.abs(hist.times[b] - tc) ? a : b;
    const xc = padL + ((hist.times[si] - t0) / (t1 - t0)) * pw;
    ctx.strokeStyle = this.pinnedT !== null ? '#0f172a' : '#64748b';
    ctx.setLineDash(this.pinnedT !== null ? [] : [3, 3]);
    ctx.beginPath(); ctx.moveTo(xc, padT); ctx.lineTo(xc, padT + ph); ctx.stroke();
    ctx.setLineDash([]);
    const rows: { col: string; txt: string }[] = [{ col: '#0f172a', txt: fmtTime(hist.times[si]) + (this.pinnedT !== null ? '  (vast – klik om los te laten)' : '') }];
    this.paths.forEach((path, idx) => {
      const meta = hist.params.get(path);
      const v = hist.series.get(path)?.[si];
      if (!meta) return;
      const col = COLORS[idx % COLORS.length];
      const label = this.labels[path] ?? path.replace('/PID1/', '/').replace('/AI1/', '/').replace('.CV', '');
      const val = v === undefined || Number.isNaN(v) ? '–' : `${fmt(v, Math.abs(v) < 1 ? 3 : Math.abs(v) < 100 ? 2 : 1)} ${meta.eu}`;
      rows.push({ col, txt: `${label}: ${val}` });
      if (v !== undefined && !Number.isNaN(v)) {
        const [lo, hi] = this.scaleOf(path);
        const y = padT + ph * (1 - Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1))));
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(xc, y, 3, 0, Math.PI * 2); ctx.fill();
      }
    });
    ctx.font = '11px system-ui, sans-serif';
    const bw = Math.max(...rows.map((r) => ctx.measureText(r.txt).width)) + 24;
    const bh = rows.length * 15 + 8;
    let bx = xc + 10;
    if (bx + bw > w - 2) bx = xc - 10 - bw;
    bx = Math.max(2, bx);
    const by = padT + 2;
    ctx.fillStyle = 'rgba(255,255,255,0.94)';
    ctx.strokeStyle = '#94a3b8';
    ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh);
    rows.forEach((r, i) => {
      const y = by + 15 + i * 15;
      if (i > 0) { ctx.fillStyle = r.col; ctx.fillRect(bx + 6, y - 8, 10, 3); }
      ctx.fillStyle = i === 0 ? '#0f172a' : '#1e293b';
      ctx.fillText(r.txt, bx + (i > 0 ? 20 : 6), y);
    });
  }

  dispose(): void {
    this.ro.disconnect();
  }
}

export function buildPhv(app: App, presetModule?: string): View {
  const hist = app.plant.historian;
  const allPaths = [...hist.params.keys()];
  const selected = new Set<string>(
    presetModule ? penPaths(app, presetModule) : allPaths.slice(0, 4),
  );
  const chart = new TrendChart(app, [...selected], { axes: true, height: 220, span: 300 });

  const spanSel = h(
    'select',
    { onchange: () => { chart.span = Number(spanSel.value); chart.draw(); } },
    ...[
      ['60', '1 min'],
      ['300', '5 min'],
      ['900', '15 min'],
      ['3600', '1 hour'],
    ].map(([v, l]) => h('option', { value: v, selected: v === '300' }, l)),
  );

  // pennen: alleen de gekozen pennen als chips (✕ = weg) + één zoekveld om een pen toe te voegen (vroeger stonden hier
  // alle historian-tags als knoppen, waardoor de trend onder de vouw verdween)
  const short = (path: string) => path.replace('/PID1/', '/').replace('/AI1/', '/').replace('.CV', '');
  const penBar = h('div', { class: 'penbar' });
  const listId = `phv-pens-${Math.random().toString(36).slice(2, 8)}`;
  const datalist = h('datalist', { id: listId }, ...allPaths.map((path) => h('option', { value: short(path) })));
  const byShort = new Map(allPaths.map((path) => [short(path).toUpperCase(), path]));
  const add = h('input', {
    class: 'pen-add', list: listId, placeholder: '+ pen (tag)…', title: 'Add a pen (max 6): type a tag and pick a parameter',
    onchange: () => {
      const path = byShort.get(add.value.trim().toUpperCase());
      add.value = '';
      if (!path || selected.has(path)) return;
      if (selected.size >= 6) { toast('Max 6 pens'); return; }
      selected.add(path);
      update();
    },
  });
  const update = () => { chart.paths = [...selected]; rebuildPens(); chart.draw(); };
  const rebuildPens = () => {
    clear(penBar);
    [...selected].forEach((path, idx) => {
      penBar.append(h('span', { class: 'pen-chip', title: path, style: `border-color:${COLORS[idx % COLORS.length]}` },
        h('span', { class: 'pen-sw', style: `background:${COLORS[idx % COLORS.length]}` }), short(path),
        h('button', { class: 'pen-x', title: 'Remove pen', onclick: () => { selected.delete(path); update(); } }, '✕')));
    });
    penBar.append(add, datalist);
  };
  rebuildPens();

  const legendBody = h('tbody');
  const journalBody = h('tbody');

  const el = h(
    'div',
    { class: 'phv' },
    h('div', { class: 'toolbar' }, h('span', { class: 'k' }, 'Timespan:'), spanSel, penBar),
    chart.el,
    h(
      'table',
      { class: 'areas' },
      h('thead', null, h('tr', null, h('th', null, 'Color'), h('th', null, 'Parameter'), h('th', null, 'Value'), h('th', null, 'Units'))),
      legendBody,
    ),
    h('div', { class: 'diag-title', style: 'margin-top:8px' }, 'Event Journal (latest 15)'),
    h(
      'table',
      { class: 'areas' },
      h('thead', null, h('tr', null, h('th', null, 'Time'), h('th', null, 'Type'), h('th', null, 'Module'), h('th', null, 'Param'), h('th', null, 'State'), h('th', null, 'Details'))),
      journalBody,
    ),
  );

  return {
    el,
    refresh: () => {
      chart.draw();
      clear(legendBody);
      chart.paths.forEach((path, idx) => {
        const meta = hist.params.get(path);
        if (!meta) return;
        const swatch = h('span', {
          style: `display:inline-block;width:12px;height:12px;background:${COLORS[idx % COLORS.length]};border-radius:2px`,
        });
        legendBody.append(
          h('tr', null, h('td', null, swatch), h('td', null, path), h('td', null, fmt(meta.get(), 1)), h('td', null, meta.eu)),
        );
      });

      clear(journalBody);
      const recs = app.plant.journal.records.slice(-15).reverse();
      for (const r of recs) {
        journalBody.append(
          h('tr', null, h('td', null, fmtTime(r.time)), h('td', null, r.type), h('td', null, r.module), h('td', null, r.parameter), h('td', null, r.state), h('td', null, `${r.desc1} ${r.desc2}`.trim())),
        );
      }
    },
    dispose: () => chart.dispose(),
  };
}