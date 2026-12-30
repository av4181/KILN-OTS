import type { Priority } from '../model/control/types';

/** één toon van een patroon: start [s] binnen het patroon, frequentie [Hz], duur [s], relatieve sterkte */
interface Note { t: number; f: number; d: number; v?: number }
interface Pattern { notes: Note[]; period: number; voice: 'bell' | 'pulse' }

/**
 * Akoestische alarmhoorn via Web Audio, met een eigen klank per prioriteit (zoals moderne controlekamers: herkenbaar
 * zonder schel te zijn):
 * - CRITICAL: snelle dalende drieklank met een synth-puls en echo, elke 1,6 s — dringend;
 * - WARNING: tweetonige bel (ding-dong), elke 3 s;
 * - ADVISORY: één zachte ping, elke 8 s.
 * Klankopbouw: per toon enkele sinus-partialen met exponentieel uitsterven (bel) of een gefilterde zaagtand met snelle
 * aanzet (puls), door een korte feedback-delay (ruimte) en een compressor (geen pieken).
 */
const PATTERNS: Record<Exclude<Priority, 'LOG'>, Pattern> = {
  CRITICAL: { voice: 'pulse', period: 1.6, notes: [{ t: 0, f: 1318.5, d: 0.14 }, { t: 0.15, f: 1046.5, d: 0.14 }, { t: 0.3, f: 784, d: 0.26 }, { t: 0.62, f: 1318.5, d: 0.14 }, { t: 0.77, f: 1046.5, d: 0.14 }, { t: 0.92, f: 784, d: 0.26 }] },
  WARNING: { voice: 'bell', period: 3, notes: [{ t: 0, f: 987.8, d: 1.1 }, { t: 0.32, f: 784, d: 1.4, v: 0.9 }] },
  ADVISORY: { voice: 'bell', period: 8, notes: [{ t: 0, f: 1568, d: 1.2, v: 0.6 }] },
};

export class Horn {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private timer: number | null = null;
  private next = 0;
  private playing: Priority | null = null;
  priority: Priority | null = null;
  sounding = false;
  volume = 0.5;

  /** Moet na een user gesture aangeroepen worden (browser autoplay policy). */
  unlock(): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.out = this.buildChain(this.ctx);
      }
      void this.ctx.resume();
    } catch {
      /* geen audio beschikbaar */
    }
    if (this.timer === null) this.timer = window.setInterval(() => this.tick(), 100);
  }

  set(sounding: boolean, priority: Priority | null): void {
    this.sounding = sounding;
    this.priority = priority;
  }

  /** speel het patroon van een prioriteit één keer (test in het Tools-menu) */
  preview(priority: Exclude<Priority, 'LOG'>): void {
    this.unlock();
    if (this.ctx) this.play(PATTERNS[priority], this.ctx.currentTime + 0.05);
  }

  /** master: compressor ← (droog + feedback-delay met lowpass) */
  private buildChain(ctx: AudioContext): AudioNode {
    const master = ctx.createGain();
    master.gain.value = 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.17;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 2600;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    master.connect(comp);
    master.connect(delay);
    delay.connect(damp).connect(fb).connect(delay);
    damp.connect(wet).connect(comp);
    comp.connect(ctx.destination);
    return master;
  }

  private tone(n: Note, at: number, voice: Pattern['voice']): void {
    const ctx = this.ctx, out = this.out;
    if (!ctx || !out) return;
    const peak = 0.16 * this.volume * (n.v ?? 1);
    const g = ctx.createGain();
    g.connect(out);
    if (voice === 'bell') {
      // bel: grondtoon + inharmonische boventonen die sneller uitsterven
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, at + n.d);
      for (const [mul, amp, dec] of [[1, 1, 1], [2.76, 0.35, 0.45], [5.4, 0.15, 0.25]] as const) {
        const o = ctx.createOscillator();
        const pg = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = n.f * mul;
        pg.gain.setValueAtTime(amp, at);
        pg.gain.exponentialRampToValueAtTime(0.0001, at + n.d * dec);
        o.connect(pg).connect(g);
        o.start(at);
        o.stop(at + n.d + 0.05);
      }
    } else {
      // puls: twee licht ontstemde zaagtanden door een lowpass die opengaat en sluit, plus een sub-octaaf
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(peak * 0.8, at + 0.008);
      g.gain.setTargetAtTime(0, at + n.d * 0.6, n.d * 0.25);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 6;
      lp.frequency.setValueAtTime(n.f * 1.2, at);
      lp.frequency.exponentialRampToValueAtTime(n.f * 5, at + 0.03);
      lp.frequency.exponentialRampToValueAtTime(n.f * 1.5, at + n.d);
      lp.connect(g);
      for (const [type, mul, det] of [['sawtooth', 1, -6], ['sawtooth', 1, 6], ['triangle', 0.5, 0]] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = n.f * mul;
        o.detune.value = det;
        o.connect(lp);
        o.start(at);
        o.stop(at + n.d * 1.6 + 0.05);
      }
    }
  }

  private play(p: Pattern, at: number): void {
    for (const n of p.notes) this.tone(n, at + n.t, p.voice);
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const pr = this.sounding && this.priority && this.priority !== 'LOG' ? this.priority : null;
    if (!pr) { this.playing = null; return; }
    // nieuwe of hogere prioriteit: meteen; anders volgens de periode van het patroon
    if (pr !== this.playing) { this.playing = pr; this.next = ctx.currentTime; }
    if (ctx.currentTime >= this.next - 0.15) {
      const p = PATTERNS[pr];
      const at = Math.max(this.next, ctx.currentTime + 0.02);
      this.play(p, at);
      this.next = at + p.period;
    }
  }
}
