/**
 * Kiln-aandrijving: 2 motoren met VSD (master/slave, 145M004.1/.2), rotatiedetectie (SS-2210/2211),
 * scheefloopdetectie (GS-2208/2209, axiale beweging tegen de drukrollen) en afdichtingskoelventilator 145M008
 * (die zit in het gasnetwerk). Process Description §3.1:
 *  - met één motor kan de kiln verder draaien op lage snelheid, maar niet opnieuw starten vanuit stilstand
 *  - snelheidsprofielen (SP1 hoog, SP2 laag, SP3 minimum) en ramps (SP4/SP5) zitten in de DCS; hier: VSD-ramp
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { clamp } from '../core/units';

export class KilnDrive implements Malfunctional {
  readonly tag = 'KILN.DRIVE';
  run: [boolean, boolean] = [false, false];
  speedRef = 0; // 0..1 van rpmMax
  running: [boolean, boolean] = [false, false];
  trip: [boolean, boolean] = [false, false];
  rpm = 0;
  /** axiale positie −1 … 1 (drukrollen bij ±1) */
  axial = 0;
  misalign = 0; // malfunctie: axiale drift (−1 … 1)
  detectFail: [boolean, boolean] = [false, false];
  load = 0; // % koppel
  private tRun: [number, number] = [0, 0];
  constructor(readonly rpmMax = 1.0, readonly rampTime = 60) {}

  /** @param torqueRel relatief belastingskoppel uit de kiln (1 = nominaal) */
  step(dt: number, torqueRel: number): void {
    for (const k of [0, 1] as const) {
      const on = this.run[k] && !this.trip[k];
      this.tRun[k] = on ? this.tRun[k] + dt : 0;
      this.running[k] = on && this.tRun[k] > 2;
    }
    const n = +this.running[0] + +this.running[1];
    // beschikbaar koppel: 1 motor = 70 % van het nominale breekkoppel; loskomen uit stilstand vraagt 1,3 × nominaal
    const avail = n * 0.7;
    // loskomen uit stilstand vraagt het breekkoppel van de trommel zelf (≥ 1 × nominaal), ook bij een lege kiln
    const need = this.rpm < 0.02 ? 1.3 * Math.max(0.75, torqueRel) : torqueRel;
    let target = n > 0 && avail >= need ? clamp(this.speedRef, 0, 1) * this.rpmMax : 0;
    if (n === 1 && avail < need && this.rpm > 0.02) target = Math.min(this.rpm, 0.5 * this.rpmMax); // zakt terug
    if (n === 1) target = Math.min(target, 0.6 * this.rpmMax);
    const step = (this.rpmMax * dt) / this.rampTime;
    this.rpm += clamp(target - this.rpm, n === 0 ? -step * 6 : -step, step);
    if (this.rpm < 1e-4) this.rpm = 0;
    this.load = n > 0 ? (100 * torqueRel * (0.4 + 0.6 * (this.rpm / this.rpmMax))) / n : 0;
    // axiale beweging (alleen bij draaien)
    const dir = this.misalign !== 0 ? this.misalign : -this.axial * 0.5;
    this.axial = clamp(this.axial + (this.rpm > 0.02 ? (dir * dt) / 600 : 0), -1, 1);
  }
  get rotation(): [boolean, boolean] {
    const r = this.rpm > 0.05;
    return [r && !this.detectFail[0], r && !this.detectFail[1]];
  }
  /** scheefloop: kiln loopt tegen de bovenste (GS-2208) of onderste (GS-2209) drukrol */
  get misalignUpper(): boolean {
    return this.axial >= 0.98;
  }
  get misalignLower(): boolean {
    return this.axial <= -0.98;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'trip1', label: 'Motor 1 trip', min: 0, max: 1, default: 0 },
      { id: 'trip2', label: 'Motor 2 trip', min: 0, max: 1, default: 0 },
      { id: 'misalign', label: 'Scheefloop (axiale drift)', min: -1, max: 1, default: 0 },
      { id: 'det1', label: 'Rotatiedetectie 1 defect', min: 0, max: 1, default: 0 },
      { id: 'det2', label: 'Rotatiedetectie 2 defect', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    const b = v >= 0.5;
    if (id === 'trip1') this.trip[0] = b;
    else if (id === 'trip2') this.trip[1] = b;
    else if (id === 'misalign') this.misalign = clamp(v, -1, 1);
    else if (id === 'det1') this.detectFail[0] = b;
    else if (id === 'det2') this.detectFail[1] = b;
  }
  getMalfunction(id: string): number {
    return id === 'trip1' ? +this.trip[0] : id === 'trip2' ? +this.trip[1] : id === 'misalign' ? this.misalign : id === 'det1' ? +this.detectFail[0] : id === 'det2' ? +this.detectFail[1] : 0;
  }
}
