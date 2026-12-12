import { fmtTime } from '../model/control/clock';
import type { App } from './app';
import { clear, fmt, h } from './dom';
import { COLORS, TrendChart } from './trend';
import type { View } from './wm';

/**
 * Vaste trendgroepen per interessegebied (zoals de oorspronkelijke OTS): de operator kiest een gebied, geen losse tags.
 * Elke pen krijgt een eigen schaal (lo..hi) zodat verschillende eenheden in één venster leesbaar blijven; SP's zijn gestippeld.
 */
export interface Pen { tag: string; kind: 'AI' | 'PV' | 'SP' | 'OUT'; label: string; lo: number; hi: number }
export interface TrendGroup { id: string; title: string; note: string; span: number; pens: Pen[] }

const ai = (tag: string, label: string, lo: number, hi: number): Pen => ({ tag, kind: 'AI', label, lo, hi });
const pv = (tag: string, label: string, lo: number, hi: number): Pen => ({ tag, kind: 'PV', label, lo, hi });
const sp = (tag: string, label: string, lo: number, hi: number): Pen => ({ tag, kind: 'SP', label, lo, hi });

export const penPath = (p: Pen): string => (p.kind === 'AI' ? `${p.tag}/PV.CV` : `${p.tag}/${p.kind}`);

export const TREND_GROUPS: TrendGroup[] = [
  {
    id: 'KILN', title: 'Kiln H-02001', span: 3600,
    note: 'Uitlaattemperatuur (TICS-04002 PV/SP) met de split range-uitgang (> 50 % brander, < 50 % extra lucht), kilntemperatuur TIA-02001 en kilndruk.',
    pens: [pv('TICS-04002', 'T uitlaat', 0, 1400), sp('TICS-04002', 'SP', 0, 1400), ai('TIA-02001', 'T kiln (front)', 0, 1400), { tag: 'TICS-04002', kind: 'OUT', label: 'TICS OUT %', lo: 0, hi: 100 }, ai('PICS-02001', 'P kiln', -5, 5)],
  },
  {
    id: 'AIR', title: 'Primaire lucht F-02001', span: 1800,
    note: 'FICAS-02001 (SP uit FY-02001: afval en kiln-lansen × λ + extra lucht), ventilatortoerental SIC-02002, O2 ketel-uitlaat AIAS-08004.',
    pens: [pv('FICAS-02001', 'Lucht', 0, 25000), sp('FICAS-02001', 'SP lucht', 0, 25000), pv('SIC-02002', 'Toerental %', 0, 100), ai('AIAS-08004', 'O2 %', 0, 25), ai('PICAS-02004', 'P inlaat', -5, 20)],
  },
  {
    id: 'BURN', title: 'Brander B-02001', span: 1800,
    note: 'LFO-debiet, hoofdvlam (BI-05001), oliedruk vóór de blokkleppen en branderlucht FICAS-05004. Bij opstart: primaire lucht 9000 (spoelen), 3000 Nm³/h (ontsteken).',
    pens: [ai('FIA-05003', 'LFO kg/h', 0, 800), ai('BI-05001', 'Hoofdvlam', 0, 100), ai('PIAS-05005', 'P LFO', 0, 16), pv('FICAS-05004', 'Branderlucht', 0, 10000), pv('FICAS-02001', 'Primaire lucht', 0, 25000)],
  },
  {
    id: 'SCC', title: 'SCC I-04001 / brander B-04001', span: 3600,
    note: 'SCC-temperatuur TICAS-04001 (SP 1100 °C, ≥ 850 °C voor de voeding), LFO-debiet B-04001, branderlucht en O2 na de SCC.',
    pens: [pv('TICAS-04001', 'T SCC', 0, 1400), sp('TICAS-04001', 'SP', 0, 1400), ai('FIA-06003', 'LFO kg/h', 0, 800), pv('FICAS-06008', 'Branderlucht', 0, 10000), ai('AIAS-08004', 'O2 %', 0, 25)],
  },
  {
    id: 'FEED', title: 'Voeding C-01005', span: 3600,
    note: 'Chuteniveau en -gewicht (batch), chutetemperatuur, hydraulische druk en kilntemperatuur: elke push geeft een korte temperatuurdip/-piek.',
    pens: [ai('WIAS-01001', 'Gewicht chute', 0, 3000), ai('LIAS-01001', 'Niveau chute', 0, 100), ai('TIAS-01001', 'T chute', 0, 200), ai('PIA-01001', 'P hydr.', 0, 250), ai('TIA-02001', 'T kiln', 0, 1400)],
  },
  {
    id: 'RAM', title: 'RAM-ladingen vast afval → kiln', span: 1800,
    note: 'Elke duwslag van de RAM is een piek op WI-01005 (kg/h tijdens de slag); WQI-01005 houdt de massa van de laatste lading vast. Kijk naar wat volgt: kilndruk PICS-02001 (pyrolysegas), O2-dip en CO aan de kiln-uitlaat (AI-04011 / AI-04015) en de temperatuur aan de kilnvoorkant.',
    pens: [ai('WI-01005', 'Voeding kg/h (slag)', 0, 40000), ai('WQI-01005', 'Laatste lading kg', 0, 500), ai('PICS-02001', 'P kiln mbar', -5, 5), ai('AI-04011', 'O2 kiln-uitlaat %d', 0, 25), ai('AI-04015', 'CO kiln-uitlaat mg', 0, 2000), ai('TIA-02001', 'T kiln (front)', 0, 1400)],
  },
  {
    id: 'LANCES', title: 'Vloeistoflansen', span: 1800,
    note: 'Debieten van de lansen en de temperaturen die ze beïnvloeden: HCV (hoge stookwaarde) geeft een stijging aan de kilnvoorkant TIA-02001 en TICS-04002, LCV (lage stookwaarde, koelen) een daling. De brander (FIA-05003) neemt terug.',
    pens: [pv('FICA-05001', 'HCV L-02003A kg/h', 0, 400), pv('FICA-03002', 'LCV L-02001 kg/h', 0, 800), pv('FICA-06001', 'HCV L-04002A kg/h', 0, 400), ai('TIA-02001', 'T kiln (front)', 0, 1400), pv('TICS-04002', 'T kiln-uitlaat', 0, 1400), pv('TICAS-04001', 'T SCC', 0, 1400), ai('FIA-05003', 'LFO kiln kg/h', 0, 800)],
  },
  {
    id: 'ANALYSIS', title: 'Gasanalyse kiln-uitlaat / SCC-uitlaat', span: 3600,
    note: 'QT-04010 (kiln-uitlaat, ruw gas) en QT-04030 (SCC-uitlaat): O2 droog, CO, NO, SO2 en HCl in mg/Nm³ droog bij werkelijke O2. Dode tijd monsterleiding 20 s.',
    pens: [ai('AI-04011', 'O2 kiln %d', 0, 25), ai('AI-04031', 'O2 SCC %d', 0, 25), ai('AI-04015', 'CO kiln mg', 0, 2000), ai('AI-04035', 'CO SCC mg', 0, 200), ai('AI-04036', 'NO SCC mg', 0, 1000), ai('AI-04038', 'SO2 SCC mg', 0, 3000), ai('AI-04039', 'HCl SCC mg', 0, 5000)],
  },
];

/** Trendvenster met een groepskeuze, vaste pennen, tijdspanne en live-legenda. */
export function buildTrendGroups(app: App, start = 'KILN'): View {
  const hist = app.plant.historian;
  let grp = TREND_GROUPS.find((g) => g.id === start) ?? TREND_GROUPS[0];
  const chart = new TrendChart(app, [], { axes: true, height: 260, span: grp.span });
  const spanSel = h('select', { onchange: () => { chart.span = Number(spanSel.value); chart.draw(); } },
    ...[['300', '5 min'], ['900', '15 min'], ['3600', '1 uur'], ['7200', '2 uur'], ['21600', '6 uur'], ['43200', '12 uur']].map(([v, l]) => h('option', { value: v }, l)));
  const note = h('div', { class: 'tg-note' });
  const legend = h('tbody');
  const tabs = h('div', { class: 'penbar' });
  const apply = (g: TrendGroup): void => {
    grp = g;
    chart.paths = g.pens.map(penPath);
    chart.scales = Object.fromEntries(g.pens.map((p) => [penPath(p), [p.lo, p.hi] as [number, number]]));
    chart.dashed = new Set(g.pens.filter((p) => p.kind === 'SP').map(penPath));
    chart.span = g.span; spanSel.value = String(g.span);
    note.textContent = g.note;
    clear(tabs);
    for (const t of TREND_GROUPS) tabs.append(h('button', { class: 'tbtn' + (t === g ? ' on' : ''), onclick: () => { apply(t); chart.draw(); } }, t.title));
  };
  apply(grp);
  const el = h('div', { class: 'phv trendgroups' },
    h('div', { class: 'toolbar' }, h('span', { class: 'k' }, 'Tijdspanne:'), spanSel), tabs, note, chart.el,
    h('table', { class: 'areas' }, h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'Pen'), h('th', null, 'Waarde'), h('th', null, 'Schaal'))), legend));
  return {
    el,
    refresh: () => {
      chart.draw();
      clear(legend);
      grp.pens.forEach((p, i) => {
        const m = hist.params.get(penPath(p));
        legend.append(h('tr', null,
          h('td', null, h('span', { style: `display:inline-block;width:12px;height:12px;background:${COLORS[i % COLORS.length]};border-radius:2px${p.kind === 'SP' ? ';opacity:.6' : ''}` })),
          h('td', null, `${p.label} (${p.tag}${p.kind === 'SP' ? ' SP' : ''})`), h('td', null, m ? `${fmt(m.get(), Math.abs(m.get()) < 1 ? 3 : 1)} ${m.eu}` : '–'), h('td', null, `${p.lo}…${p.hi}`)));
      });
      void fmtTime;
    },
    dispose: () => chart.dispose(),
  };
}
