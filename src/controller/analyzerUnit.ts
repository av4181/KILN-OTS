/**
 * Gasanalysers (OTS-tags; op P&ID staan ze niet) – extractieve FTIR met verwarmde monsterleiding, zoals een CEMS:
 *   QT-04010  kiln-uitlaat (heet, stoffig gas vóór de SCC)  → AI-04011 … AI-04020
 *   QT-04030  SCC-uitlaat (vóór de ketel)                    → AI-04031 … AI-04040
 * Volgorde per analyser: O2, CO2, H2O, N2, CO, NO, NO2, SO2, HCl, HF.
 * H2O nat [vol-%], O2/CO2/N2 droog [vol-%], de rest droog [mg/Nm³] bij werkelijke O2.
 * Dynamiek: transport in de monsterleiding (dode tijd 20 s) + celrespons (T90 ≈ 60 s → τ 25 s) + meetruis.
 */
import type { Plant } from '../model/control/plant';
import { AnalogInput } from '../model/control/ai';
import type { LimitSpec } from '../model/control/limits';
import type { GasAnalysis } from '../model/process/plant/emissions';
import type { RotaryKilnPlant as ProcessPlant } from '../model/process/plant/plant';
import { W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export const ANALYSER_KEYS = ['O2', 'CO2', 'H2O', 'N2', 'CO', 'NO', 'NO2', 'SO2', 'HCl', 'HF'] as const;
export type AnalyserKey = (typeof ANALYSER_KEYS)[number];
const SPEC: Record<AnalyserKey, { eu: string; hi: number; noise: number; dec: number; label: string }> = {
  O2: { eu: 'vol% d', hi: 25, noise: 0.05, dec: 2, label: 'O2 dry' },
  CO2: { eu: 'vol% d', hi: 25, noise: 0.05, dec: 2, label: 'CO2 dry' },
  H2O: { eu: 'vol% w', hi: 40, noise: 0.1, dec: 1, label: 'H2O wet' },
  N2: { eu: 'vol% d', hi: 100, noise: 0.1, dec: 1, label: 'N2 dry (balance)' },
  CO: { eu: 'mg/Nm3', hi: 5000, noise: 1.5, dec: 0, label: 'CO dry' },
  NO: { eu: 'mg/Nm3', hi: 2000, noise: 3, dec: 0, label: 'NO dry' },
  NO2: { eu: 'mg/Nm3', hi: 200, noise: 1, dec: 1, label: 'NO2 dry' },
  SO2: { eu: 'mg/Nm3', hi: 5000, noise: 5, dec: 0, label: 'SO2 dry' },
  HCl: { eu: 'mg/Nm3', hi: 10000, noise: 10, dec: 0, label: 'HCl dry' },
  HF: { eu: 'mg/Nm3', hi: 500, noise: 0.5, dec: 1, label: 'HF dry' },
};

export interface AnalyserSet {
  id: 'kiln' | 'scc';
  qt: string;
  title: string;
  tags: Record<AnalyserKey, string>;
}

export const ANALYSERS: AnalyserSet[] = [
  { id: 'kiln', qt: 'QT-04010', title: 'Kiln outlet (raw gas before the SCC)', tags: Object.fromEntries(ANALYSER_KEYS.map((k, i) => [k, `AI-0${4011 + i}`])) as Record<AnalyserKey, string> },
  { id: 'scc', qt: 'QT-04030', title: 'SCC outlet (before the boiler)', tags: Object.fromEntries(ANALYSER_KEYS.map((k, i) => [k, `AI-0${4031 + i}`])) as Record<AnalyserKey, string> },
];

const ALARMS: Record<'kiln' | 'scc', Partial<Record<AnalyserKey, LimitSpec[]>>> = {
  kiln: { CO: [W('WARNING', 'HI_ALM', 1000)], O2: [W('WARNING', 'LO_ALM', 4)] },
  // IED bijlage VI: CO 50 mg/Nm³ daggemiddelde / 100 halfuur (na de rookgasreiniging, 11 % O2) – hier ruw gas, enkel als signaal
  scc: { CO: [W('WARNING', 'HI_ALM', 100), W('CRITICAL', 'HI_HI_ALM', 500)], O2: [W('WARNING', 'LO_ALM', 6), W('CRITICAL', 'LO_LO_ALM', 3)] },
};

export interface AnalyserUnit extends ControlUnit {
  pre(dt: number): void;
  modules: string[];
}

export function buildAnalyserUnit(ctx: UnitContext, proc: { k: ProcessPlant }, cfg: { unit: string }): AnalyserUnit {
  const { plant } = ctx;
  const { k } = proc;
  const { unit } = cfg;
  const DEAD = 20; // s monsterleiding
  // monsterleidingbuffer en klok staan in een geregistreerd toestandsobject (snapshots)
  const S = plant.state.add('analysers', { t: 0, buf: { kiln: [], scc: [] } as Record<'kiln' | 'scc', { t: number; a: GasAnalysis }[]> });
  const buf = S.buf;
  const delayed = (id: 'kiln' | 'scc'): GasAnalysis => {
    const b = buf[id];
    while (b.length > 1 && b[1].t <= S.t - DEAD) b.shift();
    return b[0]?.a ?? (id === 'kiln' ? k.emis.kiln : k.emis.scc);
  };
  const modules: string[] = [];
  for (const set of ANALYSERS) {
    for (const key of ANALYSER_KEYS) {
      const sp = SPEC[key];
      const tag = set.tags[key];
      const a = new AnalogInput(plant.ctx, tag, `${set.qt} ${sp.label} – ${set.title}`, unit, sp.eu, 0, sp.hi, () => delayed(set.id)[key], ALARMS[set.id][key] ?? [], { tau: 25, noise: sp.noise, deadband: sp.hi * 0.01, decimals: sp.dec });
      plant.addModule(a);
      plant.historian.register({ path: `${tag}/PV.CV`, module: tag, label: 'PV', eu: sp.eu, lo: 0, hi: sp.hi, get: () => a.pv });
      modules.push(tag);
    }
  }
  return {
    name: 'ANALYSERS',
    description: 'Gasanalysers kiln en SCC (monsterleiding)',
    modules,
    pre(dt: number): void {
      S.t += dt;
      buf.kiln.push({ t: S.t, a: { ...k.emis.kiln } });
      buf.scc.push({ t: S.t, a: { ...k.emis.scc } });
    },
  };
}
