/**
 * Veldinstrumenten. Het procesmodel kent de "echte" waarde; de transmitter levert wat de DCS ziet:
 * eerste-orde vertraging (thermokoppel in thermowell, analysator), ruis, en instructeur-malfuncties
 * (bias, drift, bevriezen, faal laag/hoog = buiten 4-20 mA → slecht signaal voor de 2oo3-logica).
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

let seed = 12345;
/** deterministische ruis (reproduceerbare tests) */
export function rnd(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296 - 0.5;
}
export function resetNoise(s = 12345): void {
  seed = s;
}

export type FailMode = 0 | 1 | 2 | 3; // 0 = ok, 1 = bevroren, 2 = faal laag (<4 mA), 3 = faal hoog (>20 mA)

export class Transmitter implements Malfunctional {
  /** gefilterde (gemeten) waarde vóór malfuncties */
  private y: number;
  private frozen = 0;
  bias = 0;
  /** vaste kalibratie-offset (geen malfunctie) */
  offset = 0;
  driftRate = 0; // eenheid/min
  private drift = 0;
  fail: FailMode = 0;
  noiseMult = 1;
  constructor(
    readonly tag: string,
    readonly desc: string,
    readonly unit: string,
    readonly lo: number,
    readonly hi: number,
    public tau = 2,
    public noise = 0,
    init = lo,
  ) {
    this.y = init;
  }
  update(trueValue: number, dt: number): void {
    const a = this.tau > 0 ? Math.min(1, dt / this.tau) : 1;
    this.y += a * (trueValue - this.y);
    this.drift += (this.driftRate * dt) / 60;
  }
  /** zet de gefilterde toestand direct (initialisatie) */
  reset(v: number): void {
    this.y = v;
  }
  get value(): number {
    if (this.fail === 2) return this.lo - 0.025 * (this.hi - this.lo);
    if (this.fail === 3) return this.hi + 0.025 * (this.hi - this.lo);
    if (this.fail === 1) return this.frozen;
    const v = this.y + this.offset + this.bias + this.drift + this.noise * this.noiseMult * rnd() * 2;
    return Math.min(this.hi + 0.02 * (this.hi - this.lo), Math.max(this.lo - 0.02 * (this.hi - this.lo), v));
  }
  /** signaal buiten het geldige 4-20 mA-bereik */
  get bad(): boolean {
    return this.fail === 2 || this.fail === 3;
  }
  malfunctions(): MalfunctionDef[] {
    const span = this.hi - this.lo;
    return [
      { id: 'bias', label: 'Bias', min: -span / 2, max: span / 2, default: 0, unit: this.unit },
      { id: 'drift', label: 'Drift', min: -span / 20, max: span / 20, default: 0, unit: `${this.unit}/min` },
      { id: 'fail', label: 'Faalmode (0 ok, 1 bevroren, 2 laag, 3 hoog)', min: 0, max: 3, default: 0 },
      { id: 'noise', label: 'Ruisvermenigvuldiger', min: 0, max: 20, default: 1 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'bias') this.bias = v;
    else if (id === 'drift') {
      this.driftRate = v;
      if (v === 0) this.drift = 0;
    } else if (id === 'fail') {
      const f = Math.round(Math.min(3, Math.max(0, v))) as FailMode;
      if (f === 1 && this.fail !== 1) this.frozen = this.value;
      this.fail = f;
    } else if (id === 'noise') this.noiseMult = v;
  }
  getMalfunction(id: string): number {
    return id === 'bias' ? this.bias : id === 'drift' ? this.driftRate : id === 'fail' ? this.fail : id === 'noise' ? this.noiseMult : 0;
  }
}

/** Digitale schakelaar / detectie met instructeur-override (0 = normaal, 1 = vast uit, 2 = vast aan). */
export class Switch implements Malfunctional {
  private raw = false;
  override = 0;
  constructor(readonly tag: string, readonly desc: string) {}
  set(v: boolean): void {
    this.raw = v;
  }
  get value(): boolean {
    return this.override === 1 ? false : this.override === 2 ? true : this.raw;
  }
  malfunctions(): MalfunctionDef[] {
    return [{ id: 'stuck', label: 'Vast (0 normaal, 1 uit, 2 aan)', min: 0, max: 2, default: 0 }];
  }
  setMalfunction(_id: string, v: number): void {
    this.override = Math.round(v);
  }
  getMalfunction(): number {
    return this.override;
  }
}

/** Drie transmitters op dezelfde procesgrootheid (2oo3 in de SIS/DCS); kleine onderlinge offsets zoals in het veld. */
export function trio(tags: [string, string, string], desc: string, unit: string, lo: number, hi: number, tau: number, noise: number, init: number, offsets: [number, number, number] = [0, 0, 0]): Transmitter[] {
  return tags.map((t, k) => {
    const tx = new Transmitter(t, `${desc} (${k + 1}/3)`, unit, lo, hi, tau * (1 + 0.1 * k), noise, init);
    tx.offset = offsets[k];
    return tx;
  });
}
