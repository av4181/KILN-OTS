/**
 * Herkennen van een stationaire toestand, naar K-Spice SteadyStateIdentifier.
 *
 * Een set signalen wordt bemonsterd; de toestand is stationair als elk signaal over het venster minder dan zijn
 * tolerantie varieert. Bruikbaar om pas een startconditie op te slaan als de installatie rustig draait, om een
 * model automatisch te valideren tegen historiek, en in scenario's ("wacht tot de ketel stabiel is").
 */
export interface SteadySignal {
  name: string;
  get(): number;
  /** toegestane variatie (max − min) over het venster, in de eenheid van het signaal */
  tolerance: number;
}

export class SteadyStateIdentifier {
  /** stationair volgens het laatste volle venster */
  steady = false;
  /** max − min per signaal over het venster */
  readonly range: number[];
  private readonly samples: number[][];
  private acc = 0;

  constructor(
    readonly signals: SteadySignal[],
    /** venster [s] */
    readonly window = 300,
    /** bemonsteringsinterval [s] */
    readonly interval = 5,
  ) {
    this.samples = signals.map(() => []);
    this.range = signals.map(() => NaN);
  }

  /** aantal monsters in een vol venster */
  get size(): number {
    return Math.max(2, Math.round(this.window / this.interval) + 1);
  }

  tick(dt: number): void {
    this.acc += dt;
    if (this.acc < this.interval - 1e-9) return;
    this.acc -= this.interval;
    const n = this.size;
    let ok = true;
    this.signals.forEach((s, i) => {
      const buf = this.samples[i];
      buf.push(s.get());
      if (buf.length > n) buf.shift();
      let lo = Infinity, hi = -Infinity;
      for (const v of buf) { if (v < lo) lo = v; if (v > hi) hi = v; }
      this.range[i] = hi - lo;
      if (buf.length < n || !Number.isFinite(this.range[i]) || this.range[i] > s.tolerance) ok = false;
    });
    this.steady = ok;
  }

  /** signalen die het stationair zijn tegenhouden */
  blocking(): string[] {
    return this.signals.filter((s, i) => !(this.range[i] <= s.tolerance)).map((s) => s.name);
  }

  reset(): void {
    this.samples.forEach((b) => (b.length = 0));
    this.range.fill(NaN);
    this.steady = false;
    this.acc = 0;
  }
}
