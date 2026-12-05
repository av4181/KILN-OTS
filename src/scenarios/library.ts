/**
 * Operatortrainingsscenario's rotary kiln Struga (laag 3) – eerste set voor de HMI's voeding en kiln.
 *   K1 – Koude opstart kiln: SEQ-02001 starten (spoelen, valve proving, waakvlam, hoofdvlam) tot het opwarmen loopt.
 *   K2 – Voeding in dienst nemen: hydrauliek, apron feeder, voedingscyclus in automaat.
 *   K3 – Brand in de voedingschute: stoom naar chute/pushersectie, voeding stoppen.
 *   K4 – Uitval hydraulische pomp P-01001-A: reservepomp starten, voeding hervatten.
 */
import type { ScenarioDef, World } from './engine';

const dcSp = (t: World, tag: string): number => t.plant.dc(tag).sp;
const dcPv = (t: World, tag: string): number | null => t.plant.dc(tag).pv;

export const SCENARIOS: ScenarioDef[] = [
  {
    id: 'K1-COLDSTART',
    title: 'K1 · Koude opstart kiln (BMS SEQ-02001)',
    level: 'opstart',
    initial: 'cold',
    briefing:
      'De kiln H-02001 staat koud, de ID-fan draait (PIC-02006). Start de afdichtingsluchtventilator F-02002 en de kilnaandrijving, ' +
      'controleer de startvoorwaarden van SEQ-02001 en start de brander B-02001. Volg spoelen en valve proving op het BMS-scherm.',
    instructorNote:
      'Geen storingen. Doel: F-02002 en kilnaandrijving vóór de brander, startvoorwaarden lezen, START geven, spoelen (5 volumewisselingen ' +
      'kiln + ontslakkingskamer + SCC) en valve proving volgen tot de hoofdvlam stabiel is en het opwarmen (stap 080) loopt. Versnel de simulatie tijdens het spoelen.',
    timeline: [],
    actions: [
      { id: 'seal', text: 'Start de afdichtingsluchtventilator M-02002 (F-02002)', hint: 'KILN-display, F-02002 rechts onder.', from: 0, until: 600, points: 10, check: (t) => dcPv(t, 'M-02002') === 1, why: 'Zonder afdichtingslucht oververhit de kilnafdichting aan de uitlaatzijde.' },
      { id: 'drive', text: 'Start de kilnaandrijving (M-02003 of M-02004)', hint: 'Een draaiende kiln verdeelt de warmte over de bekleding.', from: 0, until: 900, points: 10, check: (t) => dcPv(t, 'M-02003') === 1 || dcPv(t, 'M-02004') === 1, why: 'Een stilstaande kiln die opgewarmd wordt, vervormt (doorbuiging van de mantel).' },
      { id: 'start', text: 'Start SEQ-02001 (BMS-display)', hint: 'Alle startvoorwaarden moeten groen zijn.', from: 0, until: 1200, points: 20, check: (t) => t.seq.step >= 20 && !t.seq.tripped, why: 'De sequentie bewaakt het spoelen en de valve proving (EN 746-2).' },
      { id: 'flame', text: 'Hoofdvlam stabiel, opwarmen loopt (stap 080)', hint: 'Spoelen duurt ± 11 min; versnel de simulatie.', from: 0, until: 3600, points: 30, check: (t) => t.seq.step >= 80 && !t.seq.tripped, why: 'Opwarmen volgens de opwarmcurve (60 °C/h) spaart de vuurvaste bekleding.' },
    ],
    penalties: [{ id: 'trip', text: 'Brandertrip tijdens de opstart', points: 20, check: (t) => t.seq.tripped }],
    maxTime: 5400,
    speedHint: 10,
  },
  {
    id: 'K2-FEED',
    title: 'K2 · Voeding vast afval in dienst nemen',
    level: 'basis',
    initial: 'hot',
    setup: (t) => {
      t.feedAuto.on = false;
      for (const tag of ['M-01001-A', 'M-01001', 'M-01002']) { const d = t.plant.dc(tag); d.sp = 0; }
    },
    briefing:
      'De kiln staat op temperatuur (SEQ-02001 in RUN) maar de afvalvoeding staat stil. Neem de voeding in dienst: hydraulische groep, ' +
      'apron feeder C-01002 en de automatische voedingscyclus EM-01005 (± 20 cycli per uur).',
    instructorNote:
      'Volgorde: hydraulische pomp (anders bewegen kleppen/pusher/luik niet), apron feeder (M-01001 + M-01002) tot het batchgewicht, ' +
      'daarna EM-01005 in AUTO. Let op de kilntemperatuur: zonder voeding vuurt de brander hoog.',
    timeline: [],
    actions: [
      { id: 'hyd', text: 'Start een hydraulische pomp (M-01001-A of -B)', hint: 'FEED-display, hydraulische groep.', from: 0, until: 300, points: 20, check: (t) => dcPv(t, 'M-01001-A') === 1 || dcPv(t, 'M-01001-B') === 1, why: 'Alle kleppen, de pusher en het kiln-luik zijn hydraulisch.' },
      { id: 'apron', text: 'Start de apron feeder (M-01001 en M-01002)', hint: 'De apron feeder vult de chute tot het batchgewicht (WIAS-01001).', from: 0, until: 600, points: 20, check: (t) => dcSp(t, 'M-01001') === 1 && dcSp(t, 'M-01002') === 1, why: 'Zonder batch in de chute heeft een voedingscyclus geen zin.' },
      { id: 'auto', text: 'Zet de voedingscyclus EM-01005 in AUTO', hint: 'FEED-display, paneel EM-01005.', from: 0, until: 900, points: 30, check: (t) => t.feedAuto.on, why: 'De cyclus houdt de luchtsluis (kleppen) en de vergrendelingen luik/pusher/schuifdeur in acht.' },
    ],
    penalties: [],
    maxTime: 1800,
  },
  {
    id: 'K3-CHUTEFIRE',
    title: 'K3 · Brand in de voedingschute C-01005',
    level: 'gevorderd',
    initial: 'hot',
    briefing: 'Normaal bedrijf, voeding in automaat. Bewaak de voeding.',
    instructorNote:
      'Na 60 s ontstaat brand in de chute (afval tussen de kleppen). TIAS-01001 loopt op: AH 80 °C, SHH 120 °C (SPLC stopt de apron feeder). ' +
      'Verwacht: stoom naar de chute (XV-01042) en de pushersectie (XV-01043) openen, automatische voeding stoppen; na het doven de stoom sluiten.',
    timeline: [{ at: 60, label: 'Brand in de voedingschute', apply: (t) => t.feed.setMalfunction('chuteFire', 1) }],
    actions: [
      { id: 'steam', text: 'Open de stoom naar de chute XV-01042', hint: 'TIAS-01001 stijgt.', from: 60, until: 600, points: 30, check: (t) => dcSp(t, 'XV-01042') === 1, why: 'Stoom verdringt de zuurstof en dooft de brand (PD: stoom voor brandbestrijding).' },
      { id: 'steam2', text: 'Open de stoom naar de pushersectie XV-01043', hint: '', from: 60, until: 900, points: 20, check: (t) => dcSp(t, 'XV-01043') === 1, why: 'De brand kan zich naar de pusherkamer verplaatsen.' },
      { id: 'stopfeed', text: 'Stop de automatische voeding (EM-01005 AUTO uit)', hint: '', from: 60, until: 900, points: 20, check: (t) => !t.feedAuto.on, why: 'Geen nieuwe lading op een brandende chute.' },
    ],
    penalties: [],
    maxTime: 1800,
  },
  {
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
  },
];
