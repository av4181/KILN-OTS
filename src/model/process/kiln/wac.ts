/**
 * Natte asontslakker (Wet Ash Conveyor / submerged ash conveyor) onder de ontslakkingskamer – PD §4.5, FD part 3 §4.
 *
 *  - waterbad = waterslot tegen valse lucht: daalt het niveau onder de dompelplaat, dan zuigt de onderdruk lucht aan
 *  - verdamping door hete assen (koelen tot 100 °C) en straling van de ontslakkingskamer op het wateroppervlak
 *  - wateruitvoer met de natte assen, overloop, aftap (lek-malfunctie)
 *  - suppletie: on/off-klep LV-2342 (aan bij laag, uit bij hoog – DCS) + manuele bypass
 *  - 2 niveaumetingen LT-2342 (radar) en LT-2343 (druk), kettingmotor M015 (10–50 Hz) met rotatiedetectie SS-2344,
 *    container met vol-melding XS-2318
 *  - te traag draaien → klonten/ophoping → blokkering (motoroverbelasting); slak uit de kiln verhoogt het risico
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { clamp } from '../core/units';

export interface WacCfg {
  area: number; // m² wateroppervlak
  span: number; // m niveaubereik (0–100 %)
  sealLevel: number; // % – onder dit niveau is het waterslot gebroken
  overflow: number; // %
  makeupM3h: number; // on/off-klep
  bypassM3h: number;
  capKgh: number; // ketting bij 50 Hz
  containerKg: number;
  openArea: number; // m² opening naar de ontslakkingskamer (straling op het water)
  ashWater: number; // kg water per kg natte as
  avSealMax: number; // m² luchtinlaat als het waterslot volledig weg is
}
export const WAC_DEFAULT: WacCfg = {
  area: 14,
  span: 1.0,
  sealLevel: 30,
  overflow: 95,
  makeupM3h: 4,
  bypassM3h: 10,
  capKgh: 3000,
  containerKg: 12000,
  openArea: 3,
  ashWater: 0.2,
  avSealMax: 0.6,
};

export class WetAshConveyor implements Malfunctional {
  readonly tag = 'WAC';
  readonly cfg: WacCfg;
  // commando's
  motorRun = false;
  speedRef = 0.6; // fractie (30 Hz)
  lvCmd = false; // LV-2342
  bypass = 0; // manuele bypass 0..1
  replaceContainer = false; // lokale knop "Replace container" (stop)
  // toestand
  level: number; // %
  ash = 0; // kg as in de trog
  slag = 0; // kg klonten/slak
  container = 0; // kg in de container
  T = 60; // °C water
  running = false;
  jammed = false;
  /** uitgangen deze stap */
  steamKgs = 0;
  makeupKgs = 0;
  qRad = 0; // kW straling van de kamer op het water
  airAv = 0; // m² valse lucht door gebroken waterslot
  // malfuncties
  drainLeak = 0; // m³/h
  motorTrip = false;
  lvStuck = 0; // 0 normaal, 1 dicht, 2 open
  radarFail = false;
  private jamT = 0;

  constructor(cfg: Partial<WacCfg> = {}, level0 = 60) {
    this.cfg = { ...WAC_DEFAULT, ...cfg };
    this.level = level0;
  }
  get lvOpen(): boolean {
    return this.lvStuck === 2 || (this.lvStuck === 0 && this.lvCmd);
  }
  get containerFull(): boolean {
    return this.container >= this.cfg.containerKg;
  }
  get rotation(): boolean {
    return this.running && !this.jammed;
  }
  /** motorbelasting [%] */
  get load(): number {
    if (!this.running) return 0;
    return clamp(30 + 50 * Math.min(2, this.ash / 1500) + 80 * Math.min(1, this.slag / 800), 0, 160);
  }

  /**
   * @param ashKgs as (incl. onverbrand en slak) uit de kiln [kg/s] bij temperatuur ashT
   * @param tChamber temperatuur van de ontslakkingskamer boven het water [°C]
   */
  step(dt: number, ashKgs: number, slagKgs: number, ashT: number, tChamber: number): void {
    const c = this.cfg;
    const waterMass = (this.level / 100) * c.span * c.area * 1000; // kg boven nul-niveau
    // motor/ketting
    this.running = this.motorRun && !this.motorTrip && !this.replaceContainer && !this.jammed;
    // as in de trog
    this.ash += ashKgs * dt;
    this.slag += slagKgs * dt;
    let removed = 0;
    if (this.running && !this.containerFull) {
      const capS = (c.capKgh / 3600) * clamp(this.speedRef, 0.2, 1);
      removed = Math.min(this.ash, capS * dt);
      this.ash -= removed;
      const slagOut = Math.min(this.slag, (removed / Math.max(1, this.ash + removed)) * this.slag + 0.2 * capS * dt);
      this.slag -= slagOut;
      this.container += (removed + slagOut) * (1 + c.ashWater);
    }
    // blokkering: te veel as/slak bij lage snelheid
    if (this.running && (this.ash > 2500 || this.slag > 900)) this.jamT += dt;
    else this.jamT = Math.max(0, this.jamT - dt);
    if (this.jamT > 30) this.jammed = true;
    // energie: hete as koelt tot ≈ watertemperatuur, straling van de kamer
    const qAsh = ashKgs * 0.95 * Math.max(0, ashT - 100);
    const sig = 5.670374e-11;
    this.qRad = sig * 0.6 * c.openArea * ((tChamber + 273.15) ** 4 - (this.T + 273.15) ** 4);
    const q = Math.max(0, qAsh + this.qRad);
    // water opwarmen tot ≈ 90 °C, daarna verdampen
    const mW = Math.max(500, waterMass + 2000);
    if (this.T < 90) {
      this.T += (q * dt) / (mW * 4.18);
      this.steamKgs = 0;
    } else this.steamKgs = q / 2400;
    // koeling door suppletie
    this.makeupKgs = ((this.lvOpen ? c.makeupM3h : 0) + this.bypass * c.bypassM3h) * (1000 / 3600);
    this.T += (this.makeupKgs * dt * (15 - this.T)) / mW;
    this.T = Math.min(100, this.T);
    const out = this.steamKgs + (removed / dt) * c.ashWater + (this.drainLeak * 1000) / 3600;
    let m = waterMass + (this.makeupKgs - out) * dt;
    m = Math.max(0, m);
    this.level = (100 * m) / (c.span * c.area * 1000);
    if (this.level > c.overflow) this.level = c.overflow;
    this.airAv = this.level < c.sealLevel ? (c.avSealMax * (c.sealLevel - this.level)) / c.sealLevel : 0;
  }
  /** container wisselen (instructeur / lokale actie) */
  emptyContainer(): void {
    this.container = 0;
  }
  /** blokkering opheffen (lokaal achteruit draaien) */
  clearJam(): void {
    this.jammed = false;
    this.jamT = 0;
    this.slag *= 0.3;
    this.ash *= 0.7;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'drainLeak', label: 'Lek / aftap open', min: 0, max: 20, default: 0, unit: 'm³/h' },
      { id: 'motorTrip', label: 'Kettingmotor trip', min: 0, max: 1, default: 0 },
      { id: 'lvStuck', label: 'LV-2342 vast (0 normaal, 1 dicht, 2 open)', min: 0, max: 2, default: 0 },
      { id: 'jam', label: 'Blokkering ketting', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'drainLeak') this.drainLeak = Math.max(0, v);
    else if (id === 'motorTrip') this.motorTrip = v >= 0.5;
    else if (id === 'lvStuck') this.lvStuck = Math.round(v);
    else if (id === 'jam') {
      if (v >= 0.5) this.jammed = true;
      else this.clearJam();
    }
  }
  getMalfunction(id: string): number {
    return id === 'drainLeak' ? this.drainLeak : id === 'motorTrip' ? +this.motorTrip : id === 'lvStuck' ? this.lvStuck : id === 'jam' ? +this.jammed : 0;
  }
}
