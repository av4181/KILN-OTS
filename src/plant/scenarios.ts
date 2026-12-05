/**
 * Begintoestanden (initial conditions) voor het procesmodel, met de tijdelijke basisregeling.
 * Later vervangen door IC's/snapshots van de OTS (zoals de scenario-engine in HDPE-OTS).
 */
import { RotaryKilnPlant } from './plant';
import { BasicControl } from './basicControl';

/** Koude installatie: alles op omgevingstemperatuur, ventilatoren uit, ontslakker gevuld, chute leeg. */
export function coldPlant(): { p: RotaryKilnPlant; c: BasicControl } {
  const p = new RotaryKilnPlant();
  const c = new BasicControl(p);
  c.enabled = false;
  return { p, c };
}

/**
 * Normaal bedrijf (OXI): bekleding warm, 3000 kg/h vast afval (SW1), 300 kg/h HiCal-vloeistof in de SCC,
 * steunbranders in MOD, 3 h gesimuleerd tot (quasi-)stationair.
 */
export function normalOperation(hours = 3): { p: RotaryKilnPlant; c: BasicControl } {
  const p = new RotaryKilnPlant();
  const c = new BasicControl(p);
  c.lanceSp.LHS = 300;
  c.on.kbu = true;
  c.on.sbu = true;
  p.preheat();
  p.run(hours * 3600, 1, () => c.step(1));
  return { p, c };
}

/** helper: simuleer met regeling */
export function runWith(p: RotaryKilnPlant, c: BasicControl, seconds: number, each?: (t: number) => void): void {
  for (let k = 0; k < seconds; k++) {
    each?.(k);
    c.step(1);
    p.step(1);
  }
}
