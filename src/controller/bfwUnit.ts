/**
 * DCS-configuratie van het voedingswatersysteem volgens de P&ID "Boiler feed
 * water system" (pakket in klantscope): buffertank T-07001, transferpompen P-07001A/B, ontgasser DA-07001 en
 * voedingswaterpompen P-07005A/B. De doseerpakketten (ammoniak T-07003/P-07003, zuurstofbinder T-07004/P-07004,
 * trinatriumfosfaat T-07002/P-07002) hebben geen chemie in het model en staan hier niet in.
 *
 * Regelingen:
 *   LICAS-07001 (LT-07001)  niveau buffertank → LCV-07001 (FC, demin); SLL → P-07001A/B stop
 *   LICAS-07003 (LT-07003)  niveau ontgasser → LCV-07002 (FO, vanuit T-07001 via P-07001A/B); SLL → P-07005A/B stop
 *   PICA-07007 (PT-07007)   druk ontgasser → PCV-07002 (FC, pegging uit het LP-stoomnet)
 *   TICA-07006 (TT-07006)   temperatuur ontgasser → TCV-07003 (FC, verwarmingsstoom; SP onder de verzadiging zodat
 *                           in normaal bedrijf de pegging de druk houdt)
 * Pompbeveiliging: VIA/TIA-07001/07009 en -07002/07010 HH (trillingen, lagertemperatuur), LSL-07005 (droogloop).
 * Reservepomp: automatische start (OTS-logica) bij persdruk laag (PIAS-07012 AL) of uitval van de lopende pomp.
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import type { WaterSteamCycle } from '../model/process/boiler/waterSteam';
import { sat } from '../model/process/boiler/vessel';
import { MOTOR_CFG, W } from './dcsKit';
import { CentrifugalPump } from '../model/process/devices/pump';
import * as Wt from '../model/process/thermo/water';
import type { ControlUnit, UnitContext } from './unit';

const BARG = 1.01325;
export const BFW_LIMITS = { daSLL: -500, bufSLL: 15, pAL: 45, pSLL: 35 };

export interface BfwUnit extends ControlUnit {
  licas01: Pid;
  licas03: Pid;
  pica07: Pid;
  tica06: Pid;
  transfer: [DiscreteDevice, DiscreteDevice];
  bfw: [DiscreteDevice, DiscreteDevice];
  /** pompmodellen P-07005A/B (curve, NPSH, cavitatie, trilling, lager) */
  bfwPumps: [CentrifugalPump, CentrifugalPump];
  /** automatische start van de reservepomp (per pompgroep) */
  autoStandby: { bfw: boolean; transfer: boolean };
  pre(dt: number): void;
  post(): void;
  units: { buffer: string[]; da: string[]; pumps: string[] };
}

export function buildBfwUnit(ctx: UnitContext, proc: { ws: WaterSteamCycle }): BfwUnit {
  const { plant, kit } = ctx;
  const { ws } = proc;
  const U = { BUF: 'T-07001', DA: 'DA-07001', P1: 'P-07001', P5: 'P-07005' };
  const ok = (a: AnalogInput): { pv: number; status: 'GOOD' | 'BAD' } => ({ pv: a.pv, status: a.status === 'GOOD' ? 'GOOD' : 'BAD' });
  const da = ws.da;
  const cfg = ws.cfg;

  // ── buffertank ──
  const lt01 = kit.ai('LT-07001', 'Water buffer tank level (LT-07001)', U.BUF, '%', 0, 100, [], () => ws.buffer.levelPct, 0, 2);
  const licas01 = kit.pid('LICAS-07001', 'Water buffer tank level → LCV-07001 (FC, demin)', U.BUF, '%', 0, 100, () => ok(lt01), [W('WARNING', 'LO_ALM', 30), W('CRITICAL', 'LO_LO_ALM', BFW_LIMITS.bufSLL), W('WARNING', 'HI_ALM', 90)], { kp: 3, ti: 300, direct: false }, { sp: 60, out: 0, mode: 'AUTO' });
  kit.ai('TIA-07002', 'Water buffer tank temperature (TT-07002)', U.BUF, 'degC', 0, 120, [W('WARNING', 'HI_ALM', 95)], () => ws.buffer.t, 0, 20);
  kit.ai('FI-07CR', 'Condensate return from rendering plant (OTS)', U.BUF, 't/h', 0, 25, [], () => 3.6 * ws.flows.condensate, 1, 10);
  const transfer: [DiscreteDevice, DiscreteDevice] = [
    kit.dc('P-07001A', 'Water pump P-07001-A (T-07001 → DA-07001)', U.P1, 'MOTOR', MOTOR_CFG, 0),
    kit.dc('P-07001B', 'Water pump P-07001-B (T-07001 → DA-07001)', U.P1, 'MOTOR', MOTOR_CFG, 0),
  ];
  for (const p of transfer) kit.cond(p, 'LSLL', 'Buffer tank level low-low (LICAS-07001 SLL)', () => lt01.pv < BFW_LIMITS.bufSLL);

  // ── ontgasser ──
  const lt03 = kit.ai('LT-07003', 'Deaerator level (LT-07003)', U.DA, 'mm', -800, 800, [], () => da.out.levelMm, 0, 2);
  const licas03 = kit.pid('LICAS-07003', 'Deaerator level → LCV-07002 (FO, from T-07001)', U.DA, 'mm', -800, 800, () => ok(lt03), [W('WARNING', 'HI_ALM', 200), W('WARNING', 'LO_ALM', -200), W('CRITICAL', 'LO_LO_ALM', BFW_LIMITS.daSLL)], { kp: 12, ti: 400, direct: false }, { sp: 0, out: 50, mode: 'AUTO' });
  const lsl05 = kit.ai('LSL-07005', 'Deaerator level low switch (LS-07005)', U.DA, '-', 0, 1, [W('CRITICAL', 'HI_ALM', 0.5)], () => (da.out.levelMm < BFW_LIMITS.daSLL - 50 ? 1 : 0), 0, 0.1);
  kit.ai('LI-07004', 'Deaerator level (LI-07004, gauge)', U.DA, 'mm', -800, 800, [], () => da.out.levelMm, 0, 1);
  const pt07 = kit.ai('PT-07007', 'Deaerator pressure (PT-07007)', U.DA, 'barg', -1, 2, [], () => da.out.state.p - BARG, 2, 1);
  /** ontgasser in dienst (levert voedingswater): pas dan zijn de procesalarmen zinvol (koude opstart zonder alarmvloed) */
  const inService = (): boolean => ws.flows.bfw > 0.5;
  const pica07 = kit.pid('PICA-07007', 'Deaerator pressure → PCV-07002 (FC, LP steam)', U.DA, 'barg', -1, 2, () => ok(pt07), [W('WARNING', 'HI_ALM', 0.8), W('WARNING', 'LO_ALM', 0.1)], { kp: 3, ti: 40, direct: false }, { sp: 0.4, out: 30, mode: 'AUTO' });
  pica07.limits.gate = inService;
  const tt06 = kit.ai('TT-07006', 'Deaerator water temperature (TT-07006)', U.DA, 'degC', 0, 150, [], () => da.out.bfwT, 1, 5);
  const tica06 = kit.pid('TICA-07006', 'Deaerator temperature → TCV-07003 (FC, heating steam)', U.DA, 'degC', 0, 150, () => ok(tt06), [W('WARNING', 'HI_ALM', 120), W('WARNING', 'LO_ALM', 100)], { kp: 3, ti: 180, direct: false }, { sp: 105, out: 0, mode: 'AUTO' });
  tica06.limits.gate = inService;
  kit.ai('TICA-07004', 'LP steam temperature (TT-07004)', U.DA, 'degC', 0, 250, [W('WARNING', 'HI_ALM', 200), W('WARNING', 'LO_ALM', sat(cfg.lpSteam.p).ts)], () => cfg.lpSteam.t, 0, 10);
  kit.ai('PI-07006', 'LP steam pressure (PT-07006)', U.DA, 'barg', 0, 10, [], () => cfg.lpSteam.p - BARG, 1, 1);
  kit.ai('QI-07O2', 'Dissolved O2 boiler feedwater (sampling station, OTS)', U.DA, 'ppb', 0, 200, [W('WARNING', 'HI_ALM', 20)], () => da.out.o2, 0, 60)
    .limits.gate = inService;

  // ── voedingswaterpompen ──
  const bfw: [DiscreteDevice, DiscreteDevice] = [
    kit.dc('P-07005A', 'Boiler feed water pump P-07005-A', U.P5, 'MOTOR', MOTOR_CFG, 0),
    kit.dc('P-07005B', 'Boiler feed water pump P-07005-B', U.P5, 'MOTOR', MOTOR_CFG, 0),
  ];
  // pompmodellen: curve uit de ketelconfiguratie (nuldebietdruk, pompconstante), NPSH uit de ontgasser
  const fwc = ws.boiler.cfg.feedwater;
  const RHO_FW = 950, Q_NOM = 14;
  const mNom = (Q_NOM * RHO_FW) / 3600;
  const hOf = (dpBar: number): number => (dpBar * 1e5) / (RHO_FW * 9.81);
  const bfwPumps: [CentrifugalPump, CentrifugalPump] = [0, 1].map((i) => new CentrifugalPump({
    tag: `P-07005${'AB'[i]}`, description: `Boiler feed water pump P-07005-${'AB'[i]}`, qNom: Q_NOM, hShutoff: hOf(fwc.pShutoff - 1.4), hNom: hOf(fwc.pShutoff - 1.4 - fwc.pumpK * mNom * mNom),
    npshr: 3.5, eff: 0.6, rho: RHO_FW, vibNormal: 2.2 + 0.4 * i, bearingNormal: 60,
  })) as [CentrifugalPump, CentrifugalPump];
  /** NPSH beschikbaar: statische hoogte ontgasser (7 m + niveau) + (p_ontgasser − p_damp(T)) */
  const npshaDa = (): number => {
    const t = Math.min(200, Math.max(1, da.out.bfwT));
    return 7 + da.out.levelMm / 1000 + ((da.out.state.p - Wt.ps(t)) * 1e5) / (RHO_FW * 9.81);
  };
  const vib = ['VIA-07001', 'VIA-07002'].map((t, i) => kit.ai(t, `P-07005-${'AB'[i]} vibration (VT-0700${i + 1})`, U.P5, 'mm/s', 0, 20, [W('WARNING', 'HI_ALM', 7.1), W('CRITICAL', 'HI_HI_ALM', 11)], () => (bfw[i].position > 0.5 ? (bfwPumps[i].running ? bfwPumps[i].vibration : 2.2 + 0.4 * i) : 0.1), 1, 3));
  const tmp = ['TIA-07009', 'TIA-07010'].map((t, i) => kit.ai(t, `P-07005-${'AB'[i]} bearing temperature (TT-0700${9 + i})`, U.P5, 'degC', 0, 150, [W('WARNING', 'HI_ALM', 85), W('CRITICAL', 'HI_HI_ALM', 95)], () => (bfw[i].position > 0.5 ? (bfwPumps[i].running ? bfwPumps[i].bearingT : 60) : 25), 0, 120));
  bfw.forEach((p, i) => {
    kit.cond(p, 'LSLL', 'Deaerator level low-low (LICAS-07003 SLL / LSL-07005)', () => lt03.pv < BFW_LIMITS.daSLL || lsl05.pv > 0.5);
    kit.cond(p, 'VHH', `Pump vibration high-high (${vib[i].tag})`, () => vib[i].pv > 11);
    kit.cond(p, 'THH', `Bearing temperature high-high (${tmp[i].tag})`, () => tmp[i].pv > 95);
    p.meter = { amps: () => (p.position > 0.5 ? 30 + 5 * ws.flows.bfw : 0), rpm: () => 2960 * p.position };
  });
  transfer.forEach((p) => { p.meter = { amps: () => (p.position > 0.5 ? 8 + 1.2 * ws.flows.transfer : 0), rpm: () => 1480 * p.position }; });
  const pDisch = (): number => {
    if (!ws.pumpRunning) return da.out.state.p - BARG + 0.3;
    const f = ws.boiler.cfg.feedwater;
    const m = ws.flows.bfw;
    const h = ws.inputs.bfwHead ?? 1, k = 1 + (ws.inputs.bfwClog ?? 0);
    return Math.max(0, f.pShutoff * h - f.pumpK * k * m * m) - BARG;
  };
  const piDis = kit.ai('PIAS-07012', 'BFW pumps discharge pressure (PIT-07012)', U.P5, 'barg', 0, 80, [W('WARNING', 'LO_ALM', BFW_LIMITS.pAL), W('CRITICAL', 'LO_LO_ALM', BFW_LIMITS.pSLL)], pDisch, 1, 1);
  piDis.limits.gate = () => bfw.some((p) => p.sp === 1);
  kit.ai('TI-07007', 'Boiler feedwater temperature (TT-07007)', U.P5, 'degC', 0, 200, [W('WARNING', 'LO_ALM', 105)], () => da.out.bfwT, 0, 10)
    .limits.gate = inService;

  const autoStandby = { bfw: true, transfer: true };
  plant.state.add('bfwUnit.autoStandby', autoStandby);
  /** reservepomp: start de andere pomp als de lopende uitvalt (trip/blokkering, geen pomp meer in bedrijf; 5 s) of de
   *  persdruk laag blijft terwijl er een pomp draait (10 s). Een pomp die de operator stopt, start de reserve niet. */
  const standby = (grp: [DiscreteDevice, DiscreteDevice], low: () => boolean, name: string, t: { v: number }, dt: number): void => {
    const running = grp.filter((p) => p.position > 0.9 && !p.blockOn);
    // uitval: geen pomp meer in bedrijf en een pomp is getript (blokkering, vergrendeling of een first-out die nog niet
    // gereset is – een trilling- of temperatuurvergrendeling verdwijnt zodra de pomp stilstaat, de first-out niet)
    const lost = running.length === 0 && grp.some((p) => p.blockOn || p.interlockLatch || p.firstOut !== null);
    const lowP = running.length > 0 && low();
    t.v = lost || lowP ? t.v + dt : 0;
    if (t.v < (lost ? 5 : 10)) return;
    // reserve: niet de pomp die net getript is (first-out nog niet gereset)
    const spare = grp.find((p) => p.sp === 0 && !p.blockOn && p.blocking.length === 0 && p.target === 'AUTO' && p.firstOut === null);
    if (spare && spare.setSp(1).ok) {
      plant.journal.add({ type: 'EVENT', category: 'PROCESS', area: plant.ctx.area, node: plant.ctx.node, unit: name, module: spare.tag, moduleDesc: spare.description, parameter: 'AUTOSTART', state: 'START', desc1: lost ? 'Standby pump started (duty pump lost)' : 'Standby pump started (low discharge pressure)' });
    }
    t.v = 0;
  };
  const tB = { v: 0 }, tT = { v: 0 };
  plant.state.add('bfwUnit.timers', { tB, tT });

  return {
    name: 'BFW-CTRL',
    description: 'Voedingswater: buffertank, ontgasser, voedingspompen',
    licas01, licas03, pica07, tica06, transfer, bfw, bfwPumps, autoStandby,
    units: {
      buffer: ['LT-07001', 'LICAS-07001', 'TIA-07002', 'FI-07CR', 'P-07001A', 'P-07001B'],
      da: ['LT-07003', 'LICAS-07003', 'LSL-07005', 'LI-07004', 'PT-07007', 'PICA-07007', 'TT-07006', 'TICA-07006', 'TICA-07004', 'PI-07006', 'QI-07O2'],
      pumps: ['P-07005A', 'P-07005B', 'VIA-07001', 'VIA-07002', 'TIA-07009', 'TIA-07010', 'PIAS-07012', 'TI-07007'],
    },
    pre(dt: number): void {
      if (autoStandby.bfw) standby(bfw, () => piDis.pv < BFW_LIMITS.pAL, U.P5, tB, dt);
      if (autoStandby.transfer) standby(transfer, () => false, U.P1, tT, dt);
      const i = ws.inputs;
      i.bfwPumps = [bfw[0].position > 0.9 && !bfw[0].blockOn, bfw[1].position > 0.9 && !bfw[1].blockOn];
      // pompmodellen: debiet verdeeld over de lopende pompen; de beste lopende pomp bepaalt de curve
      const nRun = i.bfwPumps.filter(Boolean).length;
      const npsha = npshaDa();
      bfwPumps.forEach((p, k) => { p.running = i.bfwPumps[k]; p.q = nRun ? (ws.flows.bfw * 3600) / RHO_FW / nRun : 0; p.npsha = npsha; p.step(dt); });
      const run = bfwPumps.filter((p) => p.running);
      const healthy = run.every((p) => p.headFactor === 1 && p.clogging === 0);
      i.bfwHead = run.length && !healthy ? Math.max(...run.map((p) => p.headFactor)) : undefined;
      i.bfwClog = run.length && !healthy ? Math.min(...run.map((p) => p.clogging)) : undefined;
      i.transferPumps = [transfer[0].position > 0.9 && !transfer[0].blockOn, transfer[1].position > 0.9 && !transfer[1].blockOn];
      i.lcv07001 = licas01.out / 100;
      i.lcv07002 = licas03.out / 100;
      i.pcv07002 = pica07.out / 100;
      i.tcv07003 = tica06.out / 100;
    },
    post(): void {
      /* pompen: stand volgt het commando (MOTOR_CFG-overgangstijd) */
    },
  };
}
