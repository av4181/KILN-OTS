/**
 * De rookgasreinigingsketen als geheel: ketel → gaskoeltoren → droge reactor → doekenfilter → verzadigingsquench +
 * GGH1 (ruwe zijde) → verzadigingsquench +
 * polishing scrubber → GGH1 (schone zijde) → (GGH2, ID-fan, schouw). De spui van de scrubber gaat via de buffertank terug naar de koeltoren
 * via T-09002 en de lansen (één tijdstap vertraging). Het filterstof gaat naar T-10001; F-10001 recirculeert een deel
 * naar de reactor, F-10002 brengt de rest naar de silo T-10002. Alleen fysica: setpunten, regelaars en sequenties komen in de controllerlaag.
 */
import { I, type Vec } from '../thermo/thermo';
import { Baghouse } from './baghouse';
import { DryReactor } from './dryReactor';
import { GasCoolingTower } from './gct';
import type { FgtCfg, FgtInletCfg } from './projects';
import { WetScrubber } from './scrubber';
import { QuenchWaterSystem } from './quenchWater';
import { ResidueSystem } from './residue';
import { LimeSystem } from './limeSystem';
import { GasGasHeater } from './ggh';
import { EmergencyWaterTank } from './emergencyTank';
import { Scr, Sncr } from './denox';
import { MW_TRACE, P_ATM_FGT as P_ATM, emissions, emptyStream, fromEmission, type EmissionKey, type FlueStream } from './stream';

/** rookgas naar de rookgasreiniging: gasvector [kmol/s], t, p, en optioneel NO/NO2 [kmol/s] uit het NOx-model */
export interface FgtGasIn { n: ArrayLike<number>; t: number; p?: number; no?: number; no2?: number }

/** rookgas uit de ketel (gasvector + t + p) aanvullen met sporen en stof volgens de inlaatconfiguratie */
export function fgtInlet(gas: FgtGasIn, c: FgtInletCfg): FlueStream {
  const s = emptyStream(gas.t, gas.p ?? P_ATM);
  s.n.set(Array.from(gas.n));
  s.tr.NO = Math.max(0, gas.no ?? 0);
  s.tr.NO2 = Math.max(0, gas.no2 ?? 0);
  s.tr.SO3 = s.n[I.SO2] * c.so3FromSO2;
  s.n[I.SO2] *= 1 - c.so3FromSO2;
  s.tr.HBr = fromEmission(s, c.hbr, c.o2Ref) / MW_TRACE.HBr;
  const hg = fromEmission(s, c.hg, c.o2Ref);
  s.tr.Hg2 = hg * c.hgOxidized;
  s.tr.Hg0 = hg * (1 - c.hgOxidized);
  s.tr.PCDD = fromEmission(s, c.pcdd, c.o2Ref) * 1e6; // ng/s (fromEmission rekent mg → kg)
  s.s.ash = fromEmission(s, c.dust, c.o2Ref);
  return s;
}

/** meetpunten: ggh = ruw gas na GGH1 (quenchinlaat), scrubber = uitlaat scrubber (vóór GGH1), stack = schoon gas na GGH1 */
export type FgtPoint = 'inlet' | 'gct' | 'reactor' | 'baghouse' | 'ggh' | 'scrubber' | 'stack';

export class FgtTrain {
  readonly gct: GasCoolingTower;
  readonly reactor: DryReactor;
  readonly baghouse: Baghouse;
  readonly scrubber: WetScrubber;
  readonly qw: QuenchWaterSystem;
  readonly residue: ResidueSystem;
  /** kalkopslag en -dosering (LSD/LSF); de controller zet de geleverde kalk in de reactor */
  readonly lime: LimeSystem;
  /** GGH1 E-12001 en noodwatertank T-12001 */
  readonly ggh: GasGasHeater;
  readonly emTank: EmergencyWaterTank;
  /** DeNOx (alleen als de configuratie er een heeft) */
  readonly sncr: Sncr | null;
  readonly scr: Scr | null;
  /** stromen op de meetpunten (laatste stap) */
  readonly at: Record<FgtPoint, FlueStream>;

  constructor(readonly cfg: FgtCfg) {
    this.gct = new GasCoolingTower(cfg.gct);
    this.reactor = new DryReactor(cfg.reactor);
    this.baghouse = new Baghouse(cfg.baghouse);
    this.scrubber = new WetScrubber(cfg.scrubber);
    this.qw = new QuenchWaterSystem(cfg.quenchWater);
    this.residue = new ResidueSystem(cfg.residue);
    this.lime = new LimeSystem(cfg.lime);
    this.ggh = new GasGasHeater(cfg.ggh);
    this.emTank = new EmergencyWaterTank(cfg.emergencyTank);
    this.sncr = cfg.denox?.sncr ? new Sncr(cfg.denox.sncr) : null;
    this.scr = cfg.denox?.scr ? new Scr(cfg.denox.scr) : null;
    const e = emptyStream();
    this.at = { inlet: e, gct: e, reactor: e, baghouse: e, ggh: e, scrubber: e, stack: e };
  }

  /** één tijdstap met rookgas uit de ketel (gasvector [kmol/s] in thermo.SPECIES) */
  stepGas(dt: number, gas: FgtGasIn): FlueStream {
    return this.step(dt, fgtInlet(gas, this.cfg.inlet));
  }

  step(dt: number, raw: FlueStream): FlueStream {
    const inlet = this.sncr ? this.sncr.apply(raw) : raw;
    // lanswater en verstuivingslucht uit het watersysteem (T-09002, pompen, TCV's, perslucht)
    const q = this.qw.out;
    for (let k = 0; k < this.cfg.gct.lances; k++) {
      this.gct.inputs.lanceWater[k] = q.lance[k] ?? 0;
      this.gct.inputs.lanceAir[k] = q.air[k] ?? 0;
      this.gct.inputs.inService[k] = this.qw.inputs.inService[k] ?? true;
    }
    this.gct.inputs.waterSalt = q.tds;
    this.gct.inputs.waterAcid = q.acid;
    this.gct.inputs.waterT = q.t;
    // recirculatie uit T-10001 (vorige stap) naar de reactor
    const r = this.residue.out;
    this.reactor.inputs.recirc = r.recircSolids;
    this.reactor.inputs.airRecirc = r.recirc > 0 || this.residue.inputs.recircBlower ? this.cfg.residue.airRecirc : 0;
    this.lime.step(dt);
    const g1 = this.gct.step(dt, inlet);
    const g2 = this.reactor.step(dt, g1);
    const g3 = this.baghouse.step(dt, g2);
    this.residue.step(dt, this.baghouse.out.discharged, this.baghouse.out.tOut);
    const gh = this.ggh.hot(g3);
    // noodwater uit T-12001 (de controller zet de kleppen; het debiet volgt uit de tankdruk)
    this.emTank.step(dt);
    this.scrubber.inputs.emergency = this.emTank.out.flow / Math.max(1e-6, this.cfg.scrubber.quench.emergencyMax);
    const g4 = this.scrubber.step(dt, gh);
    const g5c = this.ggh.cold(dt, g4);
    const g5 = this.scr ? this.scr.apply(g5c, dt) : g5c;
    this.qw.step(dt, this.scrubber.out.blowdown, this.scrubber.conc, this.scrubber.T);
    Object.assign(this.at, { inlet, gct: g1, reactor: g2, baghouse: g3, ggh: gh, scrubber: g4, stack: g5 });
    return g5;
  }

  /** emissies op een meetpunt [mg/Nm³ droog bij de referentie-O2] */
  emissions(p: FgtPoint = 'stack'): Record<EmissionKey, number> {
    return emissions(this.at[p], this.cfg.inlet.o2Ref);
  }

  /** totale drukval GCT → uitlaat scrubber [Pa] */
  get dp(): number {
    return (this.at.inlet.p - this.at.stack.p) * 1e5;
  }
}

