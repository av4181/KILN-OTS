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
const out = (tag: string, label: string): Pen => ({ tag, kind: 'OUT', label, lo: 0, hi: 100 });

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
    pens: [ai('WI-01005', 'Voeding kg/h (slag)', 0, 80000), ai('WQI-01005', 'Laatste lading kg', 0, 500), ai('PICS-02001', 'P kiln mbar', -5, 5), ai('AI-04011', 'O2 kiln-uitlaat %d', 0, 25), ai('AI-04015', 'CO kiln-uitlaat mg', 0, 2000), ai('TIA-02001', 'T kiln (front)', 0, 1400)],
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
  {
    id: 'BFW', title: 'Voedingswater T-07001 / P-07005', span: 3600,
    note: 'Waterbuffer T-07001 (LICAS-07001 → demiwater LCV-07001, retourcondensaat), persdruk van de voedingswaterpompen PIAS-07012 (AL → reservepomp start) en het voedingswaterdebiet naar de ketel. Bij opstart: eerst T-07001 en de ontgasser op niveau, dan P-07005A.',
    pens: [pv('LICAS-07001', 'Niveau T-07001 %', 0, 100), sp('LICAS-07001', 'SP', 0, 100), out('LICAS-07001', 'LCV-07001 %'), ai('FI-07CR', 'Condensaat t/h', 0, 25), ai('PIAS-07012', 'P pers barg', 0, 80), ai('FI-07001', 'Voedingswater t/h', 0, 25), ai('TI-07007', 'T voedingswater', 0, 200)],
  },
  {
    id: 'DA', title: 'Ontgasser DA-07001', span: 3600,
    note: 'Niveau (LICAS-07003 → LCV-07002 uit T-07001), druk (PICA-07007 → pegging PCV-07002) en temperatuur (TICA-07006 → TCV-07003). Bij het opwarmen stijgt het niveau ook zonder suppletie: de verwarmingsstoom condenseert en het water zet uit. Opgeloste O2 zakt pas boven ~100 °C.',
    pens: [pv('LICAS-07003', 'Niveau mm', -800, 800), sp('LICAS-07003', 'SP niveau', -800, 800), out('LICAS-07003', 'LCV-07002 %'), pv('PICA-07007', 'P barg', -1, 2), pv('TICA-07006', 'T °C', 0, 150), sp('TICA-07006', 'SP T', 0, 150), ai('QI-07O2', 'O2 ppb', 0, 200)],
  },
  {
    id: 'DRUM', title: 'Stoomtrommel G-08001', span: 1800,
    note: 'Driepuntsregeling: LICAS-08002 (PV/SP/uitgang) → FIC-07001 (voedingswater) met het stoomdebiet FY-08001 als voorwaartskoppeling. LICAS-08001 is de tweede transmitter (SIS). Kijk naar shrink en swell bij drukwijzigingen: het niveau beweegt eerst de verkeerde kant op.',
    pens: [pv('LICAS-08002', 'Niveau mm', -400, 400), sp('LICAS-08002', 'SP', -400, 400), ai('LICAS-08001', 'LT-08001 mm', -400, 400), out('LICAS-08002', 'LICAS uit %'), pv('FIC-07001', 'Voedingswater t/h', 0, 25), sp('FIC-07001', 'SP voedingsw.', 0, 25), ai('FY-08001', 'Stoom t/h', 0, 25), ai('PT-08001B', 'P trommel barg', 0, 60)],
  },
  {
    id: 'BOILER', title: 'Ketel B-08001 opstart', span: 7200,
    note: 'Op druk brengen: de trommeltemperatuur TI-08DRUM volgt de verzadiging; houd de opwarmsnelheid beperkt (dikwandige trommel). PICAS-08001B: uitgang 0–50 % = PCV-08001 (export), 50–100 % = afblaas PCV-08002. Zonder warmte uit de SCC (TI-08001) stijgt de druk niet, ook niet in AUTO.',
    pens: [pv('PICAS-08001B', 'P trommel barg', 0, 60), sp('PICAS-08001B', 'SP', 0, 60), out('PICAS-08001B', 'PICAS uit %'), ai('TI-08DRUM', 'T trommel', 0, 300), ai('TI-08001', 'T gas inlaat', 0, 1400), ai('TIAS-08011', 'T gas uitlaat', 0, 600), ai('FY-08001', 'Stoom t/h', 0, 25), ai('PIC-08008', 'P net barg', 0, 60)],
  },
  {
    id: 'QUENCH', title: 'Quench T-09001', span: 1800,
    note: 'EV-cooler: inlaattemperatuur TIA-09001, uitlaat TICA-09006 met de TCV-opening, totaal lanswater, persdruk PICAS-09014 (spillback PCV-09001), luchtdruk PIA-09004, niveau T-09002 en de SIS-meting TIAS-09008 (SHH 260 °C → noodschoorsteen).',
    pens: [ai('TIA-09001', 'T inlaat', 0, 500), pv('TICA-09006', 'T uitlaat', 100, 300), sp('TICA-09006', 'SP', 100, 300), out('TICA-09006', 'TCV %'), ai('FICA-09005', 'water lans 1 t/h', 0, 3), pv('PICAS-09014', 'persdruk barg', 0, 12), ai('LIAS-09001', 'niveau T-09002 %', 0, 100), ai('TIAS-09008', 'TIAS SIS', 0, 400)],
  },
  {
    id: 'RESIDUE', title: 'Reactor & reststoffen', span: 3600,
    note: 'Recirculatie F-10002 (PIAS-10002, FI-10002) en transport naar de silo F-10001 (PIAS-10001, FI-10001), siloniveau en -gewicht, trechtertemperatuur en het stof na het filter. Een stijgende transportdruk wijst op een verstopping (AH → lijnfout).',
    pens: [ai('PIAS-10002', 'p recirc mbarg', 0, 1500), ai('FI-10002', 'recirc t/h', 0, 3), ai('PIAS-10001', 'p silo mbarg', 0, 1500), ai('FI-10001', 'naar silo t/h', 0, 5), ai('LI-10004', 'silo %', 0, 100), ai('WT-10001', 'silo t', 0, 100), ai('TI-10001', 'T trechter', 0, 250), ai('AIA-46043', 'stof na filter', 0, 50)],
  },
  {
    id: 'FGT', title: 'Rookgasreiniging', span: 3600,
    note: 'EV-cooler T-09001: TICA-09006 → TCV-09001…09004 (lanswater), droge reactor (bicarbonaat in CAS op SOx na het filter), ΔP doekenfilter (zaagtand van de pulse-jet-reiniging), pH van de scrubber en de emissies aan de schouw (mg/Nm³ droog, 7 % O2).',
    pens: [pv('TICA-09006', 'T EV-cooler uit', 100, 300), out('TICA-09006', 'TCV lansen %'), ai('FI-46031', 'Bicarbonaat kg/h', 0, 1200), ai('AI-46032', 'SOx na filter', 0, 3000), ai('PDIS-11007', 'ΔP filter mbar', 0, 30), pv('AICA-12004', 'pH scrubber', 0, 14), ai('AI-14006', 'HCl schouw', 0, 20), ai('AI-14005', 'SO2 schouw', 0, 100)],
  },
  {
    id: 'EMIS', title: 'Emissies (na filter / schouw)', span: 3600,
    note: 'Na het doekenfilter: HCl (AI-16030 → AIC-16030 corrigeert de kalkdosering FIC-16021) en SOx (AI-46032 → AIC-46032 → bicarbonaat FI-46031). Aan de schouw: stof, HCl, SO2 en CO in mg/Nm³ droog bij 7 % O2. Wat het filter doorlaat, vangt de natte scrubber grotendeels op.',
    pens: [ai('AI-16030', 'HCl na filter', 0, 500), pv('FIC-16021', 'Kalk kg/h', 0, 300), ai('AI-46032', 'SOx na filter', 0, 3000), ai('FI-46031', 'Bicarbonaat kg/h', 0, 1200), ai('AI-14001', 'Stof schouw', 0, 30), ai('AI-14006', 'HCl schouw', 0, 20), ai('AI-14005', 'SO2 schouw', 0, 100), ai('AI-14004', 'CO schouw', 0, 100)],
  },
  {
    id: 'SCRUB', title: 'Scrubber: pH en spui', span: 3600,
    note: 'pH (AICA-12004) → NaOH-pomp (FIA-12002): zuur gas (HCl, SO2) verlaagt de pH, NaOH neutraliseert. Geleidbaarheid (AIC-12002) → spuidebiet FIC-12005 (cascade): opgeloste zouten worden afgevoerd naar T-09002, de quenchwatertank. Meer spui = hoger niveau in T-09002 (LIAS-09001) en meer zout in het quenchwater.',
    pens: [pv('AICA-12004', 'pH', 0, 14), sp('AICA-12004', 'SP pH', 0, 14), ai('FIA-12002', 'NaOH l/h', 0, 400), pv('AIC-12002', 'Geleidbaarheid mS/cm', 0, 200), sp('AIC-12002', 'SP geleidb.', 0, 200), pv('FIC-12005', 'Spui m³/h', 0, 6), ai('LIAS-09001', 'Niveau T-09002 %', 0, 100)],
  },
  {
    id: 'SCRUBOPS', title: 'Scrubber: bewaking', span: 3600,
    note: 'Koeling: quenchdebiet FSA-12003 en quenchuitlaat UY-12001 (75 °C HI, 85 °C noodwater, 95 °C SIS). Zuurlast: HCl na het filter AI-16030 → pH (AT-12001 en AT-12004 horen samen te lopen) → NaOH FIA-12002. Resultaat: schouw-HCl AI-14006.',
    pens: [ai('FSA-12003', 'Quenchdebiet m³/h', 0, 100), ai('UY-12001', 'Quench uit °C', 0, 120), ai('AI-16030', 'HCl na filter', 0, 500), ai('AT-12001', 'pH AT-12001', 4, 10), ai('AT-12004', 'pH AT-12004', 4, 10), ai('FIA-12002', 'NaOH l/h', 0, 400), ai('AI-14006', 'HCl schouw', 0, 20), ai('LICAS-12004', 'Sumpniveau %', 0, 100)],
  },
  {
    id: 'FGTOPS', title: 'Rookgasreiniging: bewaking', span: 3600,
    note: 'EV-cooler: uitlaat TT-09006, verstuivingslucht PIA-09004 (± 4 barg) en natte bodem LI-09016 (water dat de kegel bereikt), marge tot het zuurdauwpunt TDI-09017 (≥ 10 K). Reactor: kalk FI-16021 en HCl na het filter AI-16030. Filter: ΔP PDIS-11007 en stof na het filter AIA-46043.',
    pens: [ai('TT-09006', 'T uit EV-cooler °C', 100, 300), ai('PIA-09004', 'Luchtdruk barg', 0, 8), ai('LI-09016', 'Natte bodem kg/h', 0, 2000), ai('TDI-09017', 'Dauwpuntmarge K', -50, 150), ai('FI-16021', 'Kalk kg/h', 0, 300), ai('AI-16030', 'HCl na filter', 0, 500), ai('PDIS-11007', 'ΔP filter mbar', 0, 40), ai('AIA-46043', 'Stof na filter', 0, 50)],
  },
  {
    id: 'DRAFT', title: 'Trek: onderdruk kiln → ID-fan', span: 1800,
    note: 'PIC-02006 houdt de kiln op −1 mbar door het toerental van de ID-fan (SIC-14001, cascade). Elk apparaat stroomafwaarts kost drukval: EV-cooler (PIA-09013), filter in/uit (PT-11008 / PIAS-11009), GGH en scrubber (PIAS-12010) tot de zuigzijde van de fan (PIA-14001). Een stijgend verschil over één apparaat wijst op vervuiling of verstopping daar.',
    pens: [pv('PIC-02006', 'Kiln mbar', -10, 10), sp('PIC-02006', 'SP', -10, 10), pv('SIC-14001', 'ID-fan %', 0, 100), ai('PIA-09013', 'Na EV-cooler', -150, 20), ai('PT-11008', 'Filter in', -150, 20), ai('PIAS-11009', 'Filter uit', -150, 20), ai('PIAS-12010', 'Na scrubber', -150, 20), ai('PIA-14001', 'Zuig ID-fan', -150, 20)],
  },
  {
    id: 'KILNBEH', title: 'Kilngedrag: toerental, bed en verblijftijd', span: 3600,
    note: 'Het toerental SIC-02003 bepaalt de verblijftijd (TQI-02001, Brunner: omgekeerd evenredig met de tpm) en het bedregime XI-02001 (2 glijden, 3 rollen; Froude ×1000 NI-02001). Rollen ververst het bedoppervlak beter: sneller uitbranden, meer stof. QI-02001 is de warmteontwikkeling per m³ (ontwerpgrens 207 kW/m³), LQI-02001 de vulling.',
    pens: [pv('SIC-02003', 'Toerental tpm', 0, 1), ai('TQI-02001', 'Verblijftijd min', 0, 300), ai('XI-02001', 'Bedregime', 0, 6), ai('QI-02001', 'Warmte kW/m³', 0, 300), ai('LQI-02001', 'Vulling %', 0, 5), ai('TIA-02001', 'T kiln (front)', 0, 1400), pv('TICS-04002', 'T kiln-uitlaat', 0, 1400)],
  },
  {
    id: 'SHELL', title: 'Mantelscanner kiln (5 zones)', span: 7200,
    note: 'Manteltemperatuur per zone van voor (1) naar achter (5). Normaal 150–200 °C. Een stijgende zone wijst op beschadigde bekleding (hete plek): vuurbelasting verlagen, de trommel blijven draaien (stilstand vervormt de mantel) en melden. Alarm 300 °C, hoog-hoog 400 °C.',
    pens: [ai('TI-02101', 'Zone 1', 0, 500), ai('TI-02102', 'Zone 2', 0, 500), ai('TI-02103', 'Zone 3', 0, 500), ai('TI-02104', 'Zone 4', 0, 500), ai('TI-02105', 'Zone 5', 0, 500), ai('TIA-02001', 'T kiln (front)', 0, 1400)],
  },
  {
    id: 'PUFF', title: 'Puffs: vat of lading in de kiln', span: 900,
    note: 'Een vat met vluchtig afval ontgast in één à twee minuten: kilndruk PICS-02001 stijgt (bij overdruk lekt rookgas langs de afdichting: FI-02001F), O2 kiln-uitlaat zakt, CO stijgt, de temperaturen pieken. Voorbereiden: meer trek (PIC-02006 SP −2 mbar), meer lucht, lager toerental.',
    pens: [ai('PICS-02001', 'P kiln mbar', -5, 5), sp('PIC-02006', 'SP trek', -5, 5), ai('FI-02001F', 'Lekgas kg/h', 0, 500), ai('AI-04011', 'O2 kiln %d', 0, 25), ai('AI-04015', 'CO kiln mg', 0, 2000), pv('TICS-04002', 'T kiln-uitlaat', 0, 1400), pv('TICAS-04001', 'T SCC', 0, 1400)],
  },
];

/** Trendvenster met een groepskeuze, vaste pennen, tijdspanne en live-legenda. */
export function buildTrendGroups(app: App, start = 'KILN'): View {
  const hist = app.plant.historian;
  let grp = TREND_GROUPS.find((g) => g.id === start) ?? TREND_GROUPS[0];
  const chart = new TrendChart(app, [], { axes: true, height: 260, span: grp.span });
  const spanSel = h('select', { onchange: () => { chart.span = Number(spanSel.value); chart.draw(); } },
    ...[['300', '5 min'], ['900', '15 min'], ['1800', '30 min'], ['3600', '1 uur'], ['7200', '2 uur'], ['21600', '6 uur'], ['43200', '12 uur']].map(([v, l]) => h('option', { value: v }, l)));
  const note = h('div', { class: 'tg-note' });
  const legend = h('tbody');
  const tabs = h('div', { class: 'penbar' });
  const apply = (g: TrendGroup): void => {
    grp = g;
    app.flag(`opened:trend:${g.id}`);
    chart.paths = g.pens.map(penPath);
    chart.scales = Object.fromEntries(g.pens.map((p) => [penPath(p), [p.lo, p.hi] as [number, number]]));
    chart.dashed = new Set(g.pens.filter((p) => p.kind === 'SP').map(penPath));
    chart.labels = Object.fromEntries(g.pens.map((p) => [penPath(p), p.label]));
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
