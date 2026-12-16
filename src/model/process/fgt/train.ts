/**
 * De rookgasreinigingsketen als geheel: ketel → gaskoeltoren → droge reactor → doekenfilter → verzadigingsquench +
 * polishing scrubber → (ID-fan, schouw). De spui van de scrubber gaat via de buffertank terug naar de koeltoren
 * (één tijdstap vertraging). Alleen fysica: setpunten, regelaars en sequenties komen in de controllerlaag.
 */
import { I, type Vec } from '../thermo/thermo';
import { Baghouse } from './baghouse';
import { DryReactor } from './dryReactor';
import { GasCoolingTower } from './gct';
import type { FgtCfg, FgtInletCfg } from './projects';
import { BufferTank, WetScrubber } from './scrubber';
import { MW_TRACE, P_ATM_FGT as P_ATM, emissions, emptyStream, fromEmission, type EmissionKey, type FlueStream } from './stream';

/** rookgas uit de ketel (gasvector + t + p) aanvullen met sporen en stof volgens de inlaatconfiguratie */
export function fgtInlet(gas: { n: ArrayLike<number>; t: number; p?: number }, c: FgtInletCfg): FlueStream {
  const s = emptyStream(gas.t, gas.p ?? P_ATM);
  s.n.set(Array.from(gas.n));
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

export type FgtPoint = 'inlet' | 'gct' | 'reactor' | 'baghouse' | 'stack';

export class FgtTrain {
  readonly gct: GasCoolingTower;
  readonly reactor: DryReactor;
  readonly baghouse: Baghouse;
  readonly scrubber: WetScrubber;
  readonly buffer: BufferTank;
  /** stromen op de meetpunten (laatste stap) */
  readonly at: Record<FgtPoint, FlueStream>;

  constructor(readonly cfg: FgtCfg) {
    this.gct = new GasCoolingTower(cfg.gct);
    this.reactor = new DryReactor(cfg.reactor);
    this.baghouse = new Baghouse(cfg.baghouse);
    this.scrubber = new WetScrubber(cfg.scrubber);
    this.buffer = new BufferTank(cfg.buffer);
    const e = emptyStream();
    this.at = { inlet: e, gct: e, reactor: e, baghouse: e, stack: e };
  }

  /** één tijdstap met rookgas uit de ketel (gasvector [kmol/s] in thermo.SPECIES) */
  stepGas(dt: number, gas: { n: Vec | ArrayLike<number>; t: number; p?: number }): FlueStream {
    return this.step(dt, fgtInlet(gas, this.cfg.inlet));
  }

  step(dt: number, inlet: FlueStream): FlueStream {
    // spui uit de buffertank naar de koeltoren
    const b = this.buffer.out;
    this.gct.inputs.recycle = b.recycle;
    this.gct.inputs.recycleSalts = { salt: b.salts };
    this.gct.inputs.recycleHCl = b.hcl;
    const g1 = this.gct.step(dt, inlet);
    const g2 = this.reactor.step(dt, g1);
    const g3 = this.baghouse.step(dt, g2);
    const g4 = this.scrubber.step(dt, g3);
    this.buffer.step(dt, this.scrubber.out.blowdown, this.scrubber.conc);
    Object.assign(this.at, { inlet, gct: g1, reactor: g2, baghouse: g3, stack: g4 });
    return g4;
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

