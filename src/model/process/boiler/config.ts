/**
 * Configuratie van een afgassenketel (waste heat boiler) – pure gegevens, per project in projects.ts.
 *
 * Opbouw (in de volgorde van de rookgasweg):
 *  - lege trekken met membraanwanden (verdamper), alleen gasstraling + convectie langs de wanden; meestal 2:
 *    ingang bovenaan vanuit de SCC → naar beneden → keren → naar boven
 *  - het horizontale deel met de bundels, elk met de membraanwanden (dak, zijwanden, asbunkers) eromheen:
 *    typisch verdamper (beschermt de oververhitters) → oververhitter(s) → verdamper → economiser
 *  - onder elke trek/sectie conische asbunkers (deel van het wandoppervlak; as zelf niet gemodelleerd)
 * Water/stoom:
 *  - voedingswater → (economisers in de opgegeven waterorde) → trommel
 *  - trommel → valpijpen → verdampercircuits (wanden en verdamperbundels) → trommel (natuurlijke circulatie)
 *  - trommelstoom → oververhitters in de opgegeven stoomorde (eventueel met inspuitkoeler ertussen) → hoofdstoom
 * Alles wat per project verschilt staat hier; boiler.ts bevat geen projectgegevens.
 *
 * Eenheden: m, m², m³, bar abs, °C, kg/s, kW, m²·K/W.
 */
import type { Arrangement } from './heatTransfer';
import type { PipeSegment } from './circulation';
import type { FlowArrangement } from './heatTransfer';

/** vervuiling: groeit van clean naar max met tijdconstante tau (uren bedrijf); roetblazen zet terug op clean */
export interface FoulingCfg {
  clean: number;
  max: number;
  tauHours: number;
}

/** lege trek met membraanwanden */
export interface EmptyPassCfg {
  kind: 'pass';
  id: string;
  name: string;
  /** breedte en diepte van de doorsnede, hoogte van de trek [m] */
  width: number;
  depth: number;
  height: number;
  /** stromingsrichting van het gas (informatief, en voor de wandopbouw) */
  direction: 'down' | 'up';
  /** extra membraanwand buiten de vier zijwanden: dak, bunker, keerwand [m²] */
  extraWall?: number;
  /** verdampercircuit waarop de wanden aangesloten zijn */
  circuit: string;
  fouling: FoulingCfg;
  /** aantal rekenschijven langs de hoogte (straling is sterk niet-lineair) */
  slices?: number;
  /** drukverlies in snelheidshoogtes (keerpunt, in/uitlaat) */
  zeta?: number;
  /** tag van de gastemperatuurmeting na deze trek */
  tag?: string;
}

export type BankRole = 'evaporator' | 'superheater' | 'economiser';

/** bundel in het horizontale deel, met de omliggende membraanwanden */
export interface BankSectionCfg {
  kind: 'bank';
  id: string;
  name: string;
  role: BankRole;
  /** bundelgeometrie (zie heatTransfer.TubeBank); buizen hangen verticaal, gas stroomt horizontaal */
  dOut: number;
  wall: number;
  sq: number;
  sl: number;
  arrangement: Arrangement;
  rows: number;
  tubesPerRow: number;
  length: number;
  /** parallelle stromingspaden aan de waterzijde */
  parallelPaths: number;
  /** doorstroomsectie van het kanaal (leeg) [m²]; standaard tubesPerRow·sq·length */
  ductArea?: number;
  /** stromingsschikking t.o.v. het gas (oververhitter/economiser) */
  flow?: FlowArrangement;
  /** membraanwand rond deze sectie (dak, zijwanden, bunker) [m²] → verdampercircuit wallCircuit */
  wallArea?: number;
  wallCircuit?: string;
  /** verdamperbundel: circuit van de bundel zelf */
  circuit?: string;
  fouling: FoulingCfg;
  /** emissiviteit van de (vervuilde) buiswand */
  epsWall?: number;
  /** drukverlies per buisrij in snelheidshoogtes */
  zetaRow?: number;
  /** debietsonbalans over de collector [%] (zie unbalance.ts) voor de heetste buis; standaard 0 */
  flowUnbalance?: number;
  tag?: string;
}

export type GasSectionCfg = EmptyPassCfg | BankSectionCfg;

export interface DrumCfg {
  /** binnendiameter en cilinderlengte van de (liggende) trommel [m] */
  diameter: number;
  length: number;
  /** wanddikte [m] (voor de metaalmassa) */
  wall: number;
  /** normaal waterniveau t.o.v. de as van de trommel [m] (0 = halfvol) */
  nwl: number;
  /** ontwerpdruk en ontwerpgegevens [bar abs] */
  pDesign: number;
  /** aanspreekdruk veiligheidsklep trommel [bar abs] en effectieve doorlaat [m²] */
  psvSet: number;
  psvArea: number;
  /** niveaus t.o.v. NWL [mm] (standaard HHL +200, HL +100, LL −100, LLL −250) */
  levels?: { hh: number; h: number; l: number; ll: number };
  /** grens zoutgehalte trommelwater voor het alarm [mg/kg], standaard 150 */
  tdsMax?: number;
}

/** spui: continue spui (CBD) met orifice naar de flash tank, intermitterende spui (IBD) naar het spuivat */
export interface BlowdownCfg {
  /** orificediameter CBD-klep [m] (zie blowdown.cbdOrificeDiameter) */
  cbdOrifice: number;
  /** druk in de flash tank (≈ ontgasser) [bar abs] */
  pFlash: number;
  /** effectieve doorlaat IBD-klep volledig open [m²] */
  ibdArea: number;
  /** statische hoogte trommel → IBD-aftap (onderste collector) [bar]; ook drukloos/koud kan de trommel zo afgelaten worden. Standaard 0,8 */
  ibdHead?: number;
}

export interface CirculationCfg {
  /** valpijpen (hoogte negatief: van trommelwaterniveau naar de onderste collectoren) */
  downcomer: PipeSegment[];
  /** circuits; het verwarmde segment krijgt zijn warmte van de wanden/bundels die naar dit circuit verwijzen */
  circuits: { id: string; name: string; segments: PipeSegment[] }[];
  /** herberekenen om de zoveel seconden */
  interval?: number;
}

export interface SteamCfg {
  /** druk van het stoomnet (rendering plant) [bar abs] */
  pNetwork: number;
  /** effectieve doorlaat hoofdstoomafsluiter (volledig open) [m²] */
  mainValveArea: number;
  /** opstartafblaas naar atmosfeer [m²] */
  ventArea: number;
  /** drukverlies over de oververhitters bij het nominale debiet [bar] */
  shDp: number;
  mNominal: number;
  /** veiligheidsklep na de oververhitter [bar abs] en doorlaat [m²] */
  psvSet: number;
  psvArea: number;
  /** stoomorde van de oververhitters (ids, van trommel naar hoofdstoom) */
  shOrder: string[];
  /** inspuitkoeler na deze oververhitter (id), voedingswater als koelmiddel; na de laatste = stoomconditionering
   *  (B14: "temperature and pressure reducer" voor verzadigde exportstoom) */
  attemperatorAfter?: string;
  /** inspuitdebiet bij volledig open inspuitklep [kg/s] (voor een regelklep-ingang; OTS-aanname) */
  sprayMax?: number;
}

export interface FeedwaterCfg {
  /** temperatuur na de ontgasser [°C] */
  t: number;
  /** pomp: druk bij nuldebiet [bar abs] en debiet bij nuldruk-verschil-benadering: p = p0 − k·m² */
  pShutoff: number;
  pumpK: number;
  /** effectieve doorlaat voedingswaterregelklep (volledig open) [m²] */
  valveArea: number;
  /** waterorde van de economisers (ids, van pomp naar trommel) */
  ecoOrder: string[];
  /** zoutgehalte voedingswater [mg/kg] (≈ geleidbaarheid/1,5) */
  tds: number;
}

export interface BoilerCfg {
  name: string;
  /** rookgasweg in volgorde */
  gasPath: GasSectionCfg[];
  drum: DrumCfg;
  circulation: CirculationCfg;
  steam: SteamCfg;
  feedwater: FeedwaterCfg;
  blowdown: BlowdownCfg;
  /** omgevingstemperatuur [°C] */
  ambient: number;
  /** extra metaalmassa van het verdampersysteem (collectoren, vinnen, steunen) als factor op de buismassa */
  metalFactor?: number;
  /** fractie van SO2 die als SO3 aanwezig is (zuurdauwpunt), standaard 0,02 */
  so3FromSO2?: number;
  /** grens buiswandtemperatuur oververhitter voor het alarm [°C], standaard 480 */
  shMetalLimit?: number;
}

// ── controle ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Controleert de samenhang van een configuratie; geeft een lijst fouten (leeg = in orde) en waarschuwingen. */
export function validateBoiler(c: BoilerCfg): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ids = new Set<string>();
  for (const s of c.gasPath) {
    if (ids.has(s.id)) errors.push(`dubbele id ${s.id}`);
    ids.add(s.id);
  }
  const circuits = new Set(c.circulation.circuits.map((x) => x.id));
  const banks = c.gasPath.filter((s): s is BankSectionCfg => s.kind === 'bank');
  for (const s of c.gasPath) {
    if (s.kind === 'pass' && !circuits.has(s.circuit)) errors.push(`${s.id}: onbekend circuit ${s.circuit}`);
    if (s.kind === 'bank') {
      if (s.role === 'evaporator' && (!s.circuit || !circuits.has(s.circuit))) errors.push(`${s.id}: verdamperbundel zonder geldig circuit`);
      if ((s.wallArea ?? 0) > 0 && (!s.wallCircuit || !circuits.has(s.wallCircuit))) errors.push(`${s.id}: wanden zonder geldig circuit`);
    }
  }
  const sh = banks.filter((b) => b.role === 'superheater').map((b) => b.id);
  const eco = banks.filter((b) => b.role === 'economiser').map((b) => b.id);
  if ([...c.steam.shOrder].sort().join() !== [...sh].sort().join()) errors.push(`steam.shOrder (${c.steam.shOrder}) ≠ oververhitters in de gasweg (${sh})`);
  if ([...c.feedwater.ecoOrder].sort().join() !== [...eco].sort().join()) errors.push(`feedwater.ecoOrder (${c.feedwater.ecoOrder}) ≠ economisers in de gasweg (${eco})`);
  if (c.steam.attemperatorAfter && !c.steam.shOrder.includes(c.steam.attemperatorAfter)) errors.push('inspuitkoeler moet na een oververhitter uit shOrder staan');
  for (const ci of c.circulation.circuits) {
    const h = ci.segments.reduce((a, s) => a + s.height, 0);
    const hd = -c.circulation.downcomer.reduce((a, s) => a + s.height, 0);
    if (Math.abs(h - hd) > 0.05) errors.push(`circuit ${ci.id}: hoogte ${h.toFixed(2)} m ≠ valpijp ${hd.toFixed(2)} m (gesloten lus)`);
    if (!ci.segments.some((s) => s.heat !== undefined)) errors.push(`circuit ${ci.id}: geen verwarmd segment (zet heat: 0 op het verwarmde segment)`);
  }
  // gangbare volgorde (alleen waarschuwingen): eerste bundel verdamper, laatste economiser of verdamper
  if (banks.length && banks[0].role !== 'evaporator') warnings.push('eerste bundel is geen verdamper (oververhitter niet beschermd)');
  if (banks.length && banks[banks.length - 1].role === 'superheater') warnings.push('laatste bundel is een oververhitter');
  if (c.steam.psvSet <= c.steam.pNetwork) errors.push('veiligheidsklep oververhitter lager dan de netdruk');
  if (c.drum.psvSet < c.steam.psvSet) warnings.push('trommelveiligheidsklep lager dan die van de oververhitter (oververhitter kan droogvallen)');
  return { errors, warnings };
}
