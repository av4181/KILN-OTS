/**
 * DCS-configuratie van de rookgasreiniging (SANO-referentie, sectie 46; de SANO-P&ID's 0193/0194/0195 zijn niet
 * beschikbaar, dus de tags zijn OTS-tags in SANO-stijl).
 *
 * Gaskoeltoren Q-46000
 *   TICAS-46001  uitlaattemperatuur (mediaan TT-46001A/B/C, 2oo3) → waterdebiet over de lansen in dienst (FCV per lans)
 *                verstuivingslucht in vaste verhouding (FFIC-46015, ALR)
 *   XV-46021     noodwater (FC): opent automatisch bij TICAS-46001 > 250 °C of bij waterverlies boven 230 °C en
 *                blijft open tot < 210 °C met lanswater
 * Droge reactor R-46001
 *   FIC-46030 kalkhydraat [kg/h], FIC-46031 bicarbonaat [kg/h] in CAS van AIC-46032 (SOx na het doekenfilter),
 *   FIC-46033 actieve kool [kg/h]
 * Doekenfilter F-46001
 *   PDIA-46040 ΔP → reinigingssequencer (pulse-jet, start/stop), XV-46051…56 compartimenten (in- en uitlaatklep),
 *   M-46071…76 draaisluizen, AIA-46043 stof na het filter
 * Quench Q46001 / scrubber C46002
 *   P-46101A/B quenchpompen, P-46102A/B scrubberpompen, TICAS-46100 quenchuitlaat (2oo3) – XV-46103 noodwater
 *                (automatisch bij > 85 °C of zodra geen quenchpomp meer loopt)
 *   AIC-46110 pH → NaOH, AIC-46111 redox → NaHSO3, AIC-46112 geleidbaarheid → spui, LIC-46113 sumpniveau → onthard water
 *   LIC-46120 buffertank → industriewater, FIC-46121 recirculatie spui → gaskoeltoren
 * Schouw: CEMS AI-46201… (mg/Nm³ droog, 7 % O2)
 *
 * SIS-trips naar de noodschoorsteen (via de SCC-vrijgave, zoals de ketelbeveiliging):
 *   quenchuitlaat > 95 °C (FRP) 2oo3 gedurende 10 s;  inlaat doekenfilter > 260 °C (PTFE) gedurende 30 s.
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import { PulseSequencer } from '../model/control/pulseSequencer';
import { emission, type FgtTrain, type FlueStream, quenchWater } from '../model/process/fgt/index';
import { MOTOR_CFG, VALVE_CFG, W, dcsKit, med3 } from './dcsKit';

export const FGT_SIS = { quenchTHH: 95, bhfTHH: 260, gctEmergency: 250, quenchEmergency: 85 };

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
  buffer: Pid;
  recycle: Pid;
  seq: PulseSequencer;
  quenchPumps: [DiscreteDevice, DiscreteDevice];
  scrubberPumps: [DiscreteDevice, DiscreteDevice];
  trip(): string | null;
  pre(dt: number): void;
  /** begintoestand warm: fysica laten inlopen met de regelingen (zonder plant-tick) en de PID's stootvrij zetten */
  initHot(gas: { n: ArrayLike<number>; t: number; p?: number }): void;
  /** begintoestand koud: alles op omgevingstemperatuur, pompen en regelingen klaar */
  initCold(tAmb: number): void;
  units: { gct: string[]; reactor: string[]; bhf: string[]; scrubber: string[]; cems: string[] };
}

export function buildFgtUnit(plant: Plant, fgt: FgtTrain): FgtUnit {
  const kit = dcsKit(plant);
  const U = { GCT: 'Q-46000', R: 'R-46001', F: 'F-46001', S: 'C46002', CEMS: 'CEMS-46' };
  const ok = (a: AnalogInput): { pv: number; status: 'GOOD' | 'BAD' } => ({ pv: a.pv, status: a.status === 'GOOD' ? 'GOOD' : 'BAD' });
  const c = fgt.cfg;
  const g = fgt.gct, r = fgt.reactor, b = fgt.baghouse, s = fgt.scrubber, buf = fgt.buffer;
  const o2 = c.inlet.o2Ref;
  const flowing = (): boolean => fgt.at.inlet.n.reduce((a: number, x: number) => a + x, 0) > 0.05 && fgt.at.inlet.t > 60;

  // ── gaskoeltoren ──
  const tt = ['A', 'B', 'C'].map((x, k) => kit.ai(`TT-46001${x}`, `GCT outlet temperature (TT-46001${x})`, U.GCT, 'degC', 0, 400, [], () => g.out.tOut + (k - 1) * 0.3, 1, 3));
  const tGct = kit.ai('TIAS-46001', 'GCT outlet temperature 2oo3 (median)', U.GCT, 'degC', 0, 400, [W('WARNING', 'HI_ALM', 210), W('CRITICAL', 'HI_HI_ALM', 230), W('WARNING', 'LO_ALM', 175)], () => med3(tt[0].pv, tt[1].pv, tt[2].pv), 1, 0.5);
  tGct.limits.gate = flowing;
  const wMax = c.gct.lanceWaterMax * c.gct.lances;
  const tic = kit.pid('TICAS-46001', 'GCT outlet temperature → lance water (FCV-46011…14)', U.GCT, 'degC', 100, 300, () => ok(tGct), [], { kp: 0.3, ti: 40, direct: true }, { sp: 195, out: 0, mode: 'AUTO' });
  kit.ai('FI-46010', 'GCT total lance water (FT-46010)', U.GCT, 't/h', 0, 10, [], () => 3.6 * g.out.water, 2, 2);
  kit.ai('TI-46002', 'GCT temperature top (TT-46002)', U.GCT, 'degC', 0, 450, [], () => g.out.tCells[0], 0, 3);
  kit.ai('TI-46003', 'GCT temperature middle (TT-46003)', U.GCT, 'degC', 0, 450, [], () => g.out.tCells[Math.floor(c.gct.cells / 2)], 0, 3);
  kit.ai('TI-46004', 'GCT temperature bottom (TT-46004)', U.GCT, 'degC', 0, 450, [], () => g.out.tCells[c.gct.cells - 1], 0, 3);
  kit.ai('TI-46005', 'GCT wall temperature bottom cone (TT-46005)', U.GCT, 'degC', 0, 300, [W('WARNING', 'LO_ALM', 160)], () => g.out.tWall[c.gct.cells - 1], 0, 30)
    .limits.gate = flowing;
  kit.ai('TDI-46006', 'GCT wall margin to acid dew point (OTS)', U.GCT, 'K', -50, 150, [W('WARNING', 'LO_ALM', 10)], () => g.out.wallMargin, 0, 30)
    .limits.gate = flowing;
  kit.ai('LIA-46008', 'GCT wet bottom detection (OTS, water to hopper)', U.GCT, 'kg/h', 0, 2000, [W('WARNING', 'HI_ALM', 20)], () => 3600 * g.out.wetBottom, 0, 10);
  kit.ai('DI-46015', 'Atomisation D32 lance 1 (OTS)', U.GCT, 'um', 0, 400, [W('WARNING', 'HI_ALM', 50)], () => g.out.d32[0], 0, 5)
    .limits.gate = () => g.out.water > 0.05;
  kit.ai('PDI-46007', 'GCT differential pressure (PDT-46007)', U.GCT, 'mbar', 0, 20, [], () => g.out.dp / 100, 1, 2);
  const xvEm = kit.dc('XV-46021', 'GCT emergency water (FC, emergency tank)', U.GCT, 'VALVE', VALVE_CFG, 0);
  const alr = c.gct.alrRef;

  // ── droge reactor ──
  const feeder = (tag: string, desc: string, max: number, sp: number, mode: 'AUTO' | 'CAS' = 'AUTO') => {
    let fb = 0;
    const a = kit.ai(`FI${tag.slice(3)}`, `${desc} – feeder (WT)`, U.R, 'kg/h', 0, max, [], () => fb, 0, 1);
    const p = kit.pid(tag, `${desc} [kg/h]`, U.R, 'kg/h', 0, max, () => ok(a), [], { kp: 0.3, ti: 8, direct: false }, { sp, out: (100 * sp) / max, mode });
    return { p, set: (v: number) => (fb = v) };
  };
  const lime = feeder('FIC-46030', 'Hydrated lime Ca(OH)2 to dry reactor', 800, 60);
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
  const pdi = kit.ai('PDIA-46040', 'Bag filter differential pressure (PDT-46040)', U.F, 'mbar', 0, 40, [W('WARNING', 'HI_ALM', 20), W('CRITICAL', 'HI_HI_ALM', 25)], () => b.out.dp / 100, 1, 2);
  const tBhf = kit.ai('TIAS-46041', 'Bag filter inlet temperature (TT-46041)', U.F, 'degC', 0, 350, [W('WARNING', 'HI_ALM', 220), W('CRITICAL', 'HI_HI_ALM', 240), W('WARNING', 'LO_ALM', 150)], () => r.out.tOut, 1, 3);
  tBhf.limits.gate = flowing;
  kit.ai('TI-46042', 'Bag filter outlet temperature (TT-46042)', U.F, 'degC', 0, 350, [], () => b.out.tOut, 1, 3);
  kit.ai('AIA-46043', 'Dust after bag filter (triboelectric, mg/Nm3 7% O2)', U.F, 'mg/Nm3', 0, 50, [W('WARNING', 'HI_ALM', 10), W('CRITICAL', 'HI_HI_ALM', 20)], () => emission(fgt.at.baghouse, 'dust', o2), 1, 10);
  kit.ai('FI-46044', 'Filtration velocity (OTS)', U.F, 'm/min', 0, 1.5, [W('WARNING', 'HI_ALM', 0.8)], () => b.out.velocity, 2, 10);
  const comp = Array.from({ length: N }, (_, k) => kit.dc(`XV-4605${k + 1}`, `Bag filter compartment ${k + 1} inlet/outlet dampers`, U.F, 'VALVE', VALVE_CFG, 1));
  const rot = Array.from({ length: N }, (_, k) => kit.dc(`M-4607${k + 1}`, `Hopper ${k + 1} rotary valve`, U.F, 'MOTOR', MOTOR_CFG, 1));
  Array.from({ length: N }, (_, k) => kit.ai(`LIA-4606${k + 1}`, `Hopper ${k + 1} level`, U.F, '%', 0, 100, [W('WARNING', 'HI_ALM', 70)], () => b.out.hopperLevel[k], 0, 10));
  Array.from({ length: N }, (_, k) => kit.ai(`TI-4608${k + 1}`, `Compartment ${k + 1} casing temperature`, U.F, 'degC', 0, 300, [W('WARNING', 'LO_ALM', 140)], () => b.out.tShell[k], 0, 30)
    .limits.gate = flowing);
  const seq = new PulseSequencer({ compartments: N, rows: c.baghouse.rows, dpStart: 1500, dpStop: 1300, spacing: 10, interval: 1800 }, (k, rr) => b.pulse(k, rr), () => pdi.pv * 100, (k) => b.compartmentsInService[k]);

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
  const aBl = kit.ai('LT-46120', 'Blowdown buffer tank level (LT-46120)', U.S, '%', 0, 100, [W('WARNING', 'LO_ALM', 20), W('WARNING', 'HI_ALM', 90)], () => buf.out.level, 0, 5);
  const buffer = kit.pid('LIC-46120', 'Buffer tank level → industrial water (FCV-46120)', U.S, '%', 0, 100, () => ok(aBl), [], { kp: 2, ti: 300, direct: false }, { sp: 50, out: 10, mode: 'AUTO' });
  const aRec = kit.ai('FI-46121', 'Blowdown recycle to GCT (FT-46121)', U.S, 't/h', 0, 6, [], () => 3.6 * buf.out.recycle, 2, 2);
  const recycle = kit.pid('FIC-46121', 'Blowdown recycle to GCT (FCV-46121)', U.S, 't/h', 0, 6, () => ok(aRec), [], { kp: 0.3, ti: 10, direct: false }, { sp: 1.8, out: 33, mode: 'AUTO' });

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
  let gctEm = false;
  const votesQ = (): number => tq.filter((a) => a.pv > FGT_SIS.quenchTHH).length;
  const trip = (): string | null => {
    if (tQhh >= 10) return 'FGT: quench outlet > 95 °C (FRP, 2oo3)';
    if (tBhh >= 30) return 'FGT: bag filter inlet > 260 °C (PTFE)';
    return null;
  };

  const run = (d: DiscreteDevice): boolean => d.position > 0.9 && !d.blockOn;
  const write = (dt: number): void => {
    // gaskoeltoren: water over de lansen in dienst, lucht in verhouding
    const w = (tic.out / 100) * wMax;
    // verstuivingslucht in verhouding tot alle vloeistof door de lansen (lanswater + gerecirculeerde spui)
    const liq = w + buf.out.recycle;
    for (let k = 0; k < c.gct.lances; k++) { g.inputs.lanceWater[k] = w / c.gct.lances; g.inputs.lanceAir[k] = (alr * liq) / c.gct.lances; }
    // noodwater GCT: opent automatisch en blijft open tot de temperatuur terug onder 210 °C is én er weer lanswater is
    const lostWater = g.out.tOut > 230 && w < 0.05 * wMax && flowing();
    if (g.out.tOut > FGT_SIS.gctEmergency || lostWater) gctEm = true;
    else if (gctEm && g.out.tOut < 210 && w > 0.05 * wMax) gctEm = false;
    g.inputs.emergency = xvEm.position > 0.5 || gctEm ? 1 : 0;
    // reagentia (doseerschroef volgt de uitgang)
    lime.set((lime.p.out / 100) * 800); bic.set((bic.p.out / 100) * 1200); carbon.set((carbon.p.out / 100) * 20);
    r.inputs.lime = (lime.p.out / 100) * 800 / 3600;
    r.inputs.bicarb = (bic.p.out / 100) * 1200 / 3600;
    r.inputs.carbon = (carbon.p.out / 100) * 20 / 3600;
    r.inputs.airLime = 0.12; r.inputs.airBicarb = 0.15;
    // filter
    for (let k = 0; k < N; k++) { const on = comp[k].position > 0.5; b.inputs.inlet[k] = on; b.inputs.outlet[k] = on; b.inputs.discharge[k] = run(rot[k]); }
    seq.step(dt);
    // quench / scrubber
    const nq = quenchPumps.filter(run).length, ns = scrubberPumps.filter(run).length;
    s.inputs.quenchFlow = nq > 0 ? 16 : 0;
    s.inputs.scrubberFlow = ns > 0 ? 56 : 0;
    // noodwater: handmatig, bij hoge quenchtemperatuur, of meteen als er geen quenchpomp meer loopt terwijl er heet gas komt
    const noPump = nq === 0 && fgt.at.baghouse.t > 100 && flowing();
    s.inputs.emergency = xvQem.position > 0.5 || noPump || s.out.tQuenchOut > FGT_SIS.quenchEmergency ? 1 : 0;
    s.inputs.naoh = ph.out / 100; s.inputs.bisulfite = orp.out / 100; s.inputs.blowdown = cond.out / 100; s.inputs.makeup = level.out / 100;
    buf.inputs.makeup = buffer.out / 100; buf.inputs.recycle = recycle.out / 100;
    tQhh = votesQ() >= 2 ? tQhh + dt : 0;
    tBhh = tBhf.pv > FGT_SIS.bhfTHH ? tBhh + dt : 0;
  };

  /** eenvoudige PI voor de inloop van de begintoestand (zonder plant-tick) */
  const pi = (p: Pid, pv: number, dt: number, kp: number, ti: number, direct: boolean, ff = 0): void => {
    const e = (direct ? pv - p.sp : p.sp - pv) / p.span * 100;
    p.ix = Math.min(100, Math.max(0, p.ix + (kp * e * dt) / ti));
    p.out = Math.min(100, Math.max(0, kp * e + p.ix + ff));
  };

  return {
    tic, limeFic: lime.p, bicFic: bic.p, soxAic, carbonFic: carbon.p, ph, orp, cond, level, buffer, recycle, seq, quenchPumps, scrubberPumps,
    trip,
    pre: (dt: number) => write(dt),
    initHot(gas) {
      g.init(195, 190);
      b.init(185, { ash: 0.25, Na2CO3: 0.05, NaCl: 0.1, Na2SO4: 0.1, CaOH2: 0.01 });
      s.init(64, { Na: 1.2, Cl: 1.0, S6: 0.08, S4: 0.004, F: 0.02 });
      buf.M = c.buffer.volume * 500;
      // feedforward vertrekpunt
      const inl = fgtInletOf(fgt, gas);
      tic.out = tic.ix = (100 * quenchWater(inl, 195, 20, alr * 0.8)) / wMax;
      for (let k = 0; k < 900; k++) {
        const dt = 2;
        fgt.stepGas(dt, gas);
        pi(tic, g.out.tOut, dt, 0.3, 40, true);
        pi(soxAic, emission(fgt.at.baghouse, 'SOx', o2), dt, 0.5, 240, true);
        bic.p.sp = (soxAic.out / 100) * 1200; bic.p.out = bic.p.ix = (100 * bic.p.sp) / 1200;
        pi(ph, s.out.pH, dt, 2, 300, false);
        pi(orp, s.out.orp, dt, 1, 600, true);
        pi(cond, s.out.kappa, dt, 3, 600, true);
        pi(level, s.out.level, dt, 4, 600, false);
        pi(buffer, buf.out.level, dt, 2, 300, false);
        recycle.out = recycle.ix = 33;
        write(dt);
      }
      tQhh = 0; tBhh = 0; gctEm = false;
    },
    initCold(tAmb: number) {
      g.init(tAmb, tAmb);
      b.init(tAmb);
      s.init(tAmb, {});
      buf.M = c.buffer.volume * 500;
      tic.out = tic.ix = 0;
      soxAic.out = soxAic.ix = 0;
      bic.p.sp = 0; bic.p.out = bic.p.ix = 0;
      for (const p of [ph, orp, cond]) { p.out = p.ix = 0; }
      write(1);
    },
    units: {
      gct: ['TT-46001A', 'TT-46001B', 'TT-46001C', 'TIAS-46001', 'TICAS-46001', 'FI-46010', 'TI-46002', 'TI-46003', 'TI-46004', 'TI-46005', 'TDI-46006', 'LIA-46008', 'DI-46015', 'PDI-46007', 'XV-46021'],
      reactor: ['FIC-46030', 'FI-46030', 'FIC-46031', 'FI-46031', 'FIC-46033', 'FI-46033', 'AI-46032', 'AIC-46032', 'TI-46034', 'AI-46035', 'AI-46036'],
      bhf: ['PDIA-46040', 'TIAS-46041', 'TI-46042', 'AIA-46043', 'FI-46044', ...comp.map((d) => d.tag), ...rot.map((d) => d.tag), ...Array.from({ length: N }, (_, k) => `LIA-4606${k + 1}`), ...Array.from({ length: N }, (_, k) => `TI-4608${k + 1}`)],
      scrubber: ['P-46101A', 'P-46101B', 'P-46102A', 'P-46102B', 'TT-46100A', 'TT-46100B', 'TT-46100C', 'TIAS-46100', 'XV-46103', 'AI-46110', 'AIC-46110', 'AI-46111', 'AIC-46111', 'AI-46112', 'AIC-46112', 'LT-46113', 'LIC-46113', 'TI-46115', 'PDI-46114', 'TI-46116', 'FI-46117', 'LT-46120', 'LIC-46120', 'FI-46121', 'FIC-46121'],
      cems: [...cems.map((x) => x[0]), 'TI-46209', 'FI-46210'],
    },
  };
}

function fgtInletOf(fgt: FgtTrain, gas: { n: ArrayLike<number>; t: number; p?: number }): FlueStream {
  // zelfde aanvulling als FgtTrain.stepGas, zonder te stappen
  const n = Float64Array.from(gas.n);
  return { n, t: gas.t, p: gas.p ?? 1.0, tr: { SO3: 0, HBr: 0, Hg0: 0, Hg2: 0, PCDD: 0 }, s: { ...fgt.at.inlet.s }, liq: 0 };
}
