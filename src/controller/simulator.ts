/**
 * Simulator – de "controller" in de MVC-opbouw: houdt de actieve wereld (procesmodel + regelsysteem) bij en zet de
 * procestijd vooruit. Weet niets van schermen (view) of training; de view vraagt na elke stap gewoon opnieuw te tekenen.
 *
 *   view (klik, timer)  ──►  Simulator.advance(realDt)  ──►  world.plant.tick(dt)  ──►  model/control + model/process
 *
 * Elke 100 ms echte tijd: realDt (max 0,25 s) × snelheid, opgesplitst in stappen van ≤ 0,25 s (tot 10×) of ≤ 1 s.
 */
import { buildKilnWorld, type KilnWorld } from './kilnWorld';

export type PlantState = 'cold' | 'hot';

export class Simulator {
  world: KilnWorld;
  /** simulatiesnelheid (× echte tijd) */
  speed = 1;
  paused = false;
  /** interval in ms tussen twee simulatieslagen */
  readonly frameMs = 100;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(state: PlantState = 'cold') {
    this.world = buildKilnWorld(state);
  }

  /** nieuwe installatie in de gevraagde begintoestand (koud of warm in bedrijf) */
  load(state: PlantState): KilnWorld {
    this.world = buildKilnWorld(state);
    return this.world;
  }

  /** een wereld die elders opgebouwd is (bv. door een trainingsscenario) actief maken */
  setWorld(w: KilnWorld): void {
    this.world = w;
  }

  /** maximale stapgrootte voor de huidige snelheid [s procestijd] */
  get maxStep(): number {
    return this.speed > 10 ? 1 : 0.25;
  }

  /** procestijd vooruitzetten met `realDt` seconden echte tijd (× snelheid); niets bij pauze */
  advance(realDt: number): void {
    if (this.paused) return;
    const dt = Math.min(0.25, realDt) * this.speed;
    const steps = Math.max(1, Math.ceil(dt / this.maxStep));
    for (let i = 0; i < steps; i++) this.world.plant.tick(dt / steps);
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
