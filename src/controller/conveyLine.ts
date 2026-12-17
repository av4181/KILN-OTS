/**
 * Sequentie van een pneumatische transportlijn (blower + draaischuif), zoals de "Lime distribution"-panelen in de
 * referentie-DCS: START / STOP / FORCE STOP, lijnfout en RESET.
 *
 *   START      blower aan → wacht op transportdruk (> AL) → draaischuif aan → RUNNING
 *   STOP       draaischuif uit → leegblazen (purge) → blower uit → STOPPED
 *   FORCE STOP alles meteen uit (leiding kan vol blijven staan)
 *   FAULT      blower valt uit, druk < SLL, druk > AH te lang (verstopping) of draaischuif draait niet (SAL):
 *              draaischuif meteen uit; bij een verstopping blijft de blower blazen om de prop los te krijgen
 *   RESET      alleen als de oorzaak weg is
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
  pAH: number;
  /** draaischuif draait werkelijk (toerentalwachter SS) */
  turning: () => boolean;
  /** reden om de draaischuif even stil te houden (null = mag lopen) */
  hold?: () => string | null;
  purge?: number;
  startTimeout?: number;
}

export class ConveyLine {
  state: LineState = 'STOPPED';
  fault: string | null = null;
  holdText: string | null = null;
  private t = 0;
  private tAH = 0;
  private tSLL = 0;
  private tSAL = 0;

  constructor(readonly cfg: ConveyLineCfg, readonly blower: DiscreteDevice, readonly feeder: DiscreteDevice) {}

  private run(d: DiscreteDevice): boolean { return d.position > 0.9 && !d.blockOn; }
  private cmd(d: DiscreteDevice, v: 0 | 1): void { if (d.target === 'CAS' && d.casSp !== v) d.casSp = v; }

  get status(): string {
    if (this.state === 'FAULT') return `FAULT – ${this.fault ?? ''}`;
    if (this.state === 'RUNNING' && this.holdText) return `RUNNING – feeder held: ${this.holdText}`;
    return this.state;
  }

  start(): { ok: boolean; reason?: string } {
    if (this.state === 'FAULT') return { ok: false, reason: `${this.cfg.name}: line fault – press RESET first` };
    if (this.state === 'RUNNING' || this.state === 'STARTING') return { ok: true };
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
    if (this.run(this.blower) && this.cfg.pressure() > this.cfg.pAH) return { ok: false, reason: `${this.cfg.name}: line still blocked (pressure > AH)` };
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

  private trip(text: string, keepBlower = false): void {
    this.fault = text; this.state = 'FAULT';
    this.feeder.casCommand(0);
    if (!keepBlower) this.blower.casCommand(0);
  }

  step(dt: number): void {
    const c = this.cfg, p = c.pressure();
    this.t += dt;
    switch (this.state) {
      case 'STARTING':
        this.cmd(this.blower, 1); this.cmd(this.feeder, 0);
        if (this.run(this.blower) && p > c.pAL && this.t > 5) { this.state = 'RUNNING'; this.t = 0; }
        else if (this.t > (c.startTimeout ?? 40)) this.trip(this.run(this.blower) ? 'no conveying pressure (PIAS AL)' : 'blower did not start');
        break;
      case 'RUNNING': {
        this.holdText = c.hold?.() ?? null;
        this.cmd(this.blower, 1);
        this.cmd(this.feeder, this.holdText ? 0 : 1);
        if (!this.run(this.blower)) { this.trip('blower stopped'); break; }
        this.tSLL = p < c.pSLL ? this.tSLL + dt : 0;
        this.tAH = p > c.pAH ? this.tAH + dt : 0;
        this.tSAL = this.feeder.sp === 1 && this.feeder.position > 0.9 && !c.turning() ? this.tSAL + dt : 0;
        if (this.tSLL > 5) this.trip('conveying pressure low-low (PIAS SLL)');
        else if (this.tAH > 20) this.trip('line blockage (PIAS AH)', true);
        else if (this.tSAL > 10) this.trip('rotary valve not turning (SAL)');
        break;
      }
      case 'STOPPING':
        this.cmd(this.feeder, 0);
        if (this.t > (c.purge ?? 30)) { this.cmd(this.blower, 0); this.state = 'STOPPED'; }
        break;
      default:
        this.holdText = null; this.tAH = 0; this.tSLL = 0; this.tSAL = 0;
    }
  }
}
