/**
 * Voedingssysteem vast afval Struga (P&ID B14.10980-ENG-PRO-PD-0001, PD §2.1):
 *
 *   bunkerkraan (klant) ─► C-01002 apron feeder (trechter + transporteur, M-01001 VSD + M-01002, sproeiwater XV-01041)
 *   bakkenliften C-01003 / C-01004 (medisch afval) ─┘        │
 *                                                            ▼
 *   C-01005 voedingschute: bovenste kleppen (2 cilinders) ─► tussenruimte ─► onderste kleppen (2 cilinders) ─► pusherkamer
 *        LT-01001 / WT-01001 (boven), TT-01001A/B, stoom XV-01042 (chute) en XV-01043 (pushersectie)
 *   C-01001 zijlader vaten: transporteur M-01003 ─► lift ─► schuifdeur (ZSO-01013/ZC-01014) + vatenram (ZSO-01015/ZC-01016)
 *   pusher (ZSO-01009 terug / ZC-01010 vooruit) ─► kiln-luik / schuifschuif (ZSO-01011 / ZC-01012) ─► kiln
 *   hydraulische groep P-01001-A/B (PT-01001, TT-01003)
 *
 * Alleen fysica + mechanische/hydraulische vergrendelingen; de sequenties (voedingscyclus, vatenlader, bakkenkippers)
 * zitten in het regelsysteem (equipment modules, gekoppeld in controller/kilnWorld.ts).
 *
 * Conventie eindschakelaars (zoals op de P&ID): ZSO = open / teruggetrokken, ZC = dicht / vooruit.
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

type Mix = Map<string, number>;
const sum = (m: Mix): number => [...m.values()].reduce((s, v) => s + v, 0);
function moveFrac(from: Mix, to: Mix | null, f: number): Mix {
  const moved: Mix = new Map();
  if (f <= 0) return moved;
  for (const [k, v] of from) {
    const d = v * Math.min(1, f);
    from.set(k, v - d);
    if (to) to.set(k, (to.get(k) ?? 0) + d);
    moved.set(k, d);
  }
  return moved;
}
function addMix(to: Mix, id: string, kg: number): void {
  to.set(id, (to.get(id) ?? 0) + kg);
}

/** hydraulische (of elektrische) cilinder/aandrijving met eindschakelaars */
export class Cylinder {
  pos: number;
  cmd: 0 | 1;
  stuck = false;
  /** mechanische stop (bv. pusher tegen het gesloten luik): maximale stand */
  limitHi = 1;
  limitLo = 0;
  constructor(readonly name: string, public time: number, init: 0 | 1 = 0, readonly hydraulic = true) {
    this.pos = init;
    this.cmd = init;
  }
  get atHi(): boolean { return this.pos > 0.98; }
  get atLo(): boolean { return this.pos < 0.02; }
  step(dt: number, power: number, target = this.cmd as number): void {
    if (this.stuck || power <= 0) return;
    const v = (dt / this.time) * Math.min(1, power);
    const t = Math.min(this.limitHi, Math.max(this.limitLo, target));
    this.pos += Math.max(-v, Math.min(v, t - this.pos));
    this.pos = Math.min(1, Math.max(0, this.pos));
  }
}

/** bakkenlift (EN 840-bakken, medisch afval) */
export class BinLift {
  queue: number[] = []; // kg netto per wachtende bak
  binKg = 0; // netto inhoud bak op de lift
  binPresent = false;
  readonly tare = 25;
  readonly clamp: Cylinder;
  readonly lift: Cylinder;
  readonly flap: Cylinder;
  safetyOk = true; // ZSA (lichtscherm/hekwerk)
  private arrive = 0;
  constructor(readonly tag: string) {
    this.clamp = new Cylinder(`${tag} clamp`, 3);
    this.lift = new Cylinder(`${tag} lift`, 25, 0, false);
    this.flap = new Cylinder(`${tag} flap`, 4);
  }
  /** WT: bruto gewicht op het liftplatform */
  get weight(): number { return this.binPresent && this.lift.atLo ? this.binKg + this.tare : 0; }
  step(dt: number, hyd: number, dump: (kg: number) => void): void {
    // aanvoer: volgende bak rijdt op het platform als de lift onder staat, leeg en open
    if (!this.binPresent && this.queue.length && this.lift.atLo && this.clamp.atLo) {
      this.arrive += dt;
      if (this.arrive > 10) { this.binKg = this.queue.shift()!; this.binPresent = true; this.arrive = 0; }
    } else this.arrive = 0;
    this.clamp.step(dt, hyd);
    this.flap.step(dt, hyd);
    // lift alleen met geklemde bak (mechanisch) en veilige zone; zonder klem valt de bak er niet af: lift weigert
    const liftOk = this.safetyOk && (this.lift.cmd === 0 || this.clamp.atHi || !this.binPresent);
    this.lift.step(dt, liftOk ? 1 : 0);
    // kippen boven de trechter: alleen met open klep; anders blijft de bak vol (afval tegen de klep)
    if (this.binPresent && this.lift.pos > 0.95 && this.flap.atHi && this.binKg > 0) {
      const d = Math.min(this.binKg, (this.binKg + 10) * dt / 8);
      this.binKg -= d;
      dump(d);
    }
    // lege bak wordt bij het ontklemmen onder afgevoerd
    if (this.binPresent && this.lift.atLo && this.clamp.atLo && this.binKg < 0.5 && this.wasTipped) { this.binPresent = false; this.wasTipped = false; }
    if (this.lift.pos > 0.95 && this.binKg < 0.5) this.wasTipped = true;
  }
  private wasTipped = false;
}

export interface FeedCfg {
  hopperMaxKg: number; // C-01002 trechter
  apronMaxKgh: number; // bij 100 % VSD
  topVolume: number; // m³ boven de bovenste kleppen (LT-01001 = 100 %)
  midVolume: number; // m³ tussen de kleppen
  zoneVolume: number; // m³ pusherkamer
  flapTime: number;
  ramTime: number;
  hatchTime: number;
  doorTime: number;
  drumRamTime: number;
  ramIntermediate: number; // fractie slag (pusherplaat voorbij de chute-opening)
  avHatch: number; // m² luchtinlaat via open luik (met gesloten kleppen/deur)
  avShort: number; // m² extra bij open luik + open onderste kleppen of schuifdeur
}
export const FEED_DEFAULT: FeedCfg = {
  hopperMaxKg: 8000,
  apronMaxKgh: 6000,
  topVolume: 6,
  midVolume: 4,
  zoneVolume: 3.5,
  flapTime: 5,
  ramTime: 18,
  hatchTime: 7,
  doorTime: 6,
  drumRamTime: 10,
  ramIntermediate: 0.3,
  avHatch: 0.06,
  avShort: 0.9,
};

export class StrugaFeed implements Malfunctional {
  readonly tag = 'FEED';
  readonly cfg: FeedCfg;
  // ── aandrijvingen (de DCS schrijft hierin) ──
  apronRun = false; // M-01001
  apronSpeed = 0.5; // VSD 0..1
  apron2Run = false; // M-01002
  sprayValve = false; // XV-01041
  steamChute = false; // XV-01042 (FC)
  steamPusher = false; // XV-01043 (FC)
  pumpA = false; // P-01001-A
  pumpB = false;
  drumConveyor = false; // M-01003
  readonly upper = [new Cylinder('upper flap 1', 5), new Cylinder('upper flap 2', 5)];
  readonly lower = [new Cylinder('lower flap 1', 5), new Cylinder('lower flap 2', 5)];
  readonly ram: Cylinder;
  readonly hatch: Cylinder;
  readonly door: Cylinder; // schuifdeur vatenlader
  readonly drumRam: Cylinder;
  readonly drumLift = new Cylinder('C-01001 lift', 20, 0, false);
  /** pusher: terugtrekken naar de tussenstand i.p.v. volledig (gezet door de voedingscyclus) */
  ramToIntermediate = false;
  readonly bins = [new BinLift('C-01003'), new BinLift('C-01004')];
  // ── bunker / aanvoer (klant) ──
  craneAuto = true; // bunkerkraan houdt de trechter gevuld
  blend: Record<string, number> = { SW1: 1 };
  grabKg = 1800;
  drumQueue: { id: string; kg: number }[] = [];
  drumKgDefault = 180;
  /** afvalsoort (id in de brandstofbibliotheek) van de vaten en van de bakken medisch afval */
  drumFuel = 'PKG';
  binFuel = 'MED';
  // ── toestand ──
  hopper: Mix = new Map();
  top: Mix = new Map();
  mid: Mix = new Map();
  zone: Mix = new Map();
  hopperWater = 0;
  zoneWater = 0;
  drumOnPlatform: { id: string; kg: number } | null = null;
  drumAtConveyor = false;
  private drumConvT = 0;
  hydP = 0; // bar
  oilT = 35; // °C
  chuteT = 25; // °C (TT-01001A/B)
  fire = 0; // 0..1 intensiteit brand in de chute
  /** per stap naar de kiln afgeleverd (kg per brandstof) + water */
  delivered: Mix = new Map();
  deliveredWater = 0;
  pushes = 0;
  /** cumulatief naar de kiln [kg] */
  totalKg = 0;
  /** externe info: temperatuur kiln-front (stralingswarmte in de chute bij open luik) */
  kilnFrontT = 25;
  ambientT = 20;
  // ── malfuncties ──
  bridging = false; // prop in de tussenruimte: onderste kleppen laten niets door
  chuteFireMalf = false;
  pumpAFail = false;
  pumpBFail = false;
  coolingLoss = false;
  hatchJam = false;
  craneStopped = false;
  wt01001Fail = false;
  bulk: (id: string) => number = () => 400;

  constructor(cfg: FeedCfg = FEED_DEFAULT) {
    this.cfg = cfg;
    this.ram = new Cylinder('pusher', cfg.ramTime);
    this.hatch = new Cylinder('kiln hatch', cfg.hatchTime);
    this.door = new Cylinder('sliding door', cfg.doorTime);
    this.drumRam = new Cylinder('drum ram', cfg.drumRamTime);
    for (const c of [...this.upper, ...this.lower]) c.time = cfg.flapTime;
  }

  // ── afgeleide signalen (eindschakelaars, P&ID 0001) ──
  get upperOpen(): boolean { return this.upper.every((c) => c.atHi); }
  get upperClosed(): boolean { return this.upper.every((c) => c.atLo); }
  get lowerOpen(): boolean { return this.lower.every((c) => c.atHi); }
  get lowerClosed(): boolean { return this.lower.every((c) => c.atLo); }
  get ramRetracted(): boolean { return this.ram.atLo; } // ZSO-01009
  get ramForward(): boolean { return this.ram.atHi; } // ZC-01010
  get hatchOpen(): boolean { return this.hatch.atHi; } // ZSO-01011
  get hatchClosed(): boolean { return this.hatch.atLo; } // ZC-01012
  get doorOpen(): boolean { return this.door.atHi; } // ZSO-01013
  get doorClosed(): boolean { return this.door.atLo; } // ZC-01014
  get drumRamRetracted(): boolean { return this.drumRam.atLo; } // ZSO-01015
  get drumRamForward(): boolean { return this.drumRam.atHi; } // ZC-01016
  get drumLiftTop(): boolean { return this.drumLift.atHi; } // ZSH-01017
  get drumLiftBottom(): boolean { return this.drumLift.atLo; } // ZSL-01020
  get drumPresent(): boolean { return this.drumOnPlatform !== null; } // ZSB-01018
  /** WT-01002: weging liftplatform (enkel onderaan) */
  get drumWeight(): number { return this.drumOnPlatform && this.drumLift.atLo ? this.drumOnPlatform.kg + 15 : 0; }

  private vol(m: Mix): number {
    let v = 0;
    for (const [id, kg] of m) v += kg / Math.max(50, this.bulk(id));
    return v;
  }
  get hopperKg(): number { return sum(this.hopper); }
  get topKg(): number { return sum(this.top); }
  get midKg(): number { return sum(this.mid); }
  get zoneKg(): number { return sum(this.zone); }
  /** LT-01001 [%] */
  get topLevel(): number { return Math.min(110, (100 * this.vol(this.top)) / this.cfg.topVolume); }
  get zoneLevel(): number { return Math.min(110, (100 * this.vol(this.zone)) / this.cfg.zoneVolume); }
  get hydPressureOk(): boolean { return this.hydP > 80; }
  /** luchtinlaat naar de kiln [m²] */
  get airAv(): number {
    const h = this.hatch.pos;
    if (h < 0.02) return 0;
    const lowerGap = Math.max(...this.lower.map((c) => c.pos));
    const short = this.cfg.avShort * Math.min(h, Math.max(lowerGap * (this.upper.some((c) => c.pos > 0.05) ? 1 : 0.3), this.door.pos));
    return this.cfg.avHatch * h + short;
  }

  addDrum(id = this.drumFuel, kg = this.drumKgDefault): void { this.drumQueue.push({ id, kg }); }
  addBin(k: 0 | 1, kg = 90): void { this.bins[k].queue.push(kg); }

  step(dt: number): void {
    this.delivered = new Map();
    this.deliveredWater = 0;
    // ── hydraulische groep ──
    const nPumps = (this.pumpA && !this.pumpAFail ? 1 : 0) + (this.pumpB && !this.pumpBFail ? 1 : 0);
    const moving = [...this.upper, ...this.lower, this.ram, this.hatch, this.door, this.drumRam, ...this.bins.flatMap((b) => [b.clamp, b.flap])]
      .filter((c) => Math.abs(c.cmd - c.pos) > 0.02 && !c.stuck).length;
    const pTarget = nPumps ? Math.max(0, 160 - (moving * 18) / nPumps) : 0;
    this.hydP += (pTarget - this.hydP) * Math.min(1, dt / (nPumps ? 1.5 : 15));
    const qOil = nPumps ? 0.5 + 0.25 * moving : 0; // kW-achtige warmtelast
    const tCool = this.coolingLoss ? this.ambientT + 60 : 38;
    this.oilT += ((nPumps ? tCool + 8 * qOil : this.ambientT + 10) - this.oilT) * Math.min(1, dt / 900);
    const hyd = this.hydP > 80 ? Math.min(1, this.hydP / 140) : 0;

    // ── bunkerkraan ──
    if (this.craneAuto && !this.craneStopped && this.hopperKg < 0.45 * this.cfg.hopperMaxKg) {
      const tot = Object.values(this.blend).reduce((a, b) => a + b, 0) || 1;
      for (const [id, f] of Object.entries(this.blend)) addMix(this.hopper, id, (this.grabKg * f) / tot);
    }
    if (this.sprayValve) this.hopperWater += 0.8 * dt;
    // ── bakkenliften ──
    this.bins.forEach((b) => b.step(dt, hyd, (kg) => addMix(this.hopper, this.binFuel, kg)));
    // ── apron feeder → bovenkant chute ──
    const hk = this.hopperKg;
    if (this.apronRun && this.apron2Run && hk > 1) {
      const kgs = Math.min(hk, (this.apronSpeed * this.cfg.apronMaxKgh * dt) / 3600);
      moveFrac(this.hopper, this.top, kgs / hk);
      const w = this.hopperWater * Math.min(1, kgs / hk);
      this.hopperWater -= w;
      this.zoneWater += w; // water zakt met de lading mee (vereenvoudigd)
    }
    // ── kleppen (luchtsluis) ──
    for (const c of this.upper) c.step(dt, hyd);
    for (const c of this.lower) c.step(dt, hyd);
    if (this.upper.every((c) => c.pos > 0.6) && this.topKg > 0) moveFrac(this.top, this.mid, dt / 3);
    if (this.lower.every((c) => c.pos > 0.6) && this.midKg > 0 && !this.bridging) moveFrac(this.mid, this.zone, dt / 3);

    // ── vatenlader C-01001 ──
    if (this.drumConveyor && !this.drumOnPlatform && this.drumQueue.length && this.drumLift.atLo) {
      this.drumAtConveyor = true;
      this.drumConvT += dt;
      if (this.drumConvT > 12) { this.drumOnPlatform = this.drumQueue.shift()!; this.drumConvT = 0; }
    } else { this.drumConvT = 0; this.drumAtConveyor = this.drumQueue.length > 0; }
    this.drumLift.step(dt, this.drumRam.atLo ? 1 : 0); // lift niet bewegen met uitgeschoven vatenram
    this.door.step(dt, hyd);
    // vatenram kan alleen vooruit met open deur en lift boven
    this.drumRam.limitHi = this.door.atHi && this.drumLift.atHi ? 1 : 0.15;
    this.drumRam.step(dt, hyd);
    if (this.drumOnPlatform && this.drumRam.pos > 0.9) {
      addMix(this.zone, this.drumOnPlatform.id, this.drumOnPlatform.kg);
      this.drumOnPlatform = null;
    }

    // ── luik en pusher (hydraulische vergrendeling zoals de RAM: pusher niet voorbij 0,3 met dicht luik;
    //    luik niet bewegen zolang de pusher voorbij de tussenstand staat) ──
    const ramIn = this.ram.pos > 0.35;
    if (!ramIn && !this.hatchJam) this.hatch.step(dt, hyd);
    this.ram.limitHi = this.hatch.pos > 0.95 ? 1 : 0.3;
    const p0 = this.ram.pos;
    const ramTarget = this.ram.cmd === 1 ? 1 : this.ramToIntermediate ? Math.min(this.cfg.ramIntermediate, p0) : 0;
    this.ram.step(dt, hyd, ramTarget);
    const dp = this.ram.pos - p0;
    if (dp > 0 && this.hatch.pos > 0.95 && this.zoneKg > 0) {
      const f = Math.min(1, dp / Math.max(0.05, 1 - p0));
      const mv = moveFrac(this.zone, null, f);
      for (const [k, v] of mv) { this.delivered.set(k, (this.delivered.get(k) ?? 0) + v); this.totalKg += v; }
      const w = this.zoneWater * f;
      this.zoneWater -= w;
      this.deliveredWater += w;
    }
    if (p0 < 0.97 && this.ram.pos >= 0.97) this.pushes++;

    // ── chute-temperatuur, brand, stoom ──
    if (this.chuteFireMalf && this.zoneKg + this.midKg > 20) this.fire = Math.min(1, this.fire + dt / 120);
    const steam = (this.steamChute ? 1 : 0) + (this.steamPusher ? 1 : 0);
    if (steam) this.fire = Math.max(0, this.fire - (steam * dt) / 60);
    if (!this.chuteFireMalf) this.fire = Math.max(0, this.fire - dt / 600);
    const tRad = this.ambientT + 0.08 * Math.max(0, this.kilnFrontT - this.ambientT) * this.hatch.pos;
    const tTarget = Math.max(tRad, this.ambientT + 15) + 350 * this.fire - (steam ? 10 : 0);
    this.chuteT += (tTarget - this.chuteT) * Math.min(1, dt / 150);
    if (steam) { this.zoneWater += 0.05 * steam * dt; }
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'bridging', label: 'Bridging between the chute flaps (lower flaps pass nothing)', min: 0, max: 1, default: 0 },
      { id: 'chuteFire', label: 'Fire in the feeding chute C-01005', min: 0, max: 1, default: 0 },
      { id: 'pumpAFail', label: 'Hydraulic pump P-01001-A failure', min: 0, max: 1, default: 0 },
      { id: 'pumpBFail', label: 'Hydraulic pump P-01001-B failure', min: 0, max: 1, default: 0 },
      { id: 'coolingLoss', label: 'Loss of hydraulic oil cooling water', min: 0, max: 1, default: 0 },
      { id: 'hatchJam', label: 'Kiln hatch (sliding blade valve) jammed', min: 0, max: 1, default: 0 },
      { id: 'upperFlap2Stuck', label: 'Upper flap cylinder 2 stuck', min: 0, max: 1, default: 0 },
      { id: 'lowerFlap2Stuck', label: 'Lower flap cylinder 2 stuck', min: 0, max: 1, default: 0 },
      { id: 'craneStopped', label: 'Bunker crane stopped (no waste to the apron feeder)', min: 0, max: 1, default: 0 },
      { id: 'bin1Safety', label: 'C-01003 safety (ZSA-01031) tripped', min: 0, max: 1, default: 0 },
      { id: 'bin2Safety', label: 'C-01004 safety (ZSA-01038) tripped', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    const b = v >= 0.5;
    switch (id) {
      case 'bridging': this.bridging = b; break;
      case 'chuteFire': this.chuteFireMalf = b; break;
      case 'pumpAFail': this.pumpAFail = b; break;
      case 'pumpBFail': this.pumpBFail = b; break;
      case 'coolingLoss': this.coolingLoss = b; break;
      case 'hatchJam': this.hatchJam = b; break;
      case 'upperFlap2Stuck': this.upper[1].stuck = b; break;
      case 'lowerFlap2Stuck': this.lower[1].stuck = b; break;
      case 'craneStopped': this.craneStopped = b; break;
      case 'bin1Safety': this.bins[0].safetyOk = !b; break;
      case 'bin2Safety': this.bins[1].safetyOk = !b; break;
    }
  }
  getMalfunction(id: string): number {
    const m: Record<string, boolean> = {
      bridging: this.bridging, chuteFire: this.chuteFireMalf, pumpAFail: this.pumpAFail, pumpBFail: this.pumpBFail, coolingLoss: this.coolingLoss,
      hatchJam: this.hatchJam, upperFlap2Stuck: this.upper[1].stuck, lowerFlap2Stuck: this.lower[1].stuck, craneStopped: this.craneStopped,
      bin1Safety: !this.bins[0].safetyOk, bin2Safety: !this.bins[1].safetyOk,
    };
    return m[id] ? 1 : 0;
  }

  /** warme bedrijfstoestand: trechter half vol, hydrauliek op druk, alles in rust */
  initRunning(): void {
    this.hopper = new Map();
    const tot = Object.values(this.blend).reduce((a, b) => a + b, 0) || 1;
    for (const [id, f] of Object.entries(this.blend)) addMix(this.hopper, id, (0.6 * this.cfg.hopperMaxKg * f) / tot);
    this.top = new Map();
    for (const [id, f] of Object.entries(this.blend)) addMix(this.top, id, (150 * f) / tot);
    this.pumpA = true;
    this.hydP = 150;
    this.oilT = 45;
    this.apronRun = true;
    this.apron2Run = true;
  }
}
