/**
 * Koppeling procesmodel ↔ DCS voor de rotary kiln (laag 1 ↔ laag 2), volgens de P&ID's
 * (voeding, kiln, lansen, SCC + ontslakking, kilnbrander, SCC-brander).
 *
 * Alleen DCS-/SPLC-bubbels (cirkel in vierkant, al dan niet met ruit) worden modules; lokale instrumenten (cirkel) niet.
 * Discrete eindschakelaars (ZSO/ZSC/ZC/ZSH/ZSL/ZSB/ZSA) zijn DCS-ingangen zonder eigen module: ze verschijnen als
 * terugmelding op het display en sturen de equipment modules.
 *
 * Deelconfiguraties:
 *   burnerUnit.ts  B-02001 (SEQ-02001) en B-04001 (SEQ-04001): LFO-skid, F-05001 / F-06001, BMS
 *   lanceUnit.ts   L-02001, L-02002, L-04001, L-02003, L-04002
 *   sccUnit.ts     I-04001 SCC, F-04001, noodschoorsteen XV-04001, C-04001 ontslakker
 *
 * Regelingen kiln (interpretatie van de signaallijnen):
 *   TICS-04002 (kiln-uitlaat 2oo3) split range: 50–100 % → TCV-05001 (LFO B-02001),
 *              0–50 % → extra primaire lucht ("kiln-temperatuur via verbrandingslucht", PD); CAS-SP voor de lansen
 *   AIC-08004  (O2 ketel-uitlaat AIAS-08004) → extra lucht bij laag O2 (hoge keuze met TICS-04002)
 *   FY-02001   lucht-SP = max(min. lucht, λ·stoich. lucht afval (20-min gem.) en kiln-lansen + max(extra lucht TIC, AIC))
 *   FICAS-02001 (FT-02001) split: 0–30 % → TCV-02001 (FO) knijpt bij minimumtoerental, 30–100 % → SIC-02002 (VSD M-02001)
 *   PIC-02006  kilndruk → ID-fan (rand van het model)
 *   PICS-02001 2oo3 kilndruk SH → BMS-trip + voeding stop ; PICAS-02004 / PIAS-02003 SLL (luchtdruk kiln-inlaat)
 *
 * Voeding: EM-01005 voedingscyclus (kleppen-luchtsluis → luik → pusher, ≈ 20 cycli/h), EM-01001 vatenlader,
 * EM-01003/EM-01004 bakkenkippers. Vergrendelingen uit PD §2.1 als DC-condities.
 *
 * VOORLOPIGE TAGS (actuatoren hebben op de P&ID enkel eindschakelaars of geen tag): XV-01001 (bovenste kleppen),
 * XV-01005 (onderste kleppen), XY-01009 (pusher), XV-01011 (kiln-luik), XV-01013 (schuifdeur), XY-01015 (vatenram),
 * XV-01023/XV-01032 (trechterkleppen), XY-01025/XY-01034 (klemmen), SIC-01001, SIC-02003, M-02003/M-02004 (kilnaandrijving),
 * AIC-08004, SEQ-02001/SEQ-04001, BZY-05001/06001, SIC-04001, SIC-04002, TIC-04001, M-04002, XV-04002, EM-xxxxx.
 *
 * Wat nog op de tijdelijke basisregeling (model/process/plant/basicControl.ts) draait: de ID-fan-randvoorwaarde en de
 * (bij niet aanwezige) rookgasrecirculatie; alle andere schrijfacties komen van de DCS hieronder.
 */
import { NOISE } from '../model/process/core/instruments';
import { Plant } from '../model/control/plant';
import { AnalogInput } from '../model/control/ai';
import type { DiscreteDevice } from '../model/control/discrete';
import type { EquipmentModule } from '../model/control/em';
import type { AlarmDef } from '../model/control/types';
import type { Pid } from '../model/control/pid';
import { DEFAULT_SEQ_CFG, type BurnerIo, type BurnerSeqCfg, type BurnerSequence } from '../model/control/burnerSequence';
import { RotaryKilnPlant } from '../model/process/plant/plant';
import { BasicControl } from '../model/process/plant/basicControl';
import { OilBurnerSkid, B02001_OIL, B04001_OIL } from '../model/process/burner/oilSkid';
import type { GasValve } from '../model/process/burner/gasValve';
import { SolidWasteFeed, type Cylinder } from '../model/process/feed/feed';
import type { LanceCfg } from '../model/process/kiln/lance';
import { DESIGN, type Design } from '../model/process/plant/design';
import { CLAMP_CFG, CYL_CFG, IGN_CFG, LIFT_CFG, MOTOR_CFG, RAM_CFG, VALVE_CFG, W, dcsKit, med3 } from './dcsKit';
import { buildBurnerUnit, type BurnerUnit } from './burnerUnit';
import { buildLanceUnit, type LanceLine, type LanceUnit } from './lanceUnit';
import { buildAnalyserUnit } from './analyzerUnit';
import { buildSccUnit, type SccUnit } from './sccUnit';
import { buildBoilerUnit, type BoilerUnit } from './boilerUnit';
import { buildBfwUnit, type BfwUnit } from './bfwUnit';
import { WaterSteamCycle, PLANT_WATER_STEAM } from '../model/process/boiler/waterSteam';
import { mwMix } from '../model/process/thermo/thermo';
import { FgtTrain } from '../model/process/fgt/train';
import { PLANT_FGT } from '../model/process/fgt/projects';
import { kgGas } from '../model/process/fgt/stream';
import { buildFgtUnit, type FgtUnit } from './fgtUnit';
import { buildIdFanUnit, type IdFanUnit } from './idFanUnit';
import { HvMotor, IDF_MOTOR } from '../model/process/plant/hvMotor';
import type { GasInlet } from '../model/process/boiler/boiler';
import { registerMalfunctions } from './malfunctionRegistry';
import { buildElectricalUnit } from './electricalUnit';
import type { ElectricalSystem } from '../model/process/electrical/electrical';
import { buildTracerUnit } from './tracerUnit';
import { buildDenoxUnit } from './denoxUnit';
import { UnitRegistry, type UnitContext } from './unit';
import { CauseEffect } from '../model/control/ce';

/** ID-fan-toerental (%) tijdens een SIS-trip / open noodschoorsteen */
export const ID_FAN_SIS_MIN = 25;

/** λ voor de afvalvoeding en de kiln-lansen in de luchtvraag FY-02001 (feed-forward) */
export const LAMBDA_WASTE = 1.3;
export const AIR_EXTRA_MAX = 18000; // Nm³/h extra primaire lucht bij TICS 0 %
export const AIR_MIN = 4000; // Nm³/h minimale primaire lucht in bedrijf
/** FICAS-02001 split: onder deze uitgang knijpt TCV-02001, erboven regelt het toerental */
export const FIC_SPLIT = 30;
export const FAN_MIN = 0.2;
/** rekenstap van de water-/stoomkringloop in de wereld [s] */
export const WS_DT = 2;

/** valve proving voor de olietreinen (mbarg tussen de blokkleppen) */
const OIL_VPS = { stab: 8, quick: 4, test: 22, lowLim: 1500, highLim: 5000 };

export const KILN_SEQ_CFG: BurnerSeqCfg = {
  ...DEFAULT_SEQ_CFG,
  purgeFlow: 9000, lightOffFlow: 3000, coolFlow: 6000, lowFirePos: 30,
  purgeVolume: DESIGN.volumes.kiln + DESIGN.volumes.dc + DESIGN.volumes.scc, purgeMinTime: 60,
  fsll: 2000, pFuelLL: 5000, pFuelHH: 9500, pIaL: 3, tStackHH: 1400, flameOn: 20, ffrt: 3,
  heat: { t1: 400, t2: 700, sp: 1000, rate: 60 }, wastePermissive: 850, coolEnd: 250, vps: OIL_VPS,
  flameMode: 'pilotMain', vents: false,
  // FD 02.10 / BMS-beschrijving BMS /  SRS: 3 ontstekingspogingen (vloeibare brandstof), 60 s doorblazen ertussen,
  // ontstekingsvrijgave 10 min na het voorspoelen; opwarmprofiel 300 s op 400 °C, 50 °C/h tot 700 °C, 100 °C/h tot het SP
  ignitionTrials: 3, retryWait: 60, ignitionRelease: 600,
  heatProfile: { hold: 300, rate1: 50, rate2: 100 },
  onOff: { on: 950, off: 1025, load: 60 }, lancePurgeTime: 30,
  labels: {
    esd: 'Noodstop S1/S2/S3-02001',
    ia: 'Perslucht brandstofskid laag (XV-05010, PCV-05001/05002)',
    blower: 'Ventilator F-05001 (M-05001) of F-02001 (M-02001) gestopt',
    fsll: 'Primaire lucht laag-laag FICAS-02001 (SLL)',
    pll: 'LFO-druk laag-laag PIAS-05005 (SLL)',
    phh: 'LFO-druk hoog-hoog PIAS-05007 (SHH)',
    flame: 'Vlamverlies B-02001 (BA-05001 waakvlam / BI-05001 hoofdvlam, SLL)',
    tchh: 'Temperatuur uitlaat kiln hoog-hoog TIA-04002A/B/C (2oo3)',
    tsthh: 'Kilntemperatuur hoog-hoog TIA-02001',
    kphh: 'Kilndruk hoog PICS-02001 (2oo3, SH)',
    ext: 'Noodschoorsteen XV-04001 open – eerst RESET UC-04001 (BMS- of SCC-scherm; de oorzaak moet weg zijn)',
    permValves: 'Olieafsluiters dicht (ZSC XV-05005/06/07/08)',
    permFlame: 'Geen vlam gezien (BI-05001 / BA-05001)',
    permP: 'Kilndruk niet hoog (PICS-02001)',
    permIa: 'Perslucht brandstofskid OK',
    permFuel: 'LFO-druk OK (PIAS-05005)',
    fanNoStart: 'Ventilator F-05001 / F-02001 start niet',
    lowFire: 'Laagvuurpositie niet bevestigd (ZI-05001 TCV-05001 / luchtdebiet)',
    valves: 'XV-05007/XV-05008',
  },
};

export const SCC_SEQ_CFG: BurnerSeqCfg = {
  ...KILN_SEQ_CFG,
  purgeFlow: 3000, lightOffFlow: 800, coolFlow: 600, purgeVolume: DESIGN.volumes.dc + DESIGN.volumes.scc, fsll: 300,
  tStackHH: 1350, heat: { t1: 400, t2: 700, sp: 1100, rate: 100 }, coolEnd: 300,
  onOff: { on: 1080, off: 1150, load: 95 },
  labels: {
    esd: 'Noodstop (S1/S2/S3-02001)',
    ia: 'Perslucht brandstofskid laag (XV-06010, PCV-06001/06002)',
    blower: 'Ventilator F-06001 (M-06001) gestopt',
    fsll: 'Branderlucht laag-laag FICAS-06008 (SLL)',
    pll: 'LFO-druk laag-laag PIAS-06005 (SLL)',
    phh: 'LFO-druk hoog-hoog PIA-06007 (H)',
    flame: 'Vlamverlies B-04001 (BA-06001 waakvlam / BI-06001 hoofdvlam, SLL)',
    tchh: 'SCC-temperatuur hoog-hoog TI-04001A/B/C (2oo3, SIS)',
    tsthh: 'SCC-temperatuur hoog-hoog TICAS-04001 (SHH)',
    kphh: 'Kilndruk hoog PICS-02001 (2oo3, SH)',
    ext: 'Noodschoorsteen XV-04001 open – eerst RESET UC-04001 (BMS- of SCC-scherm; de oorzaak moet weg zijn)',
    permValves: 'Olieafsluiters dicht (ZSC XV-06005/06/07/08)',
    permFlame: 'Geen vlam gezien (BI-06001 / BA-06001)',
    permWaste: 'Afvalvoeding: geen voorwaarde voor de SCC-brander',
    permP: 'Kilndruk niet hoog (PICS-02001)',
    permIa: 'Perslucht brandstofskid OK',
    permFuel: 'LFO-druk OK (PIAS-06005)',
    fanNoStart: 'Ventilator F-06001 start niet',
    lowFire: 'Laagvuurpositie niet bevestigd (ZI-06001 TCV-06001 / luchtdebiet)',
    valves: 'XV-06007/XV-06008',
  },
};

/** vloeistoflansen deze installatie; capaciteiten en drukken zijn aannames (niet in de aangeleverde documenten) */
export const PLANT_LANCES: LanceCfg[] = [
  { tag: 'L-02001', name: 'RK LCV waste', fuelId: 'LLC', target: 'kiln', maxKgh: 600, pPumpBarg: 8, atomizing: true, atomMaxNm3h: 150, pAtomNomBarg: 3, density: 1010, doubleBlock: true },
  { tag: 'L-02002', name: 'RK pasty waste', fuelId: 'SLU', target: 'kiln', maxKgh: 500, pPumpBarg: 15, atomizing: false, density: 1100, strokeTime: 8, doubleBlock: true },
  { tag: 'L-02003A', name: 'RK HCV waste', fuelId: 'LHC', target: 'kiln', maxKgh: 300, pPumpBarg: 8, atomizing: true, atomMaxNm3h: 120, pAtomNomBarg: 3, density: 900, doubleBlock: true },
  { tag: 'L-02003B', name: 'RK HCV halogen waste', fuelId: 'LHX', target: 'kiln', maxKgh: 250, pPumpBarg: 8, atomizing: true, pAtomNomBarg: 3, density: 1150, doubleBlock: true },
  { tag: 'L-04001', name: 'SCC LCV waste', fuelId: 'LLC', target: 'scc', maxKgh: 500, pPumpBarg: 8, atomizing: true, atomMaxNm3h: 130, pAtomNomBarg: 3, density: 1010, doubleBlock: true },
  { tag: 'L-04002A', name: 'SCC HCV waste', fuelId: 'LHC', target: 'scc', maxKgh: 300, pPumpBarg: 8, atomizing: true, atomMaxNm3h: 120, pAtomNomBarg: 3, density: 900, doubleBlock: true },
  { tag: 'L-04002B', name: 'SCC HCV halogen waste', fuelId: 'LHX', target: 'scc', maxKgh: 250, pPumpBarg: 8, atomizing: true, pAtomNomBarg: 3, density: 1150, doubleBlock: true },
];
/** eigen lansen en grotere branderventilatoren F-05001 / F-06001 (6 MW LFO, λ 1,3 → ≈ 9000 Nm³/h, aanname) */
export const PLANT_DESIGN: Design = {
  ...DESIGN,
  lances: PLANT_LANCES as Design['lances'],
  fans: { ...DESIGN.fans, kbu: { ...DESIGN.fans.kbu, qDesign: 2.6, dpDesign: 4500, dpShutoff: 6000 }, sbu: { ...DESIGN.fans.sbu, qDesign: 2.6, dpDesign: 4500, dpShutoff: 6000 } },
  av: { ...DESIGN.av, burnerRegister: 0.05 },
  volumes: { ...DESIGN.volumes, kbuHdr: 4, sbuHdr: 4 },
};

export interface KilnWorld {
  plant: Plant;
  k: RotaryKilnPlant;
  bc: BasicControl;
  feed: SolidWasteFeed;
  /** steunbranders: B-02001 (kiln, SEQ-02001) en B-04001 (SCC, SEQ-04001) */
  rk: BurnerUnit;
  scc: BurnerUnit;
  /** SCC I-04001, F-04001, noodschoorsteen, ontslakker C-04001 */
  sccu: SccUnit;
  lances: LanceUnit[];
  /** water-/stoomkringloop (ketel B-08001, ontgasser, buffertank, spuivat) en de DCS-units P&ID */
  ws: WaterSteamCycle;
  boiler: BoilerUnit;
  bfw: BfwUnit;
  /** rookgasreiniging (fysica) en haar DCS-configuratie */
  fgt: FgtTrain;
  fgtu: FgtUnit;
  /** ID-fan F-14001 (HS-motor M-14001, SIC-14001) en schouw T-14001 */
  idfu: IdFanUnit;
  /** = rk.seq / rk.io (kiln-BMS, voor bestaande schermen en scenario's) */
  seq: BurnerSequence;
  io: BurnerIo;
  /** noodstoppen: hs100 = BMS-display (compatibel met TO), s = S1/S2/S3-02001 (links, rechts, controlekamer) */
  esd: { hs100: boolean; s: [boolean, boolean, boolean] };
  /** automatische voedingscyclus EM-01005 */
  feedAuto: { on: boolean; perHour: number; timer: number; batchKg: number };
  /** waarom de afvalvoeding nu niet vrijgegeven is (null = vrij) – voor meldingen op het HMI; hardOnly: alleen noodstop/BMS */
  feedBlockReason(hardOnly?: boolean): string | null;
  notes: Record<string, number | boolean>;
  /** elektrische verdeling (net, borden, MCC's, motoren) */
  el: ElectricalSystem;
  /** regelunits (blokken in fase PRE/POST); de instructeur kan ze uitschakelen */
  units: UnitRegistry;
}

/** kilnfront (TIA-02001): override-setpunt TIC-02001 en voedingsblokkering met hysterese [°C] */
/** soft-start van de automatische voeding na een stilstand (s; min = startfractie van de cadans) */
export const FEED_RAMP = { idle: 900, min: 0.25, ramp: 1200 };
// override onder het natuurlijke front in bedrijf (~750 °C met volle primaire lucht), zodat TIC-02001 alleen na een voedingsstop ingrijpt;
// vrijgave (720) ≤ override-SP (730), anders blijft de voeding na een stop geblokkeerd
export const KILN_FRONT = { high: 1000, override: 730, block: 680, release: 720 } as const;

export function buildKilnWorld(state: 'cold' | 'hot' = 'cold'): KilnWorld {
  const plant = new Plant('Rotary Kiln', 7, 'RK_AREA', 'CTLR-RK1');
  plant.addNode({ name: 'CTLR-RK1', type: 'Controller', primaryOk: true, secondaryOk: true });
  plant.addNode({ name: 'SPLC-RK1', type: 'Controller', primaryOk: true, secondaryOk: true });
  const k = new RotaryKilnPlant(PLANT_DESIGN);
  const bc = new BasicControl(k);
  bc.on.kbu = false;
  bc.on.sbu = false;
  bc.on.ram = false;
  for (const key of Object.keys(bc.lanceSp)) bc.lanceSp[key] = 0;
  const lfo = () => k.fuels.get('LFO');
  const rkSkid = new OilBurnerSkid(B02001_OIL, lfo);
  const sccSkid = new OilBurnerSkid(B04001_OIL, lfo);
  const feed = new SolidWasteFeed();
  feed.bulk = (id) => (k.fuels.has(id) ? k.fuels.get(id).density : 400);
  feed.blend = { ...DESIGN.ram.blend };
  k.ext.feed = feed;
  k.ext.burner = rkSkid;
  k.ext.sccBurner = sccSkid;
  const ws = new WaterSteamCycle(PLANT_WATER_STEAM);
  const fgt = new FgtTrain(PLANT_FGT);
  const esd = { hs100: false, s: [false, false, false] as [boolean, boolean, boolean] };
  // 12 cycli/h ≈ 2,1 t/h afval: de doorzet waarop de warme toestand (initHot) in evenwicht is (kiln-uitlaat ~SP met
  // TICS-04002 ~33 % in het extra-luchtgebied); met 20/h liep de kiln naar 1055 °C bij maximale primaire lucht
  const feedAuto = { on: false, perHour: 12, timer: 0, batchKg: 150 };
  const U = {
    CHUTE: 'C-01005', APRON: 'C-01002', DRUM: 'C-01001', BIN1: 'C-01003', BIN2: 'C-01004', HYD: 'P-01001',
    KILN: 'H-02001', PAF: 'F-02001', SEAL: 'F-02002', FUEL: 'B-02001',
  };
  const kit = dcsKit(plant);
  const ai = kit.ai;
  // regelunits: elke unit een blok in de geordende lijst (uit te schakelen door de instructeur)
  const units = new UnitRegistry(plant);
  const uc: UnitContext = { plant, kit };
  const pv = (t: string): number => plant.ai(t).pv;
  const eStopAny = (): boolean => esd.hs100 || esd.s.some(Boolean);
  const flueToBoiler = (): GasInlet => flueGas(k);
  /**
   * Rookgasreiniging na de ketel: debiet = stroom door de FGT-weerstand van het gasnetwerk, temperatuur = ketelui­tlaat.
   * Terugkoppeling naar het netwerk: de weerstand (av) volgt uit de berekende FGT-drukval, de massa die de FGT toevoegt
   * (water, lucht) gaat als bron naar de ID-fan, en de ID-fan zuigt het natte, koude gas na de scrubber aan.
   */
  const stepFgt = (dt: number): void => {
    const comp = k.flueComp;
    const m = Math.max(0, k.oFgt.m);
    const mw = mwMix(comp);
    const nTot = m / mw;
    // NOx uit het model aan de SCC-uitlaat (molfractie, zelfde vertraging als de samenstelling); ± 5 % als NO2
    fgt.stepGas(dt, { n: comp.map((x) => (x * m) / mw), t: k.boilerOutT, p: k.nBoil.p / 1e5, no: 0.95 * k.fgXNOx * nTot, no2: 0.05 * k.fgXNOx * nTot });
    const st = fgt.at.stack;
    if (m > 0.3) {
      const rhoM = k.oFgt.rhoOverride ?? (k.nBoil.rho + k.nIdf.rho) / 2;
      const target = Math.min(3, Math.max(0.1, m / Math.sqrt(rhoM * Math.max(50, fgt.dp)))); // gasOrifice: m = av·√(ρ·Δp)
      k.oFgt.av += (target - k.oFgt.av) * 0.3;
      k.sFgt.mSet = Math.max(0, kgGas(st) - kgGas(fgt.at.inlet));
      k.idfGas = { t: st.t, mw: mwMix(st.n) };
    } else {
      k.sFgt.mSet = 0;
      k.idfGas = { t: fgt.scrubber.T, mw: 28.9 };
    }
  };
  /** toestand van de wereld-logica die per tijdstap verandert (in snapshots; geen veranderlijke closures) */
  const S = plant.state.add('kilnWorld', {
    kilnRampSp: 0.4, rotLostT: 0, coldRunAct: false, notRunningHotT: 0, kilnFrontCold: false, feedRampT: 1e9, ticRemote: false, ticasRemote: false,
  });
  // late binding (de units worden verderop gebouwd)
  let rk!: BurnerUnit;
  let scc!: BurnerUnit;
  let sccu!: SccUnit;
  let bu!: BoilerUnit;
  let fgtu!: FgtUnit;
  const seqRef = (): BurnerSequence => rk.seq;

  // P&ID – voeding
  ai('LIAS-01001', 'Feeding chute C-01005 level (LT-01001)', U.CHUTE, '%', 0, 100, [W('WARNING', 'HI_ALM', 80), W('CRITICAL', 'HI_HI_ALM', 90)], () => feed.topLevel, 0, 2);
  ai('WIAS-01001', 'Feeding chute C-01005 weight (WT-01001)', U.CHUTE, 'kg', 0, 3000, [W('WARNING', 'HI_ALM', 1500), W('CRITICAL', 'HI_HI_ALM', 2000)], () => (feed.wt01001Fail ? 0 : feed.topKg), 0, 2);
  const tiaA = ai('TIAS-01001A', 'Feeding chute temperature A (SPLC)', U.CHUTE, 'degC', 0, 400, [W('WARNING', 'HI_ALM', 80), W('CRITICAL', 'HI_HI_ALM', 120)], () => feed.chuteT, 0, 10);
  const tiaB = ai('TIAS-01001B', 'Feeding chute temperature B (SPLC)', U.CHUTE, 'degC', 0, 400, [W('WARNING', 'HI_ALM', 80), W('CRITICAL', 'HI_HI_ALM', 120)], () => feed.chuteT + 2, 0, 12);
  ai('TIAS-01001', 'Feeding chute temperature (SPLC 1oo2 max)', U.CHUTE, 'degC', 0, 400, [W('WARNING', 'HI_ALM', 80), W('CRITICAL', 'HI_HI_ALM', 120)], () => Math.max(tiaA.status === 'GOOD' ? tiaA.pv : 0, tiaB.status === 'GOOD' ? tiaB.pv : 0), 0);
  ai('WIS-01002', 'Drum elevator C-01001 platform weight (SPLC)', U.DRUM, 'kg', 0, 600, [W('WARNING', 'HI_ALM', 400)], () => feed.drumWeight, 0, 1);
  ai('WIA-01003', 'Bin elevator C-01003 weight', U.BIN1, 'kg', 0, 300, [W('ADVISORY', 'HI_ALM', 200)], () => feed.bins[0].weight, 0, 1);
  ai('WIA-01004', 'Bin elevator C-01004 weight', U.BIN2, 'kg', 0, 300, [W('ADVISORY', 'HI_ALM', 200)], () => feed.bins[1].weight, 0, 1);
  ai('PIA-01001', 'Hydraulic oil pressure P-01001-A/B', U.HYD, 'bar', 0, 250, [W('WARNING', 'LO_ALM', 100)], () => feed.hydP, 0, 1)
    .limits.gate = () => feed.pumpA || feed.pumpB;
  ai('TIAS-01003', 'Hydraulic oil temperature', U.HYD, 'degC', 0, 100, [W('WARNING', 'HI_ALM', 60), W('CRITICAL', 'HI_HI_ALM', 70)], () => feed.oilT, 0, 5);

  // P&ID – kiln
  const piA = ai('PI-02001A', 'Rotary kiln pressure A', U.KILN, 'mbarg', -10, 10, [], () => k.num('145PT-2204'), 2);
  const piB = ai('PI-02001B', 'Rotary kiln pressure B', U.KILN, 'mbarg', -10, 10, [], () => k.num('145PT-2205'), 2);
  const piC = ai('PI-02001C', 'Rotary kiln pressure C', U.KILN, 'mbarg', -10, 10, [], () => k.num('145PT-2206'), 2);
  const pics = ai('PICS-02001', 'Rotary kiln pressure 2oo3 (SH → burner / ID fan)', U.KILN, 'mbarg', -10, 10, [W('WARNING', 'HI_ALM', 0), W('CRITICAL', 'HI_HI_ALM', 2)], () => med3(piA.pv, piB.pv, piC.pv), 2, 0.2);
  const tiA = ai('TI-02001A', 'Rotary kiln temperature A', U.KILN, 'degC', 0, 1600, [], () => k.num('145TT-2201'), 0);
  const tiB = ai('TI-02001B', 'Rotary kiln temperature B', U.KILN, 'degC', 0, 1600, [], () => k.num('145TT-2202'), 0);
  const tiC = ai('TI-02001C', 'Rotary kiln temperature C', U.KILN, 'degC', 0, 1600, [], () => k.num('145TT-2203'), 0);
  const tia = ai('TIA-02001', 'Rotary kiln temperature (2oo3 median)', U.KILN, 'degC', 0, 1600, [W('ADVISORY', 'LO_ALM', 700), W('WARNING', 'HI_ALM', 1150), W('CRITICAL', 'HI_HI_ALM', 1250)], () => med3(tiA.pv, tiB.pv, tiC.pv), 0, 0.2);
  tia.limits.gate = () => seqRef().step >= 80 && !seqRef().tripped; // bewaking zodra de brander de kiln opwarmt
  // ── kilngedrag (OTS-tags, scenario K8): mantelscanner per zone, bedregime, verblijftijd, vulling, warmtebelasting ──
  for (let z = 0; z < 5; z++) {
    ai(`TI-021${String(z + 1).padStart(2, '0')}`, `Kiln shell temperature zone ${z + 1} (shell scanner, OTS)`, U.KILN, 'degC', 0, 600,
      [W('WARNING', 'HI_ALM', 300), W('CRITICAL', 'HI_HI_ALM', 400)], () => k.shellZone(z), 0, 2);
  }
  ai('XI-02001', 'Kiln bed regime: 0 stop, 1 slipping, 2 slumping, 3 rolling, 4 cascading (OTS)', U.KILN, '-', 0, 6, [], () => k.kiln.bedRegime, 0, 0.1);
  ai('NI-02001', 'Kiln rotational Froude number ×1000 (OTS)', U.KILN, '-', 0, 50, [], () => 1000 * k.kiln.froude, 3, 0.1);
  ai('TQI-02001', 'Solids residence time in the kiln (Brunner, OTS)', U.KILN, 'min', 0, 600, [], () => Math.min(600, k.kiln.residenceMin), 0, 0.5);
  ai('LQI-02001', 'Kiln holding rate (bed volume / kiln volume, OTS)', U.KILN, '%', 0, 20, [W('WARNING', 'HI_ALM', 15)], () => k.kiln.holdup, 2, 5);
  ai('QI-02001', 'Kiln specific heat release (design max 207 kW/m3, OTS)', U.KILN, 'kW/m3', 0, 400, [W('WARNING', 'HI_ALM', 207)], () => k.kilnHeatRelease, 0, 5);
  ai('FI-02001F', 'Fugitive flue gas at kiln seals and hatch (overpressure, OTS)', U.KILN, 'kg/h', 0, 5000, [W('WARNING', 'HI_ALM', 50)], () => k.fugitiveKgh, 0, 1);
  // druk primaire lucht na TCV-02001: kilndruk + drukval over de spleet in het frontpaneel (deel van de totale klepweerstand)
  const pAfterTcv = (): number => {
    const dmp = k.tv2304;
    const ad = Math.max(1e-4, dmp.av), as = DESIGN.av.kcaSlot;
    const frac = (1 / (as * as)) / (1 / (ad * ad) + 1 / (as * as));
    return k.nKiln.mbarg + (k.nKca.mbarg - k.nKiln.mbarg) * Math.min(1, frac);
  };
  const airRunning = (): boolean => k.fKca.running && seqRef().step >= 40 && seqRef().step < 150;
  ai('PIAS-02003', 'Primary air pressure kiln inlet (SPLC)', U.PAF, 'mbarg', -10, 60, [W('WARNING', 'LO_ALM', -0.4), W('CRITICAL', 'LO_LO_ALM', -0.7)], () => pAfterTcv() - 0.05, 1)
    .limits.gate = airRunning;
  ai('PICAS-02004', 'Primary air pressure kiln inlet', U.PAF, 'mbarg', -10, 60, [W('WARNING', 'LO_ALM', -0.4), W('CRITICAL', 'LO_LO_ALM', -0.7)], () => pAfterTcv(), 1)
    .limits.gate = airRunning;
  ai('PIA-02005', 'Primary air pressure after TCV-02001', U.PAF, 'mbarg', -10, 60, [W('WARNING', 'LO_ALM', -0.2)], () => pAfterTcv() + 0.3, 1)
    .limits.gate = airRunning;
  const fanTemp = (f: { load: number; running: boolean }, base: number): number => base + (f.running ? 25 + 0.45 * f.load : 0);
  ai('VIA-02002', 'F-02001 fan vibration (VT-02002)', U.PAF, 'mm/s', 0, 20, [W('WARNING', 'HI_ALM', 7.1)], () => (k.fKca.running ? 1.8 + 0.8 * k.fKca.speed : 0.1), 1, 2);
  ai('TIAS-02003', 'M-02001 motor winding temperature', U.PAF, 'degC', 0, 200, [W('WARNING', 'HI_ALM', 130), W('CRITICAL', 'HI_HI_ALM', 145)], () => fanTemp(k.fKca, 30), 0, 120);
  ai('PIA-02002', 'Sealing air pressure F-02002', U.SEAL, 'mbarg', 0, 50, [W('WARNING', 'LO_ALM', 5)], () => k.nSeal.mbarg, 1)
    .limits.gate = () => k.drive.rpm > 0.05;
  ai('VIA-02001', 'F-02002 blower vibration (VT-02001)', U.SEAL, 'mm/s', 0, 20, [W('WARNING', 'HI_ALM', 7.1)], () => (k.fSeal.running ? 1.5 : 0.1), 1, 2);
  ai('TIAS-02002', 'M-02002 motor winding temperature', U.SEAL, 'degC', 0, 200, [W('WARNING', 'HI_ALM', 130), W('CRITICAL', 'HI_HI_ALM', 145)], () => fanTemp(k.fSeal, 30), 0, 120);
  ai('SAL-02001', 'Rotary kiln rotation (SS-02001)', U.KILN, 'rpm', 0, 1.5, [W('WARNING', 'LO_ALM', 0.05)], () => (k.read('145SS-2210') ? k.drive.rpm : k.drive.rpm > 0.02 ? 0 : 0), 2, 3)
    .limits.gate = () => plant.dc('M-02003').sp === 1 || plant.dc('M-02004').sp === 1;
  ai('GA-02001', 'Rotary kiln misalignment (GS-02001)', U.KILN, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (k.read('145GS-2208') || k.read('145GS-2209') ? 1 : 0), 0, 0.1);
  ai('AIAS-08004', 'O2 boiler outlet (wet)', U.KILN, 'vol%', 0, 25, [W('WARNING', 'LO_ALM', 4), W('CRITICAL', 'LO_LO_ALM', 2)], () => k.num('145QT-2321'), 1)
    .limits.gate = () => seqRef().released;

  // ── SCC, branders, lansen ──────────────────────────────────────────────────────────────────────────────────────────
  const analysers = units.build(() => buildAnalyserUnit(uc, { k }, { unit: 'QT-ANALYSERS' }));
  // ── weer (windroos op het overzicht): België, december – overheersend zuidwestenwind (OTS-model, geen live data) ──
  const weather = plant.state.add('kilnWorld.weather', { dir: 225, speed: 18, temp: 6, gust: 0 });
  const rnd = (): number => plant.ctx.rng() * 2 - 1;
  ai('SI-09001', 'Wind speed (OTS, Belgium)', 'METEO', 'km/h', 0, 120, [W('WARNING', 'HI_ALM', 75)], () => weather.speed + weather.gust, 0, 3);
  ai('ZI-09001', 'Wind direction – from (OTS, 0 = N, 90 = E)', 'METEO', 'deg', 0, 360, [], () => ((weather.dir % 360) + 360) % 360, 0, 5);
  ai('TI-09001', 'Outside air temperature (OTS)', 'METEO', 'degC', -30, 50, [], () => weather.temp, 1, 30);
  // ── RAM-ladingen in de kiln (OTS-tags): elke duwslag van vast afval zichtbaar in de trendgroep RAM ──
  ai('WQI-01005', 'Last ram charge into the kiln (OTS)', U.CHUTE, 'kg', 0, 500, [], () => k.emis.lastChargeKg, 0, 0.1);
  ai('WI-01005', 'Solid waste into the kiln – instantaneous (ram stroke)', U.CHUTE, 'kg/h', 0, 80000, [], () => k.emis.feedKgh, 0, 1);
  ai('FQI-01005', 'Solid waste into the kiln – 20 min average', U.CHUTE, 'kg/h', 0, 5000, [], () => k.solidFeedAvg, 0, 1);
  ai('NQI-01005', 'Ram charges counter (OTS)', U.CHUTE, '-', 0, 10000, [], () => k.emis.charges, 0, 0.1);
  sccu = units.build(() => buildSccUnit(uc, { k }, {
    eStop: eStopAny,
    o2LL: () => plant.ai('AIAS-08004').status === 'GOOD' && pv('AIAS-08004') < 1.0 && k.fIdf.running && rk.seq.released,
    sccSeqReleased: () => scc.seq.released,
    rkSeqReleased: () => rk.seq.released,
    boilerTrip: () => bu?.trip() ?? fgtu?.trip() ?? null,
  }));
  // ── ketel en voedingswater ──
  const bfwu = units.build(() => buildBfwUnit(uc, { ws }));
  bu = units.build(() => buildBoilerUnit(uc, { k, ws }));
  fgtu = units.build(() => buildFgtUnit(uc, { fgt }, { idfRunning: () => k.fIdf.running }));
  const tic = sccu.tics;
  const ticas = sccu.ticas;
  const kilnPHH = (): boolean => [piA, piB, piC].filter((a) => a.pv > 2).length >= 2;

  // ── discrete devices kiln en voeding ────────────────────────────────────────────────────────────────────────────────
  const dc = kit.dc;
  const cond = kit.cond;
  // kiln en ventilatoren
  const mPaf = dc('M-02001', 'F-02001 RK primary combustion air fan', U.PAF, 'MOTOR', MOTOR_CFG, 0);
  cond(mPaf, 'TSHH', 'Motor winding temperature high-high (TIAS-02003)', () => plant.ai('TIAS-02003').pv > 145);
  const mSeal = dc('M-02002', 'F-02002 RK sealing cooling air blower', U.SEAL, 'MOTOR', MOTOR_CFG, 0);
  cond(mSeal, 'TSHH', 'Motor winding temperature high-high (TIAS-02002)', () => plant.ai('TIAS-02002').pv > 145);
  const drive = [dc('M-02003', 'Rotary kiln drive motor 1', U.KILN, 'MOTOR', MOTOR_CFG, 0), dc('M-02004', 'Rotary kiln drive motor 2', U.KILN, 'MOTOR', MOTOR_CFG, 0)];
  for (const d of drive) cond(d, 'ESD', 'Emergency stop S1/S2/S3-02001', () => esd.s.some(Boolean));
  // motorstroom en toerental voor de faceplates (uit het procesmodel)
  const fanAmps = (fan: { running: boolean; power: number }): number => (fan.running ? 1.7 * Math.max(2, fan.power) : 0); // 400 V, cos φ 0,85
  mPaf.meter = { amps: () => fanAmps(k.fKca), rpm: () => 1485 * k.fKca.speed };
  mSeal.meter = { amps: () => fanAmps(k.fSeal), rpm: () => 2960 * k.fSeal.speed };
  drive.forEach((d, i) => { d.meter = { amps: () => (k.drive.running[i] ? 14 + 0.55 * k.drive.load : 0), rpm: () => (k.drive.running[i] ? (1480 * k.drive.rpm) / DESIGN.kiln.rpmMax : 0) }; });
  // voeding
  const f = feed;
  const pumps = [dc('M-01001-A', 'Hydraulic oil pump P-01001-A', U.HYD, 'MOTOR', MOTOR_CFG, 0), dc('M-01001-B', 'Hydraulic oil pump P-01001-B', U.HYD, 'MOTOR', MOTOR_CFG, 0)];
  for (const d of pumps) cond(d, 'TSHH', 'Hydraulic oil temperature high-high (TIAS-01003)', () => plant.ai('TIAS-01003').pv > 70);
  const apron = dc('M-01001', 'Apron feeder C-01002 drive (VSD)', U.APRON, 'MOTOR', MOTOR_CFG, 0);
  cond(apron, 'LSHH', 'Chute level high-high (LIAS-01001)', () => plant.ai('LIAS-01001').pv > 90);
  cond(apron, 'WSHH', 'Chute weight high-high (WIAS-01001)', () => plant.ai('WIAS-01001').pv > 2000);
  cond(apron, 'TSHH', 'Chute temperature high-high (TIAS-01001)', () => plant.ai('TIAS-01001').pv > 120);
  apron.meter = { amps: () => (f.apronRun && f.apron2Run ? 3 + 6 * f.apronSpeed : 0), rpm: () => (f.apronRun ? 1450 * f.apronSpeed : 0) };
  for (const [i, d] of pumps.entries()) d.meter = { amps: () => ((i === 0 ? f.pumpA && !f.pumpAFail : f.pumpB && !f.pumpBFail) ? 18 + 0.06 * f.hydP : 0), rpm: () => ((i === 0 ? f.pumpA && !f.pumpAFail : f.pumpB && !f.pumpBFail) ? 1485 : 0) };
  const apron2 = dc('M-01002', 'Apron feeder C-01002 drive 2', U.APRON, 'MOTOR', MOTOR_CFG, 0);
  cond(apron2, 'LSHH', 'Chute level high-high (LIAS-01001)', () => plant.ai('LIAS-01001').pv > 90);
  const spray = dc('XV-01041', 'Water spray apron feeder hopper', U.APRON, 'VALVE', VALVE_CFG, 0);
  const steam1 = dc('XV-01042', 'LP steam to feeding chute (FC)', U.CHUTE, 'VALVE', VALVE_CFG, 0);
  const steam2 = dc('XV-01043', 'LP steam to pusher section (FC)', U.CHUTE, 'VALVE', VALVE_CFG, 0);
  const upper = dc('XV-01001', 'Chute upper flaps (ZSO-01001/ZC-01002, ZC-01003/ZSO-01004)', U.CHUTE, 'VALVE', CYL_CFG, 0);
  cond(upper, 'AIRLOCK', 'Lower flaps not closed (airlock)', () => upper.sp === 0 && !f.lowerClosed);
  const lower = dc('XV-01005', 'Chute lower flaps (ZSO-01005/ZC-01006, ZC-01007/ZSO-01008)', U.CHUTE, 'VALVE', CYL_CFG, 0);
  cond(lower, 'AIRLOCK', 'Upper flaps not closed (airlock)', () => lower.sp === 0 && !f.upperClosed);
  cond(lower, 'RAM', 'Pusher not retracted (ZSO-01009)', () => lower.sp === 0 && !f.ramRetracted);
  const ram = dc('XY-01009', 'Ram pusher (ZSO-01009 retracted / ZC-01010 forward)', U.CHUTE, 'VALVE', RAM_CFG, 0);
  cond(ram, 'HATCH', 'Kiln hatch not open (ZSO-01011)', () => ram.sp === 0 && !f.hatchOpen);
  const hatch = dc('XV-01011', 'Kiln hatch / sliding blade valve (ZSO-01011 / ZC-01012)', U.CHUTE, 'VALVE', { ...CYL_CFG, transitTime: 7 }, 0);
  cond(hatch, 'DOOR', 'Sliding door not closed (ZC-01014)', () => !f.doorClosed);
  cond(hatch, 'FLAPS', 'Lower flaps not closed', () => hatch.sp === 0 && !f.lowerClosed);
  cond(hatch, 'PERM', 'Feeding permissive: kiln at temperature (SEQ-02001 RUN, TIA-02001 ≥ 850 °C)', () => hatch.sp === 0 && !ceOk('KILN_TEMP'));
  cond(hatch, 'PHH', 'Kiln pressure high (PICS-02001)', () => hatch.sp === 0 && io.pChamberHH);
  cond(hatch, 'FGT', 'Reject feed not released by the flue gas treatment (C&E)', () => hatch.sp === 0 && !!fgtu.releaseBlock());
  const door = dc('XV-01013', 'Drum loading sliding door (ZSO-01013 / ZC-01014)', U.DRUM, 'VALVE', { ...CYL_CFG, transitTime: 6 }, 0);
  cond(door, 'HATCH', 'Kiln hatch not closed (ZC-01012)', () => door.sp === 0 && !f.hatchClosed);
  cond(door, 'RAM', 'Pusher not retracted (ZSO-01009)', () => door.sp === 0 && !f.ramRetracted);
  const drumRam = dc('XY-01015', 'Drum ram (ZSO-01015 retracted / ZC-01016 forward)', U.DRUM, 'VALVE', { ...RAM_CFG, transitTime: 10, timeLimit: 20 }, 0);
  cond(drumRam, 'DOOR', 'Sliding door not open (ZSO-01013)', () => drumRam.sp === 0 && !f.doorOpen);
  const drumLift = dc('C-01001', 'Drums side loading elevator (ZSL-01020 / ZSH-01017)', U.DRUM, 'VALVE', LIFT_CFG, 0);
  cond(drumLift, 'WSH', 'Drum overweight (WIS-01002 H, SPLC)', () => drumLift.sp === 0 && plant.ai('WIS-01002').pv > 400);
  cond(drumLift, 'RAM', 'Drum ram not retracted (ZSO-01015)', () => !f.drumRamRetracted);
  const conv = dc('M-01003', 'Drum feed conveyor C-01001', U.DRUM, 'MOTOR', MOTOR_CFG, 0);
  const binDev = [0, 1].map((i) => {
    const t = i === 0 ? { flap: 'XV-01023', clamp: 'XY-01025', lift: 'C-01003', u: U.BIN1, zsa: 'ZSA-01031' } : { flap: 'XV-01032', clamp: 'XY-01034', lift: 'C-01004', u: U.BIN2, zsa: 'ZSA-01038' };
    const flap = dc(t.flap, `${t.lift} hopper top flap`, t.u, 'VALVE', { ...CYL_CFG, transitTime: 4 }, 0);
    const clamp = dc(t.clamp, `${t.lift} bin clamp`, t.u, 'VALVE', CLAMP_CFG, 0);
    const lift = dc(t.lift, `Waste bin elevator ${t.lift}`, t.u, 'VALVE', LIFT_CFG, 0);
    cond(lift, 'ZSA', `Elevator safety not OK (${t.zsa})`, () => !f.bins[i].safetyOk);
    cond(lift, 'CLAMP', 'Bin not clamped', () => lift.sp === 0 && f.bins[i].binPresent && !f.bins[i].clamp.atHi);
    cond(clamp, 'LIFT', 'Elevator not at bottom: do not release', () => clamp.sp === 1 && !f.bins[i].lift.atLo);
    return { flap, clamp, lift };
  });


  // ── regelingen kiln ──────────────────────────────────────────────────────────────────────────────────────────────────
  const aiPv = (a: AnalogInput) => () => ({ pv: a.pv, status: a.status });
  const pidSpecs = (lo: [number, number] | null) => (lo ? [W('WARNING', 'LO_ALM', lo[0]), W('CRITICAL', 'LO_LO_ALM', lo[1])] : []);
  const aic = kit.pid('AIC-08004', 'O2 boiler outlet – primary air trim', U.KILN, 'vol%', 0, 25, aiPv(plant.ai('AIAS-08004')), [], { kp: 1, ti: 90, direct: false }, { sp: 4, out: 0, mode: 'AUTO' });
  // FT-02001 → FICAS-02001 (PV rechtstreeks uit de transmitter; de FT zelf is een veldinstrument)
  const ficas = kit.pid('FICAS-02001', 'Primary combustion air flow F-02001', U.PAF, 'Nm3/h', 0, 25000, () => ({ pv: k.num('145FT-2214'), status: 'GOOD' }), pidSpecs([2500, KILN_SEQ_CFG.fsll]), { kp: 0.4, ti: 6, direct: false }, { sp: 0, out: 0, mode: 'CAS' });
  ficas.limits.gate = () => rk.seq.step >= 40 && rk.seq.step < 150;
  const sic02 = kit.pid('SIC-02002', 'F-02001 fan speed (VSD, ST-02002)', U.PAF, '%', 0, 100, () => ({ pv: 100 * k.fKca.speed, status: 'GOOD' }), [], { kp: 0.6, ti: 2, direct: false }, { sp: 0, out: 0, mode: 'CAS' });
  const sic01 = kit.pid('SIC-02001', 'F-02002 blower speed (VSD, ST-02001)', U.SEAL, '%', 0, 100, () => ({ pv: 100 * k.fSeal.speed, status: 'GOOD' }), [], { kp: 0.6, ti: 2, direct: false }, { sp: 100, out: 100, mode: 'MAN' });
  const pic06 = kit.pid('PIC-02006', 'Rotary kiln pressure → ID fan', U.KILN, 'mbarg', -10, 10, () => ({ pv: k.num('145PT-2204'), status: 'GOOD' }), [W('WARNING', 'HI_ALM', 0)], { kp: 0.6, ti: 8, direct: true }, { sp: -1, out: 45, mode: 'AUTO' });
  const sicKiln = kit.pid('SIC-02003', 'Rotary kiln speed (drive M-02003/M-02004)', U.KILN, 'rpm', 0, DESIGN.kiln.rpmMax, () => ({ pv: k.drive.rpm, status: 'GOOD' }), [], { kp: 1, ti: 30, direct: false }, { sp: 0.4, out: 40, mode: 'MAN' });
  const KILN = { start: 200, norm: 500, stop: 300, sp1: 0.2, sp2: 0.3, sp3: 0.4, ramp: 0.05 }; // °C / rpm / rpm per min (FD 02.2 §2.5)
  // ── kilnaandrijving: sequentie EM-02001 + toerentalprogramma (FD 02.2 §2.1/§2.2) ────────────────────────────
  const xaKiln = dc('XA-02001', 'Warning light "kiln starts rotating" (OTS tag)', U.KILN, 'VALVE', IGN_CFG, 0, 'Operated by EM-02001');
  const kilnHotT = (): number => Math.min(tia.pv, tic.pv);
  const kilnStartOk = (): string | null => {
    const bad = [mSeal, ...drive].find((d) => d.failActive || d.blockOn);
    if (bad) return `${bad.tag} not available (failure / interlock)`;
    if (['TI-02001A', 'TI-02001B', 'TI-02001C', 'TIA-04002A', 'TIA-04002B', 'TIA-04002C'].some((t) => plant.ai(t).status !== 'GOOD')) return 'Temperature transmitter failure (TI-02001 / TIA-04002)';
    return null;
  };
  /** toerentalprogramma [rpm]: SP1 opwarmen/koud, SP2 op één motor, SP3 normaal (> 500 °C beide zijden) */
  const kilnProgram = (): number => {
    const both = drive.every((d) => d.pv === 1);
    if (!both) return KILN.sp2;
    if (tia.pv > KILN.norm && tic.pv > KILN.norm) return KILN.sp3;
    return KILN.sp1;
  };
  sicKiln.casSpProvider = () => S.kilnRampSp;
  sicKiln.normal = 'CAS';
  sicKiln.track = () => (drive.some((d) => d.pv === 1) ? null : 0);
  const kilnEm = kit.em('EM-02001', 'Rotary kiln drive start/stop (sealing air, warning light, drives, speed program)', U.KILN, {
    START: [
      { label: 'Check start conditions (drives / sealing air available, no transmitter failure)', done: () => kilnStartOk() === null, fail: () => kilnStartOk(), maxTime: 5 },
      { label: 'Start sealing air blower F-02002 (M-02002)', enter: () => mSeal.casCommand(1), done: () => mSeal.pv === 1, maxTime: 30 },
      { label: 'Warning light XA-02001 on (15 s)', enter: () => xaKiln.casCommand(1), done: () => kilnEm.stepTime >= 15, maxTime: 30 },
      // Eerst de motoren, dan het toerentalprogramma: zolang SIC-02003 in MAN staat, is de uitgang 0 % (tracking bij stilstand).
      // Vroeger wachtte deze stap op toerental vóór SIC-02003 in CAS ging → de stap liep altijd in timeout (koude start).
      { label: 'Start kiln drives M-02003 / M-02004 (warning light off)', enter: () => { xaKiln.casCommand(0); S.kilnRampSp = Math.min(S.kilnRampSp, k.drive.rpm); drive.forEach((d) => d.casCommand(1)); }, done: () => drive.every((d) => d.pv === 1), maxTime: 60 },
      { label: 'Enable speed program SIC-02003 (CAS), kiln turning (SAL-02001 > 0.05 rpm)', enter: () => sicKiln.setMode('CAS'), done: () => k.drive.rpm > 0.05, fail: () => (sicKiln.target !== 'CAS' ? 'SIC-02003 taken out of CAS' : null), maxTime: 180 },
    ],
    STOP: [
      { label: `Kiln cold enough (TIA-02001 and TICS-04002 < ${KILN.stop} °C)`, done: () => tia.pv < KILN.stop && tic.pv < KILN.stop, fail: () => (Math.max(tia.pv, tic.pv) >= KILN.stop ? `Kiln still hot (${Math.max(tia.pv, tic.pv).toFixed(0)} °C) – keep rotating until < ${KILN.stop} °C (use FORCED_STOP only in an emergency)` : null), maxTime: 5 },
      { label: 'Stop kiln drives M-02003 / M-02004', enter: () => { sicKiln.setMode('MAN'); drive.forEach((d) => d.casCommand(0)); }, done: () => drive.every((d) => d.pv === 0), maxTime: 30 },
      { label: 'Stop sealing air blower F-02002', enter: () => mSeal.casCommand(0), done: () => mSeal.pv === 0, maxTime: 30 },
    ],
    FORCED_STOP: [
      { label: 'Forced stop: drives off immediately', enter: () => { xaKiln.casCommand(0); sicKiln.setMode('MAN'); drive.forEach((d) => d.casCommand(0)); }, done: () => drive.every((d) => d.pv === 0), maxTime: 30 },
    ],
  }, 180);
  kilnEm.interrupts.add('FORCED_STOP');
  const kilnAlmDef = (param: string, prio: AlarmDef['priority']): AlarmDef => ({ module: 'EM-02001', param, description: 'Rotary kiln H-02001', unit: U.KILN, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: prio });
  const almHotStill = kilnAlmDef('NOT_RUN_HOT', 'CRITICAL');
  const almColdRun = kilnAlmDef('RUN_COLD', 'ADVISORY');
  const almOneDrive = kilnAlmDef('ONE_DRIVE', 'WARNING');
  const almRotLost = kilnAlmDef('ROT_LOST', 'CRITICAL');
  const sicApron = kit.pid('SIC-01001', 'Apron feeder C-01002 speed (VSD M-01001)', U.APRON, '%', 0, 100, () => ({ pv: 100 * (f.apronRun ? f.apronSpeed : 0), status: 'GOOD' }), [], { kp: 1, ti: 5, direct: false }, { sp: 50, out: 50, mode: 'MAN' });
  /*
   * TIC-02001 (OTS-tag): ondergrens kilnfront. TICS-04002 regelt op de kiln-uitlaat; na een voedingsstop blijft die nog
   * lang warm, terwijl het front (waar het afval moet ontsteken) snel afkoelt door de extra primaire lucht en de brander op
   * laagvuur. De override neemt via een maximumselectie (TY-02001) over: eerst minder extra lucht, daarna de brander.
   */
  const ticF = kit.pid('TIC-02001', 'Kiln front temperature low override (PV TIA-02001) → TY-02001 high select', U.KILN, 'degC', 0, 1600, aiPv(tia), [], { kp: 3, ti: 240, direct: false }, { sp: KILN_FRONT.override, out: 0, mode: 'AUTO' });
  /** TY-02001: maximumselectie TICS-04002 / TIC-02001 (alleen met de brander in RUN) */
  // TIC-02002: front-hoogbegrenzing (OTS) – lage selectie: bij TIA-02001 > SP gaat TY-02001 omlaag (minder brander,
  // daarna extra primaire lucht) vóór TIA-02001 HH de kiln tript
  const ticH = kit.pid('TIC-02002', 'Kiln front temperature high override (PV TIA-02001) → TY-02001 low select', U.KILN, 'degC', 0, 1600, aiPv(tia), [], { kp: 10, ti: 60, direct: false }, { sp: KILN_FRONT.high, out: 100, mode: 'AUTO' });
  const tyOut = (): number => (seq.released && seq.step === 95 ? Math.min(ticH.out, Math.max(tic.out, ticF.out)) : tic.out);
  /** TICS-04002 split (via TY-02001): brandstofvraag (TCV-05001) en extra lucht */
  const burnerDemand = (): number => Math.max(0, (tyOut() - 50) / 50) * 100;
  const extraAir = (): number => (Math.max(0, 50 - tyOut()) / 50) * AIR_EXTRA_MAX;
  /** voedingsvoorwaartskoppeling: stoichiometrische lucht van het afval (20-min gemiddelde voeding × samenstelling) en van de
   *  kiln-lansen × λ (de steunbrander heeft een eigen ventilator F-05001) */
  const wasteAir = (): number => {
    const tot = Object.values(f.blend).reduce((a, b) => a + b, 0) || 1;
    let st = 0;
    for (const [id, x] of Object.entries(f.blend)) if (k.fuels.has(id)) st += ((k.solidFeedAvg * x) / tot) * k.fuels.get(id).airStoichNm3;
    for (const l of k.lances) if (l.cfg.target === 'kiln' && l.kgs > 0) st += l.kgh * k.fuels.get(l.cfg.fuelId).airStoichNm3;
    return LAMBDA_WASTE * st;
  };
  const airDemand = (): number => Math.max(AIR_MIN, wasteAir() + Math.max(extraAir(), (aic.out / 100) * AIR_EXTRA_MAX));
  pic06.outLo = 10;
  /*
   * SIS-trip (noodschoorsteen XV-04001 open, UC-04001): de ID-fan valt terug naar een minimaal luchtdebiet. Zonder
   * terugval trekt de kiltrekregeling bij open noodschoorsteen tot 100 % en zuigt ze ~19 kg/s lucht van ~950 °C door de
   * ketel. 25 % toerental ≈ 25 % van het maximale gasdebiet door de ketel (gangbare minimale spoellucht). PIC-02006 volgt
   * (mode LO) en neemt na het resetten van de noodschoorsteen stootvrij over. De kilndruk wordt dan licht positief.
   */
  // ID-fan F-14001: HS-motor M-14001 met VSD (SIC-14001 in cascade van PIC-02006), schouw-CEMS
  const hvIdf = new HvMotor(IDF_MOTOR, k.d.ambientT);
  k.extraMalf.push(hvIdf, fgt.ggh, ws.boiler, fgt.baghouse);
  const idfu = units.build(() => buildIdFanUnit(uc, { k, fgt, hv: hvIdf }, { speedDemand: () => pic06.out }));
  // ID-fan stil (trip): PIC-02006 volgt het minimum, zodat de herstart niet meteen op vol toerental vertrekt
  pic06.track = () => (sccu.release.latched ? ID_FAN_SIS_MIN : !idfu.running() ? pic06.outLo : null);
  /** TCV-02001 stand (FO): 0–30 % FICAS → 0–100 % open; daarboven volledig open */
  const tcvCmd = (): number => (mPaf.sp === 1 ? Math.min(100, (100 * ficas.out) / FIC_SPLIT) : 100);
  plant.historian.register({ path: 'TCV-02001/POS', module: 'TCV-02001', label: 'POS', eu: '%', lo: 0, hi: 100, get: () => 100 * k.tv2304.pos });

  // ── steunbranders ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const release = (): boolean => sccu.release.latched;
  // vergrendelingen van beide branders (FD 02.10 §2.5/§3.5 SIS + DCS, BMS-beschrijving BPS §2.1): equivalenten
  /** SIF-02001 status voor het HMI: kiln draait niet terwijl heet → brandertrip (SIS, 60 s) */
  const notes: Record<string, number | boolean> = { sifHot: false, sifT: 0 };
  const kilnNotRunningHot = (): boolean => S.notRunningHotT >= 60;
  const sccPHH = (): boolean => ['PI-04001A', 'PI-04001B', 'PI-04001C'].filter((t) => plant.ai(t).pv > 3).length >= 2;
  const commonTrips = [
    { id: 'SCCPHH', text: 'SCC-druk hoog-hoog PI-04001A/B/C (2oo3)', active: sccPHH },
    { id: 'WACLL', text: 'Waterniveau ontslakker C-04001 laag-laag LIAS-04001 (SLL)', active: () => plant.ai('LIAS-04001').pv < 20 },
    { id: 'KNRH', text: 'SIS SIF-02001: kiln draait niet terwijl heet (SAL-02001, TIA-02001/TICS-04002 > 500 °C, 60 s)', active: kilnNotRunningHot },
    { id: 'IDF', text: 'ID-ventilator gestopt', active: () => !k.fIdf.running },
  ];
  rk = units.build(() => buildBurnerUnit(uc, { k, skid: rkSkid, fan: k.fKbu, damper: k.oKbuReg }, {
    chamber: {
      tChamber: () => sccu.kilnOutTemp().pv, tChamberHH: () => sccu.tChamberHH(), tStack: () => tia.pv, pChamberHH: kilnPHH,
      wasteClosed: () => f.hatchClosed && f.ramRetracted, eStop: eStopAny, extTrip: release,
    },
    airFlow: () => ficas.pv,
    purgeFlow: () => ficas.pv + rk.airNm3h(),
    blowerExtra: () => mPaf.pv === 1 && k.fKca.speed > 0.1,
    demand: burnerDemand,
    trips: [{ id: 'SCCHH', text: 'Temperatuur SCC-uitlaat hoog-hoog TI-04001A/B/C (2oo3, SIS)', active: () => sccu.sccHH() }, ...commonTrips],
  }, {
    name: 'RK-BURNER', description: 'Kilnbrander B-02001: BMS-sequentie SEQ-02001, olieskid, branderlucht',
    n: '05', unit: 'B-02001', fanUnit: 'F-05001', fanIo: '145M005.1', airTag: 'FICAS-05004', seqCfg: KILN_SEQ_CFG, seqTag: 'SEQ-02001', airForceToBurner: false,
  }));
  scc = units.build(() => buildBurnerUnit(uc, { k, skid: sccSkid, fan: k.fSbu, damper: k.oSbuReg }, {
    chamber: {
      tChamber: () => ticas.pv, tChamberHH: () => sccu.sccHH(), tStack: () => ticas.pv, pChamberHH: kilnPHH,
      wasteClosed: () => true, eStop: eStopAny, extTrip: release,
    },
    airFlow: () => scc.airNm3h(),
    purgeFlow: () => ficas.pv + rk.airNm3h() + k.kpi.scaNm3h + scc.airNm3h(),
    demand: () => ticas.out,
    trips: [
      { id: 'KOUTHH', text: 'Temperatuur uitlaat kiln hoog-hoog TIA-04002A/B/C (2oo3)', active: () => sccu.tChamberHH() },
      { id: 'KFRHH', text: 'Kilntemperatuur hoog-hoog TIA-02001', active: () => tia.pv > KILN_SEQ_CFG.tStackHH },
      // FD 02.10 DCS-interlock PT-2212.LL (druk primaire lucht): equivalent = primaire lucht weg terwijl de kiln-BMS loopt
      { id: 'PALL', text: 'Primaire lucht kiln laag-laag (FICAS-02001 SLL / F-02001 gestopt)', active: () => rk.seq.step >= 40 && rk.seq.step < 150 && (ficas.pv < KILN_SEQ_CFG.fsll || !k.fKca.running) },
      ...commonTrips,
    ],
  }, {
    name: 'SCC-BURNER', description: 'Steunbrander SCC B-04001: BMS-sequentie SEQ-04001, olieskid, branderlucht',
    n: '06', unit: 'B-04001', fanUnit: 'F-06001', fanIo: '145M017.1', airTag: 'FICAS-06008', seqCfg: SCC_SEQ_CFG, seqTag: 'SEQ-04001', airForceToBurner: true,
  }));
  const seq = rk.seq;
  // DCS-startvoorwaarde branders: water in de ketel (trommelniveau boven AL); de rest van "ketel klaar" is operatorkennis
  for (const b of [rk, scc]) b.seq.extraPermissives.push({ text: 'Steam drum level above AL (LICAS-08001 / LT-08002)', ok: bu.startPermit });
  // geen vuur zonder trek en zonder gekoelde FRP-scrubber: ID-fan in dienst en een quenchpomp van de scrubber in bedrijf
  for (const b of [rk, scc]) b.seq.extraPermissives.push(
    { text: 'ID fan F-14001 in service (M-14001)', ok: () => idfu.running() },
    { text: 'Scrubber quench pump running (P-12002-A/B)', ok: () => fgtu.scrub.quenchPumps.some((d) => d.position > 0.9 && !d.blockOn) },
  );
  const io = rk.io;
  tic.casSpProvider = () => io.out.ticSp ?? tic.sp;
  // Zonder brander blijft TICS-04002 de extra lucht regelen (split range 0–50 %) zolang er afval in de kiln brandt;
  // de branderhelft (50–100 %) is dan geblokkeerd (outHi 50). Koude kiln zonder brander: uitgang 50 (geen extra lucht).
  const kilnBurning = (): boolean => k.kiln.totalBedMass > 50 || tic.pv > 600;
  tic.track = () => (seq.released || kilnBurning() ? null : 50);
  ticas.casSpProvider = () => scc.io.out.ticSp ?? ticas.sp;
  ticas.track = () => (scc.seq.released ? null : 0);
  aic.track = () => (seq.atTemperature ? null : 0);
  // De BMS-luchtvraag (spoelen, naspoelen, afkoelen) is voor de primaire lucht een MINIMUM: na een brandertrip brandt het afval
  // in de kiln verder en heeft het zijn verbrandingslucht nodig. Alleen tijdens de ontsteking (050–075, koude start) is ze een vaste waarde.
  ficas.casSpProvider = () => {
    const f = io.out.airForce;
    if (f === null) return airDemand();
    return seq.step >= 50 && seq.step <= 75 && !seq.onOffCycle ? f : Math.max(f, airDemand());
  };
  ficas.track = () => (k.fKca.run ? null : 0);
  sic02.casSpProvider = () => (ficas.out <= FIC_SPLIT ? 100 * FAN_MIN : 100 * (FAN_MIN + ((ficas.out - FIC_SPLIT) / (100 - FIC_SPLIT)) * (1 - FAN_MIN)));
  sic02.track = () => (k.fKca.run ? null : 0);

  // ── vloeistoflansen ─────────────────────────────────────────────────────────────────────────────────────────────────
  const lanceObj = (tag: string) => k.lances.find((l) => l.tag === tag)!;
  const rkHot = (): string | null => (rk.seq.released && tic.pv >= 850 ? null : `Kiln not at temperature (SEQ-02001 released, TICS-04002 ≥ 850 °C; now ${tic.pv.toFixed(0)} °C)`);
  const sccHot = (): string | null => (scc.seq.released && ticas.pv >= 850 ? null : `SCC not at temperature (SEQ-04001 released, TICAS-04001 ≥ 850 °C; now ${ticas.pv.toFixed(0)} °C)`);
  const rkFlame = (): string | null => (rk.seq.step >= 80 && rk.seq.step <= 110 && !rk.seq.tripped && rk.io.flameA >= 20 ? null : 'Burner B-02001 main flame not in operation (SEQ-02001 080–110, BI-05001)');
  const HALO_MIN = 1050;
  const halo = (base: () => string | null) => (): string | null => base() ?? (ticas.pv >= HALO_MIN ? null : `Halogenated waste needs the SCC ≥ ${HALO_MIN} °C (TICAS-04001 ${ticas.pv.toFixed(0)} °C; 1100 °C for > 1 % Cl)`);
  const sccFlame = (): string | null => (scc.seq.step >= 80 && scc.seq.step <= 110 && !scc.seq.tripped && scc.io.flameA >= 20 ? null : 'Burner B-04001 main flame not in operation (SEQ-04001 080–110, BI-06001)');
  const cool = (out: () => number, span: number) => (max: number) => () => max * Math.min(1, Math.max(0, (span - out()) / span));
  const heat = (out: () => number) => (max: number) => () => max * Math.min(1, Math.max(0, (out() - 50) / 50));
  const mkLine = (id: string, name: string, tags: LanceLine['tags'], em: string, permissive: () => string | null, casSp: (max: number) => () => number, atom?: LanceLine['atom']): LanceLine => {
    const lo = lanceObj(id);
    return { id, lance: id.replace(/[AB]$/, ''), name, lanceObj: lo, tags, atom, em, permissive, casSp: casSp(lo.cfg.maxKgh), eStop: eStopAny };
  };
  const tg = (piaSup: string, xvA: string, xvB: string, fica: string, fcv: string, piaLance: string): LanceLine['tags'] => ({ piaSup, xvA, xvB, fica, ft: fica.replace(/^FICA/, 'FT'), fcv, piaLance });
  const l02001 = units.build(() => buildLanceUnit(uc, { line: mkLine('L-02001', 'RK LCV waste', tg('PIA-03001', 'XV-03001', 'XV-03002', 'FICA-03002', 'FCV-03001', 'PIA-03002'), 'EM-03001', rkHot, cool(() => tic.out, 50), { xv: 'XV-03008', fic: 'FICAS-03003', ft: 'FT-03003', fcv: 'FCV-03002', pias: 'PIAS-03003', nomNm3h: 120 }) }));
  const l02002 = units.build(() => buildLanceUnit(uc, { line: mkLine('L-02002', 'RK pasty waste', tg('PIA-03007', 'XV-03006', 'XV-03007', 'FICA-03008', 'FCV-03005', 'PIA-03008'), 'EM-03002', rkHot, cool(() => tic.out, 50)) }));
  const l04001 = units.build(() => buildLanceUnit(uc, { line: mkLine('L-04001', 'SCC LCV waste', tg('PIA-03004', 'XV-03003', 'XV-03004', 'FICA-03005', 'FCV-03003', 'PIA-03005'), 'EM-03003', sccHot, cool(() => ticas.out, 20), { xv: 'XV-03005', fic: 'FICAS-03006', ft: 'FT-03006', fcv: 'FCV-03004', pias: 'PIAS-03006', nomNm3h: 100 }) }));
  const l02003a = units.build(() => buildLanceUnit(uc, { line: mkLine('L-02003A', 'RK HCV waste', tg('PIA-05001', 'XV-05001', 'XV-05002', 'FICA-05001', 'FCV-05001', 'PIA-05002'), 'EM-05001', rkFlame, heat(() => tic.out), { xv: 'XV-05009', fic: 'FIAS-05005', ft: 'FT-05005', nomNm3h: 90 }) }));
  const l02003b = units.build(() => buildLanceUnit(uc, { line: { ...mkLine('L-02003B', 'RK HCV halogen waste', tg('PIA-05003', 'XV-05003', 'XV-05004', 'FICA-05002', 'FCV-05002', 'PIA-05004'), 'EM-05002', halo(rkFlame), heat(() => tic.out)), atom: { xv: 'XV-05009', fic: 'FIAS-05005', ft: 'FT-05005', nomNm3h: 90, shared: l02003a.line } } }, { partner: l02003a }));
  const l04002a = units.build(() => buildLanceUnit(uc, { line: mkLine('L-04002A', 'SCC HCV waste', tg('PIA-06001', 'XV-06001', 'XV-06002', 'FICA-06001', 'FCV-06001', 'PIA-06002'), 'EM-06001', sccFlame, heat(() => ticas.out), { xv: 'XV-06009', fic: 'FIAS-06005', ft: 'FT-06005', nomNm3h: 90 }) }));
  const l04002b = units.build(() => buildLanceUnit(uc, { line: { ...mkLine('L-04002B', 'SCC HCV halogen waste', tg('PIA-06003', 'XV-06003', 'XV-06004', 'FICA-06002', 'FCV-06002', 'PIA-06004'), 'EM-06002', halo(sccFlame), heat(() => ticas.out)), atom: { xv: 'XV-06009', fic: 'FIAS-06005', ft: 'FT-06005', nomNm3h: 90, shared: l04002a.line } } }, { partner: l04002a }));
  const lances = [l02001, l02002, l02003a, l02003b, l04001, l04002a, l04002b];

  /*
   * C&E-01005 afvalvoeding (C&E 03.1, FD 02.0 §3.6 "reject feed released"): elke oorzaak geeft de melding die de
   * operator ziet. De volgorde is de prioriteit van de melding. De eerste zes zijn veiligheidsfuncties (noodstop, BMS,
   * noodschoorsteen): ze blokkeren ook een lopende cyclus vóór het luik opengaat en kunnen niet overbrugd worden. De
   * andere kunnen op het C&E-scherm geïnhibeerd worden (of het effect overbrugd), altijd met een reden.
   */
  const feedCauses: { id: string; text: string; hard?: boolean; check: () => string | null; explain: string; tag?: string }[] = [
    { id: 'ESD_FIELD', hard: true, text: 'Emergency stop S1/S2/S3-02001 pressed', tag: 'S1-02001',
      check: () => { const pressed = (['S1-02001', 'S2-02001', 'S3-02001'] as const).filter((_, i) => esd.s[i]); return pressed.length ? `Emergency stop ${pressed.join(', ')} pressed – release it on the KILN display` : null; },
      explain: 'A field emergency stop stops all feeding. Safety function: it cannot be bypassed. Find out why it was pressed before releasing it.' },
    { id: 'ESD_BMS', hard: true, text: 'Emergency stop HS-100 (BMS) pressed', check: () => (esd.hs100 ? 'Emergency stop pressed' : null),
      explain: 'Emergency stop from the BMS display. Safety function: it cannot be bypassed.' },
    { id: 'SCC_RELEASE', hard: true, text: 'SCC emergency release XV-04001 open', tag: 'XV-04001',
      check: () => (sccu.release.latched ? `SCC emergency release XV-04001 open (${sccu.release.cause ?? ''}) – RESET UC-04001 on the BMS or SCC display` : null),
      explain: 'With the emergency stack open the flue gas bypasses the boiler and the flue gas treatment. Every kilogram of waste would go untreated to atmosphere. Safety function: it cannot be bypassed.' },
    { id: 'BMS_KILN_TRIP', hard: true, text: 'Kiln burner SEQ-02001 tripped', tag: 'SEQ-02001',
      check: () => (seq.tripped ? `SEQ-02001 tripped (first-out: ${seq.firstOut ?? '?'}) – RESET and restart the burner on the BMS display` : null),
      explain: 'Without a proven flame the kiln may not receive fuel or waste (EN 746-2). Safety function: it cannot be bypassed.' },
    { id: 'BMS_KILN_RUN', hard: true, text: 'Kiln burner SEQ-02001 not in RUN', tag: 'SEQ-02001',
      check: () => (seq.step !== 95 && !seq.onOffCycle ? `SEQ-02001 not in RUN (step ${String(seq.step).padStart(3, '0')} ${seq.stepName}) – feeding needs the burner at temperature` : null),
      explain: 'The BMS releases waste only in RUN (step 095), after purge, ignition and heat-up. Safety function: it cannot be bypassed.' },
    { id: 'BMS_SCC_TRIP', hard: true, text: 'SCC burner SEQ-04001 tripped', tag: 'SEQ-04001',
      check: () => (scc.seq.tripped ? `SEQ-04001 tripped (first-out: ${scc.seq.firstOut ?? '?'}) – SCC support burner needed for 1100 °C; restart B-04001` : null),
      explain: 'Halogenated waste (> 1 % Cl) needs 1100 °C during 2 s (IED art. 50); without the SCC burner this is not guaranteed. Safety function: it cannot be bypassed.' },
    { id: 'FGT', text: 'Flue gas treatment not ready (C&E 03.1)', tag: 'HGF',
      check: () => { const fb = fgtu.releaseBlock(); return fb ? `Flue gas treatment: ${fb}` : null; },
      explain: 'Bag filter in operation, pressures and temperatures within limits, lime dosing and emergency water available. Bypassing risks emission limit violations and a bag filter fire (hot or burning particles on the bags).' },
    { id: 'KILN_TEMP', text: 'Kiln not at temperature (TICS-04002)', tag: 'TICS-04002',
      check: () => (!io.out.wasteRelease ? `Kiln not at temperature (TICS-04002 ${tic.pv.toFixed(0)} °C, release ≥ ${KILN_SEQ_CFG.heat.sp - 50} °C)` : null),
      explain: 'IED art. 50: waste may only be fed when the combustion gas reaches at least 850 °C (1100 °C for halogenated waste) for 2 s. Bypassing gives incomplete combustion (CO, TOC, dioxins) and is a breach of the permit.' },
    { id: 'FRONT_COLD', text: 'Kiln front too cold for ignition (TIA-02001)', tag: 'TIA-02001',
      check: () => (S.kilnFrontCold ? `Kiln front too cold for ignition (TIA-02001 ${tia.pv.toFixed(0)} °C < ${KILN_FRONT.block} °C, release ≥ ${KILN_FRONT.release} °C) – waste would accumulate and flash; TIC-02001 is heating up` : null),
      explain: 'A cold kiln front does not ignite the waste: it accumulates and then ignites all at once, giving a pressure surge and flue gas escaping at the seals and the hatch.' },
    { id: 'SCC_850', text: 'SCC below 850 °C (TICAS-04001)', tag: 'TICAS-04001',
      check: () => (ticas.pv < 850 ? `SCC below 850 °C (TICAS-04001 ${ticas.pv.toFixed(0)} °C) – start / raise the SCC burner B-04001` : null),
      explain: 'Legal minimum temperature of the secondary combustion chamber (IED art. 50). Bypassing means feeding waste without guaranteed burnout of the gases.' },
    { id: 'KILN_P_HH', text: 'Kiln pressure high (PICS-02001)', tag: 'PICS-02001',
      check: () => (io.pChamberHH ? 'Kiln pressure high (PICS-02001)' : null),
      explain: 'Positive pressure in the kiln pushes flue gas out at the seals; opening the feed hatch then blows flue gas and flames into the feed chute.' },
    { id: 'IDF_OFF', text: 'ID fan not running', tag: 'M-14001',
      check: () => (!k.fIdf.running ? 'ID fan not running' : null),
      explain: 'Without the ID fan there is no draught: the kiln goes positive and flue gas escapes.' },
    { id: 'IDF_MAX', text: 'ID fan at maximum speed', tag: 'SIC-14001',
      check: () => (k.fIdf.speed > 0.95 ? `ID fan at maximum speed (${(100 * k.fIdf.speed).toFixed(0)} %) – no draught reserve` : null),
      explain: 'Every push releases a gas surge; at maximum speed the ID fan has no reserve to keep the kiln under negative pressure.' },
    { id: 'PAF_OFF', text: 'Primary air fan F-02001 not running', tag: 'M-02001',
      check: () => (mPaf.pv !== 1 ? 'Primary air fan F-02001 (M-02001) not running' : null),
      explain: 'Without primary air the waste pyrolyses instead of burning: CO peaks and unburnt material in the bottom ash.' },
    { id: 'SCCAIR_OFF', text: 'SCC air fan F-04001 not running', tag: 'M-04001',
      check: () => (plant.dc('M-04001').pv !== 1 ? 'SCC air fan F-04001 (M-04001) not running' : null),
      explain: 'The secondary air completes the burnout of the gases from the kiln. Without it CO and TOC rise at the SCC outlet.' },
    { id: 'AIR_LL', text: 'Primary air flow low-low (FICAS-02001)', tag: 'FICAS-02001',
      check: () => (ficas.pv < KILN_SEQ_CFG.fsll ? `Primary air flow low-low (FICAS-02001 ${ficas.pv.toFixed(0)} Nm³/h)` : null),
      explain: 'Too little combustion air for the waste load: sub-stoichiometric combustion, CO and soot.' },
    { id: 'KILN_T_HH', text: 'Kiln temperature too high (TIA-02001 > 1150 °C)', tag: 'TIA-02001',
      check: () => (tia.pv > 1150 ? `Kiln temperature too high (TIA-02001 ${tia.pv.toFixed(0)} °C > 1150 °C)` : null),
      explain: 'More waste raises the temperature further: the refractory lining is damaged and the ash starts to melt and stick (rings, slag).' },
    { id: 'KILN_OUT_HH', text: 'Kiln outlet temperature too high (TICS-04002 > 1200 °C)', tag: 'TICS-04002',
      check: () => (tic.pv > 1200 ? `Kiln outlet temperature too high (TICS-04002 ${tic.pv.toFixed(0)} °C > 1200 °C)` : null),
      explain: 'Overheating at the kiln outlet damages the outlet seal and the refractory of the ash chute.' },
    { id: 'SCC_T_HH', text: 'SCC temperature too high (TICAS-04001 > 1250 °C)', tag: 'TICAS-04001',
      check: () => (ticas.pv > 1250 ? `SCC temperature too high (TICAS-04001 ${ticas.pv.toFixed(0)} °C > 1250 °C)` : null),
      explain: 'Above 1250 °C the SCC refractory and the first boiler pass are at risk; the SIS opens the emergency stack at the high-high limit.' },
    { id: 'O2_LOW', text: 'O2 low (AIAS-08004 < 4 %)', tag: 'AIAS-08004',
      check: () => (plant.ai('AIAS-08004').status === 'GOOD' && pv('AIAS-08004') < 4 ? `O2 low (AIAS-08004 ${pv('AIAS-08004').toFixed(1)} % < 4 %)` : null),
      explain: 'Too little excess air at the boiler outlet: incomplete combustion (CO), and a new batch makes it worse.' },
    { id: 'KILN_ROT', text: 'Kiln not rotating at normal speed', tag: 'SIC-02003',
      check: () => (drive.some((d) => d.pv !== 1) || k.drive.rpm < 0.9 * KILN.sp3 ? `Kiln not rotating at normal speed (both drives, ≥ ${(0.9 * KILN.sp3).toFixed(2)} rpm; now ${k.drive.rpm.toFixed(2)} rpm)` : null),
      explain: 'A kiln that does not rotate does not transport or mix the bed: waste piles up at the inlet and the shell overheats locally.' },
    { id: 'WAC_OFF', text: 'Wet ash conveyor C-04001 not running', tag: 'M-04002',
      check: () => (plant.dc('M-04002').pv !== 1 ? 'Wet ash conveyor C-04001 (M-04002) not running' : null),
      explain: 'The bottom ash falls into the water bath of C-04001. Without the conveyor the slag piles up under the kiln outlet and blocks it.' },
    { id: 'WAC_LEVEL', text: 'Wet ash conveyor water level low (LIAS-04001)', tag: 'LIAS-04001',
      check: () => (plant.ai('LIAS-04001').pv < 35 ? 'Wet ash conveyor water level low (LIAS-04001)' : null),
      explain: 'The water bath seals the kiln outlet against false air and quenches the hot ash; with a low level hot ash and air enter the system.' },
  ];
  const feedCe = new CauseEffect('CE-01005');
  feedCe.description = 'C&E-01005 WASTE FEEDING – FEED RELEASE (C&E 03.1, FD 02.0 §3.6)';
  feedCe.logCauses = false;
  feedCe.addEffect('HATCH', 'Feed hatch blocked (cycle held before the hatch opens)', false, { protected: true,
    explain: 'Stops a running feeding cycle before the hatch opens (EM-01005 step 7–8). Safety function: it cannot be overridden.' });
  feedCe.addEffect('RELEASE', 'Waste feed release (reject feed released)', false, {
    explain: 'Blocks the start of a new feeding cycle and the opening of the feed hatch. An override allows feeding while the causes are still present – only with a written reason, and as short as possible.' });
  for (const c of feedCauses) feedCe.addCause(c.id, c.text, c.hard ? ['HATCH', 'RELEASE'] : ['RELEASE'], () => c.check() !== null, undefined, { explain: c.explain, protected: !!c.hard, detail: c.check, tag: c.tag });
  plant.addCauseEffect(feedCe);
  /** de oorzaak blokkeert niet (niet actief, geïnhibeerd of het effect RELEASE overbrugd) */
  const ceOk = (...ids: string[]): boolean => feedCe.overridden.has('RELEASE') || ids.every((id) => !feedCe.causeBlocking(id));
  /** waarom het kiln-luik niet open mag (eerste blokkerende oorzaak in volgorde van prioriteit) */
  const feedBlockReason = (hardOnly = false): string | null => {
    for (const c of feedCauses) {
      if (hardOnly && !c.hard) return null; // tijdelijke blokkeringen: de cyclus wacht in stap 8
      if (!c.hard && feedCe.overridden.has('RELEASE')) continue;
      if (feedCe.inhibited.has(c.id)) continue;
      const m = c.check();
      if (m) return m;
    }
    return null;
  };
  // ── equipment modules voeding ────────────────────────────────────────────────────────────────────────────────────────
  const em = kit.em;
  const cyl = (d: DiscreteDevice, v: 0 | 1) => () => d.casCommand(v);
  const after = (e: () => EquipmentModule, s: number) => () => e().stepTime >= s;
  let chuteEm: EquipmentModule;
  let drumEm: EquipmentModule;
  chuteEm = em('EM-01005', 'Feeding cycle chute C-01005 / ram pusher', U.CHUTE, {
    CYCLE: [
      { label: 'Check: feeding released, hatch closed, pusher retracted, sliding door closed', done: () => f.hatchClosed && f.ramRetracted && f.doorClosed, fail: () => feedBlockReason(true), maxTime: 30 },
      { label: 'Open upper flaps', enter: cyl(upper, 1), done: () => f.upperOpen, maxTime: 20 },
      { label: 'Drop batch onto lower flaps', done: after(() => chuteEm, 6), maxTime: 20 },
      { label: 'Close upper flaps', enter: cyl(upper, 0), done: () => f.upperClosed, maxTime: 20 },
      { label: 'Open lower flaps', enter: cyl(lower, 1), done: () => f.lowerOpen, maxTime: 20 },
      { label: 'Drop batch into pusher section', done: after(() => chuteEm, 6), maxTime: 20 },
      { label: 'Close lower flaps', enter: cyl(lower, 0), done: () => f.lowerClosed, maxTime: 20 },
      { label: 'Wait for feeding permissive (kiln at temperature, flue gas treatment ok)', done: () => ceOk('KILN_TEMP', 'KILN_P_HH', 'FGT', 'FRONT_COLD'), maxTime: 7200 },
      { label: 'Open kiln hatch', enter: cyl(hatch, 1), done: () => f.hatchOpen, maxTime: 25 },
      { label: 'Pusher forward (ZC-01010)', enter: () => { f.ramToIntermediate = false; ram.casCommand(1); }, done: () => f.ramForward, maxTime: 45 },
      { label: 'Pusher back to intermediate position', enter: () => { f.ramToIntermediate = true; ram.casCommand(0); }, done: () => f.ram.pos <= f.cfg.ramIntermediate + 0.02, maxTime: 30 },
      { label: 'Close kiln hatch (ZC-01012)', enter: cyl(hatch, 0), done: () => f.hatchClosed, maxTime: 25 },
      { label: 'Pusher fully retracted (ZSO-01009)', enter: () => { f.ramToIntermediate = false; ram.casCommand(0); }, done: () => f.ramRetracted, maxTime: 30 },
    ],
  }, 8000);
  chuteEm.onFail = () => { feedAuto.on = false; };
  drumEm = em('EM-01001', 'Drum loading C-01001 (side loading elevator)', U.DRUM, {
    LOAD: [
      { label: 'Conveyor on, wait for drum on platform (ZSB-01018)', enter: cyl(conv, 1), done: () => f.drumPresent, maxTime: 180 },
      { label: 'Conveyor off, weigh drum (WIS-01002)', enter: cyl(conv, 0), done: after(() => drumEm, 4), fail: () => (plant.ai('WIS-01002').pv > 400 ? 'Drum overweight (WIS-01002 H)' : null), maxTime: 20 },
      { label: 'Elevator up (ZSH-01017)', enter: cyl(drumLift, 1), done: () => f.drumLiftTop, maxTime: 45 },
      { label: 'Wait: feeding cycle idle, hatch closed, pusher retracted', done: () => chuteEm.state !== 'Running' && f.hatchClosed && f.ramRetracted, maxTime: 900 },
      { label: 'Open sliding door (ZSO-01013)', enter: cyl(door, 1), done: () => f.doorOpen, maxTime: 20 },
      { label: 'Drum ram forward (ZC-01016)', enter: cyl(drumRam, 1), done: () => f.drumRamForward, maxTime: 30 },
      { label: 'Drum ram back (ZSO-01015)', enter: cyl(drumRam, 0), done: () => f.drumRamRetracted, maxTime: 30 },
      { label: 'Close sliding door (ZC-01014)', enter: cyl(door, 0), done: () => f.doorClosed, maxTime: 20 },
      { label: 'Elevator down (ZSL-01020)', enter: cyl(drumLift, 0), done: () => f.drumLiftBottom, maxTime: 45 },
    ],
  }, 1500);
  const binEms = [0, 1].map((i) => {
    const b = f.bins[i], d = binDev[i];
    let e: EquipmentModule;
    e = em(i === 0 ? 'EM-01003' : 'EM-01004', `Bin tipping ${i === 0 ? 'C-01003' : 'C-01004'} (medical waste)`, i === 0 ? U.BIN1 : U.BIN2, {
      TIP: [
        { label: `Wait for bin (${i === 0 ? 'ZSB-01028' : 'ZSB-01037'})`, done: () => b.binPresent, maxTime: 300 },
        { label: 'Clamp bin', enter: cyl(d.clamp, 1), done: () => b.clamp.atHi, maxTime: 15 },
        { label: 'Open hopper top flap', enter: cyl(d.flap, 1), done: () => b.flap.atHi, maxTime: 15 },
        { label: `Elevator up / tip (${i === 0 ? 'ZSH-01027' : 'ZSH-01036'})`, enter: cyl(d.lift, 1), done: () => b.lift.pos > 0.98, fail: () => (b.safetyOk ? null : 'Elevator safety tripped'), maxTime: 45 },
        { label: 'Empty bin into apron feeder hopper', done: () => b.binKg < 0.5, maxTime: 60 },
        { label: `Elevator down (${i === 0 ? 'ZSL-01030' : 'ZSL-01039'})`, enter: cyl(d.lift, 0), done: () => b.lift.atLo, maxTime: 45 },
        { label: 'Close hopper top flap', enter: cyl(d.flap, 0), done: () => b.flap.atLo, maxTime: 15 },
        { label: 'Release bin', enter: cyl(d.clamp, 0), done: () => b.clamp.atLo, maxTime: 15 },
      ],
    }, 400);
    return e;
  });
  void binEms;

  plant.units.push(
    { tag: U.APRON, description: 'Apron feeder C-01002', area: 'RK_AREA', modules: ['M-01001', 'M-01002', 'SIC-01001', 'XV-01041'] },
    { tag: U.CHUTE, description: 'Feeding chute C-01005 / ram pusher', area: 'RK_AREA', modules: ['LIAS-01001', 'WIAS-01001', 'TIAS-01001A', 'TIAS-01001B', 'TIAS-01001', 'XV-01001', 'XV-01005', 'XY-01009', 'XV-01011', 'XV-01042', 'XV-01043', 'EM-01005', 'WQI-01005', 'WI-01005', 'FQI-01005', 'NQI-01005'] },
    { tag: U.DRUM, description: 'Drums side loading elevator C-01001', area: 'RK_AREA', modules: ['M-01003', 'C-01001', 'XV-01013', 'XY-01015', 'WIS-01002', 'EM-01001'] },
    { tag: U.BIN1, description: 'Waste bin elevator C-01003', area: 'RK_AREA', modules: ['C-01003', 'XV-01023', 'XY-01025', 'WIA-01003', 'EM-01003'] },
    { tag: U.BIN2, description: 'Waste bin elevator C-01004', area: 'RK_AREA', modules: ['C-01004', 'XV-01032', 'XY-01034', 'WIA-01004', 'EM-01004'] },
    { tag: U.HYD, description: 'Hydraulic package P-01001-A/B', area: 'RK_AREA', modules: ['M-01001-A', 'M-01001-B', 'PIA-01001', 'TIAS-01003'] },
    { tag: U.KILN, description: 'Rotary kiln H-02001', area: 'RK_AREA', modules: ['PI-02001A', 'PI-02001B', 'PI-02001C', 'PICS-02001', 'TI-02001A', 'TI-02001B', 'TI-02001C', 'TIA-02001', 'PIC-02006', 'SAL-02001', 'GA-02001', 'M-02003', 'M-02004', 'SIC-02003', 'EM-02001', 'XA-02001', 'TICS-04002', 'TIC-02001', 'TIC-02002', 'AIC-08004', 'AIAS-08004', 'TI-02101', 'TI-02102', 'TI-02103', 'TI-02104', 'TI-02105', 'XI-02001', 'NI-02001', 'TQI-02001', 'LQI-02001', 'QI-02001', 'FI-02001F'] },
    { tag: U.PAF, description: 'RK primary combustion air fan F-02001', area: 'RK_AREA', modules: ['M-02001', 'SIC-02002', 'FICAS-02001', 'PIAS-02003', 'PICAS-02004', 'PIA-02005', 'VIA-02002', 'TIAS-02003'] },
    { tag: U.SEAL, description: 'RK sealing cooling air blower F-02002', area: 'RK_AREA', modules: ['M-02002', 'SIC-02001', 'PIA-02002', 'VIA-02001', 'TIAS-02002'] },
    { tag: 'B-02001', description: 'RK support burner B-02001 + LFO skid 1', area: 'RK_AREA', modules: rk.modules },
    { tag: 'F-05001', description: 'RK burner combustion air fan F-05001', area: 'RK_AREA', modules: rk.fanModules },
    { tag: 'B-04001', description: 'SCC support burner B-04001 + LFO skid 2', area: 'RK_AREA', modules: scc.modules },
    { tag: 'F-06001', description: 'SCC burner combustion air fan F-06001', area: 'RK_AREA', modules: scc.fanModules },
    { tag: 'I-04001', description: 'Secondary combustion chamber I-04001', area: 'RK_AREA', modules: sccu.units.scc },
    { tag: 'F-04001', description: 'SCC combustion air fan F-04001', area: 'RK_AREA', modules: sccu.units.fan },
    { tag: 'C-04001', description: 'Submerged ash conveyor C-04001', area: 'RK_AREA', modules: sccu.units.wac },
    { tag: 'G-08001', description: 'Steam drum G-08001', area: 'RK_AREA', modules: bu.units.drum },
    { tag: 'B-08001', description: 'Waste heat boiler B-08001 + export steam', area: 'RK_AREA', modules: bu.units.boiler },
    { tag: 'T-08001', description: 'Blowdown vessel T-08001', area: 'RK_AREA', modules: bu.units.bdv },
    { tag: 'T-07001', description: 'Water buffer tank T-07001 + water pumps P-07001A/B', area: 'RK_AREA', modules: bfwu.units.buffer },
    { tag: 'DA-07001', description: 'Deaerator DA-07001', area: 'RK_AREA', modules: bfwu.units.da },
    { tag: 'P-07005', description: 'Boiler feed water pumps P-07005A/B', area: 'RK_AREA', modules: bfwu.units.pumps },
    { tag: 'T-09001', description: 'Quench column / EV cooler T-09001', area: 'RK_AREA', modules: fgtu.units.gct },
    { tag: 'T-09002', description: 'Blowdown water holding tank T-09002 + scrubber quench pumps P-09001-A/B', area: 'RK_AREA', modules: fgtu.units.qw },
    { tag: 'R-10001', description: 'Dry reactor R-10001 – reagent dosing lime, bicarbonate, activated carbon', area: 'RK_AREA', modules: fgtu.units.reactor },
    { tag: 'T-10001', description: 'Baghouse bottom ash hopper T-10001 + recirculation F-10001 / transport F-10002', area: 'RK_AREA', modules: fgtu.units.residue },
    { tag: 'T-10002', description: 'Fly ash storage silo T-10002', area: 'RK_AREA', modules: fgtu.units.silo },
    { tag: 'T-16001', description: 'Lime storage and dosing LSD – silo T-16001, dosing lines A/B', area: 'RK_AREA', modules: fgtu.lime.units.lsd },
    { tag: 'LSF-16', description: 'Lime silo filling LSF', area: 'RK_AREA', modules: fgtu.lime.units.lsf },
    { tag: 'S-11001', description: 'Bag house filter S-11001 – flue gas side and cleaning', area: 'RK_AREA', modules: fgtu.units.bhf },
    { tag: 'C-11009', description: 'Bag filter ash removal – screw conveyors C-11001…C-11009', area: 'RK_AREA', modules: fgtu.units.ash },
    { tag: 'R-12001', description: 'GGH1 E-12001, scrubber quench T-12002, caustic scrubber R-12001, emergency water tank T-12001', area: 'RK_AREA', modules: fgtu.units.scrubber },
    { tag: 'F-14001', description: 'ID fan F-14001 – HV motor M-14001 with VSD', area: 'RK_AREA', modules: idfu.modules.idf },
    { tag: 'T-14001', description: 'Stack T-14001 – emission monitoring', area: 'RK_AREA', modules: idfu.modules.stack },
    { tag: 'METEO', description: 'Weather station (OTS): wind and outside temperature', area: 'RK_AREA', modules: ['SI-09001', 'ZI-09001', 'TI-09001'] },
    { tag: 'QT-ANALYSERS', description: 'Gas analysers QT-04010 (kiln outlet) / QT-04030 (SCC outlet) – OTS', area: 'RK_AREA', modules: analysers.modules },
    ...(['L-02001', 'L-02002', 'L-02003', 'L-04001', 'L-04002'].map((tag) => ({
      tag, description: `${lances.find((u) => u.line.lance === tag)!.line.name.replace(/ halogen/, '')} lance ${tag}`, area: 'RK_AREA',
      modules: lances.filter((u) => u.line.lance === tag).flatMap((u) => u.modules),
    }))),
  );

  // modusbewaking (zoals TO-101)
  const modeDefs = new Map<string, AlarmDef>();
  const modeDef = (l: Pid): AlarmDef => {
    let d = modeDefs.get(l.tag);
    if (!d) { d = { module: l.tag, param: 'MODE', description: l.description, unit: l.unit, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: 'WARNING' }; modeDefs.set(l.tag, d); }
    return d;
  };
  const autoDef: AlarmDef = { module: 'EM-01005', param: 'AUTO_STOP', description: 'Feeding cycle auto stopped', unit: U.CHUTE, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: 'ADVISORY' };
  const heatProgram = (s: BurnerSequence, l: Pid, remote: boolean, ioS: BurnerIo): boolean => {
    if (ioS.out.ticSp !== null && !remote) l.setMode('CAS');
    if (ioS.out.ticSp === null && l.target === 'CAS') l.setMode('AUTO');
    void s;
    return ioS.out.ticSp !== null;
  };

  // ── pre: DCS-uitgangen → actuatoren, model rekenen; post: terugmeldingen ───────────────────────────────────────────────
  // ── pre: DCS-uitgangen → actuatoren, model rekenen; post: terugmeldingen ───────────────────────────────────────────────
  // fase PRE, in deze volgorde: basisregeling, branders/BMS, kilnlogica, SCC, voedingswater, FGT, ketel, analysers, weer,
  // lansen, voeding, ID-fan, schrijfacties naar het kilnmodel. Elke regelunit is een eigen blok (uit te schakelen).
  // DCS-modules per DeltaV-eenheid, voor de inline units ("bevroren" bevriest ook deze modules)
  const modulesOf = (...tags: string[]): string[] => plant.units.filter((u) => tags.includes(u.tag)).flatMap((u) => u.modules);
  const baseCtrl = units.inline('BASE-CTRL', 'Basisregeling: ID-fan-rand en rookgasrecirculatie', (dt) => {
    // basisregeling (enkel nog ID-fan-rand en FGR); daarna overschrijven onze DCS-schrijfacties alles wat ze aanraakt
    bc.on.idf = true;
    bc.step(dt);
  });
  const kilnCtrl = units.inline('KILN-CTRL', 'Kiln: primaire lucht, opwarmprogramma, toerental, SIS-alarmen', kilnLogic, modulesOf(U.KILN, U.PAF, U.SEAL));
  function kilnLogic(dt: number): void {
    if ((seq.step >= 20 && seq.step <= 150) || seq.step === 1) mPaf.casCommand(io.out.blower ? 1 : 0);
    else if (mPaf.target === 'CAS') { mPaf.setMode('AUTO'); mPaf.sp = mPaf.casSp; }
    S.ticRemote = heatProgram(seq, tic, S.ticRemote, io);
    S.ticasRemote = heatProgram(scc.seq, ticas, S.ticasRemote, scc.io);
    io.loopNotCas = seq.step >= 80 && seq.step <= 90 ? ([tic, ficas, rk.ficasAir].find((l) => l.target !== 'CAS')?.tag ?? null) : null;
    scc.io.loopNotCas = scc.seq.step >= 80 && scc.seq.step <= 90 ? ([ticas, scc.ficasAir].find((l) => l.target !== 'CAS')?.tag ?? null) : null;
    for (const [l, normal, s] of [[tic, seq.step < 95 ? 'CAS' : 'AUTO', seq], [ficas, 'CAS', seq], [rk.ficasAir, 'CAS', seq], [aic, 'AUTO', seq], [ticas, scc.seq.step < 95 ? 'CAS' : 'AUTO', scc.seq], [scc.ficasAir, 'CAS', scc.seq]] as const) {
      const firing = s.step >= 80 && s.step <= 95 && !s.tripped && (l !== aic || s.step === 95);
      plant.alarms.set(modeDef(l), firing && l.target !== normal, `${l.tag} in ${l.target} (normal ${normal})`, null);
    }
    tic.outLo = seq.step >= 80 && seq.step < 95 ? 50 : 0;
    if (!(seq.released && seq.step === 95)) { ticF.out = 0; ticF.ix = 0; ticH.out = 100; ticH.ix = 100; }
    S.kilnFrontCold = S.kilnFrontCold ? tia.pv < KILN_FRONT.release : tia.pv < KILN_FRONT.block;
    tic.outHi = seq.released ? 100 : 50;
    // kiln: toerentalprogramma met helling (FD 02.2 §2.2.1) en de alarmen "not running while hot" / "running while cold"
    const target = kilnProgram();
    const dr = (KILN.ramp / 60) * dt;
    S.kilnRampSp = S.kilnRampSp + Math.max(-dr, Math.min(dr, target - S.kilnRampSp));
    // FD: beide zijden > 500 °C; hier één zijde volstaat (de bekleding koelt veel trager af dan het gas aan TIA-02001)
    const hot = Math.max(tia.pv, tic.pv) > KILN.norm;
    const nDrive = drive.filter((d) => d.pv === 1).length;
    plant.alarms.set(almOneDrive, nDrive === 1 && (kilnEm.target === 'START' || hot), `Kiln on one drive motor (${drive.find((d) => d.pv !== 1)?.tag} stopped) – reduced speed ${KILN.sp2} rpm`, null);
    // alleen met een toerentalcommando (SIC-02003 > 10 %): tijdens de aanloophelling (0,05 rpm/min) geen vals alarm
    S.rotLostT = drive.some((d) => d.sp === 1 || d.pv === 1) && sicKiln.out > 10 && plant.ai('SAL-02001').pv < 0.05 ? S.rotLostT + dt : 0;
    plant.alarms.set(almRotLost, S.rotLostT > 30, 'SIS: kiln rotation lost (SAL-02001) with a drive motor commanded on', null);
    S.notRunningHotT = hot && k.drive.rpm < 0.05 ? S.notRunningHotT + dt : 0;
    notes.sifHot = hot; notes.sifT = S.notRunningHotT;
    plant.alarms.set(almHotStill, S.notRunningHotT > 0, 'SIS SIF-02001: kiln not rotating while hot – burners trip after 60 s', null);
    // hysterese 10 °C: rond de 200 °C-grens zou het alarm anders bij elke meetruis aan/uit gaan (chattering)
    const coldLim = KILN.start + (S.coldRunAct ? 10 : 0);
    S.coldRunAct = tia.pv < coldLim && tic.pv < coldLim && k.drive.rpm > 0.02 && kilnEm.state !== 'Running';
    plant.alarms.set(almColdRun, S.coldRunAct, 'Kiln running while cold', null);
    void kilnHotT;
  }
  const feedCtrl = units.inline('FEED-CTRL', 'Afvalvoeding: automatische cyclus, BMS-blokkering, DCS → voeding', feedLogic, modulesOf(U.CHUTE, U.APRON, U.DRUM, U.BIN1, U.BIN2, U.HYD));
  function feedLogic(dt: number): void {
    // voeding: BMS blokkeert → cyclus stoppen vóór het luik opengaat; noodstop stopt alles
    if ((io.out.wasteClose || eStopAny()) && chuteEm.state === 'Running' && chuteEm.stepIndex >= 7 && chuteEm.stepIndex <= 8) {
      chuteEm.hold(feedBlockReason() ?? 'Feeding blocked by BMS / emergency stop');
      hatch.casCommand(0);
    }
    feedAuto.timer += dt;
    // OTS soft-start (hot-run bevinding): na ≥ 15 min zonder batch volgt FY-02001 (20-min gemiddelde afvallucht) de
    // voeding niet meteen → herstart op 25 % van de cadans en in 20 min oplopen tot 100 %
    if (feedAuto.timer >= FEED_RAMP.idle) S.feedRampT = 0; else S.feedRampT += dt;
    const rampF = FEED_RAMP.min + (1 - FEED_RAMP.min) * Math.min(1, S.feedRampT / FEED_RAMP.ramp);
    const period = 3600 / Math.max(1, feedAuto.perHour * rampF);
    const drumBusy = drumEm.state === 'Running' && drumEm.stepIndex >= 3;
    // batchsturing (WY-01001): de cyclus start pas als de chute het batchgewicht bevat (WIAS-01001 ≥ 95 % van de batch);
    // de doorzet is dus min(apron feeder, batch × cycli/h) – een grotere batch geeft echt een grotere lading
    if (feedAuto.on && chuteEm.state !== 'Running' && !drumBusy && feedAuto.timer >= period && ceOk('KILN_TEMP', 'FGT', 'FRONT_COLD') && pv('WIAS-01001') >= 0.95 * feedAuto.batchKg) {
      if (chuteEm.run('CYCLE').ok) feedAuto.timer = 0;
    }
    plant.alarms.set(autoDef, !feedAuto.on && chuteEm.state === 'Failed', 'Feeding cycle failed – auto feeding stopped', null);
    // DCS → model: voeding
    f.pumpA = pumps[0].sp === 1 && !pumps[0].blockOn;
    f.pumpB = pumps[1].sp === 1 && !pumps[1].blockOn;
    // WY-01001 (OTS-logica): de apron feeder vult de chute tot het batchgewicht (WIAS-01001) en stopt dan
    f.apronRun = apron.sp === 1 && !apron.blockOn && pv('WIAS-01001') < feedAuto.batchKg;
    f.apron2Run = apron2.sp === 1 && !apron2.blockOn;
    f.apronSpeed = sicApron.out / 100;
    f.sprayValve = spray.sp === 1;
    f.steamChute = steam1.sp === 1;
    f.steamPusher = steam2.sp === 1;
    for (const c of f.upper) c.cmd = upper.sp;
    for (const c of f.lower) c.cmd = lower.sp;
    f.ram.cmd = ram.sp;
    if (ram.sp === 1) f.ramToIntermediate = false;
    f.hatch.cmd = hatch.sp;
    f.door.cmd = door.sp;
    f.drumRam.cmd = drumRam.sp;
    f.drumLift.cmd = drumLift.sp;
    f.drumConveyor = conv.sp === 1;
    binDev.forEach((d, i) => { f.bins[i].flap.cmd = d.flap.sp; f.bins[i].clamp.cmd = d.clamp.sp; f.bins[i].lift.cmd = d.lift.sp; });
    f.kilnFrontT = k.kiln.Tg[0];
  }
  units.pre(baseCtrl, rk, scc, kilnCtrl, sccu, bfwu, fgtu, bu, analysers);
  plant.onPre((dt) => {
    // weer: Ornstein-Uhlenbeck rond 225° / 18 km/h, rukwinden, dagcyclus van de temperatuur
    // σ ≈ 15° en 4 km/h rond het gemiddelde (stationair), met een snelle fluctuatie van enkele graden
    weather.dir += (225 - weather.dir) * (dt / 7200) + rnd() * 0.35 * Math.sqrt(dt);
    weather.speed = Math.max(0, weather.speed + (18 - weather.speed) * (dt / 1800) + rnd() * 0.15 * Math.sqrt(dt));
    weather.gust = Math.max(0, weather.gust * Math.exp(-dt / 8) + (plant.ctx.rng() < dt / 120 ? 6 + 8 * plant.ctx.rng() : 0));
    const hour = (plant.ctx.clock.now() / 3.6e6) % 24;
    weather.temp += (6 + 3 * Math.sin(((hour - 9) / 24) * 2 * Math.PI) - weather.temp) * Math.min(1, dt / 900);
  }, 'METEO');
  units.pre(...lances, feedCtrl, idfu);
  plant.onPre((dt) => {
    // DCS → model: kiln
    k.write('145M112.1.O', idfu.motor.sp === 1 && !idfu.motor.blockOn);
    k.write('145M112.1.RV', idfu.sic.out);
    k.write('145M007.1.O', mPaf.sp === 1 && !mPaf.blockOn);
    k.write('145M007.1.RV', sic02.out);
    k.write('145TV-2304.O', tcvCmd());
    k.write('145M008.1.O', mSeal.sp === 1 && !mSeal.blockOn);
    k.write('145M008.1.RV', sic01.out);
    k.write('145M004.1.O', drive[0].sp === 1 && !drive[0].blockOn);
    k.write('145M004.2.O', drive[1].sp === 1 && !drive[1].blockOn);
    k.write('145M004.RV', sicKiln.out);
  }, 'DCS-OUT');
  // procesblokken in rekenvolgorde (stroomafwaarts, handleiding 4.13.2)
  plant.addBlock({ tag: 'FEED', module: 'SolidWasteFeed', description: 'Solid waste feeding (chute, ram, drum and bin elevators)', execute: (dt) => f.step(dt), target: f });
  plant.addBlock({ tag: 'KILN', module: 'RotaryKilnPlant', description: 'Rotary kiln, SCC, burners and flue gas network', execute: (dt) => k.step(dt), target: k });
  // ketel na de SCC; om rekentijd te sparen met een stap van WS_DT (de trommel heeft tijdconstanten van minuten): een
  // eigen thread met dat interval (handleiding 4.13.1). De ketelui­tlaat gaat één stap later naar de ID-fan-zijde.
  plant.model.thread({ name: 'WATER-STEAM', interval: WS_DT, description: 'Boiler water/steam cycle and flue gas treatment' });
  plant.addBlock({ tag: 'BOILER', module: 'WaterSteamCycle', description: 'Boiler B-08001, deaerator, feed water', execute: (h) => ws.step(h, flueToBoiler()), target: ws }, { thread: 'WATER-STEAM' });
  plant.addBlock({ tag: 'FGT', module: 'FgtTrain', description: 'Flue gas treatment train', execute: (h) => stepFgt(h), target: fgt }, { thread: 'WATER-STEAM' });
  plant.addBlock({ tag: 'BOILER-OUT', module: 'Coupling', description: 'Boiler outlet temperature to the ID fan side', execute: (dt) => {
    const mg = ws.boiler.out.gas.m;
    k.boilerOutT = mg > 0.05 && isFinite(ws.boiler.out.gas.tOut) ? ws.boiler.out.gas.tOut : k.boilerOutT + (k.d.ambientT - k.boilerOutT) * Math.min(1, dt / 600);
  } });
  units.post(bfwu, bu, rk, scc, sccu, ...lances);
  plant.onPost(() => {
    mPaf.position = k.fKca.run && k.fKca.speed > 0.05 ? 1 : 0;
    mSeal.position = k.fSeal.running ? 1 : 0;
    drive.forEach((d, i) => { d.position = k.drive.running[i] ? 1 : 0; });
    pumps[0].position = f.pumpA && !f.pumpAFail ? 1 : 0;
    pumps[1].position = f.pumpB && !f.pumpBFail ? 1 : 0;
    apron.position = apron.sp === 1 && !apron.blockOn ? 1 : 0;
    apron2.position = f.apron2Run ? 1 : 0;
    conv.position = f.drumConveyor ? 1 : 0;
    const pos2 = (a: Cylinder[]): number => (a.every((c) => c.atHi) ? 1 : a.every((c) => c.atLo) ? 0 : 0.5);
    upper.position = pos2(f.upper);
    lower.position = pos2(f.lower);
    ram.position = f.ram.pos;
    hatch.position = f.hatch.pos;
    door.position = f.door.pos;
    drumRam.position = f.drumRam.pos;
    drumLift.position = f.drumLift.pos;
    binDev.forEach((d, i) => { d.flap.position = f.bins[i].flap.pos; d.clamp.position = f.bins[i].clamp.pos; d.lift.position = f.bins[i].lift.pos; });
    // FC-stoomkleppen en sproeiwater volgen hun commando (geen eindschakelaars op de P&ID)
    for (const d of [spray, steam1, steam2]) d.position = d.sp;
  }, 'DCS-IN');

  // herkomst per afvalstroom (tags TRACER:…) en, als de FGT-configuratie er een heeft, de DeNOx-regeling
  buildTracerUnit(uc, { tracer: k.tracer, fgt });
  const denox = units.build(() => buildDenoxUnit(uc, { fgt }, { tFurnace: () => plant.pid('TICAS-04001').pv }));
  if (denox) units.post(denox);
  // elektrische verdeling: na alle DCS-toestellen, zodat elke motor zijn voedingsvergrendeling krijgt
  const el = buildElectricalUnit(uc, { hvIdf });
  k.extraMalf.push(...el.sources.values(), ...el.buses.values(), ...bfwu.bfwPumps, ...fgtu.pumpModels);
  const world: KilnWorld = { plant, k, bc, feed, rk, scc, sccu, lances, ws, boiler: bu, bfw: bfwu, fgt, fgtu, idfu, seq, io, esd, feedAuto, notes, feedBlockReason, el, units };
  plant.addNetwork(k.net);
  plant.addNetwork(k.kbu.net);
  plant.addNetwork(k.sbu.net);
  plant.state.add('noise', NOISE);
  plant.state.add('world', world);
  registerMalfunctions(plant, [feed], 'Afvalvoeding');
  registerMalfunctions(plant, [...rk.skid.malfunctionTargets(), ...scc.skid.malfunctionTargets()], 'Branders');
  registerMalfunctions(plant, k.malfunctionables());
  setBoilerReady(world, false);
  if (state === 'hot') initHotKiln(world);
  else initColdKiln(world);
  return world;
}

/** rookgas naar de ketel: samenstelling stroomafwaarts van de SCC × debiet door de ketel/RGR-weerstand (BOILER.FGT) */
export function flueGas(k: RotaryKilnPlant): GasInlet {
  const comp = k.flueComp;
  const m = Math.max(0, k.oDown.m);
  const mw = mwMix(comp);
  return { n: comp.map((x) => (x * m) / mw), t: k.scc.T, p: k.nScc.p / 1e5 };
}

/** zet een discreet apparaat meteen aan/uit (begintoestand, geen commando-historiek) */
function force(w: KilnWorld, tag: string, on: 0 | 1): void {
  const d = w.plant.dc(tag);
  d.sp = on;
  d.casSp = on;
  d.position = on;
}

/**
 * Ketel en voedingswater gereed: gevuld, voedingswater- en transferpomp A in bedrijf, alle kringen in hun normale mode.
 * hot = op druk met export naar de rendering plant en de voorverwarmer.
 */
export function setBoilerReady(w: KilnWorld, hot: boolean): void {
  const { plant, ws } = w;
  if (hot) ws.initHot(flueGas(w.k));
  else ws.initCold(0, w.k.d.ambientT);
  for (const t of ['P-07005A', 'P-07001A']) force(w, t, 1);
  for (const t of ['P-07005B', 'P-07001B', 'XV-08004', 'XV-08005']) force(w, t, 0);
  for (const t of ['XV-08001', 'XV-08002']) force(w, t, hot ? 1 : 0);
  for (const [tag, mode, out] of [['LICAS-08002', 'AUTO', hot ? 50 : 0], ['FIC-07001', 'CAS', hot ? 50 : 0], ['PICAS-08001B', 'AUTO', hot ? 45 : 0], ['TIC-08012', 'AUTO', hot ? 35 : 0],
    ['LICA-08007', 'AUTO', 20], ['LICAS-07001', 'AUTO', 20], ['LICAS-07003', 'AUTO', 50], ['PICA-07007', 'AUTO', hot ? 40 : 100], ['TICA-07006', 'AUTO', hot ? 0 : 100]] as const) {
    const c = plant.pid(tag);
    c.setMode(mode);
    c.out = out;
    c.ix = out;
  }
  plant.pid('HC-08224').out = 25;
}

/** ketel buiten bedrijf (vertrekpunt van het scenario "ketel in bedrijf nemen"): koud, trommel laag (tussen SLL en AL), pompen uit,
 *  kringen in MAN met de kleppen dicht, opstartafblaas met de hand open */
export function setBoilerOff(w: KilnWorld): void {
  const { plant, ws } = w;
  ws.initCold(-180, w.k.d.ambientT);
  for (const t of ['P-07005A', 'P-07005B', 'P-07001A', 'P-07001B', 'XV-08001', 'XV-08002', 'XV-08004', 'XV-08005']) force(w, t, 0);
  for (const tag of ['LICAS-08002', 'FIC-07001', 'PICAS-08001B', 'TIC-08012', 'LICAS-07003', 'PICA-07007', 'TICA-07006']) {
    const c = plant.pid(tag);
    c.setMode('MAN');
    c.out = tag === 'PICAS-08001B' ? 100 : 0;
    c.ix = c.out;
  }
}

/**
 * "Black plant" voor de volledige koude opstart: bovenop de koude toestand staan ook de ketel (zie setBoilerOff), de ID-fan,
 * de pompen van de scrubber en het quenchwater van de EV-koeler stil. Het doekenfilter (HGF) en de kalkdosering staan al stil
 * in de koude toestand.
 */
export function setPlantDark(w: KilnWorld): void {
  setBoilerOff(w);
  for (const t of ['M-14001', 'P-12001-A', 'P-12001-B', 'P-12002-A', 'P-12002-B', 'P-09001-A', 'P-09001-B']) force(w, t, 0);
  w.k.fIdf.run = false;
  w.k.fIdf.speed = 0;
  const pic = w.plant.pid('PIC-02006');
  pic.setMode('MAN');
  pic.out = pic.ix = pic.outLo;
}

export function resetAis(w: KilnWorld): void {
  for (const m of w.plant.modules.values()) if (m instanceof AnalogInput) m.reset();
}

function clearHistory(w: KilnWorld): void {
  const { plant } = w;
  resetAis(w);
  for (const a of [...plant.alarms.alarms.values()]) if (!a.acked) plant.alarms.ack(a.id);
  plant.journal.records.length = 0;
  const hist = plant.historian;
  const keep = hist.times.length - 1;
  if (keep > 0) { hist.times.splice(0, keep); for (const ser of hist.series.values()) ser.splice(0, keep); }
}

/** koude toestand: alles op omgevingstemperatuur; ID-fan in bedrijf, hydrauliek uit, BMS'en gereed (010) */
export function initColdKiln(w: KilnWorld): void {
  const { plant } = w;
  w.fgtu.initCold({ tAmb: w.k.d.ambientT });
  const seqs = [w.rk.seq, w.scc.seq];
  for (const s of seqs) s.frozen = true;
  for (let i = 0; i < 60; i++) plant.tick(1);
  w.idfu.hv.init(w.k.fIdf.speed, w.k.fIdf.power, w.k.idfGas?.t ?? 20, w.k.d.ambientT);
  for (const s of seqs) {
    s.frozen = false;
    s.step = 10;
    s.tripped = false;
    s.firstOut = null;
  }
  clearHistory(w);
}

/** zet een brander in bedrijf (RUN, stap 095) met de hoofdvlam aan en de TCV op `tcv` */
function setBurnerRunning(w: KilnWorld, b: BurnerUnit, tcv: number): void {
  const { plant } = w;
  const s = b.skid;
  s.burner.mainFlame = true;
  const set = (v: GasValve, x: number): void => { v.signal = x; v.vsp = x; };
  set(s.xvA, 1); set(s.xvB, 1); set(s.tcv, tcv); set(s.airSup, 1); set(s.cleanXv, 1); set(s.cleanFcv, 0.35);
  s.pMid = s.regulatedP;
  Object.assign(b.io.out, { blower: true, xv101a: true, xv101b: true, xv101c: false, xv102a: false, xv102b: false, xv102c: true, igniter: false, airForce: null, fvForce: null, ticSp: null, wasteRelease: true, wasteClose: false });
  b.seq.step = 95;
  for (const [d, v] of b.bmsValves) { const x = v.vsp; d.sp = x > 0.5 ? 1 : 0; d.casSp = d.sp; d.position = x; }
  for (const d of [b.aux.air, b.aux.clean]) { d.sp = 1; d.casSp = 1; d.position = 1; }
  const m = b.mFan; m.target = 'CAS'; m.sp = 1; m.casSp = 1; m.position = 1;
  const fan = b.n === '05' ? w.k.fKbu : w.k.fSbu;
  fan.run = true; fan.speed = 0.6; fan.speedRef = 0.6;
  b.sic.ix = 60;
  b.picas.ix = 60;
  b.ficasAir.ix = 40;
  b.ficasClean.ix = 35;
  s.burner.scanners = [80, 0];
  s.updateInstrumentsNow();
  void plant;
}

/** warme toestand: kiln en SCC op temperatuur, beide branders in RUN, voeding in automaat, ventilatoren in bedrijf */
export function initHotKiln(w: KilnWorld, settleS = 1200): void {
  const { k, plant, feed } = w;
  k.preheat(900, 1000, 1050, 1100);
  feed.initRunning();
  setBoilerReady(w, true);
  // rookgasreiniging: inlopen op typisch ketelgas (~13 kg/s, 390 °C) vóór de plant begint te tikken
  {
    const comp = k.flueComp;
    const mw = mwMix(comp);
    const ok = comp.reduce((a, x) => a + x, 0) > 0.5;
    const n = ok ? comp.map((x) => (x * 13) / mw) : [0.0455, 0.33, 0.037, 0.04, 0.0003, 0.0006, 0.00002, 0, 0, 0, 0];
    w.fgtu.initHot({ tAmb: w.k.d.ambientT, flueGas: { n, t: 390, p: 0.99 } });
    k.oFgt.av = 0.45;
  }
  setBurnerRunning(w, w.rk, 0.3);
  setBurnerRunning(w, w.scc, 0.95); // SCC-brander in evenwicht ~95–100 % (O2 ~10 %, F-04001 op het minimum)
  { const d = plant.dc('M-02001'); d.target = 'CAS'; d.sp = 1; d.casSp = 1; d.position = 1; }
  for (const tag of ['M-02002', 'M-02003', 'M-02004', 'M-01001-A', 'M-01001', 'M-01002', 'M-04001', 'M-04002']) { const d = plant.dc(tag); d.sp = 1; d.position = 1; }
  k.fKca.run = true; k.fKca.speed = 0.5; k.fKca.speedRef = 0.5;
  k.fSeal.run = true; k.fSeal.speed = 1;
  k.fIdf.run = true; k.fIdf.speed = 0.5;
  k.fSca.run = true; k.fSca.speed = 0.3; k.fSca.speedRef = 0.3;
  k.drive.run = [true, true]; k.drive.speedRef = 0.4; k.drive.rpm = 0.4;
  { const e = plant.em('EM-02001'); e.target = 'START'; e.pv = 'START'; e.state = 'Complete'; }
  { const c = plant.pid('SIC-02003'); c.setMode('CAS'); c.ix = 40; }
  k.wac.motorRun = true;
  plant.pid('TICS-04002').ix = 30;
  plant.pid('TICAS-04001').ix = 95;
  plant.pid('FICAS-02001').ix = 50;
  plant.pid('SIC-02002').ix = 50;
  w.feedAuto.on = true;
  w.feedAuto.timer = 3600 / w.feedAuto.perHour; // meteen een batch, zonder soft-start (FEED_RAMP.idle)
  const seqs = [w.rk.seq, w.scc.seq];
  for (const s of seqs) s.frozen = true;
  for (let i = 0; i < settleS; i++) {
    if (i === Math.min(300, settleS - 1)) for (const s of seqs) s.frozen = false;
    plant.tick(1);
  }
  w.idfu.hv.init(k.fIdf.speed, k.fIdf.power, k.idfGas?.t ?? 100, k.d.ambientT);
  clearHistory(w);
}
