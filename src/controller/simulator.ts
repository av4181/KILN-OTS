/**
 * Simulator – de "controller" in de MVC-opbouw: houdt de actieve wereld (procesmodel + regelsysteem) bij en zet de
 * procestijd vooruit. Weet niets van schermen (view) of training; de view vraagt na elke stap gewoon opnieuw te tekenen.
 *
 *   view (klik, timer)  ──►  Simulator.advance(realDt)  ──►  world.plant.tick(dt)  ──►  model/control + model/process
 *
 * Elke 100 ms echte tijd: realDt (max 0,25 s) × snelheid gaat in een accumulator; het model rekent altijd met een
 * vaste stap van 0,25 s (tot 20×, geconvergeerd) of 1 s (50×, snel vooruit). Zo is een sessie herhaalbaar en hangt het
 * procesverloop niet af van de browser of de gekozen snelheid.
 *
 * Pauze = het model bevriezen (D-SPICE Freeze): alleen dan kan een snapshot of startconditie geladen worden.
 */
import { buildKilnWorld, type KilnWorld } from './kilnWorld';
import type { Plant } from '../model/control/plant';

export type PlantState = 'cold' | 'hot';

export class Simulator {
  world: KilnWorld;
  /** simulatiesnelheid (× echte tijd) */
  speed = 1;
  /** nog niet uitgerekende procestijd [s] */
  private acc = 0;
  /** interval in ms tussen twee simulatieslagen */
  readonly frameMs = 100;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(state: PlantState = 'cold') {
    this.world = buildKilnWorld(state);
  }

  /** nieuwe installatie in de gevraagde begintoestand (koud of warm in bedrijf) */
  load(state: PlantState): KilnWorld {
    const p = this.paused;
    this.world = buildKilnWorld(state);
    this.paused = p;
    return this.world;
  }

  /** een wereld die elders opgebouwd is (bv. door een trainingsscenario) actief maken */
  setWorld(w: KilnWorld): void {
    const p = this.paused;
    this.world = w;
    this.paused = p;
  }

  /** model bevroren (pauze) */
  get paused(): boolean {
    return this.world.plant.frozen;
  }
  set paused(v: boolean) {
    this.world.plant.frozen = v;
    this.acc = 0;
  }

  /** vaste stapgrootte voor de huidige snelheid [s procestijd]: 0,25 s is geconvergeerd; 50× is snel vooruit */
  get maxStep(): number {
    return this.speed > 20 ? 1 : 0.25;
  }

  /** procestijd vooruitzetten met `realDt` seconden echte tijd (× snelheid); niets bij pauze */
  advance(realDt: number): void {
    if (this.paused) return;
    this.acc += Math.min(0.25, Math.max(0, realDt)) * this.speed;
    const h = this.maxStep;
    let n = 0;
    while (this.acc >= h - 1e-9 && n < 200) {
      this.world.plant.tick(h);
      this.acc -= h;
      n++;
    }
    // kan de computer niet volgen: de achterstand laten vallen (de simulatie loopt dan trager dan gevraagd)
    if (n >= 200) this.acc = 0;
  }

  /** snapshot nemen (ringbuffer) */
  snapshot(name?: string): ReturnType<Plant['snapshots']['take']> {
    return this.world.plant.snapshots.take(name);
  }
  /** snapshot of startconditie laden: bevriest het model eerst (zoals D-SPICE) */
  loadSnapshot(id: number): ReturnType<Plant['snapshots']['load']> {
    this.paused = true;
    return this.world.plant.snapshots.load(id);
  }
  /** terugspoelen naar de jongste snapshot die minstens `seconds` oud is (bevriest het model) */
  backtrack(seconds: number): ReturnType<Plant['snapshots']['backtrack']> {
    this.paused = true;
    return this.world.plant.snapshots.backtrack(seconds);
  }

  /** de klok starten: elke `frameMs` één slag, daarna `onFrame` (de view tekent) */
  start(onFrame: () => void): void {
    this.stop();
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      this.advance((now - last) / 1000);
      last = now;
      onFrame();
    }, this.frameMs);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }
}
