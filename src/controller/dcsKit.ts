/**
 * Bouwstenen voor de DCS-configuratie van de Struga-installatie: standaard discrete apparaten (klep, motor, ontsteker, …)
 * en kleine fabrieksfuncties voor analoge ingangen, discrete apparaten en PID-kringen met historian-registratie.
 * Gebruikt door kilnWorld.ts en de deelconfiguraties (burnerUnit.ts, lanceUnit.ts, sccUnit.ts).
 */
import type { Plant } from '../model/control/plant';
import { AnalogInput } from '../model/control/ai';
import { Pid } from '../model/control/pid';
import { DiscreteDevice, type DiscreteCfg } from '../model/control/discrete';
import { EquipmentModule, type EmStep } from '../model/control/em';
import type { LimitSpec } from '../model/control/limits';

export const VALVE_CFG: DiscreteCfg = {
  spNames: ['CLOSE', 'OPEN'], pvNames: ['CLOSED', 'OPEN'],
  states: { off: 'Closed', on: 'Open', turningOn: 'Opening', turningOff: 'Closing' },
  transitTime: 2, timeLimit: 10, abnormal: 1, failWord: ['Close Confirm Lost', 'Open Confirm Lost'],
};
export const VENT_CFG: DiscreteCfg = { ...VALVE_CFG, abnormal: 0 };
export const MOTOR_CFG: DiscreteCfg = {
  spNames: ['STOP', 'START'], pvNames: ['STOPPED', 'RUNNING'],
  states: { off: 'Stopped', on: 'Running', turningOn: 'Starting', turningOff: 'Stopping' },
  transitTime: 3, timeLimit: 30, abnormal: 0, failWord: ['Stop Confirm Lost', 'Run Confirm Lost'],
};
export const IGN_CFG: DiscreteCfg = {
  spNames: ['OFF', 'ON'], pvNames: ['OFF', 'ON'],
  states: { off: 'Off', on: 'On', turningOn: 'On', turningOff: 'Off' },
  transitTime: 0.2, timeLimit: 5, abnormal: 1, failWord: ['Off Confirm Lost', 'On Confirm Lost'],
};
export const CYL_CFG: DiscreteCfg = { ...VALVE_CFG, transitTime: 5, timeLimit: 20, abnormal: 1 };
export const RAM_CFG: DiscreteCfg = {
  spNames: ['RETRACT', 'FORWARD'], pvNames: ['RETRACTED', 'FORWARD'],
  states: { off: 'Retracted', on: 'Forward', turningOn: 'Moving fwd', turningOff: 'Retracting' },
  transitTime: 18, timeLimit: 60, abnormal: 0, failWord: ['Retract Confirm Lost', 'Forward Confirm Lost'],
};
export const LIFT_CFG: DiscreteCfg = {
  spNames: ['DOWN', 'UP'], pvNames: ['DOWN', 'UP'],
  states: { off: 'Down', on: 'Up', turningOn: 'Lifting', turningOff: 'Lowering' },
  transitTime: 25, timeLimit: 45, abnormal: 0, failWord: ['Down Confirm Lost', 'Up Confirm Lost'],
};
export const CLAMP_CFG: DiscreteCfg = {
  spNames: ['RELEASE', 'CLAMP'], pvNames: ['RELEASED', 'CLAMPED'],
  states: { off: 'Released', on: 'Clamped', turningOn: 'Clamping', turningOff: 'Releasing' },
  transitTime: 3, timeLimit: 10, abnormal: 0, failWord: ['Release Confirm Lost', 'Clamp Confirm Lost'],
};

export const med3 = (a: number, b: number, c: number): number => [a, b, c].sort((x, y) => x - y)[1];
export const W = (p: 'WARNING' | 'CRITICAL' | 'ADVISORY', param: LimitSpec['param'], limit: number): LimitSpec => ({ param, limit, priority: p });

export interface DcsKit {
  ai(tag: string, desc: string, unit: string, eu: string, lo: number, hi: number, specs: LimitSpec[], read: () => number, dec?: number, tau?: number): AnalogInput;
  dc(tag: string, desc: string, unit: string, kind: 'VALVE' | 'MOTOR', c: DiscreteCfg, init: 0 | 1, lockText?: string): DiscreteDevice;
  cond(d: DiscreteDevice, id: string, text: string, blocking: () => boolean): void;
  pid(tag: string, desc: string, unit: string, eu: string, lo: number, hi: number, pv: () => { pv: number; status: 'GOOD' | 'BAD' }, specs: LimitSpec[], tune: { kp: number; ti: number; direct: boolean }, init: { sp: number; out: number; mode: 'MAN' | 'AUTO' | 'CAS' }): Pid;
  em(tag: string, desc: string, unit: string, cmds: Record<string, EmStep[]>, maxTime: number): EquipmentModule;
}

export function dcsKit(plant: Plant): DcsKit {
  const ctx = plant.ctx;
  return {
    ai(tag, desc, unit, eu, lo, hi, specs, read, dec = 1, tau = 0.5) {
      const a = new AnalogInput(ctx, tag, desc, unit, eu, lo, hi, read, specs, { tau, noise: 0, deadband: (hi - lo) * 0.01, decimals: dec });
      plant.addModule(a);
      plant.historian.register({ path: `${tag}/PV.CV`, module: tag, label: 'PV', eu, lo, hi, get: () => a.pv });
      return a;
    },
    dc(tag, desc, unit, kind, c, init, lockText) {
      const d = plant.addModule(new DiscreteDevice(ctx, tag, desc, unit, kind, c, init));
      if (lockText) {
        d.target = 'CAS';
        d.normal = 'CAS';
        d.lockText = () => lockText;
      }
      return d;
    },
    cond(d, id, text, blocking) {
      d.conditions.push({ id, text, blocking, bypassed: false });
    },
    pid(tag, desc, unit, eu, lo, hi, pv, specs, tune, init) {
      const p = plant.addModule(new Pid(ctx, tag, desc, unit, eu, lo, hi, pv, specs, tune, init));
      for (const [lbl, g] of [['PV', () => p.pv], ['SP', () => p.sp], ['OUT', () => p.out]] as const) {
        plant.historian.register({ path: `${tag}/${lbl}`, module: tag, label: lbl, eu: lbl === 'OUT' ? '%' : eu, lo: lbl === 'OUT' ? 0 : lo, hi: lbl === 'OUT' ? 100 : hi, get: g });
      }
      return p;
    },
    em(tag, desc, unit, cmds, maxTime) {
      const e = plant.addModule(new EquipmentModule(ctx, tag, desc, unit, cmds));
      e.maxTime = maxTime;
      return e;
    },
  };
}
