/**
 * ID-fan F-14001 en schouw T-14001:
 *
 *   M-14001   HS-motor (6 kV, 355 kW, frequentieregelaar). SIC-14001 = toerentalregeling van de VSD; het setpunt komt in
 *             cascade van PIC-02006 (kilndruk). S/SP/EL/EA-14001: start/stop, toerentalsetpunt, belasting en VSD-alarm.
 *             Elektrische gegevens zoals de reactorpompen in de HDPE-OTS (II-/JI-tags): II-14001 stroom, JI-14001 vermogen,
 *             EI-14001 motorspanning; daarnaast SI-14001 toerental (SE-14001).
 *   Bewaking  TIA-14001 lager motorzijde, TIA-14002 lager ventilatorzijde (H/HH), VIA-14001/14002 trillingen,
 *             TE-14003 wikkeling (TIA-14003, OTS-alarmen). HH → motortrip (3 s).
 *   HS-startregel  na een stop: max. 3 starts per uur koud, 2 per uur warm (wikkeling > T_omg + ½·ΔT_n) → "restart inhibit".
 *   PIA-14001 zuigdruk ID-fan (LL).  (De P&ID noemt de zuigdruk en de schouwdruk allebei PI-14001: hier PIA-14001 / PI-14001.)
 *
 *   Schouw    FI-14001 debiet, AI-14001 stof, TI-14001, PI-14001, AI-14002 TOC, AI-14003 O2, AI-14004 CO, AI-14005 SO2,
 *             AI-14006 HCl, AICA-14007 NOx (→ ammoniakinjectie P&ID, niet in het model), AI-14008 H2O, AI-14009 HF,
 *             AI-14010 Cd+Tl, AI-14011 Hg, AI-14012 Sb/As/Pb/Cr/Co/Cu/Mn/Ni/V (P&ID: ook AI-14011).
 *             Emissies in mg/Nm³ droog bij de referentie-O2 van het FGT-model.
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AlarmDef } from '../model/control/types';
import type { FgtTrain } from '../model/process/fgt/index';
import { emission, kmolDry, o2Dry, refFactor, xH2O } from '../model/process/fgt/index';
import type { RotaryKilnPlant as ProcessPlant } from '../model/process/plant/plant';
import type { HvMotor } from '../model/process/plant/hvMotor';
import { MOTOR_CFG, W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export const IDF_PROT = { tBrgH: 85, tBrgHH: 95, tWdgH: 130, tWdgHH: 145, vibH: 4.5, vibHH: 7.1, delay: 3, startsCold: 3, startsHot: 2 };

export interface IdFanUnit extends ControlUnit {
  motor: DiscreteDevice;
  sic: Pid;
  hv: HvMotor;
  /** restart inhibit (HS-startregel) – reden of null */
  inhibit(): string | null;
  /** eerste oorzaak van de laatste beveiligingstrip */
  lastTrip: { text: string };
  running(): boolean;
  pre(dt: number): void;
  modules: { idf: string[]; stack: string[] };
}

/** wat de ID-ventilator van de rest van de installatie nodig heeft */
export interface IdFanPorts {
  /** toerentalvraag [%] voor SIC-14001 in CAS: de uitgang van de kilndrukregeling PIC-02006 */
  speedDemand: () => number;
}

export function buildIdFanUnit(ctx: UnitContext, proc: { k: ProcessPlant; fgt: FgtTrain; hv: HvMotor }, ports: IdFanPorts): IdFanUnit {
  const { plant, kit } = ctx;
  const { k, fgt, hv } = proc;
  const U = 'F-14001', S = 'T-14001';
  const fan = k.fIdf;
  const o = hv.out;
  const idf: string[] = [], stack: string[] = [];
  const ai = (list: string[], ...a: Parameters<typeof kit.ai>) => { list.push(a[0]); return kit.ai(...a); };

  const motor = kit.dc('M-14001', 'ID fan F-14001 HV motor (6 kV, 355 kW, VSD)', U, 'MOTOR', MOTOR_CFG, 1);
  idf.push('M-14001');
  const sic = kit.pid('SIC-14001', 'ID fan speed (VSD, SE-14001) – SP in cascade from PIC-02006', U, '%', 0, 100, () => ({ pv: 100 * fan.speed, status: 'GOOD' }), [], { kp: 0.05, ti: 600, direct: false }, { sp: 50, out: 50, mode: 'CAS' });
  idf.push('SIC-14001');
  sic.casSpProvider = ports.speedDemand;
  (sic.cfg as { ff?: () => number }).ff = () => sic.sp;
  sic.ix = 0;

  ai(idf, 'PIA-14001', 'ID fan suction pressure (PT-14001)', U, 'mbarg', -150, 20, [W('CRITICAL', 'LO_LO_ALM', -110)], () => (k.nIdf.p - 101325) / 100, 1, 2);
  ai(idf, 'SI-14001', 'ID fan speed (SE-14001)', U, 'rpm', 0, 1600, [], () => o.rpm, 0, 1);
  ai(idf, 'II-14001', 'ID fan motor current (VSD)', U, 'A', 0, 60, [W('WARNING', 'HI_ALM', Math.round(hv.iN)), W('CRITICAL', 'HI_HI_ALM', Math.round(hv.iN * 1.1))], () => o.current, 1, 2);
  ai(idf, 'JI-14001', 'ID fan motor power', U, 'kW', 0, 400, [], () => o.pEl, 0, 2);
  ai(idf, 'EI-14001', 'ID fan motor voltage (VSD output)', U, 'kV', 0, 7, [], () => o.voltage, 2, 1);
  const tb1 = ai(idf, 'TIA-14001', 'ID fan bearing temperature motor side (TE-14001)', U, 'degC', 0, 150, [W('WARNING', 'HI_ALM', IDF_PROT.tBrgH), W('CRITICAL', 'HI_HI_ALM', IDF_PROT.tBrgHH)], () => o.tBrgMotor, 1, 5);
  const tb2 = ai(idf, 'TIA-14002', 'ID fan bearing temperature fan side (TE-14002)', U, 'degC', 0, 150, [W('WARNING', 'HI_ALM', IDF_PROT.tBrgH), W('CRITICAL', 'HI_HI_ALM', IDF_PROT.tBrgHH)], () => o.tBrgFan, 1, 5);
  const tw = ai(idf, 'TIA-14003', 'ID fan motor winding temperature (TE-14003)', U, 'degC', 0, 200, [W('WARNING', 'HI_ALM', IDF_PROT.tWdgH), W('CRITICAL', 'HI_HI_ALM', IDF_PROT.tWdgHH)], () => o.tWinding, 1, 5);
  const v1 = ai(idf, 'VIA-14001', 'ID fan vibration motor side (VE-14001)', U, 'mm/s', 0, 15, [W('WARNING', 'HI_ALM', IDF_PROT.vibH), W('CRITICAL', 'HI_HI_ALM', IDF_PROT.vibHH)], () => o.vibMotor, 2, 2);
  const v2 = ai(idf, 'VIA-14002', 'ID fan vibration fan side (VE-14002)', U, 'mm/s', 0, 15, [W('WARNING', 'HI_ALM', IDF_PROT.vibH), W('CRITICAL', 'HI_HI_ALM', IDF_PROT.vibHH)], () => o.vibFan, 2, 2);

  // ── schouw / CEMS ──
  const o2 = fgt.cfg.inlet.o2Ref;
  const lim = fgt.cfg.limits;
  const st = (): typeof fgt.at.stack => fgt.at.stack;
  const em = (key: Parameters<typeof emission>[1]) => () => emission(st(), key, o2);
  const noxMg = (): number => {
    const d = kmolDry(st()) * 22.414;
    return d > 0.05 ? ((k.emis.noScc * 46.006 * 1e6) / d) * refFactor(st(), o2) : 0;
  };
  ai(stack, 'FI-14001', 'Stack flow wet (FT-14001)', S, 'Nm3/h', 0, 80000, [], () => st().n.reduce((a: number, x: number) => a + x, 0) * 22.414 * 3600, 0, 5);
  ai(stack, 'AI-14001', 'Stack dust (AT-14001)', S, 'mg/Nm3', 0, 30, [W('WARNING', 'HI_ALM', lim.dust)], em('dust'), 2, 30);
  ai(stack, 'TI-14001', 'Stack temperature (TT-14001)', S, 'degC', 0, 250, [], () => st().t, 1, 5);
  ai(stack, 'PI-14001', 'Stack pressure (PT-14001)', S, 'mbarg', -10, 20, [], () => (fan.running ? 0.4 + 2.5 * fan.speed * fan.speed : 0), 2, 3);
  ai(stack, 'AI-14002', 'Stack TOC (AT-14002)', S, 'mg/Nm3', 0, 50, [W('WARNING', 'HI_ALM', 10)], () => 0.8 + 0.03 * emission(st(), 'CO', o2), 1, 30);
  ai(stack, 'AI-14003', 'Stack O2 dry (AT-14003)', S, 'vol%', 0, 21, [], () => 100 * o2Dry(st()), 2, 20);
  ai(stack, 'AI-14004', 'Stack CO (AT-14004)', S, 'mg/Nm3', 0, 500, [W('WARNING', 'HI_ALM', 50)], em('CO'), 1, 30);
  ai(stack, 'AI-14005', 'Stack SO2 (AT-14005)', S, 'mg/Nm3', 0, 200, [W('WARNING', 'HI_ALM', lim.SOx)], em('SOx'), 1, 30);
  ai(stack, 'AI-14006', 'Stack HCl (AT-14006)', S, 'mg/Nm3', 0, 50, [W('WARNING', 'HI_ALM', lim.HCl)], em('HCl'), 2, 30);
  ai(stack, 'AICA-14007', 'Stack NOx as NO2 (AT-14007) → NH3 injection (not modelled)', S, 'mg/Nm3', 0, 1000, [W('WARNING', 'HI_ALM', 800)], noxMg, 0, 30);
  ai(stack, 'AI-14008', 'Stack H2O (AT-14008)', S, 'vol%', 0, 40, [], () => 100 * xH2O(st()), 1, 20);
  ai(stack, 'AI-14009', 'Stack HF (AT-14009)', S, 'mg/Nm3', 0, 5, [W('WARNING', 'HI_ALM', lim.HF)], em('HF'), 3, 30);
  ai(stack, 'AI-14010', 'Stack Cd + Tl (AT-14010)', S, 'mg/Nm3', 0, 0.2, [W('WARNING', 'HI_ALM', 0.05)], () => 0.002 * emission(st(), 'dust', o2), 4, 60);
  ai(stack, 'AI-14011', 'Stack Hg (AT-14011)', S, 'mg/Nm3', 0, 0.1, [W('WARNING', 'HI_ALM', 0.05)], em('Hg'), 4, 60);
  ai(stack, 'AI-14012', 'Stack Sb+As+Pb+Cr+Co+Cu+Mn+Ni+V', S, 'mg/Nm3', 0, 2, [W('WARNING', 'HI_ALM', 0.5)], () => 0.03 * emission(st(), 'dust', o2), 3, 60);

  // ── beveiliging en startregel ──
  const t = { brg: 0, wdg: 0, vib: 0 };
  const lastTrip = { text: '' };
  plant.state.add('idFanUnit.timers', { t, lastTrip });
  const ST = plant.state.add('idFanUnit', { inhibitText: null as string | null });
  const prot = (id: keyof typeof t, text: string): void => kit.cond(motor, id.toUpperCase(), text, () => t[id] >= IDF_PROT.delay);
  prot('brg', 'Bearing temperature HH (TIA-14001 / TIA-14002)');
  prot('wdg', 'Motor winding temperature HH (TIA-14003)');
  prot('vib', 'Vibration HH (VIA-14001 / VIA-14002)');
  kit.cond(motor, 'VSD', 'VSD / motor protection fault (EA-14001)', () => fan.tripped);
  kit.cond(motor, 'INHIBIT', 'HV motor restart inhibit (starts per hour)', () => motor.sp === 1 && motor.position < 0.5 && ST.inhibitText !== null);
  const eaDef: AlarmDef = { module: 'M-14001', param: 'EA-14001', description: 'ID fan VSD / HV motor fault', unit: U, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: 'CRITICAL' };
  const inhDef: AlarmDef = { module: 'M-14001', param: 'RESTART_INHIBIT', description: 'ID fan HV motor restart inhibit', unit: U, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: 'ADVISORY' };

  const running = (): boolean => motor.position > 0.9 && !motor.blockOn && fan.running;
  return {
    name: 'IDF-CTRL',
    description: 'ID-ventilator F-14001 en schoorsteen: VSD, beveiligingen, herstartblokkering',
    motor, sic, hv, lastTrip, running,
    inhibit: () => ST.inhibitText,
    pre(dt) {
      t.brg = tb1.pv > IDF_PROT.tBrgHH || tb2.pv > IDF_PROT.tBrgHH ? t.brg + dt : 0;
      t.wdg = tw.pv > IDF_PROT.tWdgHH ? t.wdg + dt : 0;
      t.vib = v1.pv > IDF_PROT.vibHH || v2.pv > IDF_PROT.vibHH ? t.vib + dt : 0;
      const first = motor.blocking[0];
      if (first && motor.position > 0.5) lastTrip.text = first.text;
      // startregel: bepaald zolang de motor stilstaat (niet tijdens het starten)
      if (motor.sp === 0 && motor.position < 0.1) {
        const max = o.hot ? IDF_PROT.startsHot : IDF_PROT.startsCold;
        ST.inhibitText = o.startsLastHour >= max ? `${o.startsLastHour} starts in the last hour (${o.hot ? 'hot' : 'cold'} motor: max ${max})` : null;
      } else if (motor.position > 0.9) ST.inhibitText = null;
      plant.alarms.set(eaDef, fan.tripped, 'ID fan VSD / HV motor fault (EA-14001)', null);
      plant.alarms.set(inhDef, ST.inhibitText !== null && motor.sp === 0, `ID fan restart inhibit: ${ST.inhibitText ?? ''}`, null);
      // HS-motor: thermisch/elektrisch op de toestand van de ventilator
      hv.step(dt, { on: motor.position > 0.5 && !motor.blockOn && !fan.tripped, speed: fan.speed, shaftKw: fan.power, tGas: k.idfGas?.t ?? 60, tAmb: k.d.ambientT, fanDegrade: fan.degrade });
    },
    modules: { idf, stack },
  };
}
