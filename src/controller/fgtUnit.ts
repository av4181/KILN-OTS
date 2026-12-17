/**
 * DCS-configuratie van de rookgasreiniging. De quench volgt de Struga-P&ID B14.10980-ENG-PRO-PD-0009 rev.02; de
 * andere delen gebruiken nog OTS-tags in SANO-stijl (sectie 46) tot hun P&ID's er zijn.
 *
 * Quench column / EV cooler T-09001 (PD-0009)
 *   TIA-09001 inlaat (H), TIA-09002/09003/09004 kolom (AH/AL), PIA-09013 uitlaatdruk (H/L)
 *   TICA-09006 uitlaattemperatuur → TCV-09001…09004 (FO, één signaal naar de vier spray guns)
 *   per lans: FICA-09005…09008 water (AH/AL), PIA-09009…09012 waterdruk (AH/AL), FIA-09001…09004 lucht (H/L),
 *             PI-09005…09008 luchtdruk
 *   perslucht van de utility (PID 0019): PCV-09002 (drukregelaar), PIA-09004 (H/L), PI-09003
 *   bodemkegel: LS/LAH-09002, draaischuif V-09001 met M-09001 en toerentalbewaking SS/SAL-09001
 *   SIS: TIA-09005A/B/C → TIAS-09008 (2oo3) SHH → noodschoorsteen (PID 0004) + shutdown
 * Blowdown water holding tank T-09002 + scrubber quench pumps P-09001-A/B
 *   LIAS-09001 (SHH/AH/AL/SLL): XV-09001 (FC) industriewater van OSBL aan/uit op niveau; SLL stopt de pompen
 *   PICAS-09014 persdruk (AL/SLL) → spillback PCV-09001 (FC); SLL start de reservepomp; TI-12006, PI-12001A/B
 * Droge reactor R-46001
 *   FIC-46030 kalkhydraat [kg/h], FIC-46031 bicarbonaat [kg/h] in CAS van AIC-46032 (SOx na het doekenfilter),
 *   FIC-46033 actieve kool [kg/h]
 * Bag house filter S-11001 (PD-0011a/b)
 *   PT-11008 inlaat, PDIS-11007 ΔP (→ local control panel filter cleaning), PIAS-11009 uitlaat (H/L)
 *   per compartiment: uitlaatpoppet XV-11001/2/3/53/54/55 en inlaatklep XV-11004/5/6/56/57/58 (FO), PDI-1100n,
 *   trechterverwarming TS-1100n (SH/SL) → EH-1100n, niveau LIAS-1100n (H/SHH)
 *   reiniging: PI-11001/PAL-11009 perslucht, PCV-11001/11002 → tanks, XSOV (12 per compartiment), YS-11001…06/11/12
 *   asafvoer: C-11001…06 (M-11001…06, SAL), C-11007/C-11008 → C-11009 → T-10001 (PID 0010)
 * Quench Q46001 / scrubber C46002
 *   P-46101A/B quenchpompen, P-46102A/B scrubberpompen, TICAS-46100 quenchuitlaat (2oo3) – XV-46103 noodwater
 *                (automatisch bij > 85 °C of zodra geen quenchpomp meer loopt)
 *   AIC-46110 pH → NaOH, AIC-46111 redox → NaHSO3, AIC-46112 geleidbaarheid → spui, LIC-46113 sumpniveau → onthard water
 *   LIC-46120 buffertank → industriewater, FIC-46121 recirculatie spui → gaskoeltoren
 * Schouw: CEMS AI-46201… (mg/Nm³ droog, 7 % O2)
 *
 * SIS-trips naar de noodschoorsteen (via de SCC-vrijgave, zoals de ketelbeveiliging):
 *   TIAS-09008 uitlaat EV-cooler > 260 °C (2oo3, 5 s) – beschermt de zakken;  verzadigingsquench > 95 °C (FRP, 2oo3, 10 s).
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import { emission, type FgtTrain, type FlueStream, kgGas, quenchWater } from '../model/process/fgt/index';
import { MOTOR_CFG, VALVE_CFG, W, dcsKit, med3 } from './dcsKit';
import { ConveyLine } from './conveyLine';
import { buildLimeUnit, type LimeUnit } from './limeUnit';
import { AshEvacuation, FilterCleaning, HgfSequence } from './filterCleaning';

export const FGT_SIS = { quenchTHH: 95, evTHH: 260, evTAH: 230, quenchEmergency: 85 };
/** setpunten EV-cooler-watersysteem */
export const QW_SP = { header: 7, levelOpen: 40, levelClose: 70, levelSLL: 10, levelSHH: 95, headerSLL: 3 };

export type CompMode = 'IN' | 'OUT' | 'ISO';
/** Struga-tags per compartiment 1…6 (PD-0011a/b) */
export const BHF_TAGS = {
  outlet: ['XV-11001', 'XV-11002', 'XV-11003', 'XV-11053', 'XV-11054', 'XV-11055'],
  inlet: ['XV-11004', 'XV-11005', 'XV-11006', 'XV-11056', 'XV-11057', 'XV-11058'],
  screwSal: ['SAL-11001', 'SAL-11002', 'SAL-11003', 'SAL-11006', 'SAL-11007', 'SAL-11008'],
  gate: ['V-11559', 'V-11560', 'V-11561', 'V-11562', 'V-11563', 'V-11564'],
  xsov: [11007, 11029, 11041, 11059, 11071, 11083],
};

export interface FgtUnit {
  tic: Pid;
  limeFic: Pid;
  bicFic: Pid;
  soxAic: Pid;
  carbonFic: Pid;
  ph: Pid;
  orp: Pid;
  cond: Pid;
  level: Pid;
  header: Pid;
  qwPumps: [DiscreteDevice, DiscreteDevice];
  /** PD-0011a/b: reiniging, asafvoer, compartimentstand (IN dienst / OUT of service / ISOlated) */
  cleaning: FilterCleaning;
  /** HGF.AE (asafvoer) en de HGF-hoofdsequentie (FD 2181-439-CL-02.6) */
  ash: AshEvacuation;
  hgf: HgfSequence;
  /** kalkopslag en -dosering LSD/LSF (FD 2181-439-CL-02.9) */
  lime: LimeUnit;
  /** compartiment buiten dienst (operator OUT/ISO of automatisch: schuif dicht, niveau SHH, klepfout) */
  oos(k: number): boolean;
  /** FD 02.6 "ISOLATED": uitlaat- en inlaatklep dicht, trechterschuif dicht, trechterschroef stil */
  isolated(k: number): boolean;
  /** operatorknoppen (BHF-display) */
  hgfStart(): { ok: boolean; reason?: string };
  initiateClean(): { ok: boolean; reason?: string };
  /** C&E (CL-03.1): reden waarom de afvalvoeding ("reject feed released") geblokkeerd is, of null */
  releaseBlock(): string | null;
  compMode: CompMode[];
  setCompMode(k: number, m: CompMode): { ok: boolean; reason?: string };
  /** druk in de luchttanks na PCV-11001 / PCV-11002 [barg] (OTS) */
  airTank: number[];
  /** instructeur: persluchtuitval op L1904 */
  setAirLoss(v: boolean): void;
  quenchPumps: [DiscreteDevice, DiscreteDevice];
  scrubberPumps: [DiscreteDevice, DiscreteDevice];
  trip(): string | null;
  pre(dt: number): void;
  /** begintoestand warm: fysica laten inlopen met de regelingen (zonder plant-tick) en de PID's stootvrij zetten */
  initHot(gas: { n: ArrayLike<number>; t: number; p?: number }): void;
  /** begintoestand koud: alles op omgevingstemperatuur, pompen en regelingen klaar */
  initCold(tAmb: number): void;
  units: { gct: string[]; qw: string[]; reactor: string[]; residue: string[]; silo: string[]; bhf: string[]; ash: string[]; scrubber: string[]; cems: string[] };
  /** PD-0010: recirculatie (F-10001/V-10001), transport naar de silo (F-10002/V-10002), uitladen */
  recircLine: ConveyLine;
  transferLine: ConveyLine;
  loading: { state: 'IDLE' | 'LOADING' | 'TRUCK FULL'; start(): void; stop(): void };
}

/** typische samenstelling van het filterresidu (massafracties) voor de begintoestand */
const RESIDUE_COMP = { ash: 0.45, CaOH2: 0.06, CaCl2: 0.05, NaCl: 0.2, Na2SO4: 0.1, Na2CO3: 0.1, AC: 0.01, CaSO4: 0.03 };

export interface FgtEnv {
  /** ID-fan draait (145M112.1.sI) */
  idfRunning(): boolean;
}

export function buildFgtUnit(plant: Plant, fgt: FgtTrain, env: FgtEnv = { idfRunning: () => true }): FgtUnit {
  const kit = dcsKit(plant);
  const U = { GCT: 'T-09001', QW: 'T-09002', R: 'R-10001', RES: 'T-10001', SILO: 'T-10002', F: 'S-11001', ASH: 'C-11009', S: 'C46002', CEMS: 'CEMS-46' };
  const ok = (a: AnalogInput): { pv: number; status: 'GOOD' | 'BAD' } => ({ pv: a.pv, status: a.status === 'GOOD' ? 'GOOD' : 'BAD' });
  const c = fgt.cfg;
  const g = fgt.gct, r = fgt.reactor, b = fgt.baghouse, s = fgt.scrubber, qw = fgt.qw, res = fgt.residue;
  const o2 = c.inlet.o2Ref;
  const flowing = (): boolean => fgt.at.inlet.n.reduce((a: number, x: number) => a + x, 0) > 0.05 && fgt.at.inlet.t > 60;

  // ── EV cooler T-09001 (PD-0009) ──
  const L = c.gct.lances;
  const mbarg = (p: number): number => (p - 1.01325) * 1000;
  kit.ai('TIA-09001', 'EV cooler inlet temperature (TT-09001)', U.GCT, 'degC', 0, 500, [W('WARNING', 'HI_ALM', 450)], () => fgt.at.inlet.t, 0, 3);
  const nC = c.gct.cells;
  kit.ai('TIA-09002', 'EV cooler temperature (TT-09002)', U.GCT, 'degC', 0, 500, [W('WARNING', 'HI_ALM', 350), W('WARNING', 'LO_ALM', 150)], () => g.out.tCells[1], 0, 3).limits.gate = () => flowing();
  kit.ai('TIA-09003', 'EV cooler temperature (TT-09003)', U.GCT, 'degC', 0, 500, [W('WARNING', 'HI_ALM', 350), W('WARNING', 'LO_ALM', 150)], () => g.out.tCells[1] + 1.5, 0, 3).limits.gate = () => flowing();
  kit.ai('TIA-09004', 'EV cooler temperature (TT-09004)', U.GCT, 'degC', 0, 500, [W('WARNING', 'HI_ALM', 300), W('WARNING', 'LO_ALM', 150)], () => g.out.tCells[Math.floor(nC / 3)], 0, 3).limits.gate = () => flowing();
  const tOut = kit.ai('TT-09006', 'EV cooler outlet temperature (TT-09006)', U.GCT, 'degC', 0, 400, [], () => g.out.tOut, 1, 3);
  // feedforward (FFC): waterbehoefte uit inlaatgasdebiet en -temperatuur → TCV-opening; de PI corrigeert de rest
  const qwc = c.quenchWater;
  const ticFf = (): number => {
    const nIn = qw.inputs.inService.filter(Boolean).length;
    if (!nIn || !flowing()) return 0;
    const m = kgGas(fgt.at.inlet);
    const need = (0.85 * m * 1150 * Math.max(0, fgt.at.inlet.t - tic.sp)) / 2.6e6;
    const perLance = qwc.kvLance * Math.sqrt(Math.max(0.5, QW_SP.header - qw.out.airP));
    return Math.min(100, (100 * need) / (nIn * perLance));
  };
  const ticTune = { kp: 0.3, ti: 40, direct: true, ff: ticFf };
  const tic = kit.pid('TICA-09006', 'EV cooler outlet temperature → TCV-09001…09004 (FO), feedforward on inlet gas', U.GCT, 'degC', 100, 300, () => ok(tOut), [W('WARNING', 'HI_ALM', 210)], ticTune, { sp: 195, out: 30, mode: 'AUTO' });
  const ts = ['A', 'B', 'C'].map((x, k) => kit.ai(`TIA-09005${x}`, `EV cooler outlet temperature SIS (TT-09005${x})`, U.GCT, 'degC', 0, 400, [W('WARNING', 'HI_ALM', FGT_SIS.evTAH)], () => g.out.tOut + (k - 1) * 0.4, 1, 3));
  const tSis = kit.ai('TIAS-09008', 'EV cooler outlet temperature 2oo3 (SIS → emergency stack)', U.GCT, 'degC', 0, 400, [W('WARNING', 'HI_ALM', FGT_SIS.evTAH), W('CRITICAL', 'HI_HI_ALM', FGT_SIS.evTHH)], () => med3(ts[0].pv, ts[1].pv, ts[2].pv), 1, 0.5);
  kit.ai('PIA-09013', 'EV cooler outlet pressure (PT-09013)', U.GCT, 'mbarg', -80, 10, [W('WARNING', 'HI_ALM', -5), W('WARNING', 'LO_ALM', -60)], () => mbarg(fgt.at.gct.p), 1, 2);
  for (let k = 0; k < L; k++) {
    const n5 = String(5 + k).padStart(2, '0'), n1 = String(1 + k).padStart(2, '0'), n9 = String(9 + k).padStart(2, '0');
    kit.ai(`FICA-090${n5}`, `Spray gun ${k + 1} water flow (FT-090${n5})`, U.GCT, 't/h', 0, 3, [W('WARNING', 'HI_ALM', 2.6), W('WARNING', 'LO_ALM', 0.1)], () => 3.6 * (qw.out.lance[k] ?? 0), 2, 2)
      .limits.gate = () => flowing() && tic.out > 5;
    kit.ai(`PIA-090${n9}`, `Spray gun ${k + 1} water pressure (PT-090${n9})`, U.GCT, 'barg', 0, 12, [W('WARNING', 'HI_ALM', 9), W('WARNING', 'LO_ALM', 1)], () => qw.out.lanceP[k] ?? 0, 1, 2)
      .limits.gate = () => flowing() && tic.out > 5;
    kit.ai(`FIA-090${n1}`, `Spray gun ${k + 1} atomising air flow (FT-090${n1})`, U.GCT, 'Nm3/h', 0, 400, [W('WARNING', 'HI_ALM', 350), W('WARNING', 'LO_ALM', 100)], () => ((qw.out.air[k] ?? 0) / 1.293) * 3600, 0, 2);
    kit.ai(`PI-090${String(5 + k).padStart(2, '0')}`, `Spray gun ${k + 1} atomising air pressure (PT-090${n5})`, U.GCT, 'barg', 0, 8, [], () => (qw.inputs.inService[k] ? qw.out.airP : 0), 1, 2);
  }
  kit.ai('PIA-09004', 'Atomising air header pressure after PCV-09002 (PT-09004)', U.GCT, 'barg', 0, 8, [W('WARNING', 'HI_ALM', 5.5), W('WARNING', 'LO_ALM', 3)], () => qw.out.airP, 1, 2);
  kit.ai('PI-09003', 'Compressed air supply pressure (PI-09003)', U.GCT, 'barg', 0, 10, [], () => c.quenchWater.airSupply, 1, 2);
  kit.ai('LAH-09002', 'EV cooler bottom cone level switch (LS-09002)', U.GCT, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (g.out.hopperHigh ? 1 : 0), 0, 1);
  const m09001 = kit.dc('M-09001', 'EV cooler rotary valve V-09001', U.GCT, 'MOTOR', MOTOR_CFG, 1);
  kit.ai('SAL-09001', 'Rotary valve V-09001 speed switch (SS-09001)', U.GCT, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => (m09001.position > 0.9 ? 1 : 0), 0, 1)
    .limits.gate = () => m09001.sp === 1;
  // OTS-hulpmetingen (niet op de P&ID): verdamping en dauwpunt
  kit.ai('DI-09015', 'Spray gun 1 D32 droplet size (OTS)', U.GCT, 'um', 0, 400, [W('WARNING', 'HI_ALM', 60)], () => g.out.d32[0], 0, 5).limits.gate = () => g.out.water > 0.05;
  kit.ai('LI-09016', 'Wet bottom – water reaching the cone (OTS)', U.GCT, 'kg/h', 0, 2000, [W('WARNING', 'HI_ALM', 20)], () => 3600 * g.out.wetBottom, 0, 10);
  kit.ai('TDI-09017', 'Wall margin to acid dew point (OTS)', U.GCT, 'K', -50, 150, [W('WARNING', 'LO_ALM', 10)], () => g.out.wallMargin, 0, 30).limits.gate = () => flowing();

  // ── T-09002 + P-09001-A/B ──
  const lvl = kit.ai('LIAS-09001', 'Blowdown water holding tank level (LT-09001)', U.QW, '%', 0, 100, [W('CRITICAL', 'HI_HI_ALM', QW_SP.levelSHH), W('WARNING', 'HI_ALM', 90), W('WARNING', 'LO_ALM', 25), W('CRITICAL', 'LO_LO_ALM', QW_SP.levelSLL)], () => qw.out.levelPct, 0, 2);
  const xv09001 = kit.dc('XV-09001', 'Industrial water make-up to T-09002 (FC, from OSBL PID 0018)', U.QW, 'VALVE', VALVE_CFG, 0);
  kit.ai('TI-12006', 'T-09002 water temperature (TI-12006)', U.QW, 'degC', 0, 100, [], () => qw.out.t, 0, 10);
  const qwPumps: [DiscreteDevice, DiscreteDevice] = [
    kit.dc('P-09001-A', 'Scrubber quench pump A (M-12002-A)', U.QW, 'MOTOR', MOTOR_CFG, 1),
    kit.dc('P-09001-B', 'Scrubber quench pump B (M-12002-B)', U.QW, 'MOTOR', MOTOR_CFG, 0),
  ];
  for (const p of qwPumps) kit.cond(p, 'LSLL', 'T-09002 level low-low (LIAS-09001 SLL)', () => lvl.pv < QW_SP.levelSLL);
  kit.ai('PI-12001A', 'P-09001-A discharge pressure (PI-12001A)', U.QW, 'barg', 0, 12, [], () => (qwPumps[0].position > 0.9 ? qw.out.header : 0), 1, 2);
  kit.ai('PI-12001B', 'P-09001-B discharge pressure (PI-12001B)', U.QW, 'barg', 0, 12, [], () => (qwPumps[1].position > 0.9 ? qw.out.header : 0), 1, 2);
  const pt14 = kit.ai('PT-09014', 'Spray water header pressure (PT-09014)', U.QW, 'barg', 0, 12, [], () => qw.out.header, 1, 1);
  const header = kit.pid('PICAS-09014', 'Spray water header pressure → spillback PCV-09001 (FC)', U.QW, 'barg', 0, 12, () => ok(pt14), [W('WARNING', 'LO_ALM', 5), W('CRITICAL', 'LO_LO_ALM', QW_SP.headerSLL)], { kp: 1.5, ti: 15, direct: true }, { sp: QW_SP.header, out: 40, mode: 'AUTO' });
  let headerLowT = 0;

  // ── droge reactor ──
  const feeder = (tag: string, desc: string, max: number, sp: number, mode: 'AUTO' | 'CAS' = 'AUTO') => {
    let fb = 0;
    const a = kit.ai(`FI${tag.slice(3)}`, `${desc} – feeder (WT)`, U.R, 'kg/h', 0, max, [], () => fb, 0, 1);
    const p = kit.pid(tag, `${desc} [kg/h]`, U.R, 'kg/h', 0, max, () => ok(a), [], { kp: 0.3, ti: 8, direct: false }, { sp, out: (100 * sp) / max, mode });
    return { p, set: (v: number) => (fb = v) };
  };
  const lime = buildLimeUnit(plant, fgt, env);
  const bic = feeder('FIC-46031', 'Sodium bicarbonate to dry reactor', 1200, 300, 'CAS');
  const carbon = feeder('FIC-46033', 'Activated carbon to dry reactor', 20, 5);
  const soxBh = kit.ai('AI-46032', 'SOx after bag filter (mg/Nm3 dry 7% O2)', U.R, 'mg/Nm3', 0, 3000, [W('WARNING', 'HI_ALM', 1000)], () => emission(fgt.at.baghouse, 'SOx', o2), 0, 20);
  const soxAic = kit.pid('AIC-46032', 'SOx after bag filter → bicarbonate FIC-46031 (CAS)', U.R, 'mg/Nm3', 0, 3000, () => ok(soxBh), [], { kp: 0.5, ti: 240, direct: true }, { sp: 400, out: 25, mode: 'AUTO' });
  bic.p.casSpProvider = () => (soxAic.out / 100) * 1200;
  soxAic.track = () => (bic.p.actual === 'CAS' ? null : (100 * bic.p.sp) / 1200);
  kit.ai('TI-46034', 'Dry reactor outlet temperature (TT-46034)', U.R, 'degC', 0, 300, [], () => r.out.tOut, 1, 3);
  kit.ai('AI-46035', 'Bicarbonate NSR (OTS)', U.R, '-', 0, 3, [], () => r.out.sr.soda, 2, 30);
  kit.ai('AI-46036', 'Lime SR (OTS)', U.R, '-', 0, 5, [], () => r.out.sr.lime, 2, 30);

  // ── doekenfilter ──
  const N = c.baghouse.compartments;
  // flue gas side (PD-0011a)
  const pt08 = kit.ai('PT-11008', 'Bag filter inlet pressure (PT-11008)', U.F, 'mbarg', -80, 10, [W('CRITICAL', 'LO_LO_ALM', -60)], () => (fgt.at.reactor.p - 1.01325) * 1000, 1, 2);
  pt08.limits.gate = flowing;
  const pdis = kit.ai('PDIS-11007', 'Bag filter differential pressure (PDT-11007 → local control panel filter)', U.F, 'mbar', 0, 40, [W('WARNING', 'HI_ALM', 25), W('CRITICAL', 'HI_HI_ALM', 30)], () => b.out.dp / 100, 1, 2);
  kit.ai('PIAS-11009', 'Bag filter outlet pressure (PT-11009)', U.F, 'mbarg', -100, 10, [W('WARNING', 'HI_ALM', -5), W('WARNING', 'LO_ALM', -70)], () => (fgt.at.baghouse.p - 1.01325) * 1000, 1, 2).limits.gate = flowing;
  kit.ai('TI-46042', 'Bag filter outlet temperature (provisional, PID 0012)', U.F, 'degC', 0, 350, [], () => b.out.tOut, 1, 3);
  kit.ai('AIA-46043', 'Dust after bag filter (provisional, PID 0012; mg/Nm3 7% O2)', U.F, 'mg/Nm3', 0, 50, [W('WARNING', 'HI_ALM', 10), W('CRITICAL', 'HI_HI_ALM', 20)], () => emission(fgt.at.baghouse, 'dust', o2), 1, 10);
  kit.ai('VI-11001', 'Filtration velocity (OTS)', U.F, 'm/min', 0, 1.5, [W('WARNING', 'HI_ALM', 0.8)], () => b.out.velocity, 2, 10);
  const xvOut = BHF_TAGS.outlet.map((t, k) => kit.dc(t, `Compartment ${k + 1} outlet poppet valve (FO, ZSO/ZSC)`, U.F, 'VALVE', VALVE_CFG, 1));
  const xvIn = BHF_TAGS.inlet.map((t, k) => kit.dc(t, `Compartment ${k + 1} inlet damper (FO, ZSO/ZSC)`, U.F, 'VALVE', VALVE_CFG, 1));
  const pdiNo = (k: number): string => String(11001 + k);
  Array.from({ length: N }, (_, k) => kit.ai(`PDI-${pdiNo(k)}`, `Compartment ${k + 1} differential pressure (PDI-${pdiNo(k)})`, U.F, 'mbar', 0, 40, [], () => b.out.dpComp[k] / 100, 1, 2));
  // trechterverwarming: thermostaat TS (SL 130 / SH 150 °C) schakelt EH
  const ehOn = new Array<boolean>(N).fill(false);
  Array.from({ length: N }, (_, k) => kit.ai(`TS-${pdiNo(k)}`, `Compartment ${k + 1} hopper temperature (TS-${pdiNo(k)} SH/SL)`, U.F, 'degC', 0, 300, [W('CRITICAL', 'HI_HI_ALM', 260), W('WARNING', 'HI_ALM', 240), W('WARNING', 'LO_ALM', 120)], () => b.out.tShell[k], 0, 30));
  Array.from({ length: N }, (_, k) => kit.ai(`EH-${pdiNo(k)}`, `Compartment ${k + 1} hopper heater EH-${pdiNo(k)} (1 = on)`, U.F, '-', 0, 1, [], () => (ehOn[k] ? 1 : 0), 0, 1));
  // cleaning (PD-0011b): perslucht, tanks per groep (comp. 1–3 PCV-11001, comp. 4–6 PCV-11002), XSOV per rij
  const AIR = { supply: 6.5, pcv: 4, low: 4.5, pulseDrop: 0.3, tau: 5 };
  let airLoss = false;
  const airTank = [AIR.pcv, AIR.pcv];
  const pi01 = kit.ai('PI-11001', 'Compressed air to filter cleaning (PI-11001)', U.F, 'barg', 0, 10, [], () => (airLoss ? 0.5 : AIR.supply), 1, 2);
  const pal = kit.ai('PAL-11009', 'Filter cleaning air pressure (PT-11009 on L1904)', U.F, 'barg', 0, 10, [W('WARNING', 'LO_ALM', AIR.low)], () => (airLoss ? 0.5 : AIR.supply), 1, 2);
  void pi01;
  const compMode: CompMode[] = new Array(N).fill('IN');
  // FD 02.6 §2.2: een compartiment is buiten dienst door de operator, of als de trechterschuif niet open is, het
  // trechterniveau SHH bereikt of een kleppositie fout is
  const autoOos = (k: number): string | null =>
    gates[k].position < 0.5 ? `hopper slide gate ${BHF_TAGS.gate[k]} not open`
      : b.out.hopperLevel[k] >= 85 ? `hopper level SHH (LIAS-${11001 + k})`
        : xvOut[k].failActive || xvIn[k].failActive ? 'damper position alarm' : null;
  const oos = (k: number): boolean => compMode[k] !== 'IN' || autoOos(k) !== null;
  const cleaning = new FilterCleaning({ compartments: N, rows: c.baghouse.rows, sp1: 20, sp2: 12, timer1: 3600, timer2: 120, timer3: 300, spacing: 4, valveTimeout: 30 }, {
    dp: () => b.out.dp / 100,
    airOk: () => pal.pv >= AIR.low,
    inService: (k) => !oos(k),
    outletClosed: (k) => xvOut[k].position < 0.05,
    outletOpen: (k) => xvOut[k].position > 0.95,
    pulse: (k, r) => { const gI = k < 3 ? 0 : 1; b.pulse(k, r, Math.max(0, (airTank[gI] - 1) / (AIR.pcv - 1))); airTank[gI] = Math.max(0, airTank[gI] - AIR.pulseDrop); },
  });
  Array.from({ length: N }, (_, k) => kit.ai(`YS-${11001 + k}`, `Local control panel: release cleaning compartment ${k + 1}`, U.F, '-', 0, 1, [], () => (cleaning.release(k) ? 1 : 0), 0, 1));
  kit.ai('YS-11011', 'Local control panel: general release', U.F, '-', 0, 1, [], () => (cleaning.generalRelease ? 1 : 0), 0, 1);
  kit.ai('YS-11012', 'Local control panel: cleaning compartment finished', U.F, '-', 0, 1, [], () => (cleaning.finished ? 1 : 0), 0, 1);
  const setCompMode = (k: number, m: CompMode): { ok: boolean; reason?: string } => {
    if (m !== 'IN') {
      // CL-02.20: max. één compartiment buiten dienst (plus één in reiniging); FD 2.5: een uitlaatklep sluit alleen als
      // alle andere (op die ene in reiniging na) open zijn
      if (compMode.some((x, j) => j !== k && x !== 'IN')) return { ok: false, reason: 'Maximum one compartment out of service (HGF.COMPNR.OOSERVICE.SP = 1)' };
      const othersOpen = xvOut.filter((d, j) => j !== k && d.position > 0.95).length;
      if (flowing() && othersOpen < N - 2) return { ok: false, reason: `Outlet damper may only close when at least ${N - 2} other dampers are open` };
      if (cleaning.isCleaning(k)) return { ok: false, reason: `Compartment ${k + 1} is being cleaned – wait until the cleaning has moved on` };
    }
    compMode[k] = m;
    return { ok: true };
  };
  // ash removal (PD-0011b): trechterschroeven C-11001…06, verzamelschroeven C-11007 (comp. 1–3), C-11008 (4–6), C-11009 → T-10001
  const screws = Array.from({ length: N }, (_, k) => kit.dc(`M-${11001 + k}`, `C-${11001 + k} hopper ${k + 1} screw conveyor`, U.ASH, 'MOTOR', MOTOR_CFG, 0));
  const m11007 = kit.dc('M-11007', 'C-11007 collecting screw conveyor (comp. 1–3)', U.ASH, 'MOTOR', MOTOR_CFG, 0);
  const m11008 = kit.dc('M-11008', 'C-11008 collecting screw conveyor (comp. 4–6)', U.ASH, 'MOTOR', MOTOR_CFG, 0);
  const m11009 = kit.dc('M-11009', 'C-11009 screw conveyor to ash hopper T-10001', U.ASH, 'MOTOR', MOTOR_CFG, 0);
  const gates: DiscreteDevice[] = BHF_TAGS.gate.map((t, k) => kit.dc(t, `Hopper ${k + 1} slide gate (ZSO-${11059 + k}, manual)`, U.ASH, 'VALVE', VALVE_CFG, 1));
  const ashRun = (d: DiscreteDevice): boolean => d.position > 0.9 && !d.blockOn;
  kit.cond(m11009, 'T10001', 'T-10001 inlet V-10003 (M-10003) not running', () => !ashRun(m10003));
  for (const d of [m11007, m11008]) kit.cond(d, 'C11009', 'C-11009 (M-11009) not running', () => !ashRun(m11009));
  screws.forEach((d, k) => kit.cond(d, 'COLL', `Collecting screw ${k < 3 ? 'C-11007 (M-11007)' : 'C-11008 (M-11008)'} not running`, () => !ashRun(k < 3 ? m11007 : m11008)));
  screws.forEach((d, k) => kit.ai(BHF_TAGS.screwSal[k], `C-${11001 + k} speed monitor (SS)`, U.ASH, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => (ashRun(d) ? 1 : 0), 0, 1).limits.gate = () => d.sp === 1);
  kit.ai('SAL-11004', 'C-11007 speed monitor (SS-11004)', U.ASH, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => (ashRun(m11007) ? 1 : 0), 0, 1).limits.gate = () => m11007.sp === 1;
  kit.ai('SAL-11009', 'C-11008 speed monitor (SS-11009)', U.ASH, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => (ashRun(m11008) ? 1 : 0), 0, 1).limits.gate = () => m11008.sp === 1;
  kit.ai('SAL-11005', 'C-11009 speed monitor (SS-11005)', U.ASH, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => (ashRun(m11009) ? 1 : 0), 0, 1).limits.gate = () => m11009.sp === 1;
  Array.from({ length: N }, (_, k) => kit.ai(`LIAS-${pdiNo(k)}`, `Compartment ${k + 1} hopper level (LT-${pdiNo(k)})`, U.ASH, '%', 0, 100, [W('WARNING', 'HI_ALM', 60), W('CRITICAL', 'HI_HI_ALM', 85)], () => b.out.hopperLevel[k], 0, 10));
  /** C&E 2181-439-CL-03.1: oorzaken in de rookgasreiniging die "reject feed released" op 0 zetten (of de hoofdsequentie
   *  stoppen – in de OTS blokkeert dat de voeding) */
  const releaseBlock = (): string | null => {
    if (!flowing()) return null;
    if (!hgf.clear) return `Flue gas path not clear – HGF not in operation (HGF step ${hgf.step} ${hgf.stepName}); start the bag filter (BHF display)`;
    if (pt08.status === 'GOOD' && pt08.pv < -60) return `Bag filter inlet pressure LL (PT-11008 ${pt08.pv.toFixed(0)} mbarg)`;
    if (pdis.pv > 30) return `Bag filter ΔP HH (PDIS-11007 ${pdis.pv.toFixed(1)} mbar)`;
    const hot = b.out.tShell.findIndex((t) => t > 260);
    if (hot >= 0) return `Bag filter hopper temperature HH (TS-${11001 + hot})`;
    if (res.out.lsHigh) return 'Ash hopper T-10001 level high (LSH-10001)';
    if (res.out.siloHigh) return 'Fly ash silo T-10002 level high (LSH-10003)';
    return null;
  };
  const filterInService = (): void => {
    compMode.fill('IN');
    for (const d of [...xvIn, ...xvOut]) { d.casCommand(1); d.sp = 1; d.position = 1; }
    airTank.fill(AIR.pcv); airLoss = false;
  };

  // ── reststoffen (PD-0010): T-10001, F-10001 recirculatie, F-10002 transport, silo T-10002 ──
  const rc = c.residue;
  const sw = (v: boolean): number => (v ? 1 : 0);
  const m10003 = kit.dc('M-10003', 'T-10001 inlet rotary valve V-10003 (from BHF conveyors)', U.RES, 'MOTOR', MOTOR_CFG, 1);
  kit.cond(m10003, 'LSH', 'T-10001 level high (LSH-10001) – stop V-10003 and BHF conveyors', () => res.out.lsHigh);
  kit.ai('SALL-10001', 'V-10003 speed monitor (SS-10001)', U.RES, '-', 0, 1, [W('WARNING', 'LO_LO_ALM', 0.5)], () => sw(res.out.turning.inlet), 0, 1).limits.gate = () => m10003.sp === 1;
  const ash = new AshEvacuation(m10003, m11009, [m11007, m11008], screws, oos);
  const hgf = new HgfSequence({
    startBlock: () => {
      const r: string[] = [];
      if (pal.pv < AIR.low) r.push('plant air pressure low (PAL-11009)');
      const n = compMode.filter((x, k) => x !== 'IN' || autoOos(k)).length;
      if (n > 1) r.push(`${n} compartments out of service (max. 1)`);
      const bad = [m10003, m11009, m11007, m11008, ...screws].filter((d) => d.target === 'OOS' || d.blockOn);
      if (bad.length) r.push(`${bad[0].tag} not available (mode / failure)`);
      const hot = b.out.tShell.findIndex((t) => t > 260);
      if (hot >= 0) r.push(`hopper temperature HH (TS-${11001 + hot})`);
      return r;
    },
    oosCount: () => Array.from({ length: N }, (_, k) => oos(k)).filter(Boolean).length,
    maxOos: 1,
    idfRunning: () => env.idfRunning(),
    outletsOpen: () => xvOut.every((d, k) => oos(k) || d.position > 0.95),
  }, ash, cleaning);
  kit.ai('PIA-10003', 'T-10001 hopper pressure (PT-10003)', U.RES, 'mbarg', 0, 50, [W('WARNING', 'HI_ALM', 15)], () => res.out.pHopper, 1, 3);
  kit.ai('LSH-10001', 'T-10001 level high (LS-10001)', U.RES, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => sw(res.out.lsHigh), 0, 1);
  kit.ai('LSL-10002', 'T-10001 level low (LS-10002)', U.RES, '-', 0, 1, [W('ADVISORY', 'HI_ALM', 0.5)], () => sw(res.out.lsLow), 0, 1);
  kit.ai('TS-10001', 'T-10001 hopper heater E (TS-10001 thermostat, 1 = heating)', U.RES, '-', 0, 1, [], () => sw(res.out.heater), 0, 1);
  kit.ai('TI-10001', 'T-10001 hopper temperature (OTS)', U.RES, 'degC', 0, 250, [W('WARNING', 'LO_ALM', 100)], () => res.out.tHopper, 0, 30);
  // transport naar de silo: F-10001 (M-10004) + V-10001 (M-10001); LSH-10003 stopt beide
  const m10004 = kit.dc('M-10004', 'F-10001 transport blower (T-10001 → fly ash silo T-10002)', U.RES, 'MOTOR', MOTOR_CFG, 0);
  const m10001 = kit.dc('M-10001', 'V-10001 rotary valve T-10001 → transport line to silo', U.RES, 'MOTOR', MOTOR_CFG, 0);
  const pt01 = kit.ai('PIAS-10001', 'Transport line to silo pressure (PT-10001)', U.RES, 'mbarg', 0, 1500, [W('CRITICAL', 'HI_HI_ALM', 1400), W('WARNING', 'HI_ALM', 900), W('WARNING', 'LO_ALM', 200), W('CRITICAL', 'LO_LO_ALM', 100)], () => res.out.pTransfer, 0, 2);
  pt01.limits.gate = () => transferLine.pressureAlarmsActive;
  kit.cond(m10001, 'PSLL', 'No conveying air in the transport line (PIAS-10001 SLL)', () => !(m10004.position > 0.9 && res.out.pTransfer > 100));
  for (const d of [m10004, m10001]) kit.cond(d, 'LSH', 'Fly ash silo full (LSH-10003)', () => res.out.siloHigh);
  kit.ai('SAL-10003', 'V-10001 speed monitor (SS-10003)', U.RES, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => sw(res.out.turning.transferFeed), 0, 1).limits.gate = () => m10001.sp === 1;
  // recirculatie naar de reactor: F-10002 (M-10005) + V-10002 (M-10002) → V-10102; LSL-10002 stopt de recirculatie
  const m10005 = kit.dc('M-10005', 'F-10002 recirculation blower (T-10001 → R-10001)', U.RES, 'MOTOR', MOTOR_CFG, 0);
  const m10002 = kit.dc('M-10002', 'V-10002 rotary valve T-10001 → recirculation line', U.RES, 'MOTOR', MOTOR_CFG, 0);
  const pt02 = kit.ai('PIAS-10002', 'Recirculation line pressure (PT-10002)', U.RES, 'mbarg', 0, 1500, [W('CRITICAL', 'HI_HI_ALM', 1200), W('WARNING', 'HI_ALM', 700), W('WARNING', 'LO_ALM', 150), W('CRITICAL', 'LO_LO_ALM', 80)], () => res.out.pRecirc, 0, 2);
  pt02.limits.gate = () => recircLine.pressureAlarmsActive;
  kit.cond(m10002, 'PSLL', 'No conveying air in the recirculation line (PIAS-10002 SLL)', () => !(m10005.position > 0.9 && res.out.pRecirc > 80));
  kit.ai('SAL-10004', 'V-10002 speed monitor (SS-10004)', U.RES, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => sw(res.out.turning.recircFeed), 0, 1).limits.gate = () => m10002.sp === 1;
  // FD 02.5 ARE: toerental draaischuif = factor × toerental kalkdoseerschroef (145SIC-2550 = 145M084.SP1 × 145M122.1.RV)
  const ARE = { factor: 1.5 };
  kit.ai('SIC-10002', 'V-10002 recirculation rotary valve speed (= factor × lime dosing screw speed)', U.RES, '%', 0, 100, [], () => 100 * res.inputs.recircSpeed, 0, 2);
  kit.ai('FI-10002', 'Recirculated residue to R-10001 (OTS)', U.RES, 't/h', 0, 3, [], () => 3.6 * res.out.recirc, 2, 10);
  kit.ai('FI-10001', 'Residue to fly ash silo (OTS)', U.RES, 't/h', 0, 5, [], () => 3.6 * res.out.transfer, 2, 10);
  // silo
  kit.ai('LI-10004', 'Fly ash silo level (LT-10004 radar)', U.SILO, '%', 0, 100, [W('WARNING', 'HI_ALM', 80)], () => res.out.siloPct, 0, 10);
  kit.ai('LSH-10003', 'Fly ash silo level high (LS-10003)', U.SILO, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => sw(res.out.siloHigh), 0, 1);
  kit.ai('WT-10001', 'Fly ash silo weight (WE-10001 load cells)', U.SILO, 't', 0, 100, [], () => res.out.siloKg / 1000, 1, 5);
  kit.ai('PI-10001', 'Silo filter cleaning air (PI-10001)', U.SILO, 'barg', 0, 10, [], () => 6, 1, 5);
  kit.ai('MO-10001', 'Silo filter cleaning controller release', U.SILO, '-', 0, 1, [], () => sw(m10004.position > 0.9), 0, 1);
  const m10006 = kit.dc('M-10006', 'Silo bottom discharger drive 1', U.SILO, 'MOTOR', MOTOR_CFG, 0);
  const m10007 = kit.dc('M-10007', 'Silo bottom discharger drive 2', U.SILO, 'MOTOR', MOTOR_CFG, 0);
  const xv10001 = kit.dc('XV-10001', 'Silo discharge valve (ZSO-10001)', U.SILO, 'VALVE', VALVE_CFG, 0);
  const m10008 = kit.dc('M-10008', 'Loading bellow (lower/raise)', U.SILO, 'MOTOR', MOTOR_CFG, 0);
  kit.ai('LSH-10008', 'Truck full (bellow level switch)', U.SILO, '-', 0, 1, [], () => sw(res.out.truckFull), 0, 1);
  kit.ai('WI-10002', 'Loaded in truck (OTS)', U.SILO, 't', 0, 30, [], () => res.out.truckKg / 1000, 1, 2);

  let lslT = 0;
  let transferBatch = false;
  /** transport naar de silo in batches (OTS): start als LSL-10002 10 min vrij is en de vorige batch ≥ interval geleden
   *  startte; duurt max. `duration` s of tot LSL – zo houdt T-10001 een buffer voor de recirculatie */
  const TRANSFER = { delay: 600, duration: 600, interval: 2700 };
  let batchT = 1e9;
  let lslOnT = 0;
  const recircLine = new ConveyLine({
    name: 'Recirculation F-10002', pressure: () => pt02.pv, pAL: 150, pSLL: 80, pAH: 700, pAHH: 1200, turning: () => res.out.turning.recircFeed,
    startBlock: () => (env.idfRunning() ? null : 'ID fan not running (FD 02.5 ARE)'),
    // LSL-10002 stopt de recirculatie pas als de trechter echt leeg loopt (2 min), zodat een transportbatch ze niet onderbreekt
    hold: () => (lslOnT > 120 ? 'T-10001 low (LSL-10002)' : null),
  }, m10005, m10002);
  let lineSteps = true;
  const transferLine = new ConveyLine({
    name: 'Transport to silo F-10001', pressure: () => pt01.pv, pAL: 200, pSLL: 100, pAH: 900, pAHH: 1400, turning: () => res.out.turning.transferFeed,
    // de recirculatie heeft voorrang: transport in batches – start als LSL-10002 10 min vrij is, stopt op LSL
    hold: () => (res.out.siloHigh ? 'silo full (LSH-10003)' : !transferBatch ? 'batch: waiting (T-10001 buffer for recirculation)' : null),
  }, m10004, m10001);
  /** uitladen naar de vrachtwagen (lokaal bedieningspaneel) */
  const loading = {
    state: 'IDLE' as 'IDLE' | 'LOADING' | 'TRUCK FULL',
    start(): void { for (const d of [m10008, xv10001, m10006, m10007]) d.casCommand(1); loading.state = 'LOADING'; },
    stop(): void { for (const d of [m10006, m10007, xv10001, m10008]) d.casCommand(0); loading.state = 'IDLE'; },
  };

  // ── quench / scrubber ──
  const quenchPumps: [DiscreteDevice, DiscreteDevice] = [
    kit.dc('P-46101A', 'Quench recirculation pump A', U.S, 'MOTOR', MOTOR_CFG, 1),
    kit.dc('P-46101B', 'Quench recirculation pump B', U.S, 'MOTOR', MOTOR_CFG, 0),
  ];
  const scrubberPumps: [DiscreteDevice, DiscreteDevice] = [
    kit.dc('P-46102A', 'Scrubber recirculation pump A', U.S, 'MOTOR', MOTOR_CFG, 1),
    kit.dc('P-46102B', 'Scrubber recirculation pump B', U.S, 'MOTOR', MOTOR_CFG, 0),
  ];
  const tq = ['A', 'B', 'C'].map((x, k) => kit.ai(`TT-46100${x}`, `Quench outlet temperature (TT-46100${x})`, U.S, 'degC', 0, 250, [], () => s.out.tQuenchOut + (k - 1) * 0.2, 1, 2));
  const tQ = kit.ai('TIAS-46100', 'Quench outlet temperature 2oo3 (median)', U.S, 'degC', 0, 250, [W('WARNING', 'HI_ALM', 75), W('CRITICAL', 'HI_HI_ALM', FGT_SIS.quenchEmergency)], () => med3(tq[0].pv, tq[1].pv, tq[2].pv), 1, 0.5);
  const xvQem = kit.dc('XV-46103', 'Quench emergency water (FC)', U.S, 'VALVE', VALVE_CFG, 0);
  const aPh = kit.ai('AI-46110', 'Scrubber liquor pH (AT-46110A/B)', U.S, 'pH', 0, 14, [W('WARNING', 'LO_ALM', 5.5), W('WARNING', 'HI_ALM', 8.5)], () => s.out.pH, 2, 20);
  const ph = kit.pid('AIC-46110', 'Scrubber pH → NaOH 25 % (FCV-46110)', U.S, 'pH', 0, 14, () => ok(aPh), [], { kp: 2, ti: 300, direct: false }, { sp: 7, out: 10, mode: 'AUTO' });
  const aOrp = kit.ai('AI-46111', 'Scrubber liquor redox (AT-46111)', U.S, 'mV', -300, 700, [W('WARNING', 'HI_ALM', 300)], () => s.out.orp, 0, 20);
  const orp = kit.pid('AIC-46111', 'Scrubber redox → NaHSO3 38 % (FCV-46111)', U.S, 'mV', -300, 700, () => ok(aOrp), [], { kp: 1, ti: 600, direct: true }, { sp: 150, out: 0, mode: 'AUTO' });
  const aK = kit.ai('AI-46112', 'Scrubber liquor conductivity (AT-46112)', U.S, 'mS/cm', 0, 200, [W('WARNING', 'HI_ALM', 120)], () => s.out.kappa, 1, 20);
  const cond = kit.pid('AIC-46112', 'Scrubber conductivity → blowdown to buffer tank (FCV-46112)', U.S, 'mS/cm', 0, 200, () => ok(aK), [], { kp: 3, ti: 600, direct: true }, { sp: 80, out: 0, mode: 'AUTO' });
  const aL = kit.ai('LT-46113', 'Scrubber sump level (LT-46113)', U.S, 'm', 0, c.scrubber.sump.levelMax, [W('WARNING', 'LO_ALM', 0.8), W('WARNING', 'HI_ALM', 2.0)], () => s.out.level, 2, 3);
  const level = kit.pid('LIC-46113', 'Scrubber sump level → softened water make-up (FCV-46113)', U.S, 'm', 0, c.scrubber.sump.levelMax, () => ok(aL), [], { kp: 4, ti: 600, direct: false }, { sp: c.scrubber.sump.levelNom, out: 20, mode: 'AUTO' });
  kit.ai('TI-46115', 'Scrubber liquor temperature (TT-46115)', U.S, 'degC', 0, 120, [W('WARNING', 'HI_ALM', 80)], () => s.out.tLiquor, 1, 10);
  kit.ai('PDI-46114', 'Scrubber differential pressure (PDT-46114)', U.S, 'mbar', 0, 30, [W('WARNING', 'HI_ALM', 15)], () => s.out.dpColumn / 100, 1, 2);
  kit.ai('TI-46116', 'Scrubber gas outlet temperature (TT-46116)', U.S, 'degC', 0, 150, [], () => s.out.tOut, 1, 3);
  kit.ai('FI-46117', 'NaOH consumption 100 % (OTS)', U.S, 'kg/h', 0, 200, [], () => s.out.naohKgH, 1, 10);

  // ── CEMS ──
  const cems: [string, string, string, number, number][] = [
    ['AI-46201', 'HCl', 'mg/Nm3', 50, c.limits.HCl], ['AI-46202', 'SOx', 'mg/Nm3', 200, c.limits.SOx], ['AI-46203', 'dust', 'mg/Nm3', 30, c.limits.dust],
    ['AI-46204', 'HF', 'mg/Nm3', 5, c.limits.HF], ['AI-46205', 'Hg', 'mg/Nm3', 0.1, 0.05], ['AI-46206', 'PCDD', 'ng/Nm3', 1, 0.1],
  ];
  for (const [tag, key, eu, hi, lim] of cems) {
    kit.ai(tag, `Stack ${key} (CEMS, dry 7% O2)`, U.CEMS, eu, 0, hi, [W('WARNING', 'HI_ALM', lim)], () => emission(fgt.at.stack, key as never, o2), key === 'Hg' || key === 'PCDD' ? 3 : 1, 30)
      .limits.gate = flowing;
  }
  kit.ai('TI-46209', 'Stack temperature (TT-46209)', U.CEMS, 'degC', 0, 200, [], () => fgt.at.stack.t, 1, 5);
  kit.ai('FI-46210', 'Stack flow (wet, Nm3/h)', U.CEMS, 'Nm3/h', 0, 80000, [], () => (fgt.at.stack.n.reduce((a: number, x: number) => a + x, 0)) * 22.414 * 3600, 0, 5);

  // ── SIS ──
  let tQhh = 0, tBhh = 0;
  const votesQ = (): number => tq.filter((a) => a.pv > FGT_SIS.quenchTHH).length;
  const trip = (): string | null => {
    if (tQhh >= 10) return 'FGT: quench outlet > 95 °C (FRP, 2oo3)';
    if (tBhh >= 5) return 'FGT: EV cooler outlet TIAS-09008 > 260 °C (2oo3)';
    return null;
  };

  const run = (d: DiscreteDevice): boolean => d.position > 0.9 && !d.blockOn;
  const write = (dt: number): void => {
    // EV cooler: één TICA-signaal naar de vier TCV's (FO: zonder signaal volledig open)
    for (let k = 0; k < L; k++) qw.inputs.tcv[k] = tic.out / 100;
    g.inputs.discharge = run(m09001);
    g.inputs.emergency = 0;
    // T-09002: industriewater aan/uit op niveau (XV-09001 in AUTO), SHH sluit
    if (lvl.pv < QW_SP.levelOpen && xv09001.target === 'AUTO' && xv09001.sp === 0) xv09001.setSp(1);
    else if ((lvl.pv > QW_SP.levelClose || lvl.pv > QW_SP.levelSHH) && xv09001.target === 'AUTO' && xv09001.sp === 1) xv09001.setSp(0);
    qw.inputs.makeup = xv09001.position > 0.5;
    qw.inputs.pumps = [run(qwPumps[0]), run(qwPumps[1])];
    qw.inputs.spill = header.out / 100;
    // persdruk SLL: reservepomp starten (na 5 s)
    headerLowT = qwPumps.some(run) && pt14.pv < QW_SP.headerSLL ? headerLowT + dt : 0;
    if (headerLowT > 5) { const sb = qwPumps.find((p) => !run(p) && p.sp === 0); if (sb) sb.setSp(1); headerLowT = 0; }
    // reagentia (doseerschroef volgt de uitgang)
    lime.pre(dt, lineSteps);
    res.inputs.recircSpeed = Math.min(1, ARE.factor * lime.screwSpeed());
    bic.set((bic.p.out / 100) * 1200); carbon.set((carbon.p.out / 100) * 20);
    r.inputs.lime = fgt.lime.out.delivered;
    r.inputs.bicarb = (bic.p.out / 100) * 1200 / 3600;
    r.inputs.carbon = (carbon.p.out / 100) * 20 / 3600;
    r.inputs.airLime = 0.12; r.inputs.airBicarb = 0.15;
    // filter
    // filter: de trechters lossen alleen als V-10003 (en dus de BHF-transporteurs) draait
    // filter: compartimentstand → kleppen (CAS); de reiniging sluit de uitlaatklep tijdens het offline reinigen
    for (let k = 0; k < N; k++) {
      if (xvIn[k].target === 'CAS') xvIn[k].casSp = compMode[k] === 'ISO' ? 0 : 1;
      if (xvOut[k].target === 'CAS') xvOut[k].casSp = oos(k) || cleaning.closing(k) ? 0 : 1;
      b.inputs.inlet[k] = xvIn[k].position > 0.5;
      b.inputs.outlet[k] = xvOut[k].position > 0.5;
      b.inputs.discharge[k] = run(screws[k]) && gates[k].position > 0.5 && run(k < 3 ? m11007 : m11008) && run(m11009) && run(m10003);
      if (b.out.tShell[k] < 130) ehOn[k] = true; else if (b.out.tShell[k] > 150) ehOn[k] = false;
      b.inputs.preheat[k] = ehOn[k];
    }
    for (let gI = 0; gI < 2; gI++) airTank[gI] += ((airLoss ? 0 : AIR.pcv) - airTank[gI]) * Math.min(1, dt / AIR.tau);
    hgf.stepDt(dt);
    ash.stepDt(dt);
    cleaning.stepDt(dt);
    // reststoffen
    lslT = res.out.lsLow ? 0 : lslT + dt;
    lslOnT = res.out.lsLow ? lslOnT + dt : 0;
    batchT += dt;
    if (transferBatch && (res.out.lsLow || batchT >= TRANSFER.duration)) transferBatch = false;
    else if (!transferBatch && lslT >= TRANSFER.delay && batchT >= TRANSFER.interval) { transferBatch = true; batchT = 0; }
    if (lineSteps) { recircLine.step(dt); transferLine.step(dt); }
    else for (const [l, d] of [[recircLine, m10002], [transferLine, m10001]] as const) if (d.target === 'CAS') d.casSp = l.cfg.hold?.() ? 0 : 1; // inloop zonder AI's
    if (loading.state === 'LOADING' && res.out.truckFull) { for (const d of [m10006, m10007, xv10001, m10008]) d.casCommand(0); loading.state = 'TRUCK FULL'; }
    Object.assign(res.inputs, {
      inlet: run(m10003), recircFeed: run(m10002), recircBlower: run(m10005), transferFeed: run(m10001), transferBlower: run(m10004),
      loading: run(m10006) && run(m10007) && xv10001.position > 0.9 && run(m10008),
    });
    // quench / scrubber
    const nq = quenchPumps.filter(run).length, ns = scrubberPumps.filter(run).length;
    s.inputs.quenchFlow = nq > 0 ? 16 : 0;
    s.inputs.scrubberFlow = ns > 0 ? 56 : 0;
    // noodwater: handmatig, bij hoge quenchtemperatuur, of meteen als er geen quenchpomp meer loopt terwijl er heet gas komt
    const noPump = nq === 0 && fgt.at.baghouse.t > 100 && flowing();
    s.inputs.emergency = xvQem.position > 0.5 || noPump || s.out.tQuenchOut > FGT_SIS.quenchEmergency ? 1 : 0;
    s.inputs.naoh = ph.out / 100; s.inputs.bisulfite = orp.out / 100; s.inputs.blowdown = cond.out / 100; s.inputs.makeup = level.out / 100;
    tQhh = votesQ() >= 2 ? tQhh + dt : 0;
    tBhh = ts.filter((a) => a.pv > FGT_SIS.evTHH).length >= 2 ? tBhh + dt : 0;
  };

  /** eenvoudige PI voor de inloop van de begintoestand (zonder plant-tick) */
  const pi = (p: Pid, pv: number, dt: number, kp: number, ti: number, direct: boolean, ff = 0): void => {
    const e = (direct ? pv - p.sp : p.sp - pv) / p.span * 100;
    p.ix = Math.min(100, Math.max(0, p.ix + (kp * e * dt) / ti));
    p.out = Math.min(100, Math.max(0, kp * e + p.ix + ff));
  };

  return {
    recircLine, transferLine, loading, tic, limeFic: lime.fic, lime, bicFic: bic.p, soxAic, carbonFic: carbon.p, ph, orp, cond, level, header, qwPumps, cleaning, ash, hgf, oos, releaseBlock,
    isolated: (k: number) => xvOut[k].position < 0.05 && xvIn[k].position < 0.05 && gates[k].position < 0.05 && screws[k].position < 0.05,
    hgfStart: () => hgf.start(),
    initiateClean: () => cleaning.initiate(), compMode, setCompMode, airTank, quenchPumps, scrubberPumps,
    setAirLoss: (v: boolean) => { airLoss = v; },
    trip,
    pre: (dt: number) => write(dt),
    initHot(gas) {
      g.init(195, 190);
      b.init(185, { ash: 0.25, Na2CO3: 0.05, NaCl: 0.1, Na2SO4: 0.1, CaOH2: 0.01 });
      s.init(64, { Na: 1.2, Cl: 1.0, S6: 0.08, S4: 0.004, F: 0.02 });
      qw.M = c.quenchWater.tankArea * c.quenchWater.tankHeight * 0.55 * 1000;
      qw.T = 45;
      // feedforward vertrekpunt: waterbehoefte → TCV-opening bij ~7 barg persdruk en 4 barg luchtdruk
      const inl = fgtInletOf(fgt, gas);
      const per = quenchWater(inl, 195, 30, 0.3) / L;
      tic.out = tic.ix = Math.min(100, (100 * per) / (c.quenchWater.kvLance * Math.sqrt(QW_SP.header - c.quenchWater.airNom)));
      header.out = header.ix = 40;
      res.init(0.75, RESIDUE_COMP, 45000, 130);
      recircLine.setRunning(); transferLine.setRunning(); loading.stop();
      filterInService(); ash.setRunning(); hgf.setRunning(); cleaning.setWaiting(1200);
      lime.initHot();
      // zonder plant-tick bewegen de apparaten niet: CAS-setpunt direct doorzetten
      const sync = (): void => { for (const d of [m10003, m10001, m10002, m10004, m10005, ...xvIn, ...xvOut, ...screws, m11007, m11008, m11009, ...lime.devices]) if (d.target === 'CAS') { d.sp = d.casSp; d.position = d.sp; } };
      lslT = 0; transferBatch = false; batchT = 0;
      lineSteps = false;
      for (let k = 0; k < 900; k++) {
        const dt = 2;
        sync();
        fgt.stepGas(dt, gas);
        pi(tic, g.out.tOut, dt, 0.3, 40, true);
        pi(header, qw.out.header, dt, 1.5, 15, true);
        pi(soxAic, emission(fgt.at.baghouse, 'SOx', o2), dt, 0.5, 240, true);
        bic.p.sp = (soxAic.out / 100) * 1200; bic.p.out = bic.p.ix = (100 * bic.p.sp) / 1200;
        pi(ph, s.out.pH, dt, 2, 300, false);
        pi(orp, s.out.orp, dt, 1, 600, true);
        pi(cond, s.out.kappa, dt, 3, 600, true);
        pi(level, s.out.level, dt, 4, 600, false);
        write(dt);
      }
      tic.ix = tic.out - ticFf();
      lineSteps = true;
      tQhh = 0; tBhh = 0;
    },
    initCold(tAmb: number) {
      g.init(tAmb, tAmb);
      b.init(tAmb);
      s.init(tAmb, {});
      qw.M = c.quenchWater.tankArea * c.quenchWater.tankHeight * 0.55 * 1000;
      qw.T = tAmb;
      tic.out = tic.ix = 0;
      header.out = header.ix = 60;
      soxAic.out = soxAic.ix = 0;
      bic.p.sp = 0; bic.p.out = bic.p.ix = 0;
      for (const p of [ph, orp, cond]) { p.out = p.ix = 0; }
      res.init(0.2, RESIDUE_COMP, 30000, tAmb);
      recircLine.setStopped(); transferLine.setStopped(); loading.stop();
      filterInService(); ash.setStopped(); hgf.setStopped(); cleaning.start = false;
      lime.initCold();
      write(1);
    },
    units: {
      gct: ['TIA-09001', 'TIA-09002', 'TIA-09003', 'TIA-09004', 'TT-09006', 'TICA-09006', 'TIA-09005A', 'TIA-09005B', 'TIA-09005C', 'TIAS-09008', 'PIA-09013',
        'FICA-09005', 'FICA-09006', 'FICA-09007', 'FICA-09008', 'PIA-09009', 'PIA-09010', 'PIA-09011', 'PIA-09012', 'FIA-09001', 'FIA-09002', 'FIA-09003', 'FIA-09004',
        'PI-09005', 'PI-09006', 'PI-09007', 'PI-09008', 'PIA-09004', 'PI-09003', 'LAH-09002', 'M-09001', 'SAL-09001', 'DI-09015', 'LI-09016', 'TDI-09017'],
      qw: ['LIAS-09001', 'XV-09001', 'TI-12006', 'P-09001-A', 'P-09001-B', 'PI-12001A', 'PI-12001B', 'PT-09014', 'PICAS-09014'],
      residue: ['M-10003', 'SALL-10001', 'PIA-10003', 'LSH-10001', 'LSL-10002', 'TS-10001', 'TI-10001', 'M-10004', 'M-10001', 'PIAS-10001', 'SAL-10003', 'FI-10001', 'M-10005', 'M-10002', 'PIAS-10002', 'SAL-10004', 'FI-10002'],
      silo: ['LI-10004', 'LSH-10003', 'WT-10001', 'PI-10001', 'MO-10001', 'M-10006', 'M-10007', 'XV-10001', 'M-10008', 'LSH-10008', 'WI-10002'],
      reactor: ['FIC-46031', 'FI-46031', 'FIC-46033', 'FI-46033', 'AI-46032', 'AIC-46032', 'TI-46034', 'AI-46035', 'AI-46036'],
      bhf: ['PT-11008', 'PDIS-11007', 'PIAS-11009', 'TI-46042', 'AIA-46043', 'VI-11001', ...BHF_TAGS.outlet, ...BHF_TAGS.inlet,
        ...Array.from({ length: N }, (_, k) => [`PDI-${pdiNo(k)}`, `TS-${pdiNo(k)}`, `EH-${pdiNo(k)}`, `YS-${11001 + k}`]).flat(), 'PI-11001', 'PAL-11009', 'YS-11011', 'YS-11012'],
      ash: [...screws.map((d) => d.tag), 'M-11007', 'M-11008', 'M-11009', ...BHF_TAGS.screwSal, 'SAL-11004', 'SAL-11009', 'SAL-11005', ...BHF_TAGS.gate, ...Array.from({ length: N }, (_, k) => `LIAS-${pdiNo(k)}`)],
      scrubber: ['P-46101A', 'P-46101B', 'P-46102A', 'P-46102B', 'TT-46100A', 'TT-46100B', 'TT-46100C', 'TIAS-46100', 'XV-46103', 'AI-46110', 'AIC-46110', 'AI-46111', 'AIC-46111', 'AI-46112', 'AIC-46112', 'LT-46113', 'LIC-46113', 'TI-46115', 'PDI-46114', 'TI-46116', 'FI-46117'],
      cems: [...cems.map((x) => x[0]), 'TI-46209', 'FI-46210'],
    },
  };
}

function fgtInletOf(fgt: FgtTrain, gas: { n: ArrayLike<number>; t: number; p?: number }): FlueStream {
  // zelfde aanvulling als FgtTrain.stepGas, zonder te stappen
  const n = Float64Array.from(gas.n);
  return { n, t: gas.t, p: gas.p ?? 1.0, tr: { SO3: 0, HBr: 0, Hg0: 0, Hg2: 0, PCDD: 0 }, s: { ...fgt.at.inlet.s }, liq: 0 };
}
