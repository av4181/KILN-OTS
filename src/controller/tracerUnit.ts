/**
 * Herkomst per afvalstroom in de DCS/OTS: blok TRACER (fase POST) met tags.
 *
 *   TRACER:share.<bron>.<element>   aandeel van een bron in Cl, S, F, N, ash of heat [%]
 *   TRACER:stack.<bron>.<emissie>   bijdrage van een bron aan de schouwemissie HCl, SOx, HF, NOx, dust [mg/Nm³]
 *   TRACER:top.<emissie>            bron met het grootste aandeel (tekst), TRACER:topShare.<emissie> [%]
 *
 * De vaste tags `top.*` en `topShare.*` zijn bruikbaar in scenarioscripts, bv. "welk afval veroorzaakt de HCl-piek":
 * `TRACER:top.HCl == "LW2"`. De concentraties komen uit het procesmodel; de tracer verdeelt ze over de bronnen.
 */
import type { Plant } from '../model/control/plant';
import type { Tag } from '../model/core/tags';
import type { FgtTrain } from '../model/process/fgt/train';
import type { EmissionKey } from '../model/process/fgt/stream';
import { TRACER_ELEMENTS, type SourceTracer, type TracerElement } from '../model/process/plant/tracer';
import type { UnitContext } from './unit';

/** welk element bepaalt de herkomst van welke emissie */
export const TRACER_EMISSIONS: Partial<Record<EmissionKey, TracerElement>> = { HCl: 'Cl', SOx: 'S', HF: 'F', NOx: 'N', dust: 'ash' };

export interface TracerView {
  shares(e: TracerElement): Record<string, number>;
  /** bijdrage per bron aan een schouwemissie [mg/Nm³ droog bij de referentie-O2] */
  stack(key: EmissionKey): Record<string, number>;
  top(key: EmissionKey): { source: string; share: number };
}

/** geen regelunit maar een rekenblok met tags (TRACER:…), daarom zelf aangemeld in fase POST */
export function buildTracerUnit(ctx: UnitContext, proc: { tracer: SourceTracer; fgt: FgtTrain }): TracerView {
  const { plant } = ctx;
  const { tracer, fgt } = proc;
  const view: TracerView = {
    shares: (e) => tracer.shares(e),
    stack: (key) => {
      const el = TRACER_EMISSIONS[key];
      if (!el) return {};
      const total = fgt.emissions('stack')[key];
      return Object.fromEntries(Object.entries(tracer.shares(el)).map(([id, f]) => [id, f * total]));
    },
    top: (key) => {
      const el = TRACER_EMISSIONS[key];
      let source = '', share = 0;
      if (el) for (const [id, f] of Object.entries(tracer.shares(el))) if (f > share) { share = f; source = id; }
      return { source, share };
    },
  };
  const tags = (): Tag[] => {
    const out: Tag[] = [];
    for (const key of Object.keys(TRACER_EMISSIONS) as EmissionKey[]) {
      out.push({ name: `top.${key}`, type: 'o', description: `grootste bron van ${key}`, get: () => view.top(key).source });
      out.push({ name: `topShare.${key}`, type: 'o', unit: '%', get: () => 100 * view.top(key).share });
    }
    for (const id of tracer.sources()) {
      for (const e of TRACER_ELEMENTS) out.push({ name: `share.${id}.${e}`, type: 'o', unit: '%', get: () => 100 * (tracer.shares(e)[id] ?? 0) });
      for (const key of Object.keys(TRACER_EMISSIONS) as EmissionKey[]) out.push({ name: `stack.${id}.${key}`, type: 'o', unit: 'mg/Nm3', get: () => view.stack(key)[id] ?? 0 });
    }
    return out;
  };
  plant.model.add({ tag: 'TRACER', module: 'Tracer', description: 'Herkomst per afvalstroom', execute: () => {}, tags }, { phase: 'POST' });
  return view;
}
