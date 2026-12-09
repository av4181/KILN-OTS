/**
 * Vlamtoestand van een gasbrander: waakvlam, hoofdvlam, stabiliteitsvenster en twee UV-scanners.
 *
 * Oorsprong: `Burner` uit thermal-oxidizer-ots (TO-101). De logica is ongewijzigd; alleen de invoer is omgezet naar de
 * thermo van dit model (brandstof als `ResolvedFuel` + kg/s, lucht in kmol/s droge lucht, temperaturen in °C), zodat het
 * hele procesmodel in één eenhedenstelsel rekent. De NO-berekening van TO-101 is weggelaten (niet gebruikt in de kiln).
 *
 *   φ = O2-behoefte brandstof / O2 in de branderlucht
 *   stabiel: genoeg brandstof (≥ minFire), φ_lean ≤ φ ≤ φ_rich, niet afgeblazen (of hete kamer)
 *   φ_lean schuift van koud (0,25) naar heet (0,06) tussen 600 en 1000 °C; een brandende waakvlam verbreedt het venster
 *   ontsteking: via de waakvlam (0,3 s) of door een hete kamer boven de zelfontbrandingstemperatuur (2 s, met marge)
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { NM3_PER_KMOL, clamp } from '../core/units';
import { rnd } from '../core/instruments';
import { I, addTo, airVec, hFlow, oxidize, solveT } from '../thermo/thermo';
import type { ResolvedFuel } from '../thermo/fuel';

export interface FlameCfg {
  /** ontwerpvermogen hoofdvlam [kW] (LHV) */
  designKW: number;
  /** ontwerp-luchtstroom door het register [kmol/s droge lucht] */
  designAir: number;
  /** minimaal waakvlamgas [kg/s] voor een stabiele waakvlam */
  pilotMin: number;
  /** minimale hoofdbrandstof als fractie van het ontwerpvermogen (turndown) */
  minFire?: number;
  phiLeanCold?: number;
  phiLeanHot?: number;
  phiRich?: number;
  /** afblazen bij koude kamer boven deze fractie van designAir */
  blowOff?: number;
  /** zelfontbrandingstemperatuur kamer [°C] */
  tAutoIgnition?: number;
  ignitionDelay?: number; // s
  /** vlamdetectie: 'uv2' = twee UV-scanners die waakvlam én hoofdvlam zien (TO-101);
   *  'ir+ion' = scanner A ziet enkel de hoofdvlam (IR/UV, BI-0x001), B is een ionisatiestaaf in de waakvlam (BA-0x001) */
  detection?: 'uv2' | 'ir+ion';
}

export interface FlameIn {
  fuel: ResolvedFuel; // brandstof van hoofd- en waakvlam
  mainKgs: number;
  pilotKgs: number;
  /** voorgemengde waakvlamlucht [kmol/s droge lucht] */
  pilotAirKmol: number;
  /** verbrandingslucht door het register [kmol/s droge lucht] */
  airKmol: number;
  airT: number; // °C
  igniter: boolean;
  zoneT: number; // °C temperatuur van de vlamzone (kamer / hete wand)
}

const O2_PER_KMOL_AIR = airVec(1)[I.O2];
/** O2-behoefte van een brandstofstroom [kmol O2/s] */
const o2Need = (f: ResolvedFuel, kgs: number): number => ((kgs * f.airStoichNm3) / NM3_PER_KMOL) * O2_PER_KMOL_AIR;

export class Flame implements Malfunctional {
  pilotFlame = false;
  mainFlame = false;
  /** UV-signalen 0..100 % van scanner A en B */
  scanners: [number, number] = [0, 0];
  phi = 0;
  firingKW = 0;
  /** adiabatische vlamtemperatuur (−10 % straling) [°C] */
  tFlame = 0;
  /** gebeurtenissen voor scenario/journal */
  events: string[] = [];
  readonly cfg: Required<FlameCfg>;
  // malfuncties
  igniterFail = false;
  scannerFail: [boolean, boolean] = [false, false];
  scannerStuck: [boolean, boolean] = [false, false];
  pilotPlugged = false;
  tipFouling = 0; // 0..1 verkleint het stabiliteitsvenster
  private ignT = 0;
  private mainT = 0;
  private noise = [0, 0];

  constructor(readonly tag: string, c: FlameCfg) {
    this.cfg = { minFire: 0.03, phiLeanCold: 0.25, phiLeanHot: 0.12, phiRich: 2.5, blowOff: 1.25, tAutoIgnition: 750, ignitionDelay: 1.0, detection: 'uv2', ...c };
  }

  step(dt: number, i: FlameIn): void {
    this.events = [];
    const c = this.cfg;
    const airFrac = i.airKmol / c.designAir;
    // waakvlam (voorgemengd met instrumentlucht)
    const pilotKgs = this.pilotPlugged ? 0 : i.pilotKgs;
    const needP = o2Need(i.fuel, pilotKgs);
    const phiP = needP > 0 ? needP / Math.max(i.pilotAirKmol * O2_PER_KMOL_AIR, 1e-12) : 0;
    const pilotOk = pilotKgs >= c.pilotMin && phiP >= 0.5 && phiP <= 1.8;
    if (this.pilotFlame && !pilotOk) { this.pilotFlame = false; this.events.push('pilot flame lost'); }
    if (!this.pilotFlame && pilotOk && i.igniter && !this.igniterFail) {
      this.ignT += dt;
      if (this.ignT >= c.ignitionDelay) { this.pilotFlame = true; this.events.push('pilot ignited'); }
    } else if (!i.igniter || !pilotOk) this.ignT = 0;

    // hoofdvlam
    const fuelKW = i.mainKgs * i.fuel.lhv;
    this.firingKW = this.mainFlame ? fuelKW : 0;
    const o2In = i.airKmol * O2_PER_KMOL_AIR;
    const need = o2Need(i.fuel, i.mainKgs);
    this.phi = o2In > 0 ? need / o2In : need > 0 ? 99 : 0;
    const hot = clamp((i.zoneT - 600) / 400, 0, 1);
    const lean0 = c.phiLeanCold + (c.phiLeanHot - c.phiLeanCold) * hot + 0.25 * this.tipFouling;
    const lean = this.pilotFlame ? Math.min(lean0, 0.08 + 0.25 * this.tipFouling) : lean0;
    const rich = c.phiRich * (1 - 0.4 * this.tipFouling);
    const enoughFuel = fuelKW >= c.minFire * c.designKW;
    const stable = enoughFuel && this.phi >= lean && this.phi <= rich && (airFrac <= c.blowOff || hot > 0.5);
    if (this.mainFlame && !stable) {
      this.mainFlame = false;
      this.events.push(enoughFuel ? (this.phi < lean ? `main flame lost (lean blow-out, φ=${this.phi.toFixed(2)})` : this.phi > rich ? `main flame lost (too rich, φ=${this.phi.toFixed(2)})` : 'main flame lost (blow-off)') : 'main flame out (fuel)');
    }
    if (!this.mainFlame && enoughFuel) {
      // nozzle-mix brander: aan de rand van de gasstraal is altijd een ontvlambaar mengsel (aardgas ≈ φ 0,5…1,7)
      const premixOk = (this.phi >= 0.5 && this.phi <= 1.7) || stable;
      const wellStable = this.phi >= 1.15 * lean && this.phi <= 0.85 * rich;
      const hotIgn = i.zoneT > c.tAutoIgnition && wellStable;
      const canIgnite = (this.pilotFlame && premixOk && stable) || hotIgn;
      if (canIgnite) {
        this.mainT += dt;
        if (this.mainT >= (this.pilotFlame ? 0.3 : 2)) {
          this.mainFlame = true;
          this.events.push(this.pilotFlame ? 'main flame ignited' : 'main flame re-ignited by hot chamber');
        }
      } else this.mainT = 0;
    } else this.mainT = 0;

    // vlamtemperatuur (diffusievlam: lokaal φ ≈ 0,9; 10 % straling uit de vlamkern)
    this.tFlame = i.zoneT;
    if (this.mainFlame && fuelKW > 0) {
      const f = i.fuel;
      const n = airVec(i.airKmol * Math.min(1, this.phi / 0.9));
      let h = hFlow(n, i.airT) + i.mainKgs * f.vol * f.qPyro;
      addTo(n, f.volProducts, i.mainKgs * f.vol);
      const q = oxidize(n, 1);
      h += q;
      this.tFlame = solveT(n, h - 0.1 * q, () => 0, 1800, -40, 2600);
    }

    // UV-scanners (elk met eigen ruis en kijkhoek)
    let base = 0;
    if (this.mainFlame) base = 55 + 35 * clamp(fuelKW / c.designKW, 0, 1);
    else if (this.pilotFlame && c.detection === 'uv2') base = 30;
    const ion = c.detection === 'ir+ion';
    for (const k of [0, 1] as const) {
      this.noise[k] += rnd() * 2 - this.noise[k] * 0.2;
      let sig = ion && k === 1 ? (this.pilotFlame ? 85 + this.noise[k] : 0) : base > 0 ? base * (k === 0 ? 1 : 0.92) + this.noise[k] : 0;
      if (this.scannerFail[k]) sig = 0;
      if (this.scannerStuck[k]) sig = 75;
      this.scanners[k] = clamp(sig, 0, 100);
    }
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'igniterFail', label: 'Igniter failure (no spark)', min: 0, max: 1, default: 0 },
      { id: 'scannerAFail', label: 'Flame scanner A failure (no signal)', min: 0, max: 1, default: 0 },
      { id: 'scannerAStuck', label: 'Flame scanner A stuck "flame on" (dangerous)', min: 0, max: 1, default: 0 },
      { id: 'scannerBFail', label: 'Flame scanner B failure (no signal)', min: 0, max: 1, default: 0 },
      { id: 'scannerBStuck', label: 'Flame scanner B stuck "flame on" (dangerous)', min: 0, max: 1, default: 0 },
      { id: 'pilotPlugged', label: 'Pilot nozzle plugged', min: 0, max: 1, default: 0 },
      { id: 'tipFouling', label: 'Burner tip fouling (narrow stability window)', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    const b = v >= 0.5;
    if (id === 'igniterFail') this.igniterFail = b;
    else if (id === 'scannerAFail') this.scannerFail[0] = b;
    else if (id === 'scannerAStuck') this.scannerStuck[0] = b;
    else if (id === 'scannerBFail') this.scannerFail[1] = b;
    else if (id === 'scannerBStuck') this.scannerStuck[1] = b;
    else if (id === 'pilotPlugged') this.pilotPlugged = b;
    else if (id === 'tipFouling') this.tipFouling = clamp(v, 0, 1);
  }
  getMalfunction(id: string): number {
    const m: Record<string, number> = {
      igniterFail: +this.igniterFail, scannerAFail: +this.scannerFail[0], scannerAStuck: +this.scannerStuck[0], scannerBFail: +this.scannerFail[1],
      scannerBStuck: +this.scannerStuck[1], pilotPlugged: +this.pilotPlugged, tipFouling: this.tipFouling,
    };
    return m[id] ?? 0;
  }
}
