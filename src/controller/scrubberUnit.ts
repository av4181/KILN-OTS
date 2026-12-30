/**
 * GGH, quench en polishing scrubber:
 *
 *   E-12001 GGH1      ruw gas van het doekenfilter → T-12002; schoon gas van R-12001 → GGH2
 *                     TIA-12005 (schoon gas uit), PIA-12005 (ruw gas uit), PDIA-12002 (Δp ruwe zijde, t.o.v. PIAS-11009),
 *                     PIA-12009 / PDIA-12003 / PIAS-12010 (schone zijde)
 *   T-12002 quench    TIA-12001 inlaat; TICAS-12002/12003/12004 uitlaat → UY-12001 (2oo3) → UIC-12001 opent de
 *                     noodwaterkleppen XV-12001 / XV-12002 (FC) uit T-12001
 *   P-12002-A/B       scrubber quench pumps (zuigen uit de sump van R-12001) – FSA-12003 (H/L/SLL), PIAS-12003 (AL)
 *   R-12001           caustic scrubber (gepakte kolom, demister): PDIA-12007 pakking, PDIAS-12006 demister → spoeling XV-12003,
 *                     PIA-12008, LICAS-12004 sumpniveau → XV-12004 (FC) industriewater, LSL-12003 (pompbeveiliging)
 *   P-12001-A/B       caustic scrubber pumps – FIA-12004; AT-12001/AT-12004 pH → AICA-12004 → NaOH-pomp (*                     FIA-12002); AT-12002 geleidbaarheid → AIC-12002 → FIC-12005 (FIT-12005/FCV-12005, noot 3: binnen een
 *                     minimum- en maximumdebiet) spui naar de blowdown water holding tank
 *   T-12001           noodwatertank onder perslucht (V-12101, PIAS-12011), LIAS-12002, LSL-12001, vullen via V-12401
 *
 * OTS-keuzes: de lokale manometers PI-12001A/B en PI-12002A/B staan niet in de DCS (PI-12001A/B bestaat al op P&ID).
 * Er is geen redoxregeling op deze P&ID: NaHSO3 blijft 0.
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import type { FgtTrain } from '../model/process/fgt/index';
import { MOTOR_CFG, VALVE_CFG, W, med3 } from './dcsKit';
import { CentrifugalPump } from '../model/process/devices/pump';
import type { ControlUnit, InitContext, UnitContext } from './unit';

export const SCRUB_SP = {
  quenchHH: 95, // FRP-trip 2oo3, 10 s
  emergencyOpen: 85, // UIC-12001 opent het noodwater
  emergencyClose: 70,
  levelSLL: 20, makeupOpen: 62, makeupClose: 72, // % van de overloop
  demisterS: 3.0, washEvery: 4 * 3600, washTime: 120, // mbar, s
  bdMin: 0.5, bdMax: 5, // m³/h (noot 3)
  quenchFlowSLL: 25, // m³/h
};

export interface ScrubberUnit extends ControlUnit {
  /** pompmodellen P-12002A/B (quench) en P-12001A/B (kolom): curve, NPSH uit de sump, storingen */
  pumpModels: CentrifugalPump[];
  quenchPumps: [DiscreteDevice, DiscreteDevice];
  scrubberPumps: [DiscreteDevice, DiscreteDevice];
  ph: Pid;
  cond: Pid;
  bdFic: Pid;
  xvEm: [DiscreteDevice, DiscreteDevice];
  xvWash: DiscreteDevice;
  xvMakeup: DiscreteDevice;
  vAir: DiscreteDevice;
  vRefill: DiscreteDevice;
  /** noodwater gevraagd door UIC-12001 (en de reden) */
  emergency: { active: boolean; reason: string };
  /** demisterspoeling: resterende tijd [s] en tijd sinds de laatste [s] */
  wash: { left: number; since: number };
  /** quenchuitlaat 2oo3 HH (FRP) → SIS-trip (null = geen) */
  trip(): string | null;
  /** C&E: noodwater niet beschikbaar */
  releaseBlock(): string | null;
  pre(dt: number): void;
  /** inloop zonder plant-tick: de regelaars meenemen */
  initStep(dt: number): void;
  initHot(): void;
  /** na de inloop: spui op het minimum (de inloop met vast ketelgas laat AIC-12002 opwinden) */
  endInit(): void;
  initCold(c: InitContext): void;
  modules: string[];
}

/** wat de wasser van de rest van de installatie nodig heeft */
export interface ScrubberPorts {
  /** er stroomt rookgas door de rookgasreiniging */
  gasFlowing: () => boolean;
}

export function buildScrubberUnit(ctx: UnitContext, proc: { fgt: FgtTrain }, ports: ScrubberPorts): ScrubberUnit {
  const { plant, kit } = ctx;
  const { fgt } = proc;
  const flowing = ports.gasFlowing;
  const U = 'R-12001';
  const s = fgt.scrubber, gh = fgt.ggh, tank = fgt.emTank, c = fgt.cfg;
  const ok = (a: AnalogInput): { pv: number; status: 'GOOD' | 'BAD' } => ({ pv: a.pv, status: a.status === 'GOOD' ? 'GOOD' : 'BAD' });
  const mbarg = (p: number): number => (p - 1.01325) * 1000;
  const RHO = 1050; // kg/m³ wasvloeistof (nominaal, voor het bereik van FIC-12005; de meting gebruikt s.out.rho)
  const mods: string[] = [];
  const ai = (...a: Parameters<typeof kit.ai>): AnalogInput => { mods.push(a[0]); return kit.ai(...a); };
  const dc = (...a: Parameters<typeof kit.dc>): DiscreteDevice => { mods.push(a[0]); return kit.dc(...a); };
  const pid = (...a: Parameters<typeof kit.pid>): Pid => { mods.push(a[0]); return kit.pid(...a); };

  // ── GGH1 E-12001 ──
  ai('TIA-12005', 'GGH1 clean gas outlet temperature → GGH2 (TT-12005)', U, 'degC', 0, 250, [W('WARNING', 'HI_ALM', 140), W('WARNING', 'LO_ALM', 85)], () => fgt.at.stack.t, 1, 5).limits.gate = flowing;
  ai('PIA-12005', 'GGH1 raw gas outlet pressure (PT-12005)', U, 'mbarg', -100, 20, [W('WARNING', 'HI_ALM', 0), W('WARNING', 'LO_ALM', -90)], () => mbarg(fgt.at.ggh.p), 1, 2);
  ai('PDIA-12002', 'GGH1 raw gas side differential pressure (PIAS-11009 → PT-12005)', U, 'mbar', 0, 30, [W('WARNING', 'HI_ALM', 12)], () => gh.out.dpHot / 100, 1, 2);
  ai('PIA-12009', 'GGH1 clean gas inlet pressure (PI-12009)', U, 'mbarg', -100, 20, [W('WARNING', 'LO_ALM', -100)], () => mbarg(fgt.at.scrubber.p), 1, 2);
  ai('PDIA-12003', 'GGH1 clean gas side differential pressure', U, 'mbar', 0, 30, [W('WARNING', 'HI_ALM', 12)], () => gh.out.dpCold / 100, 1, 2);
  ai('PIAS-12010', 'GGH1 clean gas outlet pressure (PT-12010)', U, 'mbarg', -100, 20, [W('WARNING', 'HI_ALM', 0), W('WARNING', 'LO_ALM', -110)], () => mbarg(fgt.at.stack.p), 1, 2);
  // ── quench T-12002 ──
  ai('TIA-12001', 'Scrubber quench inlet temperature (TT-12001)', U, 'degC', 0, 300, [W('WARNING', 'HI_ALM', 160)], () => fgt.at.ggh.t, 1, 3);
  const tq = (['TICAS-12002', 'TICAS-12003', 'TICAS-12004'] as const).map((tag, k) =>
    ai(tag, `Scrubber quench outlet temperature (TT-${tag.slice(6)})`, U, 'degC', 0, 250, [W('WARNING', 'HI_ALM', 75), W('CRITICAL', 'HI_HI_ALM', SCRUB_SP.quenchHH)], () => s.out.tQuenchOut + (k - 1) * 0.3, 1, 2));
  const uy = ai('UY-12001', 'Quench outlet temperature 2oo3 (median) → UIC-12001', U, 'degC', 0, 250, [W('WARNING', 'HI_ALM', 75), W('CRITICAL', 'HI_HI_ALM', SCRUB_SP.emergencyOpen)], () => med3(tq[0].pv, tq[1].pv, tq[2].pv), 1, 0.5);
  const quenchPumps: [DiscreteDevice, DiscreteDevice] = [
    dc('P-12002-A', 'Scrubber quench pump A (M-12002-A)', U, 'MOTOR', MOTOR_CFG, 1),
    dc('P-12002-B', 'Scrubber quench pump B (M-12002-B)', U, 'MOTOR', MOTOR_CFG, 0),
  ];
  const scrubberPumps: [DiscreteDevice, DiscreteDevice] = [
    dc('P-12001-A', 'Caustic scrubber pump A (M-12001-A)', U, 'MOTOR', MOTOR_CFG, 1),
    dc('P-12001-B', 'Caustic scrubber pump B (M-12001-B)', U, 'MOTOR', MOTOR_CFG, 0),
  ];
  const run = (d: DiscreteDevice): boolean => d.position > 0.9 && !d.blockOn;
  const mkPump = (tag: string, desc: string, qNom: number, hNom: number, npshr: number) =>
    new CentrifugalPump({ tag, description: desc, qNom, hNom, hShutoff: 1.25 * hNom, npshr, eff: 0.7 });
  const qPm = [mkPump('P-12002-A', 'Scrubber quench pump A', 58, 25, 2.5), mkPump('P-12002-B', 'Scrubber quench pump B', 58, 25, 2.5)];
  const sPm = [mkPump('P-12001-A', 'Caustic scrubber pump A', 200, 30, 3), mkPump('P-12001-B', 'Caustic scrubber pump B', 200, 30, 3)];
  /** NPSH beschikbaar uit de sump van R-12001: 1,5 m + 4 m × niveau */
  const npshaSump = (): number => 1.5 + (4 * s.out.levelPct) / 100;
  /** debietfactor van een pompgroep (de beste lopende pomp; zonder storing exact 1) */
  const groupFactor = (devs: DiscreteDevice[], pm: CentrifugalPump[], qTot: number): number => {
    const n = devs.filter(run).length;
    pm.forEach((p, k) => { p.running = run(devs[k]); p.q = n ? qTot / n : 0; p.npsha = npshaSump(); p.step(0); });
    const r = pm.filter((p) => p.running);
    return r.length ? Math.max(...r.map((p) => p.flowFactor)) : 0;
  };
  const nq = (): number => quenchPumps.filter(run).length;
  const ns = (): number => scrubberPumps.filter(run).length;
  const fq = ai('FSA-12003', 'Scrubber quench recirculation flow (FT-12003)', U, 'm3/h', 0, 100, [W('WARNING', 'HI_ALM', 75), W('WARNING', 'LO_ALM', 40), W('CRITICAL', 'LO_LO_ALM', SCRUB_SP.quenchFlowSLL)], () => (s.inputs.quenchFlow * 3600) / s.out.rho, 1, 2);
  ai('PIAS-12003', 'Scrubber quench pump discharge pressure (PT-12003)', U, 'barg', 0, 6, [W('WARNING', 'LO_ALM', 1.5)], () => (nq() ? 3.4 : 0.15 * (s.out.level ?? 0)), 2, 2);
  // ── R-12001 ──
  ai('FIA-12004', 'Caustic scrubber recirculation flow (FT-12004)', U, 'm3/h', 0, 300, [W('WARNING', 'HI_ALM', 240), W('WARNING', 'LO_ALM', 150)], () => (s.inputs.scrubberFlow * 3600) / s.out.rho, 0, 2);
  const lvl = ai('LICAS-12004', 'R-12001 sump level (LT-12004)', U, '%', 0, 100, [W('WARNING', 'HI_ALM', 85), W('WARNING', 'LO_ALM', 45), W('CRITICAL', 'LO_LO_ALM', SCRUB_SP.levelSLL)], () => s.out.levelPct, 1, 3);
  ai('LSL-12003', 'R-12001 sump level low (LS-12003)', U, '-', 0, 1, [W('CRITICAL', 'HI_ALM', 0.5)], () => (s.out.levelPct < SCRUB_SP.levelSLL ? 1 : 0), 0, 1);
  const pdDem = ai('PDIAS-12006', 'R-12001 demister differential pressure (PDT-12006)', U, 'mbar', 0, 10, [W('WARNING', 'HI_ALM', 4)], () => s.out.dpDemister / 100, 2, 3);
  ai('PDIA-12007', 'R-12001 packing differential pressure (PDT-12007)', U, 'mbar', 0, 30, [W('WARNING', 'HI_ALM', 15)], () => (s.out.dpColumn - s.out.dpDemister) / 100, 1, 3);
  ai('PIA-12008', 'R-12001 bottom pressure (PT-12008)', U, 'mbarg', -100, 20, [W('WARNING', 'HI_ALM', 0)], () => mbarg(fgt.at.ggh.p) - s.out.dpQuench / 100, 1, 2);
  const at1 = ai('AT-12001', 'Scrubber liquor pH (AT-12001)', U, 'pH', 0, 14, [], () => s.out.pH, 2, 20);
  const at4 = ai('AT-12004', 'Scrubber liquor pH (AT-12004)', U, 'pH', 0, 14, [], () => s.out.pH + 0.03, 2, 20);
  const ph = pid('AICA-12004', 'Scrubber pH (AT-12001 / AT-12004) → NaOH pump', U, 'pH', 0, 14, () => {
    const g = [at1, at4].filter((a) => a.status === 'GOOD');
    return g.length ? { pv: g.reduce((x, a) => x + a.pv, 0) / g.length, status: 'GOOD' } : { pv: at1.pv, status: 'BAD' };
  }, [W('WARNING', 'LO_ALM', 5.5), W('WARNING', 'HI_ALM', 8.5)], { kp: 2, ti: 300, direct: false }, { sp: 7, out: 10, mode: 'AUTO' });
  ai('FIA-12002', 'NaOH 25 % to the scrubber (FT-12002)', U, 'l/h', 0, 400, [W('WARNING', 'HI_ALM', 300)], () => (s.inputs.naoh * c.scrubber.dosing.naohMax * 3600) / 1.27, 0, 5);
  const aK = ai('AT-12002', 'Scrubber liquor conductivity (AT-12002)', U, 'mS/cm', 0, 200, [], () => s.out.kappa, 1, 20);
  const cond = pid('AIC-12002', 'Scrubber conductivity → blowdown flow FIC-12005 (cascade)', U, 'mS/cm', 0, 200, () => ok(aK), [W('WARNING', 'HI_ALM', 120), W('WARNING', 'LO_ALM', 20)], { kp: 3, ti: 600, direct: true }, { sp: 80, out: 0, mode: 'AUTO' });
  const bdMaxM3h = (c.scrubber.dosing.blowdownMax * 3600) / RHO;
  const bdFic = pid('FIC-12005', 'Scrubber blowdown to T-09002 (FIT-12005 → FCV-12005)', U, 'm3/h', 0, 6, () => ({ pv: (s.out.blowdown * (1 + s.out.tds) * 3600) / s.out.rho, status: 'GOOD' }), [W('WARNING', 'HI_ALM', 5.5), W('WARNING', 'LO_ALM', 0.3)], { kp: 0.4, ti: 8, direct: false }, { sp: 1, out: 20, mode: 'CAS' });
  // noot 3: spui binnen een minimum- en maximumdebiet
  bdFic.casSpProvider = () => SCRUB_SP.bdMin + (cond.out / 100) * (SCRUB_SP.bdMax - SCRUB_SP.bdMin);
  (bdFic.cfg as { ff?: () => number }).ff = () => (100 * bdFic.sp) / bdMaxM3h;
  // ── kleppen ──
  const xvEm: [DiscreteDevice, DiscreteDevice] = [
    dc('XV-12001', 'Emergency water T-12001 → quench, valve 1 (FC)', U, 'VALVE', VALVE_CFG, 0, 'Operated by UIC-12001'),
    dc('XV-12002', 'Emergency water T-12001 → quench, valve 2 (FC)', U, 'VALVE', VALVE_CFG, 0, 'Operated by UIC-12001'),
  ];
  const xvWash = dc('XV-12003', 'R-12001 demister wash water (FC)', U, 'VALVE', VALVE_CFG, 0, 'Operated by PDIAS-12006 / wash timer');
  const xvMakeup = dc('XV-12004', 'R-12001 sump make-up industrial water (FC)', U, 'VALVE', VALVE_CFG, 0, 'Operated by LICAS-12004');
  const vAir = dc('V-12101', 'Compressed air to T-12001 (hand valve, ZSO-12003)', U, 'VALVE', VALVE_CFG, 1);
  const vRefill = dc('V-12401', 'Industrial water filling of T-12001 (hand valve)', U, 'VALVE', VALVE_CFG, 0);
  // ── T-12001 ──
  const tLvl = ai('LIAS-12002', 'Emergency water tank T-12001 level (LT-12002)', U, '%', 0, 100, [W('WARNING', 'LO_ALM', 60), W('CRITICAL', 'LO_LO_ALM', 30)], () => tank.out.levelPct, 1, 2);
  ai('LSL-12001', 'T-12001 level low (LS-12001)', U, '-', 0, 1, [W('CRITICAL', 'HI_ALM', 0.5)], () => (tank.out.levelPct < 20 ? 1 : 0), 0, 1);
  const tP = ai('PIAS-12011', 'Emergency water tank T-12001 air pressure (PT-12011)', U, 'barg', 0, 8, [W('WARNING', 'LO_ALM', 3), W('CRITICAL', 'LO_LO_ALM', 2)], () => tank.out.p, 2, 2);
  ai('FI-12006', 'Emergency water flow to the quench (OTS)', U, 'kg/s', 0, 8, [], () => tank.out.flow, 2, 1);

  // pompbeveiliging: sumpniveau SLL stopt alle pompen
  for (const d of [...quenchPumps, ...scrubberPumps]) kit.cond(d, 'SLL', 'R-12001 sump level SLL (LICAS-12004 / LSL-12003)', () => s.out.levelPct < SCRUB_SP.levelSLL);

  const em = { active: false, reason: '' };
  const wash = { left: 0, since: 0 };
  const S = plant.state.add('scrubberUnit', { tHH: 0, emOkT: 0, washReq: false, mkOpen: false });
  const prev = { q: [true, false], s: [true, false] };
  plant.state.add('scrubberUnit.vars', { em, wash, prev });

  const autoStandby = (pair: [DiscreteDevice, DiscreteDevice], was: boolean[]): void => {
    // de standby-pomp start als de draaiende pomp uitvalt (niet bij een bewuste STOP)
    for (const k of [0, 1]) {
      const d = pair[k], o = pair[1 - k];
      if (was[k] && !run(d) && d.sp === 1 && o.sp === 0 && o.target === 'AUTO' && !o.blockOn && !o.interlocked) o.setSp(1);
    }
    was[0] = run(pair[0]); was[1] = run(pair[1]);
  };

  const logic = (dt: number): void => {
    // UIC-12001: noodwater bij UY-12001 HH, bij te weinig quenchwater of zonder quenchpomp met heet gas
    const hot = flowing() && fgt.at.ggh.t > 100;
    const why = uy.pv > SCRUB_SP.emergencyOpen ? 'UY-12001 > 85 °C' : hot && nq() === 0 ? 'no scrubber quench pump running' : hot && fq.pv < SCRUB_SP.quenchFlowSLL ? 'FSA-12003 quench flow SLL' : '';
    if (why) { em.active = true; em.reason = why; S.emOkT = 0; }
    else if (em.active) { S.emOkT = uy.pv < SCRUB_SP.emergencyClose ? S.emOkT + dt : 0; if (S.emOkT >= 60) { em.active = false; em.reason = ''; } }
    for (const v of xvEm) if (v.target === 'CAS') v.casSp = em.active ? 1 : 0;
    // make-up op niveau (aan/uit)
    if (s.out.levelPct < SCRUB_SP.makeupOpen) S.mkOpen = true; else if (s.out.levelPct > SCRUB_SP.makeupClose) S.mkOpen = false;
    if (xvMakeup.target === 'CAS') xvMakeup.casSp = S.mkOpen ? 1 : 0;
    // demisterspoeling: op PDIAS-12006 (S) of na de spoelinterval
    wash.since += dt;
    if (wash.left <= 0 && ns() > 0 && (pdDem.pv > SCRUB_SP.demisterS || wash.since >= SCRUB_SP.washEvery || S.washReq)) { wash.left = SCRUB_SP.washTime; wash.since = 0; S.washReq = false; }
    if (wash.left > 0) wash.left -= dt;
    if (xvWash.target === 'CAS') xvWash.casSp = wash.left > 0 ? 1 : 0;
    S.tHH = tq.filter((a) => a.pv > SCRUB_SP.quenchHH).length >= 2 ? S.tHH + dt : 0;
  };

  const write = (): void => {
    const fqm = groupFactor(quenchPumps, qPm, (16 * 3600) / RHO);
    const fsm = groupFactor(scrubberPumps, sPm, (56 * 3600) / RHO);
    s.inputs.quenchFlow = nq() > 0 ? (fqm === 1 ? 16 : 16 * fqm) : 0;
    s.inputs.scrubberFlow = ns() > 0 ? (fsm === 1 ? 56 : 56 * fsm) : 0;
    s.inputs.naoh = ph.out / 100;
    s.inputs.bisulfite = 0;
    s.inputs.blowdown = bdFic.out / 100;
    s.inputs.makeup = xvMakeup.position;
    s.inputs.demisterWash = xvWash.position > 0.5;
    tank.inputs.valve = (xvEm[0].position + xvEm[1].position) / 2;
    tank.inputs.air = vAir.position > 0.5;
    tank.inputs.refill = vRefill.position > 0.5;
  };

  /** beginstand: A-pompen in bedrijf, B-pompen reserve (bij de bouw stond de sump nog leeg: SLL-trip wissen) */
  const pumpsInService = (): void => {
    for (const [a, b] of [quenchPumps, scrubberPumps]) {
      for (const d of [a, b]) d.resetFirstOut();
      a.sp = a.casSp = 1; a.position = 1;
      b.sp = b.casSp = 0; b.position = 0;
    }
    prev.q = [true, false]; prev.s = [true, false];
  };
  const pi = (p: Pid, pv: number, dt: number, kp: number, ti: number, direct: boolean): void => {
    const e = ((direct ? pv - p.sp : p.sp - pv) / p.span) * 100;
    p.ix = Math.min(100, Math.max(0, p.ix + (kp * e * dt) / ti));
    p.out = Math.min(100, Math.max(0, kp * e + p.ix));
  };

  return {
    name: 'SCRUBBER-CTRL',
    description: 'Natte wasser: quench, kolom, pH, geleidbaarheid, noodwater',
    pumpModels: [...qPm, ...sPm], quenchPumps, scrubberPumps, ph, cond, bdFic, xvEm, xvWash, xvMakeup, vAir, vRefill, emergency: em, wash,
    trip: () => (S.tHH >= 10 ? 'FGT: scrubber quench outlet > 95 °C (FRP, 2oo3 TICAS-12002/3/4)' : null),
    releaseBlock: () => (tLvl.pv < 30 || tP.pv < 2 ? 'Emergency water T-12001 not available (LIAS-12002 / PIAS-12011 SLL)' : null),
    pre(dt) {
      autoStandby(quenchPumps, prev.q);
      autoStandby(scrubberPumps, prev.s);
      logic(dt);
      write();
    },
    initStep(dt) {
      pi(ph, s.out.pH, dt, 2, 300, false);
      pi(cond, s.out.kappa, dt, 3, 600, true);
      bdFic.sp = bdFic.casSpProvider!();
      bdFic.out = bdFic.ix = Math.min(100, (100 * bdFic.sp) / bdMaxM3h);
      if (s.out.levelPct < SCRUB_SP.makeupOpen) S.mkOpen = true; else if (s.out.levelPct > SCRUB_SP.makeupClose) S.mkOpen = false;
      xvMakeup.casSp = xvMakeup.sp = S.mkOpen ? 1 : 0; xvMakeup.position = xvMakeup.sp;
      write();
    },
    initHot() {
      pumpsInService();
      tank.init(0.9);
      gh.init(118);
      s.demisterFoul = 0.2;
      S.tHH = 0; em.active = false; wash.left = 0; wash.since = 3600;
      for (const v of xvEm) { v.casSp = v.sp = 0; v.position = 0; }
    },
    endInit() {
      cond.out = cond.ix = 0;
      bdFic.sp = SCRUB_SP.bdMin;
      bdFic.out = bdFic.ix = (100 * SCRUB_SP.bdMin) / bdMaxM3h;
      write();
    },
    initCold() {
      pumpsInService();
      tank.init(0.9);
      gh.init(20);
      s.demisterFoul = 0;
      for (const p of [ph, cond]) { p.out = p.ix = 0; }
      S.tHH = 0; em.active = false; wash.left = 0; wash.since = 0;
      write();
    },
    modules: mods,
  };
}
