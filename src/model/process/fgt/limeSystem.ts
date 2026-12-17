/**
 * Kalkopslag en -dosering naar FD 2181-439-CL-02.9 "Lime Storage and Distribution (LSD, LSF)" (Blue Circle), in te
 * passen op het Struga-doseersysteem "PAC & lime" (PID 0016, nog niet beschikbaar → OTS-tags in sectie 16):
 *   silo T-16001 met bodemvibrator, guillotineschuif en beluchting → doseertrechter T-16002 (laagniveau LSL) →
 *   twee doseerlijnen A/B, elk: doseerschroef (VSD) → draaischuif → luchtejector met transportblower → R-10001.
 *   Silovulling (LSF): vrachtwagen blaast pneumatisch via de knijpklep in de silo; silofilter met reinigingscontroller.
 * Alleen fysica; de sequenties (start/stop, omschakeling A/B, trechtervulling, doseerregeling) zitten in de controller.
 */
export interface LimeCfg {
  siloCap: number; // kg
  hopperCap: number; // kg
  /** trechtervulling door de vibrator [kg/s] met / zonder beluchting */
  vibRate: number;
  vibRateDry: number;
  /** doseerschroef bij 100 % toerental [kg/s] */
  screwMax: number;
  /** transportdruk: leeg [mbarg], per kg/s, bij verstopping extra */
  p0: number;
  kLoad: number;
  pBlock: number;
  /** vrachtwagen: lading [kg] en losdebiet [kg/s] */
  truck: number;
  truckRate: number;
  /** trechter: LSL schakelt onder deze fractie */
  lsl: number;
}

export interface LimeLineInputs {
  blower: boolean;
  ejector: boolean;
  rotary: boolean;
  screw: boolean;
  /** toerental doseerschroef 0…1 */
  speed: number;
  /** instructeur: verstopte transportleiding, vastgelopen draaischuif */
  block: boolean;
  jam: boolean;
}

export interface LimeLineOut {
  /** kalk naar de reactor [kg/s] */
  delivered: number;
  pressure: number;
  turning: boolean;
}

export interface LimeInputs {
  vibrator: boolean;
  guillotine: boolean;
  aeration: boolean;
  lines: [LimeLineInputs, LimeLineInputs];
  /** vrachtwagen aangesloten en knijpklep open */
  truckConnected: boolean;
  pinch: boolean;
  /** instructeur: brugvorming in de silo (vibrator haalt niets) */
  bridging: boolean;
}

export interface LimeOut {
  siloKg: number;
  siloPct: number;
  hopperKg: number;
  hopperPct: number;
  lsl: boolean;
  lines: [LimeLineOut, LimeLineOut];
  delivered: number;
  truckKg: number;
  filling: number;
}

const line = (): LimeLineInputs => ({ blower: false, ejector: false, rotary: false, screw: false, speed: 0, block: false, jam: false });

export class LimeSystem {
  readonly inputs: LimeInputs = { vibrator: false, guillotine: false, aeration: false, lines: [line(), line()], truckConnected: false, pinch: false, bridging: false };
  readonly out: LimeOut;
  silo = 0;
  hopper = 0;
  truck = 0;
  private plug = [0, 0];

  constructor(readonly cfg: LimeCfg) {
    this.out = {
      siloKg: 0, siloPct: 0, hopperKg: 0, hopperPct: 0, lsl: true, delivered: 0, truckKg: 0, filling: 0,
      lines: [{ delivered: 0, pressure: 0, turning: false }, { delivered: 0, pressure: 0, turning: false }],
    };
  }

  init(siloKg: number, hopperFrac: number): void {
    this.silo = siloKg; this.hopper = hopperFrac * this.cfg.hopperCap; this.truck = 0; this.plug = [0, 0];
    this.update([0, 0], 0);
  }

  /** instructeur: vrachtwagen met kalk komt aan */
  truckArrives(): void { this.truck = this.cfg.truck; this.inputs.truckConnected = true; }

  step(dt: number): void {
    const c = this.cfg, i = this.inputs;
    // silovulling
    let filling = 0;
    if (i.truckConnected && i.pinch && this.truck > 0) {
      filling = Math.min(c.truckRate, this.truck / dt, (c.siloCap - this.silo) / dt);
      this.truck -= filling * dt; this.silo += filling * dt;
    }
    if (this.truck <= 0) i.truckConnected = false;
    // trechtervulling
    if (i.vibrator && i.guillotine && !i.bridging && this.silo > 0) {
      const r = Math.min(i.aeration ? c.vibRate : c.vibRateDry, this.silo / dt, (c.hopperCap - this.hopper) / dt);
      this.silo -= r * dt; this.hopper += r * dt;
    }
    // doseerlijnen
    const del: [number, number] = [0, 0];
    i.lines.forEach((L, k) => {
      const turning = L.rotary && !L.jam;
      const air = L.blower && L.ejector && !L.block;
      const q = L.screw && turning ? Math.min(c.screwMax * Math.max(0, Math.min(1, L.speed)), this.hopper / dt) : 0;
      this.hopper -= q * dt;
      // zonder lucht of tegen een verstopping loopt de leiding vol
      this.plug[k] = air ? Math.max(0, this.plug[k] - 0.5 * dt) : this.plug[k] + q * dt;
      del[k] = air ? q : 0;
      this.out.lines[k].turning = turning;
      this.out.lines[k].pressure = L.blower ? c.p0 + c.kLoad * del[k] + 40 * this.plug[k] + (L.block ? c.pBlock : 0) : 0;
    });
    this.update(del, filling);
  }

  private update(del: [number, number], filling: number): void {
    const c = this.cfg;
    Object.assign(this.out, {
      siloKg: this.silo, siloPct: (100 * this.silo) / c.siloCap, hopperKg: this.hopper, hopperPct: (100 * this.hopper) / c.hopperCap,
      lsl: this.hopper < c.lsl * c.hopperCap, delivered: del[0] + del[1], truckKg: this.truck, filling,
    });
    this.out.lines[0].delivered = del[0];
    this.out.lines[1].delivered = del[1];
  }
}
