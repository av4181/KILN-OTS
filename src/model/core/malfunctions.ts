/**
 * Storingsbeheer voor de instructeur, naar het voorbeeld van K-Spice/D-SPICE (Malfunctions):
 *  - één register van alle toestellen met storingen, met een groep (soort toestel of procesdeel)
 *  - een storing kan meteen gezet worden, of gepland met een vertraging en een aanloopramp
 *    (bv. "lek verdamperpijp van 0 naar 0,5 kg/s over 10 min, beginnend over 2 min")
 *  - overzicht van de actieve storingen en "alles terug normaal"
 *  - elke wijziging gaat naar het journaal; de planning gaat mee in snapshots
 */

export interface MalfDef {
  id: string;
  label: string;
  min: number;
  max: number;
  default: number;
  unit?: string;
}
/** alles wat storingen heeft (zelfde vorm als Malfunctional in het procesmodel) */
export interface MalfTarget {
  readonly tag: string;
  malfunctions(): MalfDef[];
  setMalfunction(id: string, v: number): void;
  getMalfunction(id: string): number;
}

export interface MalfSchedule {
  tag: string;
  id: string;
  /** eindwaarde */
  to: number;
  /** vertraging vóór de storing begint [s] */
  delay: number;
  /** duur van de ramp naar de eindwaarde [s]; 0 = meteen */
  ramp: number;
  /** verstreken tijd sinds het plannen [s] */
  t: number;
  /** beginwaarde, vastgelegd als de vertraging voorbij is */
  from: number | null;
}

export type MalfLogger = (tag: string, id: string, state: string, text: string) => void;

export class MalfunctionManager {
  private readonly targets = new Map<string, { target: MalfTarget; group: string }>();
  readonly scheduled: MalfSchedule[] = [];
  logger: MalfLogger | null = null;

  /** toestel registreren; een tweede registratie met dezelfde tag vervangt de eerste niet */
  register(target: MalfTarget, group = ''): void {
    if (!this.targets.has(target.tag)) this.targets.set(target.tag, { target, group });
  }
  has(tag: string): boolean {
    return this.targets.has(tag);
  }
  target(tag: string): MalfTarget | undefined {
    return this.targets.get(tag)?.target;
  }

  /** alle toestellen met hun storingen en actuele waarden */
  list(): { tag: string; group: string; defs: (MalfDef & { value: number })[] }[] {
    return [...this.targets.values()].map(({ target, group }) => ({
      tag: target.tag,
      group,
      defs: target.malfunctions().map((d) => ({ ...d, value: target.getMalfunction(d.id) })),
    }));
  }
  /** storingen die niet op hun standaardwaarde staan */
  active(): { tag: string; id: string; label: string; value: number; unit?: string }[] {
    const out: { tag: string; id: string; label: string; value: number; unit?: string }[] = [];
    for (const { target } of this.targets.values()) {
      for (const d of target.malfunctions()) {
        const v = target.getMalfunction(d.id);
        if (Math.abs(v - d.default) > 1e-9) out.push({ tag: target.tag, id: d.id, label: d.label, value: v, unit: d.unit });
      }
    }
    return out;
  }

  private def(tag: string, id: string): { target: MalfTarget; d: MalfDef } {
    const target = this.targets.get(tag)?.target;
    if (!target) throw new Error(`geen toestel met storingen: ${tag}`);
    const d = target.malfunctions().find((x) => x.id === id);
    if (!d) throw new Error(`${tag} heeft geen storing ${id}`);
    return { target, d };
  }

  /** storing meteen zetten (begrensd tot het bereik) */
  set(tag: string, id: string, value: number): void {
    const { target, d } = this.def(tag, id);
    const v = Math.min(d.max, Math.max(d.min, value));
    target.setMalfunction(id, v);
    this.logger?.(tag, id, Math.abs(v - d.default) > 1e-9 ? 'ACTIVE' : 'CLEARED', `${d.label}: ${+v.toFixed(4)}${d.unit ? ' ' + d.unit : ''}`);
  }

  /** storing plannen met vertraging en ramp; een eerdere planning voor dezelfde storing wordt vervangen */
  schedule(tag: string, id: string, value: number, opts: { delay?: number; ramp?: number } = {}): MalfSchedule {
    const { d } = this.def(tag, id);
    this.cancel(tag, id);
    const s: MalfSchedule = { tag, id, to: Math.min(d.max, Math.max(d.min, value)), delay: Math.max(0, opts.delay ?? 0), ramp: Math.max(0, opts.ramp ?? 0), t: 0, from: null };
    this.scheduled.push(s);
    this.logger?.(tag, id, 'SCHEDULED', `${d.label}: → ${+s.to.toFixed(4)} na ${s.delay} s, ramp ${s.ramp} s`);
    return s;
  }
  cancel(tag: string, id: string): void {
    const i = this.scheduled.findIndex((s) => s.tag === tag && s.id === id);
    if (i >= 0) this.scheduled.splice(i, 1);
  }

  /** alle storingen terug naar hun standaardwaarde en alle planningen weg */
  clearAll(): void {
    this.scheduled.length = 0;
    for (const a of this.active()) {
      const { d } = this.def(a.tag, a.id);
      this.set(a.tag, a.id, d.default);
    }
  }

  /** rekenstap: geplande storingen laten verlopen */
  tick(dt: number): void {
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      const s = this.scheduled[i];
      s.t += dt;
      if (s.t < s.delay - 1e-9) continue;
      const { target } = this.def(s.tag, s.id);
      if (s.from === null) s.from = target.getMalfunction(s.id);
      const f = s.ramp > 0 ? Math.min(1, (s.t - s.delay) / s.ramp) : 1;
      if (f >= 1) {
        this.scheduled.splice(i, 1);
        this.set(s.tag, s.id, s.to);
      } else target.setMalfunction(s.id, s.from + (s.to - s.from) * f);
    }
  }
}
