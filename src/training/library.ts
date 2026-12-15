/**
 * Operatortrainingsscenario's rotary kiln Struga (laag 3).
 *   K1 – Koude opstart kiln: ID-fan/kilndruk, afdichtingslucht, aandrijving, SEQ-02001 (spoelen, valve proving, ontsteken, opwarmen).
 *   K2 – Voeding vast afval in dienst nemen: hydrauliek, apron feeder, batch, één cyclus, automaat.
 *   K3 – Brand in de voedingschute: alarm, voeding stoppen, stoom, herstel.
 *   K4 – Uitval hydraulische pomp P-01001-A (zonder gids).
 *   K5 – Ketel in bedrijf nemen (voedingswater, ontgasser, trommel vullen) vóór de kiln en de SCC starten.
 *   K6 – Sterk wisselende stoomafname (stadsverwarming, turbinetrip, koude avond) – gevolgen voor ketel en kiln.
 * K1–K3 hebben een opstartgids zoals TO-101: links per stap wat, waarom, let op en welke waarden te bewaken; rechts de volgorde,
 * het opstartblad en de kernwaarden.
 */
import type { GuideDef, GuideStep, ScenarioDef, World } from './engine';
import { setBoilerOff } from '../controller/kilnWorld';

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

// ═══════════════════════════════════════════════════════════════════════════════════════════════ K1 koude opstart
const K1: ScenarioDef = {
  id: 'K1-COLDSTART',
  title: 'K1 · Koude opstart kiln (BMS SEQ-02001)',
  level: 'opstart',
  initial: 'cold',
  briefing:
    'De kiln H-02001 staat koud en stil; de ID-fan (PID 0014) draait en PIC-02006 houdt de kilndruk. Breng de kiln op temperatuur: ' +
    'afdichtingslucht en aandrijving in dienst, daarna de steunbrander B-02001 via SEQ-02001. De voeding blijft uit tot de kiln op temperatuur is.',
  instructorNote:
    'Geen storingen. Doel: correcte volgorde – kilndruk controleren, F-02002 en kilnaandrijving vóór de brander, startvoorwaarden lezen, ' +
    'START, spoelen (5 × kiln + ontslakkingskamer + SCC ≈ 11 min) en valve proving volgen, waakvlam/hoofdvlam, opwarmen 60 °C/h. ' +
    'Versnel de simulatie tijdens het spoelen (10×) en het opwarmen (50×).',
  timeline: [],
  actions: [
    { id: 'press', text: 'Controleer de kilndruk: PIC-02006 in AUTO op −1 mbar', hint: 'KILN-display linksboven.', from: 0, until: 600, points: 10, check: (t) => t.plant.pid('PIC-02006').target === 'AUTO' && Math.abs(t.plant.pid('PIC-02006').pv + 1) < 0.8, why: 'Een kiln in onderdruk lekt geen rookgas naar buiten; de ID-fan moet draaien vóór er lucht of vuur in de kiln komt.' },
    { id: 'seal', text: 'Start de afdichtingsluchtventilator M-02002 (F-02002)', hint: 'KILN-display rechtsonder.', from: 0, until: 900, points: 10, check: (t) => dcPv(t, 'M-02002') === 1, why: 'De afdichting aan de kiln-uitlaat wordt met lucht gekoeld; zonder koeling verbrandt ze zodra de kiln warm wordt.' },
    { id: 'drive', text: 'Start de kilnaandrijving (M-02003 en M-02004), SIC-02003 ± 0,4 rpm', hint: 'Beide motoren: één motor breekt de kiln niet los.', from: 0, until: 1200, points: 10, check: (t) => dcPv(t, 'M-02003') === 1 && dcPv(t, 'M-02004') === 1 && t.k.drive.rpm > 0.1, why: 'Een stilstaande kiln die opwarmt, buigt door (bovenkant warmer dan onderkant): de mantel en de banden raken beschadigd.' },
    { id: 'start', text: 'Start SEQ-02001 (BMS-display)', hint: 'Alle startvoorwaarden groen.', from: 0, until: 1800, points: 15, check: (t) => t.seq.step >= 20 && !t.seq.tripped, why: 'De sequentie voert spoelen, lektest en ontsteking automatisch en in de juiste volgorde uit (EN 746-2).' },
    { id: 'purge', text: 'Voorspoelen en valve proving geslaagd', hint: 'Spoelbalk en PIAS-05006 op het BMS-scherm.', from: 0, until: 3000, points: 15, check: (t) => t.seq.step >= 50 && t.seq.vpsResult === 'PASSED', why: 'Vijf volumewisselingen verwijderen een eventuele brandbare atmosfeer; de lektest bewijst dat de blokkleppen dicht zijn.' },
    { id: 'flame', text: 'Hoofdvlam stabiel en vrijgegeven aan de regeling (stap 080)', hint: 'Waakvlam-TFI 10 s op BA-05001 (ionisatie), hoofdvlam-TFI 10 s op BI-05001 (IR).', from: 0, until: 3600, points: 15, check: (t) => t.seq.step >= 80 && !t.seq.tripped, why: 'Onderbroken waakvlam: na 075 moet de hoofdvlam zelfstandig door BI-05001 gezien worden.' },
    { id: 'heat', text: 'Opwarmen loopt: kiln-uitlaat voorbij 400 °C (stap 085)', hint: 'TICS-04002 in CAS volgt de helling van 60 °C/h; versnel de simulatie.', from: 0, until: 32000, points: 20, check: (t) => t.seq.step >= 85 && !t.seq.tripped, why: 'De vuurvaste bekleding mag niet sneller opwarmen dan de opwarmcurve (scheuren door thermische spanning).' },
  ],
  penalties: [
    { id: 'trip', text: 'Brandertrip tijdens de opstart', points: 30, check: (t) => t.seq.tripped },
    { id: 'standing', text: 'Brander aan met stilstaande kiln', points: 15, check: (t) => t.seq.step >= 80 && t.k.drive.rpm < 0.05 },
    { id: 'esd', text: 'Noodstop gebruikt', points: 20, check: (t) => t.esd.s.some(Boolean) },
  ],
  maxTime: 32400,
  speedHint: 10,
};

const K1_GUIDE = guide(K1, {
  title: 'KOUDE OPSTART KILN',
  intro: 'SEQ-02001 doet het veiligheidswerk (spoelen, lektest, ontsteken, opwarmen). Jij bereidt de kiln voor (druk, afdichting, draaien), geeft START en volgt de opbouw. Links staat per stap wat je doet en waarom.',
  phases: [
    { id: 'A', title: 'A · Kiln voorbereiden', why: 'Vóór er lucht en vuur in de kiln komen: onderdruk (ID-fan), gekoelde afdichting en een draaiende trommel.' },
    { id: 'B', title: 'B · Brander starten, spoelen en lektest', why: 'Een koude kiln kan brandbaar gas bevatten (lekkende klep, vorige trip). Vijf volumewisselingen lucht maken kiln, ontslakkingskamer en SCC veilig; de lektest bewijst dat de blokkleppen dicht zijn.' },
    { id: 'C', title: 'C · Ontsteken', why: 'Eerst een kleine waakvlam met de ontsteker, dan de hoofdvlam op laagvuur. Elke vlam moet binnen de veiligheidstijd (TFI) door beide scanners gezien worden, anders trip.' },
    { id: 'D', title: 'D · Opwarmen', why: 'De sequentie stuurt het setpoint van TICS-04002 als helling van 60 °C/h naar 400, 700 en 1000 °C. Pas op 950 °C geeft de BMS de afvalvoeding vrij.' },
  ],
  sheet: [
    { label: 'Kilndruk', value: 'PIC-02006 −1 mbar, SH +2 mbar (2oo3)' },
    { label: 'Kilntoerental', value: '0,4 rpm (SIC-02003)' },
    { label: 'Spoeldebiet', value: '9000 Nm³/h, 5 volumes (± 1640 m³), ≥ 60 s' },
    { label: 'Ontsteken', value: 'lucht 3000 Nm³/h, FV-05001 60 %' },
    { label: 'Veiligheidstijd (TFI)', value: 'waakvlam 10 s, hoofdvlam 10 s' },
    { label: 'Opwarmen', value: '400 / 700 / 1000 °C, 60 °C/h' },
    { label: 'Voedingsvrijgave', value: 'TICS-04002 ≥ 950 °C, TIA-02001 ≥ 850 °C' },
  ],
  keyTags: ['SEQ-02001', 'PIC-02006', 'TICS-04002', 'TIA-02001', 'FICAS-02001', 'FIA-05003', 'SAL-02001'],
}, {
  press: { phase: 'A', screen: 'KILN', watch: ['PIC-02006', 'PICS-02001'],
    doit: 'Open het KILN-display. PIC-02006 (linksboven) stuurt de ID-fan (PID 0014) en moet in AUTO staan met SP −1,0 mbar. Controleer dat PI-02001A/B/C rond −1 mbar staan.',
    caution: 'Staat de kiln in overdruk, start dan niets: hete gassen en rook komen dan via de afdichtingen en het luik naar buiten.' },
  seal: { phase: 'A', screen: 'KILN', watch: ['M-02002', 'PIA-02002', 'SIC-02001'],
    doit: 'Start M-02002 (faceplate → START). SIC-02001 staat in MAN op 100 %. PIA-02002 moet stijgen.',
    caution: 'Bij een uitgevallen F-02002 in bedrijf loopt de temperatuur van de afdichting langzaam op: niet negeren.' },
  drive: { phase: 'A', screen: 'KILN', watch: ['SAL-02001', 'SIC-02003', 'M-02003'],
    doit: 'Start M-02003 en M-02004. SIC-02003 staat in MAN op 40 % (0,4 rpm). SAL-02001 toont het toerental van de rotatiedetectie.',
    caution: 'Eén motor heeft niet genoeg koppel om de kiln los te breken: start altijd beide. Draait de kiln niet (SAL-02001 LO), stop dan de motoren en zoek de oorzaak.' },
  start: { phase: 'B', screen: 'BMS', watch: ['SEQ-02001', 'PIAS-05005', 'FICAS-05004'],
    doit: 'Open het BMS-scherm. Controleer de startvoorwaarden rechtsboven: alle lampen groen (geen trip, brandstofkleppen dicht, ventielen open, geen vlam, voeding in rust, kilndruk niet hoog, instrumentlucht en gasdruk OK, geen noodstop). Druk START.',
    caution: 'Weigert de sequentie de start, dan staat de reden onder de knoppen. Een rode voorwaarde los je op in het veld, niet met een bypass.' },
  purge: { phase: 'B', screen: 'BMS', watch: ['FICAS-02001', 'PIAS-05006', 'SEQ-02001'],
    doit: 'Niets bedienen: SEQ-02001 start F-02001 (020), zet de primaire lucht op 9000 Nm³/h (030) en spoelt (040). Volg de spoelbalk. Tegelijk test de valve proving XV-05007/XV-05008 via PIAS-05006 in de fasen A–E (olie: geen ventiel, TCV-05001 ontlast naar de brander). Zet de simulatie op 10×.',
    caution: 'Zakt de lucht onder 2000 Nm³/h (FSLL), dan trip. Mislukt de lektest, dan lekt een blokklep: trip.' },
  flame: { phase: 'C', screen: 'BMS', watch: ['BA-05001', 'BI-05001', 'FIA-05003', 'FICAS-05004'],
    doit: 'SEQ-02001 zet laagvuur (050), opent de waakvlamolie XV-05005/006 met de ontsteker BZY-05001 (060) en daarna de hoofdolie XV-05007/008 (070). BA-05001 (waakvlam) en daarna BI-05001 (hoofdvlam) moeten boven de vlamdrempel komen. In 075 gaat de waakvlam uit.',
    caution: 'Geen vlam binnen 10 s → trip en opnieuw spoelen. Niet blijven herstarten zonder oorzaak (ontsteker, gasdruk, scanner).' },
  heat: { phase: 'D', screen: 'KILN', watch: ['TICS-04002', 'TIA-02001', 'FIA-05003', 'FICAS-02001', 'SEQ-02001'],
    doit: 'TICS-04002 staat in CAS: de sequentie verhoogt het setpoint met 60 °C/h. Boven 50 % uitgang opent TICS-04002 de olieregelklep TCV-05001 (scherm RK burner); de branderlucht FICAS-05004 volgt met λ 1,15. Zet de simulatie op 50× en volg de kleuring van de kiln.',
    caution: 'Zet TICS-04002, FICAS-05004 of FICAS-02001 tijdens het opwarmen niet uit CAS: de sequentie gaat dan in HOLD en de helling staat stil.' },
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
    'De kiln staat op temperatuur (SEQ-02001 in RUN), maar de afvalvoeding staat stil: de hydraulische groep en de apron feeder zijn uit. ' +
    'Neem de voeding in dienst: hydrauliek, apron feeder, een eerste batch met één cyclus, daarna de automatische voeding (± 20 cycli/h).',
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
    { id: 'auto', text: 'Zet de voedingscyclus in AUTO (± 20 cycli/h)', hint: 'Knop AUTO in het EM-01005-paneel.', from: 0, until: 2700, points: 15, check: (t) => t.feedAuto.on, why: 'In automaat herhaalt de cyclus zich met de vergrendelingen luik/pusher/schuifdeur.' },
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
    { id: 'D', title: 'D · Automaat', why: 'Met ± 20 cycli/h en 150 kg per batch gaat er ± 3 t/h afval naar de kiln. De brander loopt terug naarmate het afval de warmte levert.' },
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


// ═══════════════════════════════════════════════════════════════════════════════════════════════ K5 ketel in bedrijf
/*
 * De volgorde "eerst de ketel, dan de kiln en de SCC" zit niet in een sequentie: het is operatorkennis. De DCS houdt
 * alleen de branderstart tegen zolang het trommelniveau onder AL staat; de SIS (LIAS-08012) tript later op een droge trommel.
 */
const pidAuto = (t: World, tag: string, mode = 'AUTO'): boolean => t.plant.pid(tag).target === mode;
const K5: ScenarioDef = {
  id: 'K5-BOILER',
  title: 'K5 · Ketel in bedrijf nemen vóór de opstart (PID 0007 / 0008)',
  level: 'opstart',
  initial: 'cold',
  setup: (t) => setBoilerOff(t),
  briefing:
    'De installatie staat koud. De ketel B-08001 is buiten bedrijf: de trommel G-08001 staat laag, de pompen staan stil en de ' +
    'regelkringen van het voedingswater staan in MAN. Breng het voedingswatersysteem en de ketel in bedrijf zodat de kiln- en ' +
    'SCC-brander mogen starten. Start zelf nog geen brander.',
  instructorNote:
    'Volgorde: water in de ontgasser (P-07001A, LICAS-07003 AUTO), ontgasser op druk en temperatuur (PICA-07007 / TICA-07006 AUTO), ' +
    'voedingswaterpomp P-07005A, trommel vullen met LICAS-08002 AUTO en FIC-07001 CAS tot boven AL (startvoorwaarde branders), ' +
    'opstartafblaas open laten (PICAS-08001B in MAN, uitgang ≥ 90 %) zodat de oververhitter gekoeld wordt zodra de branders gas ' +
    'leveren. Het opwarmen van de ontgasser duurt lang: simulatie op 20×. Een branderstart vóór het vullen moet weigeren (BMS-startvoorwaarde).',
  timeline: [],
  actions: [
    { id: 'transfer', text: 'Start waterpomp P-07001A en zet LICAS-07003 in AUTO (SP 0 mm)', hint: 'BFW-display, links. In MAN volgde het SP de PV.', from: 0, until: 900, points: 10, check: (t) => (dcPv(t, 'P-07001A') === 1 || dcPv(t, 'P-07001B') === 1) && pidAuto(t, 'LICAS-07003') && Math.abs(t.plant.pid('LICAS-07003').sp) < 50, why: 'De ontgasser is de buffer voor de voedingswaterpompen; zonder water in DA-07001 lopen de pompen droog.' },
    { id: 'heat', text: 'Zet PICA-07007 (SP 0,4 barg) en TICA-07006 (SP 105 °C) in AUTO: LP-stoom naar de ontgasser', hint: 'BFW-display, rechts.', from: 0, until: 1200, points: 10, check: (t) => pidAuto(t, 'PICA-07007') && pidAuto(t, 'TICA-07006') && t.plant.pid('PICA-07007').sp >= 0.3 && t.plant.pid('TICA-07006').sp >= 100, why: 'Warm, verzadigd water ontgast: opgeloste zuurstof eruit, anders corrodeert de ketel.' },
    { id: 'pump', text: 'Start voedingswaterpomp P-07005A', hint: 'Interlock: ontgasserniveau boven SLL.', from: 0, until: 1800, points: 15, check: (t) => dcPv(t, 'P-07005A') === 1 || dcPv(t, 'P-07005B') === 1, why: 'De pomp levert het voedingswater naar de trommel (FCV-08001) en de inspuiting (TCV-08012).' },
    { id: 'loops', text: 'Zet FIC-07001 in CAS en LICAS-08002 in AUTO met een opstartniveau van −50 mm (−80…0 mm)', hint: 'BOILER-display, links. In MAN volgde het SP de PV. Zolang FIC-07001 niet in CAS staat, staat LICAS-08002 in IMAN: het SP kan al ingegeven worden.', from: 0, until: 2100, points: 15, check: (t) => pidAuto(t, 'LICAS-08002') && t.plant.pid('LICAS-08002').sp <= 0 && t.plant.pid('LICAS-08002').sp >= -80 && pidAuto(t, 'FIC-07001', 'CAS'), why: 'De niveauregeling staat altijd in AUTO. Bij het opwarmen zet het water uit (~+80 mm tot 100 °C) en bij het eerste koken zwelt de trommel nog eens ~+80 mm: de regeling kan alleen bijvullen, niet aflaten. Start daarom onder NWL en laat af met de IBD XV-08004 als het niveau richting +150 mm gaat (SHH +200 mm = SIS-trip).' },
    { id: 'fill', text: 'Trommelniveau boven AL: startvoorwaarde van de branders vrij', hint: 'LICAS-08001 en LT-08002 > −100 mm.', from: 0, until: 3600, points: 20, check: (t) => t.boiler.startPermit(), why: 'Geen verbranding zonder water in de ketel: de membraanwanden worden enkel gekoeld door de natuurlijke circulatie.' },
    { id: 'vent', text: 'Opstartafblaas PCV-08002 open (PICAS-08001B in MAN, uitgang ≥ 90 %)', hint: 'BOILER-display, stoomexport.', from: 0, until: 3600, points: 15, check: (t) => t.ws.inputs.pcv08002 > 0.5, why: 'Zolang er geen stoom naar de rendering gaat, koelt de afblaas de oververhitter en voert ze de lucht uit de ketel af.' },
    { id: 'da', text: 'Ontgasser op temperatuur (TT-07006 > 100 °C)', hint: 'Simulatie versnellen.', from: 0, until: 14400, points: 15, check: (t) => t.plant.ai('TT-07006').pv > 100, why: 'Pas met heet voedingswater (> 105 °C) is de zuurstof eruit; koud water in een warme trommel geeft thermische spanning.' },
  ],
  penalties: [
    { id: 'sis', text: 'Ketelbeveiliging (SIS) aangesproken', points: 30, check: (t) => t.boiler.trip() !== null },
    { id: 'burner', text: 'Brander gestart (niet de opdracht)', points: 20, check: (t) => t.seq.step >= 20 || t.scc.seq.step >= 20 },
    { id: 'dry', text: 'Voedingswaterpomp getript op ontgasserniveau laag-laag', points: 15, check: (t) => t.plant.dc('P-07005A').firstOut === 'LSLL' || t.plant.dc('P-07005B').firstOut === 'LSLL' },
  ],
  maxTime: 14400,
  speedHint: 20,
};

const K5_GUIDE = guide(K5, {
  title: 'KETEL IN BEDRIJF NEMEN', strict: false,
  intro: 'Vóór de kiln en de SCC vuur maken, moet de ketel water hebben en gekoeld kunnen worden. Dat staat in geen enkele sequentie: jij brengt het voedingswater, de ontgasser en de trommel in bedrijf. De DCS houdt alleen de branderstart tegen zolang de trommel te laag staat.',
  phases: [
    { id: 'A', title: 'A · Water naar de ontgasser', why: 'Buffertank T-07001 → P-07001A/B → LCV-07002 → DA-07001. LICAS-07003 houdt het ontgasserniveau; bij SLL stoppen de voedingswaterpompen (droogloop).' },
    { id: 'B', title: 'B · Ontgasser opwarmen', why: 'LP-stoom via TCV-07003 (TICA-07006, verwarming) en PCV-07002 (PICA-07007, pegging) brengt het water op ± 109 °C bij 0,4 barg.' },
    { id: 'C', title: 'C · Trommel vullen', why: 'P-07005A pompt via FCV-08001 naar de trommel. LICAS-08002 (AUTO) en FIC-07001 (CAS) vullen tot het opstartniveau (−50 mm). Boven AL (−100 mm) is de branderstart vrij.' },
    { id: 'D', title: 'D · Klaar voor vuur', why: 'Opstartafblaas open: zodra de kiln en de SCC rookgas leveren, maakt de ketel stoom; die moet weg, anders oververhit SH1.' },
  ],
  sheet: [
    { label: 'Trommelniveau', value: 'NWL 0 mm, AL −100, SLL −250 (2oo3 SIS), SHH +200 (1oo2 SIS)' },
    { label: 'Trommeldruk', value: 'PICAS-08001B 39,5 barg, SHH 43,5 barg (1oo2 SIS)' },
    { label: 'Ontgasser', value: '0,4 barg / ± 109 °C, niveau SLL −500 mm' },
    { label: 'SIS-actie', value: 'noodschoorsteen XV-04001 open + shutdown' },
    { label: 'Branderstart', value: 'trommelniveau > AL (DCS)' },
  ],
  keyTags: ['LICAS-08002', 'LICAS-08001', 'FIC-07001', 'PICAS-08001B', 'LICAS-07003', 'PICA-07007', 'TICA-07006', 'P-07005A'],
}, {
  transfer: { phase: 'A', screen: 'BFW', watch: ['LICAS-07003', 'LT-07001', 'P-07001A'],
    doit: 'Open het BFW-display. Start P-07001A (faceplate → START) en zet LICAS-07003 in AUTO; zet het SP op 0 mm (in MAN volgt het SP de PV). LCV-07002 regelt het niveau van DA-07001 op NWL.',
    caution: 'Staat de buffertank T-07001 laag-laag (LICAS-07001 SLL), dan weigert de pomp: eerst demin bijvullen (LICAS-07001 AUTO).' },
  heat: { phase: 'B', screen: 'BFW', watch: ['PICA-07007', 'TICA-07006', 'TT-07006'],
    doit: 'Zet TICA-07006 in AUTO en het SP op 105 °C: TCV-07003 opent de verwarmingsstoom. Zet PICA-07007 in AUTO en het SP op 0,4 barg: PCV-07002 houdt de druk zodra het water kookt.',
    caution: 'In MAN volgt het SP de meting: na AUTO staat het SP op de koude waarde en gebeurt er niets tot je het SP invult.' },
  pump: { phase: 'C', screen: 'BFW', watch: ['P-07005A', 'PIAS-07012', 'LICAS-07003'],
    doit: 'Start P-07005A. PIAS-07012 stijgt naar ± 55 barg. P-07005B is de reservepomp met automatische start (knop BFW STANDBY AUTO).',
    caution: 'Valt de ontgasser leeg, dan tript de pomp (LSLL) en daarna de ketel op trommelniveau laag-laag.' },
  loops: { phase: 'C', screen: 'BOILER', watch: ['LICAS-08002', 'FIC-07001', 'FI-07001'],
    doit: 'Open het BOILER-display. Zet FIC-07001 in CAS en LICAS-08002 in AUTO en zet het SP op −50 mm (in MAN volgde het SP de PV). Zonder stoom werkt de regeling als éénpuntsregeling (Level strategy: 1-ELEMENT). Tijdens het opwarmen stijgt het niveau vanzelf (uitzetting, daarna swell bij het eerste koken): laat af met de IBD XV-08004, de regeling kan alleen bijvullen. Verhoog het SP naar 0 mm zodra de ketel stoom levert.' },
  fill: { phase: 'C', screen: 'BOILER', watch: ['LICAS-08001', 'LT-08002', 'LICAS-08002'],
    doit: 'Volg het niveau. Boven −100 mm (AL) toont "Burner start permissive" dat de branders mogen starten.',
    caution: 'Koud water zet uit bij het opwarmen (en zwelt bij koken): vul niet hoger dan NWL.' },
  vent: { phase: 'D', screen: 'BOILER', watch: ['PICAS-08001B', 'TI-08006M'],
    doit: 'Zet PICAS-08001B in MAN en de uitgang op 100 %: PCV-08002 (afblaas) is open. Zodra de druk opbouwt, sluit je de afblaas geleidelijk en zet je de regelaar later in AUTO (SP 39,5 barg).' },
  da: { phase: 'B', screen: 'BFW', watch: ['TT-07006', 'PT-07007', 'QI-07O2'],
    doit: 'Zet de simulatie op 20×. Zodra TT-07006 > 100 °C en PT-07007 rond 0,4 barg staat, is de ketel klaar voor de opstart van de kiln (K1).' },
});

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
    'PCV-08002 (split range > 50 %), shrink op het niveau. Verwacht: niets in MAN zetten, afvaldoorzet terugnemen (≤ 12 cycli/h) om het ' +
    'afblazen te beperken. Fase 3 (35 min): turbine terug, vraag naar 100 % in 2 min: doorzet terug naar 20/h, afblaas moet weer dicht. ' +
    'Fase 4 (45 min): koude avond, vraag 125 %: de ketel kan dat niet leveren, het net zakt (PIC-08008 LO) – PICAS-08001B knijpt de export ' +
    'om de trommeldruk te houden. Verwacht: doorzet verhogen (≥ 24/h) en de afnemer laten afschakelen in plaats van de trommeldruk te laten zakken. ' +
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
    { id: 'reduce', text: 'Neem de afvaldoorzet terug (≤ 12 cycli/h) om het afblazen te beperken', hint: 'FEED-display, voedingsautomaat.', from: 1200, until: 1600, points: 20,
      check: (t) => !t.feedAuto.on || t.feedAuto.perHour <= 12,
      why: 'Afblazen is verloren stoom en demiwater (en lawaai). Minder afval = minder warmte, al reageert de kiln traag (minuten).' },
    { id: 'restore', text: 'Turbine terug: doorzet weer naar normaal (≥ 18 cycli/h, automaat aan)', hint: 'Vraag weer 100 %.', from: 2100, until: 2700, points: 15,
      check: (t) => t.feedAuto.on && t.feedAuto.perHour >= 18,
      why: 'Zonder meer afval levert de ketel niet genoeg en zakt het exportnet.' },
    { id: 'ventclosed', text: 'Afblaas weer dicht (PCV-08002 < 5 %)', hint: 'PICAS-08001B onder 50 %.', from: 2100, until: 2900, points: 10,
      check: (t) => t.ws.inputs.pcv08002 < 0.05,
      why: 'Bij normale vraag hoort de afblaas dicht te zijn; blijft hij open, dan staat de drukregelaar verkeerd of in MAN.' },
    { id: 'more', text: 'Koude avond: verhoog de doorzet (≥ 24 cycli/h)', hint: 'PIC-08008 LO: het net zakt.', from: 2700, until: 3300, points: 20,
      check: (t) => t.feedAuto.on && t.feedAuto.perHour >= 24,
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

export const SCENARIOS: ScenarioDef[] = [K5_GUIDE, K1_GUIDE, K2_GUIDE, K3_GUIDE, K4, K6];
