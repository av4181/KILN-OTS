/**
 * DeNOx-regeling (alleen voor installaties met een SNCR of SCR in de FGT-configuratie).
 *
 *   AI-DNX01   NOx aan de schouw [mg/Nm³ droog bij de referentie-O2]
 *   AI-DNX02   NH3-slip aan de schouw [mg/Nm³]
 *   AIC-DNX01  NOx-regelaar → dosering reagens [%], met voorwaartskoppeling op de NOx vóór de DeNOx
 *   Vergrendelingen (uitgang naar 0 % via tracking):
 *     SNCR: temperatuur naverbrander buiten het venster (< 850 °C slip, > 1100 °C verbranding tot NO)
 *     SCR:  katalysator onder de minimumtemperatuur (ammoniumbisulfaat)
 * Storingen van de SNCR/SCR staan in het storingsbeheer onder "Rookgasreiniging".
 */
import type { Plant } from '../model/control/plant';
import type { Pid } from '../model/control/pid';
import type { AnalogInput } from '../model/control/ai';
import type { FgtTrain } from '../model/process/fgt/train';
import { emission } from '../model/process/fgt/stream';
import { W } from './dcsKit';
import type { ControlUnit, UnitContext } from './unit';

export interface DenoxUnit extends ControlUnit {
  nox: AnalogInput;
  slip: AnalogInput;
  aic: Pid;
  /** waarom de dosering vergrendeld is (null = vrij) */
  blocked(): string | null;
  /** fase POST: regelaaruitgang → reagensdosering SNCR/SCR */
  post(): void;
}

/** wat de DeNOx-regeling van de rest van de installatie nodig heeft */
export interface DenoxPorts {
  /** temperatuur in de naverbrander [°C] (SNCR-venster) */
  tFurnace?: () => number;
}

/** null als de FGT-configuratie geen SNCR of SCR heeft; de oproeper neemt de unit op in het register (post) */
export function buildDenoxUnit(ctx: UnitContext, proc: { fgt: FgtTrain }, ports: DenoxPorts = {}, cfg: { unit?: string; noxSp?: number } = {}): DenoxUnit | null {
  const { plant, kit } = ctx;
  const { fgt } = proc;
  const opts = { ...cfg, ...ports };
  const sncr = fgt.sncr, scr = fgt.scr;
  if (!sncr && !scr) return null;
  const unit = opts.unit ?? 'DENOX';
  const o2Ref = fgt.cfg.inlet.o2Ref;
  const nox = kit.ai('AI-DNX01', 'NOx at stack (as NO2, dry, ref. O2)', unit, 'mg/Nm3', 0, 400, [W('WARNING', 'HI_ALM', 180), W('CRITICAL', 'HI_HI_ALM', 200)], () => fgt.emissions('stack').NOx, 0, 30);
  const slip = kit.ai('AI-DNX02', 'NH3 slip at stack', unit, 'mg/Nm3', 0, 50, [W('WARNING', 'HI_ALM', 10), W('CRITICAL', 'HI_HI_ALM', 20)], () => fgt.emissions('stack').NH3, 1, 30);
  /** NOx vóór de DeNOx [mg/Nm³]: voor de voorwaartskoppeling */
  const noxIn = (): number => emission(fgt.at.ggh, 'NOx', o2Ref);
  const sp0 = opts.noxSp ?? 150;
  const aic = kit.pid('AIC-DNX01', 'NOx control → DeNOx reagent dosing', unit, 'mg/Nm3', 0, 400, () => ({ pv: nox.pv, status: nox.status }), [],
    { kp: 0.3, ti: 120, direct: true, ff: () => Math.min(60, Math.max(0, (noxIn() - sp0) * 0.15)) }, { sp: sp0, out: 0, mode: 'AUTO' });
  const blocked = (): string | null => {
    if (sncr && opts.tFurnace) {
      const t = opts.tFurnace();
      if (t < 850) return `SNCR: naverbrander te koud (${Math.round(t)} °C < 850 °C)`;
      if (t > 1100) return `SNCR: naverbrander te heet (${Math.round(t)} °C > 1100 °C)`;
    }
    if (scr && scr.out.t < scr.cfg.tMin) return `SCR: katalysator te koud (${Math.round(scr.out.t)} °C < ${scr.cfg.tMin} °C)`;
    return null;
  };
  aic.track = () => (blocked() ? 0 : null);
  for (const m of [sncr, scr]) if (m) plant.malfunctions.register(m, 'Rookgasreiniging');
  return {
    name: 'DENOX-CTRL',
    description: `DeNOx-regeling (${sncr ? 'SNCR' : 'SCR'})`,
    nox, slip, aic, blocked,
    post() {
      const u = aic.out / 100;
      if (sncr) {
        if (opts.tFurnace) sncr.inputs.tFurnace = opts.tFurnace();
        sncr.inputs.reagent = u;
      }
      if (scr) scr.inputs.reagent = sncr ? 0 : u;
    },
  };
}
