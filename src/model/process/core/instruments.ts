/**
 * Veldinstrumenten. Het procesmodel kent de "echte" waarde; de transmitter levert wat de DCS ziet:
 * eerste-orde vertraging (thermokoppel in thermowell, analysator), ruis, en instructeur-malfuncties
 * (bias, drift, bevriezen, faal laag/hoog = buiten 4-20 mA → slecht signaal voor de 2oo3-logica).
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

/** toestand van de meetruisgenerator (gedeeld door alle transmitters; in snapshots via de wortel `noise`) */
export const NOISE = { seed: 12345 };
/** deterministische ruis (reproduceerbare tests) */
export function rnd(): number {
  NOISE.seed = (NOISE.seed * 1664525 + 1013904223) >>> 0;
  return NOISE.seed / 4294967296 - 0.5;
}
export function resetNoise(s = 12345): void {
  NOISE.seed = s;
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
  /** K-Spice FieldTransmitter / SignalManipulator: spanfout in % (versterkingsfout t.o.v. het bereikbegin) */
  span = 0;
  /** dode band in % van het bereik: de meting volgt pas als de verandering groter is (vastzittende membraan) */
  deadband = 0;
  /** transportvertraging in s (bemonsteringsleiding van een analysator, verstopte impulsleiding) */
  delay = 0;
  /** waarde na vertraging en dode band (zonder deze storingen gelijk aan de gefilterde waarde) */
  private yOut: number;
  /** vertragingsbuffer: [tijd, waarde] */
  private buf: number[] = [];
  private tBuf = 0;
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
    this.yOut = init;
  }
  update(trueValue: number, dt: number): void {
    const a = this.tau > 0 ? Math.min(1, dt / this.tau) : 1;
    this.y += a * (trueValue - this.y);
    this.drift += (this.driftRate * dt) / 60;
    if (this.delay <= 0 && this.deadband <= 0) {
      this.yOut = this.y;
      this.buf.length = 0;
      return;
    }
    let yd = this.y;
    if (this.delay > 0) {
      this.tBuf += dt;
      this.buf.push(this.tBuf, this.y);
      // oudste monster ouder dan de vertraging → dat is de uitgang
      while (this.buf.length > 2 && this.buf[2] <= this.tBuf - this.delay) this.buf.splice(0, 2);
      yd = this.buf[0] <= this.tBuf - this.delay ? this.buf[1] : this.yOut;
    }
    const db = (this.deadband / 100) * (this.hi - this.lo);
    if (db <= 0 || Math.abs(yd - this.yOut) > db) this.yOut = yd;
  }
  /** zet de gefilterde toestand direct (initialisatie) */
  reset(v: number): void {
    this.y = v;
    this.yOut = v;
    this.buf.length = 0;
  }
  get value(): number {
    if (this.fail === 2) return this.lo - 0.025 * (this.hi - this.lo);
    if (this.fail === 3) return this.hi + 0.025 * (this.hi - this.lo);
    if (this.fail === 1) return this.frozen;
    let base = this.yOut;
    if (this.span !== 0) base = this.lo + (base - this.lo) * (1 + this.span / 100);
    const v = base + this.offset + this.bias + this.drift + this.noise * this.noiseMult * rnd() * 2;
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
      { id: 'span', label: 'Spanfout', min: -20, max: 20, default: 0, unit: '%' },
      { id: 'deadband', label: 'Dode band (vastzittend membraan)', min: 0, max: 10, default: 0, unit: '%' },
      { id: 'delay', label: 'Vertraging (verstopte impulsleiding / monsterleiding)', min: 0, max: 300, default: 0, unit: 's' },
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
    else if (id === 'span') this.span = v;
    else if (id === 'deadband') this.deadband = Math.max(0, v);
    else if (id === 'delay') this.delay = Math.max(0, v);
  }
  getMalfunction(id: string): number {
    switch (id) {
      case 'bias': return this.bias;
      case 'drift': return this.driftRate;
      case 'fail': return this.fail;
      case 'noise': return this.noiseMult;
      case 'span': return this.span;
      case 'deadband': return this.deadband;
      case 'delay': return this.delay;
      default: return 0;
    }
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
