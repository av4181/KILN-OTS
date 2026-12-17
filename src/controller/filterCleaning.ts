/**
 * Doekenfilter S-11001 volgens Europem FD 2181-439-CL-02.6 "Hot Gas Filter (HGF)" (Blue Circle, rev. 4 na eFAT, met de
 * verduidelijkingen CL-02.20 en de sequentieschema's "Sequence_BP_BC"), vertaald naar de Struga-tags van PD-0011a/b.
 *
 *  HgfSequence – hoofdsequentie HGF (START / STOP / FORCED STOP)
 *    0 init → 1 startvoorwaarden ok → [START] 2 asafvoer starten (HGF.AE) → [AE.RUN] 3 uitlaatkleppen open (behalve
 *    compartimenten buiten dienst) → [≤ 1 buiten dienst] 4 reiniging vrij (HGF.FC) + HGF-FLUEGAS.CLEAR = 1
 *    → [STOP én ID-fan stil] 5 reiniging stoppen, CLEAR = 0, HGF.TIMER1 (120 s) → 0.  FORCED STOP: alles naar stap 0.
 *  AshEvacuation – HGF.AE: 1 draaischuif naar de tussentrechter (V-10003/M-10003) → 2 hoofdschroef C-11009 →
 *    3 verzamelschroeven C-11007/C-11008 → 5 trechterschroeven (niet die van compartimenten buiten dienst) → 6 RUN.
 *    Stop: 7 trechterschroeven uit + AE.TIMER1 → 8 verzamelschroeven uit + AE.TIMER2 → 9 draaischuif uit → 0.
 *  FilterCleaning – HGF.FC: 1 wachten (TIME: FC.TIMER1 / DP: ΔP > SP1) of "CLEAN" → 2 volgend compartiment →
 *    3 uitlaatklep dicht (ZSC) → 4 reinigingscontroller compartiment n (YS-1100n + YS-11011; 12 pulsen) tot "klaar"
 *    (YS-11012) → 5 uitlaatklep open (ZSO) → 6 ΔP-controle (FC.TIMER2, 120 s) → DP-modus en ΔP < SP2: terug naar 1,
 *    anders naar 2.  TIME-modus en handmatige ronde: na het laatste compartiment terug naar 1 (CL-02.20: ook als dat
 *    compartiment buiten dienst is).  FC.TIMER3: maximale reinigingstijd van één compartiment → alarm.
 */
import type { DiscreteDevice } from '../model/control/discrete';

// ─────────────────────────────────────────────────────────────────────────────────────────── HGF.FC
export interface FilterCleaningCfg {
  compartments: number;
  rows: number;
  /** ΔP start (SP1) / stop (SP2) [mbar] – CL-02.20: reinigen vanaf > 20 tot < 10 mbar */
  sp1: number;
  sp2: number;
  /** FC.TIMER1 interval tijdsmodus [s], FC.TIMER2 stabilisatie [s], FC.TIMER3 max. tijd per compartiment [s] */
  timer1: number;
  timer2: number;
  timer3: number;
  /** tijd tussen twee pulsen [s], wachttijd kleppen [s] */
  spacing: number;
  valveTimeout: number;
}

export interface FilterCleaningIo {
  dp(): number;
  airOk(): boolean;
  /** compartiment beschikbaar voor reiniging (niet buiten dienst) */
  inService(k: number): boolean;
  outletClosed(k: number): boolean;
  outletOpen(k: number): boolean;
  pulse(k: number, r: number): void;
}

export type FcMode = 'TIME' | 'DP';
export type FcStep = 0 | 1 | 2 | 3 | 4 | 5 | 6;
const FC_STEP: Record<FcStep, string> = {
  0: 'Initialisation', 1: 'Waiting for next cleaning cycle', 2: 'Select next compartment', 3: 'Close outlet damper',
  4: 'Cleaning controller', 5: 'Open outlet damper', 6: 'Pressure drop check',
};

export class FilterCleaning {
  /** HGF.FC.START (gezet door de HGF-hoofdsequentie) */
  start = false;
  mode: FcMode = 'DP';
  step: FcStep = 0;
  /** HGF.COMPNR: compartiment in reiniging / laatst gekozen (−1 = nog geen) */
  comp = -1;
  row = 0;
  /** tijd sinds de laatste afgewerkte reiniging [s] */
  tSince = 0;
  pulses = 0;
  message = '';
  /** alarm "maximum cleaning cycle time reached" (FC.TIMER3) */
  timer3Alarm = false;
  hold = false;
  private manual = false;
  private cycleBusy = false;
  private t = 0;
  private t1 = 0;
  private t3 = 0;
  private finishedT = 0;

  constructor(readonly cfg: FilterCleaningCfg, private io: FilterCleaningIo) {}

  /** het compartiment dat als volgende gereinigd wordt */
  get next(): number {
    const N = this.cfg.compartments;
    for (let i = 1; i <= N; i++) { const k = (this.comp + i + N) % N; if (this.io.inService(k)) return k; }
    return Math.max(0, (this.comp + 1) % N);
  }
  /** de uitlaatklep van compartiment k moet dicht voor de reiniging (stap 3–4) */
  closing(k: number): boolean { return this.start && this.comp === k && (this.step === 3 || this.step === 4); }
  isCleaning(k: number): boolean { return this.start && this.comp === k && this.step >= 3 && this.step <= 5; }
  /** YS-1100n: vrijgave reinigingscontroller compartiment n (stap 4) */
  release(k: number): boolean { return this.start && this.comp === k && this.step === 4; }
  get generalRelease(): boolean { return this.start && this.step === 4; }
  get finished(): boolean { return this.finishedT > 0; }
  get stepName(): string { return FC_STEP[this.step]; }
  get manualRound(): boolean { return this.manual; }
  get stateText(): string {
    if (!this.start) return 'STOPPED';
    if (this.hold) return `HOLD comp. ${this.comp + 1}`;
    return this.step >= 3 && this.step <= 5 ? `CLEANING comp. ${this.comp + 1}` : this.step === 6 ? `ΔP CHECK comp. ${this.comp + 1}` : 'WAITING';
  }
  get stepText(): string {
    return `${this.step} ${FC_STEP[this.step]}${this.step === 4 ? ` – row ${Math.min(this.row + 1, this.cfg.rows)}/${this.cfg.rows}` : ''}${this.message ? ` – ${this.message}` : ''}`;
  }
  get state(): string { return this.hold ? 'HOLD' : this.step >= 3 && this.step <= 5 ? 'CLEANING' : this.start ? 'WAITING' : 'IDLE'; }
  get status(): string { return `${this.stateText} · ${this.stepText}`; }

  /** PBP.HGF.CLEAN: één reinigingsronde */
  initiate(): { ok: boolean; reason?: string } {
    if (!this.start) return { ok: false, reason: 'Filter cleaning not enabled – start the HGF sequence first' };
    this.manual = true;
    return { ok: true };
  }
  ackTimer3(): void { this.timer3Alarm = false; }
  setWaiting(tSince: number): void { this.start = true; this.step = 1; this.t = 0; this.t1 = tSince; this.tSince = tSince; this.comp = -1; this.manual = false; this.cycleBusy = false; }

  private toWait(): void { this.step = 1; this.t = 0; this.t1 = 0; this.cycleBusy = false; this.manual = false; this.comp = -1; }

  stepDt(dt: number): void {
    const c = this.cfg, N = c.compartments;
    this.tSince += dt;
    this.finishedT = Math.max(0, this.finishedT - dt);
    this.t += dt;
    this.hold = false;
    if (!this.start) {
      if (this.step !== 0) { this.step = 0; this.t = 0; this.row = 0; this.comp = -1; this.cycleBusy = false; }
      this.manual = false;
      return;
    }
    switch (this.step) {
      case 0:
        this.step = 1; this.t = 0; this.t1 = 0;
        break;
      case 1:
        this.t1 += dt;
        if (this.manual || (this.mode === 'TIME' ? this.t1 >= c.timer1 : this.io.dp() > c.sp1)) { this.step = 2; this.t = 0; this.comp = this.cycleBusy ? this.comp : -1; this.cycleBusy = true; }
        break;
      case 2: {
        const k = this.comp + 1;
        if (k >= N) { if (this.manual || this.mode === 'TIME') { this.toWait(); break; } this.comp = -1; break; }
        this.comp = k;
        if (!this.io.inService(k)) {
          if (k === N - 1 && (this.manual || this.mode === 'TIME')) this.toWait();
          break;
        }
        this.step = 3; this.t = 0; this.t3 = 0; this.message = '';
        break;
      }
      case 3:
        this.t3 += dt;
        if (this.io.outletClosed(this.comp) && this.t > 1) { this.step = 4; this.t = c.spacing; this.row = 0; }
        else if (this.t > c.valveTimeout) { this.message = 'outlet damper not closed'; this.step = 5; this.t = 0; }
        break;
      case 4:
        this.t3 += dt;
        if (this.t3 > c.timer3) this.timer3Alarm = true;
        if (!this.io.airOk()) { this.hold = true; this.message = 'plant air pressure low (PAL-11009)'; break; }
        this.message = '';
        if (this.t >= c.spacing) {
          this.t = 0;
          if (this.row < c.rows) { this.io.pulse(this.comp, this.row); this.pulses++; this.row++; }
          else { this.finishedT = 10; this.step = 5; }
        }
        break;
      case 5:
        this.t3 += dt;
        if (this.io.outletOpen(this.comp) || this.t > c.valveTimeout) {
          if (!this.io.outletOpen(this.comp)) this.message = 'outlet damper not open';
          this.tSince = 0;
          this.step = 6; this.t = 0;
        }
        break;
      case 6:
        if (this.t >= c.timer2) {
          const last = this.comp >= N - 1;
          if (this.manual || this.mode === 'TIME') { if (last) this.toWait(); else { this.step = 2; this.t = 0; } }
          else if (this.io.dp() < c.sp2) this.toWait();
          else { this.step = 2; this.t = 0; if (last) this.comp = -1; }
        }
        break;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────── HGF.AE
export type AeStep = 0 | 1 | 2 | 3 | 5 | 6 | 7 | 8 | 9;
const AE_STEP: Record<AeStep, string> = {
  0: 'Initialisation', 1: 'Start rotary valve to ash hopper', 2: 'Start main collecting screw', 3: 'Start ash collecting screws',
  5: 'Start ash screws outlet compartments', 6: 'Ash evacuation operational', 7: 'Stop ash screws outlet compartments',
  8: 'Stop ash collecting screws', 9: 'Stop rotary valve to ash hopper',
};

export class AshEvacuation {
  /** HGF.AE.START */
  start = false;
  step: AeStep = 0;
  private t = 0;

  constructor(
    readonly toHopper: DiscreteDevice,
    readonly main: DiscreteDevice,
    readonly collectors: DiscreteDevice[],
    readonly screws: DiscreteDevice[],
    /** compartiment buiten dienst → zijn trechterschroef blijft stil */
    private oos: (k: number) => boolean,
    readonly timer1 = 60,
    readonly timer2 = 60,
  ) {}

  get run(): boolean { return this.step === 6; }
  get stepName(): string { return AE_STEP[this.step]; }
  /** compat: oude naam */
  get state(): string { return this.step === 6 ? 'RUNNING' : this.step === 0 ? 'STOPPED' : this.step >= 7 ? 'STOPPING' : 'STARTING'; }
  private running(d: DiscreteDevice): boolean { return d.position > 0.9 && !d.blockOn; }
  private cmd(ds: DiscreteDevice[], v: 0 | 1): void { for (const d of ds) if (d.target === 'CAS') d.casSp = v; }
  private screwCmd(): void { this.screws.forEach((d, k) => { if (d.target === 'CAS') d.casSp = this.oos(k) ? 0 : 1; }); }
  private all(): DiscreteDevice[] { return [this.toHopper, this.main, ...this.collectors, ...this.screws]; }

  get status(): string {
    const base = `${this.step} ${AE_STEP[this.step]}`;
    if (this.step !== 6) return base;
    const down = [this.toHopper, this.main, ...this.collectors, ...this.screws.filter((_, k) => !this.oos(k))].filter((d) => !this.running(d)).map((d) => d.tag);
    return down.length ? `${base} – not running: ${down.join(', ')}` : base;
  }

  forceStop(): void { this.start = false; this.step = 0; for (const d of this.all()) d.casCommand(0); }
  setRunning(): void { this.start = true; this.step = 6; for (const d of this.all()) { d.casCommand(1); d.sp = 1; d.position = 1; } this.screwCmd(); this.screws.forEach((d) => { d.sp = d.casSp; d.position = d.sp; }); }
  setStopped(): void { this.start = false; this.step = 0; for (const d of this.all()) { d.casCommand(0); d.sp = 0; d.position = 0; } }

  stepDt(dt: number): void {
    this.t += dt;
    const go = (s: AeStep): void => { this.step = s; this.t = 0; };
    const up = [this.toHopper, this.main, ...this.collectors];
    switch (this.step) {
      case 0:
        if (this.start) { for (const d of this.all()) d.casCommand(0); this.toHopper.casCommand(1); go(1); }
        break;
      case 1:
        this.cmd([this.toHopper], 1);
        if (!this.start) go(9);
        else if (this.running(this.toHopper)) { this.cmd([this.main], 1); go(2); }
        break;
      case 2:
        this.cmd([this.toHopper, this.main], 1);
        if (!this.start) go(8);
        else if (this.running(this.main)) { this.cmd(this.collectors, 1); go(3); }
        break;
      case 3:
        this.cmd(up, 1);
        if (!this.start) go(8);
        else if (this.collectors.every((d) => this.running(d))) { this.screwCmd(); go(5); }
        break;
      case 5:
        this.cmd(up, 1); this.screwCmd();
        if (!this.start) go(7);
        else if (this.screws.every((d, k) => this.oos(k) || this.running(d))) go(6);
        break;
      case 6:
        // in bedrijf: na een interlock (bv. T-10001 vol) starten de motoren vanzelf terug zodra de oorzaak weg is
        this.cmd(up, 1); this.screwCmd();
        if (!this.start) go(7);
        break;
      case 7:
        this.cmd(this.screws, 0);
        if (this.t > this.timer1 && this.screws.every((d) => !this.running(d))) { this.cmd(this.collectors, 0); go(8); }
        break;
      case 8:
        this.cmd([...this.screws, ...this.collectors], 0);
        if (this.t > this.timer2 && this.collectors.every((d) => !this.running(d))) { this.cmd([this.main], 0); go(9); }
        break;
      case 9:
        this.cmd([...this.screws, ...this.collectors, this.main], 0);
        if (this.t > this.timer2 / 2) { this.cmd([this.toHopper], 0); if (!this.running(this.toHopper)) go(0); }
        break;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────────────────── HGF (hoofd)
export type HgfStep = 0 | 1 | 2 | 3 | 4 | 5;
const HGF_STEP: Record<HgfStep, string> = {
  0: 'Initialisation', 1: 'Start conditions ok', 2: 'Start ash evacuation', 3: 'Open outlet dampers flue gas',
  4: 'Filter cleaning enabled', 5: 'Stop filter cleaning',
};

export interface HgfIo {
  /** startvoorwaarden: lijst van redenen waarom niet (leeg = ok) */
  startBlock(): string[];
  /** aantal compartimenten buiten dienst en het maximum (HGF.COMPNR.OOSERVICE.SP) */
  oosCount(): number;
  maxOos: number;
  idfRunning(): boolean;
  outletsOpen(): boolean;
}

export class HgfSequence {
  step: HgfStep = 0;
  /** HGF-FLUEGAS.CLEAR */
  clear = false;
  stopReq = false;
  private startReq = false;
  private t = 0;
  message = '';

  constructor(private io: HgfIo, readonly ae: AshEvacuation, readonly fc: FilterCleaning, readonly timer1 = 120) {}

  get stepName(): string { return HGF_STEP[this.step]; }
  get running(): boolean { return this.step >= 2 && this.step <= 4; }
  get status(): string { return `${this.step} ${HGF_STEP[this.step]}${this.stopReq && this.step === 4 ? ' – STOP requested (waits for ID fan stop)' : ''}${this.message ? ` – ${this.message}` : ''}`; }

  start(): { ok: boolean; reason?: string } {
    if (this.running) return { ok: true };
    const b = this.io.startBlock();
    if (b.length) return { ok: false, reason: `HGF start conditions not ok: ${b[0]}` };
    this.startReq = true; this.stopReq = false;
    return { ok: true };
  }
  /** STOP HGF: gaat pas door als de ID-fan stilstaat (C5) */
  stop(): { ok: boolean; reason?: string } {
    this.stopReq = true;
    return { ok: true };
  }
  forcedStop(): void {
    this.step = 0; this.clear = false; this.startReq = false; this.stopReq = false;
    this.fc.start = false; this.ae.forceStop();
  }
  setRunning(): void { this.step = 4; this.clear = true; this.startReq = false; this.stopReq = false; this.fc.start = true; }
  setStopped(): void { this.step = 0; this.clear = false; this.startReq = false; this.stopReq = false; this.fc.start = false; }

  stepDt(dt: number): void {
    this.t += dt;
    const go = (s: HgfStep): void => { this.step = s; this.t = 0; };
    const blocks = this.io.startBlock();
    this.message = this.step <= 1 && blocks.length ? blocks[0] : this.io.oosCount() > this.io.maxOos ? 'maximum number of compartments out of service' : '';
    switch (this.step) {
      case 0:
        this.clear = false; this.fc.start = false;
        if (!blocks.length) go(1);
        break;
      case 1:
        if (blocks.length) { go(0); break; }
        if (this.startReq) { this.startReq = false; this.ae.start = true; go(2); }
        break;
      case 2:
        this.ae.start = true;
        if (this.ae.run) go(3);
        break;
      case 3:
        if (this.io.outletsOpen() && this.io.oosCount() <= this.io.maxOos) { this.fc.start = true; this.clear = true; go(4); }
        break;
      case 4:
        if (this.io.oosCount() > this.io.maxOos) this.stopReq = true;
        if (this.stopReq && !this.io.idfRunning()) { this.fc.start = false; this.clear = false; go(5); }
        break;
      case 5:
        this.fc.start = false; this.clear = false;
        if (this.t >= this.timer1) { this.ae.start = false; this.stopReq = false; go(0); }
        break;
    }
  }
}
