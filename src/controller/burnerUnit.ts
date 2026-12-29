/**
 * DCS-configuratie van één steunbrander met LFO-skid en verbrandingsluchtventilator volgens de P&ID's
 *   (B-02001 kiln, nummers 05xxx, en B-04001 SCC, nummers 06xxx).
 * Beide branders zijn identiek opgebouwd; deze functie maakt de modules voor één brander en koppelt ze aan het model.
 *
 * Op de HMI (DCS/SPLC-bubbels van de P&ID):
 *   olie       FIA-0x003 (AL), PIAS-0x005 / -0x006 / -0x007 (SHH AH AL SLL; 06007 = PIA AH AL), XV-0x007 / XV-0x008
 *              (ZSO/ZSC, SPLC), TCV-0x001 (FC) met ZI-0x001, waakvlam XV-0x005 / XV-0x006 (ZSO/ZSC)
 *   perslucht  XV-0x010 (ZSO/ZSC), reinigingslucht XV-0x011 + FICAS-0x005 → FCV-0x004, waakvlamlucht XV-0x012 + FICAS-0x006 → FCV-0x005
 *   vlam       BI-0x001 (hoofdvlam, SLL), BA-0x001 (waakvlam, SLL)
 *   F-0x001    M-0x001 (VSD) met SIC-0x001 ← PICAS-0x009 (AL SLL, kopdruk), PIAS-0x008 (SPLC, AL SLL), TIAS-0x001 (SHH AH,
 *              motorwikkeling), FICAS-05004 / FICAS-06008 (AL SLL) → FCV-0x003 (FO, branderlucht)
 * OTS-tags (geen tag op de P&ID): BZY-0x001 ontsteker, SEQ-02001 / SEQ-04001 brandersequentie (naar de brander).
 *
 * Regeling (interpretatie van de signaallijnen):
 *   TCV-0x001 ← temperatuurregelaar (TICS-04002 voor de kiln, TICAS-04001 voor de SCC) of ← BMS (laagvuur / dicht)
 *   FICAS-0x004 SP = olie × stoichiometrische lucht × λ (min. koellucht); tijdens voorspoelen/ontsteken door de BMS
 *   PICAS-0x009 → SIC-0x001 → toerental F-0x001 (vaste kopdruk vóór FCV-0x003)
 */
import type { Plant } from '../model/control/plant';
import type { AnalogInput } from '../model/control/ai';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import { BurnerSequence, type BurnerIo, type BurnerSeqCfg } from '../model/control/burnerSequence';
import type { RotaryKilnPlant } from '../model/process/plant/plant';
import type { OilBurnerSkid } from '../model/process/burner/oilSkid';
import type { GasValve } from '../model/process/burner/gasValve';
import type { Damper, Fan, GasNode } from '../model/process/gas/gasnet';
import { IGN_CFG, MOTOR_CFG, VALVE_CFG, W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export const LAMBDA_BURNER = 1.15;

/** procesmodellen van één brander */
export interface BurnerProc {
  k: RotaryKilnPlant;
  skid: OilBurnerSkid;
  fan: Fan;
  /** FCV-0x003 */
  damper: Damper;
}

/** wat de branderunit van de kamer en de rest van de installatie nodig heeft */
export interface BurnerPorts {
  /** kamer: temperatuur (TIC-PV), HH, kamerdruk HH, voeding in rust, noodstop, externe trip */
  chamber: {
    tChamber: () => number;
    tChamberHH: () => boolean;
    tStack: () => number;
    pChamberHH: () => boolean;
    wasteClosed: () => boolean;
    eStop: () => boolean;
    extTrip: () => boolean;
  };
  /** luchtdebiet voor FSLL/voorspoelen; extra voorwaarde "ventilator draait" (bv. ook de primaire luchtventilator) */
  airFlow: () => number;
  purgeFlow?: () => number;
  blowerExtra?: () => boolean;
  /** brandstofvraag in bedrijf: TCV-stand 0..100 % (van TICS-04002 / TICAS-04001) */
  demand: () => number;
  /** extra vergrendelingen (FD 02.10 SIS/DCS-interlocks): trip zolang de brander loopt, startvoorwaarde in rust */
  trips?: { id: string; text: string; active: () => boolean }[];
}

/** instellingen van één brander (B-02001 kilnbrander, B-04001 SCC-brander) */
export interface BurnerCfg {
  /** blocktag van de unit, bv. RK-BURNER */
  name: string;
  description: string;
  n: '05' | '06';
  /** unit-tag voor alarmen en displays, bv. 'B-02001' */
  unit: string;
  fanUnit: string;
  fanIo: string; // '145M005.1' | '145M017.1'
  /** regelkring branderlucht: FICAS-05004 of FICAS-06008 */
  airTag: string;
  seqCfg: BurnerSeqCfg;
  /** module-tag van de brandersequentie: SEQ-02001 (B-02001) of SEQ-04001 (B-04001) */
  seqTag: string;
  /** BMS-luchtvraag gaat naar de branderlucht (SCC) i.p.v. naar de primaire lucht (kiln) */
  airForceToBurner: boolean;
}

export interface BurnerUnit extends ControlUnit {
  n: '05' | '06';
  unit: string;
  skid: OilBurnerSkid;
  seq: BurnerSequence;
  io: BurnerIo;
  mFan: DiscreteDevice;
  sic: Pid;
  picas: Pid;
  ficasAir: Pid;
  ficasClean: Pid;
  ficasPilot: Pid;
  bmsValves: [DiscreteDevice, GasValve, keyof BurnerIo['out']][];
  aux: { air: DiscreteDevice; clean: DiscreteDevice; pilotAir: DiscreteDevice; ign: DiscreteDevice };
  ais: Record<string, AnalogInput>;
  /** brandstof- en luchtvraag naar de modules en het model; vóór k.step aanroepen */
  pre(dt: number): void;
  post(): void;
  /** branderlucht [Nm³/h] (FICAS-0x004) */
  airNm3h(): number;
  /** lambda branderlucht / stoichiometrisch */
  lambda(): number;
  modules: string[];
  fanModules: string[];
}

export function buildBurnerUnit(ctx: UnitContext, proc: BurnerProc, ports: BurnerPorts, cfg: BurnerCfg): BurnerUnit {
  const { plant, kit } = ctx;
  const o = { ...proc, ...ports, ...cfg };
  const { k, skid, n, unit, fanUnit, fan } = o;
  const m = skid.meas;
  const U = unit;
  const SPLC = (s: string): string => `${s} (SPLC)`;
  const fanNode = fan.to as GasNode;
  // ── analoge ingangen ──────────────────────────────────────────────────────────────────────────────────────────────
  const ais: Record<string, AnalogInput> = {};
  const A = (tag: string, a: AnalogInput): AnalogInput => (ais[tag] = a);
  A(`FIA-${n}003`, kit.ai(`FIA-${n}003`, SPLC(`LFO flow to ${unit} (FT-${n}003)`), U, 'kg/h', 0, 800, [W('ADVISORY', 'LO_ALM', 20)], () => m[`FT-${n}003`].value, 0));
  const pSpecs = (ll: number, l: number, h: number, hh: number) => [W('CRITICAL', 'LO_LO_ALM', ll), W('WARNING', 'LO_ALM', l), W('WARNING', 'HI_ALM', h), W('CRITICAL', 'HI_HI_ALM', hh)];
  A(`PIAS-${n}005`, kit.ai(`PIAS-${n}005`, SPLC(`LFO pressure upstream XV-${n}007`), U, 'barg', 0, 16, pSpecs(5, 6, 9, 9.5), () => m[`PT-${n}005`].value, 2));
  A(`PIAS-${n}006`, kit.ai(`PIAS-${n}006`, SPLC(`LFO pressure between XV-${n}007 / XV-${n}008 (valve proving)`), U, 'barg', 0, 16, [], () => m[`PT-${n}006`].value, 2));
  const p7 = n === '05' ? `PIAS-${n}007` : `PIA-${n}007`;
  A(p7, kit.ai(p7, `LFO pressure downstream XV-${n}008${n === '05' ? ' (SPLC)' : ''}`, U, 'barg', 0, 16, n === '05' ? pSpecs(0, 0, 9, 9.5).filter((x) => x.limit > 0) : [W('WARNING', 'HI_ALM', 9)], () => m[`PT-${n}007`].value, 2));
  A(`ZI-${n}001`, kit.ai(`ZI-${n}001`, `TCV-${n}001 position (ZT-${n}001)`, U, '%', 0, 100, [], () => m[`ZT-${n}001`].value, 0, 0.2));
  const bi = A(`BI-${n}001`, kit.ai(`BI-${n}001`, SPLC(`Main flame ${unit} (BT-${n}001, IR)`), U, '%', 0, 100, [W('CRITICAL', 'LO_LO_ALM', 20)], () => m[`BT-${n}001`].value, 0, 0.1));
  const ba = A(`BA-${n}001`, kit.ai(`BA-${n}001`, SPLC(`Pilot flame ${unit} (BS-${n}001, ionisation)`), U, '%', 0, 100, [W('CRITICAL', 'LO_LO_ALM', 20)], () => m[`BS-${n}001`].value, 0, 0.1));
  // vlambewakingsalarmen enkel wanneer die vlam verwacht wordt (onderbroken waakvlam: waakvlam 065–070, hoofdvlam 075–110)
  ba.limits.gate = () => seq.step >= 65 && seq.step <= 70 && !seq.tripped;
  bi.limits.gate = () => seq.step >= 75 && seq.step <= 110 && !seq.tripped;
  // ventilator
  const fanTemp = (): number => 30 + (fan.running ? 25 + 0.45 * fan.load : 0);
  A(`TIAS-${n}001`, kit.ai(`TIAS-${n}001`, `M-${n}001 motor winding temperature`, fanUnit, 'degC', 0, 200, [W('WARNING', 'HI_ALM', 130), W('CRITICAL', 'HI_HI_ALM', 145)], fanTemp, 0, 120));
  const fanRunning = (): boolean => fan.running && fan.speed > 0.1;
  A(`PIAS-${n}008`, kit.ai(`PIAS-${n}008`, SPLC(`F-${n}001 discharge pressure`), fanUnit, 'mbarg', 0, 100, [W('WARNING', 'LO_ALM', 10), W('CRITICAL', 'LO_LO_ALM', 5)], () => fanNode.mbarg, 1))
    .limits.gate = fanRunning;
  // ── BMS-kleppen, ontsteker, perslucht ─────────────────────────────────────────────────────────────────────────────
  const by = `Operated by ${o.seqTag} (BMS)`;
  const bmsValves: [DiscreteDevice, GasValve, keyof BurnerIo['out']][] = [
    [kit.dc(`XV-${n}007`, SPLC(`LFO main SSOV 1 ${unit} (FC)`), U, 'VALVE', VALVE_CFG, 0, by), skid.xvA, 'xv101a'],
    [kit.dc(`XV-${n}008`, SPLC(`LFO main SSOV 2 ${unit} (FC)`), U, 'VALVE', VALVE_CFG, 0, by), skid.xvB, 'xv101b'],
    [kit.dc(`XV-${n}005`, SPLC(`LFO pilot SSOV 1 ${unit} (FC)`), U, 'VALVE', VALVE_CFG, 0, by), skid.pilotA, 'xv102a'],
    [kit.dc(`XV-${n}006`, SPLC(`LFO pilot SSOV 2 ${unit} (FC)`), U, 'VALVE', VALVE_CFG, 0, by), skid.pilotB, 'xv102b'],
  ];
  const ign = kit.dc(`BZY-${n}001`, `Pilot ignition ${unit} (OTS tag)`, U, 'VALVE', IGN_CFG, 0, by);
  const airXv = kit.dc(`XV-${n}010`, `Compressed air to fuel skid ${unit} (FC)`, U, 'VALVE', VALVE_CFG, 0, by);
  const cleanXv = kit.dc(`XV-${n}011`, `Cleaning air ${unit} (FC)`, U, 'VALVE', VALVE_CFG, 0, by);
  const pilotAirXv = kit.dc(`XV-${n}012`, `Pilot combustion air ${unit} (FC)`, U, 'VALVE', VALVE_CFG, 0, by);
  // ── ventilator en regelkringen ────────────────────────────────────────────────────────────────────────────────────
  const mFan = kit.dc(`M-${n}001`, `F-${n}001 ${n === '05' ? 'RK' : 'SCC'} burner combustion air fan (VSD)`, fanUnit, 'MOTOR', MOTOR_CFG, 0);
  kit.cond(mFan, 'TSHH', `Motor winding temperature high-high (TIAS-${n}001)`, () => plant.ai(`TIAS-${n}001`).pv > 145);
  mFan.meter = { amps: () => (fan.running ? 1.7 * Math.max(1, fan.power) : 0), rpm: () => 2960 * fan.speed };
  const flowNm3h = (kgs: number): number => (Math.max(0, kgs) * 3600) / 1.293;
  const ficasAir = kit.pid(o.airTag, `Burner combustion air ${unit} (${o.airTag.replace('FICAS', 'FT')}) → FCV-${n}003`, fanUnit, 'Nm3/h', 0, 10000, () => ({ pv: flowNm3h(o.damper.m), status: 'GOOD' }), [W('WARNING', 'LO_ALM', 500), W('CRITICAL', 'LO_LO_ALM', 300)], { kp: 0.6, ti: 2, direct: false }, { sp: 0, out: 100, mode: 'CAS' });
  ficasAir.limits.gate = () => seq.step >= 40 && seq.step < 150 && !seq.tripped;
  const picas = kit.pid(`PICAS-${n}009`, `F-${n}001 discharge pressure → SIC-${n}001`, fanUnit, 'mbarg', 0, 100, () => ({ pv: fanNode.mbarg, status: 'GOOD' }), [W('WARNING', 'LO_ALM', 10), W('CRITICAL', 'LO_LO_ALM', 5)], { kp: 0.5, ti: 8, direct: false }, { sp: 35, out: 40, mode: 'AUTO' });
  picas.limits.gate = fanRunning;
  const sic = kit.pid(`SIC-${n}001`, `F-${n}001 fan speed (VSD, ST-${n}001)`, fanUnit, '%', 0, 100, () => ({ pv: 100 * fan.speed, status: 'GOOD' }), [], { kp: 0.3, ti: 3, direct: false }, { sp: 0, out: 0, mode: 'CAS' });
  const ficasClean = kit.pid(`FICAS-${n}005`, `Cleaning air ${unit} (FT-${n}005) → FCV-${n}004`, U, 'Nm3/h', 0, 200, () => ({ pv: m[`FT-${n}005`].value, status: 'GOOD' }), [W('WARNING', 'LO_ALM', 15), W('CRITICAL', 'LO_LO_ALM', 8)], { kp: 0.4, ti: 3, direct: false }, { sp: 40, out: 0, mode: 'AUTO' });
  ficasClean.limits.gate = () => cleanXv.position > 0.98;
  const ficasPilot = kit.pid(`FICAS-${n}006`, `Pilot combustion air ${unit} (FT-${n}006) → FCV-${n}005`, U, 'Nm3/h', 0, 250, () => ({ pv: m[`FT-${n}006`].value, status: 'GOOD' }), [W('WARNING', 'LO_ALM', 50), W('CRITICAL', 'LO_LO_ALM', 30)], { kp: 0.8, ti: 2, direct: false }, { sp: 95, out: 0, mode: 'AUTO' });
  ficasPilot.limits.gate = () => pilotAirXv.position > 0.98;
  // ── BMS ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  const io: BurnerIo = {
    flameA: 0, flameB: 0, airFlow: 0, blowerRunning: false, pFuelUp: 0, pFuelDown: 0, pVps: 0, pIa: 6, tChamber: 25, tChamberHH: false,
    tStack: 25, fvLowFire: false, fuelValvesClosed: true, ventsOpen: true, wasteClosed: true, pChamberHH: false, eStop: false, loopNotCas: null,
    extTrip: false, purgeFlow: o.purgeFlow ? 0 : undefined,
    out: { blower: false, xv101a: false, xv101b: false, xv101c: true, xv102a: false, xv102b: false, xv102c: true, igniter: false, airForce: 0, fvForce: 0, ticSp: null, wasteRelease: false, wasteClose: true },
  };
  const seq = plant.addModule(new BurnerSequence(plant.ctx, o.seqTag, `${unit} ${n === '05' ? 'kiln' : 'SCC'} burner sequence / BMS`, U, io, o.seqCfg));
  const lfoAir = (): number => k.fuels.get('LFO').airStoichNm3;
  // ── extra vergrendelingen: lambda-bewaking (BMS-beschrijving "Supervision Lambda"), klepterugmelding (FD 02.10 forced stop), installatie ──
  const LAMBDA_MIN = 0.9, LAMBDA_T = 10;
  const S = plant.state.add(`burnerUnit.${o.unit}`, { lambdaLowT: 0, tcvCmd: 0 });
  const lambda = (): number => {
    const st = plant.ai(`FIA-${n}003`).pv * lfoAir();
    return st > 1 ? ficasAir.pv / st : 9.99;
  };
  seq.addCause({ id: 'LAMBDA', text: `Lambda-bewaking ${unit}: branderlucht ${o.airTag} < ${LAMBDA_MIN} × stoichiometrisch (${LAMBDA_T} s)`, active: () => S.lambdaLowT >= LAMBDA_T });
  seq.addCause({ id: 'ZS', text: `Terugmeldfout BMS-klep (ZSO/ZSC XV-${n}005/06/07/08)`, active: (_io, s) => s.running && bmsValves.some(([d]) => d.failActive) });
  for (const t of o.trips ?? []) {
    seq.addCause({ id: t.id, text: t.text, active: (_io, s) => s.running && t.active() });
    seq.extraPermissives.push({ text: `Geen: ${t.text}`, ok: () => !t.active() });
  }
  const BURNER_COOL = 600; // Nm³/h koellucht door het register
  const LIGHTOFF_AIR = n === '05' ? 1000 : 800;
  const PURGE_AIR = n === '05' ? 3000 : 2500;
  ficasAir.casSpProvider = () => {
    if (o.airForceToBurner && io.out.airForce !== null) return io.out.airForce;
    if (seq.released) return Math.max(BURNER_COOL, plant.ai(`FIA-${n}003`).pv * lfoAir() * LAMBDA_BURNER);
    if (seq.step >= 60 && seq.step <= 75) return LIGHTOFF_AIR;
    if (seq.step === 1 || (seq.step >= 20 && seq.step <= 50) || seq.step >= 130) return PURGE_AIR;
    return BURNER_COOL;
  };
  ficasAir.track = () => (fan.running ? null : 100); // FO: klep open als de ventilator stilstaat
  sic.casSpProvider = () => picas.out;
  sic.track = () => (fan.run ? null : 0);
  picas.track = () => (fan.running ? null : 40);
  /** TCV-0x001 stand [%] */
  return {
    name: cfg.name,
    description: cfg.description,
    n, unit, skid, seq, io, mFan, sic, picas, ficasAir, ficasClean, ficasPilot, bmsValves, ais,
    aux: { air: airXv, clean: cleanXv, pilotAir: pilotAirXv, ign },
    airNm3h: () => ficasAir.pv,
    modules: [o.seqTag, `FIA-${n}003`, `PIAS-${n}005`, `PIAS-${n}006`, p7, `ZI-${n}001`, `BI-${n}001`, `BA-${n}001`, `XV-${n}005`, `XV-${n}006`, `XV-${n}007`, `XV-${n}008`, `XV-${n}010`, `XV-${n}011`, `XV-${n}012`, `BZY-${n}001`, `FICAS-${n}005`, `FICAS-${n}006`],
    fanModules: [`M-${n}001`, `SIC-${n}001`, `PICAS-${n}009`, `PIAS-${n}008`, `TIAS-${n}001`, o.airTag],
    lambda,
    pre(dt: number): void {
      const ch = o.chamber;
      S.lambdaLowT = seq.released && io.out.fvForce === null && plant.ai(`FIA-${n}003`).pv > 50 && lambda() < LAMBDA_MIN ? S.lambdaLowT + dt : 0;
      io.flameA = bi.status === 'GOOD' ? bi.pv : 0;
      io.flameB = ba.status === 'GOOD' ? ba.pv : 0;
      io.airFlow = o.airFlow();
      if (o.purgeFlow) io.purgeFlow = o.purgeFlow();
      io.blowerRunning = mFan.pv === 1 && fan.speed > 0.1 && (o.blowerExtra?.() ?? true);
      io.pFuelUp = 1000 * plant.ai(`PIAS-${n}005`).pv;
      io.pFuelDown = 1000 * plant.ai(p7).pv;
      io.pVps = 1000 * plant.ai(`PIAS-${n}006`).pv;
      io.pIa = (skid.airP - 101325) / 1e5;
      io.tChamber = ch.tChamber();
      io.tChamberHH = ch.tChamberHH();
      io.tStack = ch.tStack();
      io.pChamberHH = ch.pChamberHH();
      io.fvLowFire = Math.abs(skid.tcv.vsp * 100 - seq.cfg.lowFirePos) < 5;
      io.fuelValvesClosed = [skid.xvA, skid.xvB, skid.pilotA, skid.pilotB].every((v) => v.closed);
      io.ventsOpen = true;
      io.wasteClosed = ch.wasteClosed();
      io.eStop = ch.eStop();
      io.extTrip = ch.extTrip();
      for (const [d, , key] of bmsValves) d.casCommand(io.out[key] ? 1 : 0);
      ign.casCommand(io.out.igniter ? 1 : 0);
      const running = (seq.step >= 20 && seq.step <= 160) || seq.step === 1;
      airXv.casCommand(running || io.out.cleanAir ? 1 : 0);
      cleanXv.casCommand((seq.step >= 50 && seq.step <= 140) || io.out.cleanAir ? 1 : 0);
      // waakvlamlucht: vooraf geventileerd vanaf laagvuur (050) tot de hoofdvlam bewezen is (075)
      pilotAirXv.casCommand((seq.step >= 50 && seq.step <= 75) || io.out.xv102a ? 1 : 0);
      if (running) mFan.casCommand(io.out.blower ? 1 : 0);
      else if (mFan.target === 'CAS') {
        mFan.setMode('AUTO');
        mFan.sp = mFan.casSp;
      }
      // TCV-0x001: BMS-forcering (laagvuur, dicht, valve proving) of de temperatuurregeling
      S.tcvCmd = io.out.fvForce ?? (seq.released ? Math.max(seq.cfg.lowFirePos, Math.min(100, o.demand())) : 0);
      // model
      for (const [d, v] of bmsValves) v.signal = d.sp;
      skid.igniter = ign.sp === 1;
      skid.tcv.signal = S.tcvCmd / 100;
      skid.airSup.signal = airXv.sp;
      skid.cleanXv.signal = cleanXv.sp;
      skid.pilotAirXv.signal = pilotAirXv.sp;
      skid.cleanFcv.signal = cleanXv.sp === 1 ? ficasClean.out / 100 : 0;
      skid.pilotAirFcv.signal = pilotAirXv.sp === 1 ? ficasPilot.out / 100 : 0;
      o.damper.cmd = ficasAir.out / 100;
      k.write(`${o.fanIo}.O`, mFan.sp === 1 && !mFan.blockOn);
      k.write(`${o.fanIo}.RV`, sic.out);
      ficasClean.track = () => (cleanXv.position > 0.5 ? null : 0);
      ficasPilot.track = () => (pilotAirXv.position > 0.5 ? null : 0);
    },
    post(): void {
      for (const [d, v] of bmsValves) d.position = v.vsp;
      ign.position = skid.igniter ? 1 : 0;
      airXv.position = skid.airSup.vsp;
      cleanXv.position = skid.cleanXv.vsp;
      pilotAirXv.position = skid.pilotAirXv.vsp;
      mFan.position = fan.run && fan.speed > 0.05 ? 1 : 0;
    },
  };
}
