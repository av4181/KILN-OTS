/**
 * Modelmonitor – tijdelijke ingenieursweergave om het procesmodel in de browser te zien draaien
 * (geen DCS-HMI; die volgt met de DCS-laag uit HDPE-OTS).
 */
import { RotaryKilnPlant } from '../model/process/plant/plant';
import { BasicControl } from '../model/process/plant/basicControl';
import { ELEMENTS, type Ultimate } from '../model/process/thermo/fuel';

let p = new RotaryKilnPlant();
let c = new BasicControl(p);
c.enabled = false;
let running = false;
let busy = false;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ── trendbuffer ──
const TREND_N = 1800;
type Pt = { t: number; front: number; out: number; scc: number; o2: number; p: number };
let trend: Pt[] = [];

function fmtTime(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function stepSim(seconds: number): void {
  for (let k = 0; k < seconds; k++) {
    c.step(1);
    p.step(1);
    if (Math.floor(p.t) % 1 === 0) {
      const q = p.kpi;
      trend.push({ t: p.t, front: q.kilnFrontT, out: q.kilnOutT, scc: q.sccT, o2: q.sccO2wet, p: q.kilnPressure });
      if (trend.length > TREND_N) trend.shift();
    }
  }
}

// ── begintoestanden ──
function reset(): void {
  p = new RotaryKilnPlant();
  c = new BasicControl(p);
  trend = [];
}
$('btnCold').onclick = () => {
  if (busy) return;
  reset();
  c.enabled = false;
  buildControls();
  buildMalf();
  buildFuel();
  render();
};
$('btnNormal').onclick = () => {
  if (busy) return;
  reset();
  c.lanceSp.LHS = 300;
  c.on.kbu = true;
  c.on.sbu = true;
  p.preheat();
  busy = true;
  const total = 3 * 3600;
  const chunk = (): void => {
    stepSim(600);
    $('progress').textContent = `voorsimuleren ${Math.round((100 * p.t) / total)} %`;
    render();
    if (p.t < total) setTimeout(chunk, 0);
    else {
      busy = false;
      $('progress').textContent = '';
      buildControls();
      buildMalf();
      buildFuel();
    }
  };
  chunk();
};
$('btnRun').onclick = () => {
  running = !running;
  $('btnRun').textContent = running ? '❚❚ Pauze' : '▶ Start';
  $('btnRun').classList.toggle('on', running);
};

// ── bediening ──
function buildControls(): void {
  const el = $('controls');
  el.innerHTML = '';
  const chk = (label: string, get: () => boolean, set: (v: boolean) => void): void => {
    const d = document.createElement('div');
    d.className = 'row';
    const i = document.createElement('input');
    i.type = 'checkbox';
    i.checked = get();
    i.onchange = () => set(i.checked);
    const l = document.createElement('label');
    l.textContent = label;
    d.append(i, l);
    el.append(d);
  };
  const num = (label: string, get: () => number, set: (v: number) => void, unit: string, step = 1): void => {
    const d = document.createElement('div');
    d.className = 'row';
    const l = document.createElement('label');
    l.textContent = label;
    const i = document.createElement('input');
    i.type = 'number';
    i.step = String(step);
    i.value = String(get());
    i.onchange = () => set(Number(i.value));
    const u = document.createElement('span');
    u.textContent = unit;
    d.append(l, i, u);
    el.append(d);
  };
  chk('Basisregeling actief', () => c.enabled, (v) => (c.enabled = v));
  chk('ID-fan (PIC-2207)', () => c.on.idf, (v) => (c.on.idf = v));
  chk('KCA primaire lucht', () => c.on.kca, (v) => (c.on.kca = v));
  chk('SCA secundaire lucht', () => c.on.sca, (v) => (c.on.sca = v));
  chk('FGR rookgasrecirculatie', () => c.on.fgr, (v) => (c.on.fgr = v));
  chk('KBU steunbrander kiln', () => c.on.kbu, (v) => (c.on.kbu = v));
  chk('SBU steunbrander SCC', () => c.on.sbu, (v) => (c.on.sbu = v));
  chk('Kiln draaien', () => c.on.kiln, (v) => (c.on.kiln = v));
  chk('RAM-feeder', () => c.on.ram, (v) => (c.on.ram = v));
  chk('Ontslakker (WAC)', () => c.on.wac, (v) => (c.on.wac = v));
  num('Afvaldebiet (band)', () => p.ram.feedKgh, (v) => (p.ram.feedKgh = v), 'kg/h', 100);
  num('λ kiln (KCA)', () => c.lambdaKiln, (v) => (c.lambdaKiln = v), '', 0.1);
  num('Kiln toerental', () => c.kilnRpm, (v) => (c.kilnRpm = v), 'rpm', 0.05);
  num('PIC-2207 SP', () => c.pic2207.sp, (v) => (c.pic2207.sp = v), 'mbar', 0.1);
  num('QIC-2321 O2 SP', () => c.qic2321.sp, (v) => (c.qic2321.sp = v), '%', 0.5);
  num('TIC-2304B KBU SP', () => c.tic2304b.sp, (v) => (c.tic2304b.sp = v), '°C', 10);
  num('TIC-2312B SBU SP', () => c.tic2312b.sp, (v) => (c.tic2312b.sp = v), '°C', 10);
  for (const l of p.lances) num(`Lans ${l.tag} (${l.cfg.fuelId} → ${l.cfg.target})`, () => c.lanceSp[l.tag] ?? 0, (v) => (c.lanceSp[l.tag] = v), 'kg/h', 50);
  const b = document.createElement('button');
  b.textContent = 'Pakket 200 kg solventvat (PKG)';
  b.onclick = () => p.ram.addPackage('PKG', 200);
  el.append(b);
}

// ── malfuncties ──
function buildMalf(): void {
  const el = $('malf');
  el.innerHTML = '';
  const list = p.malfunctionList().filter((m) => m.defs.length);
  const selObj = document.createElement('select');
  const selId = document.createElement('select');
  const val = document.createElement('input');
  val.type = 'number';
  val.style.width = '80px';
  const btn = document.createElement('button');
  btn.textContent = 'Zet';
  for (const m of list) selObj.append(new Option(m.tag, m.tag));
  const fillIds = (): void => {
    selId.innerHTML = '';
    const m = list.find((x) => x.tag === selObj.value);
    for (const d of m?.defs ?? []) selId.append(new Option(d.label, d.id));
    fillVal();
  };
  const fillVal = (): void => {
    const m = list.find((x) => x.tag === selObj.value);
    const d = m?.defs.find((x) => x.id === selId.value);
    if (d) {
      val.min = String(d.min);
      val.max = String(d.max);
      val.step = String((d.max - d.min) / 100 || 1);
      val.value = String(p.malfunctionables().find((x) => x.tag === selObj.value)?.getMalfunction(d.id) ?? d.default);
    }
  };
  selObj.onchange = fillIds;
  selId.onchange = fillVal;
  btn.onclick = () => p.setMalfunction(selObj.value, selId.value, Number(val.value));
  const r1 = document.createElement('div');
  r1.className = 'row';
  r1.append(selObj);
  const r2 = document.createElement('div');
  r2.className = 'row';
  r2.append(selId);
  const r3 = document.createElement('div');
  r3.className = 'row';
  r3.append(val, btn);
  el.append(r1, r2, r3);
  fillIds();
}

// ── brandstofsamenstelling ──
function buildFuel(): void {
  const el = $('fuel');
  el.innerHTML = '';
  const sel = document.createElement('select');
  for (const f of p.fuels.list()) sel.append(new Option(`${f.spec.id} – ${f.spec.name}`, f.spec.id));
  const body = document.createElement('div');
  const show = (): void => {
    body.innerHTML = '';
    const f = p.fuels.get(sel.value);
    const info = document.createElement('div');
    info.className = 'row';
    info.innerHTML =
      `<b>LHV ${(f.lhv / 1000).toFixed(2)} MJ/kg</b>` +
      (f.spec.phase === 'gas' ? ` · ${(f.lhvNm3 / 1000).toFixed(2)} MJ/Nm³ · lucht ${f.airStoichNm3PerNm3.toFixed(2)} Nm³/Nm³` : ` · lucht ${f.airStoichKg.toFixed(2)} kg/kg`);
    body.append(info);
    if (f.spec.basis === 'ultimate' && f.spec.ultimate) {
      const u = { ...f.spec.ultimate } as Ultimate;
      const g = document.createElement('div');
      g.className = 'grid2';
      for (const k of [...ELEMENTS, 'H2O', 'ash'] as (keyof Ultimate)[]) {
        const r = document.createElement('div');
        r.className = 'row';
        const l = document.createElement('label');
        l.textContent = `${k} [m-%]`;
        const i = document.createElement('input');
        i.type = 'number';
        i.step = '0.1';
        i.value = String(u[k]);
        i.onchange = () => (u[k] = Number(i.value));
        r.append(l, i);
        g.append(r);
      }
      body.append(g);
      const ap = document.createElement('button');
      ap.textContent = 'Toepassen';
      ap.onclick = () => {
        try {
          p.fuels.update(f.spec.id, { ultimate: u });
        } catch (e) {
          alert((e as Error).message);
        }
        show();
      };
      body.append(ap);
      // copy composition
      const r = document.createElement('div');
      r.className = 'row';
      r.innerHTML = 'Uit LHV: ';
      const mk = (ph: string, v: number): HTMLInputElement => {
        const i = document.createElement('input');
        i.type = 'number';
        i.placeholder = ph;
        i.title = ph;
        i.value = String(v);
        i.style.width = '60px';
        return i;
      };
      const iL = mk('LHV MJ/kg', Math.round(f.lhv / 100) / 10);
      const iW = mk('vocht %', f.spec.ultimate.H2O);
      const iA = mk('as %', f.spec.ultimate.ash);
      const b = document.createElement('button');
      b.textContent = 'Copy composition';
      b.onclick = () => {
        p.fuels.setFromLHV(f.spec.id, Number(iL.value), Number(iW.value), Number(iA.value));
        show();
      };
      r.append(iL, document.createTextNode('MJ/kg '), iW, document.createTextNode('% vocht '), iA, document.createTextNode('% as '), b);
      body.append(r);
    } else if (f.spec.components) {
      const comps = f.spec.components.map((x) => ({ ...x }));
      for (const cp of comps) {
        const r = document.createElement('div');
        r.className = 'row';
        const fi = document.createElement('input');
        fi.value = cp.formula;
        fi.style.width = '90px';
        fi.onchange = () => (cp.formula = fi.value.trim());
        const pi = document.createElement('input');
        pi.type = 'number';
        pi.step = '0.1';
        pi.value = String(cp.pct);
        pi.onchange = () => (cp.pct = Number(pi.value));
        const l = document.createElement('span');
        l.textContent = `${f.spec.phase === 'gas' ? 'mol' : 'massa'}-% ${cp.name ?? ''}`;
        r.append(fi, pi, l);
        body.append(r);
      }
      const add = document.createElement('button');
      add.textContent = '+ component';
      add.onclick = () => {
        p.fuels.update(f.spec.id, { components: [...comps, { formula: 'H2O', pct: 0 }] });
        show();
      };
      const ap = document.createElement('button');
      ap.textContent = 'Toepassen';
      ap.onclick = () => {
        try {
          p.fuels.update(f.spec.id, { components: comps.filter((x) => x.formula) });
        } catch (e) {
          alert((e as Error).message);
        }
        show();
      };
      body.append(add, document.createTextNode(' '), ap);
    }
    if (f.warnings.length) {
      const w = document.createElement('div');
      w.className = 'warn';
      w.textContent = '⚠ ' + f.warnings.join(' · ');
      body.append(w);
    }
  };
  sel.onchange = show;
  el.append(sel, body);
  show();
}

// ── weergave ──
function renderKpi(): void {
  const q = p.kpi;
  const rows: [string, string, string, string?][] = [
    ['Thermische belasting (20 min)', q.thermalMWavg.toFixed(1), 'MW'],
    ['Kiln front TT-2201', p.num('145TT-2201').toFixed(0), '°C'],
    ['Kiln uitlaat TT-2301', p.num('145TT-2301').toFixed(0), '°C'],
    ['Kiln druk PT-2204', p.num('145PT-2204').toFixed(2), 'mbar', q.kilnPressure > 0 ? 'bad' : ''],
    ['Kiln λ / modus', `${q.kilnLambda > 20 ? '>20' : q.kilnLambda.toFixed(2)} ${q.kilnMode}`, '', q.kilnMode === 'REDU' ? 'bad' : 'ok'],
    ['Kiln O2 / CO uitlaat', `${q.kilnO2.toFixed(1)} / ${q.kilnCOppm.toFixed(0)}`, '% / ppm'],
    ['Vuurfront', q.flameFront.toFixed(1), 'm'],
    ['ε gas kiln voor / uitlaat (FDBR)', `${p.kiln.epsGas[0].toFixed(2)} / ${p.kiln.epsGas[p.kiln.n - 1].toFixed(2)}`, '-'],
    ['ε gas SCC · vlamfractie', `${p.scc.epsGas.toFixed(2)} · ${p.scc.flame.toFixed(2)}`, '-'],
    ['Vulling (bed / Brunner)', `${q.holdup.toFixed(1)} / ${q.holdingRateBrunner.toFixed(1)}`, '%'],
    ['Verblijftijd vaste stof', isFinite(q.residenceMin) ? q.residenceMin.toFixed(0) : '∞', 'min'],
    ['LOI bodemas', q.ashLOI.toFixed(1), '%', q.ashLOI > 5 ? 'bad' : ''],
    ['DC onder TT-2305', p.num('145TT-2305').toFixed(0), '°C'],
    ['SCC inlaat TT-2309', p.num('145TT-2309').toFixed(0), '°C'],
    ['SCC uitlaat TT-2322', p.num('145TT-2322').toFixed(0), '°C'],
    ['O2 SCC QT-2321', p.num('145QT-2321').toFixed(1), 'vol%'],
    ['CO SCC', q.sccCOppm.toFixed(1), 'ppm', q.sccCOppm > 50 ? 'bad' : ''],
    ['Verblijftijd SCC', q.sccResidence.toFixed(1), 's', p.sccCompliant(850) ? 'ok' : 'bad'],
    ['KCA FT-2214', p.num('145FT-2214').toFixed(0), 'Nm³/h'],
    ['SCA FT-2334', p.num('145FT-2334').toFixed(0), 'Nm³/h'],
    ['FGR FT-2336', p.num('145FT-2336').toFixed(0), 'Nm³/h'],
    ['Valse lucht (lekken)', q.leakNm3h.toFixed(0), 'Nm³/h'],
    ['Rookgas SCC', q.flueNm3h.toFixed(0), 'Nm³/h'],
    ['KBU gas / vlam', `${p.num('145FT-3002').toFixed(0)} / ${p.num('145BT-3025').toFixed(0)}`, 'Nm³/h / %'],
    ['SBU gas / vlam', `${p.num('145FT-3102').toFixed(0)} / ${p.num('145BT-3125').toFixed(0)}`, 'Nm³/h / %'],
    ['%LEL kiln (koud)', q.lelKiln.toFixed(0), '%', q.lelKiln > 25 ? 'bad' : ''],
    ['WAC niveau LT-2342', p.num('145LT-2342').toFixed(0), '%'],
    ['Mantel max.', q.shellMaxT.toFixed(0), '°C'],
    ['Kiln-neus', q.noseT.toFixed(0), '°C'],
    ['ID-fan snelheid', (100 * p.fIdf.speed).toFixed(0), '%'],
  ];
  $('kpi').innerHTML = rows.map(([a, v, u, cls]) => `<tr><td>${a}</td><td class="v ${cls ?? ''}">${v}</td><td class="u">${u}</td></tr>`).join('');
}

function axes(ctx: CanvasRenderingContext2D, w: number, h: number, ymin: number, ymax: number, xl: string): (y: number) => number {
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#ddd';
  ctx.fillStyle = '#66707a';
  ctx.font = '11px system-ui';
  const Y = (y: number): number => h - 24 - ((y - ymin) / (ymax - ymin)) * (h - 36);
  for (let y = ymin; y <= ymax; y += 200) {
    ctx.beginPath();
    ctx.moveTo(40, Y(y));
    ctx.lineTo(w - 8, Y(y));
    ctx.stroke();
    ctx.fillText(String(y), 4, Y(y) + 4);
  }
  ctx.fillText(xl, w / 2 - 40, h - 6);
  return Y;
}
const COL = { gas: '#d1495b', wall: '#1f5fa8', bed: '#8a6d1f', scc: '#2f7d32', o2: '#7b3fa0' };
function legend(ctx: CanvasRenderingContext2D, items: [string, string][]): void {
  let x = 50;
  for (const [t, c] of items) {
    ctx.fillStyle = c;
    ctx.fillRect(x, 6, 12, 3);
    ctx.fillStyle = '#333';
    ctx.fillText(t, x + 16, 11);
    x += ctx.measureText(t).width + 40;
  }
}
function renderProfile(): void {
  const cv = $<HTMLCanvasElement>('profile');
  const ctx = cv.getContext('2d')!;
  const w = cv.width;
  const h = cv.height;
  const Y = axes(ctx, w, h, 0, 1600, 'positie in de kiln (voorkant → uitlaat)');
  const k = p.kiln;
  const X = (i: number): number => 40 + ((i + 0.5) / k.n) * (w - 48);
  const line = (vals: number[], c: string): void => {
    ctx.strokeStyle = c;
    ctx.lineWidth = 2;
    ctx.beginPath();
    vals.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
    ctx.stroke();
  };
  line(Array.from(k.Tg), COL.gas);
  line(k.walls.map((x) => x.tFace), COL.wall);
  line(Array.from(k.Tb), COL.bed);
  // bedmassa als balkjes
  ctx.fillStyle = 'rgba(138,109,31,0.18)';
  for (let i = 0; i < k.n; i++) {
    const m = k.bedMass(i);
    const bh = Math.min(80, m / 6);
    ctx.fillRect(X(i) - 20, h - 24 - bh, 40, bh);
  }
  legend(ctx, [
    ['gas', COL.gas],
    ['wand (hot face)', COL.wall],
    ['bed', COL.bed],
    ['bedmassa (balk)', 'rgba(138,109,31,0.5)'],
  ]);
}
function renderTrend(): void {
  const cv = $<HTMLCanvasElement>('trend');
  const ctx = cv.getContext('2d')!;
  const w = cv.width;
  const h = cv.height;
  const Y = axes(ctx, w, h, 0, 1600, 'tijd (laatste 30 min) – O2 ×50, druk ×100 + 800');
  if (trend.length < 2) return;
  const t0 = trend[0].t;
  const t1 = trend[trend.length - 1].t;
  const X = (t: number): number => 40 + ((t - t0) / Math.max(1, t1 - t0)) * (w - 48);
  const line = (f: (q: Pt) => number, c: string): void => {
    ctx.strokeStyle = c;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    trend.forEach((q, i) => (i ? ctx.lineTo(X(q.t), Y(f(q))) : ctx.moveTo(X(q.t), Y(f(q)))));
    ctx.stroke();
  };
  line((q) => q.front, COL.wall);
  line((q) => q.out, COL.gas);
  line((q) => q.scc, COL.scc);
  line((q) => q.o2 * 50, COL.o2);
  line((q) => 800 + q.p * 100, '#444');
  legend(ctx, [
    ['kiln front', COL.wall],
    ['kiln uitlaat', COL.gas],
    ['SCC', COL.scc],
    ['O2 SCC', COL.o2],
    ['kiln druk', '#444'],
  ]);
}
function render(): void {
  $('clock').textContent = `t = ${fmtTime(p.t)}`;
  renderKpi();
  renderProfile();
  renderTrend();
}

// ── lus: elke 250 ms "snelheid × 0,25 s" simuleren ──
let acc = 0;
setInterval(() => {
  if (running && !busy) {
    acc += Number(($('speed') as HTMLSelectElement).value) / 4;
    const n = Math.floor(acc);
    acc -= n;
    try {
      stepSim(n);
    } catch (e) {
      running = false;
      $('btnRun').textContent = '▶ Start';
      alert(`Simulatiefout: ${(e as Error).message}`);
    }
  }
  if (!busy) render();
}, 250);

buildControls();
buildMalf();
buildFuel();
render();
