/**
 * Sequentie van een pneumatische transportlijn (blower + draaischuif), zoals de "Lime distribution"-panelen in de
 * referentie-DCS: START / STOP / FORCE STOP, lijnfout en RESET.
 *
 *   START      blower aan → wacht op transportdruk (> AL) → draaischuif aan → RUNNING
 *   STOP       draaischuif uit → leegblazen (FD 02.5 ATS/ARE.TIMER3, 300 s) → blower uit → STOPPED
 *   FORCE STOP alles meteen uit (leiding kan vol blijven staan)
 *   Gedeeltelijke verstopping (FD 02.5 "Alarms"): transportdruk > H → draaischuif 60 s stil; daarna, als de druk
 *              terug onder H is, na 20 s herstarten, anders alarm "partial obstruction" (draaischuif blijft stil).
 *   FAULT      blower valt uit, druk < SLL, druk > HH (forced stop, blower blijft blazen) of draaischuif draait niet (SAL)
 *   RESET      alleen als de oorzaak weg is
 *   Drukalarmen pas 30 s na de start van de blower (FD: "activate pressure alarms 30 s after blower start").
 * Tijdens RUNNING kan `hold()` de draaischuif tijdelijk stilzetten (bv. LSL in de trechter, silo vol); de blower blijft lopen.
 * De apparaten worden in CAS gestuurd (casCommand); zet de operator er één in AUTO/MAN, dan neemt hij het over.
 */
import type { DiscreteDevice } from '../model/control/discrete';

export type LineState = 'STOPPED' | 'STARTING' | 'RUNNING' | 'STOPPING' | 'FAULT';

export interface ConveyLineCfg {
  name: string;
  /** transportdruk [mbarg], alarmgrenzen */
  pressure: () => number;
  pAL: number;
  pSLL: number;
  /** H: gedeeltelijke verstopping, HH: forced stop */
  pAH: number;
  pAHH: number;
  /** draaischuif draait werkelijk (toerentalwachter SS) */
  turning: () => boolean;
  /** reden om de draaischuif even stil te houden (null = mag lopen) */
  hold?: () => string | null;
  /** extra startvoorwaarde (bv. ARE: ID-fan draait) */
  startBlock?: () => string | null;
  purge?: number;
  startTimeout?: number;
}

export class ConveyLine {
  state: LineState = 'STOPPED';
  fault: string | null = null;
  holdText: string | null = null;
  private t = 0;
  private tSLL = 0;
  private tSAL = 0;
  private tBlower = 0;
  /** verstoppingsafhandeling: 0 normaal, 1 draaischuif 60 s stil, 2 wacht 20 s op herstart, 3 alarm */
  obstruction: 0 | 1 | 2 | 3 = 0;
  private tObs = 0;

  constructor(readonly cfg: ConveyLineCfg, readonly blower: DiscreteDevice, readonly feeder: DiscreteDevice) {}

  private run(d: DiscreteDevice): boolean { return d.position > 0.9 && !d.blockOn; }
  private cmd(d: DiscreteDevice, v: 0 | 1): void { if (d.target === 'CAS' && d.casSp !== v) d.casSp = v; }

  get status(): string {
    if (this.state === 'FAULT') return `FAULT – ${this.fault ?? ''}`;
    if (this.state === 'RUNNING' && this.obstruction === 3) return 'RUNNING – partial obstruction ALARM (pressure > H)';
    if (this.state === 'RUNNING' && this.obstruction) return `RUNNING – partial obstruction: rotary valve stopped (${this.obstruction === 1 ? '60 s' : 'restart in 20 s'})`;
    if (this.state === 'RUNNING' && this.holdText) return `RUNNING – feeder held: ${this.holdText}`;
    return this.state;
  }

  start(): { ok: boolean; reason?: string } {
    if (this.state === 'FAULT') return { ok: false, reason: `${this.cfg.name}: line fault – press RESET first` };
    if (this.state === 'RUNNING' || this.state === 'STARTING') return { ok: true };
    const sb = this.cfg.startBlock?.();
    if (sb) return { ok: false, reason: `${this.cfg.name}: start condition not ok – ${sb}` };
    this.blower.casCommand(1);
    this.feeder.casCommand(0);
    this.state = 'STARTING'; this.t = 0;
    return { ok: true };
  }
  stop(): void {
    if (this.state === 'STOPPED' || this.state === 'FAULT') return;
    this.feeder.casCommand(0);
    this.state = 'STOPPING'; this.t = 0;
  }
  forceStop(): void {
    this.feeder.casCommand(0); this.blower.casCommand(0);
    if (this.state !== 'FAULT') this.state = 'STOPPED';
  }
  reset(): { ok: boolean; reason?: string } {
    if (this.state !== 'FAULT') return { ok: true };
    if (this.feeder.blockOn || this.blower.blockOn) return { ok: false, reason: `${this.cfg.name}: motor still failed` };
    if (this.run(this.blower) && this.cfg.pressure() > this.cfg.pAH) return { ok: false, reason: `${this.cfg.name}: line still blocked (pressure > H)` };
    this.blower.casCommand(0); this.feeder.casCommand(0);
    this.state = 'STOPPED'; this.fault = null;
    return { ok: true };
  }
  /** begintoestand (warme plant): direct in bedrijf */
  setRunning(): void {
    this.blower.casCommand(1); this.feeder.casCommand(1);
    this.blower.position = 1; this.feeder.position = 1;
    this.blower.sp = 1; this.feeder.sp = 1;
    this.state = 'RUNNING'; this.fault = null; this.t = 0;
  }
  setStopped(): void {
    this.blower.casCommand(0); this.feeder.casCommand(0);
    this.blower.position = 0; this.feeder.position = 0; this.blower.sp = 0; this.feeder.sp = 0;
    this.state = 'STOPPED'; this.fault = null;
  }

  /** drukalarmen actief (30 s na de start van de blower) */
  get pressureAlarmsActive(): boolean { return this.tBlower >= 30; }
  get obstructionAlarm(): boolean { return this.obstruction === 3; }

  private trip(text: string, keepBlower = false): void {
    this.fault = text; this.state = 'FAULT'; this.obstruction = 0;
    this.feeder.casCommand(0);
    if (!keepBlower) this.blower.casCommand(0);
  }

  step(dt: number): void {
    const c = this.cfg, p = c.pressure();
    this.t += dt;
    this.tBlower = this.run(this.blower) ? this.tBlower + dt : 0;
    switch (this.state) {
      case 'STARTING':
        this.cmd(this.blower, 1); this.cmd(this.feeder, 0);
        if (this.run(this.blower) && p > c.pAL && this.t > 5) { this.state = 'RUNNING'; this.t = 0; }
        else if (this.t > (c.startTimeout ?? 40)) this.trip(this.run(this.blower) ? 'no conveying pressure (PIAS AL)' : 'blower did not start');
        break;
      case 'RUNNING': {
        this.holdText = c.hold?.() ?? null;
        // gedeeltelijke verstopping
        this.tObs += dt;
        if (this.obstruction === 0 && p > c.pAH) { this.obstruction = 1; this.tObs = 0; }
        else if (this.obstruction === 1 && this.tObs >= 60) { this.obstruction = p > c.pAH ? 3 : 2; this.tObs = 0; }
        else if (this.obstruction === 2 && this.tObs >= 20) { this.obstruction = 0; this.tObs = 0; }
        else if (this.obstruction === 3 && p <= c.pAH) { this.obstruction = 2; this.tObs = 0; }
        this.cmd(this.blower, 1);
        this.cmd(this.feeder, this.holdText || this.obstruction ? 0 : 1);
        if (!this.run(this.blower)) { this.trip('blower stopped'); break; }
        this.tSLL = this.pressureAlarmsActive && p < c.pSLL ? this.tSLL + dt : 0;
        this.tSAL = this.feeder.sp === 1 && this.feeder.position > 0.9 && !c.turning() ? this.tSAL + dt : 0;
        if (this.tSLL > 5) this.trip('conveying pressure low-low (PIAS SLL)');
        else if (p > c.pAHH) this.trip('conveying pressure HH – forced stop', true);
        else if (this.tSAL > 10) this.trip('rotary valve not turning (SAL)');
        break;
      }
      case 'STOPPING':
        this.cmd(this.feeder, 0);
        if (this.t > (c.purge ?? 300)) { this.cmd(this.blower, 0); this.state = 'STOPPED'; }
        break;
      default:
        this.holdText = null; this.tSLL = 0; this.tSAL = 0; this.obstruction = 0;
    }
  }
}
