/**
 * Filterreiniging en asafvoer van het doekenfilter S-11001 (Struga PD-0011a/b rev.02).
 *
 * FilterCleaning – het "local control panel filter cleaning" met de DCS-sequentie (zoals "Filter cleaning sequence" in
 * de referentie-DCS: START / STOP / INITIATE CLEANING):
 *   - START zet de automatische reiniging vrij (YS-11011 general release). Een cyclus start bij ΔP > start
 *     (PDIS-11007) of als de laatste reiniging langer dan het maximale interval geleden is.
 *   - INITIATE CLEANING: één volledige ronde over alle compartimenten in dienst, ook zonder START.
 *   - Per compartiment (offline reinigen): uitlaatklep (poppet) dicht → wachten op ZSC → 12 pulsen (XSOV, één per rij)
 *     → nazakken → klep open → wachten op ZSO → volgend compartiment. Staat er al een compartiment buiten dienst,
 *     dan wordt online gereinigd (klep blijft open) zodat er nooit twee compartimenten tegelijk dicht zijn.
 *   - Een ΔP-cyclus stopt na een compartiment zodra ΔP < stop; een handmatige ronde gaat alle compartimenten af.
 *   - Te lage persluchtdruk (PAL-11009) houdt het pulsen vast (HOLD) tot de druk terug is.
 *   - YS-11001…YS-11006: compartiment n wordt gereinigd; YS-11012: reiniging klaar (10 s na de ronde).
 *
 * AshRemoval – "Ash removal sequence" START/STOP: eerst de verzamelschroef C-11009 (M-11009), dan C-11007/C-11008,
 * dan de trechterschroeven C-11001…C-11006; stoppen in omgekeerde volgorde met uitlooptijd zodat de schroeven leeg
 * draaien. De interlocks zelf (een schroef mag niet lopen als de volgende stilstaat) zitten op de motoren (kit.cond).
 */
import type { DiscreteDevice } from '../model/control/discrete';

export interface FilterCleaningCfg {
  compartments: number;
  rows: number;
  /** ΔP start / stop [mbar] */
  dpStart: number;
  dpStop: number;
  /** maximale tijd tussen twee reinigingen [s] */
  maxInterval: number;
  /** tijd tussen twee pulsen [s], wachttijd klep, nazakken [s] */
  spacing: number;
  valveTimeout: number;
  settle: number;
}

export interface FilterCleaningIo {
  dp(): number;
  airOk(): boolean;
  /** compartiment door de operator in dienst gezet (niet OUT/ISO) */
  inService(k: number): boolean;
  /** offline reinigen toegestaan (geen ander compartiment buiten dienst) */
  canOffline(): boolean;
  outletClosed(k: number): boolean;
  outletOpen(k: number): boolean;
  pulse(k: number, r: number): void;
}

export type CleaningState = 'IDLE' | 'WAITING' | 'CLEANING' | 'HOLD';
type Phase = 'CLOSE' | 'PULSE' | 'SETTLE' | 'OPEN';

export class FilterCleaning {
  /** automatische reiniging vrijgegeven (START) */
  auto = false;
  /** offline reinigen gewenst (instelling) */
  offline = true;
  state: CleaningState = 'IDLE';
  /** compartiment in reiniging (−1 = geen), volgend compartiment, rij */
  comp = -1;
  next = 0;
  row = 0;
  phase: Phase = 'PULSE';
  /** het compartiment wordt offline gereinigd (uitlaatklep dicht gevraagd) */
  closing = false;
  tSince = 0;
  pulses = 0;
  message = '';
  private manual = false;
  private t = 0;
  private done = 0;
  private finishedT = 0;

  constructor(readonly cfg: FilterCleaningCfg, private io: FilterCleaningIo) {}

  get generalRelease(): boolean { return this.auto || this.manual; }
  get finished(): boolean { return this.finishedT > 0; }
  isCleaning(k: number): boolean { return this.comp === k && (this.state === 'CLEANING' || this.state === 'HOLD'); }
  get stateText(): string {
    return this.comp >= 0 ? `${this.state} comp. ${this.comp + 1}` : this.state;
  }
  get stepText(): string {
    if (this.comp < 0) return '–';
    return `${this.phase === 'PULSE' ? `row ${this.row + 1}/${this.cfg.rows}` : this.phase} ${this.closing ? 'offline' : 'online'}${this.message ? ` – ${this.message}` : ''}`;
  }
  get status(): string {
    if (this.state === 'CLEANING' || this.state === 'HOLD') return `${this.state} – comp. ${this.comp + 1} ${this.phase === 'PULSE' ? `row ${this.row + 1}/${this.cfg.rows}` : this.phase}${this.closing ? ' (offline)' : ' (online)'}${this.message ? ` – ${this.message}` : ''}`;
    return this.state;
  }

  start(): void { this.auto = true; }
  stop(): void { this.auto = false; }
  initiate(): void { this.manual = true; }

  private nextInService(from: number): number {
    const N = this.cfg.compartments;
    for (let i = 0; i < N; i++) { const k = (from + i) % N; if (this.io.inService(k)) return k; }
    return -1;
  }

  private beginCompartment(k: number): void {
    this.comp = k; this.row = 0; this.t = 0; this.message = '';
    this.closing = this.offline && this.io.canOffline();
    this.phase = this.closing ? 'CLOSE' : 'PULSE';
  }

  private endCycle(): void {
    this.comp = -1; this.closing = false; this.manual = false;
    if (this.done > 0) { this.tSince = 0; this.finishedT = 10; }
    this.done = 0;
    this.state = this.auto ? 'WAITING' : 'IDLE';
  }

  step(dt: number): void {
    const c = this.cfg;
    this.tSince += dt;
    this.finishedT = Math.max(0, this.finishedT - dt);
    if (this.state === 'IDLE' || this.state === 'WAITING') {
      this.state = this.auto ? 'WAITING' : 'IDLE';
      const want = this.manual || (this.auto && (this.io.dp() > c.dpStart || this.tSince > c.maxInterval));
      if (!want) return;
      const k = this.nextInService(this.next);
      if (k < 0) { this.manual = false; return; }
      this.done = 0;
      this.state = 'CLEANING';
      this.beginCompartment(k);
    }
    // CLEANING / HOLD
    const k = this.comp;
    this.t += dt;
    switch (this.phase) {
      case 'CLOSE':
        if (this.io.outletClosed(k) && this.t > 2) { this.phase = 'PULSE'; this.t = c.spacing; }
        else if (this.t > c.valveTimeout) { this.message = 'outlet poppet not closed – online cleaning'; this.closing = false; this.phase = 'PULSE'; this.t = c.spacing; }
        break;
      case 'PULSE':
        if (!this.io.airOk()) { this.state = 'HOLD'; break; }
        this.state = 'CLEANING';
        if (this.t >= c.spacing) {
          this.t = 0;
          this.io.pulse(k, this.row);
          this.pulses++;
          this.row++;
          if (this.row >= c.rows) { this.phase = this.closing ? 'SETTLE' : 'OPEN'; this.t = 0; }
        }
        break;
      case 'SETTLE':
        if (this.t > c.settle) { this.phase = 'OPEN'; this.closing = false; this.t = 0; }
        break;
      case 'OPEN': {
        this.closing = false;
        if (this.io.outletOpen(k) || this.t > c.valveTimeout) {
          if (!this.io.outletOpen(k)) this.message = 'outlet poppet not open';
          this.done++;
          this.next = (k + 1) % c.compartments;
          const all = this.done >= c.compartments || this.nextInService(this.next) < 0;
          const stopAuto = !this.manual && (!this.auto || this.io.dp() < c.dpStop);
          if (all || stopAuto) this.endCycle();
          else this.beginCompartment(this.nextInService(this.next));
        }
        break;
      }
    }
  }
}

export type AshState = 'STOPPED' | 'STARTING' | 'RUNNING' | 'STOPPING';

export class AshRemoval {
  state: AshState = 'STOPPED';
  private t = 0;

  constructor(readonly main: DiscreteDevice, readonly collectors: DiscreteDevice[], readonly screws: DiscreteDevice[], readonly runout = 60) {}

  private run(d: DiscreteDevice): boolean { return d.position > 0.9 && !d.blockOn; }
  private cmd(ds: DiscreteDevice[], v: 0 | 1): void { for (const d of ds) if (d.target === 'CAS') d.casSp = v; }
  private all(): DiscreteDevice[] { return [this.main, ...this.collectors, ...this.screws]; }

  get status(): string {
    if (this.state !== 'RUNNING') return this.state;
    const down = this.all().filter((d) => !this.run(d)).map((d) => d.tag);
    return down.length ? `RUNNING – not running: ${down.join(', ')}` : 'RUNNING';
  }

  start(): void {
    if (this.state === 'RUNNING' || this.state === 'STARTING') return;
    for (const d of this.all()) d.casCommand(0);
    this.main.casCommand(1);
    this.state = 'STARTING'; this.t = 0;
  }
  stop(): void {
    if (this.state === 'STOPPED') return;
    this.state = 'STOPPING'; this.t = 0;
  }
  setRunning(): void {
    for (const d of this.all()) { d.casCommand(1); d.sp = 1; d.position = 1; }
    this.state = 'RUNNING';
  }
  setStopped(): void {
    for (const d of this.all()) { d.casCommand(0); d.sp = 0; d.position = 0; }
    this.state = 'STOPPED';
  }

  step(dt: number): void {
    this.t += dt;
    switch (this.state) {
      case 'STARTING':
        this.cmd([this.main], 1);
        if (this.t > 5 && this.run(this.main)) this.cmd(this.collectors, 1);
        if (this.t > 10 && this.collectors.every((d) => this.run(d))) { this.cmd(this.screws, 1); this.state = 'RUNNING'; }
        break;
      case 'RUNNING':
        // na een interlock (bv. T-10001 vol) starten de motoren vanzelf terug zodra de oorzaak weg is
        this.cmd(this.all(), 1);
        break;
      case 'STOPPING':
        this.cmd(this.screws, 0);
        if (this.t > this.runout) this.cmd(this.collectors, 0);
        if (this.t > 2 * this.runout) { this.cmd([this.main], 0); this.state = 'STOPPED'; }
        break;
      default:
        break;
    }
  }
}
