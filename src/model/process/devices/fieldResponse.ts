/**
 * Terugkoppeling van hulpsystemen die niet fysisch gemodelleerd zijn, naar K-Spice BinaryFeedback, AnalogFeedback,
 * AnalogResponse en ResponseEmulator.
 *
 * Voorbeelden in een verbrandingsinstallatie: smeeroliepomp van de ID-fan, koelwaterpomp van de ovenkop,
 * instrumentenluchtcompressor, rolpoortaandrijving, hydrauliekunit van een schuif. De DCS geeft een commando; het
 * blok geeft de terugmelding "in bedrijf" na een looptijd en eventueel een analoge waarde (druk, stroom, stand) met
 * een eerste-orde verloop. Zo kan een nieuwe klant volledig bediend worden zonder elk hulpsysteem te modelleren.
 *
 * Standaardstoringen: start niet, trip (vergrendeld tot het commando wegvalt), terugmelding weg (draait wel, DCS ziet
 * het niet), afwijking van de analoge waarde, trage reactie.
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

export interface FieldResponseCfg {
  tag: string;
  description?: string;
  /** commandotag: binair (aan ≥ 0,5) of, met `proportional`, 0–100 % */
  command: string;
  /** looptijd tot de terugmelding "in bedrijf" [s] */
  startDelay?: number;
  /** uitlooptijd tot "gestopt" [s] */
  stopDelay?: number;
  /** analoge waarde in bedrijf en bij stilstand (bv. smeeroliedruk 2,5 en 0 bar) */
  on?: number;
  off?: number;
  /** tijdconstante van de analoge waarde [s] */
  tau?: number;
  unit?: string;
  /** analoge waarde evenredig met het commando (0–100 % → off…on), bv. een stand */
  proportional?: boolean;
  /** uitgangen naar tags schrijven */
  writes?: { from: 'running' | 'feedback' | 'value'; to: string }[];
}

export class FieldResponse implements Malfunctional {
  readonly tag: string;
  readonly description: string;
  /** werkelijk in bedrijf */
  running = false;
  /** wat de DCS ziet als terugmelding */
  feedback = false;
  /** analoge waarde */
  value: number;
  /** looptijd sinds het laatste commandowissel [s] */
  t = 0;
  /** trip vergrendeld tot het commando wegvalt */
  tripped = false;
  // storingen
  failToStart = false;
  trip = false;
  feedbackLost = false;
  valueBias = 0;
  slow = 1;
  private commanded = false;

  constructor(readonly cfg: FieldResponseCfg) {
    this.tag = cfg.tag;
    this.description = cfg.description ?? cfg.tag;
    this.value = cfg.off ?? 0;
  }

  step(cmd: number, dt: number): void {
    const c = this.cfg;
    const want = c.proportional ? cmd > 0.5 : cmd >= 0.5;
    if (want !== this.commanded) { this.commanded = want; this.t = 0; }
    if (!want) this.tripped = false;
    if (this.trip && this.running) this.tripped = true;
    this.t += dt;
    if (want && !this.tripped && !this.failToStart) {
      if (!this.running && this.t >= (c.startDelay ?? 5) * this.slow - 1e-9) this.running = true;
    } else if (this.tripped) {
      this.running = false;
    } else if (this.running && (!want || this.failToStart) && this.t >= (c.stopDelay ?? 3) * this.slow - 1e-9) {
      this.running = false;
    }
    this.feedback = this.running && !this.feedbackLost;
    const on = c.on ?? 1, off = c.off ?? 0;
    const target = c.proportional
      ? (this.running ? off + ((on - off) * Math.min(100, Math.max(0, cmd))) / 100 : off)
      : this.running ? on : off;
    const tau = (c.tau ?? 2) * this.slow;
    this.value += (target - this.value) * (tau > 0 ? Math.min(1, dt / tau) : 1);
  }

  /** gemeten analoge waarde (met afwijking) */
  get measured(): number {
    return this.value + this.valueBias;
  }

  malfunctions(): MalfunctionDef[] {
    const span = Math.abs((this.cfg.on ?? 1) - (this.cfg.off ?? 0)) || 1;
    return [
      { id: 'failToStart', label: 'Start niet', min: 0, max: 1, default: 0 },
      { id: 'trip', label: 'Trip (vergrendeld tot het commando wegvalt)', min: 0, max: 1, default: 0 },
      { id: 'feedbackLost', label: 'Terugmelding weg', min: 0, max: 1, default: 0 },
      { id: 'valueBias', label: 'Afwijking analoge waarde', min: -span, max: span, default: 0, unit: this.cfg.unit },
      { id: 'slow', label: 'Trage reactie (tijden ×)', min: 1, max: 10, default: 1 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    switch (id) {
      case 'failToStart': this.failToStart = v >= 0.5; break;
      case 'trip': this.trip = v >= 0.5; break;
      case 'feedbackLost': this.feedbackLost = v >= 0.5; break;
      case 'valueBias': this.valueBias = v; break;
      case 'slow': this.slow = Math.max(1, v); break;
    }
  }
  getMalfunction(id: string): number {
    switch (id) {
      case 'failToStart': return +this.failToStart;
      case 'trip': return +this.trip;
      case 'feedbackLost': return +this.feedbackLost;
      case 'valueBias': return this.valueBias;
      case 'slow': return this.slow;
      default: return 0;
    }
  }
}
