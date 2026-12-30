/**
 * Operatortrainingsscenario's rotary kiln (laag 3).
 *   K1 – Volledige koude opstart (black plant → klaar voor afval): ketel, scrubber, quench, ID-fan, filter, kiln, SEQ-02001/04001, opwarmen, kalk.
 *   K2 – Voeding vast afval in dienst nemen: hydrauliek, apron feeder, batch, één cyclus, automaat.
 *   K3 – Brand in de voedingschute: alarm, voeding stoppen, stoom, herstel.
 *   K4 – Uitval hydraulische pomp P-01001-A (zonder gids).
 *   K6 – Sterk wisselende stoomafname (stadsverwarming, turbinetrip, koude avond) – gevolgen voor ketel en kiln.
 *   K7 – Rondleiding warme installatie: per L2-scherm waar de regelingen zitten en wat een wijziging doet.
 *   K8 – Kilngedrag begrijpen: toerental, puffs, vocht, valse lucht, hete plek (scenarioscript scripts/k8-kiln.json).
 *   K9 – Scrubber in bedrijf: wat beschermt de FRP, hoe reageert de wasser op een zure piek, wanneer grijp je in.
 *   K10 – Rookgasreiniging (EV-cooler, droge reactor, doekenfilter): verstuivingslucht weg, doekbreuk, temperatuur en kalkverbruik.
 * K1–K3 hebben een opstartgids zoals TO-101: links per stap wat, waarom, let op en welke waarden te bewaken; rechts de volgorde,
 * het opstartblad en de kernwaarden.
 */
import type { GuideDef, GuideStep, ScenarioDef, ScenarioEngine, World } from './engine';
import type { FuelSpec } from '../model/process/thermo/fuel';
import { setPlantDark } from '../controller/kilnWorld';
import { compileScenario, type ScenarioScript } from './script';
import k7Script from './scripts/k7-tour.json';
import k8Script from './scripts/k8-kiln.json';

const dcSp = (t: World, tag: string): number => t.plant.dc(tag).sp;
const dcPv = (t: World, tag: string): number | null => t.plant.dc(tag).pv;
/** alarm bevestigd (ook als het intussen al gewist is: dan houdt `notes` bij dat het bevestigd werd) */
const acked = (t: World, id: string): boolean => {
  const a = t.plant.alarms.alarms.get(id);
  return (!!a && a.acked && a.active) || t.notes[`ack:${id}`] === true;
};
/** volgt een alarm: onthoudt dat het (actief) bevestigd werd */
const trackAck = (t: World, id: string): void => {
  t.plant.onPost(() => {
    const a = t.plant.alarms.alarms.get(id);
    if (a && a.acked && a.active) t.notes[`ack:${id}`] = true;
  });
};

type StepText = Pick<GuideStep, 'phase' | 'doit'> & Partial<Pick<GuideStep, 'watch' | 'screen' | 'caution'>>;
/** gids: één uitlegstap per verwachte actie (zelfde volgorde) */
function guide(def: ScenarioDef, g: Omit<GuideDef, 'steps'>, texts: Record<string, StepText>): ScenarioDef {
  const steps: GuideStep[] = def.actions.map((a) => {
    const tx = texts[a.id];
    if (!tx) throw new Error(`gids: geen uitleg voor actie ${a.id}`);
    return { id: a.id, title: a.text, why: a.why, ...tx, check: a.check };
  });
  return { ...def, guide: { ...g, steps } };
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K1 volledige koude opstart
/*
 * Eén scenario van "black plant" tot "klaar voor afval". De volgorde zit maar voor een deel in sequenties
 * (SEQ-02001/04001, HGF, LSD): de rest is operatorkennis. De DCS bewaakt ze wel als startvoorwaarden:
 *   - branders: trommelniveau > AL, ID-fan in dienst, quenchpomp van de scrubber in bedrijf;
 *   - afvalvoeding (C&E): kiln en SCC op temperatuur, HGF in bedrijf ("flue gas clear"), kalkdosering in dienst,
 *     noodwater T-12001 beschikbaar.
 * Het voeden van afval zelf is K2: de voeding is sterk leveranciersafhankelijk en wordt apart geoefend.
 */
const pidAuto = (t: World, tag: string, mode = 'AUTO'): boolean => t.plant.pid(tag).target === mode;
const anyRun = (t: World, ...tags: string[]): boolean => tags.some((x) => dcPv(t, x) === 1);
/** normaal kilntoerental (KILN.sp3, FD 02.2 §2.5) */
const KILN_SP3 = 0.4;
const K1: ScenarioDef = {
  id: 'K1-COLDSTART',
  title: 'K1 · Volledige koude opstart (black plant → klaar voor afval)',
  level: 'opstart',
  initial: 'cold',
  setup: (t) => setPlantDark(t),
  briefing:
    'De volledige lijn staat koud en stil: ketel en voedingswater buiten bedrijf, ID-fan en scrubberpompen gestopt, doekenfilter en ' +
    'kalkdosering uit, kiln en SCC koud. Breng de installatie in bedrijf tot de BMS de afvalvoeding vrijgeeft. Het voeden zelf ' +
    'is een apart scenario (K2).',
  instructorNote:
    'Geen storingen. Volgorde: (A) ketel – water naar de ontgasser, ontgasser verwarmen, voedingswaterpomp, trommel vullen boven AL, ' +
    'afblaas open; (B) rookgasweg van achter naar voor – scrubberpompen (FRP!), quenchwater EV-koeler, ID-fan en kilndruk, doekenfilter ' +
    '(HGF START); (C) kiln – afdichtingslucht en aandrijving; (D) kilnbrander SEQ-02001 (spoelen, lektest, ontsteken); (E) SCC-brander ' +
    'SEQ-04001; (F) opwarmen, kalkdosering in dienst, ketel onder druk (afblaas dicht, PICAS-08001B AUTO); (G) SCC-lucht F-04001, natte asafvoer, kilntoerental in CAS, vrijgave afvalvoeding. ' +
    'Een branderstart zonder trek, zonder scrubberquench of met een lege trommel wordt door de BMS geweigerd. ' +
    'Klassieke fout: de afblaas in MAN dichtzetten → trommeldruk SHH → SIS opent de noodschoorsteen. Reset kan pas na het wegnemen van de oorzaak (UC-04001 meldt de actieve oorzaak en de remedie op het BMS-scherm). ' +
    'Versnel tijdens het spoelen (10×) en het opwarmen (50×). Het opwarmen duurt in werkelijkheid ± 18 h.',
  timeline: [],
  actions: [
    // A · ketel
    { id: 'transfer', text: 'Start waterpomp P-07001A en zet LICAS-07003 in AUTO (SP 0 mm)', hint: 'BFW-display, links. In MAN volgde het SP de PV.', from: 0, until: 900, points: 5, check: (t) => anyRun(t, 'P-07001A', 'P-07001B') && pidAuto(t, 'LICAS-07003') && Math.abs(t.plant.pid('LICAS-07003').sp) < 50, why: 'De ontgasser is de buffer voor de voedingswaterpompen; zonder water in DA-07001 lopen de pompen droog.' },
    { id: 'da', text: 'Zet PICA-07007 (SP 0,4 barg) en TICA-07006 (SP 105 °C) in AUTO: LP-stoom naar de ontgasser', hint: 'BFW-display, rechts.', from: 0, until: 1200, points: 5, check: (t) => pidAuto(t, 'PICA-07007') && pidAuto(t, 'TICA-07006') && t.plant.pid('PICA-07007').sp >= 0.3 && t.plant.pid('TICA-07006').sp >= 100, why: 'Warm, verzadigd water ontgast: opgeloste zuurstof eruit, anders corrodeert de ketel.' },
    { id: 'bfw', text: 'Start voedingswaterpomp P-07005A', hint: 'Interlock: ontgasserniveau boven SLL.', from: 0, until: 1800, points: 5, check: (t) => anyRun(t, 'P-07005A', 'P-07005B'), why: 'De pomp levert het voedingswater naar de trommel (FCV-08001) en de inspuiting (TCV-08012).' },
    { id: 'loops', text: 'Zet FIC-07001 in CAS en LICAS-08002 in AUTO met een opstartniveau van −50 mm', hint: 'BOILER-display, links.', from: 0, until: 2100, points: 5, check: (t) => pidAuto(t, 'LICAS-08002') && t.plant.pid('LICAS-08002').sp <= 0 && t.plant.pid('LICAS-08002').sp >= -80 && pidAuto(t, 'FIC-07001', 'CAS'), why: 'Bij het opwarmen zet het water uit en zwelt de trommel bij het eerste koken: start onder NWL, de regeling kan alleen bijvullen.' },
    { id: 'fill', text: 'Trommelniveau boven AL: startvoorwaarde van de branders vrij', hint: 'LICAS-08001 en LT-08002 > −100 mm.', from: 0, until: 3600, points: 5, check: (t) => t.boiler.startPermit(), why: 'Geen verbranding zonder water in de ketel: de membraanwanden worden enkel gekoeld door de natuurlijke circulatie.' },
    { id: 'vent', text: 'Opstartafblaas PCV-08002 open (PICAS-08001B in MAN, uitgang ≥ 90 %)', hint: 'BOILER-display, stoomexport.', from: 0, until: 3600, points: 5, check: (t) => t.ws.inputs.pcv08002 > 0.5, why: 'Zolang er geen stoom naar de rendering gaat, koelt de afblaas de oververhitter en voert ze de lucht uit de ketel af.' },
    // B · rookgasweg en trek
    { id: 'scrub', text: 'Start een caustic scrubber pump (P-12001-A/B) en een scrubber quench pump (P-12002-A/B)', hint: 'SCRUBBER-display, onderaan. Sumpniveau LICAS-12004 boven SLL.', from: 0, until: 4200, points: 10, check: (t) => anyRun(t, 'P-12001-A', 'P-12001-B') && anyRun(t, 'P-12002-A', 'P-12002-B'), why: 'De quench T-12002 en de kolom R-12001 zijn van FRP: zonder sproeiwater bezwijken ze op heet rookgas (> 95 °C). De BMS laat geen brander starten zonder quenchpomp.' },
    { id: 'tank', text: 'Controleer de noodwatertank T-12001: V-12101 open, LIAS-12002 > 60 %, PIAS-12011 > 3 barg', hint: 'SCRUBBER-display, linksonder.', from: 0, until: 4500, points: 5, check: (t) => dcPv(t, 'V-12101') === 1 && t.plant.ai('LIAS-12002').pv > 60 && t.plant.ai('PIAS-12011').pv > 3, why: 'Valt de quenchpomp uit met heet gas, dan houdt alleen het noodwater (XV-12001/12002) de FRP heel. Zonder noodwater geeft de C&E geen afvalvoeding vrij.' },
    { id: 'qw', text: 'Start de quenchwaterpomp van de EV-koeler (P-09001-A/B)', hint: 'QUENCH-display, rechts (T-09002).', from: 0, until: 4800, points: 5, check: (t) => anyRun(t, 'P-09001-A', 'P-09001-B'), why: 'De lansen van de EV-koeler T-09001 koelen het rookgas na de ketel tot ± 190 °C: het doekenfilter verdraagt maximaal ± 240 °C.' },
    { id: 'idf', text: 'Start de ID-fan M-14001 (SIC-14001 in CAS)', hint: 'ID FAN / STACK-display. HS-motor: max. 3 koude starts per uur.', from: 0, until: 5400, points: 10, check: (t) => t.idfu.running(), why: 'Zonder trek geen lucht door de kiln: de spoeling kan niet en rookgas zou via de afdichtingen naar buiten komen.' },
    { id: 'press', text: 'Zet PIC-02006 in AUTO op −1 mbar (kilndruk)', hint: 'KILN-display linksboven of ID FAN-display.', from: 0, until: 6000, points: 10, check: (t) => pidAuto(t, 'PIC-02006') && Math.abs(t.plant.pid('PIC-02006').pv + 1) < 0.8, why: 'Een kiln in onderdruk lekt geen rookgas naar buiten. PIC-02006 stuurt in cascade het toerental van de ID-fan.' },
    { id: 'hgf', text: 'Start het doekenfilter (HGF START): rookgasweg vrij (FLUEGAS.CLEAR)', hint: 'BAG FILTER-display, links. Vereist de ID-fan in bedrijf.', from: 0, until: 6600, points: 10, check: (t) => t.fgtu.hgf.clear, why: 'De HGF-sequentie opent de compartimenten, start de asafvoer en de reiniging. Zonder "flue gas clear" geeft de C&E geen afvalvoeding vrij.' },
    // C · kiln
    { id: 'seal', text: 'Start de afdichtingsluchtventilator M-02002 (F-02002)', hint: 'KILN-display rechtsonder.', from: 0, until: 7200, points: 5, check: (t) => dcPv(t, 'M-02002') === 1, why: 'De afdichting aan de kiln-uitlaat wordt met lucht gekoeld; zonder koeling verbrandt ze zodra de kiln warm wordt.' },
    { id: 'drive', text: 'Start de kilnaandrijving (M-02003 en M-02004), SIC-02003 ± 0,4 rpm', hint: 'Beide motoren: één motor breekt de kiln niet los.', from: 0, until: 7800, points: 5, check: (t) => dcPv(t, 'M-02003') === 1 && dcPv(t, 'M-02004') === 1 && t.k.drive.rpm > 0.1, why: 'Een stilstaande kiln die opwarmt, buigt door (bovenkant warmer dan onderkant): de mantel en de banden raken beschadigd.' },
    // D · kilnbrander
    { id: 'start', text: 'Start SEQ-02001 (BMS-display)', hint: 'Alle startvoorwaarden groen.', from: 0, until: 9000, points: 10, check: (t) => t.seq.step >= 20 && !t.seq.tripped, why: 'De sequentie voert spoelen, lektest en ontsteking automatisch en in de juiste volgorde uit (EN 746-2).' },
    { id: 'purge', text: 'Voorspoelen en valve proving geslaagd', hint: 'Spoelbalk en PIAS-05006 op het BMS-scherm.', from: 0, until: 10800, points: 5, check: (t) => t.seq.step >= 50 && t.seq.vpsResult === 'PASSED', why: 'Vijf volumewisselingen verwijderen een eventuele brandbare atmosfeer; de lektest bewijst dat de blokkleppen dicht zijn.' },
    { id: 'flame', text: 'Hoofdvlam kiln stabiel en vrijgegeven aan de regeling (stap 080)', hint: 'Waakvlam-TFI 10 s op BA-05001, hoofdvlam-TFI 10 s op BI-05001.', from: 0, until: 12600, points: 10, check: (t) => t.seq.step >= 80 && !t.seq.tripped, why: 'Onderbroken waakvlam: na 075 moet de hoofdvlam zelfstandig door BI-05001 gezien worden.' },
    // E · SCC-brander
    { id: 'scc', text: 'Start SEQ-04001: SCC-brander B-04001 vrijgegeven (stap 080)', hint: 'BMS SCC-display. Spoelt de ontslakkingskamer en de SCC.', from: 0, until: 16200, points: 10, check: (t) => t.scc.seq.step >= 80 && !t.scc.seq.tripped, why: 'De SCC moet vóór het afval op 1100 °C staan (2 s verblijftijd bij ≥ 850/1100 °C). Ze warmt ook de ketel en het rookgas voor het filter.' },
    // F · opwarmen
    { id: 'heat', text: 'Opwarmen loopt: kiln-uitlaat voorbij 400 °C (stap 085)', hint: 'TICS-04002 in CAS volgt de helling; versnel de simulatie.', from: 0, until: 36000, points: 10, check: (t) => t.seq.step >= 85 && !t.seq.tripped, why: 'De vuurvaste bekleding mag niet sneller opwarmen dan de opwarmcurve (scheuren door thermische spanning).' },
    { id: 'drum', text: 'Ketel onder druk: afblaas dicht en PICAS-08001B in AUTO (SP 39,5 barg), druk > 20 barg', hint: 'BOILER-display. Sluit de afblaas geleidelijk zodra er stoom is.', from: 0, until: 64800, points: 10, check: (t) => pidAuto(t, 'PICAS-08001B') && t.plant.pid('PICAS-08001B').pv > 20, why: 'Met alleen de steunbranders bouwt de ketel langzaam druk op; de nominale 39,5 barg haalt hij pas met afval (K2). In AUTO opent de drukregelaar zelf de export en, bij te veel stoom, de afblaas.' },
    { id: 'lime', text: 'Kalkdosering in dienst (LSD START)', hint: 'LIME-display. Voor het afval: zure gassen (HCl, SO2).', from: 0, until: 64800, points: 10, check: (t) => t.fgtu.lime.running, why: 'Het afval brengt chloor en zwavel mee: zonder kalk in de reactor gaat de HCl naar de natte scrubber en de schouw. De C&E geeft geen afvalvoeding vrij zonder LSD.' },
    // G · klaar voor afval
    { id: 'sccair', text: 'Start de SCC-verbrandingsluchtventilator M-04001 (F-04001)', hint: 'SCC-display, rechts. SIC-04001 in CAS van AIC-04001 (O2).', from: 0, until: 72000, points: 5, check: (t) => dcPv(t, 'M-04001') === 1, why: 'De secundaire lucht in de SCC verbrandt de gassen uit het afval volledig uit; de C&E geeft geen afvalvoeding vrij zonder F-04001.' },
    { id: 'ash', text: 'Start de natte asafvoer C-04001 (M-04002), waterniveau LIAS-04001 > 35 %', hint: 'SCC-display, onderaan.', from: 0, until: 72000, points: 5, check: (t) => dcPv(t, 'M-04002') === 1 && t.plant.ai('LIAS-04001').pv > 35, why: 'De slakken van het afval vallen uit de kiln in het waterbad van C-04001; het water dicht de kiln ook af tegen valse lucht.' },
    { id: 'speed', text: 'Kilntoerental naar het normale programma (SIC-02003 in CAS)', hint: 'KILN-display, SIC-02003 faceplate → CAS.', from: 0, until: 72000, points: 5, check: (t) => pidAuto(t, 'SIC-02003', 'CAS') && t.k.drive.rpm >= 0.9 * KILN_SP3, why: 'Met afval moet de kiln op het normale toerental draaien: verblijftijd en menging van het bed.' },
    { id: 'ready', text: 'Afvalvoeding vrijgegeven: kiln en SCC op temperatuur, rookgasreiniging gereed', hint: 'HOME: Feeding permissive RELEASED. Verder met K2.', from: 0, until: 72000, points: 15, check: (t) => t.seq.step === 95 && t.scc.seq.released && t.io.out.wasteRelease && t.feedBlockReason() === null, why: 'Pas als de kiln (≥ 950 °C) en de SCC (≥ 850 °C, C&E) heet genoeg zijn en de rookgasreiniging klaar is, mag er afval in. De SCC haalt haar 1100 °C pas met de warmte van het afval.' },
  ],
  penalties: [
    { id: 'trip', text: 'Brandertrip (kiln of SCC) tijdens de opstart', points: 20, check: (t) => t.seq.tripped || t.scc.seq.tripped },
    { id: 'standing', text: 'Brander aan met stilstaande kiln', points: 15, check: (t) => t.seq.step >= 80 && t.k.drive.rpm < 0.05 },
    { id: 'sis', text: 'Ketelbeveiliging (SIS) aangesproken', points: 20, check: (t) => t.boiler.trip() !== null },
    { id: 'emw', text: 'Noodwater van de quench aangesproken (UIC-12001)', points: 10, check: (t) => t.fgtu.scrub.emergency.active },
    { id: 'frp', text: 'FRP-scrubber > 95 °C (SIS)', points: 30, check: (t) => t.fgtu.scrub.trip() !== null },
    { id: 'esd', text: 'Noodstop gebruikt', points: 20, check: (t) => t.esd.s.some(Boolean) },
  ],
  maxTime: 86400,
  speedHint: 10,
};

const K1_GUIDE = guide(K1, {
  title: 'VOLLEDIGE KOUDE OPSTART',
  intro: 'Van een stille installatie naar "klaar voor afval". Werk van achter naar voor: eerst de ketel (water), dan de rookgasweg (scrubber, quench, ID-fan, filter), dan de kiln, en pas dan vuur. De sequenties doen het veiligheidswerk; jij brengt alles in de juiste volgorde in dienst.',
  phases: [
    { id: 'A', title: 'A · Ketel en voedingswater', why: 'Vóór er vuur is, moet de ketel water hebben: de membraanwanden worden enkel door de natuurlijke circulatie gekoeld. De BMS houdt de branders tegen zolang de trommel onder AL staat.' },
    { id: 'B', title: 'B · Rookgasweg en trek', why: 'Van de schouw terug naar de kiln: eerst de FRP-scrubber nat (pompen, noodwater), dan het quenchwater van de EV-koeler, dan de ID-fan en de kilndruk, dan het doekenfilter. De BMS start geen brander zonder ID-fan en zonder scrubberquench.' },
    { id: 'C', title: 'C · Kiln voorbereiden', why: 'Gekoelde afdichting en een draaiende trommel vóór er warmte in de kiln komt.' },
    { id: 'D', title: 'D · Kilnbrander (SEQ-02001)', why: 'Spoelen (5 volumes), lektest, waakvlam, hoofdvlam. Elke vlam moet binnen de veiligheidstijd gezien worden.' },
    { id: 'E', title: 'E · SCC-brander (SEQ-04001)', why: 'De SCC warmt op naar 1100 °C (helling 100 °C/h; met alleen de steunbrander duurt het laatste stuk lang) en levert het grootste deel van de warmte voor de ketel tijdens de opstart.' },
    { id: 'F', title: 'F · Opwarmen, ketel op druk, kalk', why: 'De kiln volgt de opwarmcurve (60 °C/h tot 1000 °C). Ondertussen bouwt de ketel druk op (afblaas dicht, drukregeling in AUTO) en gaat de kalkdosering in dienst.' },
    { id: 'G', title: 'G · Klaar voor afval', why: 'De C&E geeft de afvalvoeding vrij als kiln en SCC op temperatuur zijn, de lucht- en asvoorzieningen draaien en de rookgasreiniging gereed is. Het voeden zelf: scenario K2.' },
  ],
  sheet: [
    { label: 'Trommelniveau', value: 'opstart −50 mm, AL −100, SLL −250 (SIS)' },
    { label: 'Ontgasser', value: '0,4 barg / ± 109 °C' },
    { label: 'Scrubber', value: 'pH 7 (AICA-12004), sump 60–70 %, quench < 75 °C' },
    { label: 'Noodwater T-12001', value: '> 60 %, 4 barg perslucht' },
    { label: 'Kilndruk', value: 'PIC-02006 −1 mbar → SIC-14001 (CAS)' },
    { label: 'Spoelen kiln', value: '9000 Nm³/h, 5 volumes, ≥ 60 s' },
    { label: 'Opwarmen', value: 'kiln 60 °C/h → 1000 °C, SCC 100 °C/h → 1100 °C' },
    { label: 'Ketel', value: 'PICAS-08001B 39,5 barg (AUTO)' },
    { label: 'Voedingsvrijgave', value: 'TICS-04002 ≥ 950, TIA-02001 ≥ 850, SCC ≥ 850 °C, HGF, LSD, F-04001, C-04001' },
  ],
  keyTags: ['LICAS-08001', 'PICAS-08001B', 'LICAS-12004', 'PIC-02006', 'SIC-14001', 'TICS-04002', 'TICAS-04001', 'TIA-02001', 'UY-12001'],
}, {
  transfer: { phase: 'A', screen: 'BFW', watch: ['LICAS-07003', 'LT-07001', 'P-07001A'],
    doit: 'Open het BFW-display. Start P-07001A en zet LICAS-07003 in AUTO; zet het SP op 0 mm (in MAN volgt het SP de PV).',
    caution: 'Staat de buffertank T-07001 laag-laag, dan weigert de pomp: eerst demin bijvullen.' },
  da: { phase: 'A', screen: 'BFW', watch: ['PICA-07007', 'TICA-07006', 'TT-07006'],
    doit: 'Zet TICA-07006 in AUTO met SP 105 °C (TCV-07003) en PICA-07007 in AUTO met SP 0,4 barg (PCV-07002). De ontgasser warmt op terwijl je verder gaat.' },
  bfw: { phase: 'A', screen: 'BFW', watch: ['P-07005A', 'PIAS-07012', 'LICAS-07003'],
    doit: 'Start P-07005A. PIAS-07012 stijgt naar ± 55 barg. P-07005B is de reservepomp.',
    caution: 'Valt de ontgasser leeg, dan tript de pomp (LSLL).' },
  loops: { phase: 'A', screen: 'BOILER', watch: ['LICAS-08002', 'FIC-07001', 'FI-07001'],
    doit: 'Open het BOILER-display. Zet FIC-07001 in CAS en LICAS-08002 in AUTO met SP −50 mm. Laat af met de IBD XV-08004 als het niveau later richting +150 mm gaat.' },
  fill: { phase: 'A', screen: 'BOILER', watch: ['LICAS-08001', 'LT-08002'],
    doit: 'Volg het niveau. Boven −100 mm (AL) is de startvoorwaarde "Steam drum level above AL" van beide branders groen.' },
  vent: { phase: 'A', screen: 'BOILER', watch: ['PICAS-08001B'],
    doit: 'Zet PICAS-08001B in MAN met uitgang 100 %: de afblaas PCV-08002 is open zolang er geen druk is.' },
  scrub: { phase: 'B', screen: 'SCRUBBER', watch: ['LICAS-12004', 'FSA-12003', 'FIA-12004', 'AICA-12004'],
    doit: 'Open het SCRUBBER-display. Controleer het sumpniveau LICAS-12004 (make-up XV-12004 vult automatisch bij). Start P-12002-A (quench, FSA-12003 > 40 m³/h) en P-12001-A (caustic, FIA-12004 > 150 m³/h). AICA-12004 (pH) staat in AUTO.',
    caution: 'Onder SLL (20 %) stoppen alle pompen. De B-pompen zijn reserve: ze starten vanzelf als de draaiende pomp uitvalt.' },
  tank: { phase: 'B', screen: 'SCRUBBER', watch: ['LIAS-12002', 'PIAS-12011', 'UY-12001'],
    doit: 'Controleer T-12001: V-12101 (perslucht) open, niveau boven 60 %, druk boven 3 barg. Zo nodig vullen met V-12401.' },
  qw: { phase: 'B', screen: 'QUENCH', watch: ['LIAS-09001', 'PICAS-09014', 'P-09001-A'],
    doit: 'Open het QUENCH-display. Start P-09001-A: de lansen van de EV-koeler krijgen water zodra er heet gas komt (TICA-09006 in AUTO).' },
  idf: { phase: 'B', screen: 'IDF', watch: ['SIC-14001', 'II-14001', 'TIA-14003', 'PIA-14001'],
    doit: 'Open het ID FAN / STACK-display. Start M-14001. De VSD loopt op naar het minimum; volg de motorstroom II-14001 en de lager- en wikkelingstemperaturen.',
    caution: 'HS-motor: na 3 starts per uur (2 met een warme motor) volgt een restart inhibit. Niet blijven herstarten.' },
  press: { phase: 'B', screen: 'IDF', watch: ['PIC-02006', 'PICS-02001', 'SIC-14001'],
    doit: 'Zet PIC-02006 in AUTO met SP −1,0 mbar. Het toerental van de ID-fan volgt in cascade (SIC-14001).' },
  hgf: { phase: 'B', screen: 'BHF', watch: ['PDIS-11007', 'PT-11008'],
    doit: 'Open het BAG FILTER-display en druk HGF START. De sequentie opent de in- en uitlaten, start de asafvoer en zet FLUEGAS.CLEAR.',
    caution: 'Weigert HGF de start, dan staat de reden in het journaal (ID-fan, perslucht, uitlaatkleppen).' },
  seal: { phase: 'C', screen: 'KILN', watch: ['M-02002', 'PIA-02002'],
    doit: 'Start M-02002 (faceplate → START). PIA-02002 moet stijgen.' },
  drive: { phase: 'C', screen: 'KILN', watch: ['SAL-02001', 'SIC-02003'],
    doit: 'Start M-02003 en M-02004 en zet daarna SIC-02003 in MAN op 40 % (0,4 rpm); zolang de motoren stilstaan, volgt SIC-02003 0 %. Alternatief: EM-02001 START (kilnsequentie) doet afdichtingslucht, waarschuwingslamp, aandrijving en het toerentalprogramma in één keer.',
    caution: 'Eén motor heeft niet genoeg koppel om de kiln los te breken: start altijd beide.' },
  start: { phase: 'D', screen: 'BMS', watch: ['SEQ-02001', 'FICAS-05004'],
    doit: 'Open het BMS-display. Alle startvoorwaarden groen (ook trommelniveau, ID-fan en scrubberquench). Druk START.',
    caution: 'Een rode voorwaarde los je op in het veld, niet met een bypass.' },
  purge: { phase: 'D', screen: 'BMS', watch: ['FICAS-02001', 'PIAS-05006'],
    doit: 'Niets bedienen: SEQ-02001 spoelt (9000 Nm³/h, 5 volumes) en test de blokkleppen. Zet de simulatie op 10×.' },
  flame: { phase: 'D', screen: 'BMS', watch: ['BA-05001', 'BI-05001', 'FIA-05003'],
    doit: 'Waakvlam (060), hoofdvlam (070), waakvlam uit (075), vrijgave aan de regeling (080).',
    caution: 'Geen vlam binnen 10 s → trip en opnieuw spoelen.' },
  scc: { phase: 'E', screen: 'BMS2', watch: ['SEQ-04001', 'TICAS-04001', 'FIA-06003'],
    doit: 'Open het BMS SCC-display en druk START. SEQ-04001 spoelt de ontslakkingskamer en de SCC, ontsteekt B-04001 en warmt op met 100 °C/h tot 1100 °C.' },
  heat: { phase: 'F', screen: 'KILN', watch: ['TICS-04002', 'TIA-02001', 'TICAS-04001'],
    doit: 'Zet de simulatie op 50×. Volg de opwarmcurven van de kiln en de SCC. Hou de trommel in de gaten (zwelling bij het eerste koken: aflaten met XV-08004).' },
  drum: { phase: 'F', screen: 'BOILER', watch: ['PICAS-08001B', 'FY-08001', 'TI-08006M'],
    doit: 'Zodra de ketel stoom maakt, de afblaas geleidelijk sluiten (PICAS-08001B uitgang omlaag, niet onder 55 %). Zet de regelaar dan in AUTO met SP 39,5 barg: hij houdt de druk zelf en opent de afblaas als de druk te hoog wordt. Open de exportkleppen XV-08001/XV-08002 zodra er afname is.',
    caution: 'De afblaas niet in één keer dicht en niet dicht laten in MAN: zonder export stijgt de druk tot PIAS-08001 SHH (43,5 barg). De SIS opent dan de noodschoorsteen XV-04001 en beide branders trippen. Herstel: afblaas open tot onder 43,5 barg, RESET UC-04001 (BMS- of SCC-scherm), RESET van de branders, opnieuw starten. Zonder stoomdoorstroming oververhit bovendien SH1.' },
  lime: { phase: 'F', screen: 'LIME', watch: ['FIC-16021', 'LT-16003', 'AI-16030'],
    doit: 'Open het LIME-display en druk LSD START. Lijn A start (blower, ejector, rotary valve, schroef); FIC-16021 doseert op het stoichiometrische 20-min-gemiddelde.' },
  sccair: { phase: 'G', screen: 'SCC', watch: ['SIC-04001', 'AIC-04001', 'AIAS-08004'],
    doit: 'Open het SCC-display en start M-04001. SIC-04001 volgt in CAS de O2-regeling AIC-04001.' },
  ash: { phase: 'G', screen: 'SCC', watch: ['LIAS-04001', 'SIC-04002'],
    doit: 'Start M-04002 (natte asafvoer) en controleer het waterniveau LIAS-04001 (make-up XV-04002).' },
  speed: { phase: 'G', screen: 'KILN', watch: ['SIC-02003', 'SAL-02001'],
    doit: 'Zet SIC-02003 in CAS: het toerentalprogramma brengt de kiln naar het normale toerental.' },
  ready: { phase: 'G', screen: 'HOME', watch: ['TICS-04002', 'TIA-02001', 'TICAS-04001'],
    doit: 'Wacht tot SEQ-02001 in stap 095 staat (kiln op temperatuur) en de SCC boven 850 °C. De SCC loopt met alleen de steunbrander langzaam naar 1100 °C; met afval haalt ze die snel. HOME: "Feeding permissive: RELEASED". Ga verder met scenario K2 (voeding in dienst nemen).' },
});
// ═══════════════════════════════════════════════════════════════════════════════════════════════ K2 voeding in dienst
const K2: ScenarioDef = {
  id: 'K2-FEED',
  title: 'K2 · Voeding vast afval in dienst nemen',
  level: 'basis',
  initial: 'hot',
  setup: (t) => {
    // voeding stilleggen: lopende cyclus afmaken, luik dicht, pusher terug, dan hydrauliek en apron feeder uit
    t.feedAuto.on = false;
    for (let i = 0; i < 400 && (t.plant.em('EM-01005').state === 'Running' || !t.feed.hatchClosed || !t.feed.ramRetracted); i++) t.plant.tick(1);
    for (const tag of ['M-01001-A', 'M-01001-B', 'M-01001', 'M-01002']) t.plant.dc(tag).sp = 0;
    t.notes.pushes0 = t.feed.pushes;
  },
  briefing:
    'Vervolg op K1: de lijn is opgestart en klaar voor afval (kiln en SCC op temperatuur, rookgasreiniging in dienst), maar de afvalvoeding staat stil: de hydraulische groep en de apron feeder zijn uit. ' +
    'Neem de voeding in dienst: hydrauliek, apron feeder, een eerste batch met één cyclus, daarna de automatische voeding (± 12 cycli/h).',
  instructorNote:
    'Volgorde: vrijgave controleren, hydraulische pomp (anders bewegen kleppen/pusher/luik niet), apron feeder (M-01001 + M-01002) tot het ' +
    'batchgewicht, één cyclus EM-01005 en de reactie van de kiln volgen (druk-/temperatuurpiek), dan AUTO. Zonder voeding vuurt de brander hoog.',
  timeline: [],
  actions: [
    { id: 'perm', text: 'Controleer de voedingsvrijgave (SEQ-02001 RUN, kiln op temperatuur)', hint: 'FEED-display, Feed status: Feeding permissive.', from: 0, until: 600, points: 5, check: (t) => t.io.out.wasteRelease && t.seq.step === 95, why: 'Afval mag enkel in een kiln die heet genoeg is voor volledige verbranding.' },
    { id: 'hyd', text: 'Start een hydraulische pomp (M-01001-A of -B)', hint: 'FEED-display, hydraulische groep.', from: 0, until: 900, points: 15, check: (t) => dcPv(t, 'M-01001-A') === 1 || dcPv(t, 'M-01001-B') === 1, why: 'Kleppen, pusher, kiln-luik en schuifdeur zijn hydraulisch.' },
    { id: 'press', text: 'Hydraulische druk opgebouwd (PIA-01001 > 120 bar)', hint: '', from: 0, until: 1000, points: 5, check: (t) => t.plant.ai('PIA-01001').pv > 120, why: 'Onder 100 bar bewegen de cilinders te traag of niet: een cyclus valt in Failed.' },
    { id: 'apron', text: 'Start de apron feeder (M-01002 en M-01001)', hint: 'SIC-01001 in MAN op 50 %.', from: 0, until: 1200, points: 15, check: (t) => dcSp(t, 'M-01001') === 1 && dcSp(t, 'M-01002') === 1, why: 'De apron feeder brengt het afval uit de trechter naar de chute.' },
    { id: 'batch', text: 'Eerste batch in de chute (WIAS-01001 ≥ batchgewicht)', hint: 'De apron feeder stopt zelf op het batchgewicht (150 kg).', from: 0, until: 1500, points: 10, check: (t) => t.plant.ai('WIAS-01001').pv >= 0.9 * t.feedAuto.batchKg, why: 'Een vaste batch geeft een voorspelbare warmtelast per push.' },
    { id: 'single', text: 'Voer één voedingscyclus uit (EM-01005 "Single cycle")', hint: 'Volg de stappen in het EM-01005-paneel.', from: 0, until: 2100, points: 20, check: (t) => t.feed.pushes > (t.notes.pushes0 as number), why: 'Eén cyclus onder toezicht: je ziet de luchtsluis, het luik, de push en de reactie van de kiln (druk, temperatuur, O2).' },
    { id: 'auto', text: 'Zet de voedingscyclus in AUTO (± 12 cycli/h)', hint: 'Knop AUTO in het EM-01005-paneel.', from: 0, until: 2700, points: 15, check: (t) => t.feedAuto.on, why: 'In automaat herhaalt de cyclus zich met de vergrendelingen luik/pusher/schuifdeur.' },
    { id: 'stable', text: 'Stabiel bedrijf: voeding > 1500 kg/h, TICS-04002 950–1060 °C, brander teruggeregeld', hint: '20-minutengemiddelde in Feed status.', from: 1500, until: 4800, points: 15, check: (t) => t.k.solidFeedAvg > 1500 && Math.abs(t.plant.pid('TICS-04002').pv - 1000) < 60 && t.plant.ai('FIA-05003').pv < 250, why: 'Doel: het afval levert de warmte, de steunbrander loopt terug naar minimum.' },
  ],
  penalties: [
    { id: 'trip', text: 'Brandertrip', points: 30, check: (t) => t.seq.tripped },
    { id: 'phh', text: 'Kilndruk hoog (PICS-02001 HI)', points: 10, check: (t) => t.plant.ai('PICS-02001').pv > 0 },
  ],
  maxTime: 4800,
  speedHint: 5,
};

const K2_GUIDE = guide(K2, {
  title: 'VOEDING IN DIENST',
  intro: 'De kiln is heet, de brander houdt hem op temperatuur. Jij brengt de voeding in dienst: eerst de hulpsystemen, dan één cyclus onder toezicht, dan de automaat.',
  phases: [
    { id: 'A', title: 'A · Vrijgave en hydrauliek', why: 'Zonder vrijgave van de BMS opent het kiln-luik niet; zonder hydraulische druk beweegt geen enkele klep of cilinder.' },
    { id: 'B', title: 'B · Batch klaarzetten', why: 'De apron feeder vult de chute boven de bovenste kleppen tot het batchgewicht. LIAS-01001 / WIAS-01001 SHH stoppen de apron feeder.' },
    { id: 'C', title: 'C · Eerste cyclus', why: 'Luchtsluis: bovenste kleppen open → dicht, onderste kleppen open → dicht; dan luik open, pusher vooruit, terug naar de tussenstand, luik dicht, pusher terug. De kleppen zijn nooit samen open, zodat er geen valse lucht in de kiln komt.' },
    { id: 'D', title: 'D · Automaat', why: 'Met ± 12 cycli/h gaat er ± 2,1 t/h afval naar de kiln. De brander loopt terug naarmate het afval de warmte levert.' },
  ],
  sheet: [
    { label: 'Hydraulische druk', value: '160 bar, AL 100 bar' },
    { label: 'Batch', value: '150 kg (WIAS-01001), SHH 2000 kg' },
    { label: 'Chuteniveau', value: 'LIAS-01001 AH 80 %, SHH 90 %' },
    { label: 'Cyclus', value: '± 20 /h, ± 2 min per cyclus' },
    { label: 'Kiln', value: 'TICS-04002 1000 °C, PIC-02006 −1 mbar' },
  ],
  keyTags: ['WIAS-01001', 'LIAS-01001', 'PIA-01001', 'EM-01005', 'TICS-04002', 'PICS-02001', 'FIA-05003'],
}, {
  perm: { phase: 'A', screen: 'FEED', watch: ['SEQ-02001', 'TICS-04002', 'TIA-02001'],
    doit: 'Open het FEED-display. In Feed status moet "Feeding permissive" op RELEASED staan: SEQ-02001 in 095, kiln-uitlaat ≥ 950 °C en kiln ≥ 850 °C. Controleer op het KILN-display dat de noodstoppen S1/S2/S3-02001 niet ingedrukt zijn.',
    caution: 'Staat de vrijgave op BLOCKED, dan blijft de cyclus wachten vóór het luik opengaat.' },
  hyd: { phase: 'A', screen: 'FEED', watch: ['M-01001-A', 'PIA-01001', 'TIAS-01003'],
    doit: 'Start M-01001-A in de hydraulische groep (linksonder). M-01001-B is de reservepomp.' },
  press: { phase: 'A', screen: 'FEED', watch: ['PIA-01001', 'TIAS-01003'],
    doit: 'Wacht tot PIA-01001 boven 120 bar staat (± 160 bar in rust). Bij bewegende cilinders zakt de druk even.' },
  apron: { phase: 'B', screen: 'FEED', watch: ['M-01001', 'M-01002', 'SIC-01001', 'WIAS-01001'],
    doit: 'Start M-01002 en M-01001. SIC-01001 staat in MAN op 50 % (± 3 t/h). De transportband loopt (groene streep) en WIAS-01001 stijgt.',
    caution: 'Stijgt LIAS-01001 naar 90 %, dan stopt de apron feeder (interlock). Bij een brand in de chute (TIAS-01001 SHH) ook.' },
  batch: { phase: 'B', screen: 'FEED', watch: ['WIAS-01001', 'LIAS-01001'],
    doit: 'De apron feeder stopt zelf zodra WIAS-01001 het batchgewicht bereikt (instelbaar in het EM-01005-paneel).' },
  single: { phase: 'C', screen: 'FEED', watch: ['EM-01005', 'PICS-02001', 'TIA-02001', 'AIAS-08004'],
    doit: 'Klik "Single cycle" (knoppen onder het EM-01005-paneel). Kleppen, kiln-luik (XV-01011) en pusher (XY-01009) staan in CAS: EM-01005 bedient ze, niet jij via de faceplates. Volg de stappen in het paneel en de lampjes ZSO/ZC. Kijk na de push op het KILN-display: korte drukpiek, temperatuur en O2 veranderen.',
    caution: 'Weigert de knop of valt de cyclus in Failed, dan staat de reden in het paneel en als melding: geen vrijgave (SEQ-02001 niet in 095 RUN, noodstop S1/S2/S3 ingedrukt) of geen hydraulische druk. Een getripte brander eerst herstarten (BMS: RESET, START).' },
  auto: { phase: 'D', screen: 'FEED', watch: ['EM-01005', 'WIAS-01001'],
    doit: 'Klik AUTO (wordt groen "AUTO ON"). Het paneel toont wanneer de volgende cyclus start. Laat cycli/h op 20.' },
  stable: { phase: 'D', screen: 'KILN', watch: ['TICS-04002', 'FIA-05003', 'FICAS-02001', 'AIAS-08004'],
    doit: 'Volg op het KILN-display: TICS-04002 zakt onder 50 % uitgang (brander naar minimum, extra lucht), FY-02001 verhoogt de primaire lucht. Na ± 20 min staat de voeding boven 1500 kg/h. Zet de simulatie op 5×.' },
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K3 brand in de chute
const K3: ScenarioDef = {
  id: 'K3-CHUTEFIRE',
  title: 'K3 · Brand in de voedingschute C-01005',
  level: 'gevorderd',
  initial: 'hot',
  setup: (t) => trackAck(t, 'TIAS-01001/HI_ALM'),
  briefing: 'Normaal bedrijf, voeding in automaat. Bewaak de voeding en reageer op afwijkingen in de chute.',
  instructorNote:
    'Na 60 s ontstaat brand in de chute (afval tussen de kleppen). TIAS-01001 loopt op: AH 80 °C, SHH 120 °C (SPLC stopt de apron feeder). ' +
    'Verwacht: alarm bevestigen, automatische voeding stoppen, stoom naar de chute (XV-01042) en de pushersectie (XV-01043). Na 15 min is ' +
    'de brandhaard weg (instructeur); als TIAS-01001 < 60 °C: stoom dicht en voeding hervatten.',
  timeline: [
    { at: 60, label: 'Brand in de voedingschute', apply: (t) => t.feed.setMalfunction('chuteFire', 1) },
    { at: 900, label: 'Brandhaard gedoofd / verwijderd (instructeur)', apply: (t) => t.feed.setMalfunction('chuteFire', 0) },
  ],
  actions: [
    { id: 'ack', text: 'Bevestig het alarm TIAS-01001 HI (chutetemperatuur)', hint: 'Alarmbanner of FEED-display.', from: 60, until: 600, points: 10, check: (t) => acked(t, 'TIAS-01001/HI_ALM'), why: 'Een stijgende chutetemperatuur met de luik dicht wijst op smeulend afval in de chute.' },
    { id: 'stopfeed', text: 'Stop de automatische voeding (EM-01005 AUTO uit)', hint: 'EM-01005-paneel.', from: 60, until: 900, points: 20, check: (t) => !t.feedAuto.on, why: 'Geen nieuwe lading op een brandende chute en het luik niet openen naar een brandende kamer.' },
    { id: 'steam', text: 'Open de stoom naar de chute XV-01042', hint: 'FEED-display, rechts van de chute.', from: 60, until: 900, points: 25, check: (t) => dcSp(t, 'XV-01042') === 1, why: 'Stoom verdringt de zuurstof en dooft de brand (PD: stoom in de chute voor brandbestrijding).' },
    { id: 'steam2', text: 'Open de stoom naar de pushersectie XV-01043', hint: '', from: 60, until: 1200, points: 15, check: (t) => dcSp(t, 'XV-01043') === 1, why: 'Brandend afval kan in de pushersectie liggen.' },
    { id: 'cool', text: 'Chutetemperatuur terug normaal (TIAS-01001 < 60 °C)', hint: 'Stoom aan laten tot de temperatuur gezakt is.', from: 900, until: 2400, points: 10, check: (t) => t.plant.ai('TIAS-01001').pv < 60 && t.feed.fire < 0.05, why: 'Stoom te vroeg dicht → de brand kan opnieuw opflakkeren.' },
    { id: 'closesteam', text: 'Sluit de stoom (XV-01042 en XV-01043)', hint: '', from: 900, until: 2700, points: 10, check: (t) => dcSp(t, 'XV-01042') === 0 && dcSp(t, 'XV-01043') === 0 && t.plant.ai('TIAS-01001').pv < 60, why: 'Stoom bevochtigt het afval en kost warmte in de kiln.' },
    { id: 'resume', text: 'Hervat de voeding (apron feeder in dienst, EM-01005 AUTO)', hint: 'M-01001 kan door de SHH-interlock gestopt zijn: herstart.', from: 900, until: 3000, points: 10, check: (t) => t.feedAuto.on && dcPv(t, 'M-01001') === 1 && t.plant.ai('TIAS-01001').pv < 60, why: 'De kiln heeft afval nodig om zonder brandstof op temperatuur te blijven.' },
  ],
  penalties: [
    { id: 'trip', text: 'Brandertrip', points: 30, check: (t) => t.seq.tripped },
    { id: 'tshh', text: 'Chutetemperatuur hoog-hoog (SPLC) bereikt', points: 10, check: (t) => t.plant.ai('TIAS-01001').pv > 120 },
  ],
  maxTime: 3600,
};

const K3_GUIDE = guide(K3, {
  title: 'BRAND IN DE CHUTE', strict: false,
  intro: 'Normaal bedrijf. Bewaak de chutetemperatuur TIAS-01001 en reageer zodra ze stijgt. De uitleg links volgt de verwachte reacties.',
  phases: [
    { id: 'A', title: 'A · Herkennen en voeding stoppen', why: 'Smeulend afval in de chute (tussen de kleppen of in de pushersectie) warmt de chute op terwijl het luik dicht is. Eerst geen nieuwe lading meer.' },
    { id: 'B', title: 'B · Blussen met stoom', why: 'LP-stoom naar de chute en de pushersectie verdringt de lucht. XV-01042/43 zijn FC: bij uitval van de instrumentlucht gaan ze dicht.' },
    { id: 'C', title: 'C · Herstel', why: 'Pas als de temperatuur normaal is: stoom dicht en de voeding hervatten.' },
  ],
  sheet: [
    { label: 'TIAS-01001', value: 'normaal 40–55 °C, AH 80 °C, SHH 120 °C (SPLC)' },
    { label: 'SHH-actie', value: 'apron feeder M-01001 stopt (interlock)' },
    { label: 'Stoom', value: 'XV-01042 chute, XV-01043 pushersectie' },
    { label: 'Hervatten', value: 'TIAS-01001 < 60 °C' },
  ],
  keyTags: ['TIAS-01001', 'TIAS-01001A', 'TIAS-01001B', 'EM-01005', 'WIAS-01001', 'TIA-02001'],
}, {
  ack: { phase: 'A', screen: 'FEED', watch: ['TIAS-01001', 'TIAS-01001A', 'TIAS-01001B'],
    doit: 'TIAS-01001 HI (80 °C): bevestig het alarm. Kijk op het FEED-display: beide sensoren A en B stijgen samen → echte temperatuurstijging, geen sensorfout.' },
  stopfeed: { phase: 'A', screen: 'FEED', watch: ['EM-01005', 'WIAS-01001'],
    doit: 'Zet AUTO uit in het EM-01005-paneel. Een lopende cyclus mag je laten uitlopen tot het luik dicht is.',
    caution: 'Open het kiln-luik niet om de brandende lading "snel in de kiln te duwen": de chute staat dan open naar de kiln en de brand krijgt lucht.' },
  steam: { phase: 'B', screen: 'FEED', watch: ['TIAS-01001', 'XV-01042'],
    doit: 'Open XV-01042 (faceplate → OPEN). Volg TIAS-01001: de stijging stopt en de temperatuur daalt.' },
  steam2: { phase: 'B', screen: 'FEED', watch: ['TIAS-01001', 'XV-01043'],
    doit: 'Open ook XV-01043 naar de pushersectie.' },
  cool: { phase: 'C', screen: 'FEED', watch: ['TIAS-01001'],
    doit: 'Laat de stoom aan tot TIAS-01001 onder 60 °C is. Bij SHH (120 °C) is de apron feeder door de SPLC gestopt.' },
  closesteam: { phase: 'C', screen: 'FEED', watch: ['TIAS-01001', 'XV-01042', 'XV-01043'],
    doit: 'Sluit XV-01042 en XV-01043. Blijf TIAS-01001 even volgen: stijgt ze opnieuw, dan stoom terug open.' },
  resume: { phase: 'C', screen: 'FEED', watch: ['M-01001', 'WIAS-01001', 'EM-01005'],
    doit: 'Start M-01001 opnieuw als hij door de interlock gestopt is (reset first-out op de faceplate als dat gevraagd wordt) en zet EM-01005 terug op AUTO.' },
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K4 (zonder gids)
const K4: ScenarioDef = {
  id: 'K4-HYDPUMP',
  title: 'K4 · Uitval hydraulische pomp P-01001-A',
  level: 'basis',
  initial: 'hot',
  briefing: 'Normaal bedrijf, voeding in automaat.',
  instructorNote: 'Na 60 s valt pomp A uit: de druk zakt (PIA-01001 AL), de voedingscyclus valt in Failed. Verwacht: pomp B starten, cyclus herstarten / AUTO terug aan.',
  timeline: [{ at: 60, label: 'Hydraulische pomp P-01001-A defect', apply: (t) => t.feed.setMalfunction('pumpAFail', 1) }],
  actions: [
    { id: 'pumpb', text: 'Start de reservepomp M-01001-B', hint: 'PIA-01001 laag.', from: 60, until: 400, points: 40, check: (t) => dcPv(t, 'M-01001-B') === 1, why: 'Zonder hydraulische druk kan het kiln-luik niet sluiten (luchtinlaat in de kiln!).' },
    { id: 'resume', text: 'Voeding terug in automaat', hint: 'Herstart EM-01005 of zet AUTO aan.', from: 60, until: 900, points: 30, check: (t) => t.feedAuto.on && t.plant.em('EM-01005').state !== 'Failed', why: 'De kiln heeft afval nodig om op temperatuur te blijven zonder brandstof.' },
  ],
  penalties: [],
  maxTime: 1800,
};


// ═══════════════════════════════════════════════════════════════════════════════════════════════ K6 stoomafname
/*
 * De afnemer zelf (turbine, stadsverwarming) is niet gemodelleerd: de instructeur stuurt de stoomvraag van de rendering
 * plant (ws.inputs.renderingDemand). Het gevolg wel: exportnet (PIC-08008), trommeldruk (PICAS-08001B → PCV-08001 /
 * afblaas PCV-08002), shrink/swell op het trommelniveau, inspuiting (TIC-08012) en – bij een te trage reactie – de SIS.
 */
const K6_DEMAND = (t: World, v: number): void => { t.ws.inputs.renderingDemand = v; };
const lerp = (a: number, b: number, f: number): number => a + (b - a) * f;
const K6: ScenarioDef = {
  id: 'K6-STEAMDEMAND',
  title: 'K6 · Sterk wisselende stoomafname (stadsverwarming, turbinetrip)',
  level: 'gevorderd',
  initial: 'hot',
  briefing:
    'Normaal bedrijf: voeding in automaat, ketel op druk, stoom naar de rendering plant en de voorverwarmer. De afnemer ' +
    'stroomafwaarts (stoomturbine en stadsverwarming) meldt een onrustige avond. Houd de ketel en de kiln stabiel en ' +
    'beperk het afblazen van stoom.',
  instructorNote:
    'Fase 1 (2–17 min): de stadsverwarming slingert ±25 % met een periode van 5 min – driepuntsregeling en drukregeling moeten in AUTO ' +
    'blijven. Fase 2 (20 min): turbinetrip, de vraag valt in 5 s naar 10 %: het exportnet loopt vol, PICAS-08001B opent de afblaas ' +
    'PCV-08002 (split range > 50 %), shrink op het niveau. Verwacht: niets in MAN zetten, afvaldoorzet terugnemen (≤ 8 cycli/h) om het ' +
    'afblazen te beperken. Fase 3 (35 min): turbine terug, vraag naar 100 % in 2 min: doorzet terug naar 12/h, afblaas moet weer dicht. ' +
    'Fase 4 (45 min): koude avond, vraag 125 %: de ketel kan dat niet leveren, het net zakt (PIC-08008 LO) – PICAS-08001B knijpt de export ' +
    'om de trommeldruk te houden. Verwacht: doorzet verhogen (≥ 16/h) en de afnemer laten afschakelen in plaats van de trommeldruk te laten zakken. ' +
    'Simulatie op 5×.',
  timeline: [
    { at: 120, ramp: 900, label: 'Stadsverwarming slingert ±25 % (periode 5 min)', apply: (t, f) => K6_DEMAND(t, f >= 1 ? 1 : 1 + 0.25 * Math.sin(2 * Math.PI * 3 * f)) },
    { at: 1200, ramp: 5, label: 'Turbinetrip stroomafwaarts: stoomvraag valt naar 10 %', apply: (t, f) => K6_DEMAND(t, lerp(1, 0.1, f)) },
    { at: 2100, ramp: 120, label: 'Turbine terug in dienst: vraag naar 100 %', apply: (t, f) => K6_DEMAND(t, lerp(0.1, 1, f)) },
    { at: 2700, ramp: 300, label: 'Koude avond: stadsverwarming vraagt 125 %', apply: (t, f) => K6_DEMAND(t, lerp(1, 1.25, f)) },
    { at: 3300, ramp: 120, label: 'Vraag terug naar 100 %', apply: (t, f) => K6_DEMAND(t, lerp(1.25, 1, f)) },
  ],
  actions: [
    { id: 'auto', text: 'Laat LICAS-08002, FIC-07001 en PICAS-08001B in hun normale mode tijdens het slingeren', hint: 'Niet ingrijpen met MAN.', from: 900, until: 1100, points: 15,
      check: (t) => t.plant.pid('LICAS-08002').target === 'AUTO' && t.plant.pid('FIC-07001').target === 'CAS' && t.plant.pid('PICAS-08001B').target === 'AUTO',
      why: 'De driepuntsregeling volgt de stoomvraag met de voorwaartskoppeling; de drukregelaar vangt de rest. Met de hand ingrijpen tegen een slingering maakt ze meestal erger.' },
    { id: 'vent', text: 'Na de turbinetrip: afblaas PCV-08002 opent vanzelf (PICAS-08001B > 50 %)', hint: 'BOILER-display, stoomexport.', from: 1200, until: 1500, points: 10,
      check: (t) => t.ws.inputs.pcv08002 > 0.3,
      why: 'De warmte van de kiln en de SCC valt niet weg: wat het net niet afneemt, moet via de afblaas weg, anders stijgt de trommeldruk tot de SIS (PIAS-08001 SHH) de noodschoorsteen opent.' },
    { id: 'reduce', text: 'Neem de afvaldoorzet terug (≤ 8 cycli/h) om het afblazen te beperken', hint: 'FEED-display, voedingsautomaat.', from: 1200, until: 1600, points: 20,
      check: (t) => !t.feedAuto.on || t.feedAuto.perHour <= 8,
      why: 'Afblazen is verloren stoom en demiwater (en lawaai). Minder afval = minder warmte, al reageert de kiln traag (minuten).' },
    { id: 'restore', text: 'Turbine terug: doorzet weer naar normaal (≥ 12 cycli/h, automaat aan)', hint: 'Vraag weer 100 %.', from: 2100, until: 2700, points: 15,
      check: (t) => t.feedAuto.on && t.feedAuto.perHour >= 12,
      why: 'Zonder meer afval levert de ketel niet genoeg en zakt het exportnet.' },
    { id: 'ventclosed', text: 'Afblaas weer dicht (PCV-08002 < 5 %)', hint: 'PICAS-08001B onder 50 %.', from: 2100, until: 2900, points: 10,
      check: (t) => t.ws.inputs.pcv08002 < 0.05,
      why: 'Bij normale vraag hoort de afblaas dicht te zijn; blijft hij open, dan staat de drukregelaar verkeerd of in MAN.' },
    { id: 'more', text: 'Koude avond: verhoog de doorzet (≥ 16 cycli/h)', hint: 'PIC-08008 LO: het net zakt.', from: 2700, until: 3300, points: 20,
      check: (t) => t.feedAuto.on && t.feedAuto.perHour >= 16,
      why: 'De ketel heeft geen eigen branders: meer stoom kan alleen via meer warmte uit de kiln en de SCC. PICAS-08001B houdt de trommeldruk door de export te knijpen; de afnemer krijgt minder.' },
  ],
  penalties: [
    { id: 'sis', text: 'Ketelbeveiliging (SIS) aangesproken', points: 40, check: (t) => t.boiler.trip() !== null },
    { id: 'psv', text: 'Veiligheidsklep trommel of oververhitter open', points: 20, check: (t) => t.ws.boiler.out.steam.psv + t.ws.boiler.out.steam.psvDrum > 0.01 },
    { id: 'lvlman', text: 'Trommelniveauregeling LICAS-08002 niet in AUTO', points: 15, check: (t) => t.plant.pid('LICAS-08002').target !== 'AUTO' },
    { id: 'lvl', text: 'Trommelniveau buiten ±150 mm', points: 10, check: (t) => Math.abs(t.boiler.level()) > 150 },
    { id: 'drum', text: 'Trommeldruk onder 37 barg (export niet geknepen)', points: 10, check: (t) => t.plant.pid('PICAS-08001B').pv < 37 },
  ],
  maxTime: 3600,
  speedHint: 5,
};

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K7 rondleiding hot plant
/*
 * Geleide rondleiding door de warme installatie: per L2-scherm minstens één stap. De trainee leert waar de regelingen
 * zitten (scherm, faceplate, trendgroep) en wat er gebeurt als hij iets verandert. Elke stap heeft voorwaarden die live
 * afgevinkt worden: UI-gebeurtenissen (notes `ui:opened:…`, gezet door de HMI) en procesreacties t.o.v. een basiswaarde
 * die bij het begin van de stap vastgelegd wordt (`onStart`).
 */
type Cond = { label: string; ok: (t: World) => boolean };
const ui = (t: World, k: string): boolean => t.notes[`ui:${k}`] === true;
const onDisp = (id: string, name: string): Cond => ({ label: `Scherm ${name} geopend`, ok: (t) => ui(t, `opened:display:${id}`) });
const onFp = (tag: string): Cond => ({ label: `Faceplate ${tag} geopend`, ok: (t) => ui(t, `opened:faceplate:${tag}`) });
const onTrend = (id: string, title: string): Cond => ({ label: `Trendgroep "${title}" geopend`, ok: (t) => ui(t, `opened:trend:${id}`) });
const pvOf = (t: World, tag: string): number => { const m = t.plant.mod(tag); return m && 'pv' in m && typeof m.pv === 'number' ? m.pv : NaN; };
const k7 = (t: World, k: string): number => Number(t.notes[`k7:${k}`] ?? 0);
/** procesreacties worden op een gefilterde waarde (τ 2 min) beoordeeld: elke push laat O2 en de kilntemperatuur schommelen */
const K7_EMA = ['AI-16030', 'FICAS-02001', 'AI-04011', 'TIA-02001', 'FIA-06003', 'TICAS-04001', 'TIAS-08011', 'PIC-08008', 'FIC-16021', 'FIA-12002', 'FIC-12005', 'SIC-14001', 'PIAS-11009', 'PDIS-11007', 'FY-08001'];
const ema = (t: World, tag: string): number => Number(t.notes[`k7:ema:${tag}`] ?? pvOf(t, tag));
const k7base = (t: World, map: Record<string, string>): void => { for (const [k, tag] of Object.entries(map)) t.notes[`k7:${k}`] = ema(t, tag); };
/** originele samenstelling van SW1, om na de voedingsstap terug te zetten */
const K7_WASTE = new WeakMap<World, FuelSpec>();

interface TourStep extends StepText {
  id: string;
  title: string;
  why: string;
  conds: Cond[];
  confirm?: boolean;
  onStart?: (t: World) => void;
  points?: number;
}
const K7_STEPS: TourStep[] = [
  // ── A · voeding ──
  { id: 'feed', phase: 'A', screen: 'FEED', title: 'Open het FEED-scherm en de trendgroep "Voeding"',
    why: 'Het FEED-scherm toont de weg van het afval: bunker → apron feeder C-01002 → chute C-01005 met luchtsluis → pusher → kiln. De trendgroep toont per push het chutegewicht en de reactie van de kiln.',
    doit: 'Klik in de navigatiebalk op Feed. Open daarna de trendgroepen (werkbalk, icoon "Trendgroepen") en kies "Voeding C-01005". Elke duwslag is een daling van WIAS-01001 en een korte piek op TIA-02001.',
    watch: ['WIAS-01001', 'EM-01005', 'TIA-02001'],
    conds: [onDisp('FEED', 'FEED'), onTrend('FEED', 'Voeding C-01005')] },
  { id: 'waste', phase: 'A', screen: 'FEED', title: 'Andere afvalsamenstelling: zoek het effect',
    why: 'Het afval in de bunker is nu veel droger en rijker aan kunststof (stookwaarde 20 i.p.v. 14 MJ/kg). FY-02001 berekent de luchtvraag uit de stookwaarde en het debiet (× λ): FICAS-02001 krijgt in CAS een hoger setpoint. Meer warmte in het rookgas geeft meer stoom.',
    doit: 'De instructeur heeft de samenstelling van SW1 gewijzigd. Open "Waste composition" (bovenaan) en bekijk SW1: C, H, vocht, as en de LHV. Zoek dan het effect: trendgroep "Primaire lucht F-02001" (FICAS-02001 PV/SP stijgen) en "Stoomtrommel G-08001" of "Ketel B-08001" (FY-08001 stijgt). Wacht tot de luchtvraag merkbaar gestegen is (± 5–10 min, simulatie op 5×).',
    watch: ['FICAS-02001', 'FY-08001', 'AIAS-08004', 'TICS-04002'],
    caution: 'Afval met een hogere stookwaarde vraagt meer lucht: de ventilator F-02001 kan op zijn maximum komen. Dan zakt de O2 en stijgt CO.',
    onStart: (t) => {
      K7_WASTE.set(t, structuredClone(t.k.fuels.get('SW1').spec));
      t.k.fuels.setFromLHV('SW1', 20, 12, 8);
      k7base(t, { air0: 'FICAS-02001', steam0: 'FY-08001' });
    },
    conds: [{ label: 'Venster "Waste composition" geopend', ok: (t) => ui(t, 'opened:fuels') }, onTrend('AIR', 'Primaire lucht F-02001'),
      { label: 'Trendgroep "Stoomtrommel" of "Ketel" geopend', ok: (t) => ui(t, 'opened:trend:DRUM') || ui(t, 'opened:trend:BOILER') },
      { label: 'Luchtvraag FICAS-02001 > 1500 Nm³/h gestegen', ok: (t) => ema(t, 'FICAS-02001') > k7(t, 'air0') + 1500 }] },
  // ── B · kiln ──
  { id: 'kiln', phase: 'B', screen: 'KILN', title: 'Open het KILN-scherm, de faceplate FICAS-02001 en de trendgroep "Kiln"',
    why: 'De kiln wordt geregeld door drie dingen: de uitlaattemperatuur TICS-04002 (split range: < 50 % extra lucht, > 50 % brander), de primaire lucht FICAS-02001 (in CAS vanuit FY-02001) en de kilndruk PIC-02006 (ID-fan).',
    doit: 'De afvalsamenstelling is teruggezet; wacht tot de luchtvraag weer normaal is (het 20-minutengemiddelde van de voeding zakt traag). Klik op het KILN-scherm op FICAS-02001 (luchtdebiet onder de kiln) om de faceplate te openen: mode CAS, SP komt uit FY-02001. Open de trendgroep "Kiln H-02001".',
    watch: ['FICAS-02001', 'TICS-04002', 'TIA-02001', 'AI-04011'],
    onStart: (t) => { const sp = K7_WASTE.get(t); if (sp) t.k.fuels.set(sp); t.notes['k7:tRestore'] = t.plant.clock.now() / 1000; },
    conds: [onDisp('KILN', 'KILN'), onFp('FICAS-02001'), onTrend('KILN', 'Kiln H-02001'),
      { label: 'Luchtvraag weer stabiel (± 20 min na het terugzetten)', ok: (t) => t.plant.clock.now() / 1000 - k7(t, 'tRestore') >= 1200 && Math.abs(ema(t, 'FICAS-02001') - Number(t.notes['k7:slow'] ?? 0)) < 400 }] },
  { id: 'airup', phase: 'B', screen: 'KILN', title: 'Meer verbrandingslucht: FICAS-02001 in AUTO, SP + 2500 Nm³/h',
    why: 'Extra lucht die niet nodig is voor de verbranding moet mee opgewarmd worden: de kilnvoorkant koelt af, de O2 stijgt en het rookgasdebiet (en dus de trek) neemt toe. TICS-04002 compenseert met de split range.',
    doit: 'Zet FICAS-02001 in AUTO (faceplate) en verhoog het setpoint met ± 2500 Nm³/h. Volg AI-04011 (O2 kiln-uitlaat) en TIA-02001 in de trendgroep "Kiln" en "Gasanalyse". Wacht tot het effect zichtbaar is (± 3–5 min).',
    watch: ['FICAS-02001', 'AI-04011', 'TIA-02001', 'TICS-04002'],
    onStart: (t) => k7base(t, { air: 'FICAS-02001', o2: 'AI-04011', tia: 'TIA-02001' }),
    conds: [{ label: 'FICAS-02001 in AUTO', ok: (t) => pidAuto(t, 'FICAS-02001') },
      { label: 'Lucht ≥ basis + 2000 Nm³/h', ok: (t) => ema(t, 'FICAS-02001') >= k7(t, 'air') + 2000 },
      { label: 'O2 kiln-uitlaat AI-04011 ≥ 0,5 % gestegen', ok: (t) => ema(t, 'AI-04011') >= k7(t, 'o2') + 0.5 },
      { label: 'Kilnvoorkant TIA-02001 ≥ 20 °C gedaald', ok: (t) => ema(t, 'TIA-02001') <= k7(t, 'tia') - 20 }] },
  { id: 'airdown', phase: 'B', screen: 'KILN', title: 'Minder verbrandingslucht: SP 2500 Nm³/h onder de basis',
    why: 'Met minder lucht wordt de kilnvoorkant warmer en zakt de O2. Te weinig lucht geeft onvolledige verbranding: CO stijgt (AI-04015), eerst aan de kiln-uitlaat; de SCC moet dat opvangen.',
    doit: 'Verlaag het setpoint van FICAS-02001 tot ± 2500 Nm³/h onder de basiswaarde van de vorige stap. Volg O2 en CO in de trendgroep "Gasanalyse".',
    watch: ['FICAS-02001', 'AI-04011', 'AI-04015', 'TIA-02001'],
    caution: 'Ga niet onder ± 6 % O2 aan de kiln-uitlaat: CO loopt dan snel op.',
    conds: [{ label: 'Lucht ≤ basis − 2000 Nm³/h', ok: (t) => ema(t, 'FICAS-02001') <= k7(t, 'air') - 2000 },
      { label: 'O2 kiln-uitlaat ≥ 0,5 % onder de basis', ok: (t) => ema(t, 'AI-04011') <= k7(t, 'o2') - 0.5 },
      { label: 'Kilnvoorkant TIA-02001 ≥ 20 °C boven de basis', ok: (t) => ema(t, 'TIA-02001') >= k7(t, 'tia') + 20 }] },
  { id: 'aircas', phase: 'B', screen: 'KILN', title: 'FICAS-02001 terug in CAS',
    why: 'In CAS volgt de lucht de berekende vraag van FY-02001 (afval, lansen, λ en de extra lucht van TICS-04002). Een vergeten AUTO-regelaar reageert niet meer op een andere voeding.',
    doit: 'Zet FICAS-02001 terug in CAS.',
    watch: ['FICAS-02001', 'AI-04011'],
    conds: [{ label: 'FICAS-02001 in CAS', ok: (t) => pidAuto(t, 'FICAS-02001', 'CAS') }] },
  // ── C · SCC ──
  { id: 'scc', phase: 'C', screen: 'SCC', title: 'Open het SCC-scherm, de faceplate AIC-04001 en de trendgroep "SCC"',
    why: 'In de SCC (naverbrander) moet het gas ≥ 2 s boven 850 °C blijven. TICAS-04001 regelt de steunbrander B-04001. De secundaire lucht F-04001 volgt SY-04001 = max(AIC-04001 O2-regeling, TIC-04001 koeling, 30 %).',
    doit: 'Open het SCC-scherm en klik op AIC-04001 (O2-regeling van de secundaire lucht). Open de trendgroep "SCC I-04001 / brander B-04001".',
    watch: ['TICAS-04001', 'AIC-04001', 'SIC-04001', 'FIA-06003'],
    conds: [onDisp('SCC', 'SCC'), onFp('AIC-04001'), onTrend('SCC', 'SCC I-04001 / brander B-04001')] },
  { id: 'sccair', phase: 'C', screen: 'SCC', title: 'Meer secundaire lucht: AIC-04001 in MAN op 60 %',
    why: 'Meer lucht in de SCC koelt het gas: TICAS-04001 zakt en de brander B-04001 moet meer olie (FIA-06003) geven om 1100 °C te houden. Extra lucht kost dus brandstof; daarom regelt AIC-04001 normaal op de minimale O2.',
    doit: 'Zet AIC-04001 in MAN en de uitgang op 60 %. SIC-04001 (F-04001) volgt in CAS. Volg TICAS-04001, FIA-06003 en AI-04031 (O2 SCC-uitlaat).',
    watch: ['SIC-04001', 'TICAS-04001', 'FIA-06003', 'AI-04031'],
    onStart: (t) => k7base(t, { lfo: 'FIA-06003', tscc: 'TICAS-04001' }),
    conds: [{ label: 'AIC-04001 in MAN, uitgang ≥ 55 %', ok: (t) => pidAuto(t, 'AIC-04001', 'MAN') && t.plant.pid('AIC-04001').out >= 55 },
      { label: 'Olie B-04001 ≥ 10 kg/h gestegen of SCC ≥ 8 °C gedaald', ok: (t) => ema(t, 'FIA-06003') >= k7(t, 'lfo') + 10 || ema(t, 'TICAS-04001') <= k7(t, 'tscc') - 8 }] },
  { id: 'sccauto', phase: 'C', screen: 'SCC', title: 'AIC-04001 terug in AUTO',
    why: 'In AUTO zoekt de O2-regeling weer het minimum; de brander loopt terug.',
    doit: 'Zet AIC-04001 terug in AUTO.',
    watch: ['AIC-04001', 'SIC-04001', 'FIA-06003'],
    conds: [{ label: 'AIC-04001 in AUTO', ok: (t) => pidAuto(t, 'AIC-04001') }] },
  // ── D · ketel ──
  { id: 'boiler', phase: 'D', screen: 'BOILER', title: 'Open het BOILER-scherm en de trendgroepen "Stoomtrommel" en "Ketel"',
    why: 'De ketel heeft geen eigen brander: alle warmte komt uit de SCC (TI-08001). PICAS-08001B houdt de trommeldruk met een split range: 0–50 % = exportklep PCV-08001, 50–100 % = afblaas PCV-08002. LICAS-08002 regelt het niveau in driepuntsregeling (niveau, stoom FY-08001, voedingswater FIC-07001).',
    doit: 'Open het BOILER-scherm en de trendgroepen "Stoomtrommel G-08001" en "Ketel B-08001 opstart". Zoek op het scherm: trommeldruk PICAS-08001B, exportdruk PIC-08008, rookgasuitgang TIAS-08011, stoomtemperatuur TIC-08012.',
    watch: ['PICAS-08001B', 'PIC-08008', 'TIAS-08011', 'LICAS-08002'],
    conds: [onDisp('BOILER', 'BOILER'), onTrend('DRUM', 'Stoomtrommel G-08001'), onTrend('BOILER', 'Ketel B-08001 opstart')] },

  { id: 'export', phase: 'D', screen: 'BOILER', title: 'Exportstoomdruk: de afnemer vraagt minder stoom',
    why: 'De rendering plant (afnemer) neemt nu 40 % minder stoom af. Het exportnet loopt vol: PIC-08008 stijgt. PICAS-08001B houdt de trommeldruk en sluit de exportklep verder; is die dicht, dan opent de afblaas (> 50 %). De exportdruk hangt dus af van de vraag van de afnemer, de trommeldruk en de stand van PCV-08001.',
    doit: 'Open de faceplate van PIC-08008 (exportdruk) en volg in "Ketel" PIC-08008, de uitgang van PICAS-08001B en FY-08001.',
    watch: ['PIC-08008', 'PICAS-08001B', 'FY-08001'],
    onStart: (t) => { k7base(t, { pexp: 'PIC-08008' }); t.notes['k7:peak'] = pvOf(t, 'PIC-08008'); t.notes['k7:peakOn'] = true; t.ws.inputs.renderingDemand = 0.6; },
    conds: [onFp('PIC-08008'), { label: 'Exportdruk PIC-08008 ≥ 0,5 bar gestegen', ok: (t) => ema(t, 'PIC-08008') >= k7(t, 'pexp') + 0.5 }] },
  { id: 'exportback', phase: 'D', screen: 'BOILER', title: 'De afnemer neemt weer normaal af',
    why: 'Met de normale vraag zakt het net terug; PICAS-08001B opent de exportklep weer. Bij een te grote vraag zakt het net en knijpt PICAS-08001B de export om de trommeldruk te houden (zie K6).',
    doit: 'Volg hoe PIC-08008 terugzakt en de uitgang van PICAS-08001B weer opent (0–50 %).',
    watch: ['PIC-08008', 'PICAS-08001B', 'FY-08001'],
    onStart: (t) => { t.ws.inputs.renderingDemand = 1; },
    conds: [{ label: 'Exportdruk ≥ 0,5 bar onder de piek gezakt', ok: (t) => ema(t, 'PIC-08008') <= k7(t, 'peak') - 0.5 }] },
  { id: 'drumsp', phase: 'D', screen: 'BOILER', title: 'Trommeldruk: PICAS-08001B setpoint naar 37,5 barg',
    why: 'De exportklep gaat verder open, de trommel ontlaadt stoom: kortstondig meer stoom en swell (het niveau stijgt eerst doordat het water opbruist), daarna zakt het niveau en geeft FIC-07001 meer voedingswater. Een lagere druk betekent ook een lagere verzadigingstemperatuur (TI-08DRUM): het rookgas koelt iets verder af (TIAS-08011 daalt) en de exportdruk PIC-08008 zakt mee.',
    doit: 'Verlaag het setpoint van PICAS-08001B naar 37,5 barg. Kijk in "Stoomtrommel" naar het niveau (eerst omhoog!) en het voedingswater, in "Ketel" naar de uitgang van PICAS-08001B en TIAS-08011.',
    watch: ['PICAS-08001B', 'LICAS-08002', 'FIC-07001', 'TI-08DRUM', 'TIAS-08011', 'PIC-08008'],
    caution: 'Laat LICAS-08002 en FIC-07001 in AUTO/CAS: met de hand tegen swell ingrijpen geeft een niveautrip.',
    onStart: (t) => { t.notes['k7:peakOn'] = false; },
    conds: [{ label: 'SP PICAS-08001B ≤ 38 barg', ok: (t) => t.plant.pid('PICAS-08001B').sp <= 38 },
      { label: 'Trommeldruk ≤ 38,3 barg', ok: (t) => ema(t, 'PICAS-08001B') <= 38.3 }] },
  { id: 'drumback', phase: 'D', screen: 'BOILER', title: 'Trommeldruk terug naar 39,5 barg',
    why: 'Bij het opbouwen van de druk knijpt de exportklep: minder stoom naar het net (PIC-08008 zakt even), shrink op het niveau (het niveau zakt eerst).',
    doit: 'Zet het setpoint van PICAS-08001B terug op 39,5 barg en volg de shrink op LICAS-08002.',
    watch: ['PICAS-08001B', 'LICAS-08002', 'FY-08001', 'PIC-08008'],
    conds: [{ label: 'SP PICAS-08001B ≥ 39,5 barg', ok: (t) => t.plant.pid('PICAS-08001B').sp >= 39.5 },
      { label: 'Trommeldruk ≥ 39 barg', ok: (t) => ema(t, 'PICAS-08001B') >= 39 }] },
  { id: 'soot', phase: 'D', screen: 'BOILER', title: 'Rookgasuitgangstemperatuur: roetblazen (XV-08005)',
    why: 'Asafzetting op de pijpen isoleert: minder warmte naar het water, hogere rookgasuitgangstemperatuur TIAS-08011 en minder stoom. Roetblazen met stoom maakt de bundels schoon. Andere invloeden op TIAS-08011: meer rookgas (last, extra lucht), een hogere SCC-temperatuur en een hogere trommeldruk (verzadigingstemperatuur).',
    doit: 'Open XV-08005 (stoom naar de roetblazers) op het BOILER-scherm, laat hem ± 1 min open en sluit hem daarna. Volg TIAS-08011 en FY-08001 in "Ketel".',
    watch: ['XV-08005', 'TIAS-08011', 'FY-08001'],
    onStart: (t) => k7base(t, { tout: 'TIAS-08011' }),
    conds: [{ label: 'XV-08005 geopend', ok: (t) => t.notes['k7:sootOpen'] === true },
      { label: 'TIAS-08011 ≥ 8 °C gedaald', ok: (t) => ema(t, 'TIAS-08011') <= k7(t, 'tout') - 8 },
      { label: 'XV-08005 weer dicht', ok: (t) => dcSp(t, 'XV-08005') === 0 }] },
  { id: 'steamt', phase: 'D', screen: 'BOILER', title: 'Stoomtemperatuur en voedingswater: TIC-08012 en FIC-07001',
    why: 'TIC-08012 houdt de exportstoom op temperatuur door voedingswater in te spuiten (TCV-08012). FIC-07001 is de slaafregeling van de niveauregeling: het voedingswaterdebiet volgt de stoom (voorwaartskoppeling) en het niveau.',
    doit: 'Open de faceplates van TIC-08012 en FIC-07001 (mode, SP, uitgang) en bevestig.',
    watch: ['TIC-08012', 'FIC-07001', 'LICAS-08002'],
    confirm: true,
    conds: [onFp('TIC-08012'), onFp('FIC-07001')] },
  // ── E · quench ──
  { id: 'quench', phase: 'E', screen: 'QUENCH', title: 'Quench: bewaak tank T-09002 (LIAS-09001)',
    why: 'T-09002 levert het sproeiwater voor de EV-cooler. Ze wordt gevuld met de spui van de scrubber (FIC-12005) en, onder 40 %, met industriewater (XV-09001, dicht boven 70 %). Ze loopt leeg via de lansen: hoe heter het gas na de ketel, hoe meer water. Een te hoog niveau (spui > verbruik) of te laag niveau (XV-09001 defect) zijn de klassieke storingen.',
    doit: 'Open het QUENCH-scherm, de faceplate van LIAS-09001 en de trendgroep "Quench T-09001". Zoek ook XV-09001 (suppletie) en bevestig.',
    watch: ['LIAS-09001', 'XV-09001', 'TICA-09006', 'PICAS-09014'],
    confirm: true,
    conds: [onDisp('QUENCH', 'QUENCH'), onFp('LIAS-09001'), onTrend('QUENCH', 'Quench T-09001')] },
  // ── F · reactor / emissies ──
  { id: 'reactor', phase: 'F', screen: 'REACTOR', title: 'Reactor: emissies na het filter en aan de schouw',
    why: 'In de droge reactor binden kalk (HCl, SO2) en actieve kool (Hg, dioxines) de zure gassen; het filter vangt het reactieproduct op. AI-16030 (HCl na filter) corrigeert de kalkdosering via AIC-16030, AI-46032 (SOx) stuurt de bicarbonaatdosering. De schouwmetingen (AI-14001…14006) staan op het ID-fanscherm.',
    doit: 'Open het REACTOR-scherm, de trendgroep "Emissies (na filter / schouw)" en de faceplate van AIC-16030.',
    watch: ['AI-16030', 'FIC-16021', 'AI-46032', 'AI-14006'],
    conds: [onDisp('REACTOR', 'REACTOR'), onTrend('EMIS', 'Emissies (na filter / schouw)'), onFp('AIC-16030')] },
  { id: 'lime', phase: 'F', screen: 'REACTOR', title: 'Kalkdosering: AIC-16030 setpoint 30 mg/Nm³',
    why: 'Een lager HCl-setpoint na het filter = meer kalk (FIC-16021 in CAS). Meer kalk kost reagens en geeft meer reststof; te weinig belast de natte scrubber (meer NaOH, meer spui).',
    doit: 'Zet het setpoint van AIC-16030 op 30 mg/Nm³ en volg FIC-16021 en AI-16030 in "Emissies".',
    watch: ['AIC-16030', 'FIC-16021', 'AI-16030'],
    onStart: (t) => k7base(t, { lime: 'FIC-16021' }),
    conds: [{ label: 'SP AIC-16030 ≤ 35 mg/Nm³', ok: (t) => t.plant.pid('AIC-16030').sp <= 35 },
      { label: 'Kalk FIC-16021 ≥ 10 kg/h gestegen (of HCl na filter al ≤ 32 mg/Nm³)', ok: (t) => ema(t, 'FIC-16021') >= k7(t, 'lime') + 10 || ema(t, 'AI-16030') <= 32 }] },
  { id: 'limeback', phase: 'F', screen: 'REACTOR', title: 'AIC-16030 terug op 50 mg/Nm³',
    why: 'Het normale setpoint laat de scrubber het restant opvangen; zo blijft het kalkverbruik beperkt.',
    doit: 'Zet het setpoint van AIC-16030 terug op 50 mg/Nm³.',
    watch: ['AIC-16030', 'FIC-16021'],
    conds: [{ label: 'SP AIC-16030 ≥ 50 mg/Nm³', ok: (t) => t.plant.pid('AIC-16030').sp >= 50 }] },
  // ── G · doekenfilter ──
  { id: 'bhf', phase: 'G', screen: 'BHF', title: 'Doekenfilter: vervuiling via ΔP (PDIS-11007)',
    why: 'De koek op de zakken groeit: de drukval PDIS-11007 stijgt. Boven SP1 start de reiniging (pulse-jet per compartiment, uitlaatklep dicht), onder SP2 stopt ze: een zaagtand. Een ΔP die na de reiniging hoog blijft, wijst op verstopte zakken; een plots lage ΔP op een gescheurde zak (stof na filter AIA-46043 stijgt).',
    doit: 'Open het Bag filter-scherm, de faceplate van PDIS-11007 en het scherm Filter cleaning (L3) met de reinigingssequentie.',
    watch: ['PDIS-11007', 'AIA-46043', 'PIAS-11009'],
    conds: [onDisp('BHF', 'Bag filter'), onFp('PDIS-11007'), onDisp('BHFCLEAN', 'Filter cleaning')] },
  { id: 'clean', phase: 'G', screen: 'BHFCLEAN', title: 'Start een reinigingsronde met de hand (CLEAN)',
    why: 'Een handmatige ronde reinigt alle compartimenten na elkaar. Volg per compartiment: uitlaatklep dicht, 12 pulsen, klep open; de ΔP zakt per gereinigd compartiment.',
    doit: 'Klik op het Filter cleaning-scherm op CLEAN en volg PDIS-11007 en de stappen van de sequentie.',
    watch: ['PDIS-11007', 'PI-11001'],
    onStart: (t) => k7base(t, { dp: 'PDIS-11007' }),
    conds: [{ label: 'Handmatige reinigingsronde gestart', ok: (t) => t.notes['k7:cleanSeen'] === true },
      { label: 'ΔP PDIS-11007 ≥ 1 mbar gezakt of ronde afgewerkt', ok: (t) => ema(t, 'PDIS-11007') <= k7(t, 'dp') - 1 || t.notes['k7:cleanDone'] === true }] },
  // ── H · scrubber ──
  { id: 'scrub', phase: 'H', screen: 'SCRUBBER', title: 'Scrubber: open het scherm, AICA-12004, AIC-12002 en de trendgroep "Scrubber"',
    why: 'AICA-12004 regelt de pH met de NaOH-pomp: HCl en SO2 maken het water zuur. AIC-12002 regelt de geleidbaarheid (zoutgehalte) met de spui FIC-12005 naar T-09002.',
    doit: 'Open het SCRUBBER-scherm, de faceplates van AICA-12004 en AIC-12002 en de trendgroep "Scrubber: pH en spui".',
    watch: ['AICA-12004', 'FIA-12002', 'AIC-12002', 'FIC-12005'],
    conds: [onDisp('SCRUBBER', 'SCRUBBER'), onFp('AICA-12004'), onFp('AIC-12002'), onTrend('SCRUB', 'Scrubber: pH en spui')] },
  { id: 'ph', phase: 'H', screen: 'SCRUBBER', title: 'pH-setpoint naar 7,5',
    why: 'Een hogere pH vraagt meer NaOH (FIA-12002). Boven ± 8 neemt het water ook CO2 op: dat kost veel NaOH zonder nut.',
    doit: 'Zet het setpoint van AICA-12004 op 7,5 en volg FIA-12002.',
    watch: ['AICA-12004', 'FIA-12002'],
    onStart: (t) => k7base(t, { naoh: 'FIA-12002' }),
    conds: [{ label: 'SP AICA-12004 ≥ 7,4', ok: (t) => t.plant.pid('AICA-12004').sp >= 7.4 },
      { label: 'NaOH FIA-12002 ≥ 10 l/h gestegen', ok: (t) => ema(t, 'FIA-12002') >= k7(t, 'naoh') + 10 }] },
  { id: 'phback', phase: 'H', screen: 'SCRUBBER', title: 'pH-setpoint terug naar 7,0',
    why: 'pH 7 is het compromis tussen afvang van HCl/SO2 en NaOH-verbruik.',
    doit: 'Zet het setpoint van AICA-12004 terug op 7,0.',
    watch: ['AICA-12004', 'FIA-12002'],
    conds: [{ label: 'SP AICA-12004 ≤ 7,05', ok: (t) => t.plant.pid('AICA-12004').sp <= 7.05 }] },
  { id: 'spui', phase: 'H', screen: 'SCRUBBER', title: 'Spui: geleidbaarheidssetpoint AIC-12002 naar 50 mS/cm',
    why: 'Een lager zoutsetpoint = meer spui: FIC-12005 gaat open en T-09002 (quench) loopt sneller vol. De spui verbindt de scrubber met de quench: meer spui dan de lansen verbruiken, doet LIAS-09001 stijgen.',
    doit: 'Zet het setpoint van AIC-12002 op 50 mS/cm. Volg FIC-12005 en LIAS-09001 in "Scrubber: pH en spui".',
    watch: ['AIC-12002', 'FIC-12005', 'LIAS-09001'],
    onStart: (t) => k7base(t, { bd: 'FIC-12005' }),
    conds: [{ label: 'SP AIC-12002 ≤ 55 mS/cm', ok: (t) => t.plant.pid('AIC-12002').sp <= 55 },
      { label: 'Spui FIC-12005 ≥ 0,5 m³/h gestegen of op maximum', ok: (t) => ema(t, 'FIC-12005') >= Math.min(k7(t, 'bd') + 0.5, 4.8) }] },
  { id: 'spuiback', phase: 'H', screen: 'SCRUBBER', title: 'AIC-12002 terug op 80 mS/cm',
    why: 'Het normale setpoint houdt het zoutgehalte onder de grens van de pakking en de pompen, met zo weinig mogelijk spui.',
    doit: 'Zet het setpoint van AIC-12002 terug op 80 mS/cm.',
    watch: ['AIC-12002', 'FIC-12005'],
    conds: [{ label: 'SP AIC-12002 ≥ 80 mS/cm', ok: (t) => t.plant.pid('AIC-12002').sp >= 80 }] },
  // ── I · ID-fan ──
  { id: 'idf', phase: 'I', screen: 'IDF', title: 'ID-fan: de onderdrukmetingen van kiln tot fan',
    why: 'De ID-fan zuigt het gas door de hele lijn. Van de kiln (−1 mbar) tot de zuigzijde van de fan (± −45 mbar) kost elk apparaat drukval. Wie de drukken op een rij kent, vindt een verstopping of vervuiling meteen: het verschil over dat apparaat stijgt.',
    doit: 'Open het ID fan / Stack-scherm, de faceplate van PIC-02006 (kilndruk, SP voor de fan in cascade) en de trendgroep "Trek: onderdruk kiln → ID-fan".',
    watch: ['PIC-02006', 'SIC-14001', 'PIAS-11009', 'PIA-14001'],
    conds: [onDisp('IDF', 'ID fan / Stack'), onFp('PIC-02006'), onTrend('DRAFT', 'Trek: onderdruk kiln → ID-fan')] },
  { id: 'draft', phase: 'I', screen: 'IDF', title: 'Kilndruk-setpoint PIC-02006 naar −2 mbar',
    why: 'Meer onderdruk in de kiln = meer toerental van de ID-fan: alle drukken stroomafwaarts worden negatiever en er wordt meer valse lucht aangezogen (O2 stijgt, de rookgasstroom neemt toe).',
    doit: 'Zet het setpoint van PIC-02006 op −2 mbar. Volg SIC-14001 en de drukken in "Trek".',
    watch: ['PIC-02006', 'SIC-14001', 'PIAS-11009', 'PIA-14001'],
    onStart: (t) => k7base(t, { fan: 'SIC-14001', pbf: 'PIAS-11009' }),
    conds: [{ label: 'SP PIC-02006 ≤ −1,9 mbar', ok: (t) => t.plant.pid('PIC-02006').sp <= -1.9 },
      { label: 'ID-fan SIC-14001 ≥ 1 % sneller', ok: (t) => ema(t, 'SIC-14001') >= k7(t, 'fan') + 1 },
      { label: 'Filteruitgang PIAS-11009 ≥ 0,8 mbar negatiever', ok: (t) => ema(t, 'PIAS-11009') <= k7(t, 'pbf') - 0.8 }] },
  { id: 'draftback', phase: 'I', screen: 'IDF', title: 'Kilndruk-setpoint terug naar −1 mbar',
    why: '−1 mbar houdt de kiln dicht (geen rookgas naar buiten) met zo weinig mogelijk valse lucht.',
    doit: 'Zet het setpoint van PIC-02006 terug op −1 mbar. Einde van de rondleiding.',
    watch: ['PIC-02006', 'SIC-14001'],
    conds: [{ label: 'SP PIC-02006 ≥ −1,05 mbar', ok: (t) => t.plant.pid('PIC-02006').sp >= -1.05 }] },
];
const K7: ScenarioDef = {
  id: 'K7-TOUR',
  title: 'K7 · Rondleiding warme installatie (hot plant)',
  level: 'basis',
  initial: 'hot',
  setup: (t) => {
    // gebeurtenissen die maar even duren, onthouden voor de voorwaarden
    t.plant.onPost((dt: number) => {
      const a = Math.min(1, dt / 120);
      t.notes['k7:slow'] = t.notes['k7:slow'] === undefined ? pvOf(t, 'FICAS-02001') : Number(t.notes['k7:slow']) + Math.min(1, dt / 600) * (pvOf(t, 'FICAS-02001') - Number(t.notes['k7:slow']));
      for (const tag of K7_EMA) { const key = `k7:ema:${tag}`; t.notes[key] = t.notes[key] === undefined ? pvOf(t, tag) : Number(t.notes[key]) + a * (pvOf(t, tag) - Number(t.notes[key])); }
      if (t.notes['k7:peakOn'] === true) t.notes['k7:peak'] = Math.max(k7(t, 'peak'), pvOf(t, 'PIC-08008'));
      if (t.boiler.xvSoot.sp === 1) t.notes['k7:sootOpen'] = true;
      const man = t.fgtu.cleaning.manualRound;
      if (man) { t.notes['k7:cleanSeen'] = true; t.notes['k7:cleanBusy'] = true; }
      else if (t.notes['k7:cleanBusy'] === true) t.notes['k7:cleanDone'] = true;
    });
  },
  briefing:
    'De installatie draait warm: voeding in automaat, ketel op druk, rookgasreiniging in dienst. Je loopt per scherm de installatie door: ' +
    'waar staan de regelingen, wat zie je in de trends en wat gebeurt er als je iets verandert. Volg de gids; elke stap wordt afgevinkt zodra de voorwaarden vervuld zijn. Simulatie op 5×.',
  instructorNote:
    'Leerscenario zonder storingen. Bij de voedingsstap verandert het scenario de samenstelling van SW1 (20 MJ/kg, 12 % vocht, 8 % as) en zet ze bij de kilnstap terug. ' +
    'Bij de exportstap neemt de afnemer 40 % minder stoom af (één stap lang). De andere stappen zijn operatorhandelingen met een zichtbare procesreactie. ' +
    'Bespreek per scherm: welke regelaar, welke mode (CAS/AUTO/MAN) en welke trendgroep.',
  timeline: [],
  actions: K7_STEPS.map((s) => ({
    id: s.id, text: s.title, hint: s.doit, from: 0, until: 4 * 3600, points: s.points ?? 5, why: s.why, onStart: s.onStart,
    check: (t: World, e?: ScenarioEngine) => s.conds.every((c) => c.ok(t)) && (!s.confirm || !!e?.confirmed.has(s.id)),
  })),
  penalties: [
    { id: 'trip', text: 'Brandertrip', points: 20, check: (t) => t.seq.tripped || t.scc.seq.tripped },
    { id: 'sis', text: 'Ketelbeveiliging (SIS) aangesproken', points: 20, check: (t) => t.boiler.trip() !== null },
    { id: 'co', text: 'CO aan de SCC-uitlaat > 50 mg/Nm³ (te weinig lucht)', points: 10, check: (t) => pvOf(t, 'AI-04035') > 50 },
    { id: 'pkiln', text: 'Kilndruk positief (PICS-02001 > 0 mbar)', points: 10, check: (t) => pvOf(t, 'PICS-02001') > 0 },
  ],
  maxTime: 4 * 3600,
  speedHint: 5,
};
const K7_GUIDE: ScenarioDef = {
  ...K7,
  guide: {
    title: 'RONDLEIDING HOT PLANT',
    intro: 'Per scherm: waar zit de regeling, welke trendgroep toont het effect, en wat gebeurt er als je iets verandert. Zet na elke proef de regelaar terug.',
    phases: [
      { id: 'A', title: 'A · Voeding', why: 'De voeding bepaalt de warmte die binnenkomt. Een andere samenstelling verandert de luchtvraag, de temperaturen en de stoom.' },
      { id: 'B', title: 'B · Kiln', why: 'Verbrandingslucht is de belangrijkste knop van de kiln: ze bepaalt O2, CO en de temperatuur aan de voorkant.' },
      { id: 'C', title: 'C · SCC', why: 'De naverbrander houdt het gas heet genoeg; lucht die er niet nodig is, kost olie.' },
      { id: 'D', title: 'D · Ketel', why: 'Trommeldruk, exportdruk, niveau en rookgasuitgangstemperatuur hangen samen. Hier leer je wat elk ervan beïnvloedt.' },
      { id: 'E', title: 'E · Quench', why: 'De EV-cooler koelt het gas met water uit T-09002; die tank verbindt de quench met de scrubber.' },
      { id: 'F', title: 'F · Reactor en emissies', why: 'Waar meet je wat er uit de schouw gaat, en hoe stuurt dat de reagentia?' },
      { id: 'G', title: 'G · Doekenfilter', why: 'Vervuiling zie je aan de drukval; de reiniging houdt ze binnen de grenzen.' },
      { id: 'H', title: 'H · Scrubber', why: 'pH en zoutgehalte: twee regelingen met elk hun eigen gevolg (NaOH-verbruik, spui naar de quench).' },
      { id: 'I', title: 'I · ID-fan', why: 'De trek van kiln tot fan: wie de drukken kent, vindt een verstopping.' },
    ],
    sheet: [
      { label: 'Kiln', value: 'TICS-04002 1000 °C, PIC-02006 −1 mbar, O2 kiln ± 12 %' },
      { label: 'SCC', value: 'TICAS-04001 1100 °C (≥ 850 °C)' },
      { label: 'Ketel', value: 'PICAS-08001B 39,5 barg, niveau 0 mm, TIAS-08011 ± 350 °C' },
      { label: 'Quench', value: 'TICA-09006 195 °C, T-09002 40–70 %' },
      { label: 'Filter', value: 'PDIS-11007 reinigen > SP1, stop < SP2' },
      { label: 'Scrubber', value: 'pH 7,0, geleidbaarheid 80 mS/cm' },
    ],
    keyTags: ['TICS-04002', 'AI-04011', 'TICAS-04001', 'PICAS-08001B', 'PIC-08008', 'TIAS-08011', 'LIAS-09001', 'PDIS-11007', 'AICA-12004', 'PIC-02006'],
    steps: K7_STEPS.map((s) => ({ id: s.id, phase: s.phase, title: s.title, doit: s.doit, why: s.why, watch: s.watch, screen: s.screen, caution: s.caution, confirm: s.confirm, conds: s.conds,
      check: (t: World, e: ScenarioEngine) => s.conds.every((c) => c.ok(t)) && (!s.confirm || e.confirmed.has(s.id)) })),
  },
};

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K9 scrubber
/*
 * Geleid scenario over de natte rookgasreiniging in de warme installatie. Drie storingen, elk met de vraag "waar zie je
 * het en wanneer grijp je in":
 *   B  quenchpomp P-12002-A valt uit terwijl reservepomp B na onderhoud op LOCAL staat → geen automatische overname,
 *      UIC-12001 opent het noodwater uit T-12001 (FRP-bescherming); de operator neemt B in dienst en vult T-12001 bij;
 *   C  een batch met veel PVC en zwavel: de droge trap (kalk, bicarbonaat) loopt achter, HCl en SO2 na het filter
 *      pieken; de scrubber vangt de piek op (pH ↓, NaOH ↑), de schouw blijft schoon;
 *   D  de pH-meting AT-12001 drift: de regelaar ziet een te hoge pH en knijpt de NaOH dicht; de operator herkent het
 *      verschil met AT-12004 en neemt de regeling in MAN tot de meting gekalibreerd is.
 * Storingen en herstel zitten in `onStart` van de stappen (gids in strikte volgorde).
 */
const k9 = (t: World, k: string): number => Number(t.notes[`k9:${k}`] ?? 0);
const k9flag = (t: World, k: string): boolean => t.notes[`k9:${k}`] === true;
const K9_EMA = ['FIA-12002', 'AICA-12004'];
const k9ema = (t: World, tag: string): number => Number(t.notes[`k9:ema:${tag}`] ?? pvOf(t, tag));
const K9_WASTE = new WeakMap<World, FuelSpec>();
const atDiff = (t: World): number => Math.abs(pvOf(t, 'AT-12001') - pvOf(t, 'AT-12004'));

const K9_STEPS: TourStep[] = [
  // ── A · overzicht ──
  { id: 'over', phase: 'A', screen: 'SCRUBBER', title: 'Open het SCRUBBER-scherm, de faceplate AICA-12004 en de trendgroep "Scrubber: bewaking"',
    why: 'De scrubber bestaat uit twee delen met één gemeenschappelijke sump: de quench T-12002 koelt het gas tot ± 60 °C (verzadiging) en beschermt zo de FRP-kolom, de gepakte kolom R-12001 wast de laatste HCl en SO2 uit met natronloog. De sump wordt bijgevuld met industriewater (XV-12004 op niveau) en gespuid naar T-09002 (FIC-12005 op geleidbaarheid).',
    doit: 'Klik in de navigatiebalk op Scrubber. Open de faceplate van AICA-12004 (pH → NaOH-pomp) en de trendgroep "Scrubber: bewaking". Zoek op het scherm de twee quenchpompen P-12002-A/B, de twee circulatiepompen P-12001-A/B en de noodwatertank T-12001.',
    watch: ['AICA-12004', 'FIA-12002', 'FSA-12003', 'UY-12001', 'LICAS-12004'],
    conds: [onDisp('SCRUBBER', 'SCRUBBER'), onFp('AICA-12004'), onTrend('SCRUBOPS', 'Scrubber: bewaking')] },
  { id: 'limits', phase: 'A', screen: 'SCRUBBER', title: 'Ken de grenzen: waar grijpt de beveiliging in en waar jij',
    why: 'Wie de grenzen kent, grijpt in vóór de beveiliging het moet doen. De beveiligingen zijn hard (noodwater, pompen stop, SIS), jouw ingreep kan zacht zijn (reservepomp, regelaar in MAN, doorzet terug).',
    doit: 'Lees de grenzen op de faceplates en bevestig: quenchuitlaat UY-12001 HI 75 °C (jij), 85 °C noodwater (UIC-12001), 95 °C 2oo3 → SIS (FRP); quenchdebiet FSA-12003 LO 40 m³/h (jij), SLL 25 → noodwater; sumpniveau LICAS-12004 LO 45 % (jij), SLL 20 % → alle pompen stop; pH AICA-12004 LO 5,5 / HI 8,5; demister PDIAS-12006 HI 4 mbar (spoeling start zelf bij 3 mbar). Druk daarna op "Bevestig".',
    watch: ['UY-12001', 'FSA-12003', 'LICAS-12004', 'AICA-12004', 'PDIAS-12006', 'LIAS-12002'],
    confirm: true, conds: [] },
  // ── B · quench en FRP ──
  { id: 'quench', phase: 'B', screen: 'SCRUBBER', title: 'Quenchpomp P-12002-A valt uit – en de reserve neemt niet over',
    why: 'Zonder quenchwater komt het gas van ± 135 °C ongekoeld op de FRP-kolom (max. 95 °C). Normaal start de reservepomp vanzelf, maar P-12002-B staat na onderhoud nog op LOCAL: de DCS kan hem niet starten. UIC-12001 opent dan het noodwater uit T-12001 (onder perslucht, ± 50 min autonomie): de installatie is beschermd, maar de klok tikt.',
    doit: 'Bevestig de alarmen (FSA-12003 LL, noodwater). Open de faceplate van P-12002-B: zet hem op REMOTE en start hem. Zet P-12002-A op STOP, zodat hij na de herstelling niet vanzelf opnieuw start. Volg FSA-12003 en UY-12001; het noodwater sluit zelf 60 s nadat de quenchuitlaat onder 70 °C is.',
    watch: ['FSA-12003', 'UY-12001', 'P-12002-A', 'P-12002-B', 'XV-12001', 'LIAS-12002'],
    caution: 'Wacht niet op het noodwater om te handelen: T-12001 raakt leeg en zonder noodwater beslist de SIS (FRP > 95 °C → installatie uit).',
    onStart: (t) => { t.plant.dc('P-12002-B').local = true; t.plant.dc('P-12002-A').tripNow(); },
    conds: [{ label: 'Noodwater UIC-12001 aangesproken', ok: (t) => k9flag(t, 'emSeen') },
      { label: 'P-12002-B op REMOTE en in bedrijf', ok: (t) => !t.plant.dc('P-12002-B').local && dcPv(t, 'P-12002-B') === 1 },
      { label: 'P-12002-A op STOP', ok: (t) => dcSp(t, 'P-12002-A') === 0 },
      { label: 'Quenchdebiet FSA-12003 ≥ 40 m³/h', ok: (t) => pvOf(t, 'FSA-12003') >= 40 },
      { label: 'Noodwater weer dicht', ok: (t) => !t.fgtu.scrub.emergency.active }] },
  { id: 'repairA', phase: 'B', screen: 'SCRUBBER', title: 'P-12002-A hersteld: standby klaar en noodwatertank T-12001 bijvullen',
    why: 'Na een noodwaterinzet staat T-12001 lager. Onder 60 % (LIAS-12002 LO) is de reserve kleiner dan ontworpen; onder 30 % geeft de C&E het afval niet meer vrij. Vullen gebeurt met de handklep V-12401 (industriewater, ± 1 % per minuut).',
    doit: 'De monteur meldt P-12002-A hersteld. Controleer dat hij op REMOTE/AUTO staat en gestopt is (standby). Open V-12401 tot LIAS-12002 ≥ 85 % en sluit hem dan weer.',
    watch: ['P-12002-A', 'LIAS-12002', 'V-12401', 'PIAS-12011'],
    onStart: (t) => { t.plant.dc('P-12002-A').blockOn = false; },
    conds: [{ label: 'P-12002-A standby (AUTO, gestopt, geen storing)', ok: (t) => { const d = t.plant.dc('P-12002-A'); return d.target === 'AUTO' && d.sp === 0 && !d.blockOn && !d.local; } },
      { label: 'V-12401 geopend', ok: (t) => k9flag(t, 'refillSeen') },
      { label: 'LIAS-12002 ≥ 85 %', ok: (t) => pvOf(t, 'LIAS-12002') >= 85 },
      { label: 'V-12401 weer dicht', ok: (t) => k9flag(t, 'refillSeen') && dcSp(t, 'V-12401') === 0 }] },
  // ── C · zure piek ──
  { id: 'acid', phase: 'C', screen: 'REACTOR', title: 'Batch met veel PVC en zwavel: volg de zure piek door de lijn',
    why: 'De droge trap (kalk via FIC-16021, bicarbonaat via AIC-46032) rekent met een 20-minutengemiddelde en loopt dus achter op een plotse piek; de kalkdosering haalt zelfs haar maximum (300 kg/h). Wat de droge trap mist, komt in de scrubber: de pH zakt en AICA-12004 doseert meer NaOH. Zolang de NaOH-pomp reserve heeft, blijft de schouw schoon.',
    doit: 'Het afval in de bunker bevat nu zes keer meer chloor en vier keer meer zwavel. Open het REACTOR-scherm en volg HCl na het filter (AI-16030) en de kalk (FI-16021). Volg daarna in "Scrubber: bewaking" de pH en FIA-12002. Grijp niet in zolang de regelingen het halen; let wel op de reserve: AICA-12004-uitgang en de schouwwaarden AI-14005/AI-14006.',
    watch: ['AI-16030', 'FI-16021', 'AI-46032', 'AICA-12004', 'FIA-12002', 'AI-14006'],
    caution: 'Ingrijpen is nodig als de NaOH-uitgang AICA-12004 > 90 % gaat of de schouw-HCl stijgt: neem dan de afvaldoorzet terug (minder cycli per uur) en meld de batch.',
    onStart: (t) => {
      const sp = t.k.fuels.get('SW1').spec;
      K9_WASTE.set(t, structuredClone(sp));
      const u = sp.ultimate;
      if (u) t.k.fuels.update('SW1', { ultimate: { ...u, Cl: u.Cl * 6, S: u.S * 4, C: u.C - (5 * u.Cl + 3 * u.S) } });
      t.notes['k9:naoh0'] = k9ema(t, 'FIA-12002');
      t.notes['k9:hcl0'] = pvOf(t, 'AI-16030');
      t.notes['k9:hclMax'] = 0; // de piek telt vanaf de batch
    },
    conds: [onDisp('REACTOR', 'REACTOR'),
      { label: 'HCl na het filter AI-16030 fors gestegen (≥ 150 mg/Nm³ en ≥ 1,8 × de waarde vóór de batch)', ok: (t) => k9(t, 'hclMax') >= Math.max(150, 1.8 * k9(t, 'hcl0')) },
      { label: 'Kalk FI-16021 op maximum gezien (≥ 290 kg/h)', ok: (t) => k9(t, 'limeMax') >= 290 },
      { label: 'NaOH FIA-12002 ≥ 8 l/h boven de basis', ok: (t) => k9ema(t, 'FIA-12002') >= k9(t, 'naoh0') + 8 },
      { label: 'Schouw-HCl AI-14006 < 10 mg/Nm³', ok: (t) => pvOf(t, 'AI-14006') < 10 }] },
  { id: 'acidback', phase: 'C', screen: 'SCRUBBER', title: 'Normaal afval terug: de scrubber herstelt',
    why: 'Na de piek doseert de droge trap nog even te veel (gemiddelde), de scrubber krijgt minder zuur en AICA-12004 neemt de NaOH terug. De pH komt vanzelf terug naar het setpoint: een regeling die zijn werk doet, laat je met rust.',
    doit: 'De batch is op. Volg de pH terug naar 7,0 en AI-16030 terug naar normaal. Laat AICA-12004 in AUTO.',
    watch: ['AICA-12004', 'FIA-12002', 'AI-16030', 'FI-16021'],
    onStart: (t) => { const sp = K9_WASTE.get(t); if (sp) t.k.fuels.set(sp); },
    conds: [{ label: 'AICA-12004 in AUTO', ok: (t) => pidAuto(t, 'AICA-12004') },
      { label: 'HCl na het filter AI-16030 < 150 mg/Nm³', ok: (t) => pvOf(t, 'AI-16030') < 150 },
      { label: 'pH ≥ 6,95', ok: (t) => t.plant.pid('AICA-12004').pv >= 6.95 }] },
  // ── D · pH-meting ──
  { id: 'drift', phase: 'D', screen: 'SCRUBBER', title: 'pH-meting AT-12001 loopt weg',
    why: 'AICA-12004 regelt op het gemiddelde van AT-12001 en AT-12004. Een elektrode die drift, blijft "GOOD": de DCS merkt niets. De regelaar ziet een te hoge pH en knijpt de NaOH dicht, terwijl de echte pH zakt – de emissie volgt pas later. Het verschil tussen twee metingen van hetzelfde is je vroegste signaal.',
    doit: 'Vergelijk AT-12001 en AT-12004 (trend). Lopen ze meer dan 0,3 pH uit elkaar, zet AICA-12004 in MAN en houd de NaOH-dosering op de normale waarde (uitgang zoals vóór de storing, zie de trend). Meld de meting aan instrumentatie.',
    watch: ['AT-12001', 'AT-12004', 'AICA-12004', 'FIA-12002'],
    caution: 'In MAN volgt het setpoint de (foute) meting. Zet het setpoint terug op 7,0 voordat je weer naar AUTO gaat.',
    onStart: (t) => { t.notes['k9:out0'] = k9ema(t, 'AICA-12004'); t.plant.ai('AT-12001').setFault('DRIFT'); },
    conds: [{ label: 'Verschil AT-12001 / AT-12004 > 0,3 gezien', ok: (t) => k9flag(t, 'driftSeen') },
      { label: 'AICA-12004 in MAN', ok: (t) => t.plant.pid('AICA-12004').target === 'MAN' },
      { label: 'NaOH-uitgang op de normale waarde (≥ 70 % van vóór de storing)', ok: (t) => t.plant.pid('AICA-12004').out >= Math.max(2, 0.7 * k9(t, 'out0')) }] },
  { id: 'driftfix', phase: 'D', screen: 'SCRUBBER', title: 'AT-12001 gekalibreerd: AICA-12004 terug in AUTO',
    why: 'Pas als beide metingen weer overeenkomen, mag de regelaar weer zelf beslissen. Het setpoint moet eerst terug: in MAN heeft het de foute meting gevolgd.',
    doit: 'Instrumentatie heeft AT-12001 gekalibreerd. Controleer dat AT-12001 en AT-12004 weer overeenkomen, zet het setpoint van AICA-12004 op 7,0 en de regelaar in AUTO.',
    watch: ['AT-12001', 'AT-12004', 'AICA-12004'],
    onStart: (t) => t.plant.ai('AT-12001').setFault('NONE'),
    conds: [{ label: 'AT-12001 en AT-12004 binnen 0,1 pH', ok: (t) => atDiff(t) < 0.1 },
      { label: 'SP AICA-12004 = 7,0 (± 0,1)', ok: (t) => Math.abs(t.plant.pid('AICA-12004').sp - 7) <= 0.1 },
      { label: 'AICA-12004 in AUTO', ok: (t) => pidAuto(t, 'AICA-12004') }] },
  // ── E · samenvatting ──
  { id: 'wrap', phase: 'E', screen: 'SCRUBBER', title: 'Samenvatting: wanneer grijp je in?',
    why: 'Drie regels: (1) koeling eerst – zonder quenchwater heb je minuten, niet uren; (2) een regeling die het haalt, laat je werken, maar je bewaakt haar reserve (uitgang); (3) twee metingen die uit elkaar lopen, vertrouw je niet: regelaar in MAN.',
    doit: 'Overloop de drie situaties: wat zag je eerst, wat deed de beveiliging, wat deed jij? Druk op "Bevestig" om af te sluiten.',
    watch: ['UY-12001', 'AICA-12004', 'AI-14006'],
    confirm: true, conds: [] },
];
const K9: ScenarioDef = {
  id: 'K9-SCRUBBER',
  title: 'K9 · Scrubber in bedrijf: bewaken en ingrijpen',
  level: 'gevorderd',
  initial: 'hot',
  setup: (t) => {
    t.plant.onPost((dt: number) => {
      const a = Math.min(1, dt / 120);
      for (const tag of K9_EMA) { const key = `k9:ema:${tag}`; t.notes[key] = t.notes[key] === undefined ? pvOf(t, tag) : Number(t.notes[key]) + a * (pvOf(t, tag) - Number(t.notes[key])); }
      if (t.fgtu.scrub.emergency.active) t.notes['k9:emSeen'] = true;
      if (dcSp(t, 'V-12401') === 1) t.notes['k9:refillSeen'] = true;
      t.notes['k9:hclMax'] = Math.max(k9(t, 'hclMax'), pvOf(t, 'AI-16030'));
      t.notes['k9:limeMax'] = Math.max(k9(t, 'limeMax'), pvOf(t, 'FI-16021'));
      if (atDiff(t) > 0.3) t.notes['k9:driftSeen'] = true;
    });
  },
  briefing:
    'De installatie draait warm met de rookgasreiniging in dienst. Je leert de scrubber kennen: wat beschermt de FRP-kolom, hoe reageert de wasser op een zure piek en wanneer moet jij ingrijpen. ' +
    'Er volgen storingen; volg de gids en grijp in waar het nodig is. Simulatie op 5×.',
  instructorNote:
    'B: P-12002-B wordt op LOCAL gezet en P-12002-A valt uit (geen automatische overname, UIC-12001 opent het noodwater); bij de volgende stap wordt A hersteld. ' +
    'C: SW1 krijgt 6× chloor en 4× zwavel (kalk op maximum, HCl na filter piekt naar ± 190–370 mg/Nm³, pH ↓, NaOH ↑); bij de volgende stap teruggezet. ' +
    'D: AT-12001 drift (+0,4 pH/min, status blijft GOOD); bij de volgende stap gekalibreerd. Bespreek per storing: eerste signaal, beveiliging, operatoringreep.',
  timeline: [],
  actions: K9_STEPS.map((s) => ({
    id: s.id, text: s.title, hint: s.doit, from: 0, until: 3 * 3600, points: s.points ?? 10, why: s.why, onStart: s.onStart,
    check: (t: World, e?: ScenarioEngine) => s.conds.every((c) => c.ok(t)) && (!s.confirm || !!e?.confirmed.has(s.id)),
  })),
  penalties: [
    { id: 'frp', text: 'FRP-scrubber > 95 °C (SIS)', points: 30, check: (t) => t.fgtu.scrub.trip() !== null },
    { id: 'sll', text: 'Sumpniveau LICAS-12004 onder SLL (alle pompen stop)', points: 20, check: (t) => pvOf(t, 'LICAS-12004') < 20 },
    { id: 'tank', text: 'Noodwatertank T-12001 onder 30 % (afvalvoeding geblokkeerd)', points: 15, check: (t) => pvOf(t, 'LIAS-12002') < 30 },
    { id: 'hcl', text: 'Schouw-HCl AI-14006 boven de grenswaarde (10 mg/Nm³)', points: 15, check: (t) => pvOf(t, 'AI-14006') > 10 },
    { id: 'so2', text: 'Schouw-SO2 AI-14005 boven de grenswaarde (50 mg/Nm³)', points: 15, check: (t) => pvOf(t, 'AI-14005') > 50 },
    { id: 'phlo', text: 'pH van de wasvloeistof onder 6', points: 10, check: (t) => t.fgt.scrubber.out.pH < 6 },
    { id: 'trip', text: 'Brandertrip', points: 20, check: (t) => t.seq.tripped || t.scc.seq.tripped },
  ],
  maxTime: 3 * 3600,
  speedHint: 5,
};
const K9_GUIDE: ScenarioDef = {
  ...K9,
  guide: {
    title: 'SCRUBBER IN BEDRIJF',
    intro: 'Bij elke storing drie vragen: waar zie je het eerst, wat doet de beveiliging zelf, en wanneer moet jij ingrijpen?',
    phases: [
      { id: 'A', title: 'A · Overzicht en grenzen', why: 'Waar staan de regelingen en de beveiligingen, en wat zijn hun grenzen?' },
      { id: 'B', title: 'B · Quench beschermt de FRP', why: 'Koeling is de eerste plicht: zonder quenchwater is de kunststofkolom in minuten verloren.' },
      { id: 'C', title: 'C · Zure piek', why: 'De droge trap vangt het meeste; de scrubber vangt de pieken. De regeling werkt, jij bewaakt haar reserve.' },
      { id: 'D', title: 'D · Foute meting', why: 'Een meting die drift, misleidt de regelaar. Twee metingen vergelijken is je beste verdediging.' },
      { id: 'E', title: 'E · Samenvatting', why: 'Wanneer grijp je in en wanneer laat je de automaat werken?' },
    ],
    sheet: [
      { label: 'Quench', value: 'FSA-12003 ± 57 m³/h (LO 40, SLL 25), UY-12001 ± 62 °C (HI 75, noodwater 85, SIS 95)' },
      { label: 'Sump', value: 'LICAS-12004 62–72 % (suppletie), LO 45 %, SLL 20 %' },
      { label: 'pH', value: 'AICA-12004 SP 7,0 (LO 5,5 / HI 8,5); AT-12001 en AT-12004 binnen 0,1' },
      { label: 'Zout', value: 'AIC-12002 80 mS/cm → spui FIC-12005 0,5–5 m³/h' },
      { label: 'Noodwater', value: 'T-12001: LIAS-12002 ≥ 85 %, PIAS-12011 ≥ 3 barg' },
      { label: 'Schouw', value: 'HCl < 10, SO2 < 50 mg/Nm³' },
    ],
    keyTags: ['FSA-12003', 'UY-12001', 'LICAS-12004', 'AICA-12004', 'AT-12001', 'AT-12004', 'FIA-12002', 'AI-16030', 'LIAS-12002', 'AI-14006'],
    steps: K9_STEPS.map((s) => ({ id: s.id, phase: s.phase, title: s.title, doit: s.doit, why: s.why, watch: s.watch, screen: s.screen, caution: s.caution, confirm: s.confirm, conds: s.conds,
      check: (t: World, e: ScenarioEngine) => s.conds.every((c) => c.ok(t)) && (!s.confirm || e.confirmed.has(s.id)) })),
  },
};

/** K7 als TypeScript (oorspronkelijke versie): enkel nog voor de gelijkwaardigheidstest met het script */
export const K7_TS = K7_GUIDE;
/** K7 als scenarioscript (configuratie): `scripts/k7-tour.json` */
export const K7_SCRIPT = compileScenario(k7Script as ScenarioScript);

/** K8 kilngedrag als scenarioscript: `scripts/k8-kiln.json` */
export const K8_SCRIPT = compileScenario(k8Script as ScenarioScript);

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K10 rookgasreiniging
/*
 * Geleid scenario over de droge rookgasreiniging (EV-cooler T-09001, droge reactor, doekenfilter S-11001):
 *   B  de verstuivingslucht van de lansen valt weg (PCV-09002): de lansen spuiten als drukmondstuk (D32 ~400 µm), water
 *      bereikt de kegel (natte bodem). De operator beperkt het water met een hoger setpoint, zonder de SIS-grens te naderen;
 *   C  doekbreuk in compartiment 4: stof na het filter en aan de schouw boven de grens. De operator zoekt het compartiment
 *      (één voor één afzetten en de stofmeting volgen) en zet het af;
 *   D  proef: een kouder EV-cooler-setpoint maakt de kalk efficiënter (minder verbruik), maar verkleint de marge tot het
 *      zuurdauwpunt; daarom terug naar 195 °C (bicarbonaat, marge, zakken).
 * Kalibratie en ontwerpregels: RRA-tool (Flue_Gas_Cleaning_Train: λ-tabel, waterbehoefte, dauwpunt), Calculation_quenchwater,
 * deltap_water_quench (lansmondstuk), Stoichiometric Correction (temperatuur-, vocht- en lastfactoren voor het reagens).
 */
const k10 = (t: World, k: string): number => Number(t.notes[`k10:${k}`] ?? 0);
const k10flag = (t: World, k: string): boolean => t.notes[`k10:${k}`] === true;
const K10_EMA = ['FI-16021'];
const k10ema = (t: World, tag: string): number => Number(t.notes[`k10:ema:${tag}`] ?? pvOf(t, tag));
const compOut = (t: World): number[] => t.fgtu.compMode.map((m, k) => (m === 'IN' ? -1 : k)).filter((k) => k >= 0);

const K10_STEPS: TourStep[] = [
  // ── A · overzicht ──
  { id: 'over', phase: 'A', screen: 'QUENCH', title: 'Open het QUENCH-scherm, de faceplate TICA-09006 en de trendgroep "Rookgasreiniging: bewaking"',
    why: 'De droge rookgasreiniging heeft drie stappen. De EV-cooler T-09001 koelt het ketelgas (± 360 °C) met verstoven water tot 195 °C: alles moet verdampen voor de bodem. In de droge reactor binden kalk en bicarbonaat HCl en SO2; het doekenfilter vangt stof en reactieproducten, en de koek op de zakken reageert verder.',
    doit: 'Klik op Quench. Open de faceplate van TICA-09006 (uitlaattemperatuur → TCV-09001…09004) en de trendgroep "Rookgasreiniging: bewaking". Zoek de luchtdruk PIA-09004 (verstuivingslucht) en de natte bodem LI-09016.',
    watch: ['TICA-09006', 'PIA-09004', 'LI-09016', 'TDI-09017', 'TIAS-09008'],
    conds: [onDisp('QUENCH', 'QUENCH'), onFp('TICA-09006'), onTrend('FGTOPS', 'Rookgasreiniging: bewaking')] },
  { id: 'limits', phase: 'A', screen: 'QUENCH', title: 'Ken de grenzen van de droge rookgasreiniging',
    why: 'Te heet beschadigt de zakken en maakt de kalk traag; te koud of te nat geeft aankoeking en zure corrosie. Tussen die twee ligt het werkgebied.',
    doit: 'Lees en bevestig: TICA-09006 SP 195 °C, HI 210 °C; TIAS-09008 HI 230 °C (jij), SHH 260 °C 2oo3 → noodschoorsteen (SIS); verstuivingslucht PIA-09004 LO 3 barg; natte bodem LI-09016 HI 20 kg/h; marge tot het zuurdauwpunt TDI-09017 LO 10 K; filter-ΔP PDIS-11007 HI 25 / HH 30 mbar; stof na filter AIA-46043 HI 10 / HH 20 mg/Nm³; schouw-stof AI-14001 10 mg/Nm³. Druk daarna op "Bevestig".',
    watch: ['TICA-09006', 'TIAS-09008', 'PIA-09004', 'LI-09016', 'TDI-09017', 'PDIS-11007', 'AIA-46043'],
    confirm: true, conds: [] },
  // ── B · verstuivingslucht ──
  { id: 'airloss', phase: 'B', screen: 'QUENCH', title: 'Verstuivingslucht valt weg: grove druppels en natte bodem',
    why: 'De tweestofslansen maken fijne druppels (D32 ± 40 µm) met perslucht. Zonder lucht spuiten ze als drukmondstuk: druppels van ± 400 µm verdampen niet meer binnen de toren en het water bereikt de kegel. Natte as koekt aan, sluit de draaischuif af en geeft zure corrosie. Meer water openen maakt het erger: de regelaar ziet de temperatuur niet stijgen.',
    doit: 'Bevestig PIA-09004 LO en LI-09016 HI. Beperk het water: verhoog het setpoint van TICA-09006 naar 210–220 °C. Ga niet hoger: bij 230 °C (TIAS-09008 HI) ben je te dicht bij de SIS (260 °C) en de zakgrens. Meld de persluchtstoring.',
    watch: ['PIA-09004', 'LI-09016', 'TICA-09006', 'TIAS-09008', 'LAH-09002'],
    caution: 'Zet de lansen niet uit: zonder water stijgt de uitlaat in een minuut naar 260 °C → noodschoorsteen.',
    onStart: (t) => { t.fgt.qw.inputs.airSet = 0; },
    conds: [{ label: 'Luchtdruk PIA-09004 LO gezien (< 3 barg)', ok: (t) => k10flag(t, 'airLo') },
      { label: 'Natte bodem LI-09016 > 20 kg/h gezien', ok: (t) => k10flag(t, 'wetSeen') },
      { label: 'SP TICA-09006 tussen 210 en 220 °C', ok: (t) => { const sp = t.plant.pid('TICA-09006').sp; return sp >= 209.5 && sp <= 220.5; } },
      { label: 'Uitlaat TT-09006 ≥ 205 °C en < 230 °C', ok: (t) => { const v = pvOf(t, 'TT-09006'); return v >= 205 && v < 230; } }] },
  { id: 'airback', phase: 'B', screen: 'QUENCH', title: 'Perslucht hersteld: setpoint terug naar 195 °C',
    why: 'Met lucht zijn de druppels weer fijn; de natte bodem verdwijnt. Het setpoint terug, anders verbruikt de droge reactor meer kalk.',
    doit: 'De compressor draait weer. Controleer PIA-09004 (± 4 barg) en LI-09016 (0), en zet het setpoint van TICA-09006 terug op 195 °C.',
    watch: ['PIA-09004', 'LI-09016', 'TICA-09006'],
    onStart: (t) => { t.fgt.qw.inputs.airSet = t.fgt.cfg.quenchWater.airNom; },
    conds: [{ label: 'PIA-09004 ≥ 3,5 barg', ok: (t) => pvOf(t, 'PIA-09004') >= 3.5 },
      { label: 'SP TICA-09006 = 195 °C (± 1)', ok: (t) => Math.abs(t.plant.pid('TICA-09006').sp - 195) <= 1 },
      { label: 'Natte bodem LI-09016 < 5 kg/h', ok: (t) => pvOf(t, 'LI-09016') < 5 }] },
  // ── C · doekbreuk ──
  { id: 'bagleak', phase: 'C', screen: 'BHF', title: 'Stof na het filter stijgt: zoek en isoleer het lekke compartiment',
    why: 'Een gescheurde zak laat ongefilterd gas door: de stofmeting na het filter (AIA-46043) en aan de schouw (AI-14001) springen omhoog, de ΔP verandert nauwelijks. Welk compartiment het is, zie je door ze één voor één af te zetten: als het lekke compartiment uit is, zakt het stof binnen een paar minuten.',
    doit: 'Open het BAG FILTER-scherm. Zet een compartiment op OUT, wacht ± 2 minuten en volg AIA-46043. Zakt het stof niet, zet het terug IN en probeer het volgende. Laat het lekke compartiment OUT staan.',
    watch: ['AIA-46043', 'AI-14001', 'PDIS-11007'],
    caution: 'Nooit meer dan één compartiment tegelijk af: met vijf compartimenten stijgt de ΔP al met ± 3 mbar (filtratiesnelheid omhoog).',
    onStart: (t) => t.fgt.baghouse.setMalfunction('bagLeak4', 0.05),
    conds: [onDisp('BHF', 'BAG FILTER'),
      { label: 'Stof AIA-46043 > 10 mg/Nm³ gezien', ok: (t) => k10flag(t, 'dustSeen') },
      { label: 'Alleen compartiment 4 buiten dienst', ok: (t) => { const o = compOut(t); return o.length === 1 && o[0] === 3; } },
      { label: 'Stof AIA-46043 < 10 mg/Nm³', ok: (t) => pvOf(t, 'AIA-46043') < 10 }] },
  { id: 'bagfix', phase: 'C', screen: 'BHF', title: 'Zakken vervangen: compartiment 4 terug in dienst',
    why: 'Na de herstelling gaat het compartiment terug IN: de ΔP zakt en de filtratiesnelheid is weer normaal.',
    doit: 'Onderhoud heeft de zakken van compartiment 4 vervangen. Zet compartiment 4 terug op IN en volg PDIS-11007 en AIA-46043.',
    watch: ['PDIS-11007', 'AIA-46043'],
    onStart: (t) => t.fgt.baghouse.setMalfunction('bagLeak4', 0),
    conds: [{ label: 'Alle compartimenten IN', ok: (t) => compOut(t).length === 0 },
      { label: 'Stof AIA-46043 < 10 mg/Nm³', ok: (t) => pvOf(t, 'AIA-46043') < 10 },
      { label: 'PDIS-11007 < 25 mbar', ok: (t) => pvOf(t, 'PDIS-11007') < 25 }] },
  // ── D · temperatuur en kalk ──
  { id: 'colder', phase: 'D', screen: 'REACTOR', title: 'Proef: EV-cooler kouder (170 °C) – wat doet de kalk?',
    why: 'Kalk bindt HCl en SO2 beter bij lagere temperatuur en meer vocht (de stoichiometrische correctie van Grundon rekent + 15 % reagens bij 150 i.p.v. 142 °C; de RRA-tabel kiest 110–135 °C). AIC-16030 ziet minder HCl na het filter en neemt de kalk terug. De prijs: meer water, een kleinere marge tot het zuurdauwpunt (TDI-09017) en minder activering van het bicarbonaat onder ± 140 °C.',
    doit: 'Zet het setpoint van TICA-09006 op 170 °C. Volg op het REACTOR-scherm FI-16021 (kalk) en AI-16030 (HCl na filter) en in de trend TDI-09017. Wacht tot de kalk merkbaar gezakt is (± 10–20 min).',
    watch: ['TICA-09006', 'FI-16021', 'AI-16030', 'TDI-09017'],
    caution: 'Onder ± 10 K marge (TDI-09017 LO) condenseert zuur op de wand en in het filter: zakken verkleven, de koek wordt nat. Dat is de ondergrens.',
    onStart: (t) => { t.notes['k10:lime0'] = k10ema(t, 'FI-16021'); },
    conds: [onDisp('REACTOR', 'REACTOR'),
      { label: 'SP TICA-09006 ≤ 172 °C', ok: (t) => t.plant.pid('TICA-09006').sp <= 172 },
      { label: 'Kalk FI-16021 ≥ 25 kg/h gezakt', ok: (t) => k10ema(t, 'FI-16021') <= k10(t, 'lime0') - 25 },
      { label: 'Dauwpuntmarge TDI-09017 ≥ 10 K', ok: (t) => pvOf(t, 'TDI-09017') >= 10 }] },
  { id: 'back195', phase: 'D', screen: 'QUENCH', title: 'Terug naar 195 °C – en waarom',
    why: '195 °C is een compromis: het bicarbonaat (SO2) activeert pas goed boven ± 140 °C en de reactor moet ook bij een koudere wand en bij lage last ruim boven het zuurdauwpunt blijven. Kouder bedrijf hoort bij een kalkinstallatie zonder bicarbonaat en vraagt een aangepaste sporenverwarming en bewaking.',
    doit: 'Zet het setpoint van TICA-09006 terug op 195 °C.',
    watch: ['TICA-09006', 'FI-16021'],
    conds: [{ label: 'SP TICA-09006 = 195 °C (± 1)', ok: (t) => Math.abs(t.plant.pid('TICA-09006').sp - 195) <= 1 }] },
  // ── E · samenvatting ──
  { id: 'wrap', phase: 'E', screen: 'QUENCH', title: 'Samenvatting: wanneer grijp je in?',
    why: 'Drie regels: (1) water dat niet verdampt is erger dan een paar graden te warm – beperk het, maar blijf onder 230 °C; (2) stof na het filter = zak stuk: zoek het compartiment, nooit meer dan één tegelijk af; (3) de temperatuur is een knop voor het reagensverbruik, met de dauwpuntmarge als ondergrens.',
    doit: 'Overloop de drie situaties: eerste signaal, wat de automatiek deed, wat jij deed. Druk op "Bevestig".',
    watch: ['TICA-09006', 'AIA-46043', 'FI-16021'],
    confirm: true, conds: [] },
];
const K10: ScenarioDef = {
  id: 'K10-FGT',
  title: 'K10 · Rookgasreiniging: EV-cooler, reactor en filter',
  level: 'gevorderd',
  initial: 'hot',
  setup: (t) => {
    t.plant.onPost((dt: number) => {
      const a = Math.min(1, dt / 120);
      for (const tag of K10_EMA) { const key = `k10:ema:${tag}`; t.notes[key] = t.notes[key] === undefined ? pvOf(t, tag) : Number(t.notes[key]) + a * (pvOf(t, tag) - Number(t.notes[key])); }
      if (pvOf(t, 'PIA-09004') < 3) t.notes['k10:airLo'] = true;
      if (pvOf(t, 'LI-09016') > 20) t.notes['k10:wetSeen'] = true;
      if (pvOf(t, 'AIA-46043') > 10) t.notes['k10:dustSeen'] = true;
      // schouwstof boven de grens: duur bijhouden (de doekbreuk zelf geeft een korte overschrijding)
      t.notes['k10:dustT'] = pvOf(t, 'AI-14001') > 10 ? k10(t, 'dustT') + dt : 0;
    });
  },
  briefing:
    'De installatie draait warm met de rookgasreiniging in dienst. Je leert de droge rookgasreiniging kennen: EV-cooler, droge reactor en doekenfilter. ' +
    'Er volgen storingen en één proef; volg de gids en grijp in waar het nodig is. Simulatie op 5×.',
  instructorNote:
    'B: de verstuivingslucht (PCV-09002) valt weg → D32 ± 400 µm, natte bodem ± 900 kg/h; de operator verhoogt TICA-09006 naar 210–220 °C. Bij de volgende stap is de lucht terug. ' +
    'C: doekbreuk compartiment 4 (5 % ongefilterd) → AIA-46043 ± 50 mg/Nm³; de operator zet compartimenten één voor één af. Bij de volgende stap zijn de zakken vervangen. ' +
    'D: proef met 170 °C: de kalk zakt ± 50 %, de dauwpuntmarge krimpt; terug naar 195 °C. Bespreek: eerste signaal, automatiek, ingreep.',
  timeline: [],
  actions: K10_STEPS.map((s) => ({
    id: s.id, text: s.title, hint: s.doit, from: 0, until: 3 * 3600, points: s.points ?? 10, why: s.why, onStart: s.onStart,
    check: (t: World, e?: ScenarioEngine) => s.conds.every((c) => c.ok(t)) && (!s.confirm || !!e?.confirmed.has(s.id)),
  })),
  penalties: [
    { id: 'sis', text: 'SIS rookgasreiniging (TIAS-09008 > 260 °C of FRP-quench)', points: 30, check: (t) => t.fgtu.trip() !== null },
    { id: 'hot', text: 'EV-cooler-uitlaat TIAS-09008 boven 230 °C (HI)', points: 10, check: (t) => pvOf(t, 'TIAS-09008') > 230 },
    { id: 'cone', text: 'Kegel EV-cooler vol (LAH-09002)', points: 15, check: (t) => pvOf(t, 'LAH-09002') > 0.5 },
    { id: 'dust', text: 'Schouwstof AI-14001 langer dan 10 min boven 10 mg/Nm³', points: 15, check: (t) => k10(t, 'dustT') > 600 },
    { id: 'dp', text: 'Filter-ΔP PDIS-11007 boven HH (30 mbar)', points: 15, check: (t) => pvOf(t, 'PDIS-11007') > 30 },
    { id: 'dew', text: 'Dauwpuntmarge TDI-09017 onder 0 K (zure condensatie)', points: 15, check: (t) => pvOf(t, 'TDI-09017') < 0 },
    { id: 'hcl', text: 'Schouw-HCl AI-14006 boven de grenswaarde (10 mg/Nm³)', points: 10, check: (t) => pvOf(t, 'AI-14006') > 10 },
    { id: 'trip', text: 'Brandertrip', points: 20, check: (t) => t.seq.tripped || t.scc.seq.tripped },
  ],
  maxTime: 3 * 3600,
  speedHint: 5,
};
const K10_GUIDE: ScenarioDef = {
  ...K10,
  guide: {
    title: 'ROOKGASREINIGING',
    intro: 'Bij elke situatie drie vragen: waar zie je het eerst, wat doet de automatiek, en wanneer moet jij ingrijpen?',
    phases: [
      { id: 'A', title: 'A · Overzicht en grenzen', why: 'Te heet, te koud, te nat: waar liggen de grenzen van de droge rookgasreiniging?' },
      { id: 'B', title: 'B · Verstuivingslucht', why: 'Alles moet verdampen voor de bodem. Grove druppels maken een natte bodem.' },
      { id: 'C', title: 'C · Doekbreuk', why: 'Stof na het filter is een kapotte zak. Zoek het compartiment, één tegelijk.' },
      { id: 'D', title: 'D · Temperatuur en kalk', why: 'Kouder is goedkoper in kalk, tot aan de dauwpuntmarge.' },
      { id: 'E', title: 'E · Samenvatting', why: 'Wanneer grijp je in en wanneer laat je de automaat werken?' },
    ],
    sheet: [
      { label: 'EV-cooler', value: 'TICA-09006 195 °C (HI 210); TIAS-09008 HI 230, SIS 260 °C' },
      { label: 'Lansen', value: 'PIA-09004 ± 4 barg (LO 3); LI-09016 natte bodem 0 (HI 20 kg/h)' },
      { label: 'Wand', value: 'TDI-09017 marge tot zuurdauwpunt ≥ 10 K' },
      { label: 'Reactor', value: 'AIC-16030 HCl na filter 50 mg/Nm³ → kalk FIC-16021; AIC-46032 SOx 400 → bicarbonaat' },
      { label: 'Filter', value: 'PDIS-11007 HI 25 / HH 30 mbar; AIA-46043 stof HI 10 / HH 20 mg/Nm³' },
      { label: 'Schouw', value: 'stof < 10, HCl < 10, SO2 < 50 mg/Nm³' },
    ],
    keyTags: ['TICA-09006', 'TIAS-09008', 'PIA-09004', 'LI-09016', 'TDI-09017', 'FI-16021', 'AI-16030', 'PDIS-11007', 'AIA-46043', 'AI-14001'],
    steps: K10_STEPS.map((s) => ({ id: s.id, phase: s.phase, title: s.title, doit: s.doit, why: s.why, watch: s.watch, screen: s.screen, caution: s.caution, confirm: s.confirm, conds: s.conds,
      check: (t: World, e: ScenarioEngine) => s.conds.every((c) => c.ok(t)) && (!s.confirm || e.confirmed.has(s.id)) })),
  },
};

export const SCENARIOS: ScenarioDef[] = [K1_GUIDE, K2_GUIDE, K3_GUIDE, K4, K6, K7_SCRIPT, K8_SCRIPT, K9_GUIDE, K10_GUIDE];
