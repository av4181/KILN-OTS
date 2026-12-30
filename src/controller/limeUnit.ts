/**
 * DCS-configuratie kalkopslag en -dosering (LSD) en silovulling (LSF) volgens FD 02.9 (referentie,
 * rev. 4 na eFAT, en CL-02.20), met OTS-tags in sectie 16 (P&ID "dosing system PAC & lime" ontbreekt nog).
 *
 * LSD – START / STOP / FORCED STOP, keuzeschakelaar LINE A / LINE B. Per lijn (FD-stappen, zonder luchtverwarmer):
 *   0 init → 1 startvoorwaarden ok → [START] 2 blower + LSD.TIMER1 → [blower loopt, druk ok] 4 ejectorlucht open +
 *   draaischuif → [draait, klep open] 5 doseerschroef (vast toerental) → [loopt] 6 trechtervulling → [product in de
 *   trechter] 7 doseerregeling (FIC-16021 in CAS) → [STOP] 8 schroef uit + LSD.TIMER2 → 1.
 *   Automatische omschakeling bij een lijnfout (blower/draaischuif/schroef, druk HH/LL, ID-fan stil, ejectorklep):
 *   de andere lijn start, alarm "LSD line X failed"; als die ook faalt: "No lime dosing". RESET door de operator.
 *   Gedeeltelijke verstopping (PIAS-16029x > H): draaischuif en schroef 60 s stil, daarna herstart na 20 s of alarm.
 * Trechtervulling (LSD.HOPPER.START): geen product in de trechter (LS-16010) → bodemvibrator M-16020 + beluchting
 *   HV-16006 met pulsen; 180 s zonder product → alarm "LSD lime blockage". Eenmaal gestart draait de vibrator minstens
 *   VIB_MIN_RUN (180 s, ± 50 kg): zonder die looptijd schakelt hij op het laagniveau aan en uit (bij volle dosering
 *   ± 4 starts per minuut) en spreekt de thermische motorbeveiliging (49) binnen 20 min aan.
 * Doseerregeling: theoretische kalk FY-16021 = SR × stoichiometrisch voor HCl en SO2 (20-min gemiddelde; in de FD uit de
 *   afvalsamenstelling en de voeding, in de OTS uit de zuurlast aan de FGT-inlaat) + correctie van de emissieregelaar
 *   AIC-16030 (HCl na het doekenfilter; FD: CEMS) × bereik. FIC-16021 zet dat om in het schroeftoerental.
 * LSF – START / STOP: reinigingscontroller silofilter vrij + knijpklep HV-16001 open (groene lamp) → stop bij STOP,
 *   silo vol (LT-16003 > SP / WT-16005 > SP) of LSF.TIMER1 → oranje lamp, klep dicht, LSF.TIMER2 → rood.
 *   Interlock: LSHH-16004 sluit de knijpklep.
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import type { AlarmDef } from '../model/control/types';
import { I } from '../model/process/thermo/thermo';
import { emission, type FgtTrain } from '../model/process/fgt/index';
import { MOTOR_CFG, VALVE_CFG, W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export type LsdLineId = 'A' | 'B';
type LineStep = 0 | 1 | 2 | 4 | 5 | 6 | 7 | 8;
const LINE_STEP: Record<LineStep, string> = {
  0: 'Initialisation', 1: 'Start conditions ok', 2: 'Start compressor', 4: 'Start rotary valve', 5: 'Start dosing screw',
  6: 'Start hopper feeding', 7: 'Dosing control', 8: 'Stop dosing',
};

export interface LsdLine {
  id: LsdLineId;
  step: LineStep;
  failed: boolean;
  failText: string;
  obstruction: 0 | 1 | 2 | 3;
  blower: DiscreteDevice;
  ejector: DiscreteDevice;
  rotary: DiscreteDevice;
  screw: DiscreteDevice;
  pt: AnalogInput;
  stepName(): string;
}

export interface LimeUnit extends ControlUnit {
  lines: [LsdLine, LsdLine];
  selection: LsdLineId;
  fic: Pid;
  aic: Pid;
  /** LSD-hoofdcommando's */
  start(): { ok: boolean; reason?: string };
  stop(): void;
  forcedStop(): void;
  select(l: LsdLineId): { ok: boolean; reason?: string };
  resetFailures(): void;
  readonly running: boolean;
  /** toerental van de schroef in bedrijf 0…1 (voor ARE: SIC-10002 = factor × schroeftoerental) */
  screwSpeed(): number;
  status(): string;
  /** LSF */
  lsf: { step: 0 | 1 | 2 | 3; lamp: 'red' | 'green' | 'orange'; start(): { ok: boolean; reason?: string }; stop(): void; status(): string };
  truckArrives(): void;
  pre(dt: number): void;
  initHot(): void;
  initCold(): void;
  /** ruwe sync van de apparaten in de inloop zonder plant-tick */
  devices: DiscreteDevice[];
  units: { lsd: string[]; lsf: string[] };
  /** parameters (FD "adjustable parameters") */
  par: { sr: number; range: number; hclSp: number };
}

/** wat de kalkdosering van de rest van de installatie nodig heeft */
export interface LimePorts {
  /** ID-ventilator draait */
  idfRunning: () => boolean;
  /** lijnfouten bewaken (niet tijdens de inloop van de begintoestand); standaard altijd */
  supervise?: () => boolean;
}

export function buildLimeUnit(ctx: UnitContext, proc: { fgt: FgtTrain }, ports: LimePorts): LimeUnit {
  const { plant, kit } = ctx;
  const { fgt } = proc;
  const env = ports;
  const L = fgt.lime, cfg = fgt.cfg.lime;
  const U = { LSD: 'T-16001', LSF: 'LSF-16' };
  const sw = (v: boolean): number => (v ? 1 : 0);
  const run = (d: DiscreteDevice): boolean => d.position > 0.9 && !d.blockOn;
  const ok = (a: AnalogInput): { pv: number; status: 'GOOD' | 'BAD' } => ({ pv: a.pv, status: a.status === 'GOOD' ? 'GOOD' : 'BAD' });
  const par = { sr: 2.0, range: 80, hclSp: 50 };
  const P = { H: 650, HH: 1000, L: 150, LL: 80 };

  // ── silo en trechter ──
  const vib = kit.dc('M-16020', 'Vibrating bottom lime silo T-16001', U.LSD, 'MOTOR', MOTOR_CFG, 0);
  const guil = kit.dc('HV-16008', 'Guillotine valve bottom lime silo', U.LSD, 'VALVE', VALVE_CFG, 1);
  const aer = kit.dc('HV-16006', 'Plant air to lime silo cone (aeration)', U.LSD, 'VALVE', VALVE_CFG, 0);
  kit.cond(vib, 'GUIL', 'Guillotine valve HV-16008 not open', () => guil.position < 0.9);
  kit.ai('LT-16003', 'Lime silo level (LT-16003)', U.LSD, '%', 0, 100, [W('WARNING', 'HI_ALM', 90), W('WARNING', 'LO_ALM', 20), W('CRITICAL', 'LO_LO_ALM', 8)], () => L.out.siloPct, 0, 10);
  kit.ai('WT-16005', 'Lime silo weight (WT-16005)', U.LSD, 't', 0, 35, [], () => L.out.siloKg / 1000, 1, 5);
  const lshh = kit.ai('LSHH-16004', 'Lime silo level switch HH (LS-16004)', U.LSD, '-', 0, 1, [W('CRITICAL', 'HI_HI_ALM', 0.5)], () => sw(L.out.siloPct > 97), 0, 1);
  const ls10 = kit.ai('LS-16010', 'Lime dosing hopper T-16002 product detected (LS-16010)', U.LSD, '-', 0, 1, [], () => sw(!L.out.lsl), 0, 1);

  // ── doseerlijnen A/B ──
  const mkLine = (id: LsdLineId): LsdLine & { tSal: number; tP: number; tObs: number; t: number; tBlow: number } => {
    const blower = kit.dc(`M-16025${id}`, `Transport air blower line ${id} (lime)`, U.LSD, 'MOTOR', MOTOR_CFG, 0);
    const ejector = kit.dc(`HV-16028${id}`, `Plant air / ejector valve line ${id}`, U.LSD, 'VALVE', VALVE_CFG, 0);
    const rotary = kit.dc(`M-16023${id}`, `Rotary valve line ${id} lime`, U.LSD, 'MOTOR', MOTOR_CFG, 0);
    const screw = kit.dc(`M-16022${id}`, `Dosing screw line ${id} lime (VSD)`, U.LSD, 'MOTOR', MOTOR_CFG, 0);
    const k = id === 'A' ? 0 : 1;
    // FD 2.5: stroomopwaartse apparaten vergrendeld als een stroomafwaarts apparaat stilstaat
    kit.cond(rotary, 'BLOWER', `Blower M-16025${id} not running`, () => !run(blower));
    kit.cond(screw, 'ROTARY', `Rotary valve M-16023${id} not running`, () => !run(rotary));
    const pt = kit.ai(`PIAS-16029${id}`, `Transport air pressure line ${id} (PT-16029${id})`, U.LSD, 'mbarg', 0, 1500,
      [W('CRITICAL', 'HI_HI_ALM', P.HH), W('WARNING', 'HI_ALM', P.H), W('WARNING', 'LO_ALM', P.L), W('CRITICAL', 'LO_LO_ALM', P.LL)], () => L.out.lines[k].pressure, 0, 2);
    kit.ai(`SAL-16023${id}`, `Rotary valve line ${id} rotation (SS-16023${id})`, U.LSD, '-', 0, 1, [W('WARNING', 'LO_ALM', 0.5)], () => sw(L.out.lines[k].turning), 0, 1).limits.gate = () => rotary.sp === 1;
    kit.ai(`FI-16022${id}`, `Lime to reactor line ${id} (OTS)`, U.LSD, 'kg/h', 0, 300, [], () => 3600 * L.out.lines[k].delivered, 0, 5);
    const line = {
      id, step: 0 as LineStep, failed: false, failText: '', obstruction: 0 as 0 | 1 | 2 | 3, blower, ejector, rotary, screw, pt, tSal: 0, tP: 0, tObs: 0, t: 0, tBlow: 0,
      stepName: () => `${line.step} ${LINE_STEP[line.step]}`,
    };
    // FD: drukalarmen pas 30 s na de start van de blower
    pt.limits.gate = () => run(blower) && line.tBlow >= 30;
    return line;
  };
  const A = mkLine('A'), B = mkLine('B');
  const lines: [typeof A, typeof B] = [A, B];
  plant.state.add('limeUnit.lines', lines);

  // ── doseerregeling ──
  const fyAvg = { v: 0 };
  plant.state.add('limeUnit.fyAvg', fyAvg);
  plant.state.add('limeUnit.par', par);
  const fy = kit.ai('FY-16021', 'Theoretical lime demand (SR × stoichiometric HCl/SO2, 20 min average)', U.LSD, 'kg/h', 0, 400, [], () => fyAvg.v, 0, 5);
  const hcl = kit.ai('AI-16030', 'HCl after bag filter (OTS)', U.LSD, 'mg/Nm3', 0, 500, [W('WARNING', 'HI_ALM', 300)], () => emission(fgt.at.baghouse, 'HCl', fgt.cfg.inlet.o2Ref), 1, 20);
  const aic = kit.pid('AIC-16030', 'HCl emission controller → lime correction (50 % = no correction)', U.LSD, 'mg/Nm3', 0, 200, () => ok(hcl), [], { kp: 0.4, ti: 300, direct: true }, { sp: par.hclSp, out: 50, mode: 'AUTO' });
  const fi = kit.ai('FI-16021', 'Lime to reactor (OTS, sum lines A+B)', U.LSD, 'kg/h', 0, 300, [], () => 3600 * L.out.delivered, 0, 3);
  const fic = kit.pid('FIC-16021', 'Lime dosing mass flow → dosing screw speed', U.LSD, 'kg/h', 0, 300, () => ok(fi), [], { kp: 0.2, ti: 20, direct: false, ff: () => (100 * fic.sp) / 300 }, { sp: 60, out: 20, mode: 'CAS' });
  fic.casSpProvider = () => Math.max(0, fyAvg.v + ((aic.out - 50) / 50) * par.range);
  aic.track = () => (fic.actual === 'CAS' ? null : 50);

  // ── LSD-hoofdlogica ──
  /** minimale looptijd van de bodemvibrator na een start [s] */
  const VIB_MIN_RUN = 180;
  const S = plant.state.add('limeUnit', { selection: 'A' as LsdLineId, started: false, hopperT: 0, vibRun: 0, aerT: 0, idfDownT: 0, lsfT: 0 });
  const alarmDef = (param: string, text: string, prio: 'WARNING' | 'CRITICAL'): AlarmDef => ({ module: 'LSD-16', param, description: text, unit: U.LSD, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: prio });
  const AL = {
    failA: alarmDef('LINE_A_FAILED', 'LSD line A failed', 'WARNING'),
    failB: alarmDef('LINE_B_FAILED', 'LSD line B failed', 'WARNING'),
    none: alarmDef('NO_LIME', 'No lime dosing', 'CRITICAL'),
    block: alarmDef('BLOCKAGE', 'LSD lime (T-16001) blockage', 'WARNING'),
    obsA: alarmDef('OBSTR_A', 'Partial obstruction transport line A', 'WARNING'),
    obsB: alarmDef('OBSTR_B', 'Partial obstruction transport line B', 'WARNING'),
  };
  const other = (l: typeof A): typeof A => (l === A ? B : A);
  const startBlock = (l: typeof A): string | null => {
    if (l.failed) return `line ${l.id} failed – RESET first`;
    if (!env.idfRunning()) return 'ID fan not running';
    const bad = [l.blower, l.rotary, l.screw, l.ejector].find((d) => d.target === 'OOS' || d.blockOn);
    if (bad) return `${bad.tag} not available`;
    return null;
  };
  const cas = (ds: DiscreteDevice[], v: 0 | 1): void => { for (const d of ds) if (d.target === 'CAS') d.casSp = v; else if (v === 1) d.casCommand(1); };
  const lineFault = (l: typeof A): string | null => {
    if (l.step < 2 || l.step === 8) return null;
    if (l.blower.blockOn) return `blower M-16025${l.id} alarm`;
    if (l.rotary.blockOn) return `rotary valve M-16023${l.id} alarm`;
    if (l.screw.blockOn) return `dosing screw M-16022${l.id} alarm`;
    if (l.tSal > 10) return `rotary valve rotation alarm SAL-16023${l.id}`;
    if (l.tP > 30) return `transport air pressure HH/LL (PIAS-16029${l.id})`;
    if (S.idfDownT > 10) return 'ID fan not running';
    if (l.ejector.failActive) return `feedback error valve HV-16028${l.id}`;
    return null;
  };
  const stopLine = (l: typeof A, hard = false): void => {
    if (hard) { cas([l.screw, l.rotary, l.ejector, l.blower], 0); l.step = 0; l.t = 0; return; }
    if (l.step >= 2 && l.step <= 7) { l.step = 8; l.t = 0; }
  };
  const stepLine = (l: typeof A, dt: number, supervise: boolean): void => {
    l.t += dt;
    l.tBlow = run(l.blower) ? l.tBlow + dt : 0;
    const p = l.pt.pv;
    l.tSal = l.rotary.sp === 1 && l.rotary.position > 0.9 && !L.out.lines[l === A ? 0 : 1].turning ? l.tSal + dt : 0;
    l.tP = l.step >= 4 && l.step <= 7 && l.tBlow > 30 && (p > P.HH || p < P.LL) ? l.tP + dt : 0;
    const go = (s: LineStep): void => { l.step = s; l.t = 0; };
    switch (l.step) {
      case 0: cas([l.screw, l.rotary, l.ejector, l.blower], 0); go(1); break;
      case 1: cas([l.screw, l.rotary, l.ejector, l.blower], 0); break;
      case 2: cas([l.blower], 1); if (run(l.blower) && l.t > 5 && p > P.L) go(4); break;
      case 4: cas([l.blower, l.ejector, l.rotary], 1); if (run(l.rotary) && l.ejector.position > 0.9) go(5); break;
      case 5: cas([l.blower, l.ejector, l.rotary, l.screw], 1); if (run(l.screw)) go(6); break;
      case 6: cas([l.blower, l.ejector, l.rotary, l.screw], 1); if (ls10.pv > 0.5) go(7); break;
      case 7: cas([l.blower, l.ejector, l.rotary, l.screw], 1); break;
      case 8:
        cas([l.screw], 0);
        if (l.t > 60 && !run(l.screw)) { cas([l.rotary, l.ejector], 0); if (l.t > 90) { cas([l.blower], 0); go(1); } }
        break;
    }
    // gedeeltelijke verstopping (FD "Alarms"): draaischuif 60 s stil, herstart na 20 s of alarm
    if (l.step >= 4 && l.step <= 7) {
      l.tObs += dt;
      if (l.obstruction === 0 && p > P.H) { l.obstruction = 1; l.tObs = 0; }
      else if (l.obstruction === 1 && l.tObs >= 60) { l.obstruction = p > P.H ? 3 : 2; l.tObs = 0; }
      else if (l.obstruction === 2 && l.tObs >= 20) { l.obstruction = 0; l.tObs = 0; }
      else if (l.obstruction === 3 && p <= P.H) { l.obstruction = 2; l.tObs = 0; }
      if (l.obstruction) { if (l.rotary.target === 'CAS') l.rotary.casSp = 0; if (l.screw.target === 'CAS') l.screw.casSp = 0; }
    } else l.obstruction = 0;
    // lijnfout → omschakelen
    if (!supervise) { l.tP = 0; l.tSal = 0; l.obstruction = 0; }
    const f = supervise ? lineFault(l) : null;
    if (f && !l.failed) {
      l.failed = true; l.failText = f;
      stopLine(l, true);
      const o = other(l);
      if (!o.failed && S.started) { S.selection = o.id; if (o.step <= 1 && !startBlock(o)) { o.step = 2; o.t = 0; } }
    }
  };

  const api: LimeUnit = {
    name: 'LIME-CTRL',
    description: 'Kalkopslag en -dosering LSD/LSF',
    lines: [A, B],
    get selection() { return S.selection; },
    fic, aic, par,
    start() {
      const l = S.selection === 'A' ? A : B;
      const sb = startBlock(l);
      if (sb) return { ok: false, reason: `LSD line ${l.id}: ${sb}` };
      S.started = true;
      if (l.step <= 1) { l.step = 2; l.t = 0; }
      return { ok: true };
    },
    stop() { S.started = false; for (const l of lines) stopLine(l); },
    forcedStop() { S.started = false; for (const l of lines) stopLine(l, true); },
    select(id) {
      if (id === S.selection) return { ok: true };
      const n = id === 'A' ? A : B, o = other(n);
      if (S.started) {
        const sb = startBlock(n);
        if (sb) return { ok: false, reason: `LSD line ${id}: ${sb}` };
        stopLine(o); n.step = 2; n.t = 0;
      }
      S.selection = id;
      return { ok: true };
    },
    resetFailures() { for (const l of lines) { l.failed = false; l.failText = ''; } },
    get running() { return lines.some((l) => l.step >= 5 && l.step <= 7); },
    screwSpeed() { const l = lines.find((x) => x.step >= 5 && x.step <= 7); return l && run(l.screw) ? fic.out / 100 : 0; },
    status() {
      const l = S.selection === 'A' ? A : B;
      const s = `${S.started ? 'STARTED' : 'STOPPED'} · line ${l.id} step ${l.stepName()}`;
      return l.obstruction ? `${s} – partial obstruction` : s;
    },
    lsf: {
      step: 0, lamp: 'red',
      start() {
        if (lshh.pv > 0.5) return { ok: false, reason: 'Lime silo level HH (LSHH-16004)' };
        if (api.lsf.step === 0) { api.lsf.step = 1; S.lsfT = 0; }
        return { ok: true };
      },
      stop() { if (api.lsf.step === 1 || api.lsf.step === 2) { api.lsf.step = 3; S.lsfT = 0; } },
      status() { return `${api.lsf.step} ${['Initialisation', 'Release cleaning controller & open pinch valve', 'LSF released (filling)', 'Stop LSF'][api.lsf.step]} · lamp ${api.lsf.lamp.toUpperCase()}`; },
    },
    truckArrives() { L.truckArrives(); },
    pre(dt) {
      const supervise = ports.supervise?.() ?? true;
      S.idfDownT = env.idfRunning() || !supervise ? 0 : S.idfDownT + dt;
      // theoretische behoefte: 20-min gemiddelde van de zuurlast aan de FGT-inlaat
      const n = fgt.at.inlet.n;
      const need = par.sr * 74.093 * (Math.max(0, n[I.HCl]) / 2 + Math.max(0, n[I.SO2])) * 3600;
      fyAvg.v += (need - fyAvg.v) * Math.min(1, dt / 1200);
      for (const l of lines) stepLine(l, dt, supervise);
      // regelaar alleen actief in stap 7 (doseerregeling); anders vast toerental 10 Hz ≈ 20 %
      const dosing = lines.some((l) => l.step === 7);
      if (!dosing && fic.target !== 'MAN') { fic.out = fic.ix = 20; }
      // trechtervulling
      const hopperReq = S.started && lines.some((l) => l.step >= 6 && l.step <= 7);
      const empty = ls10.pv < 0.5;
      S.hopperT = hopperReq && empty ? S.hopperT + dt : 0;
      // vibrator: start op "leeg", daarna minimale looptijd (geen aan/uit op het laagniveau)
      const vibRun = Number(S.vibRun) || 0;
      S.vibRun = hopperReq && (empty || (vibRun > 0 && vibRun < VIB_MIN_RUN)) ? vibRun + dt : 0;
      const fill = S.vibRun > 0;
      S.aerT = (S.aerT + dt) % 10;
      if (vib.target === 'CAS' || vib.target === 'AUTO') { if (vib.target !== 'CAS') vib.casCommand(0); vib.casSp = fill ? 1 : 0; }
      if (aer.target === 'CAS' || aer.target === 'AUTO') { if (aer.target !== 'CAS') aer.casCommand(0); aer.casSp = fill && S.aerT < 2 ? 1 : 0; }
      // LSF
      S.lsfT += dt;
      const lsf = api.lsf;
      if (lsf.step === 1) { pinch.casCommand(1); if (pinch.position > 0.9) { lsf.step = 2; S.lsfT = 0; } }
      else if (lsf.step === 2) {
        lsf.lamp = 'green';
        if (L.out.siloPct > 95 || L.out.siloKg > 0.98 * cfg.siloCap || S.lsfT > 3600 || lshh.pv > 0.5) { lsf.step = 3; S.lsfT = 0; }
      } else if (lsf.step === 3) { lsf.lamp = 'orange'; pinch.casCommand(0); if (S.lsfT > 120) { lsf.step = 0; lsf.lamp = 'red'; } }
      else { lsf.lamp = 'red'; if (pinch.target === 'CAS') pinch.casSp = 0; }
      // model
      const li = L.inputs;
      li.vibrator = run(vib); li.guillotine = guil.position > 0.9; li.aeration = aer.position > 0.5; li.pinch = pinch.position > 0.9;
      lines.forEach((l, k) => {
        const m = li.lines[k];
        m.blower = run(l.blower); m.ejector = l.ejector.position > 0.9; m.rotary = run(l.rotary); m.screw = run(l.screw);
        m.speed = fic.out / 100;
      });
      // alarmen
      plant.alarms.set(AL.failA, A.failed, `LSD line A failed – ${A.failText}`, null);
      plant.alarms.set(AL.failB, B.failed, `LSD line B failed – ${B.failText}`, null);
      plant.alarms.set(AL.none, S.started && A.failed && B.failed, 'No lime dosing – both lines failed', null);
      plant.alarms.set(AL.block, S.hopperT > 180, 'LSD lime (T-16001) blockage – no product in the dosing hopper', null);
      plant.alarms.set(AL.obsA, A.obstruction === 3, 'Partial obstruction transport line A (PIAS-16029A > H)', null);
      plant.alarms.set(AL.obsB, B.obstruction === 3, 'Partial obstruction transport line B (PIAS-16029B > H)', null);
    },
    initHot() {
      L.init(18000, 0.7);
      S.started = true; S.selection = 'A';
      for (const l of lines) { l.failed = false; l.obstruction = 0; }
      A.step = 7; A.t = 100; B.step = 1;
      for (const d of [A.blower, A.ejector, A.rotary, A.screw]) { d.casCommand(1); d.sp = 1; d.position = 1; }
      for (const d of [B.blower, B.ejector, B.rotary, B.screw, vib, aer, pinch]) { d.casCommand(0); d.sp = 0; d.position = 0; }
      const n = fgt.at.inlet.n;
      fyAvg.v = par.sr * 74.093 * (Math.max(0, n[I.HCl]) / 2 + Math.max(0, n[I.SO2])) * 3600 || 60;
      fic.setMode('CAS'); fic.sp = fyAvg.v; fic.out = fic.ix = Math.min(100, (100 * fyAvg.v) / 300);
      aic.out = aic.ix = 50;
      api.lsf.step = 0; api.lsf.lamp = 'red';
    },
    initCold() {
      L.init(15000, 0.5);
      S.started = false; S.selection = 'A';
      for (const l of lines) { l.failed = false; l.obstruction = 0; l.step = 1; }
      for (const d of [A.blower, A.ejector, A.rotary, A.screw, B.blower, B.ejector, B.rotary, B.screw, vib, aer, pinch]) { d.casCommand(0); d.sp = 0; d.position = 0; }
      fyAvg.v = 0; fic.out = fic.ix = 20; aic.out = aic.ix = 50;
      api.lsf.step = 0; api.lsf.lamp = 'red';
    },
    get devices() { return [A.blower, A.ejector, A.rotary, A.screw, B.blower, B.ejector, B.rotary, B.screw, vib, aer, pinch]; },
    units: {
      lsd: ['M-16020', 'HV-16008', 'HV-16006', 'LT-16003', 'WT-16005', 'LSHH-16004', 'LS-16010', 'FY-16021', 'AI-16030', 'AIC-16030', 'FI-16021', 'FIC-16021',
        ...(['A', 'B'] as const).flatMap((x) => [`M-16025${x}`, `HV-16028${x}`, `M-16023${x}`, `M-16022${x}`, `PIAS-16029${x}`, `SAL-16023${x}`, `FI-16022${x}`])],
      lsf: ['HV-16001', 'MO-16021'],
    },
  };
  const pinch = kit.dc('HV-16001', 'Truck loading pinch valve lime silo (LSF)', U.LSF, 'VALVE', VALVE_CFG, 0);
  kit.cond(pinch, 'LSHH', 'Lime silo level HH (LSHH-16004)', () => lshh.pv > 0.5);
  kit.ai('MO-16021', 'Lime silo filter cleaning controller release', U.LSF, '-', 0, 1, [], () => sw(api.lsf.step >= 1), 0, 1);
  return api;
}
