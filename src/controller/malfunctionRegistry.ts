/**
 * Alle toestellen met storingen van de Struga-installatie in het storingsbeheer van de plant registreren, per groep
 * (soort toestel), zodat de instructeur, scenario's en tests ze op één plaats vinden, plannen en terugzetten.
 */
import type { Plant } from '../model/control/plant';
import type { Malfunctional } from '../model/process/gas/network';
import { Damper, Fan } from '../model/process/gas/gasnet';
import { Valve } from '../model/process/gas/valve';
import { GasValve } from '../model/process/burner/gasValve';
import { Switch, Transmitter } from '../model/process/core/instruments';
import { HvMotor } from '../model/process/plant/hvMotor';
import { FieldResponse } from '../model/process/devices/fieldResponse';
import { CentrifugalPump } from '../model/process/devices/pump';

/** groep (soort toestel) van een storingsobject */
export function malfunctionGroup(m: Malfunctional): string {
  if (m instanceof Transmitter) return 'Transmitters';
  if (m instanceof Switch) return 'Schakelaars';
  if (m instanceof Valve || m instanceof GasValve || m instanceof Damper) return 'Kleppen en dempers';
  if (m instanceof Fan) return 'Ventilatoren';
  if (m instanceof HvMotor) return 'Motoren';
  if (m instanceof FieldResponse) return 'Terugkoppeling hulpsystemen';
  if (m instanceof CentrifugalPump) return 'Pompen';
  return 'Proces';
}

export function registerMalfunctions(plant: Plant, targets: Malfunctional[], group?: string): void {
  for (const t of targets) if (t.malfunctions().length) plant.malfunctions.register(t, group ?? malfunctionGroup(t));
}
