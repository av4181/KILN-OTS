/**
 * Reststoffen achter het doekenfilter (Struga PD-0010 rev.02 "Reactor and residue"):
 *   T-10001 baghouse bottom ash hopper – ontvangt het filterstof van de BHF-transporteurs (PID 0011b) via draaischuif
 *           V-10003; LS-10001 (hoog) en LS-10002 (laag); elektrische verwarming E met TS-10001.
 *   F-10002 + V-10002: blaast residu (met onverbruikte kalk/soda) terug in R-10001 (via V-10102).
 *   F-10001 + V-10001: pneumatisch transport naar T-10002 fly ash storage silo.
 *   (De titelstrook noemt F-10001 de recirculatieblower, maar de leidingen en de interlocks – LSH-10003 op M-10004/M-10001,
 *   LSL-10002 op M-10005 – tonen F-10001 → silo en F-10002 → reactor; de OTS volgt de leidingen.)
 *   T-10002 – weging WT-10001, radar LT-10004, LS-10003 (hoog), filter met cleaning controller, uitlaad via
 *           de bodemontlader (M-10006/M-10007), V-10501, XV-10001 en de laadbalg (M-10008) naar een vrachtwagen.
 * Afmetingen staan niet op de P&ID (OTS-aannames in projects.ts). Alleen fysica: wat wanneer draait beslist het DCS.
 */
import { SOLIDS, solidsTotal, zeroSolids, type Solids } from './stream';

export interface ResidueCfg {
  hopperVolume: number; // m³
  bulkDensity: number; // kg/m³
  lsHigh: number; // % (LS-10001)
  lsLow: number; // % (LS-10002)
  recircRate: number; // kg/s via V-10001 bij volle schoepen
  transferRate: number; // kg/s via V-10002
  airRecirc: number; // kg/s F-10001
  airTransfer: number; // kg/s F-10002
  pRecirc0: number; // mbarg leeg transport
  pTransfer0: number;
  kLoad: number; // mbar per kg/s vaste stof
  siloVolume: number; // m³
  siloBulk: number; // kg/m³
  siloHigh: number; // % (LS-10003)
  loadRate: number; // kg/s uitladen
  truck: number; // kg per vrachtwagen
  heaterSet: number; // °C (TS-10001)
  uaHopper: number; // W/K
  heaterPower: number; // W
}

export interface ResidueInputs {
  /** draaischuiven / blowers draaien (DCS) */
  inlet: boolean; recircFeed: boolean; recircBlower: boolean; transferFeed: boolean; transferBlower: boolean;
  /** uitladen: bodemontlader, XV-10001 open en balg neer */
  loading: boolean;
  /** toerental draaischuif V-10002 (VSD, SIC-10002) 0…1 */
  recircSpeed: number;
  /** storingen (instructeur): verstopte leiding, vastgelopen draaischuif */
  blockRecirc: boolean; blockTransfer: boolean; jam: { recircFeed: boolean; transferFeed: boolean; inlet: boolean };
  tAmb: number;
}

export interface ResidueOut {
  hopperKg: number; hopperPct: number; lsHigh: boolean; lsLow: boolean; tHopper: number; heater: boolean;
  /** werkelijke stromen [kg/s] */
  inflow: number; recirc: number; transfer: number;
  /** samenstelling van het recirculatieresidu [kg/s per stof] voor de reactor */
  recircSolids: Solids;
  pRecirc: number; pTransfer: number; pHopper: number;
  siloKg: number; siloPct: number; siloHigh: boolean; truckKg: number; truckFull: boolean; loaded: number;
  /** draaischuif draait werkelijk (toerentalwachter) */
  turning: { recircFeed: boolean; transferFeed: boolean; inlet: boolean };
}

export class ResidueSystem {
  readonly inputs: ResidueInputs = {
    inlet: false, recircFeed: false, recircBlower: false, transferFeed: false, transferBlower: false, loading: false, recircSpeed: 1,
    blockRecirc: false, blockTransfer: false, jam: { recircFeed: false, transferFeed: false, inlet: false }, tAmb: 20,
  };
  readonly out: ResidueOut;
  /** trechterinhoud per stof [kg] */
  hopper: Solids = zeroSolids();
  silo = 0;
  truck = 0;
  t = 20;
  private plugR = 0;
  private plugT = 0;

  constructor(readonly cfg: ResidueCfg) {
    this.out = {
      hopperKg: 0, hopperPct: 0, lsHigh: false, lsLow: true, tHopper: 20, heater: false, inflow: 0, recirc: 0, transfer: 0,
      recircSolids: zeroSolids(), pRecirc: 0, pTransfer: 0, pHopper: 0, siloKg: 0, siloPct: 0, siloHigh: false, truckKg: 0, truckFull: false, loaded: 0,
      turning: { recircFeed: false, transferFeed: false, inlet: false },
    };
  }

  get capacity(): number { return this.cfg.hopperVolume * this.cfg.bulkDensity; }
  get siloCapacity(): number { return this.cfg.siloVolume * this.cfg.siloBulk; }

  /** begintoestand: trechter (fractie) met samenstelling comp (wordt genormaliseerd), silo [kg] */
  init(frac: number, comp: Partial<Solids>, siloKg: number, t: number): void {
    const tot = Object.values(comp).reduce((a, b) => a + (b ?? 0), 0) || 1;
    this.hopper = zeroSolids();
    for (const s of SOLIDS) this.hopper[s] = ((comp[s] ?? 0) / tot) * frac * this.capacity;
    this.silo = siloKg; this.truck = 0; this.t = t;
    this.plugR = 0; this.plugT = 0;
    this.update(0, 0, 0, 0);
  }

  /**
   * @param dt tijdstap [s]
   * @param fromFilter wat de filtertrechters afgeven [kg/s per stof] (alleen als V-10003 draait, zie DCS)
   * @param tIn temperatuur van het filterstof [°C]
   */
  step(dt: number, fromFilter: Solids, tIn: number): void {
    const c = this.cfg, i = this.inputs;
    const turning = { recircFeed: i.recircFeed && !i.jam.recircFeed, transferFeed: i.transferFeed && !i.jam.transferFeed, inlet: i.inlet && !i.jam.inlet };
    // instroom
    const inflow = turning.inlet ? solidsTotal(fromFilter) : 0;
    const m0 = solidsTotal(this.hopper);
    if (inflow > 0) for (const s of SOLIDS) this.hopper[s] += fromFilter[s] * dt;
    // uitstroom: draaischuif levert wat er is; zonder transportlucht of met een prop loopt de leiding vol
    const avail = solidsTotal(this.hopper);
    const fill = Math.min(1, avail / Math.max(1, 0.05 * this.capacity)); // schoepen vullen niet meer als de trechter bijna leeg is
    const flowR = turning.recircFeed ? c.recircRate * fill * Math.max(0, Math.min(1, i.recircSpeed)) : 0;
    const flowT = turning.transferFeed ? c.transferRate * fill : 0;
    const okR = i.recircBlower && !i.blockRecirc, okT = i.transferBlower && !i.blockTransfer;
    // prop: materiaal zonder lucht (of tegen een verstopping) – druk stijgt met de propmassa
    this.plugR = okR ? Math.max(0, this.plugR - 2 * dt) : this.plugR + flowR * dt;
    this.plugT = okT ? Math.max(0, this.plugT - 2 * dt) : this.plugT + flowT * dt;
    const recirc = okR ? flowR : 0, transfer = okT ? flowT : 0;
    const take = Math.min(avail, (flowR + flowT) * dt);
    const recircSolids = zeroSolids();
    if (avail > 0 && take > 0) {
      const f = take / avail;
      for (const s of SOLIDS) {
        const out = this.hopper[s] * f;
        this.hopper[s] -= out;
        if (flowR + flowT > 0) recircSolids[s] = ((out / dt) * recirc) / (flowR + flowT);
      }
    }
    // silo en uitladen
    this.silo += transfer * dt;
    let loaded = 0;
    if (i.loading && this.silo > 0 && this.truck < c.truck) {
      loaded = Math.min(c.loadRate, this.silo / dt, (c.truck - this.truck) / dt);
      this.silo -= loaded * dt;
      this.truck += loaded * dt;
    }
    if (!i.loading && this.truck >= c.truck) this.truck = 0; // volgende vrachtwagen
    this.silo = Math.min(this.silo, this.siloCapacity);
    // temperatuur van de trechter: menging met heet stof, verlies, verwarming (TS-10001)
    const heater = this.t < c.heaterSet;
    const cap = Math.max(200, solidsTotal(this.hopper)) * 900 + 2e6; // stof + staal [J/K]
    const q = inflow * 900 * (tIn - this.t) + c.uaHopper * (i.tAmb - this.t) + (heater ? c.heaterPower : 0);
    this.t += (q * dt) / cap;
    void m0;
    this.update(inflow, recirc, transfer, loaded, recircSolids, turning, heater);
  }

  private update(inflow: number, recirc: number, transfer: number, loaded: number, rs = zeroSolids(), turning = { recircFeed: false, transferFeed: false, inlet: false }, heater = false): void {
    const c = this.cfg, i = this.inputs;
    const kg = solidsTotal(this.hopper);
    const pct = (100 * kg) / this.capacity;
    const siloPct = (100 * this.silo) / this.siloCapacity;
    Object.assign(this.out, {
      hopperKg: kg, hopperPct: Math.min(100, pct), lsHigh: pct >= c.lsHigh, lsLow: pct <= c.lsLow, tHopper: this.t, heater,
      inflow, recirc, transfer, recircSolids: rs,
      pRecirc: i.recircBlower ? c.pRecirc0 + c.kLoad * recirc + 60 * this.plugR + (i.blockRecirc ? 600 : 0) : 0,
      pTransfer: i.transferBlower ? c.pTransfer0 + c.kLoad * transfer + 60 * this.plugT + (i.blockTransfer ? 700 : 0) : 0,
      // lekluchtstroom over de draaischuiven naar de trechter
      pHopper: 1 + (i.recircBlower && turning.recircFeed ? 3 : 0) + (i.transferBlower && turning.transferFeed ? 4 : 0),
      siloKg: this.silo, siloPct, siloHigh: siloPct >= c.siloHigh, truckKg: this.truck, truckFull: this.truck >= c.truck, loaded,
      turning,
    });
  }
}
