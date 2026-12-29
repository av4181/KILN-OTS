/**
 * RotaryKilnPlant – koppelt alle procesmodules tot één installatie:
 *
 *   RAM-voeding ─┐                    ┌─ KBU (steunbrander kiln)            SBU ─┐  FGR boven ─┐  SCC-lansen ─┐
 *   lansen kiln ─┼─► ROTARY KILN ─────┼──► DC1 (kiln-uitlaat, SCA, FGR onder) ──► DC2 (branderzone) ──► SCC ──► ketel/RGR ─► ID-fan
 *   KCA + lekken ┘   (bed + gas + wand)└─ as ─► WAC (waterbad, ketting, container)        ▲ FGR-ventilator ◄──────────┘ (200 °C)
 *
 * Volgorde per stap: voeding → lansen → branders → kiln → DC1 → DC2 → SCC → WAC → drukken/debieten (impliciet netwerk)
 * → aandrijving → transmitters. De debieten uit het netwerk van de vorige stap voeden de verbranding (één stap vertraging,
 * dt ≤ 1 s); de massaproductie door verbranding gaat als bron terug naar de drukknopen.
 *
 * De operator/DCS praat uitsluitend via de tag-IO (`io`): AI/DI lezen, AO/DO schrijven – tags volgens de FD's van de referentie-installatie.
 */
import { Emissions } from './emissions';
import { FuelLibrary, gasKgsToNm3h, gasNm3hToKgs, type FuelSpec, type ResolvedFuel, DEFAULT_PYRO } from '../thermo/fuel';
import { RotaryKiln } from '../kiln/kiln';
import { GasZone, liquidToGas, gasFuelToGas, type GasIn } from '../gas/zone';
import { Wall } from '../kiln/wall';
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { Damper, Fan, GasNetwork, GasNode, Opening, Source } from '../gas/gasnet';
import { SupportBurner } from '../burner/supportBurner';
import { LiquidLance } from '../kiln/lance';
import { RamFeeder } from '../feed/ram';
import { WetAshConveyor } from '../kiln/wac';
import { KilnDrive } from '../kiln/drive';
import { Switch, Transmitter, trio } from '../core/instruments';
import {
  I,
  K,
  MW,
  SIGMA,
  addTo,
  airKgToKmolDry,
  airVec,
  chemFlow,
  density,
  hFlow,
  massFlow,
  mwMix,
  nm3h,
  total,
  vec,
  x as molFrac,
  type Vec,
} from '../thermo/thermo';
import { DESIGN, type Design } from './design';
import { SourceTracer } from './tracer';

export type IoKind = 'AI' | 'DI' | 'AO' | 'DO';
export interface IoPoint {
  tag: string;
  kind: IoKind;
  desc: string;
  unit?: string;
  get: () => number | boolean;
  set?: (v: number | boolean) => void;
}

const P0 = 101325;
const scaleVec = (v: Vec, f: number): Vec => {
  const o = vec();
  for (let i = 0; i < v.length; i++) o[i] = v[i] * f;
  return o;
};
const norm = (v: Vec): Vec => {
  const t = total(v);
  return t > 0 ? scaleVec(v, 1 / t) : airVec(1);
};

/** voedingsbron voor de kiln (RAM-feeder van de referentie-installatie of het voedingssysteem) */
export interface FeedSource {
  delivered: Map<string, number>;
  deliveredWater: number;
  airAv: number;
}
/** externe steunbrander die de KBU of SBU vervangt (B-02001 / B-04001, LFO-skid P&ID).
 *  airKgs = verbrandingslucht door de registerklep (FCV-05003 / FCV-06003) uit het gasnetwerk; het resultaat bevat
 *  brandstof + alle lucht, al verbrand. pilotAirKgs = perslucht (reiniging/waakvlam) die niet uit het netwerk komt. */
export interface FrontBurner {
  step(dt: number, i: { tFront: number; tWall: number; pKiln: number; airKgs: number; airT: number }): { gas: GasIn; airKgs: number; fuelKgs: number; qFire: number; pilotAirKgs: number; fuel?: ResolvedFuel };
}

export class RotaryKilnPlant {
  /** externe modules (configuratie); stap() roept ext.feed NIET aan – de eigenaar doet dat vóór plant.step */
  readonly ext: { feed?: FeedSource; burner?: FrontBurner; sccBurner?: FrontBurner } = {};
  readonly d: Design;
  readonly fuels: FuelLibrary;
  t = 0; // s simulatietijd
  // ── units ──
  readonly kiln: RotaryKiln;
  readonly dc1: GasZone;
  readonly dc2: GasZone;
  readonly scc: GasZone;
  readonly ram: RamFeeder;
  readonly wac: WetAshConveyor;
  readonly drive: KilnDrive;
  readonly kbu: SupportBurner;
  readonly sbu: SupportBurner;
  readonly lances: LiquidLance[];
  /** afvalgas naar de SCC: on/off + regelklep (fractie van max) */
  wasteGas = { hv: false, fv: 0, kgs: 0 };
  // ── gasnetwerk ──
  readonly net = new GasNetwork('FLUE-GAS');
  readonly atm: GasNode;
  readonly nKiln: GasNode;
  readonly nDc: GasNode;
  readonly nScc: GasNode;
  readonly nIdf: GasNode;
  /** ketelui­tlaat = inlaat rookgasreiniging */
  readonly nBoil: GasNode;
  readonly nKca: GasNode;
  readonly nSca: GasNode;
  readonly nFgr: GasNode;
  readonly nFgrSuc: GasNode;
  readonly nKbu: GasNode;
  readonly nSbu: GasNode;
  readonly fKca: Fan;
  readonly fSca: Fan;
  readonly fFgr: Fan;
  readonly fIdf: Fan;
  readonly fKbu: Fan;
  readonly fSbu: Fan;
  readonly fSeal: Fan;
  /** afdichtingsluchtheader na F-02002 */
  readonly nSeal: GasNode;
  readonly tv2304: Damper;
  readonly hv2313: Damper;
  readonly hv2820: Damper;
  readonly tv2308: Damper;
  readonly tv2312: Damper;
  readonly oSealIn: Opening;
  readonly oSealOut: Opening;
  readonly oRam: Opening;
  readonly oKiln: Opening;
  /** secundaire lucht naar de nozzles van de SCC (TCV-04001, FO) */
  readonly oScaNz: Damper;
  /** noodschoorsteen bovenaan de SCC (XV-04001, emergency release) */
  readonly xvRelease: Damper;
  readonly oSealAir: Opening;
  /** registerkleppen verbrandingslucht steunbranders (FCV-05003 / FCV-06003, FO) */
  readonly oKbuReg: Damper;
  readonly oSbuReg: Damper;
  readonly oWac: Opening;
  readonly oDcScc: Opening;
  readonly oDown: Opening;
  /** rookgasreiniging (ketelui­tlaat → inlaat ID-fan): vaste weerstand, of door de controller bijgesteld uit het FGT-model */
  readonly oFgt: Opening;
  /** massa die de rookgasreiniging toevoegt (verdampt water, transport- en verstuivingslucht) [kg/s] */
  readonly sFgt: Source;
  /** gas aan de ID-fan (na de natte wassing) als een FGT-model gekoppeld is; anders null (= ketelui­tlaatgas) */
  idfGas: { t: number; mw: number } | null = null;
  readonly sKiln: Source;
  readonly sDc: Source;
  // ── afgeleide toestand ──
  /** samenstelling van het rookgas stroomafwaarts (genormaliseerd) – voor FGR */
  private fgComp: Vec = airVec(1);
  /** molfractie NOx (als NO) in het rookgas stroomafwaarts, zelfde eerste orde als fgComp (voor de rookgasreiniging) */
  fgXNOx = 0;
  noseT = 20; // °C temperatuur kiln-neus/afdichting (malfunctie: geen afdichtingslucht)
  /** rookgastemperatuur na de ketel [°C]: standaard het ontwerpgetal; met een gekoppeld ketelmodel  zet de
   *  eigenaar dit na elke ketelstap (één stap vertraging) */
  boilerOutT: number;
  /** samenstelling van het rookgas naar de ketel (genormaliseerd, eerste orde) */
  get flueComp(): Vec {
    return this.fgComp;
  }
  /** cumulatieven voor balans en KPI's */
  readonly acc = { fuelIn: 0, ashChem: 0, dripsScc: 0 };
  /** energie-audit [kJ] sinds resetAudit(): in = LHV brandstoffen + voelbare warmte lucht/stoom/FGR, uit = SCC-uitlaat
   *  (voelbaar + chemisch) + mantelverliezen + as (voelbaar + chemisch) + straling naar de WAC; opslag = wanden + bed */
  readonly audit = { in: 0, out: 0, store0: 0, t0: 0 };
  /** thermisch vermogen van de ingaande brandstoffen [kW], 20-min-gemiddelde (REJECTFEED_20MINAVERAGE) */
  thermalInput = 0;
  thermalInputAvg = 0;
  solidFeedAvg = 0; // kg/h
  /** gasanalyse kiln-/SCC-uitlaat, NOx, RAM-ladingen en bodemas (emissions.ts) */
  readonly emis = new Emissions();
  /** herkomst van het rookgas per afvalstroom (Cl, S, F, N, as, warmte) */
  readonly tracer = new SourceTracer();
  // ── instrumenten ──
  readonly tx = new Map<string, Transmitter>();
  readonly sw = new Map<string, Switch>();
  readonly io = new Map<string, IoPoint>();

  constructor(design: Design = DESIGN, fuels?: FuelSpec[]) {
    this.d = design;
    const d = design;
    this.boilerOutT = d.boilerOutT;
    this.fuels = new FuelLibrary(fuels);
    const tA = d.ambientT;
    this.kiln = new RotaryKiln(d.kiln, tA);
    const mkWall = (a: number): Wall => new Wall(a, d.zones.layers, 'vertical', 1.25, tA);
    this.dc1 = new GasZone(d.zones.dc1, mkWall(d.zones.dc1.wallArea), tA);
    this.dc2 = new GasZone(d.zones.dc2, mkWall(d.zones.dc2.wallArea), tA);
    this.scc = new GasZone(d.zones.scc, mkWall(d.zones.scc.wallArea), tA);
    this.ram = new RamFeeder();
    this.ram.feedKgh = d.ram.feedKgh;
    this.ram.blend = { ...d.ram.blend };
    this.ram.bulk = (id) => (this.fuels.has(id) ? this.fuels.get(id).density : 400);
    this.wac = new WetAshConveyor();
    this.drive = new KilnDrive(d.kiln.rpmMax);
    const ng = (): ResolvedFuel => this.fuels.get(d.burners.fuelId);
    this.kbu = new SupportBurner(d.burners.kbu, ng);
    this.sbu = new SupportBurner(d.burners.sbu, ng);
    this.lances = d.lances.map((c) => new LiquidLance(c));

    // ── gasnetwerk ──
    const net = this.net;
    const v = d.volumes;
    this.atm = net.addNode(new GasNode('ATM', P0, 1, density(28.85, tA)));
    this.atm.fixed = true;
    const node = (tag: string, vol: number, rho = 1.2): GasNode => net.addNode(new GasNode(tag, P0, vol, rho));
    this.nKiln = node('KILN', v.kiln);
    this.nDc = node('DC', v.dc);
    this.nScc = node('SCC', v.scc);
    this.nIdf = node('IDF', v.idf, 0.74);
    this.nBoil = node('BOIL.OUT', 150, 0.55);
    this.nKca = node('KCA.HDR', v.kcaHdr);
    this.nSca = node('SCA.HDR', v.scaHdr);
    this.nFgr = node('FGR.HDR', v.fgrHdr, 0.74);
    this.nFgrSuc = node('FGR.SUC', v.fgrSuc, 0.74);
    this.nKbu = node('KBU.HDR', v.kbuHdr);
    this.nSbu = node('SBU.HDR', v.sbuHdr);
    const add = <T extends Fan | Damper | Opening | Source>(e: T, from: GasNode, to: GasNode): T => {
      e.connect(from, to);
      return net.addElement(e);
    };
    const av = d.av;
    this.fKca = add(new Fan('145M007.1', d.fans.kca), this.atm, this.nKca);
    this.tv2304 = add(new Damper('145TV-2304', { avMax: av.kcaDamper, avSeries: av.kcaSlot, strokeTime: 20, failPos: 1, avMin: 0.005 }), this.nKca, this.nKiln);
    this.oSealIn = add(new Opening('SEAL.IN', av.sealIn), this.atm, this.nKiln);
    this.oRam = add(new Opening('RAM.DOOR', 0), this.atm, this.nKiln);
    this.fKbu = add(new Fan('145M005.1', d.fans.kbu), this.atm, this.nKbu);
    this.oKbuReg = add(new Damper('KBU.REG', { avMax: av.burnerRegister, strokeTime: 8, failPos: 1, avMin: 0.0015 }), this.nKbu, this.nKiln);
    this.oKbuReg.cmd = 1;
    this.oKbuReg.pos = 1;
    this.oKiln = add(new Opening('KILN.OUT', av.kilnOutlet), this.nKiln, this.nDc);
    this.oSealOut = add(new Opening('SEAL.OUT', av.sealOut), this.atm, this.nDc);
    const sealHdr = (this.nSeal = node('SEAL.HDR', 0.5));
    this.fSeal = add(new Fan('145M008.1', d.fans.seal), this.atm, sealHdr);
    this.oSealAir = add(new Opening('SEAL.AIR', av.sealAir), sealHdr, this.nDc);
    this.fSca = add(new Fan('145M013.1', d.fans.sca), this.atm, this.nSca);
    this.oScaNz = add(new Damper('SCA.NOZZLES', { avMax: av.scaNozzles, strokeTime: 10, failPos: 1, avMin: 0.004 }), this.nSca, this.nDc);
    this.oScaNz.cmd = 1;
    this.oScaNz.pos = 1;
    this.hv2313 = add(new Damper('145HV-2313', { avMax: av.scaBypass, strokeTime: 3, onOff: true, failPos: 0 }), this.nSca, this.nDc);
    this.fSbu = add(new Fan('145M017.1', d.fans.sbu), this.atm, this.nSbu);
    this.oSbuReg = add(new Damper('SBU.REG', { avMax: av.burnerRegister, strokeTime: 8, failPos: 1, avMin: 0.0015 }), this.nSbu, this.nDc);
    this.oSbuReg.cmd = 1;
    this.oSbuReg.pos = 1;
    this.oWac = add(new Opening('WAC.SEAL', 0), this.atm, this.nDc);
    this.oDcScc = add(new Opening('DC.SCC', av.dcToScc), this.nDc, this.nScc);
    this.oDown = add(new Opening('BOILER', av.boiler ?? av.downstream * Math.SQRT2), this.nScc, this.nBoil);
    this.oFgt = add(new Opening('FGT', av.fgt ?? av.downstream * Math.SQRT2), this.nBoil, this.nIdf);
    this.sFgt = add(new Source('FGT.GAIN'), this.atm, this.nIdf);
    this.xvRelease = add(new Damper('SCC.RELEASE', { avMax: av.emergencyRelease ?? 1.2, strokeTime: 3, onOff: true, failPos: 0 }), this.nScc, this.atm);
    this.fIdf = add(new Fan('145M112.1', d.fans.idf), this.nIdf, this.atm);
    this.hv2820 = add(new Damper('145HV-2820', { avMax: av.fgrShutoff, strokeTime: 15, onOff: true, failPos: 0, avMin: 1e-4 }), this.nBoil, this.nFgrSuc);
    this.fFgr = add(new Fan('145M014.1', d.fans.fgr), this.nFgrSuc, this.nFgr);
    this.tv2308 = add(new Damper('145TV-2308', { avMax: av.fgrLower, strokeTime: 20, failPos: 0, avMin: 0.002 }), this.nFgr, this.nDc);
    this.tv2312 = add(new Damper('145TV-2312', { avMax: av.fgrUpper, strokeTime: 20, failPos: 0, avMin: 0.002 }), this.nFgr, this.nDc);
    this.sKiln = add(new Source('KILN.GEN'), this.atm, this.nKiln);
    this.sDc = add(new Source('DC.GEN'), this.atm, this.nDc);
    this.buildInstruments();
    this.buildIo();
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // brandstoffen: samenstelling aanpassen tijdens de simulatie
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  /** afgeleide brandstof voor druppels uit een lans (vloeistofkinetiek) */
  private dripCache = new Map<string, { v: number; f: ResolvedFuel }>();
  poolFuel = (id: string): ResolvedFuel => {
    if (id.endsWith('~drip')) {
      const base = id.slice(0, -5);
      const c = this.dripCache.get(base);
      if (c && c.v === this.fuels.version) return c.f;
      const f = { ...this.fuels.get(base), pyro: DEFAULT_PYRO.liquid };
      this.dripCache.set(base, { v: this.fuels.version, f });
      return f;
    }
    return this.fuels.get(id);
  };

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // stap
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  step(dt: number): void {
    const d = this.d;
    const tA = d.ambientT;
    // ── 1. RAM-voeding (of extern voedingssysteem, bv. deze installatie) ──
    const feed: FeedSource = this.ext.feed ?? this.ram;
    if (!this.ext.feed) this.ram.step(dt);
    let solidKg = 0;
    let solidKw = 0;
    for (const [id, kg] of feed.delivered) {
      if (kg <= 0) continue;
      const f = this.fuels.get(id);
      this.kiln.addSolid(f, kg, tA, 0);
      this.emis.addAsh(f, kg);
      this.tracer.add(id, f, kg / dt);
      solidKg += kg;
      solidKw += (kg * f.lhv) / dt;
    }
    if (feed.deliveredWater > 0) {
      this.kiln.addSolid(WATER, feed.deliveredWater, tA, 0, 'WATER');
      this.audit.in += WATER.lhv * feed.deliveredWater;
    }
    this.oRam.av = feed.airAv;
    this.emis.feedTick(dt, feed.delivered, this.t);
    let nKiln = 0; // brandstof-N naar de kiln-gasfase (lansen, brander) [kmol/s]
    let nScc = 0;

    // ── 2. lansen ──
    const kilnFront: GasIn[] = [];
    const dc2In: GasIn[] = [];
    let liqKw = 0;
    let dcGenKgs = 0;
    for (const l of this.lances) {
      const chamberP = l.cfg.target === 'kiln' ? this.nKiln.p : this.nDc.p;
      l.step(dt, chamberP);
      if (l.atomKgs > 0) {
        // geregelde vernevelingslucht (perslucht, niet uit het gasnetwerk)
        const na = airVec(airKgToKmolDry(l.atomKgs));
        const g = { n: na, h: hFlow(na, tA) };
        if (l.cfg.target === 'kiln') kilnFront.push(g);
        else {
          dc2In.push(g);
          dcGenKgs += l.atomKgs;
        }
      }
      if (l.kgs <= 0) continue;
      const f = this.fuels.get(l.cfg.fuelId);
      liqKw += l.kgs * f.lhv;
      this.tracer.add(f.spec.id, f, l.kgs);
      const atom = l.cfg.atomizing ? l.quality : 0;
      const gasPart = l.kgs * atom;
      const dripPart = l.kgs - gasPart;
      if (l.cfg.target === 'kiln') {
        if (gasPart > 0) kilnFront.push(liquidToGas(f, gasPart, f.T));
        nKiln += (gasPart * f.w.N) / 14.007;
        if (dripPart > 0) {
          this.kiln.addSolid(f, dripPart * dt, f.T, 0, l.cfg.atomizing ? `${f.spec.id}~drip` : f.spec.id);
          this.emis.addAsh(f, dripPart * dt, l.cfg.atomizing ? `${f.spec.id}~drip` : f.spec.id);
        }
      } else {
        nScc += (gasPart * f.w.N) / 14.007;
        if (gasPart > 0) {
          dc2In.push(liquidToGas(f, gasPart, f.T));
          dcGenKgs += gasPart * (1 - f.w.ash);
        }
        if (dripPart > 0) this.acc.dripsScc += dripPart * dt;
      }
    }
    // afvalgas → DC2
    {
      const f = this.fuels.get(d.wasteGas.fuelId);
      const kgsMax = gasNm3hToKgs(f, d.wasteGas.maxNm3h);
      const target = this.wasteGas.hv ? Math.max(0, Math.min(1, this.wasteGas.fv)) * kgsMax : 0;
      this.wasteGas.kgs += (target - this.wasteGas.kgs) * Math.min(1, dt / 5);
      if (this.wasteGas.kgs > 1e-6) {
        dc2In.push(gasFuelToGas(f, this.wasteGas.kgs));
        dcGenKgs += this.wasteGas.kgs;
        liqKw += this.wasteGas.kgs * f.lhv;
      }
    }

    // ── 3. branders (lucht uit het netwerk van de vorige stap) ──
    this.kbu.airKgs = Math.max(0, this.oKbuReg.m);
    this.sbu.airKgs = Math.max(0, this.oSbuReg.m);
    const kcaT0 = tA + this.fanHeat(this.fKca) + d.kcaPreheat * Math.min(1, this.kiln.walls[0].tFace / 600);
    let kbuGas: GasIn;
    let kbuQFire: number;
    let kbuFuelKgs: number;
    const ng = this.fuels.get(d.burners.fuelId);
    let kbuFuel = ng;
    if (this.ext.burner) {
      // externe frontbrander (B-02001): eigen ventilator F-05001, lucht door FCV-05003 (zit al in o.gas);
      // perslucht van reiniging/waakvlam zit ook in o.gas → via kilnGen in de massaproductie
      const kbuT = tA + this.fanHeat(this.fKbu);
      const o = this.ext.burner.step(dt, { tFront: this.kiln.Tg[0], tWall: this.kiln.walls[0].tFace, pKiln: this.nKiln.p, airKgs: Math.max(0, this.oKbuReg.m), airT: kbuT });
      kbuGas = o.gas;
      kbuQFire = o.qFire;
      kbuFuelKgs = o.fuelKgs;
      kbuFuel = o.fuel ?? ng;
    } else {
      kbuGas = this.kbu.step(dt, this.kiln.Tg[0], this.nKiln.p, tA);
      kbuQFire = this.kbu.qFire;
      kbuFuelKgs = this.kbu.mainKgs + this.kbu.pilotKgs;
    }
    let sbuGas: GasIn;
    let sbuQFire: number;
    let sbuFuelKgs: number;
    let sbuFuel = ng;
    let sbuExtraKgs = 0; // massa die niet uit het netwerk komt (brandstof + perslucht)
    if (this.ext.sccBurner) {
      const sbuT = tA + this.fanHeat(this.fSbu);
      const o = this.ext.sccBurner.step(dt, { tFront: this.dc2.T, tWall: this.dc2.wall.tFace, pKiln: this.nDc.p, airKgs: Math.max(0, this.oSbuReg.m), airT: sbuT });
      sbuGas = o.gas;
      sbuQFire = o.qFire;
      sbuFuelKgs = o.fuelKgs;
      sbuFuel = o.fuel ?? ng;
      sbuExtraKgs = o.fuelKgs + o.pilotAirKgs;
    } else {
      sbuGas = this.sbu.step(dt, this.dc2.T, this.nDc.p, tA);
      sbuQFire = this.sbu.qFire;
      sbuFuelKgs = this.sbu.mainKgs + this.sbu.pilotKgs;
      sbuExtraKgs = sbuFuelKgs;
    }
    const burnerKw = kbuFuelKgs * kbuFuel.lhv + sbuFuelKgs * sbuFuel.lhv;

    // ── 4. kiln ──
    const airIn = (kgs: number, t: number): GasIn => {
      const n = airVec(airKgToKmolDry(Math.max(0, kgs)));
      return { n, h: hFlow(n, t) };
    };
    const kcaT = kcaT0;
    kilnFront.push(airIn(Math.max(0, this.tv2304.m), kcaT));
    kilnFront.push(airIn(this.oSealIn.m, tA));
    kilnFront.push(airIn(this.oRam.m, tA));
    kilnFront.push(kbuGas);
    const front: GasIn = { n: vec(), h: 0 };
    for (const g of kilnFront) {
      addTo(front.n, g.n);
      front.h += g.h;
    }
    const airMassKiln = Math.max(0, this.tv2304.m) + Math.max(0, this.oSealIn.m) + Math.max(0, this.oRam.m) + Math.max(0, this.oKbuReg.m);
    this.kiln.step(dt, front, this.fuels, this.poolFuel);
    // warmteontwikkeling in de kiln (brander + gasfase + char op het bed) en rookgas dat bij overdruk naar buiten lekt
    this.kilnReleaseKw = kbuQFire + this.kiln.qRx + this.kiln.qBedChar;
    this.fugitiveKgh = 3600 * (Math.max(0, -this.oSealIn.m) + Math.max(0, -this.oRam.m));
    const kilnGen = massFlow(this.kiln.gasOut) - airMassKiln;

    // ── 5. ontslakkingskamer onder (DC1) ──
    const kOut = Math.max(0, this.oKiln.m);
    const kMass = massFlow(this.kiln.gasOut);
    const fK = kMass > 1e-9 ? Math.min(3, kOut / kMass) : 0;
    const dc1In: GasIn[] = [{ n: scaleVec(this.kiln.gasOut, fK), h: this.kiln.hOut * fK }];
    const scaT = tA + this.fanHeat(this.fSca);
    dc1In.push(airIn(this.oScaNz.m + this.hv2313.m, scaT));
    dc1In.push(airIn(this.oSealOut.m, tA));
    dc1In.push(airIn(this.oSealAir.m, tA + 40));
    dc1In.push(airIn(this.oWac.m, tA));
    const fgrKmol = (kg: number): Vec => scaleVec(this.fgComp, Math.max(0, kg) / mwMix(this.fgComp));
    const fgrT = this.boilerOutT + this.fanHeat(this.fFgr);
    const fgrLow = fgrKmol(this.tv2308.m);
    dc1In.push({ n: fgrLow, h: hFlow(fgrLow, fgrT) });
    if (this.wac.steamKgs > 0) {
      const st = vec();
      st[I.H2O] = this.wac.steamKgs / MW.H2O;
      dc1In.push({ n: st, h: hFlow(st, 100) });
      dcGenKgs += this.wac.steamKgs;
    }
    const wacArea = this.wac.cfg.openArea;
    const wacT = this.wac.T;
    this.dc1.step(dc1In, dt, this.nDc.p, (t) => SIGMA * 0.6 * wacArea * (K(t) ** 4 - K(wacT) ** 4));
    // voelbare warmte van alles wat geen kiln-gas is (lucht, lekken, FGR, stoom) → audit
    let hSens = 0;
    for (const g of dc1In.slice(1)) hSens += g.h;
    for (const g of kilnFront) if (g !== kbuGas) hSens += g.h;

    // ── 6. DC2 (branderzone) ──
    dc2In.push({ n: this.dc1.out, h: this.dc1.hOut });
    dc2In.push(sbuGas);
    dcGenKgs += sbuExtraKgs;
    const fgrUp = fgrKmol(this.tv2312.m);
    dc2In.push({ n: fgrUp, h: hFlow(fgrUp, fgrT) });
    this.dc2.step(dc2In, dt, this.nDc.p);
    hSens += hFlow(fgrUp, fgrT) + sbuGas.h - sbuQFire + kbuGas.h - kbuQFire;

    // ── 7. SCC (effectieve zone) ──
    const sOut = Math.max(0, this.oDcScc.m);
    const dMass = massFlow(this.dc2.out);
    const fD = dMass > 1e-9 ? Math.min(3, sOut / dMass) : 0;
    this.scc.step([{ n: scaleVec(this.dc2.out, fD), h: this.dc2.hOut * fD }], dt, this.nScc.p);
    {
      let ashInv = 0;
      for (let i = 0; i < this.kiln.ash.length; i++) ashInv += this.kiln.ash[i];
      const lfoK = kbuFuel.spec.id === 'LFO' ? kbuFuelKgs : 0;
      const lfoS = sbuFuel.spec.id === 'LFO' ? sbuFuelKgs : 0;
      this.tracer.add(kbuFuel.spec.id, kbuFuel, kbuFuelKgs, lfoK > 0);
      this.tracer.add(sbuFuel.spec.id, sbuFuel, sbuFuelKgs, lfoS > 0);
      this.tracer.step(dt);
      this.emis.update(dt, {
        kilnGas: this.kiln.gasOut, sccGas: this.scc.out,
        nKiln: nKiln + this.kiln.nRelease + (kbuFuelKgs * kbuFuel.w.N) / 14.007,
        nScc: nScc + (sbuFuelKgs * sbuFuel.w.N) / 14.007,
        lfoKiln: lfoK, lfoScc: lfoS, ash: this.kiln.ashOut, ashInventory: ashInv,
      });
    }
    if (total(this.scc.out) > 1e-9) {
      // samenstelling stroomafwaarts: eerste orde (ketel/RGR-volume)
      const target = norm(this.scc.out);
      const a = Math.min(1, dt / 20);
      for (let i = 0; i < target.length; i++) this.fgComp[i] += a * (target[i] - this.fgComp[i]);
      this.fgXNOx += a * (this.emis.noScc / total(this.scc.out) - this.fgXNOx);
    }

    // ── 8. WAC ──
    const ao = this.kiln.ashOut;
    this.wac.step(dt, ao.ash + ao.char + ao.org, ao.slag, ao.T, this.dc1.T);
    this.oWac.av = this.wac.airAv;
    this.acc.ashChem += ao.qChem * dt;

    // ── 9. drukknopen: dichtheden en bronnen ──
    const pk = this.nKiln.p;
    this.nKiln.rho = density(mwMix(this.kiln.gasOut), this.kiln.Tg[this.kiln.n - 1], pk);
    this.nDc.rho = density(mwMix(this.dc2.out), this.dc2.T, this.nDc.p);
    this.nScc.rho = density(mwMix(this.scc.out), this.scc.T, this.nScc.p);
    const mwFg = mwMix(this.fgComp);
    const rhoBo = density(mwFg, this.boilerOutT, this.nBoil.p);
    this.nBoil.rho = rhoBo;
    const ig = this.idfGas;
    this.nIdf.rho = ig ? density(ig.mw, ig.t, this.nIdf.p) : rhoBo;
    this.oFgt.rhoOverride = ig ? (rhoBo + this.nIdf.rho) / 2 : null;
    this.nFgr.rho = density(mwFg, fgrT, this.nFgr.p);
    this.nFgrSuc.rho = rhoBo;
    this.oDown.rhoOverride = density(mwFg, (this.scc.T + this.boilerOutT) / 2, this.nBoil.p);
    this.sKiln.mSet = Math.max(-5, kilnGen);
    this.sDc.mSet = dcGenKgs;
    this.net.step(dt);
    for (const f of [this.fKca, this.fSca, this.fFgr, this.fIdf, this.fKbu, this.fSbu, this.fSeal]) f.post();

    // ── 10. aandrijving en neus ──
    this.drive.step(dt, this.kiln.torque);
    this.kiln.rpm = this.drive.rpm;
    const sealOk = this.oSealAir.m > 0.2;
    const noseTarget = sealOk ? 120 + 0.12 * this.dc1.T : 0.75 * this.dc1.T;
    this.noseT += (noseTarget - this.noseT) * Math.min(1, dt / 600);

    // ── 11. KPI's ──
    this.thermalInput = solidKw + liqKw + burnerKw;
    const a20 = Math.min(1, dt / 1200);
    this.thermalInputAvg += a20 * (this.thermalInput - this.thermalInputAvg);
    this.solidFeedAvg += a20 * ((solidKg / dt) * 3600 - this.solidFeedAvg);
    this.acc.fuelIn += this.thermalInput * dt;
    {
      // brander-enthalpie: kbuGas.h = lucht + sluitterm + vlamwarmte; de LHV van het gas zit al in burnerKw
      const pyroB = kbuFuelKgs * kbuFuel.vol * kbuFuel.qPyro + sbuFuelKgs * sbuFuel.vol * sbuFuel.qPyro;
      this.audit.in += (this.thermalInput + hSens - pyroB) * dt;
      const ao2 = this.kiln.ashOut;
      const ashH = (ao2.ash * 0.95 + ao2.char * 1.1 + ao2.org * 1.7) * (ao2.T - 25) + ao2.qChem + ao2.water * (4.18 * (ao2.T - 25) - 2442);
      const losses = this.kiln.qWallLoss + this.dc1.wall.qLoss + this.dc2.wall.qLoss + this.scc.wall.qLoss;
      this.audit.out += (this.scc.hOut + this.scc.qChemOut + losses + ashH + this.dc1.qExtra) * dt;
    }
    this.t += dt;
    this.updateInstruments(dt);
  }

  /** temperatuurstijging over een ventilator [K] */
  private fanHeat(f: Fan): number {
    const rho = 1.2;
    return f.speed > 0.02 ? Math.max(0, (f.to.p - f.from.p) / (rho * 1005)) : 0;
  }

  /** simuleer t seconden met vaste stap */
  run(seconds: number, dt = 1, each?: (p: RotaryKilnPlant) => void): void {
    const n = Math.round(seconds / dt);
    for (let k = 0; k < n; k++) {
      each?.(this);
      this.step(dt);
    }
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // KPI's (true values, voor instructeur en tests)
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  get kpi() {
    const s = this.scc.out;
    const tot = total(s);
    const ppm = (sp: number): number => (tot > 0 ? (1e6 * s[sp]) / tot : 0);
    const lel = (n: Vec): number => 100 * (molFrac(n, 'CH4') / 0.044 + molFrac(n, 'CO') / 0.109 + molFrac(n, 'H2') / 0.04);
    return {
      t: this.t,
      thermalMW: this.thermalInput / 1000,
      thermalMWavg: this.thermalInputAvg / 1000,
      kilnFrontT: this.kiln.Tg[0],
      kilnOutT: this.kiln.Tg[this.kiln.n - 1],
      kilnWallMean: this.kiln.wallMean,
      kilnO2: this.kiln.o2Out,
      kilnCOppm: this.kiln.coOut,
      kilnLambda: this.kiln.lambdaOut,
      kilnChemOutMW: this.kiln.chemOut / 1000,
      kilnMode: this.kiln.lambdaOut < 1 ? 'REDU' : 'OXI',
      holdup: this.kiln.holdup,
      /** Brunner-vullingsgraad op basis van het gevoede volume (100·F·τ/V), zoals in de ontwerprichtlijn */
      holdingRateBrunner: this.holdingRateBrunner,
      residenceMin: this.kiln.residenceMin,
      flameFront: this.kiln.flameFront,
      dc1T: this.dc1.T,
      dc2T: this.dc2.T,
      sccT: this.scc.T,
      sccO2wet: tot > 0 ? (100 * s[I.O2]) / tot : 0,
      sccCOppm: ppm(I.CO),
      sccResidence: this.scc.residence,
      flueNm3h: nm3h(tot),
      kilnPressure: this.nKiln.mbarg,
      dcPressure: this.nDc.mbarg,
      kcaNm3h: this.flowNm3h(this.tv2304.m),
      scaNm3h: this.flowNm3h(this.oScaNz.m + this.hv2313.m),
      fgrNm3h: this.fgrNm3h,
      leakNm3h: this.flowNm3h(this.oSealIn.m + this.oSealOut.m + this.oRam.m + this.oWac.m),
      lelKiln: this.kiln.Tg[0] < 600 ? lel(this.kiln.gasOut) : 0,
      lelScc: this.scc.T < 600 ? lel(s) : 0,
      wacLevel: this.wac.level,
      ashLOI: this.ashLOI,
      shellMaxT: Math.max(...this.kiln.walls.map((w) => w.tShell)),
      noseT: this.noseT,
    };
  }
  private flowNm3h(kgs: number): number {
    return nm3h(airKgToKmolDry(Math.max(0, kgs)) * 1.01);
  }
  get fgrNm3h(): number {
    return nm3h(Math.max(0, this.fFgr.m) / mwMix(this.fgComp));
  }
  get holdingRateBrunner(): number {
    let v = 0; // m³/min
    const tot = Object.values(this.ram.blend).reduce((a, b) => a + b, 0) || 1;
    for (const [id, f] of Object.entries(this.ram.blend)) if (this.fuels.has(id)) v += (this.solidFeedAvg * f) / tot / this.fuels.get(id).density / 60;
    const tau = this.kiln.residenceMin;
    return isFinite(tau) ? (100 * v * tau) / this.kiln.volume : 0;
  }
  /** wettelijke verblijftijd: ≥ 2 s boven 850 °C (1100 °C bij > 1 % Cl in het gevaarlijk afval) in de SCC-effectieve zone */
  sccCompliant(minT = 850): boolean {
    return this.scc.T >= minT && this.scc.residence >= 2;
  }
  /** warmteontwikkeling in de kiln [kW]: brander + oxidatie in de gasfase + charverbranding op het bed */
  kilnReleaseKw = 0;
  /** rookgas dat bij overdruk langs de afdichting en het open luik naar buiten lekt [kg/h] */
  fugitiveKgh = 0;
  /** specifieke warmteontwikkeling [kW/m³] (Brunner: ontwerpgrens ± 745 MJ/m³·h = 207 kW/m³) */
  get kilnHeatRelease(): number {
    return this.kilnReleaseKw / this.kiln.volume;
  }
  /** manteltemperatuur per zone (scanner): het maximum van de cellen in de zone, zones van gelijke lengte */
  shellZone(z: number, zones = 5): number {
    const n = this.kiln.walls.length;
    const a = Math.floor((z * n) / zones), b = Math.floor(((z + 1) * n) / zones);
    let t = -Infinity;
    for (let i = a; i < b; i++) t = Math.max(t, this.kiln.walls[i].tShell);
    return t;
  }
  /** onverbrand in de bodemas (loss on ignition, massa-%) */
  get ashLOI(): number {
    const a = this.kiln.ashOut;
    const tot = a.ash + a.char + a.org;
    return tot > 1e-9 ? (100 * (a.char + a.org)) / tot : 0;
  }

  /** opgeslagen energie [kJ]: wanden (t.o.v. 25 °C) + bed (voelbaar + chemisch) */
  storedEnergy(): number {
    let e = this.dc1.wall.stored + this.dc2.wall.stored + this.scc.wall.stored;
    for (let i = 0; i < this.kiln.n; i++) e += this.kiln.walls[i].stored + (this.kiln.cap(i) - 15) * (this.kiln.Tb[i] - 25);
    // water in het bed: referentie = damp bij 25 °C → nog te leveren verdampingswarmte telt negatief
    let w = 0;
    for (let i = 0; i < this.kiln.n; i++) w += this.kiln.water[i];
    return e + this.kiln.bedChemical(this.poolFuel) - 2442 * w;
  }
  resetAudit(): void {
    this.audit.in = 0;
    this.audit.out = 0;
    this.audit.store0 = this.storedEnergy();
    this.audit.t0 = this.t;
  }
  /** relatieve sluitfout van de energiebalans sinds resetAudit() */
  auditError(): { in: number; out: number; dStore: number; err: number; rel: number } {
    const dStore = this.storedEnergy() - this.audit.store0;
    const err = this.audit.in - this.audit.out - dStore;
    return { in: this.audit.in, out: this.audit.out, dStore, err, rel: err / Math.max(1, this.audit.in) };
  }
  /** energiebalans over kiln + kamers op dit moment [kW] (stationair ≈ 0) */
  energyBalance() {
    const d = this.d;
    const tA = d.ambientT;
    const sccOut = hFlow(this.scc.out, this.scc.T) + chemFlow(this.scc.out);
    const losses = this.kiln.qWallLoss + this.dc1.wall.qLoss + this.dc2.wall.qLoss + this.scc.wall.qLoss;
    const toWalls = this.kiln.qToWall + this.dc1.qWall + this.dc2.qWall + this.scc.qWall;
    const ao = this.kiln.ashOut;
    const ash = (ao.ash * 0.95 + ao.char * 1.1 + ao.org * 1.7) * (ao.T - 25) + ao.qChem + ao.water * (4.18 * (ao.T - 25) + 2442);
    const fgrIn = hFlow(scaleVec(this.fgComp, Math.max(0, this.tv2308.m + this.tv2312.m) / mwMix(this.fgComp)), this.boilerOutT);
    return { fuel: this.thermalInput, sccOut, toWalls, losses, ash, wacRad: this.dc1.qExtra, fgrIn, ambient: tA };
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // begintoestanden
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  /** warme bekleding (stationair profiel) – startpunt om naar een bedrijfstoestand te simuleren */
  preheat(tKilnFront = 900, tKilnEnd = 950, tDc = 1050, tScc = 1100): void {
    this.kiln.setHot(tKilnFront, tKilnEnd);
    this.dc1.wall.setSteady(tDc);
    this.dc2.wall.setSteady(tDc + 20);
    this.scc.wall.setSteady(tScc);
    this.dc1.T = tDc;
    this.dc2.T = tDc;
    this.scc.T = tScc;
    for (const tx of this.tx.values()) tx.reset(this.trueValue(tx.tag));
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // instrumenten en tag-IO
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  private trueFns = new Map<string, () => number>();
  private trueValue(tag: string): number {
    return this.trueFns.get(tag)?.() ?? 0;
  }
  private addTx(t: Transmitter, fn: () => number): Transmitter {
    this.tx.set(t.tag, t);
    this.trueFns.set(t.tag, fn);
    this.io.set(t.tag, { tag: t.tag, kind: 'AI', desc: t.desc, unit: t.unit, get: () => t.value });
    return t;
  }
  private addTrio(tags: [string, string, string], desc: string, unit: string, lo: number, hi: number, tau: number, noise: number, fn: () => number, off: [number, number, number] = [0, 0, 0]): void {
    for (const t of trio(tags, desc, unit, lo, hi, tau, noise, 20, off)) this.addTx(t, fn);
  }
  private addSw(tag: string, desc: string, fn: () => boolean): void {
    const s = new Switch(tag, desc);
    this.sw.set(tag, s);
    this.swFns.set(tag, fn);
    this.io.set(tag, { tag, kind: 'DI', desc, get: () => s.value });
  }
  private swFns = new Map<string, () => boolean>();

  private buildInstruments(): void {
    const tc = (gas: number, wall: number): number => 0.75 * gas + 0.25 * wall;
    const k = this.kiln;
    // kiln
    this.addTrio(['145TT-2201', '145TT-2202', '145TT-2203'], 'Temperatuur kiln (frontpaneel)', '°C', 0, 1600, 40, 1.5, () => tc(k.Tg[0], k.walls[0].tFace), [0, 4, -3]);
    this.addTrio(['145PT-2204', '145PT-2205', '145PT-2206'], 'Druk kiln', 'mbarg', -10, 10, 1, 0.05, () => this.nKiln.mbarg, [0, 0.03, -0.02]);
    this.addTrio(['145TT-2301', '145TT-2302', '145TT-2303'], 'Temperatuur uitlaat kiln / inlaat ontslakkingskamer', '°C', 0, 1600, 30, 1.5, () => tc(k.Tg[k.n - 1], k.walls[k.n - 1].tFace), [0, -5, 3]);
    this.addTrio(['145TT-2305', '145TT-2306', '145TT-2307'], 'Temperatuur ontslakkingskamer (FGR onder)', '°C', 0, 1600, 30, 1.5, () => tc(this.dc1.T, this.dc1.wall.tFace), [0, 3, -2]);
    this.addTrio(['145TT-2309', '145TT-2310', '145TT-2311'], 'Temperatuur inlaat SCC (vóór SNCR)', '°C', 0, 1600, 30, 1.5, () => tc(this.dc2.T, this.dc2.wall.tFace), [0, -2, 4]);
    this.addTrio(['145TT-2322', '145TT-2323', '145TT-2324'], 'Temperatuur uitlaat SCC (SIS)', '°C', 0, 1600, 30, 1.5, () => tc(this.scc.T, this.scc.wall.tFace), [0, 2, -4]);
    this.addTrio(['145PT-2346', '145PT-2347', '145PT-2348'], 'Druk ontslakkingskamer / uitlaat kiln', 'mbarg', -10, 10, 1, 0.05, () => this.nDc.mbarg);
    this.addTx(new Transmitter('145PT-2326', 'Druk uitlaat SCC (OTS-tag)', 'mbarg', -20, 10, 1, 0.05), () => this.nScc.mbarg);
    this.addTx(new Transmitter('145PT-2823', 'Druk inlaat ID-fan (rand)', 'mbarg', -100, 10, 1, 0.1), () => this.nIdf.mbarg);
    this.addTx(new Transmitter('145QT-2321', 'O2 uitlaat SCC (nat)', 'vol%', 0, 21, 20, 0.05, 21), () => {
      const t = total(this.scc.out);
      return t > 0 ? (100 * this.scc.out[I.O2]) / t : 20.9;
    });
    this.addTx(new Transmitter('145QT-2321CO', 'CO uitlaat SCC (instructeur/CEMS-proxy)', 'ppm', 0, 5000, 20, 1, 0), () => {
      const t = total(this.scc.out);
      return t > 0 ? (1e6 * this.scc.out[I.CO]) / t : 0;
    });
    // lucht/rookgas
    this.addTx(new Transmitter('145FT-2214', 'Debiet verbrandingslucht kiln', 'Nm³/h', 0, 25000, 2, 50), () => this.flowNm3h(this.fKca.m));
    this.addTx(new Transmitter('145PT-2212', 'Druk verbrandingslucht kiln', 'mbarg', -10, 50, 1, 0.1), () => this.nKca.mbarg);
    this.addTx(new Transmitter('145ZI-2304', 'Stand TV-2304', '%', 0, 100, 0.5, 0), () => 100 * this.tv2304.pos);
    this.addTx(new Transmitter('145PT-2213', 'Druk afdichtingskoellucht', 'mbarg', -10, 50, 1, 0.1), () => (this.fSeal.to as GasNode).mbarg);
    this.addTx(new Transmitter('145TT-2216', 'Temperatuur kiln-neus (OTS-tag)', '°C', 0, 1000, 30, 1), () => this.noseT);
    this.addTx(new Transmitter('145FT-2334', 'Debiet secundaire lucht', 'Nm³/h', 0, 20000, 2, 40), () => this.flowNm3h(this.fSca.m));
    this.addTx(new Transmitter('145PT-2335', 'Druk secundaire lucht', 'mbarg', 0, 100, 1, 0.1), () => this.nSca.mbarg);
    this.addTx(new Transmitter('145FT-2336', 'Debiet rookgasrecirculatie', 'Nm³/h', 0, 30000, 2, 50), () => this.fgrNm3h);
    this.addTrio(['145PT-2314', '145PT-2315', '145PT-2316'], 'Druk rookgasrecirculatie', 'mbarg', -10, 50, 1, 0.1, () => this.nFgr.mbarg);
    this.addTrio(['145TT-2338', '145TT-2339', '145TT-2340'], 'Temperatuur rookgasrecirculatie (SIS)', '°C', 0, 500, 20, 0.5, () => (this.fFgr.m > 0.05 ? this.boilerOutT : Math.max(this.d.ambientT, this.boilerOutT - 80)));
    this.addTx(new Transmitter('145ZI-2308', 'Stand TV-2308 (FGR onder)', '%', 0, 100, 0.5, 0), () => 100 * this.tv2308.pos);
    this.addTx(new Transmitter('145ZI-2312', 'Stand TV-2312 (FGR boven)', '%', 0, 100, 0.5, 0), () => 100 * this.tv2312.pos);
    // branders
    for (const [b, base, fan] of [
      [this.kbu, 30, this.nKbu],
      [this.sbu, 31, this.nSbu],
    ] as const) {
      const p = `145`;
      this.addTx(new Transmitter(`${p}FT-${base}02`, `Debiet aardgas ${b.tag}`, 'Nm³/h', 0, 500, 1, 0.5), () => b.flowNm3h);
      this.addTx(new Transmitter(`${p}PT-${base}03`, `Druk aardgas ${b.tag} (na PCV)`, 'barg', 0, 6, 0.5, 0.002), () => b.pSupply);
      this.addTx(new Transmitter(`${p}PT-${base}05`, `Druk lektest ${b.tag} (tussen HV-${base}04/06)`, 'barg', 0, 6, 0.5, 0.001), () => b.pV1);
      this.addTx(new Transmitter(`${p}PT-${base}07`, `Druk aardgas naar ${b.tag} (na HV-${base}06)`, 'barg', 0, 6, 0.5, 0.001), () => b.pV2);
      this.addTx(new Transmitter(`${p}BT-${base}25`, `Vlamintensiteit ${b.tag}`, '%', 0, 100, 0.3, 0), () => b.intensity);
      this.addTx(new Transmitter(`${p}PT-${base}30`, `Druk verbrandingslucht ${b.tag}`, 'mbarg', 0, 100, 0.5, 0.1), () => fan.mbarg);
      this.addTx(new Transmitter(`${p}ZI-${base}08`, `Stand TV-${base}08`, '%', 0, 100, 0.3, 0), () => 100 * b.tv.pos);
      this.addSw(`${p}BS-${base}26.I`, `Vlamdetectie piloot ${b.tag}`, () => b.pilotDetected);
    }
    // WAC
    this.addTx(new Transmitter('145LT-2342', 'Waterniveau ontslakker (radar)', '%', 0, 100, 2, 0.3, 60), () => (this.wac.radarFail ? 0 : this.wac.level));
    this.addTx(new Transmitter('145LT-2343', 'Waterniveau ontslakker (druk)', '%', 0, 100, 2, 0.3, 60), () => this.wac.level);
    this.addSw('145SS-2344', 'Rotatiedetectie ontslakker', () => this.wac.rotation);
    this.addSw('145XS-2318', 'Container vol (vervangen)', () => this.wac.containerFull);
    // kiln-aandrijving
    this.addSw('145SS-2210', 'Rotatiedetectie 1 kiln', () => this.drive.rotation[0]);
    this.addSw('145SS-2211', 'Rotatiedetectie 2 kiln', () => this.drive.rotation[1]);
    this.addSw('145GS-2208', 'Scheefloopdetectie 1 kiln', () => this.drive.misalignUpper);
    this.addSw('145GS-2209', 'Scheefloopdetectie 2 kiln', () => this.drive.misalignLower);
    // RAM
    this.addSw('145LS-2108', 'Niveau LL chute (afval aanwezig)', () => this.ram.levelLL);
    this.addSw('145LS-2109', 'Niveau H chute', () => this.ram.levelH);
    this.addSw('145LS-2110', 'Niveau HH chute', () => this.ram.levelHH);
    this.addSw('145AS-2116', 'Branddetectie chute', () => this.ram.fireDetected);
    this.addSw('145PS-2107', 'Lage druk hydraulische groep', () => !this.ram.hydraulicPressure && (this.ram.pump1 || this.ram.pump2));
    this.addTx(new Transmitter('145PT-2117', 'Druk bluswater', 'barg', 0, 6, 1, 0.02, 4.5), () => this.ram.plantWaterP);
    this.addTx(new Transmitter('145WT-2111', 'Gewicht voedingsband', 'kg', 0, 2000, 1, 2), () => this.ram.beltMass);
    this.addTx(new Transmitter('145ST-2112', 'Snelheid voedingsband', '%', 0, 100, 1, 0), () => (this.ram.beltOk ? 100 : 0));
    this.addSw('145M001.I1', 'Valdeuren open', () => this.ram.chuteOpen);
    this.addSw('145M001.I2', 'Valdeuren dicht', () => this.ram.chuteClosed);
    this.addSw('145M002.I1', 'Pusher teruggetrokken', () => this.ram.pusherRetracted);
    this.addSw('145M002.I2', 'Pusher voorbij intermediate', () => this.ram.pusherIntermediate);
    this.addSw('145M002.I3', 'Pusher uit (ingevoerd)', () => this.ram.pusherInserted);
    this.addSw('145M003.I1', 'Kiln-deur open', () => this.ram.kilnDoorOpen);
    this.addSw('145M003.I2', 'Kiln-deur dicht', () => this.ram.kilnDoorClosed);
    // lansen (OTS-tags 145-32x0)
    this.lances.forEach((l, k) => {
      const b = 3200 + 10 * k;
      this.addTx(new Transmitter(`145FT-${b + 1}`, `Debiet ${l.tag} (${l.cfg.fuelId})`, 'kg/h', 0, l.cfg.maxKgh * 1.2, 1, l.cfg.maxKgh * 0.002), () => l.kgh);
      this.addTx(new Transmitter(`145PT-${b + 2}`, `Druk lans ${l.tag}`, 'barg', 0, 30, 0.5, 0.02), () => l.pLance);
      if (l.cfg.atomizing) this.addTx(new Transmitter(`145PT-${b + 3}`, `Druk verneveling ${l.tag}`, 'barg', 0, 10, 0.5, 0.02), () => l.pAtom);
    });
  }

  private updateInstruments(dt: number): void {
    for (const [tag, t] of this.tx) t.update(this.trueValue(tag), dt);
    for (const [tag, s] of this.sw) s.set(this.swFns.get(tag)!());
  }

  private buildIo(): void {
    const ao = (tag: string, desc: string, get: () => number, set: (v: number) => void, unit = '%'): void => {
      this.io.set(tag, { tag, kind: 'AO', desc, unit, get, set: (v) => set(Number(v)) });
    };
    const dout = (tag: string, desc: string, get: () => boolean, set: (v: boolean) => void): void => {
      this.io.set(tag, { tag, kind: 'DO', desc, get, set: (v) => set(Boolean(v)) });
    };
    const di = (tag: string, desc: string, get: () => boolean): void => {
      this.io.set(tag, { tag, kind: 'DI', desc, get });
    };
    const aiRaw = (tag: string, desc: string, unit: string, get: () => number): void => {
      this.io.set(tag, { tag, kind: 'AI', desc, unit, get });
    };
    // motoren met VSD: .O start, .RV snelheid %, .sI running, .mI gezond (0 = alarm), .LD belasting %
    const motor = (tag: string, desc: string, f: Fan): void => {
      dout(`${tag}.O`, `${desc} start`, () => f.run, (v) => (f.run = v));
      ao(`${tag}.RV`, `${desc} snelheid`, () => 100 * f.speedRef, (v) => (f.speedRef = Math.min(1, Math.max(0, v / 100))));
      di(`${tag}.sI`, `${desc} draait`, () => f.running);
      di(`${tag}.mI`, `${desc} gezond (geen alarm)`, () => !f.tripped);
      aiRaw(`${tag}.LD`, `${desc} belasting`, '%', () => f.load);
    };
    motor('145M007.1', 'KCA-ventilator', this.fKca);
    motor('145M013.1', 'SCA-ventilator', this.fSca);
    motor('145M014.1', 'FGR-ventilator', this.fFgr);
    motor('145M112.1', 'ID-fan (rand)', this.fIdf);
    motor('145M005.1', 'Ventilator KBU', this.fKbu);
    motor('145M017.1', 'Ventilator SBU', this.fSbu);
    motor('145M008.1', 'Afdichtingskoelventilator kiln', this.fSeal);
    // dempers / regelkleppen
    const valveAo = (tag: string, dmp: Damper, desc: string): void => ao(`${tag}.O`, desc, () => 100 * dmp.cmd, (v) => (dmp.cmd = v / 100));
    valveAo('145TV-2304', this.tv2304, 'KCA-regelklep');
    valveAo('145TV-2308', this.tv2308, 'FGR-demper onderste bank');
    valveAo('145TV-2312', this.tv2312, 'FGR-demper bovenste bank');
    const onoff = (tag: string, dmp: Damper, desc: string): void => {
      dout(`${tag}.O`, desc, () => dmp.cmd >= 0.5, (v) => (dmp.cmd = v ? 1 : 0));
      di(`${tag}.I1`, `${desc} open`, () => dmp.isOpen);
      di(`${tag}.I2`, `${desc} dicht`, () => dmp.isClosed);
    };
    onoff('145HV-2313', this.hv2313, 'Bypass secundaire lucht naar onderste bank');
    onoff('145HV-2820', this.hv2820, 'Afsluiter aanzuig FGR');
    // branders
    for (const [b, base] of [
      [this.kbu, 30],
      [this.sbu, 31],
    ] as const) {
      onoff(`145HV-${base}04`, b.hv1, `${b.tag} afsluiter 1`);
      onoff(`145HV-${base}06`, b.hv2, `${b.tag} afsluiter 2`);
      onoff(`145HV-${base}10`, b.hvp1, `${b.tag} piloot afsluiter 1`);
      onoff(`145HV-${base}11`, b.hvp2, `${b.tag} piloot afsluiter 2`);
      ao(`145TV-${base}08.O`, `${b.tag} regelklep aardgas`, () => 100 * b.tv.cmd, (v) => (b.tv.cmd = v / 100));
      dout(`145BS-${base}26.O`, `${b.tag} ontsteking piloot`, () => b.ignite, (v) => (b.ignite = v));
    }
    // kiln
    for (const k of [0, 1] as const) {
      const tag = `145M004.${k + 1}`;
      dout(`${tag}.O`, `Kiln motor ${k + 1} start`, () => this.drive.run[k], (v) => (this.drive.run[k] = v));
      di(`${tag}.sI`, `Kiln motor ${k + 1} draait`, () => this.drive.running[k]);
      di(`${tag}.mI`, `Kiln motor ${k + 1} gezond`, () => !this.drive.trip[k]);
      aiRaw(`${tag}.LD`, `Kiln motor ${k + 1} koppel`, '%', () => this.drive.load);
    }
    ao('145M004.RV', 'Kiln snelheid (master)', () => 100 * this.drive.speedRef, (v) => (this.drive.speedRef = Math.min(1, Math.max(0, v / 100))));
    aiRaw('145SI-2217', 'Kiln toerental (OTS-tag)', 'rpm', () => this.drive.rpm);
    // WAC
    dout('145M015.1.O', 'Ontslakker start', () => this.wac.motorRun, (v) => (this.wac.motorRun = v));
    ao('145SIC-2350', 'Ontslakker snelheid', () => 100 * this.wac.speedRef, (v) => (this.wac.speedRef = Math.min(1, Math.max(0, v / 100))));
    di('145M015.1.sI', 'Ontslakker draait', () => this.wac.running);
    aiRaw('145M015.1.LD', 'Ontslakker belasting', '%', () => this.wac.load);
    dout('145LV-2342.O', 'Suppletie water ontslakker', () => this.wac.lvCmd, (v) => (this.wac.lvCmd = v));
    di('145LV-2342.I1', 'LV-2342 open', () => this.wac.lvOpen);
    di('145LV-2342.I2', 'LV-2342 dicht', () => !this.wac.lvOpen);
    // RAM
    const r = this.ram;
    dout('145M001.OPEN', 'Valdeuren openen', () => r.chuteOpenCmd, (v) => (r.chuteOpenCmd = v));
    dout('145M001.CLOSE', 'Valdeuren sluiten', () => r.chuteCloseCmd, (v) => (r.chuteCloseCmd = v));
    dout('145M002.OUT', 'Pusher uit', () => r.pusherOutCmd, (v) => (r.pusherOutCmd = v));
    dout('145M002.IN', 'Pusher in', () => r.pusherInCmd, (v) => (r.pusherInCmd = v));
    dout('145M003.OPEN', 'Kiln-deur openen', () => r.kilnDoorOpenCmd, (v) => (r.kilnDoorOpenCmd = v));
    dout('145M003.CLOSE', 'Kiln-deur sluiten', () => r.kilnDoorCloseCmd, (v) => (r.kilnDoorCloseCmd = v));
    dout('145P-2121.O', 'Hydraulische pomp 1', () => r.pump1, (v) => (r.pump1 = v));
    dout('145P-2122.O', 'Hydraulische pomp 2', () => r.pump2, (v) => (r.pump2 = v));
    dout('REDDLER.OK', 'Kettingtransporteurs vrijgegeven (naar klant)', () => r.redlerOk, (v) => (r.redlerOk = v));
    dout('BELT.OK', 'Eindband vrijgegeven (naar klant)', () => r.beltOk, (v) => (r.beltOk = v));
    dout('145HV2115.O', 'Bluswaterklep chute', () => r.fireValve, (v) => (r.fireValve = v));
    ao('REJECTFLOW.SP', 'Setpoint afvaldebiet klant', () => r.feedKgh, (v) => (r.feedKgh = Math.max(0, v)), 'kg/h');
    // lansen
    this.lances.forEach((l, k) => {
      const b = 3200 + 10 * k;
      dout(`145P-${b + 5}.O`, `Pomp ${l.tag}`, () => l.pumpRun, (v) => (l.pumpRun = v));
      di(`145P-${b + 5}.sI`, `Pomp ${l.tag} draait`, () => l.pumpRunning);
      dout(`145HV-${b + 4}.O`, `Afsluiter ${l.tag}`, () => l.hvCmd, (v) => (l.hvCmd = v));
      di(`145HV-${b + 4}.I1`, `Afsluiter ${l.tag} open`, () => l.hvPos > 0.97);
      di(`145HV-${b + 4}.I2`, `Afsluiter ${l.tag} dicht`, () => l.hvPos < 0.03);
      ao(`145FV-${b + 1}.O`, `Regelklep ${l.tag}`, () => 100 * l.fvCmd, (v) => (l.fvCmd = v / 100));
      if (l.cfg.atomizing) dout(`145HV-${b + 6}.O`, `Vernevelingslucht ${l.tag}`, () => l.atomCmd, (v) => (l.atomCmd = v));
    });
    // afvalgas SCC
    dout('145HV-3254.O', 'Afsluiter afvalgas SCC', () => this.wasteGas.hv, (v) => (this.wasteGas.hv = v));
    ao('145FV-3251.O', 'Regelklep afvalgas SCC', () => 100 * this.wasteGas.fv, (v) => (this.wasteGas.fv = v / 100));
    aiRaw('145FT-3251', 'Debiet afvalgas SCC', 'Nm³/h', () => gasKgsToNm3h(this.fuels.get(this.d.wasteGas.fuelId), this.wasteGas.kgs));
    aiRaw('145QI-2001', 'Thermische belasting (20-min gemiddelde)', 'MWth', () => this.thermalInputAvg / 1000);
  }

  /** lees een tag */
  read(tag: string): number | boolean {
    const p = this.io.get(tag);
    if (!p) throw new Error(`Onbekende tag '${tag}'`);
    return p.get();
  }
  /** schrijf een AO/DO-tag */
  write(tag: string, v: number | boolean): void {
    const p = this.io.get(tag);
    if (!p?.set) throw new Error(`Tag '${tag}' is niet schrijfbaar`);
    p.set(v);
  }
  num(tag: string): number {
    return Number(this.read(tag));
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  // malfuncties (instructeur)
  // ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  /** malfunctie-objecten van buiten het kilnmodel (FGT, HS-motor ID-fan) die de wereld hier registreert */
  readonly extraMalf: Malfunctional[] = [];
  malfunctionables(): Malfunctional[] {
    return [
      ...this.extraMalf,
      ...this.tx.values(),
      ...this.sw.values(),
      this.fKca,
      this.fSca,
      this.fFgr,
      this.fIdf,
      this.fKbu,
      this.fSbu,
      this.fSeal,
      this.tv2304,
      this.tv2308,
      this.tv2312,
      this.hv2313,
      this.hv2820,
      this.oSealIn,
      this.oSealOut,
      this.kbu,
      this.sbu,
      ...this.lances,
      this.ram,
      this.wac,
      this.drive,
      kilnMalf(this.kiln),
    ];
  }
  malfunctionList(): { tag: string; defs: MalfunctionDef[] }[] {
    return this.malfunctionables().map((m) => ({ tag: m.tag, defs: m.malfunctions() }));
  }
  setMalfunction(tag: string, id: string, v: number): void {
    const m = this.malfunctionables().find((x) => x.tag === tag);
    if (!m) throw new Error(`Geen malfunctie-object '${tag}'`);
    m.setMalfunction(id, v);
  }
}

/** pseudo-brandstof "water" (bluswater in de lading) */
const WATER: ResolvedFuel = (() => {
  const f = new FuelLibrary([
    { id: 'WATER', name: 'Water', phase: 'liquid', basis: 'ultimate', ultimate: { C: 0, H: 0, O: 0, N: 0, S: 0, Cl: 0, F: 0, H2O: 100, ash: 0 } },
  ]);
  return f.get('WATER');
})();

/** vijf zones van gelijke lengte voor de mantelscanner en de storing "bekleding beschadigd" */
const REFR_ZONES = [0, 1, 2, 3, 4];
const refrZone = (id: string): number | null => (/^refr[1-5]$/.test(id) ? Number(id.slice(4)) - 1 : null);
function zoneWalls(k: RotaryKiln, z: number): Wall[] {
  const n = k.walls.length;
  return k.walls.slice(Math.floor((z * n) / 5), Math.floor(((z + 1) * n) / 5));
}

function kilnMalf(k: RotaryKiln): Malfunctional {
  return {
    tag: 'KILN',
    malfunctions: () => [
      { id: 'ring', label: 'Ringvorming / aankoeking (verblijftijd ×)', min: 0, max: 2, default: 0 },
      ...REFR_ZONES.map((z) => ({ id: `refr${z + 1}`, label: `Bekleding beschadigd zone ${z + 1} (hete plek op de mantel)`, min: 0, max: 1, default: 0 })),
    ],
    setMalfunction: (id, v) => {
      if (id === 'ring') k.ringFactor = Math.max(0, v);
      const z = refrZone(id);
      if (z !== null) for (const w of zoneWalls(k, z)) w.setDamage(v);
    },
    getMalfunction: (id) => {
      const z = refrZone(id);
      return z === null ? k.ringFactor : (zoneWalls(k, z)[0]?.damage ?? 0);
    },
  };
}
