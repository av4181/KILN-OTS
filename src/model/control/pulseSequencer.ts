/**
 * Reinigingssequencer van een pulse-jet-doekenfilter (leveranciers-PLC): bij ΔP > start (of op timer) loopt een
 * cyclus over alle rijen van alle compartimenten in dienst, één puls per `spacing` seconden; de cyclus stopt
 * wanneer ΔP < stop (of na één volledige ronde in timermodus). Offline compartimenten worden overgeslagen;
 * offline reinigen (compartiment dicht tijdens de puls) zit niet in deze eenvoudige versie.
 *
 * Generiek: kent het filter alleen via callbacks (pulse(c, r), ΔP, compartiment in dienst).
 */
export type CleaningMode = 'dp' | 'timer' | 'off';

export interface PulseSequencerCfg {
  compartments: number;
  rows: number;
  /** ΔP start en stop [Pa] */
  dpStart: number;
  dpStop: number;
  /** tijd tussen twee pulsen [s] en timerinterval tussen cycli [s] */
  spacing: number;
  interval: number;
}

export class PulseSequencer {
  mode: CleaningMode = 'dp';
  running = false;
  /** volgende rij in de ronde (compartiment-major) */
  private idx = 0;
  private tNext = 0;
  private tTimer = 0;
  private pulsedInCycle = 0;
  pulses = 0;

  constructor(
    readonly cfg: PulseSequencerCfg,
    private pulse: (c: number, r: number) => void,
    private dp: () => number,
    private inService: (c: number) => boolean,
  ) {}

  step(dt: number): void {
    const c = this.cfg;
    const total = c.compartments * c.rows;
    if (this.mode === 'off') { this.running = false; return; }
    this.tTimer += dt;
    if (!this.running) {
      const start = this.mode === 'dp' ? this.dp() > c.dpStart : this.tTimer >= c.interval;
      if (start) { this.running = true; this.pulsedInCycle = 0; this.tNext = 0; this.tTimer = 0; }
    }
    if (!this.running) return;
    this.tNext -= dt;
    while (this.tNext <= 0 && this.running) {
      // volgende rij van een compartiment in dienst
      let tries = 0;
      while (tries < total && !this.inService(Math.floor(this.idx / c.rows))) { this.idx = (this.idx + 1) % total; tries++; }
      if (tries >= total) { this.running = false; return; }
      this.pulse(Math.floor(this.idx / c.rows), this.idx % c.rows);
      this.pulses++;
      this.pulsedInCycle++;
      this.idx = (this.idx + 1) % total;
      this.tNext += c.spacing;
      const done = this.mode === 'dp' ? this.dp() < c.dpStop || this.pulsedInCycle >= total : this.pulsedInCycle >= total;
      if (done) this.running = false;
    }
  }
}
