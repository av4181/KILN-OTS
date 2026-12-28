/**
 * Standaardstoringen van een klepaandrijving, naar K-Spice ControlValve / MotorOperatedValve / BlockValve.
 *
 * Elke klep had al: instrumentenlucht weg (naar de fail-positie), vast en inwendig lek. Dit voegt de rest van de
 * standaardset toe, voor alle klepsoorten gelijk:
 *  - vast op een stand (de klep loopt naar die stand en blijft daar, wat het signaal ook doet)
 *  - trage aandrijving (slagtijd × factor), bv. een vervuilde positioner of een te kleine luchttoevoer
 *  - stiction / dode band (%): de klep volgt pas als het signaal meer dan de dode band verschilt, en blijft dan die
 *    dode band achter (backlash), wat in een regelkring tot limit cycling leidt
 *  - positionerafwijking (%): de stand wijkt een vaste waarde af van het signaal
 *
 * Met de standaardwaarden verandert er niets aan het gedrag (zelfde getallen als zonder deze storingen).
 */
import type { MalfunctionDef } from '../gas/network';

export class ActuatorFaults {
  /** vast op deze stand in % (−1 = uit) */
  forcedPos = -1;
  /** slagtijd × deze factor */
  slow = 1;
  /** dode band / stiction in % van de slag */
  deadband = 0;
  /** positionerafwijking in % */
  bias = 0;

  static readonly IDS = ['forcedPos', 'slow', 'deadband', 'bias'] as const;

  defs(): MalfunctionDef[] {
    return [
      { id: 'forcedPos', label: 'Vast op stand (−1 = uit)', min: -1, max: 100, default: -1, unit: '%' },
      { id: 'slow', label: 'Trage aandrijving (slagtijd ×)', min: 1, max: 10, default: 1 },
      { id: 'deadband', label: 'Stiction / dode band', min: 0, max: 10, default: 0, unit: '%' },
      { id: 'bias', label: 'Positionerafwijking', min: -20, max: 20, default: 0, unit: '%' },
    ];
  }
  /** true als de id bij deze set hoort */
  set(id: string, v: number): boolean {
    switch (id) {
      case 'forcedPos': this.forcedPos = v < 0 ? -1 : Math.min(100, v); return true;
      case 'slow': this.slow = Math.max(1, v); return true;
      case 'deadband': this.deadband = Math.max(0, v); return true;
      case 'bias': this.bias = v; return true;
      default: return false;
    }
  }
  get(id: string): number | undefined {
    switch (id) {
      case 'forcedPos': return this.forcedPos;
      case 'slow': return this.slow;
      case 'deadband': return this.deadband;
      case 'bias': return this.bias;
      default: return undefined;
    }
  }

  /**
   * effectieve gewenste stand (0…1) uit de gewenste stand van het signaal en de huidige stand.
   * Zonder storing exact `req`.
   */
  target(req: number, cur: number): number {
    if (this.forcedPos >= 0) return this.forcedPos / 100;
    let r = req;
    if (this.bias !== 0) r = Math.min(1, Math.max(0, r + this.bias / 100));
    if (this.deadband > 0) {
      const db = this.deadband / 100;
      const d = r - cur;
      if (Math.abs(d) <= db) return cur;
      r -= Math.sign(d) * db;
    }
    return r;
  }
}
