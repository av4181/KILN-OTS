/**
 * Ketelconfiguraties per project. Een nieuw project = een nieuwe BoilerCfg in dit bestand (of een kopie van een
 * bestaande met aangepaste secties); boiler.ts blijft ongewijzigd. De bouwstenen hieronder (membraantrek,
 * verdamperbundel, oververhitter, economiser, circuits) houden de configuraties kort en vergelijkbaar.
 *
 * Gegevens die niet uit een document komen zijn OTS-aannames (gemarkeerd); ze zijn zo gekozen dat het ontwerppunt
 * van het project gehaald wordt (zie tests/boiler.test.ts).
 */
import type { PipeSegment } from './circulation';
import type { BankSectionCfg, BoilerCfg, EmptyPassCfg, FoulingCfg } from './config';

// ── bouwstenen ───────────────────────────────────────────────────────────────────────────────────────────────────────

/** vervuiling: membraanwanden (as, slak) en bundels (stof); roetblazen zet terug (OTS-aanname) */
export const FOUL_WALL: FoulingCfg = { clean: 0.002, max: 0.009, tauHours: 300 };
export const FOUL_BANK: FoulingCfg = { clean: 0.002, max: 0.007, tauHours: 200 };

/** membraanwandbuis 60,3 × 5 mm, steek 80 mm (OTS-aanname) */
export const MEMBRANE = { dOut: 0.0603, wall: 0.005, pitch: 0.08 };
/** voedings- en stijgpijpen 114,3 × 8 mm */
const CONNECTOR = { dOut: 0.1143, wall: 0.008 };

/** lege trek met membraanwanden */
export function membranePass(p: Omit<EmptyPassCfg, 'kind' | 'fouling' | 'circuit'> & { fouling?: FoulingCfg; circuit?: string }): EmptyPassCfg {
  return { kind: 'pass', fouling: FOUL_WALL, circuit: p.circuit ?? p.id, slices: 8, zeta: 1, ...p };
}

/** bundel in het horizontale deel; diepte = rijen × sl; wanden (dak, zijwanden, bunker) naar het wandcircuit */
export function bank(
  role: BankSectionCfg['role'],
  p: Omit<BankSectionCfg, 'kind' | 'role' | 'fouling' | 'dOut' | 'wall' | 'sq' | 'sl' | 'arrangement' | 'parallelPaths' | 'length' | 'tubesPerRow'> &
    Partial<Pick<BankSectionCfg, 'dOut' | 'wall' | 'sq' | 'sl' | 'arrangement' | 'parallelPaths' | 'length' | 'fouling' | 'tubesPerRow'>> & { duct: { width: number; height: number } },
): BankSectionCfg {
  const sq = p.sq ?? 0.1;
  const sl = p.sl ?? 0.09;
  const tubesPerRow = p.tubesPerRow ?? Math.floor(p.duct.width / sq);
  const depth = p.rows * sl + 0.6;
  const wallArea = p.wallArea ?? (2 * p.duct.height + 2 * p.duct.width) * depth;
  const { duct, ...rest } = p;
  return {
    kind: 'bank', role, dOut: 0.038, wall: 0.004, sq, sl, arrangement: 'inline', length: duct.height,
    parallelPaths: role === 'evaporator' ? tubesPerRow * p.rows : tubesPerRow, fouling: FOUL_BANK, flow: 'counter',
    ductArea: duct.width * duct.height, wallArea, ...rest, tubesPerRow,
  };
}

/**
 * Verdampercircuit (gesloten lus tot het trommelwaterniveau): voedingspijpen → verwarmde buizen → stijgpijpen.
 * h = totale hoogte (= valpijp); heated = verwarmde lengte en hoogte; n = aantal verwarmde buizen.
 */
export function evapCircuit(id: string, name: string, o: { h: number; n: number; dOut: number; wall: number; heatedLength: number; heatedHeight: number; feederHeight: number; connectors?: number; bends?: number }): BoilerCfg['circulation']['circuits'][number] {
  const nc = o.connectors ?? Math.max(4, Math.round(o.n / 20));
  const riserH = o.h - o.feederHeight - o.heatedHeight;
  const seg = (s: Partial<PipeSegment>): PipeSegment => ({ dOut: CONNECTOR.dOut, wall: CONNECTOR.wall, n: nc, length: 1, height: 0, ...s });
  return {
    id,
    name,
    segments: [
      seg({ name: 'voeding', length: o.feederHeight + 3, height: o.feederHeight, zetaIn: 0.5, zetaBend: o.bends ?? 1 }),
      { name: 'verwarmd', dOut: o.dOut, wall: o.wall, n: o.n, length: o.heatedLength, height: o.heatedHeight, zetaIn: 0.5, zetaOut: 1, heat: 0 },
      seg({ name: 'stijgpijp', length: riserH + 4, height: riserH, zetaOut: 1, zetaBend: o.bends ?? 1.5 }),
    ],
  };
}

// ── B14.10980 (procesbeschrijving CL-0006 rev. 3) ────────────────────────────────────────────────────────────────────
/*
 * Uit het document: rookgas uit de SCC 1100–1250 °C, ketelui­tlaat ≈ 360–370 °C (afhankelijk van vervuiling);
 * stoom 41 bara, 255–260 °C naar de rendering plant; drie verdampersecties gevolgd door een oververhitter, geen
 * economiser; voedingswater > 105 °C; natuurlijke circulatie, trommel boven de verticale trekken, valpijpen buiten de
 * gasstroom naar de onderste collectoren; trommel: 30 min water tussen bodem en regelniveau bij nominaal debiet;
 * ketel in lichte onderdruk (±35 mbar ontwerp); as uit alle trekken naar een kettingtransporteur.
 * Aanname (interpretatie van "three evaporator sections followed by a superheating section"): in de gasweg na de
 * twee lege trekken EV1 → EV2 → EV3 → SH (de lage oververhitting van ≈ 5 K past bij een oververhitter achteraan).
 * Alle afmetingen zijn OTS-aannames, afgeregeld op het ontwerppunt (9,5 kg/s rookgas, 1150 °C).
 * P&ID PD-0008 rev.02: na de oververhitter een "temperature and pressure reducer" met voedingswaterinspuiting
 * (TCV-08012 via TIC-08012) → verzadigde exportstoom; hier als inspuitkoeler na SH1. Temperatuurmeetpunten in de
 * gasweg (interpretatie van de ligging op de P&ID): TT-08001 ingang, TT-08002 na de 1e trek, TT-08003 bovenaan
 * de 2e trek, TT-08004 na de 2e trek, TT-08005/06/07 na EV1/EV2/EV3, TT-08011 (TIAS) ketelui­tlaat.
 */
const B14_DUCT = { width: 2.2, height: 5.0 };
const B14_H = 20; // trommelwaterniveau boven de onderste collectoren [m]
export const B14_10980: BoilerCfg = {
  name: 'B14.10980 waste heat boiler',
  ambient: 20,
  gasPath: [
    membranePass({ id: 'P1', name: '1e trek (neerwaarts)', width: 3.0, depth: 2.8, height: 15, direction: 'down', extraWall: 18, tag: 'TT-08002' }),
    membranePass({ id: 'P2', name: '2e trek (opwaarts)', width: 3.0, depth: 2.8, height: 15, direction: 'up', extraWall: 14, tag: 'TT-08004' }),
    bank('evaporator', { id: 'EV1', name: 'Verdamper 1', rows: 8, duct: B14_DUCT, circuit: 'EV1', wallCircuit: 'W3', tag: 'TT-08005' }),
    bank('evaporator', { id: 'EV2', name: 'Verdamper 2', rows: 6, duct: B14_DUCT, circuit: 'EV2', wallCircuit: 'W3', tag: 'TT-08006' }),
    bank('evaporator', { id: 'EV3', name: 'Verdamper 3', rows: 6, duct: B14_DUCT, circuit: 'EV3', wallCircuit: 'W3', tag: 'TT-08007' }),
    bank('superheater', { id: 'SH1', name: 'Oververhitter', rows: 4, duct: B14_DUCT, wallCircuit: 'W3', flowUnbalance: 5, tag: 'TT-08011' }),
  ],
  // document: 30 min water tussen de bodem en het regelniveau bij nominaal debiet → Ø 1,7 × 8 m (zie tests)
  drum: { diameter: 1.7, length: 8, wall: 0.032, nwl: 0, pDesign: 46, psvSet: 46.5, psvArea: 6e-4 },
  circulation: {
    downcomer: [{ name: 'valpijpen', dOut: 0.2191, wall: 0.0125, n: 2, length: B14_H + 4, height: -B14_H, zetaIn: 0.5, zetaBend: 1, zetaOut: 1 }],
    circuits: [
      evapCircuit('P1', 'Wanden 1e trek', { h: B14_H, n: Math.round((2 * (3.0 + 2.8)) / MEMBRANE.pitch), ...MEMBRANE, heatedLength: 15, heatedHeight: 15, feederHeight: 0.5, connectors: 12 }),
      evapCircuit('P2', 'Wanden 2e trek', { h: B14_H, n: Math.round((2 * (3.0 + 2.8)) / MEMBRANE.pitch), ...MEMBRANE, heatedLength: 15, heatedHeight: 15, feederHeight: 0.5, connectors: 12 }),
      evapCircuit('W3', 'Wanden horizontaal deel', { h: B14_H, n: 110, ...MEMBRANE, heatedLength: 7, heatedHeight: 5, feederHeight: 8, connectors: 8 }),
      evapCircuit('EV1', 'Verdamperbundel 1', { h: B14_H, n: 22 * 8, dOut: 0.038, wall: 0.004, heatedLength: 5, heatedHeight: 5, feederHeight: 9, connectors: 6 }),
      evapCircuit('EV2', 'Verdamperbundel 2', { h: B14_H, n: 22 * 6, dOut: 0.038, wall: 0.004, heatedLength: 5, heatedHeight: 5, feederHeight: 9, connectors: 6 }),
      evapCircuit('EV3', 'Verdamperbundel 3', { h: B14_H, n: 22 * 6, dOut: 0.038, wall: 0.004, heatedLength: 5, heatedHeight: 5, feederHeight: 9, connectors: 6 }),
    ],
    interval: 5,
  },
  // opstart-/dumpafblaas PCV-08002 voor ±100 % MCR (OTS-aanname): de warmte van de kiln valt niet snel weg
  steam: { pNetwork: 39.5, mainValveArea: 0.0036, ventArea: 4.5e-4, shDp: 0.6, mNominal: 4.2, psvSet: 45.5, psvArea: 6e-4, shOrder: ['SH1'], attemperatorAfter: 'SH1', sprayMax: 0.15 },
  // voedingswater uit de ontgasser bij 1,4 bara (109 °C; document: > 105 °C)
  feedwater: { t: 109, pShutoff: 60, pumpK: 0.28, valveArea: 1.4e-4, ecoOrder: [], tds: 0.5 },
  // CBD-orifice 5 mm: ≈ 1 % spui bij 25 % lift (blowdown.cbdLift); IBD DN15
  blowdown: { cbdOrifice: 0.005, pFlash: 1.5, ibdArea: 1.8e-4 },
};

// ── generieke afvalverbrandingsketel (schikking zoals gebruikelijk) ──────────────────────────────────────────────────
/*
 * Twee lege trekken, dan verdamper (bescherming) → oververhitter 2 (eindoververhitter, gelijkstroom) → oververhitter 1
 * (tegenstroom) → verdamper → economiser. Stoomorde SH1 → inspuitkoeler → SH2. Typisch 40 bara / 400 °C.
 * Volledig OTS-aanname; bedoeld als sjabloon voor projecten met oververhitting en economiser.
 */
const GEN_DUCT = { width: 2.6, height: 6.0 };
const GEN_H = 24;
export const GENERIC_WHB: BoilerCfg = {
  name: 'Generieke afvalketel (EV-SH2-SH1-EV-ECO)',
  ambient: 20,
  gasPath: [
    membranePass({ id: 'P1', name: '1e trek', width: 3.4, depth: 3.2, height: 18, direction: 'down', extraWall: 20 }),
    membranePass({ id: 'P2', name: '2e trek', width: 3.4, depth: 3.2, height: 18, direction: 'up', extraWall: 16 }),
    bank('evaporator', { id: 'EV1', name: 'Beschermverdamper', rows: 4, duct: GEN_DUCT, circuit: 'EV1', wallCircuit: 'W3' }),
    bank('superheater', { id: 'SH2', name: 'Eindoververhitter', rows: 14, duct: GEN_DUCT, flow: 'parallel', wallCircuit: 'W3', flowUnbalance: 8 }),
    bank('superheater', { id: 'SH1', name: 'Primaire oververhitter', rows: 14, duct: GEN_DUCT, flow: 'counter', wallCircuit: 'W3', flowUnbalance: 5 }),
    bank('evaporator', { id: 'EV2', name: 'Verdamper', rows: 12, duct: GEN_DUCT, circuit: 'EV2', wallCircuit: 'W3' }),
    bank('economiser', { id: 'ECO', name: 'Economiser', rows: 16, duct: GEN_DUCT, sq: 0.09, wallCircuit: 'W3' }),
  ],
  drum: { diameter: 1.8, length: 8, wall: 0.034, nwl: 0, pDesign: 46, psvSet: 47, psvArea: 8e-4 },
  circulation: {
    downcomer: [{ name: 'valpijpen', dOut: 0.273, wall: 0.016, n: 2, length: GEN_H + 4, height: -GEN_H, zetaIn: 0.5, zetaBend: 1, zetaOut: 1 }],
    circuits: [
      evapCircuit('P1', 'Wanden 1e trek', { h: GEN_H, n: Math.round((2 * (3.4 + 3.2)) / MEMBRANE.pitch), ...MEMBRANE, heatedLength: 18, heatedHeight: 18, feederHeight: 0.5, connectors: 14 }),
      evapCircuit('P2', 'Wanden 2e trek', { h: GEN_H, n: Math.round((2 * (3.4 + 3.2)) / MEMBRANE.pitch), ...MEMBRANE, heatedLength: 18, heatedHeight: 18, feederHeight: 0.5, connectors: 14 }),
      evapCircuit('W3', 'Wanden horizontaal deel', { h: GEN_H, n: 160, ...MEMBRANE, heatedLength: 8, heatedHeight: 6, feederHeight: 10, connectors: 10 }),
      evapCircuit('EV1', 'Beschermverdamper', { h: GEN_H, n: 26 * 4, dOut: 0.038, wall: 0.004, heatedLength: 6, heatedHeight: 6, feederHeight: 11, connectors: 4 }),
      evapCircuit('EV2', 'Verdamper', { h: GEN_H, n: 26 * 12, dOut: 0.038, wall: 0.004, heatedLength: 6, heatedHeight: 6, feederHeight: 11, connectors: 8 }),
    ],
    interval: 2,
  },
  steam: { pNetwork: 40, mainValveArea: 0.005, ventArea: 2e-4, shDp: 2.5, mNominal: 5, psvSet: 45, psvArea: 8e-4, shOrder: ['SH1', 'SH2'], attemperatorAfter: 'SH1' },
  feedwater: { t: 130, pShutoff: 65, pumpK: 0.25, valveArea: 1.6e-4, ecoOrder: ['ECO'], tds: 0.5 },
  blowdown: { cbdOrifice: 0.006, pFlash: 2.8, ibdArea: 2.5e-4 },
};

export const BOILER_PROJECTS: Record<string, BoilerCfg> = { B14_10980, GENERIC_WHB };
