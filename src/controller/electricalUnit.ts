/**
 * Elektrische verdeling van de Struga-installatie en de koppeling met de DCS.
 *
 * Eendraadsschema (vereenvoudigd, ratings geschat waar de documenten ze niet geven):
 *   GRID-20KV ─ TR-01 20/6,6 kV ─ HV-01 (6,6 kV) ─┬─ M-14001 ID-fan (355 kW, VSD)
 *                                                  └─ TR-02 6,6/0,4 kV ─ MSB-01 (400 V) ─┬─ MCC-01 oven, voeding, branders, SCC
 *                                                                                       ├─ MCC-02 ketel en water
 *                                                                                       └─ MCC-03 rookgasreiniging
 *
 * Koppeling met de DCS, zonder de schermen te veranderen:
 *  - elke motor krijgt een vergrendeling "PWR" op zijn DCS-toestel: geen voeding, beveiligingstrip, onderspanning of
 *    startbeperking → het toestel tript met first-out en een start wordt geweigerd met de reden;
 *  - motoren zonder stroommeting in het procesmodel tonen de stroom van het elektrische model (met aanloopstroom);
 *  - alarmen: bord spanningsloos (UV_ALM), inkomende schakelaar getript (TRIP_ALM), motorbeveiliging (PROT_ALM);
 *  - storingen van net, borden en motoren in het storingsbeheer (groep "Elektrisch"); net en borden ook in het
 *    instructeurspaneel.
 */
import type { Plant } from '../model/control/plant';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AlarmDef } from '../model/control/types';
import { ElectricalSystem, type ElectricalCfg, type MotorCfg } from '../model/process/electrical/electrical';
import type { HvMotor } from '../model/process/plant/hvMotor';
import type { UnitContext } from './unit';

const M = (tag: string, bus: string, kw: number, start: MotorCfg['start'] = 'DOL', extra: Partial<MotorCfg> = {}): MotorCfg => ({ tag, bus, kw, volt: 400, start, ...extra });

export const STRUGA_ELECTRICAL: ElectricalCfg = {
  sources: [{ tag: 'GRID-20KV', description: 'Distributienet 20 kV', volt: 20000 }],
  buses: [
    { tag: 'HV-01', kind: 'Switchboard', description: '6,6 kV-bord (TR-01 20/6,6 kV, 2,5 MVA)', volt: 6600, from: 'GRID-20KV', breaker: 'Q-HV01', ratedA: 219, z: 0.06 },
    { tag: 'MSB-01', kind: 'Switchboard', description: '400 V-hoofdverdeelbord (TR-02 6,6/0,4 kV, 1,6 MVA)', volt: 400, from: 'HV-01', breaker: 'Q-MSB01', ratedA: 2309, z: 0.06 },
    { tag: 'MCC-01', kind: 'MCC', description: 'MCC oven, voeding, branders en SCC', volt: 400, from: 'MSB-01', breaker: 'Q-MCC01', ratedA: 800, z: 0.02 },
    { tag: 'MCC-02', kind: 'MCC', description: 'MCC ketel en water', volt: 400, from: 'MSB-01', breaker: 'Q-MCC02', ratedA: 400, z: 0.02 },
    { tag: 'MCC-03', kind: 'MCC', description: 'MCC rookgasreiniging', volt: 400, from: 'MSB-01', breaker: 'Q-MCC03', ratedA: 630, z: 0.02 },
  ],
  motors: [
    // HS
    { tag: 'M-14001', bus: 'HV-01', kw: 355, volt: 6600, start: 'VSD' },
    // MCC-01 oven, voeding, branders, SCC
    M('M-01001-A', 'MCC-01', 22), M('M-01001-B', 'MCC-01', 22), M('M-01001', 'MCC-01', 5.5, 'VSD'), M('M-01002', 'MCC-01', 5.5), M('M-01003', 'MCC-01', 3),
    M('M-02001', 'MCC-01', 55), M('M-02002', 'MCC-01', 15), M('M-02003', 'MCC-01', 18.5, 'VSD'), M('M-02004', 'MCC-01', 18.5, 'VSD'),
    M('M-05001', 'MCC-01', 22, 'VSD'), M('M-06001', 'MCC-01', 22, 'VSD'), M('M-04001', 'MCC-01', 55, 'VSD'), M('M-04002', 'MCC-01', 7.5),
    // MCC-02 ketel en water
    M('P-07001A', 'MCC-02', 15), M('P-07001B', 'MCC-02', 15), M('P-07005A', 'MCC-02', 55), M('P-07005B', 'MCC-02', 55),
    // MCC-03 rookgasreiniging
    M('M-09001', 'MCC-03', 1.5), M('P-09001-A', 'MCC-03', 15), M('P-09001-B', 'MCC-03', 15),
    M('M-16020', 'MCC-03', 1.1), M('M-16025A', 'MCC-03', 15), M('M-16025B', 'MCC-03', 15), M('M-16023A', 'MCC-03', 1.1), M('M-16023B', 'MCC-03', 1.1),
    M('M-16022A', 'MCC-03', 1.5, 'VSD'), M('M-16022B', 'MCC-03', 1.5, 'VSD'),
    ...['M-11001', 'M-11002', 'M-11003', 'M-11004', 'M-11005', 'M-11006'].map((t) => M(t, 'MCC-03', 2.2)), M('M-11007', 'MCC-03', 3), M('M-11008', 'MCC-03', 3), M('M-11009', 'MCC-03', 4),
    M('M-10003', 'MCC-03', 1.1), M('M-10004', 'MCC-03', 22), M('M-10001', 'MCC-03', 1.1), M('M-10005', 'MCC-03', 22), M('M-10002', 'MCC-03', 1.1),
    M('M-10006', 'MCC-03', 4), M('M-10007', 'MCC-03', 4), M('M-10008', 'MCC-03', 0.75),
    M('P-12002-A', 'MCC-03', 30), M('P-12002-B', 'MCC-03', 30), M('P-12001-A', 'MCC-03', 18.5), M('P-12001-B', 'MCC-03', 18.5),
  ],
};

/**
 * Geen regelunit maar het procesmodel van de elektrische verdeling met zijn koppeling aan de DCS-motoren
 * (voedingsvergrendeling, stroommeting, alarmen); daarom zelf aangemeld als procesblok ELECTRICAL.
 */
export function buildElectricalUnit(ctx: UnitContext, proc: { hvIdf?: HvMotor } = {}, cfg: ElectricalCfg = STRUGA_ELECTRICAL): ElectricalSystem {
  const { plant } = ctx;
  const opts = proc;
  const el = new ElectricalSystem(cfg);
  const sim = plant.ctx;
  const problems: string[] = [];
  const devs = new Map<string, DiscreteDevice>();
  for (const m of el.motors.values()) {
    const tag = m.cfg.tag;
    const mod = plant.mod(tag);
    if (!mod || mod.kind !== 'DC') { problems.push(`motor ${tag}: geen DCS-toestel`); continue; }
    const dc = mod as DiscreteDevice;
    devs.set(tag, dc);
    m.command = () => dc.sp === 1 && !dc.blockOn && dc.target !== 'OOS';
    if (tag === 'M-14001' && opts.hvIdf) { const hv = opts.hvIdf; m.loadAmps = () => hv.out.current; }
    else if (dc.meter?.amps) m.loadAmps = dc.meter.amps;
    else dc.meter = { ...(dc.meter ?? {}), amps: () => m.current };
    const cond = { id: 'PWR', text: 'Voeding beschikbaar', bypassed: false, blocking: () => false };
    cond.blocking = () => { const r = m.unavailable; if (r) cond.text = r; return r !== null; };
    dc.conditions.push(cond);
  }
  if (problems.length) throw new Error(`elektrisch net: ${problems.join('; ')}`);

  plant.addBlock({ tag: 'ELECTRICAL', module: 'ElectricalSystem', description: 'Elektrische verdeling', execute: (dt) => el.step(dt), target: el });

  // alarmen en journaal
  const def = (module: string, param: string, description: string, unit: string, priority: AlarmDef['priority']): AlarmDef =>
    ({ module, param, description, unit, area: sim.area, node: sim.node, type: 'DEVICE', priority });
  const busDefs = [...el.buses.values()].map((b) => ({ b, uv: def(b.tag, 'UV_ALM', b.cfg.description ?? b.tag, b.tag, 'CRITICAL'), trip: def(b.tag, 'TRIP_ALM', `Inkomende schakelaar ${b.cfg.breaker}`, b.tag, 'WARNING') }));
  const motorDefs = [...el.motors.values()].map((m) => ({ m, prot: def(m.cfg.tag, 'PROT_ALM', devs.get(m.cfg.tag)?.description ?? m.cfg.tag, devs.get(m.cfg.tag)?.unit ?? m.cfg.bus, 'WARNING') }));
  const last = new Map<string, string | null>();
  const log = (module: string, parameter: string, state: string, text: string) =>
    plant.journal.add({ type: 'EVENT', category: 'ELECTRICAL', area: sim.area, node: sim.node, module, parameter, state, desc1: '', desc2: text });
  plant.onPost(() => {
    for (const { b, uv, trip } of busDefs) {
      plant.alarms.set(uv, !b.energised, b.v <= 0 ? 'Spanningsloos' : `Onderspanning ${b.v.toFixed(2)} pu`, b.v);
      plant.alarms.set(trip, b.trip !== null, b.trip ?? '', null);
      const k = `bus:${b.tag}`, now = b.trip ?? (b.closed ? null : 'OPEN');
      if (now !== (last.get(k) ?? null)) { log(b.tag, b.cfg.breaker, now ? 'OPEN' : 'CLOSED', b.trip ?? ''); last.set(k, now); }
    }
    for (const { m, prot } of motorDefs) {
      plant.alarms.set(prot, m.trip !== null, m.trip ?? '', null);
      const k = `mot:${m.cfg.tag}`;
      if (m.trip !== (last.get(k) ?? null)) { log(m.cfg.tag, 'PROTECTION', m.trip ? 'TRIPPED' : 'RESET', m.trip ?? ''); last.set(k, m.trip); }
    }
  }, 'ELECTRICAL-ALARMS');

  for (const t of el.malfunctionables()) plant.malfunctions.register(t, 'Elektrisch');
  return el;
}
