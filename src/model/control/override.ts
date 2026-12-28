/**
 * Override-regeling (K-Spice SelectSwitch + DcsPidController met external reset feedback).
 *
 * Meerdere regelaars sturen één eindorgaan; de selector neemt de laagste (LOW) of hoogste (HIGH) uitgang. De
 * regelaars die niet geselecteerd zijn, volgen via externe reset de geselecteerde uitgang, zodat er geen windup is
 * en de overname stootvrij gebeurt. Typisch in een verbrandingsinstallatie: de ID-fan regelt de ovendruk, maar een
 * limietregelaar op de motorstroom of de rookgastemperatuur neemt over als die grens bereikt wordt.
 *
 * Als blok in het model zetten ná de regelaars (fase CONTROL); het eindorgaan leest `out`.
 */
import type { Pid } from './pid';

export class OverrideSelector {
  out = 0;
  /** index van de geselecteerde regelaar */
  selected = 0;
  /** tag van de geselecteerde regelaar */
  selectedTag = '';

  constructor(
    readonly tag: string,
    readonly mode: 'LOW' | 'HIGH',
    readonly pids: Pid[],
  ) {
    if (!pids.length) throw new Error(`${tag}: geen regelaars`);
    this.out = pids[0].out;
    this.selectedTag = pids[0].tag;
  }

  execute(): void {
    let k = 0;
    this.pids.forEach((p, i) => {
      const better = this.mode === 'LOW' ? p.out < this.pids[k].out : p.out > this.pids[k].out;
      if (better) k = i;
    });
    this.selected = k;
    this.selectedTag = this.pids[k].tag;
    this.out = this.pids[k].out;
    this.pids.forEach((p, i) => {
      p.overridden = i !== k;
      if (i !== k) p.externalReset(this.out);
    });
  }
}
