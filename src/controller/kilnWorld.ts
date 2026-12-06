/**
 * Koppeling procesmodel ↔ DCS voor de Struga rotary kiln (laag 1 ↔ laag 2), volgens P&ID B14.10980-ENG-PRO-PD-0001/0002.
 *
 * Alleen DCS-/SPLC-bubbels (cirkel in vierkant, al dan niet met ruit) worden modules; lokale instrumenten (cirkel) niet.
 * Discrete eindschakelaars (ZSO/ZC/ZSH/ZSL/ZSB/ZSA) zijn DCS-ingangen zonder eigen module: ze verschijnen als
 * terugmelding op het display en sturen de equipment modules.
 *
 * Regelingen kiln (P&ID 0002, interpretatie van de signaallijnen):
 *   TICS-04002 (uitlaat kiln, PID 0004) split range zoals TO-101: 50–100 % → brandstofvraag B-02001 (FIC-05001),
 *                                       0–50 % → extra primaire lucht ("kiln-temperatuur via verbrandingslucht", PD)
 *   AIC-08004  (O2 ketel-uitlaat AIAS-08004, PID 0008) → extra lucht bij laag O2 (hoge keuze met TICS-04002)
 *   FY-02001   lucht-SP = max(min. lucht, λ·stoich. lucht afval (20-min gem.) + gas × AFR × (1+marge) + max(extra lucht TIC, AIC))
 *   FICAS-02001 (FT-02001) split: 0–30 % → TCV-02001 (FO) knijpt bij minimumtoerental, 30–100 % → SIC-02002 (VSD M-02001)
 *   PIC-02006  kilndruk → ID-fan (PID 0014, rand van het model)
 *   PICS-02001 2oo3 kilndruk SH → BMS-trip + voeding stop ; PICAS-02004 / PIAS-02003 SLL → BMS-trip (luchtdruk kiln-inlaat)
 *
 * Voeding (P&ID 0001): EM-01005 voedingscyclus (kleppen-luchtsluis → luik → pusher, ≈ 20 cycli/h), EM-01001 vatenlader,
 * EM-01003/EM-01004 bakkenkippers. Vergrendelingen uit PD §2.1 als DC-condities.
 *
 * VOORLOPIGE TAGS (P&ID's 0003/0004/0005 ontbreken; actuatoren hebben op de P&ID enkel eindschakelaars):
 *   brander/brandstoftrein 05xxx, TICS-04002-ingangen TI-04002A/B, ontslakker 04xxx, AIC-08004, actuatoren
 *   XV-01001 (bovenste kleppen), XV-01005 (onderste kleppen), XY-01009 (pusher), XV-01011 (kiln-luik), XV-01013 (schuifdeur),
 *   XY-01015 (vatenram), XV-01023/XV-01032 (trechterkleppen), XY-01025/XY-01034 (klemmen), SIC-01001, SIC-02003,
 *   M-02003/M-02004 (kilnaandrijving), EM-xxxxx.
 *
 * De rest van de installatie (SCC, secundaire lucht, FGR, ontslakker, lansen) draait op de tijdelijke basisregeling
  * (model/process/plant/basicControl.ts) tot de P&ID's daarvan beschikbaar zijn.
 */
import { Plant } from '../model/control/plant';
import { AnalogInput } from '../model/control/ai';
import { Pid } from '../model/control/pid';
import { DiscreteDevice, type DiscreteCfg } from '../model/control/discrete';
import { EquipmentModule, type EmStep } from '../model/control/em';
import type { LimitSpec } from '../model/control/limits';
import type { AlarmDef } from '../model/control/types';
import { BurnerSequence, DEFAULT_SEQ_CFG, type BurnerIo, type BurnerSeqCfg } from '../model/control/burnerSequence';
import type { GasValve } from '../model/process/burner/gasValve';
import { RotaryKilnPlant } from '../model/process/plant/plant';
import { BasicControl } from '../model/process/plant/basicControl';
import { BurnerSkid } from '../model/process/burner/burnerSkid';
import { StrugaFeed, type Cylinder } from '../model/process/feed/feed';
import { DESIGN } from '../model/process/plant/design';

export const AFR = 9.6; // Nm³ lucht / Nm³ aardgas
export const AIR_MARGIN = 0.2;
/** λ voor de afvalvoeding in de luchtvraag FY-02001 (feed-forward) */
export const LAMBDA_WASTE = 1.3;
export const NG_MAX = 650; // Nm³/h bij TICS 100 % (6 MW)
export const NG_MIN = 40;
export const AIR_EXTRA_MAX = 18000; // Nm³/h extra primaire lucht bij TICS 0 %
export const AIR_MIN = 4000; // Nm³/h minimale primaire lucht in bedrijf
/** FICAS-02001 split: onder deze uitgang knijpt TCV-02001, erboven regelt het toerental */
export const FIC_SPLIT = 30;
export const FAN_MIN = 0.2;

export const KILN_SEQ_CFG: BurnerSeqCfg = {
  ...DEFAULT_SEQ_CFG,
  purgeFlow: 9000, lightOffFlow: 3000, coolFlow: 6000, lowFirePos: 60,
  purgeVolume: DESIGN.volumes.kiln + DESIGN.volumes.dc + DESIGN.volumes.scc, purgeMinTime: 60,
  fsll: 2000, pFuelLL: 700, pFuelHH: 1800, pIaL: 4, tStackHH: 1400, flameOn: 20, ffrt: 3,
  heat: { t1: 400, t2: 700, sp: 1000, rate: 60 }, wastePermissive: 850, coolEnd: 250,
};

export interface KilnWorld {
  plant: Plant;
  k: RotaryKilnPlant;
  bc: BasicControl;
  bs: BurnerSkid;
  feed: StrugaFeed;
  seq: BurnerSequence;
  io: BurnerIo;
  /** noodstoppen: hs100 = BMS-display (compatibel met TO), s = S1/S2/S3-02001 (links, rechts, controlekamer) */
  esd: { hs100: boolean; s: [boolean, boolean, boolean] };
  /** automatische voedingscyclus EM-01005 */
  feedAuto: { on: boolean; perHour: number; timer: number; batchKg: number };
  /** waarom de afvalvoeding nu niet vrijgegeven is (null = vrij) – voor meldingen op het HMI; hardOnly: alleen noodstop/BMS */
  feedBlockReason(hardOnly?: boolean): string | null;
  notes: Record<string, number | boolean>;
}

const VALVE_CFG: DiscreteCfg = {
  spNames: ['CLOSE', 'OPEN'], pvNames: ['CLOSED', 'OPEN'],
  states: { off: 'Closed', on: 'Open', turningOn: 'Opening', turningOff: 'Closing' },
  transitTime: 2, timeLimit: 10, abnormal: 1, failWord: ['Close Confirm Lost', 'Open Confirm Lost'],
};
const VENT_CFG: DiscreteCfg = { ...VALVE_CFG, abnormal: 0 };
const MOTOR_CFG: DiscreteCfg = {
  spNames: ['STOP', 'START'], pvNames: ['STOPPED', 'RUNNING'],
  states: { off: 'Stopped', on: 'Running', turningOn: 'Starting', turningOff: 'Stopping' },
  transitTime: 3, timeLimit: 30, abnormal: 0, failWord: ['Stop Confirm Lost', 'Run Confirm Lost'],
};
const IGN_CFG: DiscreteCfg = {
  spNames: ['OFF', 'ON'], pvNames: ['OFF', 'ON'],
  states: { off: 'Off', on: 'On', turningOn: 'On', turningOff: 'Off' },
  transitTime: 0.2, timeLimit: 5, abnormal: 1, failWord: ['Off Confirm Lost', 'On Confirm Lost'],
};
const CYL_CFG: DiscreteCfg = { ...VALVE_CFG, transitTime: 5, timeLimit: 20, abnormal: 1 };
const RAM_CFG: DiscreteCfg = {
  spNames: ['RETRACT', 'FORWARD'], pvNames: ['RETRACTED', 'FORWARD'],
  states: { off: 'Retracted', on: 'Forward', turningOn: 'Moving fwd', turningOff: 'Retracting' },
  transitTime: 18, timeLimit: 60, abnormal: 0, failWord: ['Retract Confirm Lost', 'Forward Confirm Lost'],
};
const LIFT_CFG: DiscreteCfg = {
  spNames: ['DOWN', 'UP'], pvNames: ['DOWN', 'UP'],
  states: { off: 'Down', on: 'Up', turningOn: 'Lifting', turningOff: 'Lowering' },
  transitTime: 25, timeLimit: 45, abnormal: 0, failWord: ['Down Confirm Lost', 'Up Confirm Lost'],
};
const CLAMP_CFG: DiscreteCfg = {
  spNames: ['RELEASE', 'CLAMP'], pvNames: ['RELEASED', 'CLAMPED'],
  states: { off: 'Released', on: 'Clamped', turningOn: 'Clamping', turningOff: 'Releasing' },
  transitTime: 3, timeLimit: 10, abnormal: 0, failWord: ['Release Confirm Lost', 'Clamp Confirm Lost'],
};

const med3 = (a: number, b: number, c: number): number => [a, b, c].sort((x, y) => x - y)[1];

export function buildKilnWorld(state: 'cold' | 'hot' = 'cold'): KilnWorld {
  const plant = new Plant('Struga Rotary Kiln', 7, 'RK_AREA', 'CTLR-RK1');
  plant.addNode({ name: 'CTLR-RK1', type: 'Controller', primaryOk: true, secondaryOk: true });
  plant.addNode({ name: 'SPLC-RK1', type: 'Controller', primaryOk: true, secondaryOk: true });
  const ctx = plant.ctx;
  const k = new RotaryKilnPlant();
  const bc = new BasicControl(k);
  bc.on.kbu = false;
  bc.on.ram = false;
  bc.on.sbu = true;
  bc.lanceSp.LHS = 0;
  const bs = new BurnerSkid(undefined, () => k.fuels.get(DESIGN.burners.fuelId));
  const feed = new StrugaFeed();
  feed.bulk = (id) => (k.fuels.has(id) ? k.fuels.get(id).density : 400);
  feed.blend = { ...DESIGN.ram.blend };
  k.ext.feed = feed;
  k.ext.burner = bs;
  const esd = { hs100: false, s: [false, false, false] as [boolean, boolean, boolean] };
  const feedAuto = { on: false, perHour: 20, timer: 0, batchKg: 150 };
  const U = {
    CHUTE: 'C-01005', APRON: 'C-01002', DRUM: 'C-01001', BIN1: 'C-01003', BIN2: 'C-01004', HYD: 'P-01001',
    KILN: 'H-02001', PAF: 'F-02001', SEAL: 'F-02002', FUEL: 'B-02001', DEASH: 'DEASHING',
  };

  // ── analoge ingangen ────────────────────────────────────────────────────────────────────────────────────────────────
  const ai = (tag: string, desc: string, unit: string, eu: string, lo: number, hi: number, specs: LimitSpec[], read: () => number, dec = 1, tau = 0.5): AnalogInput => {
    const a = new AnalogInput(ctx, tag, desc, unit, eu, lo, hi, read, specs, { tau, noise: 0, deadband: (hi - lo) * 0.01, decimals: dec });
    plant.addModule(a);
    plant.historian.register({ path: `${tag}/PV.CV`, module: tag, label: 'PV', eu, lo, hi, get: () => a.pv });
    return a;
  };
  const pv = (t: string): number => plant.ai(t).pv;
  const W = (p: 'WARNING' | 'CRITICAL' | 'ADVISORY', param: LimitSpec['param'], limit: number): LimitSpec => ({ param, limit, priority: p });

  // P&ID 0001 – voeding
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

  // P&ID 0002 – kiln
  const piA = ai('PI-02001A', 'Rotary kiln pressure A', U.KILN, 'mbarg', -10, 10, [], () => k.num('145PT-2204'), 2);
  const piB = ai('PI-02001B', 'Rotary kiln pressure B', U.KILN, 'mbarg', -10, 10, [], () => k.num('145PT-2205'), 2);
  const piC = ai('PI-02001C', 'Rotary kiln pressure C', U.KILN, 'mbarg', -10, 10, [], () => k.num('145PT-2206'), 2);
  const pics = ai('PICS-02001', 'Rotary kiln pressure 2oo3 (SH → burner / ID fan)', U.KILN, 'mbarg', -10, 10, [W('WARNING', 'HI_ALM', 0), W('CRITICAL', 'HI_HI_ALM', 2)], () => med3(piA.pv, piB.pv, piC.pv), 2, 0.2);
  const tiA = ai('TI-02001A', 'Rotary kiln temperature A', U.KILN, 'degC', 0, 1600, [], () => k.num('145TT-2201'), 0);
  const tiB = ai('TI-02001B', 'Rotary kiln temperature B', U.KILN, 'degC', 0, 1600, [], () => k.num('145TT-2202'), 0);
  const tiC = ai('TI-02001C', 'Rotary kiln temperature C', U.KILN, 'degC', 0, 1600, [], () => k.num('145TT-2203'), 0);
  const tia = ai('TIA-02001', 'Rotary kiln temperature (2oo3 median)', U.KILN, 'degC', 0, 1600, [W('ADVISORY', 'LO_ALM', 700), W('WARNING', 'HI_ALM', 1150), W('CRITICAL', 'HI_HI_ALM', 1250)], () => med3(tiA.pv, tiB.pv, tiC.pv), 0, 0.2);
  tia.limits.gate = () => seq.step >= 80 && !seq.tripped; // bewaking zodra de brander de kiln opwarmt
  // druk primaire lucht na TCV-02001: kilndruk + drukval over de spleet in het frontpaneel (deel van de totale klepweerstand)
  const pAfterTcv = (): number => {
    const dmp = k.tv2304;
    const ad = Math.max(1e-4, dmp.av), as = DESIGN.av.kcaSlot;
    const frac = (1 / (as * as)) / (1 / (ad * ad) + 1 / (as * as));
    return k.nKiln.mbarg + (k.nKca.mbarg - k.nKiln.mbarg) * Math.min(1, frac);
  };
  const airRunning = (): boolean => k.fKca.running && seq.step >= 40 && seq.step < 150;
  ai('PIAS-02003', 'Primary air pressure kiln inlet (SPLC)', U.PAF, 'mbarg', -10, 60, [W('WARNING', 'LO_ALM', -0.4), W('CRITICAL', 'LO_LO_ALM', -0.7)], () => pAfterTcv() - 0.05, 1)
    .limits.gate = airRunning;
  ai('PICAS-02004', 'Primary air pressure kiln inlet', U.PAF, 'mbarg', -10, 60, [W('WARNING', 'LO_ALM', -0.4), W('CRITICAL', 'LO_LO_ALM', -0.7)], () => pAfterTcv(), 1)
    .limits.gate = airRunning;
  ai('PIA-02005', 'Primary air pressure after TCV-02001', U.PAF, 'mbarg', -10, 60, [W('WARNING', 'LO_ALM', -0.2)], () => pAfterTcv() + 0.3, 1)
    .limits.gate = airRunning;
  const fanTemp = (f: { load: number; running: boolean }, base: number): number => base + (f.running ? 25 + 0.45 * f.load : 0);
  ai('VIA-02002', 'F-02001 fan vibration (VT-02002)', U.PAF, 'mm/s', 0, 20, [W('WARNING', 'HI_ALM', 7.1)], () => (k.fKca.running ? 1.8 + 0.8 * k.fKca.speed : 0.1), 1, 2);
  ai('TIAS-02003', 'M-02001 motor winding temperature', U.PAF, 'degC', 0, 200, [W('WARNING', 'HI_ALM', 130), W('CRITICAL', 'HI_HI_ALM', 145)], () => fanTemp(k.fKca, 30), 0, 120);
  ai('PIA-02002', 'Sealing air pressure F-02002', U.SEAL, 'mbarg', 0, 50, [W('WARNING', 'LO_ALM', 5)], () => (k.fSeal.to as unknown as { mbarg: number }).mbarg, 1)
    .limits.gate = () => k.drive.rpm > 0.05;
  ai('VIA-02001', 'F-02002 blower vibration (VT-02001)', U.SEAL, 'mm/s', 0, 20, [W('WARNING', 'HI_ALM', 7.1)], () => (k.fSeal.running ? 1.5 : 0.1), 1, 2);
  ai('TIAS-02002', 'M-02002 motor winding temperature', U.SEAL, 'degC', 0, 200, [W('WARNING', 'HI_ALM', 130), W('CRITICAL', 'HI_HI_ALM', 145)], () => fanTemp(k.fSeal, 30), 0, 120);
  ai('SAL-02001', 'Rotary kiln rotation (SS-02001)', U.KILN, 'rpm', 0, 1.5, [W('WARNING', 'LO_ALM', 0.05)], () => (k.read('145SS-2210') ? k.drive.rpm : k.drive.rpm > 0.02 ? 0 : 0), 2, 3)
    .limits.gate = () => plant.dc('M-02003').sp === 1 || plant.dc('M-02004').sp === 1;
  ai('GA-02001', 'Rotary kiln misalignment (GS-02001)', U.KILN, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (k.read('145GS-2208') || k.read('145GS-2209') ? 1 : 0), 0, 0.1);
  ai('AIAS-08004', 'O2 boiler outlet (PID 0008, wet)', U.KILN, 'vol%', 0, 25, [W('WARNING', 'LO_ALM', 4), W('CRITICAL', 'LO_LO_ALM', 2)], () => k.num('145QT-2321'), 1)
    .limits.gate = () => seq.released;
  // PID 0004 – kiln-uitlaat / ontslakkingskamer (referentie, voorlopige tags)
  const to2A = ai('TI-04002A', 'Rotary kiln outlet temperature A (PID 0004)', U.DEASH, 'degC', 0, 1600, [], () => k.num('145TT-2301'), 0);
  const to2B = ai('TI-04002B', 'Rotary kiln outlet temperature B (PID 0004)', U.DEASH, 'degC', 0, 1600, [], () => k.num('145TT-2302'), 0);
  ai('TI-04001', 'Deashing chamber temperature (PID 0004)', U.DEASH, 'degC', 0, 1600, [W('WARNING', 'HI_ALM', 1250)], () => k.num('145TT-2305'), 0);
  ai('PI-04001', 'Deashing chamber pressure (PID 0004)', U.DEASH, 'mbarg', -10, 10, [], () => k.num('145PT-2346'), 2);
  ai('LI-04001', 'Wet ash extractor water level (PID 0004)', U.DEASH, '%', 0, 100, [W('WARNING', 'LO_ALM', 30)], () => k.num('145LT-2343'), 0);
  ai('TI-04003', 'SCC outlet temperature (PID 0004)', U.DEASH, 'degC', 0, 1600, [W('ADVISORY', 'LO_ALM', 1050)], () => k.num('145TT-2322'), 0)
    .limits.gate = () => seq.atTemperature;
  // B-02001 brandstoftrein (PID 0005 – voorlopige tags, TO-101)
  const bm = bs.meas;
  const bai = (tag: string, desc: string, eu: string, lo: number, hi: number, specs: LimitSpec[], dec = 0): AnalogInput => ai(tag, desc, U.FUEL, eu, lo, hi, specs, () => bm[tag].value, dec);
  bai('FT-05001', 'Fuel gas flow to B-02001', 'Nm3/h', 0, 800, [W('WARNING', 'HI_ALM', 700)]);
  bai('PT-05001', 'Fuel gas pressure upstream SSOV', 'mbarg', 0, 3000, [W('WARNING', 'LO_ALM', 1000), W('CRITICAL', 'LO_LO_ALM', 700), W('WARNING', 'HI_ALM', 1600)]);
  bai('PT-05002', 'Fuel gas pressure to burner', 'mbarg', 0, 2000, [W('WARNING', 'HI_ALM', 1400), W('CRITICAL', 'HI_HI_ALM', 1800)]);
  bai('PT-05003', 'Instrument air pressure', 'barg', 0, 10, [W('WARNING', 'LO_ALM', 5), W('CRITICAL', 'LO_LO_ALM', 4)], 2);
  bai('PT-05004', 'Pressure between XV-05001A/B (VPS)', 'mbarg', 0, 3000, []);
  const beA = bai('BE-05011A', 'Flame scanner A B-02001', '%', 0, 100, [W('WARNING', 'LO_ALM', 20)]);
  const beB = bai('BE-05011B', 'Flame scanner B B-02001', '%', 0, 100, [W('WARNING', 'LO_ALM', 20)]);
  beA.limits.gate = beB.limits.gate = () => seq.step >= 65 && seq.step < 120 && !seq.tripped;

  // ── sequentie / BMS (SEQ-02001, overgenomen van TO-101 SEQ-101) ───────────────────────────────────────────────────────
  const io: BurnerIo = {
    flameA: 0, flameB: 0, airFlow: 0, blowerRunning: false, pFuelUp: 0, pFuelDown: 0, pVps: 0, pIa: 6, tChamber: 25, tChamberHH: false,
    tStack: 25, fvLowFire: false, fuelValvesClosed: true, ventsOpen: true, wasteClosed: true, pChamberHH: false, eStop: false, loopNotCas: null,
    out: { blower: false, xv101a: false, xv101b: false, xv101c: true, xv102a: false, xv102b: false, xv102c: true, igniter: false, airForce: 0, fvForce: 0, ticSp: null, wasteRelease: false, wasteClose: true },
  };
  const seq = new BurnerSequence(ctx, 'SEQ-02001', 'B-02001 kiln burner sequence / BMS', U.FUEL, io, KILN_SEQ_CFG);

  // ── discrete devices ─────────────────────────────────────────────────────────────────────────────────────────────────
  const dc = (tag: string, desc: string, unit: string, kind: 'VALVE' | 'MOTOR', c: DiscreteCfg, init: 0 | 1, lockText?: string): DiscreteDevice => {
    const d = plant.addModule(new DiscreteDevice(ctx, tag, desc, unit, kind, c, init));
    if (lockText) { d.target = 'CAS'; d.lockText = () => lockText; }
    return d;
  };
  const cond = (d: DiscreteDevice, id: string, text: string, blocking: () => boolean): void => { d.conditions.push({ id, text, blocking, bypassed: false }); };
  // brander
  const bmsValves: [DiscreteDevice, GasValve, keyof BurnerIo['out']][] = [
    [dc('XV-05001A', 'Main fuel SSOV 1 B-02001', U.FUEL, 'VALVE', VALVE_CFG, 0, 'Operated by SEQ-02001 (BMS)'), bs.ngXvA, 'xv101a'],
    [dc('XV-05001B', 'Main fuel SSOV 2 B-02001', U.FUEL, 'VALVE', VALVE_CFG, 0, 'Operated by SEQ-02001 (BMS)'), bs.ngXvB, 'xv101b'],
    [dc('XV-05001C', 'Main fuel vent B-02001', U.FUEL, 'VALVE', VENT_CFG, 1, 'Operated by SEQ-02001 (BMS)'), bs.ngVent, 'xv101c'],
    [dc('XV-05002A', 'Pilot gas SSOV 1 B-02001', U.FUEL, 'VALVE', VALVE_CFG, 0, 'Operated by SEQ-02001 (BMS)'), bs.pilotXv, 'xv102a'],
    [dc('XV-05002B', 'Pilot gas SSOV 2 B-02001', U.FUEL, 'VALVE', VALVE_CFG, 0, 'Operated by SEQ-02001 (BMS)'), bs.pilotXvB, 'xv102b'],
    [dc('XV-05002C', 'Pilot gas vent B-02001', U.FUEL, 'VALVE', VENT_CFG, 1, 'Operated by SEQ-02001 (BMS)'), bs.pilotVent, 'xv102c'],
  ];
  const hei = dc('XMR-05011', 'High energy igniter B-02001', U.FUEL, 'VALVE', IGN_CFG, 0, 'Operated by SEQ-02001 (BMS)');
  // kiln en ventilatoren
  const eStopAny = (): boolean => esd.hs100 || esd.s.some(Boolean);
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
  cond(hatch, 'PERM', 'Feeding permissive: kiln at temperature (SEQ-02001 RUN, TIA-02001 ≥ 850 °C)', () => hatch.sp === 0 && !io.out.wasteRelease);
  cond(hatch, 'PHH', 'Kiln pressure high (PICS-02001)', () => hatch.sp === 0 && io.pChamberHH);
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

  // ── regelingen ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const aiPv = (a: AnalogInput) => () => ({ pv: a.pv, status: a.status });
  const tic04 = (): { pv: number; status: 'GOOD' | 'BAD' } => {
    const g = [to2A, to2B].filter((a) => a.status === 'GOOD');
    if (!g.length) return { pv: to2A.pv, status: 'BAD' };
    return { pv: g.reduce((s, a) => s + a.pv, 0) / g.length, status: 'GOOD' };
  };
  const pidSpecs = (lo: [number, number] | null): LimitSpec[] => (lo ? [W('WARNING', 'LO_ALM', lo[0]), W('CRITICAL', 'LO_LO_ALM', lo[1])] : []);
  const tic = plant.addModule(new Pid(ctx, 'TICS-04002', 'Rotary kiln outlet temperature (PID 0004)', U.KILN, 'degC', 0, 1600, tic04, [W('WARNING', 'HI_ALM', 1200), W('CRITICAL', 'HI_HI_ALM', 1300)], { kp: 1.5, ti: 600, direct: false }, { sp: 1000, out: 50, mode: 'AUTO' }));
  const aic = plant.addModule(new Pid(ctx, 'AIC-08004', 'O2 boiler outlet – primary air trim', U.KILN, 'vol%', 0, 25, aiPv(plant.ai('AIAS-08004')), [], { kp: 1, ti: 90, direct: false }, { sp: 4, out: 0, mode: 'AUTO' }));
  const fic05 = plant.addModule(new Pid(ctx, 'FIC-05001', 'B-02001 fuel flow control', U.FUEL, 'Nm3/h', 0, 800, aiPv(plant.ai('FT-05001')), [], { kp: 0.5, ti: 5, direct: false }, { sp: 0, out: 0, mode: 'CAS' }));
  // FT-02001 → FICAS-02001 (PV rechtstreeks uit de transmitter; de FT zelf is een veldinstrument)
  const ficas = plant.addModule(new Pid(ctx, 'FICAS-02001', 'Primary combustion air flow F-02001', U.PAF, 'Nm3/h', 0, 25000, () => ({ pv: k.num('145FT-2214'), status: 'GOOD' }), pidSpecs([2500, KILN_SEQ_CFG.fsll]), { kp: 0.4, ti: 6, direct: false }, { sp: 0, out: 0, mode: 'CAS' }));
  ficas.limits.gate = () => seq.step >= 40 && seq.step < 150;
  const sic02 = plant.addModule(new Pid(ctx, 'SIC-02002', 'F-02001 fan speed (VSD, ST-02002)', U.PAF, '%', 0, 100, () => ({ pv: 100 * k.fKca.speed, status: 'GOOD' }), [], { kp: 0.6, ti: 2, direct: false }, { sp: 0, out: 0, mode: 'CAS' }));
  const sic01 = plant.addModule(new Pid(ctx, 'SIC-02001', 'F-02002 blower speed (VSD, ST-02001)', U.SEAL, '%', 0, 100, () => ({ pv: 100 * k.fSeal.speed, status: 'GOOD' }), [], { kp: 0.6, ti: 2, direct: false }, { sp: 100, out: 100, mode: 'MAN' }));
  const pic06 = plant.addModule(new Pid(ctx, 'PIC-02006', 'Rotary kiln pressure → ID fan (PID 0014)', U.KILN, 'mbarg', -10, 10, () => ({ pv: k.num('145PT-2204'), status: 'GOOD' }), [W('WARNING', 'HI_ALM', 0)], { kp: 1.6, ti: 15, direct: true }, { sp: -1, out: 45, mode: 'AUTO' }));
  const sicKiln = plant.addModule(new Pid(ctx, 'SIC-02003', 'Rotary kiln speed (drive M-02003/M-02004)', U.KILN, 'rpm', 0, DESIGN.kiln.rpmMax, () => ({ pv: k.drive.rpm, status: 'GOOD' }), [], { kp: 1, ti: 30, direct: false }, { sp: 0.4, out: 40, mode: 'MAN' }));
  const sicApron = plant.addModule(new Pid(ctx, 'SIC-01001', 'Apron feeder C-01002 speed (VSD M-01001)', U.APRON, '%', 0, 100, () => ({ pv: 100 * (f.apronRun ? f.apronSpeed : 0), status: 'GOOD' }), [], { kp: 1, ti: 5, direct: false }, { sp: 50, out: 50, mode: 'MAN' }));
  /** FY-02001: luchtvraag */
  const gasDemand = (): number => Math.max(NG_MIN, ((tic.out - 50) / 50) * NG_MAX);
  const extraAir = (): number => (Math.max(0, 50 - tic.out) / 50) * AIR_EXTRA_MAX;
  /** voedingsvoorwaartskoppeling: stoichiometrische lucht van het afval (20-min gemiddelde voeding × samenstelling) × λ */
  const wasteAir = (): number => {
    const tot = Object.values(f.blend).reduce((a, b) => a + b, 0) || 1;
    let st = 0;
    for (const [id, x] of Object.entries(f.blend)) if (k.fuels.has(id)) st += ((k.solidFeedAvg * x) / tot) * k.fuels.get(id).airStoichNm3;
    return LAMBDA_WASTE * st;
  };
  const airDemand = (): number => Math.max(AIR_MIN, wasteAir() + pv('FT-05001') * AFR * (1 + AIR_MARGIN) + Math.max(extraAir(), (aic.out / 100) * AIR_EXTRA_MAX));
  tic.casSpProvider = () => io.out.ticSp ?? tic.sp;
  tic.track = () => (seq.released ? null : 50);
  aic.track = () => (seq.atTemperature ? null : 0);
  fic05.casSpProvider = () => gasDemand();
  fic05.track = () => io.out.fvForce ?? (seq.released ? null : 0);
  ficas.casSpProvider = () => io.out.airForce ?? airDemand();
  ficas.track = () => (k.fKca.run ? null : 0);
  sic02.casSpProvider = () => (ficas.out <= FIC_SPLIT ? 100 * FAN_MIN : 100 * (FAN_MIN + ((ficas.out - FIC_SPLIT) / (100 - FIC_SPLIT)) * (1 - FAN_MIN)));
  sic02.track = () => (k.fKca.run ? null : 0);
  pic06.outLo = 10;
  /** TCV-02001 stand (FO): 0–30 % FICAS → 0–100 % open; daarboven volledig open */
  const tcvCmd = (): number => (mPaf.sp === 1 ? Math.min(100, (100 * ficas.out) / FIC_SPLIT) : 100);
  for (const p of [tic, aic, fic05, ficas, sic02, sic01, pic06, sicKiln, sicApron]) {
    for (const [lbl, g] of [['PV', () => p.pv], ['SP', () => p.sp], ['OUT', () => p.out]] as const) {
      plant.historian.register({ path: `${p.tag}/${lbl}`, module: p.tag, label: lbl, eu: lbl === 'OUT' ? '%' : p.eu, lo: lbl === 'OUT' ? 0 : p.lo, hi: lbl === 'OUT' ? 100 : p.hi, get: g });
    }
  }
  plant.historian.register({ path: 'TCV-02001/POS', module: 'TCV-02001', label: 'POS', eu: '%', lo: 0, hi: 100, get: () => 100 * k.tv2304.pos });
  plant.addModule(seq);

  /** waarom het kiln-luik niet open mag: noodstop, BMS-trip, BMS niet in RUN of kiln niet op temperatuur */
  const feedBlockReason = (hardOnly = false): string | null => {
    const pressed = (['S1-02001', 'S2-02001', 'S3-02001'] as const).filter((_, i) => esd.s[i]);
    if (pressed.length) return `Emergency stop ${pressed.join(', ')} pressed – release it on the KILN display`;
    if (esd.hs100) return 'Emergency stop pressed';
    if (seq.tripped) return `SEQ-02001 tripped (first-out: ${seq.firstOut ?? '?'}) – RESET and restart the burner on the BMS display`;
    if (seq.step !== 95) return `SEQ-02001 not in RUN (step ${String(seq.step).padStart(3, '0')} ${seq.stepName}) – feeding needs the burner at temperature`;
    if (hardOnly) return null; // tijdelijke blokkeringen: de cyclus wacht in stap 8
    if (!io.out.wasteRelease) return `Kiln not at temperature (TICS-04002 ${tic04().pv.toFixed(0)} °C, release ≥ ${KILN_SEQ_CFG.heat.sp - 50} °C)`;
    if (io.pChamberHH) return 'Kiln pressure high (PICS-02001)';
    return null;
  };

  // ── equipment modules voeding ────────────────────────────────────────────────────────────────────────────────────────
  const em = (tag: string, desc: string, unit: string, cmds: Record<string, EmStep[]>, maxTime: number): EquipmentModule => {
    const e = plant.addModule(new EquipmentModule(ctx, tag, desc, unit, cmds));
    e.maxTime = maxTime;
    void maxTime;
    return e;
  };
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
      { label: 'Wait for feeding permissive (kiln at temperature)', done: () => io.out.wasteRelease && !io.pChamberHH, maxTime: 7200 },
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
    { tag: U.CHUTE, description: 'Feeding chute C-01005 / ram pusher', area: 'RK_AREA', modules: ['LIAS-01001', 'WIAS-01001', 'TIAS-01001A', 'TIAS-01001B', 'TIAS-01001', 'XV-01001', 'XV-01005', 'XY-01009', 'XV-01011', 'XV-01042', 'XV-01043', 'EM-01005'] },
    { tag: U.DRUM, description: 'Drums side loading elevator C-01001', area: 'RK_AREA', modules: ['M-01003', 'C-01001', 'XV-01013', 'XY-01015', 'WIS-01002', 'EM-01001'] },
    { tag: U.BIN1, description: 'Waste bin elevator C-01003', area: 'RK_AREA', modules: ['C-01003', 'XV-01023', 'XY-01025', 'WIA-01003', 'EM-01003'] },
    { tag: U.BIN2, description: 'Waste bin elevator C-01004', area: 'RK_AREA', modules: ['C-01004', 'XV-01032', 'XY-01034', 'WIA-01004', 'EM-01004'] },
    { tag: U.HYD, description: 'Hydraulic package P-01001-A/B', area: 'RK_AREA', modules: ['M-01001-A', 'M-01001-B', 'PIA-01001', 'TIAS-01003'] },
    { tag: U.KILN, description: 'Rotary kiln H-02001', area: 'RK_AREA', modules: ['PI-02001A', 'PI-02001B', 'PI-02001C', 'PICS-02001', 'TI-02001A', 'TI-02001B', 'TI-02001C', 'TIA-02001', 'PIC-02006', 'SAL-02001', 'GA-02001', 'M-02003', 'M-02004', 'SIC-02003', 'TICS-04002', 'AIC-08004', 'AIAS-08004'] },
    { tag: U.PAF, description: 'RK primary combustion air fan F-02001', area: 'RK_AREA', modules: ['M-02001', 'SIC-02002', 'FICAS-02001', 'PIAS-02003', 'PICAS-02004', 'PIA-02005', 'VIA-02002', 'TIAS-02003'] },
    { tag: U.SEAL, description: 'RK sealing cooling air blower F-02002', area: 'RK_AREA', modules: ['M-02002', 'SIC-02001', 'PIA-02002', 'VIA-02001', 'TIAS-02002'] },
    { tag: U.FUEL, description: 'Support burner B-02001 + fuel train (PID 0005)', area: 'RK_AREA', modules: ['SEQ-02001', 'FT-05001', 'PT-05001', 'PT-05002', 'PT-05003', 'PT-05004', 'BE-05011A', 'BE-05011B', 'FIC-05001', 'XV-05001A', 'XV-05001B', 'XV-05001C', 'XV-05002A', 'XV-05002B', 'XV-05002C', 'XMR-05011'] },
    { tag: U.DEASH, description: 'Kiln outlet / deashing chamber (PID 0004)', area: 'RK_AREA', modules: ['TI-04002A', 'TI-04002B', 'TI-04001', 'PI-04001', 'LI-04001', 'TI-04003'] },
  );

  // modusbewaking (zoals TO-101)
  let ticRemote = false;
  const modeDefs = new Map<string, AlarmDef>();
  const modeDef = (l: Pid): AlarmDef => {
    let d = modeDefs.get(l.tag);
    if (!d) { d = { module: l.tag, param: 'MODE', description: l.description, unit: l.unit, area: ctx.area, node: ctx.node, type: 'PROCESS', priority: 'WARNING' }; modeDefs.set(l.tag, d); }
    return d;
  };
  const autoDef: AlarmDef = { module: 'EM-01005', param: 'AUTO_STOP', description: 'Feeding cycle auto stopped', unit: U.CHUTE, area: ctx.area, node: ctx.node, type: 'PROCESS', priority: 'ADVISORY' };

  // ── pre: DCS-uitgangen → actuatoren, model rekenen; post: terugmeldingen ───────────────────────────────────────────────
  plant.onPre((dt) => {
    // BMS-ingangen
    io.flameA = beA.status === 'GOOD' ? beA.pv : 0;
    io.flameB = beB.status === 'GOOD' ? beB.pv : 0;
    io.airFlow = ficas.pv;
    io.blowerRunning = mPaf.pv === 1 && k.fKca.speed > 0.1;
    io.pFuelUp = pv('PT-05001');
    io.pFuelDown = pv('PT-05002');
    io.pVps = pv('PT-05004');
    io.pIa = pv('PT-05003');
    io.tChamber = tic04().pv;
    io.tChamberHH = to2A.pv > 1300 && to2B.pv > 1300;
    io.tStack = tia.pv;
    io.pChamberHH = [piA, piB, piC].filter((a) => a.pv > 2).length >= 2;
    io.fvLowFire = Math.abs(bs.ngFcv.vsp * 100 - seq.cfg.lowFirePos) < 5;
    io.fuelValvesClosed = [bs.ngXvA, bs.ngXvB, bs.pilotXv, bs.pilotXvB].every((v) => v.closed);
    io.ventsOpen = bs.ngVent.open && bs.pilotVent.open;
    io.wasteClosed = f.hatchClosed && f.ramRetracted;
    io.eStop = eStopAny();
    for (const [d, , key] of bmsValves) d.casCommand(io.out[key] ? 1 : 0);
    hei.casCommand(io.out.igniter ? 1 : 0);
    if ((seq.step >= 20 && seq.step <= 150) || seq.step === 1) mPaf.casCommand(io.out.blower ? 1 : 0);
    else if (mPaf.target === 'CAS') { mPaf.setMode('AUTO'); mPaf.sp = mPaf.casSp; }
    if (io.out.ticSp !== null && !ticRemote) tic.setMode('CAS');
    ticRemote = io.out.ticSp !== null;
    if (io.out.ticSp === null && tic.target === 'CAS') tic.setMode('AUTO');
    io.loopNotCas = seq.step >= 80 && seq.step <= 90 ? ([tic, fic05, ficas].find((l) => l.target !== 'CAS')?.tag ?? null) : null;
    for (const [l, normal] of [[tic, seq.step < 95 ? 'CAS' : 'AUTO'], [fic05, 'CAS'], [ficas, 'CAS'], [aic, 'AUTO']] as const) {
      const firing = seq.step >= 80 && seq.step <= 95 && !seq.tripped && (l !== aic || seq.step === 95);
      plant.alarms.set(modeDef(l), firing && l.target !== normal, `${l.tag} in ${l.target} (normal ${normal})`, null);
    }
    tic.outLo = seq.step >= 80 && seq.step < 95 ? 50 : 0;
    // voeding: BMS blokkeert → cyclus stoppen vóór het luik opengaat; noodstop stopt alles
    if ((io.out.wasteClose || eStopAny()) && chuteEm.state === 'Running' && chuteEm.stepIndex >= 7 && chuteEm.stepIndex <= 8) {
      chuteEm.hold(feedBlockReason() ?? 'Feeding blocked by BMS / emergency stop');
      hatch.casCommand(0);
    }
    feedAuto.timer += dt;
    const period = 3600 / Math.max(1, feedAuto.perHour);
    const drumBusy = drumEm.state === 'Running' && drumEm.stepIndex >= 3;
    if (feedAuto.on && chuteEm.state !== 'Running' && !drumBusy && feedAuto.timer >= period && io.out.wasteRelease) {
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
    // DCS → model: brander
    for (const [d, v] of bmsValves) v.signal = d.sp;
    bs.igniter = hei.sp === 1;
    bs.ngFcv.signal = fic05.out / 100;
    // basisregeling voor de rest van de installatie (SCC, secundaire lucht, FGR, ontslakker) – daarna onze schrijfacties
    bc.on.idf = true;
    bc.step(dt);
    k.write('145M112.1.O', true);
    k.write('145M112.1.RV', pic06.out);
    k.write('145M007.1.O', mPaf.sp === 1 && !mPaf.blockOn);
    k.write('145M007.1.RV', sic02.out);
    k.write('145TV-2304.O', tcvCmd());
    k.write('145M008.1.O', mSeal.sp === 1 && !mSeal.blockOn);
    k.write('145M008.1.RV', sic01.out);
    k.write('145M004.1.O', drive[0].sp === 1 && !drive[0].blockOn);
    k.write('145M004.2.O', drive[1].sp === 1 && !drive[1].blockOn);
    k.write('145M004.RV', sicKiln.out);
    k.write('145M005.1.O', false);
    f.step(dt);
    k.step(dt);
  });
  plant.onPost(() => {
    for (const [d, v] of bmsValves) d.position = v.vsp;
    hei.position = bs.igniter ? 1 : 0;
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
  });

  const world: KilnWorld = { plant, k, bc, bs, feed, seq, io, esd, feedAuto, notes: {}, feedBlockReason };
  if (state === 'hot') initHotKiln(world);
  else initColdKiln(world);
  return world;
}

export function resetAis(w: KilnWorld): void {
  for (const m of w.plant.modules.values()) if (m instanceof AnalogInput) m.reset();
}

/** koude toestand: alles op omgevingstemperatuur; ID-fan in bedrijf (PID 0014), hydrauliek uit, BMS gereed (010) */
export function initColdKiln(w: KilnWorld): void {
  const { seq, plant } = w;
  seq.frozen = true;
  for (let i = 0; i < 60; i++) plant.tick(1);
  seq.frozen = false;
  seq.step = 10;
  seq.tripped = false;
  seq.firstOut = null;
  resetAis(w);
  for (const a of [...plant.alarms.alarms.values()]) if (!a.acked) plant.alarms.ack(a.id);
  plant.journal.records.length = 0;
  const hist = plant.historian;
  const keep = hist.times.length - 1;
  if (keep > 0) { hist.times.splice(0, keep); for (const ser of hist.series.values()) ser.splice(0, keep); }
}

/** warme toestand: kiln op temperatuur, brander in RUN (laagvuur), voeding in automaat, ventilatoren in bedrijf */
export function initHotKiln(w: KilnWorld, settleS = 1200): void {
  const { k, bs, seq, plant, io, feed } = w;
  k.preheat(900, 1000, 1050, 1100);
  feed.initRunning();
  bs.burner.mainFlame = true;
  const set = (v: GasValve, x: number): void => { v.signal = x; v.vsp = x; };
  set(bs.ngXvA, 1); set(bs.ngXvB, 1); set(bs.ngVent, 0); set(bs.ngFcv, 0.6);
  Object.assign(io.out, { blower: true, xv101a: true, xv101b: true, xv101c: false, xv102a: false, xv102b: false, xv102c: true, igniter: false, airForce: null, fvForce: null, ticSp: null, wasteRelease: true, wasteClose: false });
  seq.step = 95;
  for (const tag of ['XV-05001A', 'XV-05001B']) { const d = plant.dc(tag); d.sp = 1; d.casSp = 1; d.position = 1; }
  { const d = plant.dc('XV-05001C'); d.sp = 0; d.casSp = 0; d.position = 0; }
  { const d = plant.dc('M-02001'); d.target = 'CAS'; d.sp = 1; d.casSp = 1; d.position = 1; }
  for (const tag of ['M-02002', 'M-02003', 'M-02004', 'M-01001-A', 'M-01001', 'M-01002']) { const d = plant.dc(tag); d.sp = 1; d.position = 1; }
  k.fKca.run = true; k.fKca.speed = 0.5; k.fKca.speedRef = 0.5;
  k.fSeal.run = true; k.fSeal.speed = 1;
  k.fIdf.run = true; k.fIdf.speed = 0.5;
  k.drive.run = [true, true]; k.drive.speedRef = 0.4; k.drive.rpm = 0.4;
  bs.burner.scanners = [80, 75];
  bs.updateInstrumentsNow();
  plant.pid('TICS-04002').ix = 30;
  plant.pid('FICAS-02001').ix = 50;
  plant.pid('SIC-02002').ix = 50;
  plant.pid('FIC-05001').ix = 30;
  w.feedAuto.on = true;
  w.feedAuto.timer = 1e6;
  seq.frozen = true;
  for (let i = 0; i < settleS; i++) { if (i === Math.min(300, settleS - 1)) seq.frozen = false; plant.tick(1); }
  resetAis(w);
  for (const a of [...plant.alarms.alarms.values()]) if (!a.acked) plant.alarms.ack(a.id);
  plant.journal.records.length = 0;
  const hist = plant.historian;
  const keep = hist.times.length - 1;
  if (keep > 0) { hist.times.splice(0, keep); for (const ser of hist.series.values()) ser.splice(0, keep); }
}
