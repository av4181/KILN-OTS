/**
 * DCS-configuratie van de naverbrandingskamer I-04001 (SCC), de secundaire luchtventilator F-04001, de noodschoorsteen
 * en de natte ontslakker C-04001 volgens de P&ID (SCC + deashing).
 *
 * Op de HMI (DCS/SPLC-bubbels):
 *   SCC boven       TI-04001A/B/C → TICAS-04001 (2oo3, SIS: SHH AH AL SLL) → SCC-brander; TI-04001;
 *                   PI-04001A/B/C → PICA-04001 (2oo3, AH AL)
 *   kiln-uitlaat    TIA-04002A/B/C (AH AL) → TICS-04002 (2oo3, SHH SLL) → SIC-02002 en RK-brander
 *   noodschoorsteen XV-04001 (SPLC, ZSO/ZSC-04001) via UC-04001; HS-04001 testknop (noot 1); opent op noodstop en op
 *                   AIAS-08004 SLL (O2 ketel-uitlaat). PIAS-8007 en TIAS-09008 liggen buiten het model.
 *   F-04001         M-04001 (VSD, XL-04001), PICA-04002 (AL), TCV-04001 (FO) met TZI-04001
 *   C-04001         M-04002 (XL-04002, UC-04005), SIAS-04001 (AL SLL), LIAS-04001 (SHH AH AL SLL), LSH-04002 (SHH AH),
 *                   LSL-04001, XV-04002 suppletiewater (ZSO/ZSC)
 * P&ID-dubbels: "M-04001" staat zowel bij F-04001 als bij C-04001 en "XV-04001" zowel bij de noodschoorsteen als bij het
 * suppletiewater. In de OTS: M-04001 = ventilator (bij XL-04001), M-04002 = ontslakker (bij XL-04002), XV-04001 =
 * noodschoorsteen (SPLC), XV-04002 = suppletiewater (PLC). Te bevestigen.
 * OTS-tags: SIC-04001 (toerental F-04001), TIC-04001 (koellucht via TCV-04001), SIC-04002 (snelheid ontslakker).
 *
 * Regeling (interpretatie, met FD part 3 van de referentie-installatie als referentie voor SCA en WAC):
 *   SIC-04001  toerental F-04001 in CAS vanuit SY-04001 = max(AIC-04001, TIC-04001, 30 %) – maximumselector van FD part 3
 *              §3.2.1 (TIC-2325 / QIC-2321); bij O2 laag-laag (AIAS-08004 SLL) 100 % ("fast reaction", FGT-specificatie §2.3)
 *   AIC-04001  O2-regeling (OTS-tag) op AIAS-08004 (O2 ketel-uitlaat, heeft geen O2-meting na de SCC), SP 6 %, reverse
 *   TIC-04001  TICAS-04001 boven SP + 50 °C → TCV-04001 verder open (koelen met lucht), minimum 20 %
 *   LY-04001   suppletiewater: open onder 50 %, dicht boven 70 % (LIAS-04001) – FD part 3 §4.5.1
 *   rotatiebewaking: SIAS-04001 SLL terwijl de motor draait (15 s) → ontslakker stop (FD part 3 §4.3)
 */
import type { Plant } from '../model/control/plant';
import type { AlarmDef } from '../model/control/types';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import type { AnalogInput } from '../model/control/ai';
import type { RotaryKilnPlant } from '../model/process/plant/plant';
import { MOTOR_CFG, VALVE_CFG, W, med3 } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export interface SccUnit extends ControlUnit {
  ticas: Pid;
  tics: Pid;
  tic04: Pid;
  sic04: Pid;
  aic04: Pid;
  sicWac: Pid;
  mFan: DiscreteDevice;
  mWac: DiscreteDevice;
  xvRelease: DiscreteDevice;
  xvWater: DiscreteDevice;
  tia04002: AnalogInput[];
  /** noodschoorsteen geopend (latch tot reset) */
  release: { latched: boolean; cause: string | null; test: boolean };
  /** oorzaak die nu (nog) actief is – null = UC-04001 kan gereset worden */
  releaseActive(): string | null;
  /** wat de operator moet doen om de actieve oorzaak weg te werken */
  releaseRemedy(cause: string | null): string;
  /** RESET UC-04001: sluit XV-04001 als geen oorzaak meer actief is (anders geweigerd met de oorzaak en de remedie) */
  resetRelease(): { ok: boolean; reason?: string };
  sccTemp(): { pv: number; status: 'GOOD' | 'BAD' };
  kilnOutTemp(): { pv: number; status: 'GOOD' | 'BAD' };
  tChamberHH(): boolean;
  sccHH(): boolean;
  pre(dt: number): void;
  post(): void;
  units: { scc: string[]; fan: string[]; wac: string[] };
}

/** wat de SCC-regeling van de rest van de installatie nodig heeft */
export interface SccPorts {
  /** een noodstop is ingedrukt */
  eStop: () => boolean;
  /** O2 laag-laag na de SCC met de kilnbrander vrijgegeven */
  o2LL: () => boolean;
  sccSeqReleased: () => boolean;
  rkSeqReleased: () => boolean;
  /** trip van ketel of rookgasreiniging (reden of null) */
  boilerTrip?: () => string | null;
}

export function buildSccUnit(ctx: UnitContext, proc: { k: RotaryKilnPlant }, ports: SccPorts): SccUnit {
  const { plant, kit } = ctx;
  const { k } = proc;
  const o = ports;
  const U = { SCC: 'I-04001', FAN: 'F-04001', WAC: 'C-04001' };
  // ── SCC boven ──
  const ti = ['A', 'B', 'C'].map((x, i) => kit.ai(`TI-04001${x}`, `SCC outlet temperature ${x} (TT-04001${x}, SIS)`, U.SCC, 'degC', 0, 1600, [], () => k.num(['145TT-2322', '145TT-2323', '145TT-2324'][i]), 0));
  const sccTemp = (): { pv: number; status: 'GOOD' | 'BAD' } => {
    const g = ti.filter((a) => a.status === 'GOOD');
    if (g.length < 2) return { pv: ti[0].pv, status: g.length ? 'GOOD' : 'BAD' };
    return { pv: g.length === 3 ? med3(g[0].pv, g[1].pv, g[2].pv) : (g[0].pv + g[1].pv) / 2, status: 'GOOD' };
  };
  kit.ai('TI-04001', 'SCC temperature top (TT-04001)', U.SCC, 'degC', 0, 1600, [], () => k.scc.T, 0, 30);
  const pi = ['A', 'B', 'C'].map((x, i) => kit.ai(`PI-04001${x}`, `SCC pressure ${x} (PT-04001${x})`, U.SCC, 'mbarg', -20, 10, [], () => k.num('145PT-2326') + [0, 0.03, -0.02][i], 2));
  kit.ai('PICA-04001', 'SCC pressure 2oo3', U.SCC, 'mbarg', -20, 10, [W('CRITICAL', 'HI_HI_ALM', 3), W('WARNING', 'HI_ALM', 0), W('WARNING', 'LO_ALM', -15)], () => med3(pi[0].pv, pi[1].pv, pi[2].pv), 2, 0.2)
    .limits.gate = () => k.fIdf.running;
  // ── kiln-uitlaat (onderaan de SCC) ──
  const tia04002 = ['A', 'B', 'C'].map((x, i) => kit.ai(`TIA-04002${x}`, `Rotary kiln outlet temperature ${x} (TT-04002${x})`, U.SCC, 'degC', 0, 1600, [W('WARNING', 'HI_ALM', 1200), W('ADVISORY', 'LO_ALM', 750)], () => k.num(['145TT-2301', '145TT-2302', '145TT-2303'][i]), 0));
  for (const a of tia04002) a.limits.gate = o.rkSeqReleased;
  const kilnOutTemp = (): { pv: number; status: 'GOOD' | 'BAD' } => {
    const g = tia04002.filter((a) => a.status === 'GOOD');
    if (!g.length) return { pv: tia04002[0].pv, status: 'BAD' };
    return { pv: g.length === 3 ? med3(g[0].pv, g[1].pv, g[2].pv) : g.reduce((s, a) => s + a.pv, 0) / g.length, status: 'GOOD' };
  };
  const tics = kit.pid('TICS-04002', 'Rotary kiln outlet temperature 2oo3 (TT-04002A/B/C)', 'H-02001', 'degC', 0, 1600, kilnOutTemp, [W('WARNING', 'HI_ALM', 1200), W('CRITICAL', 'HI_HI_ALM', 1300), W('WARNING', 'LO_ALM', 850), W('CRITICAL', 'LO_LO_ALM', 750)], { kp: 4, ti: 400, direct: false }, { sp: 1000, out: 50, mode: 'AUTO' });
  tics.limits.gate = o.rkSeqReleased;
  const ticas = kit.pid('TICAS-04001', 'SCC outlet temperature 2oo3 (SIS) → B-04001', U.SCC, 'degC', 0, 1600, sccTemp, [W('WARNING', 'HI_ALM', 1250), W('CRITICAL', 'HI_HI_ALM', 1300), W('WARNING', 'LO_ALM', 1000), W('CRITICAL', 'LO_LO_ALM', 850)], { kp: 1.2, ti: 300, direct: false }, { sp: 1100, out: 20, mode: 'AUTO' });
  ticas.limits.gate = o.sccSeqReleased;
  // ── F-04001 secundaire lucht ──
  const mFan = kit.dc('M-04001', 'F-04001 SCC combustion air fan (VSD, XL-04001)', U.FAN, 'MOTOR', MOTOR_CFG, 0);
  mFan.meter = { amps: () => (k.fSca.running ? 1.7 * Math.max(2, k.fSca.power) : 0), rpm: () => 1485 * k.fSca.speed };
  const sic04 = kit.pid('SIC-04001', 'F-04001 fan speed (VSD, OTS tag)', U.FAN, '%', 0, 100, () => ({ pv: 100 * k.fSca.speed, status: 'GOOD' }), [], { kp: 0.6, ti: 2, direct: false }, { sp: 30, out: 30, mode: 'CAS' });
  const FAN_MIN = 30;
  const aic = kit.pid('AIC-04001', 'O2 control SCC air F-04001 (OTS tag, PV AIAS-08004)', U.FAN, 'vol%', 0, 25, () => { const a = plant.ai('AIAS-08004'); return { pv: a.pv, status: a.status }; }, [], { kp: 4, ti: 120, direct: false }, { sp: 6, out: FAN_MIN, mode: 'AUTO' });
  aic.outLo = FAN_MIN;
  aic.track = () => (k.fSca.running ? null : FAN_MIN);
  kit.ai('PICA-04002', 'F-04001 discharge pressure (PT-04002)', U.FAN, 'mbarg', 0, 100, [W('WARNING', 'LO_ALM', 3)], () => k.num('145PT-2335'), 1)
    .limits.gate = () => k.fSca.running;
  const tic04 = kit.pid('TIC-04001', 'SCC cooling air via TCV-04001 (OTS tag, PV TICAS-04001)', U.FAN, 'degC', 0, 1600, sccTemp, [], { kp: 0.8, ti: 120, direct: true }, { sp: 1150, out: 20, mode: 'AUTO' });
  tic04.outLo = 20;
  /** SY-04001 maximumselector → SIC-04001 */
  const sy = (): number => Math.max(FAN_MIN, aic.out, tic04.out);
  sic04.casSpProvider = sy;
  kit.ai('TZI-04001', 'TCV-04001 position (TZT-04001)', U.FAN, '%', 0, 100, [], () => 100 * k.oScaNz.pos, 0, 0.2);
  // ── noodschoorsteen ──
  const xvRelease = kit.dc('XV-04001', 'SCC emergency release valve (SPLC, ZSO/ZSC-04001)', U.SCC, 'VALVE', VALVE_CFG, 0, 'Operated by UC-04001 (emergency release logic)');
  const release = { latched: false, cause: null as string | null, test: false };
  plant.state.add('sccUnit.release', release);
  const S = plant.state.add('sccUnit', { o2T: 0, rotLostT: 0 });
  // ── C-04001 natte ontslakker ──
  const mWac = kit.dc('M-04002', 'C-04001 submerged ash conveyor drive (XL-04002)', U.WAC, 'MOTOR', MOTOR_CFG, 0);
  mWac.meter = { amps: () => (k.wac.running ? 4 + 0.08 * k.wac.load : 0), rpm: () => (k.wac.running ? 1450 * k.wac.speedRef : 0) };
  const sicWac = kit.pid('SIC-04002', 'C-04001 conveyor speed (OTS tag)', U.WAC, '%', 0, 100, () => ({ pv: k.wac.running ? 100 * k.wac.speedRef : 0, status: 'GOOD' }), [], { kp: 1, ti: 5, direct: false }, { sp: 60, out: 60, mode: 'MAN' });
  const sias = kit.ai('SIAS-04001', 'C-04001 chain speed (ST-04001)', U.WAC, '%', 0, 100, [W('WARNING', 'LO_ALM', 20), W('CRITICAL', 'LO_LO_ALM', 5)], () => (k.wac.rotation ? 100 * k.wac.speedRef : 0), 0, 1);
  sias.limits.gate = () => mWac.sp === 1;
  kit.ai('LIAS-04001', 'C-04001 water level (LT-04001)', U.WAC, '%', 0, 100, [W('CRITICAL', 'LO_LO_ALM', 20), W('WARNING', 'LO_ALM', 35), W('WARNING', 'HI_ALM', 85), W('CRITICAL', 'HI_HI_ALM', 95)], () => k.num('145LT-2342'), 0, 2);
  kit.ai('LSH-04002', 'C-04001 level high (LS-04002)', U.WAC, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (k.wac.level > 92 ? 1 : 0), 0, 0.1);
  kit.ai('LSL-04001', 'C-04001 level low (LS-04001)', U.WAC, '-', 0, 1, [W('WARNING', 'HI_ALM', 0.5)], () => (k.wac.level < 15 ? 1 : 0), 0, 0.1);
  const xvWater = kit.dc('XV-04002', 'C-04001 water make-up (FC)', U.WAC, 'VALVE', VALVE_CFG, 0, 'Operated by LY-04001 (level on/off)');
  kit.cond(mWac, 'SLL', 'No chain movement (SIAS-04001 SLL, 15 s)', () => S.rotLostT > 15);
  kit.cond(mWac, 'ESD', 'Emergency stop', o.eStop);

  const readyDef: AlarmDef = { module: 'UC-04001', param: 'RESET_READY', description: 'Emergency release: cause cleared, reset possible', unit: U.SCC, area: plant.ctx.area, node: plant.ctx.node, type: 'PROCESS', priority: 'ADVISORY' };
  /** actieve oorzaken van UC-04001 (zonder de testknop) */
  const liveCause = (): string | null => (o.eStop() ? 'Emergency stop' : o.boilerTrip?.() ?? (S.o2T > 30 ? 'O2 boiler outlet low-low (AIAS-08004 SLL)' : null));
  const releaseRemedy = (c: string | null): string => {
    if (!c) return 'cause cleared – RESET UC-04001 closes XV-04001';
    if (/Emergency stop/.test(c)) return 'release the emergency stop buttons (S1/S2/S3-02001, HS-100)';
    if (/pressure high-high/.test(c)) return 'lower the drum pressure below 43.5 barg: open the start-up vent PCV-08002 (PICAS-08001B in MAN > 50 % or AUTO) and/or the export (XV-08001 + PCV-08001)';
    if (/level low-low/.test(c)) return 'refill the drum above −250 mm: feedwater pump P-07005A/B running, FIC-07001 CAS / LICAS-08002 AUTO, IBD XV-08004 closed';
    if (/level high-high/.test(c)) return 'lower the drum level below +200 mm: intermittent blowdown XV-08004, check LICAS-08002 / FIC-07001';
    if (/EV cooler/.test(c)) return 'cool the EV cooler outlet below 260 °C: quench water pump P-09001-A/B running, lances in service (TICA-09006, PICAS-09014)';
    if (/scrubber quench/.test(c)) return 'cool the scrubber quench below 95 °C: P-12002-A/B running, emergency water T-12001 (XV-12001/12002)';
    if (/O2/.test(c)) return 'O2 recovers once the burners are out; check the air fans and the ID fan';
    return 'remove the cause, then RESET UC-04001';
  };
  const resetRelease = (): { ok: boolean; reason?: string } => {
    if (!release.latched) return { ok: true };
    const c = liveCause();
    if (c) return { ok: false, reason: `UC-04001 reset refused – cause still active: ${c}. Remedy: ${releaseRemedy(c)}` };
    release.latched = false;
    release.cause = null;
    S.o2T = 0;
    plant.journal.add({ type: 'EVENT', category: 'PROCESS', area: plant.ctx.area, node: plant.ctx.node, unit: U.SCC, module: 'UC-04001', moduleDesc: 'Emergency release logic', parameter: 'RELEASE', state: 'RESET', desc1: 'XV-04001 closing' });
    return { ok: true };
  };

  return {
    name: 'SCC-CTRL',
    description: 'Naverbrandingskamer: temperatuur, luchtventilator F-04001, noodschoorsteen UC-04001, ontslakker',
    releaseActive: liveCause, releaseRemedy, resetRelease,
    ticas, tics, tic04, sic04, aic04: aic, sicWac, mFan, mWac, xvRelease, xvWater, tia04002, release, sccTemp, kilnOutTemp,
    tChamberHH: () => tia04002.filter((a) => a.pv > 1300).length >= 2,
    sccHH: () => ti.filter((a) => a.pv > 1300).length >= 2,
    units: {
      scc: ['TI-04001A', 'TI-04001B', 'TI-04001C', 'TICAS-04001', 'TI-04001', 'PI-04001A', 'PI-04001B', 'PI-04001C', 'PICA-04001', 'TIA-04002A', 'TIA-04002B', 'TIA-04002C', 'TICS-04002', 'XV-04001'],
      fan: ['M-04001', 'SIC-04001', 'AIC-04001', 'PICA-04002', 'TIC-04001', 'TZI-04001'],
      wac: ['M-04002', 'SIC-04002', 'SIAS-04001', 'LIAS-04001', 'LSH-04002', 'LSL-04001', 'XV-04002'],
    },
    pre(dt: number): void {
      // noodschoorsteen: open op noodstop, ketelbeveiliging (SIS P&ID: trommeldruk SHH, trommelniveau SLL/SHH) of O2
      // laag-laag (30 s); test met HS-04001; blijft open tot reset (operator)
      S.o2T = o.o2LL() ? S.o2T + dt : 0;
      const cause = liveCause() ?? (release.test ? 'Test HS-04001' : null);
      if (cause && !release.latched) {
        release.latched = true;
        release.cause = cause;
        plant.journal.add({ type: 'EVENT', category: 'PROCESS', area: plant.ctx.area, node: plant.ctx.node, unit: U.SCC, module: 'UC-04001', moduleDesc: 'Emergency release logic', parameter: 'RELEASE', state: 'OPEN', desc1: cause });
      }
      plant.alarms.set(readyDef, release.latched && !liveCause(), `UC-04001: cause cleared (${release.cause ?? ''}) – RESET UC-04001 to close XV-04001`, null);
      if (xvRelease.target === 'CAS') xvRelease.casCommand(release.latched ? 1 : 0);
      k.xvRelease.cmd = xvRelease.sp;
      // F-04001
      sic04.track = () => (k.fSca.run ? (o.o2LL() ? 100 : null) : 0);
      k.write('145M013.1.O', mFan.sp === 1 && !mFan.blockOn);
      k.write('145M013.1.RV', Math.max(20, sic04.out));
      tic04.casSpProvider = null;
      if (tic04.target === 'AUTO') tic04.sp = ticas.sp + 50;
      k.oScaNz.cmd = tic04.out / 100;
      // ontslakker
      S.rotLostT = mWac.sp === 1 && !k.wac.rotation ? S.rotLostT + dt : 0;
      k.write('145M015.1.O', mWac.sp === 1 && !mWac.blockOn);
      k.write('145SIC-2350', sicWac.out);
      const lvl = plant.ai('LIAS-04001').pv;
      if (xvWater.target === 'CAS') {
        if (lvl < 50) xvWater.casCommand(1);
        else if (lvl > 70) xvWater.casCommand(0);
      }
      k.write('145LV-2342.O', xvWater.sp === 1);
      k.write('145HV-2313.O', false);
    },
    post(): void {
      xvRelease.position = k.xvRelease.pos;
      mFan.position = k.fSca.run && k.fSca.speed > 0.05 ? 1 : 0;
      mWac.position = k.wac.running ? 1 : 0;
      xvWater.position = k.wac.lvOpen ? 1 : 0;
    },
  };
}
