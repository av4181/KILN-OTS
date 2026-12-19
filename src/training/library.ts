/**
 * Operatortrainingsscenario's rotary kiln Struga (laag 3).
 *   K1 – Volledige koude opstart (black plant → klaar voor afval): ketel, scrubber, quench, ID-fan, filter, kiln, SEQ-02001/04001, opwarmen, kalk.
 *   K2 – Voeding vast afval in dienst nemen: hydrauliek, apron feeder, batch, één cyclus, automaat.
 *   K3 – Brand in de voedingschute: alarm, voeding stoppen, stoom, herstel.
 *   K4 – Uitval hydraulische pomp P-01001-A (zonder gids).
 *   K6 – Sterk wisselende stoomafname (stadsverwarming, turbinetrip, koude avond) – gevolgen voor ketel en kiln.
 * K1–K3 hebben een opstartgids zoals TO-101: links per stap wat, waarom, let op en welke waarden te bewaken; rechts de volgorde,
 * het opstartblad en de kernwaarden.
 */
import type { GuideDef, GuideStep, ScenarioDef, World } from './engine';
import { setPlantDark } from '../controller/kilnWorld';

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

export const SCENARIOS: ScenarioDef[] = [K1_GUIDE, K2_GUIDE, K3_GUIDE, K4, K6];
