/**
 * Ontwerpgegevens van de referentie-installatie (OTS). Bronnen:
 *  - Braindump Rotary Kiln (Europem, 2019): L/D 4–5, helling 1–2°, 0,2–1 rpm (typ. 0,4), vulling 7,5–15 %,
 *    verblijftijd vaste stof ≥ 45 min (liefst 60), gassnelheid 3–5 m/s, 170–220 kW/m³, 1600–2000 kW/m²;
 *    SCC: 3–6 m/s, ≥ 2 s boven 850 °C (1100 °C bij > 2 % Cl); RAM 1 slag per 1–2 min
 *  - Blue Paper (2181-439): 22 MWth, kiln −1 mbar, meetbereiken FT-2214 0–25 000 Nm³/h, FT-2334 0–20 000, FT-2336 0–30 000,
 *    steunbranders λ = 1,2 en 9,6 Nm³ lucht/Nm³ aardgas, FD part 10
 *  - Leiddraad Seghers-sheets: lekluchtdebiet 1000 Nm³/h door de kilnafdichtingen
 *  - Cleanco (Part III): vaste stof (RAM), HiCal/LoCal vloeistoflansen kiln + SCC, slib naar de kiln, steunbranders
 * Alles wat niet uit een document komt is een OTS-aanname (gemarkeerd met "aanname").
 */
import { DENSE_REFRACTORY, INSULATING, STEEL } from '../kiln/wall';
import type { KilnCfg } from '../kiln/kiln';
import { beamLength } from '../thermo/radiation';
import type { LanceCfg } from '../kiln/lance';
import type { BurnerCfg } from '../burner/supportBurner';

export const DESIGN = {
  ambientT: 20,
  /** kiln (aanname, getoetst aan de braindump-criteria in tests/design.test.ts) */
  kiln: {
    D: 3.0,
    L: 12.5,
    slopeDeg: 1.5,
    beta: 35,
    Z: 1,
    nCells: 10,
    rpmMax: 1.0,
    layers: [DENSE_REFRACTORY(0.25, 3), INSULATING(0.05), STEEL(0.03)],
  } satisfies Partial<KilnCfg>,
  /** ontslakkingskamer (DC1 onder, DC2 boven = branderzone) en SCC-effectieve zone; 4 × 4 m doorsnede (aanname) */
  zones: {
    dc1: { name: 'DC onder (kiln-uitlaat, secundaire lucht, FGR onder)', volume: 64, wallArea: 74, beam: beamLength(64, 74), mix: 0.97 },
    dc2: { name: 'DC boven (SBU, FGR boven, SCC-lansen)', volume: 48, wallArea: 48, beam: beamLength(48, 48), mix: 0.985 },
    scc: { name: 'SCC effectieve zone', volume: 128, wallArea: 128, beam: beamLength(128, 128), mix: 0.995 },
    layers: [DENSE_REFRACTORY(0.3, 3), INSULATING(0.1), STEEL(0.01)],
  },
  /** volumes drukknopen [m³] */
  volumes: { kiln: 88.4, dc: 112, scc: 128, idf: 400, kcaHdr: 6, scaHdr: 6, fgrHdr: 8, fgrSuc: 3, kbuHdr: 1, sbuHdr: 1 },
  /** ventilatoren: ontwerppunt bij 100 % toerental (aanname, binnen de meetbereiken van Blue Paper) */
  fans: {
    kca: { qDesign: 7.2, dpDesign: 3500, dpShutoff: 4600, rhoRef: 1.2, minSpeed: 0.2 }, // ≈ 24 000 Nm³/h
    sca: { qDesign: 4.5, dpDesign: 5000, dpShutoff: 7000, rhoRef: 1.2, minSpeed: 0.2 }, // ≈ 15 000 Nm³/h
    fgr: { qDesign: 9.6, dpDesign: 6000, dpShutoff: 8000, rhoRef: 0.74, minSpeed: 0.2 }, // ≈ 20 000 Nm³/h @ 200 °C
    idf: { qDesign: 36, dpDesign: 5200, dpShutoff: 6800, rhoRef: 0.74, minSpeed: 0.1, rampTime: 20 }, // + GGH1 (PD-0012): schoon gas ~105 °C i.p.v. ~60 °C
    kbu: { qDesign: 1.56, dpDesign: 4000, dpShutoff: 5500, rhoRef: 1.2, minSpeed: 0.2, rampTime: 10 },
    sbu: { qDesign: 1.56, dpDesign: 4000, dpShutoff: 5500, rhoRef: 1.2, minSpeed: 0.2, rampTime: 10 },
    seal: { qDesign: 0.45, dpDesign: 2500, dpShutoff: 3500, rhoRef: 1.2, minSpeed: 1, rampTime: 5 },
  },
  /** openingen en kleppen [m²] */
  av: {
    kcaDamper: 0.3,
    kcaSlot: 0.14, // halfronde spleet in het frontpaneel
    sealIn: 0.0164, // ≈ 500 Nm³/h bij −1 mbar (leiddraad: 1000 Nm³/h totaal)
    sealOut: 0.0164,
    kilnOutlet: 2.5,
    scaNozzles: 0.062, // 30–60 m/s injectie
    scaBypass: 0.05, // HV-2313 naar de onderste bank
    sealAir: 0.0105,
    burnerRegister: 0.031,
    dcToScc: 2.4,
    downstream: 0.34, // ketel + rookgasreiniging samen (aanname): wordt verdeeld over boiler en fgt hieronder
    boiler: 0.5, // ketel (SCC → ketelui­tlaat)
    fgt: 0.465, // rookgasreiniging als vaste weerstand zolang geen FGT-model gekoppeld is (in serie met boiler ≈ 0,34)
    fgrShutoff: 1.0, // HV-2820
    fgrLower: 0.08, // TV-2308 incl. nozzles
    fgrUpper: 0.08, // TV-2312 incl. nozzles
    emergencyRelease: 1.2 as number | undefined, // Struga XV-04001 noodschoorsteen (aanname ≈ DN1200)
  },
  /** randvoorwaarde stroomafwaarts: rookgastemperatuur na ketel/eco (aanzuig ID-fan en FGR) */
  boilerOutT: 200,
  /** verwarming van de primaire lucht door het frontpaneel (PD §3.1) – aanname */
  kcaPreheat: 30,
  burners: {
    kbu: { name: 'KBU', maxNm3h: 450, pilotNm3h: 5, pRegBarg: 0.35, vSegment: 0.02, lambdaMin: 0.55, lambdaMax: 15, autoIgnitionT: 750 } satisfies BurnerCfg,
    sbu: { name: 'SBU', maxNm3h: 450, pilotNm3h: 5, pRegBarg: 0.35, vSegment: 0.02, lambdaMin: 0.55, lambdaMax: 15, autoIgnitionT: 750 } satisfies BurnerCfg,
    fuelId: 'NG',
  },
  /** vloeistoflansen (Cleanco-subsystemen; tags 145-32xx zijn OTS-toewijzingen) */
  lances: [
    { tag: 'LHK', fuelId: 'LHC', target: 'kiln', maxKgh: 800, pPumpBarg: 10, atomizing: true, pAtomNomBarg: 5, density: 900 },
    { tag: 'LLK', fuelId: 'LLC', target: 'kiln', maxKgh: 800, pPumpBarg: 10, atomizing: true, pAtomNomBarg: 5, density: 1010 },
    { tag: 'LSK', fuelId: 'SLU', target: 'kiln', maxKgh: 600, pPumpBarg: 25, atomizing: false, density: 1100, strokeTime: 8 },
    { tag: 'LHS', fuelId: 'LHC', target: 'scc', maxKgh: 600, pPumpBarg: 10, atomizing: true, pAtomNomBarg: 5, density: 900 },
    { tag: 'LLS', fuelId: 'LLC', target: 'scc', maxKgh: 1000, pPumpBarg: 10, atomizing: true, pAtomNomBarg: 5, density: 1010 },
  ] satisfies LanceCfg[],
  /** afvalgas naar de SCC (aanname) */
  wasteGas: { fuelId: 'WG', maxNm3h: 1500 },
  /** RAM-voeding: debiet van de klant en samenstelling */
  ram: { feedKgh: 3000, blend: { SW1: 1 } as Record<string, number> },
  /** typische bedrijfswaarden (stand-in regeling) */
  op: {
    kilnPressure: -1.0, // mbar (Blue Paper training)
    kilnOutletT: 950, // °C TIC-2304 (OXI)
    sccO2: 6, // vol-% nat
    sccT: 1100, // °C
    rpm: 0.4,
  },
};

export type Design = typeof DESIGN;
