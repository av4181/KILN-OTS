/**
 * DCS/SIS-configuratie van de afgassenketel B-08001 met stoomtrommel G-08001 en spuivat T-08001 volgens de P&ID
 * "Boiler flue gas side". Geen sequentie: de ketelbeveiliging zit in de SIS (trips naar
 * de noodschoorsteen van de SCC en de shutdown), de rest zijn regelkringen. Dat de ketel klaar moet zijn vóór de kiln en de
 * SCC starten is operatorkennis (scenario), afgezien van één DCS-startvoorwaarde voor de branders (trommelniveau).
 *
 * Regelingen (interpretatie van de signaallijnen):
 *   LICAS-08002 (LT-08002)  trommelniveau, driepuntsregeling: niveau (primair) → FIC-07001 (OTS-tag, FT-07001 P&ID)
 *                           in CAS met SP = FY-08001 (stoomdebiet) + niveaucorrectie → FCV-08001 (FO). Onder 25 % last
 *                           éénpuntsregeling (SP = niveau-uitgang × 20 t/h), stootvrij omgeschakeld met hysterese.
 *                           P&ID: LICAS-08002 + FY-08001 gaan naar "waste heat recovery system control valve" → hier FCV-08001.
 *                           Afstemming als integrerend proces: ±50 % uitgang = ±10 t/h (0,2 t/h per %, in beide strategieën gelijk).
 *                           FT-08001 zit ná PCV-08001: afblazen via PCV-08002 ziet de voorwaartskoppeling niet, de
 *                           niveaucorrectie (±10 t/h) moet dat opvangen.
 *   FY-08001                stoomdebiet FT-08001 gecorrigeerd met PIC-08008 (druk) en TIC-08013 (temperatuur), t/h
 *   PICAS-08001B (PT-08001B) trommeldruk → split range PCV-08001 (FC, export, 0–50 %) en PCV-08002 (afblaas, 50–100 %)
 *   TIC-08012               temperatuur na de "temperature and pressure reducer" → TCV-08012 (FO, BFW-inspuiting)
 *   LICA-08007              niveau spuivat T-08001 → TCV-08003 (FO) op de afvoer naar de put (P-08001)
 *   HC-08224                CBD-handklep V-08224/V-08225 (P&ID noot 8: "manual controlled valve"; OTS: veldbediening)
 *   XV-08004 (FC)           intermitterende spui (IBD) uit de onderste collectoren
 *   XV-08005 (FC)           stoom naar de roetblazers (noot 6: sequentie volgt later; hier: 60 s open = één roetblaasbeurt)
 *   XV-08001 / XV-08002 (FC) stoom naar de rendering plant / naar de stoomvoorverwarmer
 *
 * SIS (P&ID rev.02 → "TO SCC EMERGENCY STACK" + "SHUT DOWN"):
 *   PIAS-08001  1oo2 PT-08001A / PT-08001B   trommeldruk SHH
 *   LIAS-08012  2oo3 LT-08001 / LT-08002 / LSL-08006   trommelniveau SLL ("geen water, geen circulatie")
 *   LIAS-08013  1oo2 LT-08001 / LT-08002     trommelniveau SHH
 *   (AIAS-08004 2oo3 O2 SLL zit al in sccUnit.ts)
 * TIAS-08011 (S) ketelui­tlaat: geen bestemming op de P&ID → alarm.
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import type { RotaryKilnPlant } from '../model/process/plant/plant';
import type { WaterSteamCycle } from '../model/process/boiler/waterSteam';
import { VALVE_CFG, W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

const BARG = 1.01325;
/** last waaronder de driepuntsregeling naar éénpunts schakelt [t/h] (met hysterese tot 1,5×) */
export const ONE_ELEMENT_BELOW = 3.5;
/** schaal van de niveaucorrectie in driepuntsbedrijf [t/h bij ±50 % uitgang] */
const LEVEL_TRIM = 10;
/** éénpuntsbedrijf: voedingsdebiet bij 100 % niveau-uitgang [t/h] */
const ONE_ELEMENT_MAX = 20;
/** SIS-grenzen */
export const BOILER_SIS = { pSHH: 43.5, lSLL: -250, lSHH: 200, delay: { level: 3, pressure: 1 } };
/** DCS-startvoorwaarde branders: trommelniveau boven AL */
export const BOILER_START_LEVEL = -100;

export interface BoilerUnit extends ControlUnit {
  licas: Pid;
  fic: Pid;
  picas: Pid;
  tic12: Pid;
  lica07: Pid;
  hcCbd: Pid;
  xvRendering: DiscreteDevice;
  xvPreheater: DiscreteDevice;
  xvIbd: DiscreteDevice;
  xvSoot: DiscreteDevice;
  /** driepunts- (true) of éénpuntsbedrijf */
  threeElement(): boolean;
  /** SIS: actieve trip-oorzaak (eerste) of null */
  trip(): string | null;
  /** DCS-startvoorwaarde voor de branders */
  startPermit(): boolean;
  /** ware trommelwaarden voor de schermen */
  level(): number;
  pre(dt: number): void;
  post(): void;
  units: { drum: string[]; boiler: string[]; bdv: string[] };
}

export function buildBoilerUnit(ctx: UnitContext, proc: { k: RotaryKilnPlant; ws: WaterSteamCycle }): BoilerUnit {
  const { plant, kit } = ctx;
  const { k, ws } = proc;
  const U = { DRUM: 'G-08001', BOILER: 'B-08001', BDV: 'T-08001' };
  const b = ws.boiler;
  const lv = (): number => b.out.drum.levelMm;
  const pDrum = (): number => b.out.drum.p - BARG;
  const ok = (a: AnalogInput): { pv: number; status: 'GOOD' | 'BAD' } => ({ pv: a.pv, status: a.status === 'GOOD' ? 'GOOD' : 'BAD' });
  const L = b.drum.levels;
  const lvlSpecs = [W('WARNING', 'HI_ALM', L.h), W('WARNING', 'LO_ALM', L.l), W('CRITICAL', 'HI_HI_ALM', L.hh), W('CRITICAL', 'LO_LO_ALM', L.ll)];

  // ── stoomtrommel G-08001 ──
  const lt1 = kit.ai('LICAS-08001', 'Steam drum level (LT-08001)', U.DRUM, 'mm', -400, 400, lvlSpecs, () => lv(), 0, 1);
  const lt2 = kit.ai('LT-08002', 'Steam drum level (LT-08002, to LICAS-08002)', U.DRUM, 'mm', -400, 400, [], () => lv() + 3, 0, 1);
  kit.ai('LSH-08005', 'Steam drum level high switch (LS-08005)', U.DRUM, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (lv() > L.h + 20 ? 1 : 0), 0, 0.1);
  const lsl = kit.ai('LSL-08006', 'Steam drum level low switch (LS-08006, SIS)', U.DRUM, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (lv() < L.ll - 10 ? 1 : 0), 0, 0.1);
  const ptA = kit.ai('PIAS-08001A', 'Steam drum pressure (PT-08001A, SIS)', U.DRUM, 'barg', 0, 60, [W('WARNING', 'HI_ALM', 41.5), W('CRITICAL', 'HI_HI_ALM', BOILER_SIS.pSHH)], () => pDrum(), 1, 0.5);
  const ptB = kit.ai('PT-08001B', 'Steam drum pressure (PT-08001B, SIS + control)', U.DRUM, 'barg', 0, 60, [], () => pDrum() + 0.05, 1, 0.5);
  // SIS-stemmingen als indicatie (aantal kanalen in alarm)
  const slVotes = (): number => [lt1.pv < BOILER_SIS.lSLL || lt1.status !== 'GOOD', lt2.pv < BOILER_SIS.lSLL || lt2.status !== 'GOOD', lsl.pv > 0.5].filter(Boolean).length;
  const shVotes = (): number => [lt1.pv > BOILER_SIS.lSHH, lt2.pv > BOILER_SIS.lSHH].filter(Boolean).length;
  const phVotes = (): number => [ptA.pv > BOILER_SIS.pSHH, ptB.pv > BOILER_SIS.pSHH].filter(Boolean).length;
  kit.ai('LIAS-08012', 'Steam drum level low-low 2oo3 (LT-08001/LT-08002/LSL-08006) – votes', U.DRUM, '-', 0, 3, [W('CRITICAL', 'HI_HI_ALM', 1.5)], slVotes, 0, 0.1);
  kit.ai('LIAS-08013', 'Steam drum level high-high 1oo2 (LT-08001/LT-08002) – votes', U.DRUM, '-', 0, 2, [W('CRITICAL', 'HI_HI_ALM', 0.5)], shVotes, 0, 0.1);
  kit.ai('PIAS-08001', 'Steam drum pressure high-high 1oo2 (PT-08001A/B) – votes', U.DRUM, '-', 0, 2, [W('CRITICAL', 'HI_HI_ALM', 0.5)], phVotes, 0, 0.1);
  kit.ai('QIA-08001', 'Boiler water conductivity (sampling station, OTS tag)', U.DRUM, 'uS/cm', 0, 500, [W('WARNING', 'HI_ALM', 1.5 * (b.cfg.drum.tdsMax ?? 150))], () => b.out.quality.conductivity, 0, 30);

  // driepuntsregeling
  const fy = kit.ai('FY-08001', 'Export steam mass flow (FT-08001, P/T compensated)', U.BOILER, 't/h', 0, 25, [], () => 3.6 * b.out.steam.main, 2, 2);
  const fi = kit.ai('FI-07001', 'Boiler feedwater flow (FT-07001)', U.DRUM, 't/h', 0, 25, [], () => 3.6 * b.out.feedwater.m, 2, 1);
  const licas = kit.pid('LICAS-08002', 'Steam drum level control (LT-08002) → FIC-07001', U.DRUM, 'mm', -400, 400, () => ok(lt2), lvlSpecs, { kp: 4, ti: 600, direct: false }, { sp: 0, out: 50, mode: 'AUTO' });
  const fic = kit.pid('FIC-07001', 'Boiler feedwater flow (FT-07001) → FCV-08001 (OTS tag)', U.DRUM, 't/h', 0, 25, () => ok(fi), [], { kp: 0.4, ti: 8, direct: false }, { sp: 0, out: 30, mode: 'CAS' });
  const S = plant.state.add('boilerUnit', { three: false, tSL: 0, tSH: 0, tPH: 0, cause: null as string | null, sootT: 0 });
  const casSp = (): number => (S.three ? fy.pv + ((licas.out - 50) / 50) * LEVEL_TRIM : (licas.out / 100) * ONE_ELEMENT_MAX);
  fic.casSpProvider = casSp;
  // IMAN-equivalent: staat FIC-07001 niet in CAS, dan volgt de niveau-uitgang het FIC-SP (inverse van casSp) → stootvrij
  const invSp = (sp: number): number => Math.min(100, Math.max(0, S.three ? 50 + ((sp - fy.pv) / LEVEL_TRIM) * 50 : (100 * sp) / ONE_ELEMENT_MAX));
  licas.track = () => (fic.actual === 'CAS' ? null : invSp(fic.sp));
  // ── stoomzijde ──
  const picas = kit.pid('PICAS-08001B', 'Steam drum pressure (PT-08001B) → PCV-08001 / PCV-08002 (split range)', U.DRUM, 'barg', 0, 60, () => ok(ptB), [W('WARNING', 'HI_ALM', 41.5), W('CRITICAL', 'HI_HI_ALM', BOILER_SIS.pSHH)], { kp: 5, ti: 40, direct: true }, { sp: 39.5, out: 0, mode: 'AUTO' });
  const SPLIT = 50;
  const pcv01 = (): number => Math.min(1, picas.out / SPLIT);
  const pcv02 = (): number => Math.max(0, (picas.out - SPLIT) / (100 - SPLIT));
  kit.ai('PIAS-08007', 'Pressure temperature & pressure reducer (PT-08007)', U.BOILER, 'barg', 0, 60, [W('WARNING', 'HI_ALM', 42)], () => b.out.steam.p - BARG, 1, 0.5);
  const tt12 = kit.ai('TT-08012', 'Steam temperature after reducer (TT-08012)', U.BOILER, 'degC', 0, 400, [], () => b.out.steam.t, 1, 5);
  const tic12 = kit.pid('TIC-08012', 'Export steam temperature → TCV-08012 (BFW injection, FO)', U.BOILER, 'degC', 0, 400, () => ok(tt12), [], { kp: 2, ti: 60, direct: true }, { sp: 256, out: 0, mode: 'AUTO' });
  tic12.track = () => (ws.pumpRunning && b.out.steam.m > 0.2 ? null : 0);
  kit.ai('PIC-08008', 'Export steam pressure (PT-08008, to FY-08001)', U.BOILER, 'barg', 0, 60, [W('WARNING', 'HI_ALM', 42), W('WARNING', 'LO_ALM', 33)], () => ws.pHeader - BARG, 1, 2)
    .limits.gate = () => ws.flows.export > 0.5;
  kit.ai('FQI-08001', 'Export steam flow (FT-08001)', U.BOILER, 't/h', 0, 25, [], () => 3.6 * ws.flows.export, 2, 2);
  kit.ai('TIC-08013', 'Export steam temperature (TT-08013, to FY-08001)', U.BOILER, 'degC', 0, 400, [], () => (ws.flows.export > 0.05 ? b.out.steam.t - 1 : Math.max(20, b.out.steam.t - 30)), 1, 10);
  const xvRendering = kit.dc('XV-08001', 'Steam to existing rendering plant (FC)', U.BOILER, 'VALVE', VALVE_CFG, 0);
  const xvPreheater = kit.dc('XV-08002', 'Steam to flue gas steam preheater (FC)', U.BOILER, 'VALVE', VALVE_CFG, 0);
  // ── rookgaszijde ──
  const secs = (): typeof b.out.sections => b.out.sections;
  const gasT = (f: () => number): (() => number) => () => f();
  kit.ai('TI-08001', 'Flue gas boiler inlet (TT-08001)', U.BOILER, 'degC', 0, 1400, [], gasT(() => secs()[0]?.tGasIn ?? k.scc.T), 0, 20);
  for (const s of b.cfg.gasPath) {
    if (!s.tag || s.tag === 'TT-08011') continue;
    const id = s.id;
    kit.ai(s.tag.replace('TT-', 'TI-'), `Flue gas after ${s.name} (${s.tag})`, U.BOILER, 'degC', 0, 1400, [], gasT(() => secs().find((x) => x.id === id)?.tGasOut ?? 20), 0, 20);
  }
  kit.ai('TI-08003', 'Flue gas top of 2nd pass (TT-08003)', U.BOILER, 'degC', 0, 1400, [], gasT(() => { const p = secs().find((x) => x.id === 'P2'); return p ? 0.5 * (p.tGasIn + p.tGasOut) : 20; }), 0, 20);
  kit.ai('TIAS-08011', 'Flue gas boiler outlet (TT-08011)', U.BOILER, 'degC', 0, 600, [W('WARNING', 'HI_ALM', 400), W('CRITICAL', 'HI_HI_ALM', 450), W('WARNING', 'LO_ALM', 230)], () => b.out.gas.tOut, 0, 15)
    .limits.gate = () => b.out.gas.m > 2 && b.out.gas.tIn > 600;
  kit.ai('PIT-08010', 'Flue gas boiler outlet pressure (PT-08010)', U.BOILER, 'mbarg', -60, 10, [W('WARNING', 'HI_ALM', 0)], () => k.nBoil.mbarg, 1, 1);
  kit.ai('TI-08006M', 'Hottest superheater tube (OTS, unbalance)', U.BOILER, 'degC', 0, 700, [W('WARNING', 'HI_ALM', b.cfg.shMetalLimit ?? 450)], () => Math.max(0, ...secs().filter((x) => x.role === 'superheater').map((x) => x.tMetalMax)), 0, 10);
  kit.ai('TI-08DRUM', 'Steam drum water temperature (OTS, saturation)', U.DRUM, 'degC', 0, 300, [], () => b.out.drum.t, 0, 1);
  kit.ai('TI-08DEW', 'Acid dew point margin boiler outlet (OTS)', U.BOILER, 'K', -100, 300, [W('WARNING', 'LO_ALM', 20)], () => b.out.gas.dewMargin, 0, 30)
    .limits.gate = () => b.out.gas.m > 2 && b.out.gas.tIn > 600;
  const xvIbd = kit.dc('XV-08004', 'Intermittent blowdown boiler bottom headers (FC)', U.BOILER, 'VALVE', VALVE_CFG, 0);
  const xvSoot = kit.dc('XV-08005', 'Steam to soot blowers (FC, note 6)', U.BOILER, 'VALVE', VALVE_CFG, 0);
  kit.cond(xvSoot, 'PLL', 'Drum pressure too low for soot blowing (< 20 barg)', () => xvSoot.sp === 0 && ptA.pv < 20);
  // ── spuivat T-08001 ──
  let cbdRef: Pid | null = null;
  const hcCbd = kit.pid('HC-08224', 'Continuous blowdown hand valve V-08224/V-08225 (field, OTS)', U.BDV, '%', 0, 100, () => ({ pv: cbdRef?.out ?? 25, status: 'GOOD' }), [], { kp: 1, ti: 1, direct: false }, { sp: 25, out: 25, mode: 'MAN' });
  cbdRef = hcCbd;
  const lt07 = kit.ai('LT-08007', 'Blowdown vessel level (LT-08007)', U.BDV, '%', 0, 100, [], () => (100 * ws.bdv.out.level) / ws.cfg.blowdownVessel.height, 0, 2);
  const lica07 = kit.pid('LICA-08007', 'Blowdown vessel level → TCV-08003 (FO, drain to pit)', U.BDV, '%', 0, 100, () => ok(lt07), [W('WARNING', 'HI_ALM', 85), W('WARNING', 'LO_ALM', 15)], { kp: 2, ti: 120, direct: true }, { sp: 50, out: 20, mode: 'AUTO' });
  kit.ai('TI-08009', 'Blowdown vessel drain temperature (TI-08009, OTS display)', U.BDV, 'degC', 0, 120, [W('WARNING', 'HI_ALM', 60)], () => ws.bdv.out.t, 0, 20);

  // ── SIS-logica ──
  return {
    name: 'BOILER-CTRL',
    description: 'Ketel B-08001: trommelniveau, stoomdruk, beveiligingen',
    licas, fic, picas, tic12, lica07, hcCbd, xvRendering, xvPreheater, xvIbd, xvSoot,
    threeElement: () => S.three,
    trip: () => S.cause,
    startPermit: () => lt1.pv > BOILER_START_LEVEL && lt2.pv > BOILER_START_LEVEL,
    level: lv,
    units: {
      drum: ['LICAS-08001', 'LT-08002', 'LICAS-08002', 'FIC-07001', 'FI-07001', 'LSH-08005', 'LSL-08006', 'LIAS-08012', 'LIAS-08013', 'PIAS-08001A', 'PT-08001B', 'PIAS-08001', 'PICAS-08001B', 'QIA-08001', 'TI-08DRUM'],
      boiler: ['FY-08001', 'PIAS-08007', 'TT-08012', 'TIC-08012', 'PIC-08008', 'FQI-08001', 'TIC-08013', 'XV-08001', 'XV-08002', 'TI-08001', 'TI-08002', 'TI-08003', 'TI-08004', 'TI-08005', 'TI-08006', 'TI-08007', 'TIAS-08011', 'PIT-08010', 'TI-08006M', 'TI-08DEW', 'XV-08004', 'XV-08005'],
      bdv: ['HC-08224', 'LT-08007', 'LICA-08007', 'TI-08009'],
    },
    pre(dt: number): void {
      // SIS: stemming + vertraging
      S.tSL = slVotes() >= 2 ? S.tSL + dt : 0;
      S.tSH = shVotes() >= 1 ? S.tSH + dt : 0;
      S.tPH = phVotes() >= 1 ? S.tPH + dt : 0;
      S.cause = S.tPH >= BOILER_SIS.delay.pressure ? 'Steam drum pressure high-high PIAS-08001 (1oo2, SIS)'
        : S.tSL >= BOILER_SIS.delay.level ? 'Steam drum level low-low LIAS-08012 (2oo3, SIS)'
          : S.tSH >= BOILER_SIS.delay.level ? 'Steam drum level high-high LIAS-08013 (1oo2, SIS)' : null;
      // driepunts ↔ éénpunts met hysterese, stootvrij (de niveau-uitgang wordt herberekend voor hetzelfde FIC-SP)
      const want = S.three ? fy.pv > ONE_ELEMENT_BELOW : fy.pv > 1.5 * ONE_ELEMENT_BELOW;
      if (want !== S.three) {
        const sp0 = casSp();
        S.three = want;
        const o = invSp(sp0);
        licas.ix += o - licas.out;
        licas.out = o;
        plant.journal.add({ type: 'EVENT', category: 'PROCESS', area: plant.ctx.area, node: plant.ctx.node, unit: U.DRUM, module: 'LICAS-08002', moduleDesc: 'Steam drum level control', parameter: 'STRATEGY', state: S.three ? '3-ELEMENT' : '1-ELEMENT', desc1: `FY-08001 ${fy.pv.toFixed(1)} t/h` });
      }
      // geen voedingspomp: FIC volgt de klepstand (geen windup)
      fic.track = () => (ws.pumpRunning ? null : fic.out);
      // DCS → model
      const i = ws.inputs;
      i.fcv08001 = fic.out / 100;
      i.pcv08001 = pcv01();
      i.pcv08002 = pcv02();
      i.tcv08012 = tic12.out / 100;
      i.xv08001 = xvRendering.position > 0.5;
      i.xv08002 = xvPreheater.position > 0.5;
      i.ibd = xvIbd.position;
      i.cbd = hcCbd.out / 100;
      i.tcv08003 = lica07.out / 100;
      // roetblazen: 60 s stoom op de roetblazers reinigt de ketel
      S.sootT = xvSoot.position > 0.9 ? S.sootT + dt : 0;
      if (S.sootT >= 60) {
        b.sootblow();
        S.sootT = -1e9;
        plant.journal.add({ type: 'EVENT', category: 'PROCESS', area: plant.ctx.area, node: plant.ctx.node, unit: U.BOILER, module: 'XV-08005', moduleDesc: 'Soot blowers', parameter: 'SOOTBLOW', state: 'DONE', desc1: 'All heating surfaces cleaned' });
      }
      if (xvSoot.sp === 0) S.sootT = 0;
    },
    post(): void {
      /* klepstanden volgen hun commando (geen eindschakelaars op de P&ID) */
    },
  };
}
