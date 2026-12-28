/**
 * Herkomst van het rookgas per afvalstroom, naar K-Spice Tracer.
 *
 * Per bron (afvalsoort, vloeibaar afval van een lans, olie van de steunbranders) wordt bijgehouden hoeveel chloor,
 * zwavel, fluor, stikstof, as en warmte ze nu aanbrengt. Elke bron gaat door een eigen buffer (vast afval brandt in
 * het bed over minuten uit, vloeistof en olie in seconden) en daarna door dezelfde gasweg (ketel, rookgasreiniging).
 * Het aandeel van een bron in een element op de schouw is haar aandeel in de uitstroom van die buffers.
 *
 * Toepassing: "welk afval veroorzaakt de HCl-piek?", "hoeveel van de NOx komt van de steunbrander?". Het is een
 * herkomstverdeling, geen tweede verbrandingsmodel: de concentraties zelf blijven uit het procesmodel komen.
 *
 * NOx: de herkomst volgt de brandstofstikstof; de thermische NOx van de olie telt mee als stikstof-equivalent
 * (NO uit de oliefactor gedeeld door een gemiddelde omzettingsgraad van 20 %).
 */
import type { ResolvedFuel } from '../thermo/fuel';

export const TRACER_ELEMENTS = ['Cl', 'S', 'F', 'N', 'ash', 'heat'] as const;
export type TracerElement = (typeof TRACER_ELEMENTS)[number];

/** verblijftijd in het bed of de vlam per fase [s], en van de gemeenschappelijke gasweg [s] */
const TAU_PHASE: Record<string, number> = { solid: 300, liquid: 20, gas: 10 };
const TAU_GAS = 20;
/** fractie van de as die als vliegas met het rookgas meegaat */
const FLY_ASH: Record<string, number> = { solid: 0.15, liquid: 0.8, gas: 1 };
const LFO_NOX_KG_PER_KG = 2.5e-3;
const CR_EQ = 0.2;

type Pool = Record<TracerElement, number>;
const zero = (): Pool => ({ Cl: 0, S: 0, F: 0, N: 0, ash: 0, heat: 0 });

export class SourceTracer {
  /** inbreng van deze rekenstap per bron [eenheid/s] */
  private readonly now = new Map<string, Pool>();
  /** buffers per bron: bed/vlam en gasweg (toestand) */
  readonly bed = new Map<string, Pool>();
  readonly path = new Map<string, Pool>();
  readonly phase = new Map<string, string>();

  /** brandstof die deze stap binnenkomt [kg/s]; `thermalNOx`: brandstof van een steunbrander met vlam-NOx */
  add(id: string, fuel: ResolvedFuel, kgs: number, thermalNOx = false): void {
    if (!(kgs > 0)) return;
    const w = fuel.w;
    const p = this.now.get(id) ?? zero();
    const ph = fuel.spec.phase;
    p.Cl += (kgs * w.Cl) / 35.453;
    p.S += (kgs * w.S) / 32.06;
    p.F += (kgs * w.F) / 18.998;
    p.N += (kgs * w.N) / 14.007 + (thermalNOx ? (kgs * LFO_NOX_KG_PER_KG) / 46.006 / CR_EQ : 0);
    p.ash += kgs * w.ash * (FLY_ASH[ph] ?? 0.5);
    p.heat += kgs * fuel.lhv;
    this.now.set(id, p);
    if (!this.phase.has(id)) this.phase.set(id, ph);
  }

  /** buffers bijwerken met de inbreng van deze stap en de inbreng leegmaken */
  step(dt: number): void {
    const ids = new Set([...this.now.keys(), ...this.bed.keys()]);
    for (const id of ids) {
      const inp = this.now.get(id) ?? zero();
      const bed = this.bed.get(id) ?? zero();
      const path = this.path.get(id) ?? zero();
      const tb = TAU_PHASE[this.phase.get(id) ?? 'solid'] ?? 300;
      for (const e of TRACER_ELEMENTS) {
        // bed/vlam: dM/dt = in − M/τ; gasweg: idem met de uitstroom van het bed
        const out = bed[e] / tb;
        bed[e] += (inp[e] - out) * dt;
        path[e] += (out - path[e] / TAU_GAS) * dt;
        if (bed[e] < 1e-15) bed[e] = 0;
        if (path[e] < 1e-15) path[e] = 0;
      }
      this.bed.set(id, bed);
      this.path.set(id, path);
    }
    this.now.clear();
  }

  /** bronnen die nog bijdragen */
  sources(): string[] {
    return [...this.path.keys()].filter((id) => TRACER_ELEMENTS.some((e) => (this.path.get(id)?.[e] ?? 0) > 0)).sort();
  }

  /** aandeel per bron (0…1) in de uitstroom van een element aan het einde van de gasweg */
  shares(e: TracerElement): Record<string, number> {
    let tot = 0;
    for (const p of this.path.values()) tot += p[e];
    const out: Record<string, number> = {};
    for (const [id, p] of this.path) if (p[e] > 0) out[id] = tot > 0 ? p[e] / tot : 0;
    return out;
  }
}
