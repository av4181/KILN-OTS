/**
 * SEQ-02001 – Brandersturing K-02001: één sequentie voor opstart, bedrijf en stop van de brander, met de BMS-beveiligingen
 * (Master Fuel Trip) erin geïntegreerd zoals de Zeeco-PLC.
 *
 * Gebaseerd op EN 746-2 en de aangeleverde referenties:
 *  - BMS control narrative PK-2002 (Technip/Unipetrol): safe-start check, spoelpositie, voorspoelen ≥ 5 volumewisselingen,
 *    valve proving (VPS) stappen A–E, laagvuurpositie, waakvlam-TFI 10 s + PFEP 3 s, hoofdvlam-TFI 10 s + MFEP 3 s
 *    (onderbroken waakvlam), run mode, reset na TRIP.
 *  - Bertrams A681 AWL (FB680 lektest, FB740/FC612 ontsteking, FC651 opwarmen 500/700 °C, FC620 restgas-vrijgave):
 *    stapnummering, opwarmfasen en vrijgave van de afvalvoeding pas "op temperatuur".
 *
 * Stappen (startprogramma):
 *   000 TRIP – reset vereist        010 gereed (safe-start)        020 ventilator start
 *   030 spoelpositie lucht          040 voorspoelen + VPS          050 laagvuurpositie
 *   060 waakvlam TFI (10 s)         065 waakvlam stabiel (3 s)     070 hoofdvlam TFI (10 s)
 *   075 hoofdvlam stabiel (3 s)     080 opwarmen 1 (→ 500 °C)      085 opwarmen 2 (→ 700 °C)
 *   090 opwarmen 3 (→ SP)           095 op temperatuur, afvalvoeding vrijgegeven (RUN)
 * Stopprogramma:
 *   100 afvalvoeding uit                110 afbouwen naar laagvuur      120 hoofdgas dicht
 *   130 naspoelen                   140 afkoelen met lucht          150 ventilator stop → 010
 * Na een TRIP: 001 naspoelen (ventilator blijft draaien), daarna 000 tot reset.
 *
 * Uitbreidingen (Europem FD 2181-439-CL-02.10 KBU/SBU, M&S BMS 1752-17-4-105, Lanxess SRS sulphur burner 3), alle optioneel in de cfg:
 *   - ontstekingspogingen: na een mislukte waakvlam-TFI → 062 wachten (kamer doorblazen) → 050 → 060, max. `ignitionTrials`;
 *     daarna TRIP + lock-out. Een nieuwe poging mag enkel binnen de ontstekingsvrijgavetijd na het voorspoelen, anders opnieuw spoelen.
 *   - opwarmprofiel (`heatProfile`): plateau op t1, `rate1` °C/h tot t2, `rate2` °C/h tot het setpoint (FD 02.10 §2.6.1).
 *   - branderbedrijf MOD (temperatuurregeling) of ON/OFF (FD 02.10: vaste last onder `onOff.on`, uit boven `onOff.off`):
 *     uit = 120 brandstof dicht → 130 naspoelen → 160 STANDBY; onder `onOff.on` herstart via 040 (voorspoelen + VPS).
 *   - extra trip-oorzaken per installatie via `addCause()` (vergrendelingen SIS/DCS van de FD, lambda-bewaking, klepterugmelding).
 *   - lans van de hoofdbrander niet doorgeblazen na een TRIP → `lancePurged = false`; PURGE LANCE (operator) blaast ze door.
 */
import type { SimContext } from './context';
import { logChange, logEvent } from './context';
import type { AlarmDef, SimModule, WriteResult } from './types';

/** wat de sequentie van het veld ziet en aanstuurt (de koppeling met model en DCS-modules zit in scenarios/toWorld.ts) */
export interface BurnerIo {
  // ingangen (voting/selectie gebeurt in toWorld)
  flameA: number; // % UV-signaal BE-05011A
  flameB: number;
  airFlow: number; // Nm³/h FT-02001
  blowerRunning: boolean;
  pFuelUp: number; // mbarg PT-05001
  pFuelDown: number; // mbarg PT-05002
  pVps: number; // mbarg PT-05004
  pIa: number; // barg PT-05003
  tChamber: number; // °C (TY-02001)
  tChamberHH: boolean; // 2oo2 op TT-02001A/B
  tStack: number; // °C TIA-02001 (kilntemperatuur frontpaneel, 2oo3)
  fvLowFire: boolean; // ZSL FV-05001
  fuelValvesClosed: boolean; // ZSC XV-05001A/B, XV-05002A/B
  ventsOpen: boolean; // ZSO XV-05001C, XV-05002C
  wasteClosed: boolean; // afvalvoeding in rust: kiln-luik dicht (ZC-01012), pusher terug (ZSO-01009)
  pChamberHH: boolean; // PICS-02001 SH (2oo3)
  eStop: boolean;
  /** externe trip (bv. noodschoorsteen XV-04001 open) */
  extTrip?: boolean;
  /** luchtdebiet voor het voorspoelen [Nm³/h] (standaard = airFlow) */
  purgeFlow?: number;
  /** eerste regelkring die tijdens het opwarmen niet in CAS staat (TIC-02001, FIC-05001, FICAS-02001) of null */
  loopNotCas: string | null;
  // uitgangen (worden door toWorld naar de kleppen/regelaars geschreven)
  out: {
    blower: boolean;
    xv101a: boolean; xv101b: boolean; xv101c: boolean; // c = ventiel (true = open)
    xv102a: boolean; xv102b: boolean; xv102c: boolean;
    igniter: boolean;
    /** luchtvraag van de BMS (Nm³/h) of null = vrijgegeven aan de verbrandingsregeling */
    airForce: number | null;
    /** FV-05001 forceren (0..100 %) of null = vrijgegeven aan FIC-05001 */
    fvForce: number | null;
    /** TIC-02001 setpoint tijdens opwarmen/afbouwen of null = operator */
    ticSp: number | null;
    wasteRelease: boolean;
    wasteClose: boolean;
    /** reinigingslucht door de olielans (naspoelen, PURGE LANCE) */
    cleanAir?: boolean;
  };
}

/** teksten in permissieven, trip-oorzaken en meldingen (tags van de installatie) */
export interface SeqLabels {
  esd: string; ia: string; blower: string; fsll: string; pll: string; phh: string; flame: string; tchh: string; tsthh: string; kphh: string; ext: string;
  permValves: string; permVents: string; permFlame: string; permWaste: string; permP: string; permIa: string; permFuel: string;
  fanNoStart: string; lowFire: string; valves: string;
}
export const DEFAULT_LABELS: SeqLabels = {
  esd: 'Noodstop S1/S2/S3-02001',
  ia: 'Instrumentlucht laag PT-05003 (PALL)',
  blower: 'Verbrandingsluchtventilator F-02001 gestopt',
  fsll: 'Verbrandingslucht laag-laag FT-02001 (FSLL)',
  pll: 'Aardgasdruk laag-laag PT-05001',
  phh: 'Aardgasdruk hoog-hoog PT-05002',
  flame: 'Vlamverlies BE-05011A/B (2oo2)',
  tchh: 'Temperatuur uitlaat kiln hoog-hoog TT-04002A/B (2oo2)',
  tsthh: 'Kilntemperatuur hoog-hoog TIA-02001',
  kphh: 'Kilndruk hoog PICS-02001 (2oo3, SH)',
  ext: 'Externe trip',
  permValves: 'Brandstofkleppen dicht (ZSC XV-05001A/B, XV-05002A/B)',
  permVents: 'Ventielen open (ZSO XV-05001C, XV-05002C)',
  permFlame: 'Geen vlam gezien (BE-05011A/B)',
  permWaste: 'Afvalvoeding in rust (ZC-01012 luik dicht, ZSO-01009 pusher terug)',
  permP: 'Kilndruk niet hoog (PICS-02001)',
  permIa: 'Instrumentlucht OK (PT-05003)',
  permFuel: 'Aardgasdruk OK (PT-05001)',
  fanNoStart: 'Primaire luchtventilator F-02001 start niet',
  lowFire: 'Laagvuurpositie niet bevestigd (ZSL FV-05001 / luchtdebiet)',
  valves: 'XV-05001A/B',
};

export interface BurnerSeqCfg {
  /** teksten met de tags van deze brander */
  labels?: Partial<SeqLabels>;
  /** '2oo2' = twee scanners zien waakvlam en hoofdvlam (TO-101); 'pilotMain' = B bewaakt de waakvlam, A de hoofdvlam */
  flameMode?: '2oo2' | 'pilotMain';
  /** brandstoftrein met ontluchtingskleppen (gas, double block & bleed); olie: geen ventielen */
  vents?: boolean;
  purgeFlow: number; // Nm³/h
  lightOffFlow: number; // Nm³/h
  coolFlow: number; // Nm³/h
  lowFirePos: number; // % FV-05001
  purgeVolume: number; // m³ (kamer + schoorsteen) voor 5 volumewisselingen
  purgeMinTime: number; // s
  fsll: number; // Nm³/h luchtdebiet LL
  pFuelLL: number; // mbarg
  pFuelHH: number; // mbarg
  pIaL: number; // barg
  tStackHH: number; // °C
  flameOn: number; // % UV-signaal "vlam"
  ffrt: number; // s flame failure response time
  heat: { t1: number; t2: number; sp: number; rate: number }; // °C, °C, °C, °C/h
  wastePermissive: number; // °C TIA-02001 voor vrijgave afvalvoeding
  coolEnd: number; // °C kamer waarop de ventilator na een stop mag stoppen
  /** max. aantal ontstekingspogingen van de waakvlam voor TRIP + lock-out (standaard 1) */
  ignitionTrials?: number;
  /** wachttijd tussen twee ontstekingspogingen [s] (kamer doorblazen met ontstekingslucht) */
  retryWait?: number;
  /** ontstekingsvrijgavetijd na het voorspoelen [s]; daarna eerst opnieuw spoelen (M&S: 10 min) */
  ignitionRelease?: number;
  /** opwarmprofiel volgens FD 02.10: plateau op heat.t1 [s], helling t1→t2 en t2→sp [°C/h] */
  heatProfile?: { hold: number; rate1: number; rate2: number };
  /** ON/OFF-bedrijf: brander aan onder `on`, uit boven `off` [°C], vaste TCV-stand `load` [%] */
  onOff?: { on: number; off: number; load: number };
  /** doorblazen van de olielans (reinigingslucht) [s] */
  lancePurgeTime?: number;
  vps: { stab: number; quick: number; test: number; lowLim: number; highLim: number }; // s, s, s, mbarg, mbarg
}

export const DEFAULT_SEQ_CFG: BurnerSeqCfg = {
  purgeFlow: 4500, lightOffFlow: 1000, coolFlow: 3000, lowFirePos: 60, purgeVolume: 26, purgeMinTime: 60,
  fsll: 600, pFuelLL: 700, pFuelHH: 1800, pIaL: 4, tStackHH: 1050, flameOn: 20, ffrt: 3,
  heat: { t1: 500, t2: 700, sp: 850, rate: 180 }, wastePermissive: 600, coolEnd: 250,
  vps: { stab: 5, quick: 3, test: 22, lowLim: 100, highLim: 900 },
};

export interface TripCause { id: string; text: string; active: (io: BurnerIo, s: BurnerSequence) => boolean }

export class BurnerSequence implements SimModule {
  readonly kind = 'SEQ' as const;
  step = 10;
  stepTime = 0;
  /** tijd in de huidige substap van de VPS */
  vpsPhase = '';
  vpsResult: 'NOT RUN' | 'RUNNING' | 'PASSED' | 'FAILED' = 'NOT RUN';
  purgedVolume = 0; // m³ actueel
  purgeTime = 0;
  firstOut: string | null = null;
  /** laatste trip (blijft staan na RESET, zodat de oorzaak terug te vinden is) */
  lastTrip: { text: string; time: number } | null = null;
  tripped = false;
  /** stopprogramma aangevraagd */
  stopReq = false;
  /** laatste geweigerde opdracht (voor de faceplate) */
  lastReject = '';
  ticRampSp = 0;
  /** ontstekingspoging (1 = eerste) */
  trial = 0;
  /** simulatietijd waarop het voorspoelen eindigde (ontstekingsvrijgave) */
  purgeEndT = -1e9;
  /** branderbedrijf: MOD (temperatuurregeling) of ONOFF */
  mode: 'MOD' | 'ONOFF' = 'MOD';
  /** brander staat in ON/OFF-standby (160) of herstart daaruit */
  onOffCycle = false;
  /** olielans doorgeblazen na het laatste bedrijf (false na een TRIP) */
  lancePurged = true;
  /** PURGE LANCE loopt: resterende tijd [s] */
  lancePurgeLeft = 0;
  private heatHoldT = 0;
  /** TCV-stand in ON/OFF-bedrijf (helling vanaf laagvuur na een herstart) */
  private onOffPos = -1;
  private flameLostT = 0;
  private flameSeenIdleT = 0;
  private causes: TripCause[];
  private tripDef: AlarmDef;
  private flameDiscDef: AlarmDef;
  private vpsDef: AlarmDef;
  private holdDef: AlarmDef;
  /** extra startvoorwaarden van de installatie (naast de vaste safe-start check) */
  extraPermissives: { text: string; ok: () => boolean }[] = [];
  /** reden waarom de sequentie wacht (HOLD) of null */
  hold: string | null = null;
  /** teksten met de tags van deze brander */
  readonly L!: SeqLabels;

  constructor(
    private ctx: SimContext,
    readonly tag: string,
    public description: string,
    public unit: string,
    readonly io: BurnerIo,
    readonly cfg: BurnerSeqCfg = DEFAULT_SEQ_CFG,
  ) {
    const base = { module: tag, description, unit, area: ctx.area, node: ctx.node };
    this.tripDef = { ...base, param: 'TRIP', type: 'PROCESS', priority: 'CRITICAL' };
    this.flameDiscDef = { ...base, param: 'FLAME_DISC', type: 'DEVICE', priority: 'WARNING' };
    this.vpsDef = { ...base, param: 'VPS_FAIL', type: 'PROCESS', priority: 'WARNING' };
    this.holdDef = { ...base, param: 'HOLD', type: 'PROCESS', priority: 'WARNING' };
    const gasInUse = (s: BurnerSequence): boolean => s.step >= 60 && s.step < 130;
    const flameExpected = (s: BurnerSequence): boolean => (s.step >= 65 && s.step < 120);
    const L = (this.L = { ...DEFAULT_LABELS, ...cfg.labels });
    this.causes = [
      { id: 'ESD', text: L.esd, active: (io) => io.eStop },
      { id: 'IA', text: L.ia, active: (io, s) => s.step >= 20 && io.pIa < cfg.pIaL },
      { id: 'BLOWER', text: L.blower, active: (io, s) => s.step >= 30 && s.step < 150 && !io.blowerRunning },
      { id: 'FSLL', text: L.fsll, active: (io, s) => s.step >= 40 && s.step < 150 && io.airFlow < cfg.fsll },
      { id: 'PLL', text: L.pll, active: (io, s) => gasInUse(s) && io.pFuelUp < cfg.pFuelLL },
      { id: 'PHH', text: L.phh, active: (io, s) => s.step >= 70 && s.step < 120 && io.pFuelDown > cfg.pFuelHH },
      { id: 'FLAME', text: L.flame, active: (io, s) => flameExpected(s) && s.flameLostT >= cfg.ffrt },
      { id: 'TCHHH', text: L.tchh, active: (io) => io.tChamberHH },
      { id: 'TSTHH', text: L.tsthh, active: (io) => io.tStack > cfg.tStackHH },
      { id: 'KPHH', text: L.kphh, active: (io) => io.pChamberHH },
    ];
    if (io.extTrip !== undefined) this.causes.push({ id: 'EXT', text: L.ext, active: (io) => !!io.extTrip });
    this.resetOutputs();
  }

  /** extra trip-oorzaak (vergrendeling) van de installatie */
  addCause(c: TripCause): void { this.causes.push(c); }
  get stepName(): string { return STEP_NAMES[this.step] ?? `${this.step}`; }
  /** brander brandt en is vrijgegeven aan de regeling */
  get released(): boolean { return this.step >= 80 && this.step <= 110 && !this.tripped; }
  get atTemperature(): boolean { return this.step === 95 || this.step === 160; }
  get running(): boolean { return this.step > 10 && this.step !== 0 && this.step !== 1; }
  get tripCauses(): { id: string; text: string; active: boolean }[] {
    return this.causes.map((c) => ({ id: c.id, text: c.text, active: c.active(this.io, this) }));
  }
  /** voorwaarden om te starten (safe-start check) */
  get startPermissives(): { text: string; ok: boolean }[] {
    const io = this.io, L = this.L;
    const list = [
      { text: 'Geen TRIP / gereset', ok: !this.tripped && this.step === 10 },
      { text: L.permValves, ok: io.fuelValvesClosed },
      ...(this.cfg.vents === false ? [] : [{ text: L.permVents, ok: io.ventsOpen }]),
      { text: L.permFlame, ok: io.flameA < this.cfg.flameOn && io.flameB < this.cfg.flameOn },
      { text: L.permWaste, ok: io.wasteClosed },
      { text: L.permP, ok: !io.pChamberHH },
      { text: L.permIa, ok: io.pIa >= this.cfg.pIaL },
      { text: L.permFuel, ok: io.pFuelUp >= this.cfg.pFuelLL },
      { text: 'Noodstop niet actief', ok: !io.eStop },
    ];
    if (io.extTrip !== undefined) list.push({ text: `Geen externe trip (${L.ext})`, ok: !io.extTrip });
    for (const p of this.extraPermissives) list.push({ text: p.text, ok: p.ok() });
    return list;
  }

  // ── operatoropdrachten ─────────────────────────────────────────────────────────────────────────────────────────────
  private reject(t: string): WriteResult {
    this.lastReject = t;
    logEvent(this.ctx, this, 'EVENT', 'COMMAND', 'REJECTED', t);
    return { ok: false, reason: t };
  }
  start(): WriteResult {
    if (this.step !== 10) return this.reject(`Start enkel vanuit stap 010 (nu ${this.step} ${this.stepName})`);
    const nok = this.startPermissives.find((p) => !p.ok);
    if (nok) return this.reject(`Startvoorwaarde: ${nok.text}`);
    logChange(this.ctx, this, 'COMMAND', 'IDLE', 'START');
    this.lastReject = '';
    this.goto(20);
    return { ok: true };
  }
  stop(): WriteResult {
    if (this.step === 160) { logChange(this.ctx, this, 'COMMAND', 'STANDBY', 'STOP'); this.stopReq = true; this.onOffCycle = false; this.goto(140); return { ok: true }; }
    if (this.step < 20 || this.step >= 100 || this.step === 0 || this.step === 1) return this.reject('Geen lopend startprogramma / bedrijf');
    this.onOffCycle = false;
    logChange(this.ctx, this, 'COMMAND', 'RUN', 'STOP');
    this.stopReq = true;
    // vóór de vlam: direct naar naspoelen; met vlam: gecontroleerd afbouwen
    this.goto(this.step >= 65 ? 100 : 130);
    return { ok: true };
  }
  reset(): WriteResult {
    if (this.step !== 0) return this.reject('Reset enkel na een TRIP (stap 000)');
    const act = this.causes.find((c) => c.id !== 'FLAME' && c.active(this.io, this));
    if (act) return this.reject(`Trip-oorzaak nog actief: ${act.text}`);
    logChange(this.ctx, this, 'COMMAND', 'TRIP', 'RESET');
    this.tripped = false;
    this.firstOut = null;
    this.vpsResult = 'NOT RUN';
    this.goto(10);
    return { ok: true };
  }
  /** branderbedrijf kiezen (MOD of ON/OFF) */
  setMode(m: 'MOD' | 'ONOFF'): WriteResult {
    if (m === 'ONOFF' && !this.cfg.onOff) return this.reject('ON/OFF-bedrijf niet geconfigureerd');
    if (m !== this.mode) logChange(this.ctx, this, 'MODE', this.mode, m);
    this.mode = m;
    return { ok: true };
  }
  /** olielans doorblazen met reinigingslucht na een TRIP (M&S §6.2.2 "lance not purged") */
  purgeLance(): WriteResult {
    if (this.step !== 0 && this.step !== 1 && this.step !== 10) return this.reject('Lans doorblazen enkel met de brander uit (000/001/010)');
    if (this.lancePurged) return this.reject('Lans is al doorgeblazen');
    if (this.io.pIa < this.cfg.pIaL) return this.reject('Geen perslucht (instrumentlucht laag)');
    logChange(this.ctx, this, 'COMMAND', 'IDLE', 'PURGE LANCE');
    this.lancePurgeLeft = this.cfg.lancePurgeTime ?? 30;
    return { ok: true };
  }
  /** noodstop vanaf het HMI (HS-02001) wordt via io.eStop gelezen; dit is de softknop "TRIP" */
  trip(text = 'Handmatige brandertrip'): void {
    this.mft(text);
  }

  // ── uitvoering ─────────────────────────────────────────────────────────────────────────────────────────────────────
  private resetOutputs(): void {
    Object.assign(this.io.out, {
      xv101a: false, xv101b: false, xv101c: true, xv102a: false, xv102b: false, xv102c: true, igniter: false,
      fvForce: 0, wasteRelease: false, wasteClose: true, cleanAir: false,
    });
  }
  private goto(n: number): void {
    logEvent(this.ctx, this, 'EVENT', 'STEP', `${String(n).padStart(3, '0')} ${STEP_NAMES[n] ?? ''}`);
    this.step = n;
    this.stepTime = 0;
  }
  private mft(text: string): void {
    if (this.tripped) return;
    this.tripped = true;
    if (!this.firstOut) this.firstOut = text;
    this.lastTrip = { text: this.firstOut, time: this.ctx.clock.now() };
    logEvent(this.ctx, this, 'EVENT', 'TRIP', 'TRIPPED', text);
    this.resetOutputs();
    this.io.out.ticSp = null;
    this.stopReq = false;
    this.onOffCycle = false;
    // olie stond in de lans: na een TRIP niet automatisch doorgeblazen (M&S: "T/N lance not purged")
    if (this.step >= 70 && this.step < 130) this.lancePurged = false;
    this.purgedVolume = 0;
    this.purgeTime = 0;
    this.goto(this.io.blowerRunning ? 1 : 0);
  }

  /** initialisatie (snapshot): sequentie bevroren, uitgangen blijven staan */
  frozen = false;

  update(dt: number): void {
    if (this.frozen) return;
    const io = this.io, o = io.out, c = this.cfg;
    this.stepTime += dt;
    // vlambewaking (2oo2: trip pas als beide scanners de vlam verliezen; discrepantie = alarm)
    const fA = io.flameA >= c.flameOn, fB = io.flameB >= c.flameOn;
    const pm = c.flameMode === 'pilotMain';
    // 2oo2: vlam = A of B; pilotMain: B bewaakt de waakvlam (tot de hoofdvlam bewezen is), A de hoofdvlam
    const fPilot = pm ? fB : fA || fB;
    const fMain = pm ? fA : fA || fB;
    const lost = pm ? (this.step < 75 ? !fB : !fA) : !fA && !fB;
    this.flameLostT = lost ? this.flameLostT + dt : 0;
    const flameExpected = this.step >= 65 && this.step < 120;
    this.ctx.alarms.set(this.flameDiscDef, !pm && flameExpected && fA !== fB, `Vlamdetectie ongelijk: A ${io.flameA.toFixed(0)} % / B ${io.flameB.toFixed(0)} %`, null);
    // vlam gezien zonder brandstof (stap 010–050) > 20 s → TRIP (safe-start check)
    this.flameSeenIdleT = this.step >= 10 && this.step <= 50 && (fA || fB) ? this.flameSeenIdleT + dt : 0;
    if (this.flameSeenIdleT > 20) this.mft('Vlam gezien zonder brandstof (safe-start check)');
    // trip-oorzaken
    if (!this.tripped) {
      const act = this.causes.find((x) => x.active(io, this));
      if (act) this.mft(act.text);
    }

    // PURGE LANCE (handmatig na een TRIP): reinigingslucht door de olielans
    if (this.lancePurgeLeft > 0) {
      this.lancePurgeLeft -= dt;
      if (this.lancePurgeLeft <= 0) { this.lancePurgeLeft = 0; this.lancePurged = true; logEvent(this.ctx, this, 'EVENT', 'LANCE', 'PURGED'); }
    }
    switch (this.step) {
      case 0: // TRIP – wacht op reset
        o.blower = io.blowerRunning;
        o.airForce = c.coolFlow;
        break;
      case 1: // naspoelen na TRIP
        o.blower = true;
        o.airForce = c.purgeFlow;
        this.purge(dt);
        if (this.purgeDone || !io.blowerRunning) this.goto(0);
        break;
      case 10:
        this.resetOutputs();
        o.airForce = io.blowerRunning ? c.coolFlow : 0;
        o.ticSp = null;
        break;
      case 20:
        o.blower = true;
        o.airForce = c.lightOffFlow;
        if (io.blowerRunning && io.airFlow > c.fsll) this.goto(30);
        else if (this.stepTime > 60) this.mft(this.L.fanNoStart);
        break;
      case 30:
        o.airForce = c.purgeFlow;
        if ((io.purgeFlow ?? io.airFlow) >= 0.9 * c.purgeFlow) { this.purgedVolume = 0; this.purgeTime = 0; this.vpsResult = 'RUNNING'; this.vpsPhase = ''; this.goto(40); }
        else if (this.stepTime > 240) this.mft('Spoeldebiet niet bereikt binnen 4 min (FSH)');
        break;
      case 40:
        o.airForce = c.purgeFlow;
        if ((io.purgeFlow ?? io.airFlow) < 0.8 * c.purgeFlow) { this.mft('Spoeldebiet verloren tijdens voorspoelen'); break; }
        this.purge(dt);
        this.vps(dt);
        if (this.vpsResult === 'FAILED') { this.mft(`Valve proving ${this.L.valves} mislukt (${this.vpsPhase})`); break; }
        if (this.purgeDone && this.vpsResult === 'PASSED') { this.purgeEndT = this.ctx.clock.now(); this.trial = 0; this.goto(50); }
        break;
      case 50:
        o.airForce = c.lightOffFlow;
        o.fvForce = c.lowFirePos;
        if (Math.abs(io.airFlow - c.lightOffFlow) < 0.2 * c.lightOffFlow && io.fvLowFire && this.stepTime > 5) this.goto(60);
        else if (this.stepTime > 120) this.mft(this.L.lowFire);
        break;
      case 60: // waakvlam trial for ignition
        if (this.stepTime < dt + 1e-9) this.trial++;
        o.xv102c = false; o.xv102a = true; o.xv102b = true; o.igniter = true;
        if (this.stepTime >= 10) {
          if (fPilot) this.goto(65);
          else if (this.trial < (c.ignitionTrials ?? 1)) {
            o.xv102a = false; o.xv102b = false; o.xv102c = true; o.igniter = false;
            logEvent(this.ctx, this, 'EVENT', 'IGNITION', 'FAILED', `poging ${this.trial} van ${c.ignitionTrials}`);
            this.goto(62);
          } else this.mft(`Geen waakvlam na ${this.trial} ontstekingspoging${this.trial > 1 ? 'en' : ''} (TFI 10 s) – lock-out`);
        }
        break;
      case 62: { // wachten tussen twee ontstekingspogingen: kamer doorblazen met ontstekingslucht
        o.xv102a = false; o.xv102b = false; o.xv102c = true; o.igniter = false;
        o.airForce = c.lightOffFlow;
        const releaseLeft = (c.ignitionRelease ?? 600) - (this.ctx.clock.now() - this.purgeEndT) / 1000;
        if (this.stepTime >= (c.retryWait ?? 60)) {
          // ontstekingsvrijgavetijd verlopen → eerst opnieuw voorspoelen + valve proving
          if (releaseLeft <= 0) { this.purgedVolume = 0; this.purgeTime = 0; this.vpsResult = 'RUNNING'; this.vpsPhase = ''; this.goto(30); }
          else this.goto(50);
        }
        break;
      }
      case 65: // waakvlam stabilisatie
        o.igniter = false;
        if (this.stepTime >= 3) this.goto(70);
        break;
      case 70: // hoofdvlam trial for ignition
        o.xv101c = false; o.xv101a = true; o.xv101b = true; o.fvForce = c.lowFirePos;
        if (this.stepTime >= 10) {
          if (fMain) this.goto(75);
          else this.mft('Geen hoofdvlam na TFI 10 s');
        }
        break;
      case 75: // hoofdvlam stabilisatie, waakvlam uit (onderbroken waakvlam)
        o.xv102a = false; o.xv102b = false; o.xv102c = true;
        this.lancePurged = false;
        // herstart uit ON/OFF-standby: de kamer is al warm → meteen terug naar RUN
        if (this.stepTime >= 3) { this.ticRampSp = io.tChamber; this.heatHoldT = 0; this.onOffPos = c.lowFirePos; this.goto(this.onOffCycle ? 95 : 80); }
        break;
      case 80: case 85: case 90: { // opwarmen in drie fasen (Bertrams FC651: 500 / 700 °C)
        o.fvForce = null; o.airForce = null;
        const target = this.step === 80 ? c.heat.t1 : this.step === 85 ? c.heat.t2 : c.heat.sp;
        o.ticSp = this.ticRampSp;
        // HOLD: het opwarmprogramma werkt alleen met de regelkringen in cascade; anders bevriest de helling
        if (io.loopNotCas) { this.hold = `${io.loopNotCas} niet in CAS – opwarmen staat stil`; break; }
        this.hold = null;
        const hp = c.heatProfile;
        const rate = hp ? (this.step === 85 ? hp.rate1 : hp.rate2) : c.heat.rate;
        this.ticRampSp = Math.min(target, Math.max(this.ticRampSp, io.tChamber - 50) + (rate / 3600) * dt);
        o.ticSp = this.ticRampSp;
        if (io.tChamber >= target - 10 && this.ticRampSp >= target) {
          // plateau op t1 (FD: 8 h na nieuwe bekleding, anders 300 s); niet nodig als de kamer al warmer was
          if (this.step === 80 && hp && io.tChamber < c.heat.t1 + 50 && this.heatHoldT < hp.hold) { this.heatHoldT += dt; this.hold = null; break; }
          this.goto(this.step === 80 ? 85 : this.step === 85 ? 90 : 95);
        }
        break;
      }
      case 95: // RUN: op temperatuur, afvalvoeding vrijgegeven
        o.fvForce = null; o.airForce = null; o.ticSp = null;
        o.wasteClose = false;
        this.onOffCycle = false;
        if (this.mode !== 'ONOFF') this.onOffPos = -1;
        if (this.mode === 'ONOFF' && c.onOff) {
          // vaste last (FD: FIC-21002.SP = M006.SP1), met een helling van 1 %/s vanaf laagvuur zodat lucht en vlam volgen
          if (this.onOffPos < 0) this.onOffPos = c.onOff.load;
          this.onOffPos = Math.min(c.onOff.load, this.onOffPos + dt);
          o.fvForce = this.onOffPos;
          if (io.tChamber > c.onOff.off) { this.onOffCycle = true; logEvent(this.ctx, this, 'EVENT', 'ONOFF', 'OFF', `${io.tChamber.toFixed(0)} °C > ${c.onOff.off} °C`); this.goto(120); break; }
        }
        // vrijgave met hysterese: aan vanaf SP − 50 °C (en kiln ≥ permissive), pas uit onder de permissive-temperatuur
        o.wasteRelease = o.wasteRelease ? io.tChamber >= c.wastePermissive : io.tChamber >= c.heat.sp - 50 && io.tStack >= c.wastePermissive;
        break;
      case 100: // stop: afvalvoeding uit
        o.wasteRelease = false; o.wasteClose = true;
        if (io.wasteClosed && this.stepTime > 5) this.goto(110);
        else if (this.stepTime > 60) this.goto(110);
        break;
      case 110: // afbouwen naar laagvuur
        o.fvForce = c.lowFirePos; o.airForce = c.lightOffFlow * 1.5; o.ticSp = null;
        if (this.stepTime >= 60) this.goto(120);
        break;
      case 120: // hoofdbrandstof dicht
        o.xv101a = false; o.xv101b = false; o.xv101c = true; o.fvForce = 0;
        o.cleanAir = true; // olielans doorblazen
        if (this.onOffCycle) { o.wasteClose = false; o.wasteRelease = io.tChamber >= c.wastePermissive; }
        if (io.fuelValvesClosed && this.stepTime > 3) { this.purgedVolume = 0; this.purgeTime = 0; this.goto(130); }
        break;
      case 130: { // naspoelen
        const keep = this.onOffCycle ? { wc: false, wr: io.tChamber >= c.wastePermissive } : null;
        this.resetOutputs();
        if (keep) { o.wasteClose = keep.wc; o.wasteRelease = keep.wr; }
        o.cleanAir = this.stepTime < (c.lancePurgeTime ?? 30);
        if (this.stepTime >= (c.lancePurgeTime ?? 30)) this.lancePurged = true;
        o.airForce = c.purgeFlow;
        this.purge(dt);
        if (this.purgeDone && this.lancePurged) this.goto(this.onOffCycle ? 160 : 140);
        break;
      }
      case 160: // ON/OFF-standby: brander uit, ventilator koelt het register, kamer warm (voeding blijft vrij boven de permissive)
        this.resetOutputs();
        o.blower = true;
        o.airForce = c.coolFlow;
        o.wasteClose = false;
        o.wasteRelease = io.tChamber >= c.wastePermissive;
        if (this.mode === 'MOD' || (c.onOff && io.tChamber < c.onOff.on)) {
          logEvent(this.ctx, this, 'EVENT', 'ONOFF', 'ON', `${io.tChamber.toFixed(0)} °C`);
          this.purgedVolume = 0; this.purgeTime = 0; this.vpsResult = 'RUNNING'; this.vpsPhase = '';
          this.goto(30);
        }
        break;
      case 140: // afkoelen met lucht
        o.airForce = c.coolFlow;
        if (io.tChamber < c.coolEnd) this.goto(150);
        break;
      case 150:
        o.blower = false; o.airForce = 0; this.stopReq = false;
        if (!io.blowerRunning || this.stepTime > 60) this.goto(10);
        break;
    }
    if (this.lancePurgeLeft > 0) o.cleanAir = true;
    this.ctx.alarms.set(this.tripDef, this.tripped, `TRIP: ${this.firstOut ?? ''}`, null);
    if (this.step < 80 || this.step > 90 || this.tripped) this.hold = null;
    this.ctx.alarms.set(this.holdDef, this.hold !== null, `HOLD: ${this.hold ?? ''}`, null);
    this.ctx.alarms.set(this.vpsDef, this.vpsResult === 'FAILED', `Valve proving mislukt: ${this.vpsPhase}`, null);
  }

  /** spoelvolume integreren (Nm³/h lucht → werkelijke m³ bij ~20 °C is voldoende nauwkeurig, conservatief bij hete kamer) */
  private purge(dt: number): void {
    this.purgedVolume += ((this.io.purgeFlow ?? this.io.airFlow) / 3600) * dt;
    this.purgeTime += dt;
  }
  get purgeDone(): boolean { return this.purgedVolume >= 5 * this.cfg.purgeVolume && this.purgeTime >= this.cfg.purgeMinTime; }
  get purgeProgress(): number { return Math.min(1, this.purgedVolume / (5 * this.cfg.purgeVolume)); }

  /** valve proving (narrative PK-2002 stappen A–E): lek-test XV-05001A met B open naar de kamer, daarna XV-05001B met A open */
  private vpsT = 0;
  private get vpsA(): string { return this.L.valves.split('/')[0]; }
  private get vpsB(): string { const [a, b] = this.L.valves.split('/'); return b?.includes('-') ? b : a.slice(0, a.length - (b?.length ?? 0)) + (b ?? ''); }
  private vps(dt: number): void {
    if (this.vpsResult !== 'RUNNING') return;
    const o = this.io.out, v = this.cfg.vps, p = this.io.pVps;
    if (this.vpsPhase === '') { this.vpsPhase = 'A'; this.vpsT = 0; }
    this.vpsT += dt;
    const next = (ph: string): void => { this.vpsPhase = ph; this.vpsT = 0; };
    switch (this.vpsPhase) {
      case 'A': // ventiel sluiten
        o.xv101c = false; o.xv101a = false; o.xv101b = false;
        // olie (geen ventiel): de tussenruimte ontlast naar de brander via XV-b en de regelklep → regelklep alvast open
        if (this.cfg.vents === false) o.fvForce = 100;
        if (this.vpsT >= v.stab) next('B');
        break;
      case 'B': // XV-05001B open: tussenruimte drukloos maken, snelle drukdaling-test XV-05001A
        o.xv101b = true;
        if (this.vpsT >= v.quick) { if (p > v.lowLim) { this.vpsResult = 'FAILED'; this.vpsPhase = `B: ${this.vpsA} lekt (druk blijft)`; } else next('C'); }
        break;
      case 'C': // XV-05001B dicht, 22 s: druk mag niet stijgen (XV-05001A lek)
        o.xv101b = false;
        if (this.cfg.vents === false) o.fvForce = 0;
        if (this.vpsT >= v.test) { if (p > v.lowLim) { this.vpsResult = 'FAILED'; this.vpsPhase = `C: ${this.vpsA} lekt (drukopbouw)`; } else next('D'); }
        break;
      case 'D': // XV-05001A open: tussenruimte op druk
        o.xv101a = true;
        if (this.vpsT >= v.quick + v.stab) { if (p < v.highLim) { this.vpsResult = 'FAILED'; this.vpsPhase = 'D: geen druk tussen de kleppen'; } else next('E'); }
        break;
      case 'E': // XV-05001A dicht, 22 s: druk mag niet zakken (XV-05001B lek)
        o.xv101a = false;
        if (this.vpsT >= v.test) {
          if (p < v.highLim) { this.vpsResult = 'FAILED'; this.vpsPhase = `E: ${this.vpsB} lekt (drukverlies)`; }
          else { o.xv101c = true; this.vpsResult = 'PASSED'; this.vpsPhase = 'OK'; }
        }
        break;
    }
  }
}

export const STEP_NAMES: Record<number, string> = {
  0: 'TRIP – RESET VEREIST', 1: 'TRIP – NASPOELEN', 10: 'GEREED (SAFE-START)', 62: 'WACHTEN NIEUWE ONTSTEKING', 160: 'ON/OFF – STANDBY', 20: 'VENTILATOR START', 30: 'SPOELPOSITIE LUCHT',
  40: 'VOORSPOELEN + VALVE PROVING', 50: 'LAAGVUURPOSITIE', 60: 'WAAKVLAM TFI', 65: 'WAAKVLAM STABIEL', 70: 'HOOFDVLAM TFI',
  75: 'HOOFDVLAM STABIEL', 80: 'OPWARMEN 1 (400 °C)', 85: 'OPWARMEN 2 (700 °C)', 90: 'OPWARMEN 3 (SP)', 95: 'OP TEMPERATUUR – RUN',
  100: 'STOP: AFVALVOEDING UIT', 110: 'STOP: AFBOUWEN LAAGVUUR', 120: 'STOP: BRANDSTOF DICHT', 130: 'NASPOELEN', 140: 'AFKOELEN', 150: 'VENTILATOR STOP',
};
