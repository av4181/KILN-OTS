/**
 * Voedingssysteem vast afval: bandtransporteur → vultrechter (chute) met 2 hydraulische valdeuren → RAM-feeder (pusher)
 * → kiln-deur → kiln. Process Description 2181-439-CL-01 §2 en FD part 1 (RAM).
 *
 * Fysica, geen sequentie (die zit later in de DCS-laag):
 *  - band: inventaris op de band, leegloop bij stilstaande redlers (RAM TIMER1 "belt empty"), weging WT-2111, snelheid ST-2112
 *  - chute: inhoud per brandstof, niveauschakelaars LL/H/HH (LS-2108/2109/2110), brug-/propvorming (malfunctie)
 *  - valdeuren M001, pusher M002 (retracted/intermediate/inserted), kiln-deur M003 met eindschakelaars
 *  - hydraulische vergrendeling AA/BB: pusher niet voorbij intermediate als de kiln-deur niet open is; kiln-deur niet
 *    bewegen zolang de pusher voorbij intermediate staat (Fig. 1, §2.5)
 *  - hydraulische groep met 2 pompen (beweging alleen met druk)
 *  - luchtinlaat naar de kiln bij open kiln-deur (en "kortsluiting" als ook de valdeuren open staan – lokaal bedrijf)
 *  - brand in de chute (detectie AS-2116), bluswaterklep HV-2115, bluswaterdruk PT-2117
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

export interface RamCfg {
  chuteVolume: number; // m³ tot HH
  zoneVolume: number; // m³ pusherkamer (max. lading, Blue Paper ≈ 1,7 m³)
  doorTime: number; // s valdeuren open/dicht
  pusherTime: number; // s uit (en terug)
  kilnDoorTime: number; // s
  intermediate: number; // fractie slag waar de pusherplaat voorbij de chute is
  beltTau: number; // s leegloop band
  avKilnDoor: number; // m² luchtinlaat bij open kiln-deur
  avShortCircuit: number; // m² bij open kiln-deur + open valdeuren
}
export const RAM_DEFAULT: RamCfg = {
  chuteVolume: 3.0,
  zoneVolume: 1.7,
  doorTime: 6,
  pusherTime: 20,
  kilnDoorTime: 6,
  intermediate: 0.35,
  beltTau: 30,
  avKilnDoor: 0.1,
  avShortCircuit: 1.0,
};

type Mix = Map<string, number>;
const sum = (m: Mix): number => [...m.values()].reduce((s, v) => s + v, 0);
function moveFrac(from: Mix, to: Mix, f: number): Mix {
  const moved: Mix = new Map();
  if (f <= 0) return moved;
  for (const [k, v] of from) {
    const d = v * Math.min(1, f);
    from.set(k, v - d);
    to.set(k, (to.get(k) ?? 0) + d);
    moved.set(k, d);
  }
  return moved;
}

export class RamFeeder implements Malfunctional {
  readonly tag = 'RAM';
  readonly cfg: RamCfg;
  // commando's (DO)
  redlerOk = false; // "REDDLER OK" naar klant (kettingtransporteurs)
  beltOk = false; // "BELT OK" (eindband)
  chuteOpenCmd = false;
  chuteCloseCmd = false;
  pusherOutCmd = false;
  pusherInCmd = false;
  kilnDoorOpenCmd = false;
  kilnDoorCloseCmd = false;
  pump1 = false;
  pump2 = false;
  fireValve = false; // HV-2115
  // instelling van de klant (Vecotrade): debiet en samenstelling van de aanvoer
  feedKgh = 4000;
  blend: Record<string, number> = { SW1: 1 };
  // toestand
  belt: Mix = new Map();
  chute: Mix = new Map();
  zone: Mix = new Map();
  chuteWater = 0; // bluswater in de lading [kg]
  zoneWater = 0;
  chuteDoor = 0; // 0 dicht … 1 open
  pusher = 0; // 0 retracted … 1 inserted
  kilnDoor = 0; // 0 dicht … 1 open
  /** deze stap in de kiln geduwd [kg per brandstof] en water */
  delivered: Mix = new Map();
  deliveredWater = 0;
  /** dichtheden per brandstof (stortgewicht) – gezet door de plant */
  bulk: (id: string) => number = () => 400;
  // brand
  fire = false;
  private fireT = 0;
  // malfuncties
  bridging = false; // prop in de chute: valt niet in de pusherzone
  lowOil = false;
  pump1Fail = false;
  pump2Fail = false;
  plantWaterLow = false;
  chuteFireMalf = false;
  doorJam = false; // valdeuren blokkeren

  constructor(cfg: Partial<RamCfg> = {}) {
    this.cfg = { ...RAM_DEFAULT, ...cfg };
  }
  get hydraulicPressure(): boolean {
    return !this.lowOil && ((this.pump1 && !this.pump1Fail) || (this.pump2 && !this.pump2Fail));
  }
  private vol(m: Mix, water = 0): number {
    let v = 0;
    for (const [k, kg] of m) v += kg / this.bulk(k);
    return v + water / 1000;
  }
  get chuteVolume(): number {
    return this.vol(this.chute, this.chuteWater);
  }
  get zoneMass(): number {
    return sum(this.zone) + this.zoneWater;
  }
  get beltMass(): number {
    return sum(this.belt);
  }
  // eindschakelaars
  get chuteOpen(): boolean {
    return this.chuteDoor > 0.97;
  }
  get chuteClosed(): boolean {
    return this.chuteDoor < 0.03;
  }
  get pusherRetracted(): boolean {
    return this.pusher < 0.02;
  }
  get pusherIntermediate(): boolean {
    return this.pusher > this.cfg.intermediate;
  }
  get pusherInserted(): boolean {
    return this.pusher > 0.98;
  }
  get kilnDoorOpen(): boolean {
    return this.kilnDoor > 0.97;
  }
  get kilnDoorClosed(): boolean {
    return this.kilnDoor < 0.03;
  }
  // niveauschakelaars (LS-2108 LL = "afval aanwezig", H, HH)
  get levelLL(): boolean {
    return this.bridging ? false : this.chuteVolume > 0.05;
  }
  get levelH(): boolean {
    return this.chuteVolume > 0.75 * this.cfg.chuteVolume || (this.bridging && this.chuteVolume > 0.05);
  }
  get levelHH(): boolean {
    return this.chuteVolume > 0.93 * this.cfg.chuteVolume;
  }
  get fireDetected(): boolean {
    return this.fire && this.fireT > 5;
  }
  /** luchtinlaat naar de kiln [m²] */
  get airAv(): number {
    const d = this.kilnDoor;
    return this.cfg.avKilnDoor * d + this.cfg.avShortCircuit * d * this.chuteDoor;
  }
  /** bluswaterdruk PT-2117 [barg] */
  get plantWaterP(): number {
    return this.plantWaterLow ? 0.8 : 4.5;
  }

  step(dt: number): void {
    const c = this.cfg;
    const hyd = this.hydraulicPressure;
    // ── band ──
    const total = Object.values(this.blend).reduce((s, v) => s + Math.max(0, v), 0) || 1;
    if (this.redlerOk)
      for (const [k, f] of Object.entries(this.blend)) this.belt.set(k, (this.belt.get(k) ?? 0) + ((this.feedKgh / 3600) * Math.max(0, f) * dt) / total);
    if (this.beltOk) moveFrac(this.belt, this.chute, dt / c.beltTau);
    // overloop boven HH: band kan niet verder storten → blijft op de band (wordt door de DCS gestopt)
    if (this.chuteVolume > c.chuteVolume * 1.05) moveFrac(this.chute, this.belt, 0.05);
    // ── actuatoren (alleen met hydraulische druk) ──
    if (hyd) {
      const sd = dt / c.doorTime;
      if (!this.doorJam) {
        if (this.chuteOpenCmd && !this.chuteCloseCmd) this.chuteDoor = Math.min(1, this.chuteDoor + sd);
        else if (this.chuteCloseCmd && !this.chuteOpenCmd) this.chuteDoor = Math.max(0, this.chuteDoor - sd);
      }
      const sk = dt / c.kilnDoorTime;
      const kilnDoorLocked = this.pusher > c.intermediate; // BB-blok
      if (!kilnDoorLocked) {
        if (this.kilnDoorOpenCmd && !this.kilnDoorCloseCmd) this.kilnDoor = Math.min(1, this.kilnDoor + sk);
        else if (this.kilnDoorCloseCmd && !this.kilnDoorOpenCmd) this.kilnDoor = Math.max(0, this.kilnDoor - sk);
      }
      const sp = dt / c.pusherTime;
      const old = this.pusher;
      if (this.pusherOutCmd && !this.pusherInCmd) {
        const limit = this.kilnDoorOpen ? 1 : Math.max(old, c.intermediate); // AA-blok
        this.pusher = Math.min(limit, old + sp);
      } else if (this.pusherInCmd && !this.pusherOutCmd) this.pusher = Math.max(0, old - sp);
      // lading in de kiln duwen tussen intermediate en volledig uit
      this.delivered = new Map();
      this.deliveredWater = 0;
      if (this.pusher > old && this.pusher > c.intermediate) {
        const a = Math.max(old, c.intermediate);
        const f = (this.pusher - a) / Math.max(1e-6, 1 - a);
        this.delivered = moveFrac(this.zone, new Map(), f);
        const w = this.zoneWater * Math.min(1, f);
        this.zoneWater -= w;
        this.deliveredWater = w;
      }
    } else {
      this.delivered = new Map();
      this.deliveredWater = 0;
    }
    // ── chute → pusherzone bij open valdeuren en teruggetrokken pusher ──
    if (this.chuteDoor > 0.6 && this.pusher < 0.3 && !this.bridging) {
      const room = Math.max(0, c.zoneVolume * 1.3 - this.vol(this.zone, this.zoneWater));
      const want = Math.min(1, dt / 4);
      const fr = this.chuteVolume > 1e-9 ? Math.min(want, room / this.chuteVolume) : 0;
      moveFrac(this.chute, this.zone, fr);
      const w = this.chuteWater * fr;
      this.chuteWater -= w;
      this.zoneWater += w;
    }
    // ── brand in de chute ──
    if (this.chuteFireMalf && sum(this.chute) > 1) this.fire = true;
    if (this.fire) {
      this.fireT += dt;
      // brand verbruikt langzaam afval; bluswater dooft (als er druk is)
      moveFrac(this.chute, new Map(), dt / 3600);
      if (this.fireValve && !this.plantWaterLow) {
        this.chuteWater += 5 * dt; // ≈ 18 m³/h
        if (this.fireT > 20 && !this.chuteFireMalf) this.fire = false;
      }
      if (!this.chuteFireMalf && this.fireValve && this.fireT > 60) this.fire = false;
    } else this.fireT = 0;
  }

  /** instructeur: een pakket direct in de pusherzone (bv. vat met solvent) */
  addPackage(fuelId: string, kg: number): void {
    this.zone.set(fuelId, (this.zone.get(fuelId) ?? 0) + kg);
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'bridging', label: 'Prop/brug in de chute', min: 0, max: 1, default: 0 },
      { id: 'lowOil', label: 'Laag olieniveau hydraulische groep', min: 0, max: 1, default: 0 },
      { id: 'pump1Fail', label: 'Hydraulische pomp 1 defect', min: 0, max: 1, default: 0 },
      { id: 'pump2Fail', label: 'Hydraulische pomp 2 defect', min: 0, max: 1, default: 0 },
      { id: 'plantWaterLow', label: 'Lage bluswaterdruk', min: 0, max: 1, default: 0 },
      { id: 'chuteFire', label: 'Brand in de chute', min: 0, max: 1, default: 0 },
      { id: 'doorJam', label: 'Valdeuren geblokkeerd', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    const b = v >= 0.5;
    if (id === 'bridging') this.bridging = b;
    else if (id === 'lowOil') this.lowOil = b;
    else if (id === 'pump1Fail') this.pump1Fail = b;
    else if (id === 'pump2Fail') this.pump2Fail = b;
    else if (id === 'plantWaterLow') this.plantWaterLow = b;
    else if (id === 'chuteFire') this.chuteFireMalf = b;
    else if (id === 'doorJam') this.doorJam = b;
  }
  getMalfunction(id: string): number {
    const m: Record<string, boolean> = {
      bridging: this.bridging,
      lowOil: this.lowOil,
      pump1Fail: this.pump1Fail,
      pump2Fail: this.pump2Fail,
      plantWaterLow: this.plantWaterLow,
      chuteFire: this.chuteFireMalf,
      doorJam: this.doorJam,
    };
    return +(m[id] ?? false);
  }
}
