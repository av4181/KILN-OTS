/**
 * Terugkoppelblokken (hulpsystemen zonder fysisch model) uit configuratie toevoegen aan de plant.
 *
 *   addFieldResponse(plant, {
 *     tag: 'P-14003', description: 'Smeeroliepomp ID-fan', command: 'DCS-P14003:sp',
 *     startDelay: 4, on: 2.5, off: 0, tau: 3, unit: 'bar',
 *     writes: [{ from: 'feedback', to: 'DCS-P14003:running' }],
 *   });
 *
 * Het blok komt in fase PRE (procesmodel), zijn uitgangen zijn tags (`P-14003:running`, `:feedback`, `:measured`)
 * en zijn storingen staan in het storingsbeheer onder "Terugkoppeling hulpsystemen".
 */
import type { Plant } from '../model/control/plant';
import { FieldResponse, type FieldResponseCfg } from '../model/process/devices/fieldResponse';

export function addFieldResponse(plant: Plant, cfg: FieldResponseCfg): FieldResponse {
  const problems: string[] = [];
  if (plant.model.block(cfg.tag)) problems.push(`blok ${cfg.tag} bestaat al`);
  const cmd = plant.tagRef(cfg.command);
  if (!cmd) problems.push(`commandotag ${cfg.command} bestaat niet`);
  const fr = new FieldResponse(cfg);
  const writes = (cfg.writes ?? []).map((w) => {
    const r = plant.tagRef(w.to);
    if (!r) problems.push(`schrijfregel ${w.from} → ${w.to}: tag bestaat niet`);
    return { w, r };
  });
  if (problems.length || !cmd) throw new Error(`terugkoppeling ${cfg.tag}: ${problems.join('; ')}`);
  const num = (): number => { const v = cmd.get(); return typeof v === 'number' ? v : typeof v === 'boolean' ? +v : 0; };
  plant.addBlock({
    tag: cfg.tag,
    module: 'FieldResponse',
    description: fr.description,
    target: fr,
    execute: (dt) => {
      fr.step(num(), dt);
      for (const { w, r } of writes) {
        if (!r) continue;
        const v = w.from === 'value' ? fr.measured : w.from === 'running' ? fr.running : fr.feedback;
        const cur = r.get();
        r.set(typeof cur === 'boolean' ? Boolean(v) : Number(v));
      }
    },
  });
  plant.malfunctions.register(fr, 'Terugkoppeling hulpsystemen');
  return fr;
}
