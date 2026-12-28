/**
 * Afgassenketel (waste heat boiler): brengt de fysica van de ketel samen.
 *
 *  rookgas (van de SCC) ─► lege trekken (membraanwanden, gasstraling + convectie)
 *                        ─► horizontaal deel: bundels (verdamper / oververhitter / economiser) met membraanwanden
 *                        ─► uitlaat (temperatuur, dauwpunt, drukverlies) naar de rookgasreiniging
 *  water/stoom: voedingspomp + regelklep ─► economiser(s) ─► trommel ◄─► verdampercircuits (natuurlijke circulatie)
 *                                                          trommel ─► oververhitter(s) (+ inspuitkoeler) ─► hoofdstoomafsluiter
 *                                                                                                          ─► opstartafblaas / veiligheidskleppen
 *
 * Rekenwijze per tijdstap:
 *  1. rookgasweg doorlopen (quasi-stationair, het gas heeft geen opslag): per sectie kA uit heatTransfer.ts, warmte
 *     met ε-NTU; gasuittrede uit de enthalpiebalans (thermo.hFlow, zelfde enthalpie als de rest van het model).
 *     Lege trekken in schijven langs de hoogte (straling ~ T⁴). Ingangstemperaturen van oververhitters en economisers
 *     uit de vorige stap (in de stoom-/waterorde), 2 doorgangen per stap.
 *  2. Metaal van oververhitters en economisers: de warmte naar het medium volgt de gaszijdige warmte met een eerste-
 *     orde vertraging τ = C_metaal+medium / kA (energie die nog niet aan het medium is afgegeven zit in het metaal).
 *     Het verdampermetaal zit in de trommelbalans (steamDrum.ts).
 *  3. Voedingswater (pomp + klep), economisers, trommel (massa + energie → druk, niveau met krimp/zwelling),
 *     stoomdebiet uit de afsluiters bij de oververhitteruitgang, oververhitters, inspuitkoeler.
 *  4. Om de zoveel seconden de natuurlijke circulatie (circulation.ts) met de actuele warmte per circuit:
 *     circulatiegetal, dampgehalte, stabiliteit en de dampvolumefractie voor het trommelniveau.
 *  5. Vervuiling per sectie groeit met de bedrijfsuren; roetblazen zet ze terug.
 *
 * Projectgegevens staan in projects.ts (BoilerCfg); deze klasse bevat er geen.
 */
import { I, cpFlow, hFlow, massFlow, type Vec } from '../thermo/thermo';
import { gasProps, type GasProps } from '../thermo/gasTransport';
import { dewPoints, type DewPoints } from '../thermo/dewPoint';
import * as W from '../thermo/water';
import { alphaRadiation, bankDuty, beamBox, beamBundle, exchange, insideSinglePhase, type TubeBank } from './heatTransfer';
import { solveCirculation, type CirculationResult, type CirculationSystem } from './circulation';
import { tubeOutletTemperature } from './unbalance';
import { SteamDrum, type DrumQuality, type SteamDrumState } from './steamDrum';
import { sat, type Stream } from './vessel';
import { cbdFlow, cbdMassFlux } from './blowdown';
import type { BankSectionCfg, BoilerCfg, EmptyPassCfg, FoulingCfg, GasSectionCfg } from './config';

const P_ATM = 1.01325;
const AIR = Float64Array.from([0.21, 0.78, 0, 0.01, 0, 0, 0, 0, 0, 0, 0]);
const STEEL_RHO = 7850;
const STEEL_CP = 0.48;
const ALPHA_BOIL = 20000; // W/(m²·K) binnenzijde membraanwand (koken), weerstand verwaarloosbaar t.o.v. de as

/** rookgas aan de ketelingang */
export interface GasInlet {
  /** samenstelling als molstromen [kmol/s] (thermo.SPECIES) */
  n: ArrayLike<number>;
  /** temperatuur [°C] */
  t: number;
  /** druk [bar abs] */
  p?: number;
}

/** stuurgrootheden (komen later van de DCS) */
export interface BoilerInputs {
  /** voedingswaterregelklep 0…1 */
  fwValve: number;
  /** hoofdstoomafsluiter 0…1 */
  steamValve: number;
  /** opstartafblaas 0…1 */
  ventValve: number;
  /** inspuitwater [kg/s] */
  spray: number;
  /** continue spuiklep (CBD) lift 0…1 */
  cbdValve: number;
  /** intermitterende spuiklep (IBD) 0…1 */
  ibdValve: number;
  /** temperatuur voedingswater [°C] (standaard uit de configuratie) */
  fwT?: number;
  /** vervuilingssnelheid (1 = werkelijke tijd; voor training sneller) */
  foulingSpeed?: number;
  /** netdruk stoom [bar abs] (standaard uit de configuratie) */
  pNetwork?: number;
  /** voedingswaterpomp in bedrijf (standaard true); zonder pomp geen voeding en geen inspuiting */
  fwPump?: boolean;
  /** pompmodel: factor op de nuldebietdruk (slijtage, cavitatie) en extra weerstand op de pompcurve (verstopping) */
  fwPumpHead?: number;
  fwPumpClog?: number;
}

export interface SectionResult {
  id: string;
  name: string;
  kind: 'pass' | 'bank';
  role: 'wall' | 'evaporator' | 'superheater' | 'economiser';
  tag?: string;
  /** gastemperatuur in/uit [°C] */
  tGasIn: number;
  tGasOut: number;
  /** warmte afgegeven door het gas [kW] (bundel + wanden) en naar het medium (na metaalvertraging) [kW] */
  qGas: number;
  qFluid: number;
  /** waarvan wanden [kW] */
  qWall: number;
  /** k-waarde bundel of wand [W/(m²·K)], convectie en straling aan de gaszijde */
  k: number;
  alphaConv: number;
  alphaRad: number;
  /** vervuilingsweerstand [m²·K/W] */
  fouling: number;
  /** medium in/uit [°C] (oververhitter/economiser); verdamper: verzadigingstemperatuur */
  tFluidIn: number;
  tFluidOut: number;
  /** hoogste buiswandtemperatuur (heetste buis, gaszijde) [°C] */
  tMetalMax: number;
  /** gassnelheid [m/s] en drukverlies [Pa] */
  wGas: number;
  dp: number;
}

export interface BoilerAlarms {
  levelLow: boolean;
  levelHigh: boolean;
  levelLowLow: boolean;
  levelHighHigh: boolean;
  /** zoutgehalte trommelwater boven de grens (meer spuien) */
  conductivityHigh: boolean;
  /** meegesleept water in de stoom (overbelasting of te hoog niveau) */
  carryover: boolean;
  pressureHigh: boolean;
  steamingEconomiser: boolean;
  lowCirculation: boolean;
  superheaterOverheat: boolean;
  /** koudste wand onder dauwpunt + marge */
  acidDewPoint: boolean;
}

export interface BoilerOutputs {
  drum: SteamDrumState;
  /** stoom [kg/s] (hoofdstoom, afblaas, veiligheidskleppen) en temperatuur/druk na de oververhitters */
  steam: { m: number; main: number; vent: number; psv: number; psvDrum: number; t: number; p: number; h: number };
  feedwater: { m: number; t: number; tEcoOut: number; hEcoOut: number; blowdown: number };
  /** spuiwater (verzadigd, trommeldruk) naar de flash tank (CBD) en het spuivat (IBD) */
  blowdown: { cbd: Stream; ibd: Stream; p: number };
  /** waterkwaliteit trommel: zout, geleidbaarheid, belasting, meesleur */
  quality: DrumQuality;
  gas: { tIn: number; tOut: number; m: number; dp: number; q: number; dew: DewPoints; coldWall: number; dewMargin: number };
  sections: SectionResult[];
  /** warmte naar de verdampers [kW] */
  qEvaporator: number;
  circulation: CirculationResult | null;
  alarms: BoilerAlarms;
  /** energie in het metaal van oververhitters/economisers die nog naar het medium moet [kJ] */
  metalStore: number;
}

interface SecState {
  cfg: GasSectionCfg;
  foulHours: number;
  /** warmte naar het medium (vertraagd) [kW] en gaszijdige stationaire warmte [kW] */
  qFluid: number;
  qSS: number;
  /** wand-/verdamperwarmte per circuit van de laatste doorgang */
  qEvap: Map<string, number>;
  /** medium in/uit (oververhitter/economiser) */
  tIn: number;
  tOut: number;
  hIn: number;
  hOut: number;
  /** effectieve cp van het medium (secans) [kJ/(kg·K)] */
  cpEff: number;
  /** warmtecapaciteit metaal + medium [kJ/K] */
  cap: number;
  /** energie in het metaal die nog naar het medium moet [kJ] */
  store: number;
  res: SectionResult;
}

const foulingOf = (f: FoulingCfg, hours: number): number => f.clean + (f.max - f.clean) * (1 - Math.exp(-hours / f.tauHours));

/** stroming door een afsluiter (effectieve doorlaat A [m²]), kritisch begrensd op Δp ≤ p_up/2 [kg/s] */
function valveFlow(A: number, pUp: number, pDown: number, rho: number): number {
  const dp = Math.min(Math.max(0, pUp - pDown), 0.5 * pUp);
  return A * Math.sqrt(2 * rho * dp * 1e5);
}

function bankOf(c: BankSectionCfg): TubeBank {
  return { dOut: c.dOut, wall: c.wall, sq: c.sq, sl: c.sl, arrangement: c.arrangement, rows: c.rows, tubesPerRow: c.tubesPerRow, length: c.length, parallelPaths: c.parallelPaths, ductArea: c.ductArea };
}

/** uittredetemperatuur van het gas na afgifte van Q [kW] (enthalpie volgens thermo.hFlow) */
function gasOutlet(n: ArrayLike<number>, tIn: number, Q: number): number {
  const H0 = hFlow(n, tIn);
  let t = tIn - Q / Math.max(1e-9, cpFlow(n, tIn));
  for (let k = 0; k < 4; k++) {
    if (Math.abs(tIn - t) < 1e-9) break;
    const C = (H0 - hFlow(n, t)) / (tIn - t);
    t = tIn - Q / Math.max(1e-9, C);
  }
  return t;
}
const gasCp = (n: ArrayLike<number>, a: number, b: number): number => (Math.abs(a - b) < 0.5 ? cpFlow(n, a) : (hFlow(n, a) - hFlow(n, b)) / (a - b));

/**
 * Membraanwand: kA [kW/K] voor gas op temperatuur tg naar een wand op verzadiging ts (koken binnen).
 * Convectie langs de wand (kanaalstroming, VDI) + gasstraling naar het asoppervlak (oppervlaktetemperatuur iteratief).
 */
function wallKA(o: {
  A: number;
  ductArea: number;
  perimeter: number;
  length: number;
  mGas: number;
  g: GasProps;
  xCO2: number;
  xH2O: number;
  tg: number;
  ts: number;
  foul: number;
  S: number;
  eps: number;
  p: number;
}): { kA: number; k: number; ac: number; ar: number; tSurf: number } {
  if (!(o.A > 0)) return { kA: 0, k: 0, ac: 0, ar: 0, tSurf: o.ts };
  const Dh = (4 * o.ductArea) / o.perimeter;
  const mEq = (o.mGas * (Math.PI * Dh * Dh)) / 4 / o.ductArea;
  const ac = insideSinglePhase(mEq, Dh, o.length, { rho: o.g.rho, cp: o.g.cp, eta: o.g.eta, lambda: o.g.lambda }).alpha;
  const rIn = 1 / ALPHA_BOIL + 0.0001;
  let tSurf = o.ts + 50;
  let ar = 0;
  let k = 0;
  for (let it = 0; it < 3; it++) {
    ar = alphaRadiation(o.xCO2, o.xH2O, o.tg, Math.min(tSurf, o.tg - 1), o.S, o.eps, o.p);
    k = 1 / (1 / (ac + ar) + o.foul + rIn);
    const q = k * (o.tg - o.ts);
    tSurf = o.ts + q * (o.foul + rIn);
  }
  return { kA: (k * o.A) / 1000, k, ac, ar, tSurf };
}

export class WasteHeatBoiler {
  /** tag voor de instructeur (malfuncties) */
  tag = 'B-08001';
  /** malfunctie: lek in een verdamperpijp, debiet bij ontwerpdruk [kg/s]; water van de trommel naar het rookgas */
  evapLeak = 0;
  /** malfunctie: lek in een oververhitterpijp (stoom naar het rookgas) [kg/s bij ontwerpdruk] */
  shLeak = 0;
  /** malfunctie: lek in een economiserpijp (voedingswater naar het rookgas, vóór de trommel) [kg/s bij ontwerpdruk] */
  ecoLeak = 0;
  /** werkelijke lekdebieten oververhitter en economiser in deze stap [kg/s] */
  shLeakNow = 0;
  ecoLeakNow = 0;
  /** malfunctie: trommelveiligheidsklep laat door (fractie van de klepdoorlaat) */
  psvPassing = 0;
  /** malfunctie: vervuiling sneller (× de vervuilingssnelheid) */
  foulingFactor = 1;
  /** werkelijk lekdebiet in deze stap [kg/s] */
  leakNow = 0;
  readonly drum: SteamDrum;
  readonly inputs: BoilerInputs = { fwValve: 0, steamValve: 0, ventValve: 0, spray: 0, cbdValve: 0, ibdValve: 0 };
  readonly secs: SecState[];
  out!: BoilerOutputs;
  private circ: CirculationResult | null = null;
  private circTimer = 0;
  /** circulatiedebiet per circuit [kg/s] (voor de binnenzijde van de verdamperbundels) */
  private circFlow = new Map<string, number>();
  private mSteam = 0;
  private mFeed = 0;
  private hEcoOut = 0;
  private tSteamOut = 0;
  private hSteamOut = 0;
  /** werkelijk ingespoten water in deze stap [kg/s] */
  sprayNow = 0;

  constructor(readonly cfg: BoilerCfg) {
    this.drum = new SteamDrum(cfg);
    this.secs = cfg.gasPath.map((c) => {
      let cap = 0;
      if (c.kind === 'bank' && c.role !== 'evaporator') {
        const di = c.dOut - 2 * c.wall;
        const L = c.length * c.rows * c.tubesPerRow;
        const steel = (Math.PI / 4) * (c.dOut ** 2 - di ** 2) * L * STEEL_RHO * 1.15;
        const fluid = (Math.PI / 4) * di * di * L * (c.role === 'economiser' ? 850 * 4.4 : 15 * 2.5);
        cap = steel * STEEL_CP + fluid;
      }
      return {
        cfg: c, foulHours: 0, qFluid: 0, qSS: 0, qEvap: new Map(), tIn: cfg.ambient, tOut: cfg.ambient, hIn: 0, hOut: 0, cpEff: 4.2, cap, store: 0,
        res: emptyResult(c, cfg.ambient),
      };
    });
  }

  /** koude start: water op omgevingstemperatuur, ontluchting open, ketel schoon */
  initCold(levelMm = -100): void {
    this.drum.initDrumCold(this.cfg.ambient, levelMm, 50 * this.cfg.feedwater.tds);
    for (const s of this.secs) {
      s.foulHours = 0;
      s.qFluid = 0;
      s.tIn = s.tOut = this.cfg.ambient;
    }
    this.mSteam = this.mFeed = 0;
    this.circ = null;
    this.out = this.collect({ n: [], t: this.cfg.ambient }, 0, 0, 0, 0, 0);
  }

  /**
   * Warme toestand op het ontwerppunt: trommel verzadigd bij de netdruk + drukverlies oververhitter, niveau op NWL,
   * vervuiling op één tijdconstante; met een gasingang wordt de ketel meteen stationair gezet (settle).
   */
  initHot(gas?: GasInlet, inputs: Partial<BoilerInputs> = {}): void {
    Object.assign(this.inputs, inputs);
    const p = (this.inputs.pNetwork ?? this.cfg.steam.pNetwork) + this.cfg.steam.shDp + 0.3;
    for (const s of this.secs) s.foulHours = s.cfg.fouling.tauHours;
    this.drum.initDrum(p, 0, 0.25, 50 * this.cfg.feedwater.tds);
    const s = sat(p);
    this.hEcoOut = W.h(p, Math.min(s.ts - 10, this.inputs.fwT ?? this.cfg.feedwater.t));
    for (const x of this.secs) x.tIn = x.tOut = s.ts;
    if (gas) {
      this.settle(gas);
      this.circulation();
      // dampvolume in de stijgpijpen meteen op zijn evenwicht (anders verschuift het niveau tijdens de eerste minuten)
      this.drum.initDrum(p, 0, this.alphaTarget(0), 50 * this.cfg.feedwater.tds);
      this.settle(gas);
    }
  }

  /** stationaire toestand van rookgasweg, oververhitters en economisers bij de huidige trommeldruk (geen tijdstap) */
  settle(gas: GasInlet, sweeps = 25): void {
    const p = this.drum.state.p;
    const s = sat(p);
    for (let k = 0; k < sweeps; k++) {
      const qEvap = this.march(gas, 1e9, true);
      const hfw = W.h(p, this.inputs.fwT ?? this.cfg.feedwater.t);
      // stationair: voedingswater = stoom (+ spui), warmte in de verdamper maakt stoom van de economiseruitgang
      const bd = this.blowdownFlows(p).total;
      const hEco = this.hEcoOut || hfw;
      this.mSteam = Math.max(0, (qEvap - bd * (s.hf - hEco)) / (s.hg - hEco));
      this.mFeed = this.mSteam + bd;
      this.fluidChains(p, hfw, 1e9);
    }
    this.lastBd = this.blowdownFlows(p);
    this.drum.updateQuality(this.mSteam);
    this.out = this.collect(gas, this.mSteam, this.mSteam, 0, 0, 0, p, this.lastBd.total);
  }

  /** roetblazen van één sectie (id) of alle */
  sootblow(id?: string): void {
    for (const s of this.secs) if (!id || s.cfg.id === id) s.foulHours = 0;
  }

  // ── 1. rookgasweg ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** loopt de gasweg af; geeft de warmte naar de verdampers [kW]; dt voor de metaalvertraging (1e9 = stationair) */
  private march(gas: GasInlet, dt: number, steady = false): number {
    const n = gas.n;
    const pg = gas.p ?? P_ATM;
    const mG = massFlow(n);
    const ds = this.drum.state;
    const ts = ds.saturated ? ds.t : Math.max(ds.t, 0);
    let ntot = 0;
    for (let i = 0; i < n.length; i++) if (i !== I.C) ntot += Math.max(0, n[i]);
    const xCO2 = ntot > 0 ? n[I.CO2] / ntot : 0;
    const xH2O = ntot > 0 ? n[I.H2O] / ntot : 0;
    let tg = gas.t;
    let qEvapTot = 0;
    for (const s of this.secs) {
      const c = s.cfg;
      const foul = foulingOf(c.fouling, s.foulHours);
      const r = s.res;
      r.tGasIn = tg;
      r.fouling = foul;
      s.qEvap.clear();
      if (!(mG > 1e-6)) {
        r.tGasOut = tg;
        r.qGas = r.qWall = 0;
        r.k = r.alphaConv = r.alphaRad = 0;
        r.wGas = r.dp = 0;
        s.qSS = 0;
        this.lag(s, dt, steady);
        continue;
      }
      if (c.kind === 'pass') {
        tg = this.marchPass(c, s, n, mG, tg, ts, foul, xCO2, xH2O, pg);
        qEvapTot += r.qGas;
      } else {
        tg = this.marchBank(c, s, n, mG, tg, ts, foul, xCO2, xH2O, pg);
        for (const v of s.qEvap.values()) qEvapTot += v;
      }
      this.lag(s, dt, steady);
    }
    return qEvapTot;
  }

  private marchPass(c: EmptyPassCfg, s: SecState, n: ArrayLike<number>, mG: number, tIn: number, ts: number, foul: number, xCO2: number, xH2O: number, pg: number): number {
    const N = c.slices ?? 8;
    const ductArea = c.width * c.depth;
    const perimeter = 2 * (c.width + c.depth);
    const Awall = perimeter * c.height + (c.extraWall ?? 0);
    const S = beamBox(c.width, c.depth, c.height);
    let tg = tIn;
    let Q = 0;
    let kSum = 0;
    let acSum = 0;
    let arSum = 0;
    let tSurfMax = ts;
    for (let k = 0; k < N; k++) {
      let tOut = tg - 0.1 * (tg - ts);
      let q = 0;
      let w = { kA: 0, k: 0, ac: 0, ar: 0, tSurf: ts };
      for (let it = 0; it < 2; it++) {
        const tm = 0.5 * (tg + tOut);
        const g = gasProps(n, tm, pg);
        w = wallKA({ A: Awall / N, ductArea, perimeter, length: c.height, mGas: mG, g, xCO2, xH2O, tg: tm, ts, foul, S, eps: 0.8, p: pg });
        const C = gasCp(n, tg, tOut);
        q = Math.max(0, C * (tg - ts) * (1 - Math.exp(-w.kA / C)));
        tOut = gasOutlet(n, tg, q);
      }
      Q += q;
      kSum += w.k;
      acSum += w.ac;
      arSum += w.ar;
      tSurfMax = Math.max(tSurfMax, w.tSurf);
      tg = tOut;
    }
    const gIn = gasProps(n, tIn, pg);
    const wv = mG / (gIn.rho * ductArea);
    const r = s.res;
    Object.assign(r, { tGasOut: tg, qGas: Q, qWall: Q, k: kSum / N, alphaConv: acSum / N, alphaRad: arSum / N, tFluidIn: ts, tFluidOut: ts, tMetalMax: tSurfMax, wGas: wv, dp: (c.zeta ?? 1) * 0.5 * gIn.rho * wv * wv });
    s.qSS = Q;
    s.qEvap.set(c.circuit, Q);
    return tg;
  }

  private marchBank(c: BankSectionCfg, s: SecState, n: ArrayLike<number>, mG: number, tIn: number, ts: number, foul: number, xCO2: number, xH2O: number, pg: number): number {
    const r = s.res;
    const bank = bankOf(c);
    const duct = c.ductArea ?? c.tubesPerRow * c.sq * c.length;
    const ductW = duct / c.length;
    const p = this.drum.state.p;
    const evap = c.role === 'evaporator';
    // gemiddelde gastemperatuur: uit de vorige doorgang
    const tOutGuess = r.tGasOut > 0 && r.tGasOut < tIn ? r.tGasOut : tIn - 0.15 * (tIn - ts);
    const tm = 0.5 * (tIn + tOutGuess);
    const g = gasProps(n, tm, pg);
    const fluidT = evap ? ts : 0.5 * (s.tIn + s.tOut);
    const mFluid = evap ? this.circFlow.get(c.circuit ?? '') ?? 10 * Math.max(0.5, this.mSteam) : c.role === 'superheater' ? this.mSteam : this.mFeed;
    let duty;
    try {
      duty = bankDuty(bank, {
        mGas: mG, gas: g, xCO2, xH2O, pWater: Math.max(1.02, p), tWater: evap ? ts : fluidT, mWater: Math.max(1e-4, mFluid), boiling: evap && this.drum.state.saturated,
        foulOut: foul, epsWall: c.epsWall ?? 0.8,
      });
    } catch {
      duty = bankDuty(bank, { mGas: mG, gas: g, xCO2, xH2O, pWater: P_ATM, tWater: Math.min(95, fluidT), mWater: Math.max(1e-4, mFluid), foulOut: foul, epsWall: c.epsWall ?? 0.8 });
    }
    // membraanwanden rond de sectie (verdamper)
    const Awall = c.wallArea ?? 0;
    const wall = wallKA({ A: Awall, ductArea: duct, perimeter: 2 * (ductW + c.length), length: c.sl * c.rows, mGas: mG, g, xCO2, xH2O, tg: tm, ts, foul, S: beamBundle(bank), eps: 0.8, p: pg });
    let tg = tIn;
    let qWall = 0;
    let qBank = 0;
    if (evap) {
      const C = gasCp(n, tIn, tOutGuess);
      const kA = duty.kA + wall.kA;
      const q = Math.max(0, C * (tIn - ts) * (1 - Math.exp(-kA / C)));
      qBank = kA > 0 ? (q * duty.kA) / kA : 0;
      qWall = q - qBank;
      tg = gasOutlet(n, tIn, q);
      s.qEvap.set(c.circuit ?? '', qBank);
      if (Awall > 0) s.qEvap.set(c.wallCircuit ?? '', (s.qEvap.get(c.wallCircuit ?? '') ?? 0) + qWall);
    } else {
      // eerst de wanden (verdamper), dan de bundel (oververhitter/economiser) met ε-NTU
      if (Awall > 0) {
        const C = gasCp(n, tIn, tOutGuess);
        qWall = Math.max(0, C * (tIn - ts) * (1 - Math.exp(-wall.kA / C)));
        tg = gasOutlet(n, tIn, qWall);
        s.qEvap.set(c.wallCircuit ?? '', qWall);
      }
      const Cg = gasCp(n, tg, tOutGuess);
      const Cf = Math.max(0, mFluid) * s.cpEff;
      const ex = exchange(duty.kA, Cg, tg, Cf > 1e-9 ? Cf : 1e-12, s.tIn, c.flow ?? 'counter');
      qBank = Math.max(0, ex.Q);
      tg = gasOutlet(n, tg, qBank);
    }
    const qTot = qWall + qBank;
    const gIn = gasProps(n, tIn, pg);
    const wv = mG / (gIn.rho * duct * (1 - c.dOut / c.sq));
    Object.assign(r, {
      tGasOut: tg, qGas: qTot, qWall, k: duty.k, alphaConv: duty.conv.alpha, alphaRad: duty.alphaRad,
      tFluidIn: evap ? ts : s.tIn, tFluidOut: evap ? ts : s.tOut, tMetalMax: duty.tWall, wGas: wv,
      dp: (c.zetaRow ?? (c.arrangement === 'inline' ? 0.3 : 0.45)) * c.rows * 0.5 * gIn.rho * wv * wv,
    });
    s.qSS = evap ? qTot : qBank;
    return tg;
  }

  /** metaalvertraging oververhitter/economiser */
  private lag(s: SecState, dt: number, steady: boolean): void {
    if (s.cap <= 0) {
      s.qFluid = s.qSS;
    } else if (steady) {
      s.qFluid = s.qSS;
      s.store = 0;
    } else {
      const kA = Math.max(1e-6, (s.res.k * this.areaOf(s.cfg)) / 1000);
      const q0 = s.qFluid;
      s.qFluid += (s.qSS - s.qFluid) * Math.min(1, dt / (s.cap / kA));
      s.store += (s.qSS - 0.5 * (q0 + s.qFluid)) * dt;
    }
    s.res.qFluid = s.qFluid;
  }
  private areaOf(c: GasSectionCfg): number {
    return c.kind === 'bank' ? Math.PI * c.dOut * c.length * c.rows * c.tubesPerRow : 0;
  }

  // ── 3. water/stoom ─────────────────────────────────────────────────────────────────────────────────────────────────
  /** economisers (waterorde) en oververhitters (stoomorde) met de huidige warmte; zet in-/uittredetemperaturen */
  private fluidChains(p: number, hFw: number, _dt: number): void {
    const byId = new Map(this.secs.map((s) => [s.cfg.id, s]));
    const s = sat(p);
    // economisers
    let h = hFw;
    const pEco = p + 1; // iets boven trommeldruk
    for (const id of this.cfg.feedwater.ecoOrder) {
      const x = byId.get(id);
      if (!x) continue;
      x.hIn = h;
      x.tIn = W.tPH(pEco, h).t;
      if (this.mFeed > 1e-4) h += x.qFluid / this.mFeed;
      else h = Math.min(s.hf + 50, h + 0); // stilstaand: water warmt op met het metaal (in de vertraging)
      x.hOut = h;
      const tp = W.tPH(pEco, h);
      x.tOut = tp.t;
      x.cpEff = x.hOut - x.hIn > 1 && x.tOut - x.tIn > 0.5 ? (x.hOut - x.hIn) / (x.tOut - x.tIn) : W.cp(pEco, Math.min(x.tIn, s.ts - 1));
      x.res.tFluidIn = x.tIn;
      x.res.tFluidOut = x.tOut;
    }
    this.hEcoOut = h;
    // oververhitters
    const shDp = this.cfg.steam.shDp * (this.mSteam / this.cfg.steam.mNominal) ** 2;
    const pOut = Math.max(P_ATM, p - shDp);
    let m = this.mSteam;
    h = s.hg;
    const order = this.cfg.steam.shOrder;
    for (let k = 0; k < order.length; k++) {
      const x = byId.get(order[k]);
      if (!x) continue;
      const pk = p - (shDp * k) / Math.max(1, order.length);
      x.hIn = h;
      x.tIn = W.tPH(pk, h).t;
      if (m > 1e-3) {
        // begrensd tot het geldigheidsgebied van IF97 (bij zeer kleine doorstroming en snelle transiënten)
        const pk2 = Math.max(P_ATM, pk - shDp / order.length);
        h = Math.min(W.h(pk2, 780), Math.max(sat(pk2).hf + 1, h + x.qFluid / m));
        x.hOut = h;
        x.tOut = W.tPH(pk2, h).t;
        const dh = x.hOut - x.hIn;
        const dT = x.tOut - x.tIn;
        x.cpEff = dh > 1 && dT > 0.5 ? dh / dT : W.cp(Math.max(P_ATM, pk), W.ts(Math.min(pk, 200)) + 3);
      } else {
        // geen doorstroming: buizen nemen de gastemperatuur aan (droog), stoom blijft verzadigd
        x.hOut = h;
        x.tOut = Math.max(x.tIn, 0.5 * (x.res.tGasIn + x.res.tGasOut));
        x.cpEff = 2.5;
      }
      x.res.tFluidIn = x.tIn;
      x.res.tFluidOut = x.tOut;
      if (this.cfg.steam.attemperatorAfter === order[k] && this.sprayNow > 0 && m > 1e-3) {
        const hSp = hFw;
        h = (m * h + this.sprayNow * hSp) / (m + this.sprayNow);
        m += this.sprayNow;
      }
    }
    this.hSteamOut = h;
    this.tSteamOut = m > 1e-3 ? W.tPH(pOut, h).t : order.length ? byId.get(order[order.length - 1])!.tOut : s.ts;
  }

  /** stoomdebiet uit de afsluiters bij de oververhitteruitgang (zelfconsistent met het drukverlies) */
  private steamFlows(p: number): { m: number; main: number; vent: number; psv: number; psvDrum: number; pOut: number } {
    const st = this.cfg.steam;
    const pNet = this.inputs.pNetwork ?? st.pNetwork;
    const tOut = Math.max(sat(p).ts, this.tSteamOut || 0);
    const rhoAt = (pp: number): number => {
      try {
        return W.rho(pp, Math.max(tOut, W.ts(Math.min(pp, 200)) + 0.5));
      } catch {
        return (pp * 1e5) / (461.5 * (tOut + 273.15));
      }
    };
    const psvOpen = (pp: number, set: number): number => Math.min(1, Math.max(0, (pp - set) / (0.03 * set)));
    const flows = (pOut: number): { main: number; vent: number; psv: number } => {
      const rho = rhoAt(pOut);
      return {
        main: pOut > pNet ? valveFlow(st.mainValveArea * this.inputs.steamValve, pOut, pNet, rho) : 0,
        vent: valveFlow(st.ventArea * this.inputs.ventValve, pOut, P_ATM, rho),
        psv: valveFlow(st.psvArea * psvOpen(pOut, st.psvSet), pOut, P_ATM, rho),
      };
    };
    const dpOf = (m: number): number => st.shDp * (m / st.mNominal) ** 2;
    let lo = 0;
    let hi = 5 * st.mNominal + 10;
    for (let k = 0; k < 50; k++) {
      const m = 0.5 * (lo + hi);
      const f = flows(Math.max(P_ATM, p - dpOf(m)));
      if (f.main + f.vent + f.psv > m) lo = m;
      else hi = m;
    }
    const m = this.drum.state.saturated ? 0.5 * (lo + hi) : 0;
    const pOut = Math.max(P_ATM, p - dpOf(m));
    const f = this.drum.state.saturated ? flows(pOut) : { main: 0, vent: 0, psv: 0 };
    const psvDrum = this.drum.state.saturated ? valveFlow(this.cfg.drum.psvArea * psvOpen(p, this.cfg.drum.psvSet), p, P_ATM, 1 / sat(p).vg) : 0;
    return { m, ...f, psvDrum, pOut };
  }

  private lastBd = { cbd: 0, ibd: 0, total: 0 };
  /** spuidebieten [kg/s]: CBD via de orifice naar de flash tank, IBD naar het (atmosferische) spuivat */
  private blowdownFlows(p: number): { cbd: number; ibd: number; total: number } {
    const b = this.cfg.blowdown;
    // IBD: aftap onderaan (statische hoogte) naar het atmosferische spuivat – werkt ook koud en drukloos (aflaten bij opstart/swell)
    const dpIbd = Math.max(0, p - P_ATM) + (b.ibdHead ?? 0.8);
    // onderkoeld (koude trommel): vloeistoforifice Cd·√(2ρΔp); verzadigd: flashend debiet (tabel)
    const flux = this.drum.state.saturated ? cbdMassFlux(dpIbd) : 0.62 * Math.sqrt(2 * 990 * dpIbd * 1e5);
    const ibd = b.ibdArea * Math.min(1, Math.max(0, this.inputs.ibdValve)) * flux;
    if (!this.drum.state.saturated) return { cbd: 0, ibd, total: ibd };
    const cbd = cbdFlow(b.cbdOrifice, Math.min(1, Math.max(0, this.inputs.cbdValve)), p - b.pFlash);
    return { cbd, ibd, total: cbd + ibd };
  }

  private feedFlow(p: number, tFw: number): number {
    const f = this.cfg.feedwater;
    const A = f.valveArea * Math.max(0, Math.min(1, this.inputs.fwValve));
    if (A <= 0 || this.inputs.fwPump === false) return 0;
    const pShut = this.inputs.fwPumpHead === undefined ? f.pShutoff : f.pShutoff * this.inputs.fwPumpHead;
    const kPump = this.inputs.fwPumpClog === undefined ? f.pumpK : f.pumpK * (1 + this.inputs.fwPumpClog);
    const rho = 1 / W.v(f.pShutoff, tFw);
    const c = 2 * rho * 1e5;
    const m2 = (A * A * c * (pShut - p)) / (1 + A * A * c * kPump);
    return m2 > 0 ? Math.sqrt(m2) : 0;
  }

  // ── 4. circulatie ─────────────────────────────────────────────────────────────────────────────────────────────────
  private circulation(): void {
    const ds = this.drum.state;
    if (!ds.saturated) {
      this.circ = null;
      return;
    }
    const heat = new Map<string, number>();
    for (const s of this.secs) for (const [k, v] of s.qEvap) heat.set(k, (heat.get(k) ?? 0) + v);
    const sys: CirculationSystem = {
      downcomer: this.cfg.circulation.downcomer,
      circuits: this.cfg.circulation.circuits.map((c) => ({ name: c.id, segments: c.segments.map((x) => (x.heat !== undefined ? { ...x, heat: Math.max(0, heat.get(c.id) ?? 0) } : x)) })),
    };
    try {
      this.circ = solveCirculation(sys, { p: ds.p, hFeed: Math.min(this.hEcoOut || sat(ds.p).hf, sat(ds.p).hf) });
    } catch {
      this.circ = null;
      return;
    }
    this.riserSegs = [];
    for (const c of this.circ.circuits) {
      this.circFlow.set(c.name, c.m);
      const cfgC = this.cfg.circulation.circuits.find((x) => x.id === c.name)!;
      const k0 = cfgC.segments.findIndex((x) => x.heat !== undefined);
      c.path.segments.forEach((seg, k) => {
        if (k < k0) return;
        const sc = cfgC.segments[k];
        const v = (sc.n * Math.PI * (sc.dOut - 2 * sc.wall) ** 2 * sc.length) / 4;
        this.riserSegs.push({ xIn: seg.xIn, xOut: seg.xOut, v, heated: k === k0 });
      });
    }
  }
  /** stijgdelen van de laatste circulatieberekening (voor de dampvolumefractie) */
  private riserSegs: { xIn: number; xOut: number; v: number; heated: boolean }[] = [];
  private dpdt = 0;

  /**
   * Gemiddelde dampvolumefractie in de stijgdelen; dx = extra dampgehalte door flashing (drukdaling → zwelling,
   * drukstijging → krimp), lineair opbouwend over het verwarmde deel en volledig in de stijgpijpen erna.
   */
  private alphaTarget(dx: number): number {
    const s = sat(this.drum.state.p);
    // dampvolumefractie met slip (Zivi 1964: S = (ρf/ρg)^(1/3)). Homogeen (S = 1) overschat de damp bij lage druk sterk
    // (bij 1 bar is vg/vf ≈ 1600): zonder slip gaf het eerste koken bij een koude opstart een onrealistische swell van ~300 mm.
    const S = Math.cbrt(s.vg / s.vf);
    let va = 0;
    let vt = 0;
    for (const r of this.riserSegs) {
      let a = 0;
      for (let j = 0; j <= 4; j++) {
        const f = j / 4;
        const x0 = r.xIn + (r.xOut - r.xIn) * f + dx * (r.heated ? f : 1);
        const x = Math.min(1, Math.max(0, x0));
        a += (x * s.vg) / (x * s.vg + S * (1 - x) * s.vf) / 5;
      }
      va += a * r.v;
      vt += r.v;
    }
    return vt > 0 ? va / vt : 0;
  }

  // ── tijdstap ───────────────────────────────────────────────────────────────────────────────────────────────────────
  step(dt: number, gasIn: GasInlet): BoilerOutputs {
    const inp = this.inputs;
    for (const s of this.secs) s.foulHours += (dt / 3600) * (inp.foulingSpeed ?? 1) * this.foulingFactor * (massFlow(gasIn.n) > 0.01 ? 1 : 0);
    const p0 = this.drum.state.p;
    const gas = this.leakInto(gasIn, p0);
    const tFw = inp.fwT ?? this.cfg.feedwater.t;
    const hFw = W.h(Math.max(p0 + 1, 2), tFw);
    // 1–2: gasweg; eerst een doorgang zonder tijd om de medium-temperaturen bij te werken
    this.march(gas, 0, false);
    this.fluidChains(p0, hFw, 0);
    const qEvap = this.march(gas, dt, false);
    // 3: water/stoom
    this.mFeed = this.feedFlow(p0, tFw);
    const fl = this.steamFlows(p0);
    // inspuiting na de oververhitter zit in het afsluiterdebiet; de trommel levert de rest
    const spray = this.cfg.steam.attemperatorAfter && inp.fwPump !== false ? Math.min(inp.spray, 0.5 * fl.m) : 0;
    this.sprayNow = spray;
    this.mSteam = Math.max(0, fl.m - spray);
    this.fluidChains(p0, hFw, dt);
    const ds0 = this.drum.state;
    const hIn = this.mFeed > 1e-6 ? this.hEcoOut : hFw;
    const bdf = this.blowdownFlows(p0);
    const bd = bdf.total; // IBD ook koud (aflaten); CBD is 0 zolang niet verzadigd
    this.lastBd = bdf;
    const psvLeak = this.psvPassing > 0 && this.drum.state.saturated ? valveFlow(this.cfg.drum.psvArea * this.psvPassing, p0, P_ATM, 1 / sat(p0).vg) : 0;
    // economiserlek: het voedingswater is gemeten (FT-07001) maar een deel bereikt de trommel niet;
    // oververhitterlek: de trommel levert meer stoom dan er naar de stoomkleppen gaat
    const mFeedDrum = Math.max(0, this.mFeed - this.ecoLeakNow);
    this.drum.stepDrum(dt, { Q: qEvap, mFeed: mFeedDrum, hFeed: hIn, tdsFeed: this.cfg.feedwater.tds, mSteam: this.mSteam + fl.psvDrum + psvLeak + this.shLeakNow, mBlowdown: bd + this.leakNow });
    // 4: circulatie
    this.circTimer -= dt;
    if (this.circTimer <= 0) {
      this.circTimer = this.cfg.circulation.interval ?? 2;
      this.circulation();
    }
    // flashing in de stijgdelen bij drukverandering → krimp/zwelling
    this.dpdt += ((this.drum.state.p - p0) / dt - this.dpdt) * Math.min(1, dt / 2);
    const mCirc = [...this.circFlow.values()].reduce((a, v) => a + v, 0);
    const flash = this.drum.flashRate(this.dpdt);
    const share = this.drum.vRiser / Math.max(1e-6, this.drum.state.vWater + this.drum.alpha * this.drum.vRiser);
    const dx = mCirc > 1e-3 ? (flash * share) / mCirc : 0;
    this.drum.relaxAlpha(this.drum.state.saturated ? this.alphaTarget(dx) : 0, dt);
    this.out = this.collect(gas, fl.m, fl.main, fl.vent, fl.psv, fl.psvDrum, fl.pOut, bd);
    return this.out;
  }

  /**
   * verdamperlek: water uit de trommel stroomt (∝ √druk) naar de gaszijde en verdampt daar. Het rookgas krijgt het
   * waterdamp erbij en koelt af met de verdampingswarmte; de trommel verliest het water (zoals spuien).
   */
  private leakInto(gas: GasInlet, p: number): GasInlet {
    this.leakNow = 0;
    this.shLeakNow = 0;
    this.ecoLeakNow = 0;
    if ((this.evapLeak <= 0 && this.shLeak <= 0 && this.ecoLeak <= 0) || p <= P_ATM + 0.05) return gas;
    const pRef = Math.max(2, 0.9 * this.cfg.drum.psvSet);
    const f = Math.min(1.2, Math.sqrt((p - P_ATM) / (pRef - P_ATM)));
    const s = sat(p);
    this.leakNow = this.evapLeak * f;
    // economiser alleen zolang de pomp voedt (lekdebiet ≤ voedingsdebiet van de vorige stap)
    this.ecoLeakNow = Math.min(this.ecoLeak * f, this.mFeed);
    // oververhitter alleen als er stoom is
    this.shLeakNow = this.drum.state.saturated ? this.shLeak * f : 0;
    const m = this.leakNow + this.ecoLeakNow + this.shLeakNow;
    const n = Array.from(gas.n);
    n[I.H2O] += m / 18.0152;
    const cp = Math.max(1e-6, cpFlow(n, gas.t));
    const tFw = this.inputs.fwT ?? this.cfg.feedwater.t;
    // kW: verdamperwater verdampt; economiserwater (voedingswatertemperatuur) wordt opgewarmd en verdampt;
    // oververhitterstoom (± verzadigd + 100 K) wordt op gastemperatuur gebracht
    const q = this.leakNow * (s.hg - s.hf + 2.0 * Math.max(0, gas.t - s.ts))
      + this.ecoLeakNow * (s.hg - s.hf + 4.2 * Math.max(0, s.ts - tFw) + 2.0 * Math.max(0, gas.t - s.ts))
      + this.shLeakNow * 2.2 * (gas.t - (s.ts + 100));
    return { ...gas, n, t: gas.t - q / cp };
  }

  malfunctions(): { id: string; label: string; min: number; max: number; default: number; unit?: string }[] {
    return [
      { id: 'evapLeak', label: 'Lek verdamperpijp (bij ontwerpdruk)', min: 0, max: 2, default: 0, unit: 'kg/s' },
      { id: 'shLeak', label: 'Lek oververhitterpijp (bij ontwerpdruk)', min: 0, max: 1, default: 0, unit: 'kg/s' },
      { id: 'ecoLeak', label: 'Lek economiserpijp (bij ontwerpdruk)', min: 0, max: 2, default: 0, unit: 'kg/s' },
      { id: 'psvPassing', label: 'Trommelveiligheidsklep laat door', min: 0, max: 0.2, default: 0 },
      { id: 'foulingFactor', label: 'Versnelde vervuiling (× snelheid)', min: 1, max: 200, default: 1 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'evapLeak') this.evapLeak = Math.max(0, v);
    else if (id === 'shLeak') this.shLeak = Math.max(0, v);
    else if (id === 'ecoLeak') this.ecoLeak = Math.max(0, v);
    else if (id === 'psvPassing') this.psvPassing = Math.min(1, Math.max(0, v));
    else if (id === 'foulingFactor') this.foulingFactor = Math.max(0, v);
  }
  getMalfunction(id: string): number {
    if (id === 'shLeak') return this.shLeak;
    if (id === 'ecoLeak') return this.ecoLeak;
    return id === 'evapLeak' ? this.evapLeak : id === 'psvPassing' ? this.psvPassing : id === 'foulingFactor' ? this.foulingFactor : 0;
  }

  private collect(gas: GasInlet, m: number, main: number, vent: number, psv: number, psvDrum: number, pOut = this.drum.state.p, bd = 0): BoilerOutputs {
    const ds = this.drum.state;
    const sections = this.secs.map((s) => ({ ...s.res }));
    const last = sections[sections.length - 1];
    const mG = gas.n.length ? massFlow(gas.n) : 0;
    const dew = mG > 0 ? dewPoints(gas.n, gas.p ?? P_ATM, { so3FromSO2: this.cfg.so3FromSO2 ?? 0.02 }) : dewPoints(AIR, P_ATM);
    // koudste wand aan de gaszijde: economiser-ingang (≈ voedingswater + kleine opwarming) of de laatste verdamper
    const ecoFirst = this.secs.find((s) => s.cfg.id === this.cfg.feedwater.ecoOrder[0]);
    const coldWall = ecoFirst ? ecoFirst.tIn + 0.05 * Math.max(0, ecoFirst.res.tGasOut - ecoFirst.tIn) : ds.t;
    const tFw = this.inputs.fwT ?? this.cfg.feedwater.t;
    // heetste buis van de oververhitters (debietsonbalans over de collector)
    for (const x of sections) {
      const cfg = this.cfg.gasPath.find((g) => g.id === x.id)!;
      if (cfg.kind !== 'bank' || cfg.role !== 'superheater') continue;
      const U = cfg.flowUnbalance ?? 0;
      const sx = this.secs.find((s) => s.cfg.id === x.id)!;
      if (m > 1e-3 && U > 0 && sx.qFluid > 0 && x.tGasIn > x.tFluidOut) {
        const per = Math.max(1, cfg.parallelPaths);
        try {
          const tHot = tubeOutletTemperature(
            { tGasIn: x.tGasIn, tGasOut: x.tGasOut, tIn: x.tFluidIn, hIn: sx.hIn, qMean: sx.qFluid / per, tOutMean: x.tFluidOut, h: (t) => W.h(ds.p, t) },
            ((m / per) * (100 - U)) / 100,
          );
          x.tMetalMax = Math.max(x.tMetalMax, tHot + (x.tMetalMax - x.tFluidOut));
        } catch {
          /* buiten bereik: wandtemperatuur van de gemiddelde buis */
        }
      }
    }
    const qGas = sections.reduce((a, s) => a + s.qGas, 0);
    const qEvap = this.secs.reduce((a, s) => a + [...s.qEvap.values()].reduce((b, v) => b + v, 0), 0);
    const ecoSteaming = this.cfg.feedwater.ecoOrder.some((id) => {
      const s = this.secs.find((x) => x.cfg.id === id)!;
      return ds.saturated && s.hOut > sat(ds.p).hf;
    });
    const shMax = Math.max(0, ...sections.filter((s) => s.role === 'superheater').map((s) => s.tMetalMax));
    return {
      drum: ds,
      steam: { m, main, vent, psv, psvDrum, t: this.tSteamOut || ds.t, p: pOut, h: this.hSteamOut },
      feedwater: { m: this.mFeed, t: tFw, tEcoOut: this.hEcoOut ? W.tPH(ds.p + 1, this.hEcoOut).t : tFw, hEcoOut: this.hEcoOut, blowdown: bd },
      blowdown: { cbd: { m: this.lastBd.cbd, h: this.drum.hWater }, ibd: { m: this.lastBd.ibd, h: this.drum.hWater }, p: ds.p },
      quality: this.drum.quality,
      gas: { tIn: gas.t, tOut: last ? last.tGasOut : gas.t, m: mG, dp: sections.reduce((a, s) => a + s.dp, 0), q: qGas, dew, coldWall, dewMargin: coldWall - (dew.governing + 5) },
      sections,
      qEvaporator: qEvap,
      circulation: this.circ,
      alarms: {
        levelLow: ds.levelMm < this.drum.levels.l,
        levelHigh: ds.levelMm > this.drum.levels.h,
        levelHighHigh: ds.levelMm > this.drum.levels.hh,
        levelLowLow: ds.levelMm < this.drum.levels.ll,
        conductivityHigh: this.drum.quality.tds > (this.cfg.drum.tdsMax ?? 150),
        carryover: this.drum.quality.carryover > 0.002,
        pressureHigh: ds.p > 0.97 * this.cfg.drum.psvSet,
        steamingEconomiser: ecoSteaming,
        lowCirculation: !!this.circ && this.circ.circuits.some((c) => c.stagnant || !c.stable || c.xOut > 0.3),
        superheaterOverheat: shMax > (this.cfg.shMetalLimit ?? 480),
        acidDewPoint: mG > 0.1 && coldWall < dew.governing + 5,
      },
      metalStore: this.secs.reduce((a, s) => a + s.store, 0),
    };
  }
}

function emptyResult(c: GasSectionCfg, t: number): SectionResult {
  return {
    id: c.id, name: c.name, kind: c.kind, role: c.kind === 'pass' ? 'wall' : c.role, tag: c.tag,
    tGasIn: t, tGasOut: t, qGas: 0, qFluid: 0, qWall: 0, k: 0, alphaConv: 0, alphaRad: 0, fouling: c.fouling.clean,
    tFluidIn: t, tFluidOut: t, tMetalMax: t, wGas: 0, dp: 0,
  };
}
