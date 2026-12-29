/**
 * DCS-configuratie van de vloeistoflansen volgens de P&ID's (RK & SCC lances feeding, HCV-lans L-02003 in de
 * kilnbrander en HCV-lans L-04002 in de SCC-brander).
 *
 * Elke vloeistoflijn (aanvoer vanaf de klantgrens TIALOC/CLIENT):
 *   PIA (aanvoerdruk, AL) ─ XV-a ─ XV-b (ZSO/ZSC, FC) ─ FT/FICA (AH) → FCV (FC) ─ PIA (lansdruk, AH) ─ lans
 * Vernevelingslucht (atomizing air, behalve pasteus afval L-02002):
 *   P&ID: PCV (3 barg) ─ XV (ZSO/ZSC) ─ FT/FICAS (AL SLL) → FCV ─ PIAS (AL SLL) ─ lans
 *   P&ID: PCV ─ FT/FIAS (AL SLL) ─ XV-0x009 (ZSO/ZSC) ─ lans (gedeeld door HCV en HCV-halogeen)
 * De SLL van de vernevelingslucht sluit de blokkleppen van de vloeistof (gestippelde lijnen op de P&ID).
 *
 * Setpoint: FICA in AUTO (operator) of CAS vanuit de temperatuurregeling (gestippelde softwarelijn op de P&ID):
 *   LCV / pasteus ("koelend" afval): SP = max · (50 − TICS-04002.OUT)/50 in de kiln, max · (20 − TICAS-04001.OUT)/20 in de SCC
 *   HCV ("verwarmend" afval):       SP = max · (OUT − 50)/50  (OTS-interpretatie)
 * Sequentie per lijn (OTS-tag EM-xxxxx, LanceSequence – afgeleid van de SCR/SNCR-sequentie FD 02.7):
 *   START = verneveling open → blokkleppen open → debietregeling vrij; STOP = debiet naar nul → blokkleppen dicht →
 *   lans 30 s doorblazen → verneveling dicht. Stopvoorwaarden: aanvoerdruk laag-laag (10 s), debiet laag-laag bij open
 *   kleppen (lans verstopt, 60 s). Geforceerde stop: noodstop, vrijgave kamer/brander weg, verneveling laag-laag,
 *   terugmeldfout blokklep. Alarmen op druk/debiet enkel actief met open kleppen (FD 02.7 §4).
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { DiscreteDevice } from '../model/control/discrete';
import { LanceSequence, type LanceSeqIo } from '../model/control/lanceSequence';
import type { LiquidLance } from '../model/process/kiln/lance';
import { VALVE_CFG, W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export interface LanceLine {
  /** lijn/lans, bv. 'L-02001' of 'L-02003A' (HCV) / 'L-02003B' (HCV halogen) */
  id: string;
  /** naam van de lans */
  lance: string;
  name: string;
  lanceObj: LiquidLance;
  tags: { piaSup: string; xvA: string; xvB: string; fica: string; ft: string; fcv: string; piaLance: string };
  /** vernevelingslucht: eigen of gedeeld (0005/0006, de eerste lijn draagt het luchtdebiet) */
  atom?: { xv: string; fic: string; ft: string; fcv?: string; pias?: string; nomNm3h: number; shared?: LanceLine; carrier?: boolean };
  em: string;
  /** voorwaarde om de lans te gebruiken (kamer op temperatuur / brander in bedrijf); null = OK */
  permissive: () => string | null;
  /** CAS-setpoint [kg/h] */
  casSp: () => number;
  eStop: () => boolean;
}

export interface LanceUnit extends ControlUnit {
  line: LanceLine;
  xvA: DiscreteDevice;
  xvB: DiscreteDevice;
  fica: Pid;
  atomXv?: DiscreteDevice;
  atomFic?: Pid;
  em: LanceSequence;
  /** vernevelingslucht gevraagd door deze lijn */
  atomReq(): boolean;
  inService(): boolean;
  /** tweede lijn die dezelfde vernevelingslucht gebruikt (HCV-halogeen bij HCV) */
  partner?: LanceUnit;
  pre(dt?: number): void;
  post(): void;
  modules: string[];
}

/** per lijn: de configuratie (tags, lans, voorwaarden) zit in LanceLine; partner = lijn met gedeelde vernevelingslucht */
export function buildLanceUnit(ctx: UnitContext, proc: { line: LanceLine }, ports: { partner?: LanceUnit } = {}): LanceUnit {
  const { plant, kit } = ctx;
  const L = proc.line;
  const shared = ports.partner;
  const l = L.lanceObj, c = l.cfg, t = L.tags, U = L.lance;
  const max = c.maxKgh;
  // ── analoge ingangen ──
  const supplyBarg = (): number => (l.pumpRunning ? c.pPumpBarg * (1 - 0.25 * (l.kgs / (max / 3600)) ** 2) : 0);
  const piaSup = kit.ai(t.piaSup, `${L.name} supply pressure`, U, 'barg', 0, 25, [W('WARNING', 'LO_ALM', 0.5 * c.pPumpBarg)], supplyBarg, 1);
  const piaLance = kit.ai(t.piaLance, `${L.name} pressure at lance ${L.lance}`, U, 'barg', 0, 25, [W('WARNING', 'HI_ALM', 0.9 * c.pPumpBarg)], () => l.pLance, 2);
  // ── kleppen ──
  const xvA = kit.dc(t.xvA, `${L.name} block valve 1 (FC)`, U, 'VALVE', VALVE_CFG, 0);
  const xvB = kit.dc(t.xvB, `${L.name} block valve 2 (FC)`, U, 'VALVE', VALVE_CFG, 0);
  let atomXv: DiscreteDevice | undefined;
  let atomFic: Pid | undefined;
  const a = L.atom;
  if (a && !a.shared) {
    atomXv = kit.dc(a.xv, `Atomizing air ${L.lance} (FC)`, U, 'VALVE', VALVE_CFG, 0);
    const pv = () => ({ pv: l.atomNm3h, status: 'GOOD' as const });
    const specs = [W('WARNING', 'LO_ALM', 0.6 * a.nomNm3h), W('CRITICAL', 'LO_LO_ALM', 0.4 * a.nomNm3h)];
    atomFic = a.fcv
      ? kit.pid(a.fic, `Atomizing air ${L.lance} (${a.ft}) → ${a.fcv}`, U, 'Nm3/h', 0, 250, pv, specs, { kp: 0.6, ti: 3, direct: false }, { sp: a.nomNm3h, out: 0, mode: 'AUTO' })
      : undefined;
    if (!a.fcv) kit.ai(a.fic, `Atomizing air ${L.lance} (${a.ft})`, U, 'Nm3/h', 0, 250, specs, () => l.atomNm3h, 0);
    if (a.pias) kit.ai(a.pias, `Atomizing air pressure at ${L.lance}`, U, 'barg', 0, 6, [W('WARNING', 'LO_ALM', 1.2), W('CRITICAL', 'LO_LO_ALM', 0.8)], () => l.pAtom, 2)
      .limits.gate = () => (atomXv?.position ?? 0) > 0.98;
    if (atomFic) atomFic.limits.gate = () => (atomXv?.position ?? 0) > 0.98;
    else plant.ai(a.fic).limits.gate = () => (atomXv?.position ?? 0) > 0.98;
  }
  const atomFlow = (): number => (a ? (a.shared ? a.shared.lanceObj.atomNm3h : l.atomNm3h) : Infinity);
  const atomLL = (): boolean => !!a && atomFlow() < 0.4 * (a.shared?.atom?.nomNm3h ?? a.nomNm3h);
  const atomXvDev = (): DiscreteDevice | undefined => atomXv ?? shared?.atomXv;
  // ── debietregeling ──
  const fica = kit.pid(t.fica, `${L.name} flow (${t.ft}) → ${t.fcv}`, U, 'kg/h', 0, Math.round(max * 1.2), () => ({ pv: l.kgh, status: 'GOOD' }), [W('WARNING', 'HI_ALM', max)], { kp: 0.6, ti: 6, direct: false }, { sp: Math.round(max * 0.4), out: 0, mode: 'AUTO' });
  fica.casSpProvider = () => Math.max(0, Math.min(max, L.casSp()));
  // ── vergrendelingen ──
  for (const d of [xvA, xvB]) {
    kit.cond(d, 'ESD', 'Emergency stop', L.eStop);
    kit.cond(d, 'PERM', 'Lance permissive lost (chamber / burner)', () => d.sp === 1 && L.permissive() !== null);
    if (a) kit.cond(d, 'ATOM', `Atomizing air low-low (${a.shared?.atom?.fic ?? a.fic} SLL)`, () => d.sp === 1 && atomLL());
  }
  // ── sequentie (SCR-patroon, zie lanceSequence.ts) ──
  const xvFail = (): DiscreteDevice | undefined => [xvA, xvB].find((d) => d.failActive);
  const S = plant.state.add(`lanceUnit.${L.id}`, { supLowT: 0, flowLowT: 0 });
  const atomTag = a ? (a.shared?.atom?.xv ?? a.xv) : '–';
  const io: LanceSeqIo = {
    startConds: () => [
      { text: `Vrijgave kamer / brander${L.permissive() ? ` – ${L.permissive()}` : ''}`, ok: L.permissive() === null },
      { text: 'Noodstop niet actief', ok: !L.eStop() },
      { text: `Blokkleppen ${t.xvA} / ${t.xvB} beschikbaar (geen storing, dicht)`, ok: !xvFail() && xvA.position < 0.02 && xvB.position < 0.02 },
      { text: `Aanvoerdruk ${t.piaSup} > L`, ok: piaSup.pv > 0.5 * c.pPumpBarg },
      ...(a ? [{ text: `Vernevelingslucht beschikbaar (${atomTag} geen storing)`, ok: !(atomXvDev()?.failActive ?? false) }] : []),
    ],
    stopConds: [
      { id: 'PSLL', text: `Aanvoerdruk laag-laag ${t.piaSup} (10 s)`, active: () => S.supLowT >= 10 },
      { id: 'FSLL', text: `Debiet laag-laag ${t.fica} bij open kleppen – lans verstopt? (60 s)`, active: () => S.flowLowT >= 60 },
    ],
    tripConds: [
      { id: 'ESD', text: 'Noodstop', active: L.eStop },
      { id: 'PERM', text: 'Vrijgave kamer / brander weggevallen', active: () => L.permissive() !== null },
      ...(a ? [{ id: 'ATOM', text: `Vernevelingslucht laag-laag (${a.shared?.atom?.fic ?? a.fic} SLL)`, active: atomLL }] : []),
      { id: 'ZS', text: `Terugmeldfout blokklep ${t.xvA} / ${t.xvB}`, active: () => !!xvFail() },
    ],
    hasAtom: !!a,
    atomOk: () => !a || ((atomXvDev()?.position ?? 0) > 0.98 && atomFlow() > 0.6 * (a.shared?.atom?.nomNm3h ?? a.nomNm3h)),
    blockOpen: () => xvA.position > 0.98 && xvB.position > 0.98,
    blockClosed: () => xvA.position < 0.02 && xvB.position < 0.02,
    supplyOk: () => piaSup.pv > 0.5 * c.pPumpBarg,
    flowLow: () => l.kgh < 0.03 * max,
    tags: { atom: atomTag, atomFlow: a ? (a.shared?.atom?.fic ?? a.fic) : '–', xvA: t.xvA, xvB: t.xvB, fica: t.fica, supply: t.piaSup },
    out: { atom: false, block: false, service: false },
  };
  const em = plant.addModule(new LanceSequence(plant.ctx, L.em, `${L.name} lance sequence (${L.lance})`, U, io));
  const service = (): boolean => io.out.service;
  // alarmen op druk en debiet enkel met open blokkleppen (FD 02.7 §4)
  piaSup.limits.gate = () => xvA.position > 0.98;
  piaLance.limits.gate = () => xvA.position > 0.98 && xvB.position > 0.98;
  fica.limits.gate = () => xvA.position > 0.98 && xvB.position > 0.98;
  fica.track = () => (service() && xvA.position > 0.98 && xvB.position > 0.98 ? null : 0);
  const unit: LanceUnit = {
    name: `${L.id}-CTRL`,
    description: `Lans ${L.id}: ${L.name}`,
    line: L, xvA, xvB, fica, atomXv, atomFic, em,
    atomReq: () => io.out.atom,
    inService: () => service() && xvA.position > 0.98 && xvB.position > 0.98,
    modules: [t.piaSup, t.xvA, t.xvB, t.fica, t.piaLance, ...(a && !a.shared ? [a.xv, a.fic, ...(a.pias ? [a.pias] : [])] : []), L.em],
    pre(dt = 1): void {
      S.supLowT = em.step === 4 && piaSup.pv < 0.3 * c.pPumpBarg ? S.supLowT + dt : 0;
      S.flowLowT = em.step === 4 && fica.sp > 0.1 * max && l.kgh < 0.05 * max ? S.flowLowT + dt : 0;
      xvA.casCommand(io.out.block ? 1 : 0);
      xvB.casCommand(io.out.block ? 1 : 0);
      // vernevelingslucht: de draaglijn opent de klep als één van beide lijnen ze vraagt
      if (a && !a.shared) atomXv!.casCommand(io.out.atom || (unit.partner?.atomReq() ?? false) ? 1 : 0);
      l.pumpRun = true; // aanvoer vanaf de klantgrens (geen pomp in dit pakket)
      l.hvCmd = xvA.sp === 1 && !xvA.blockOn;
      l.hv2Cmd = xvB.sp === 1 && !xvB.blockOn;
      l.fvCmd = fica.out / 100;
      if (a && !a.shared) {
        l.atomXvCmd = atomXv!.sp === 1;
        l.atomFvCmd = atomFic ? atomFic.out / 100 : 1;
        if (atomFic) atomFic.track = () => (atomXv!.position > 0.5 ? null : 0);
      } else if (a?.shared) {
        // gedeelde verneveling: kwaliteit volgt het luchtdebiet van de draaglijn
        const carrier = a.shared.lanceObj;
        l.atomCmd = carrier.atomNm3h > 0.6 * (a.shared.atom?.nomNm3h ?? 1);
        l.atomLoss = carrier.atomLoss;
      }
    },
    post(): void {
      xvA.position = l.hvPos;
      xvB.position = l.hv2Pos;
      if (atomXv) atomXv.position = l.atomXvPos;
    },
  };
  if (shared) shared.partner = unit;
  return unit;
}
