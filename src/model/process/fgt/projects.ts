/**
 * Projectconfiguratie rookgasreiniging. Referentie: SANO Complex Waste Treatment Facility (SUEZ, 2021):
 *   SANOCW-46-SPC-0063 Technical Specifications for FGT Package, DTS-0051 Quench, DTS-0052 Polishing Scrubber,
 *   Dry_Reactor_Sizing (venturireactor), Baghouse_Filter_Sizing (Fivemasa-referenties).
 * Struga: de quench is de EV-cooler T-09001 met 4 spray guns (B14.10980-ENG-PRO-PD-0009 rev.02); het lanswater komt
 * uit T-09002 (scrubberspui + industriewater van OSBL) via P-09001-A/B. Er is geen aparte noodwatertank.
 * Ons rookgasdebiet (~34 000 Nm³/h warme plant) ligt binnen het SANO-werkgebied (27 000 … 50 000 Nm³/h), dus de
 * SANO-afmetingen worden ongewijzigd gebruikt. Waar een datasheet ontbreekt (GCT 0048, reactor 0049, filter 0050),
 * zijn de afmetingen afgeleid uit de eisen van de specificatie (zie per apparaat).
 * De gas/gas-warmtewisselaar en de SCR zijn bewust weggelaten: het doekenfilter voedt rechtstreeks de quench.
 */
import type { BaghouseCfg } from './baghouse';
import type { DryReactorCfg } from './dryReactor';
import type { GctCfg } from './gct';
import type { ScrubberCfg } from './scrubber';
import type { QuenchWaterCfg } from './quenchWater';
import type { ResidueCfg } from './residue';
import type { LimeCfg } from './limeSystem';
import type { GghCfg } from './ggh';
import type { EmergencyTankCfg } from './emergencyTank';

export interface FgtInletCfg {
  /** referentie-O2 voor concentraties (SANO 7 % droog) */
  o2Ref: number;
  /** SO3 als fractie van SO2 */
  so3FromSO2: number;
  /** concentraties aan de ketelinlaat [mg/Nm³ droog bij o2Ref] (PCDD/F in ng I-TEQ/Nm³) */
  hbr: number;
  hg: number;
  pcdd: number;
  dust: number;
  /** fractie Hg als Hg2+ (geoxideerd door HCl/HBr) */
  hgOxidized: number;
}

export interface FgtCfg {
  name: string;
  inlet: FgtInletCfg;
  gct: GctCfg;
  reactor: DryReactorCfg;
  baghouse: BaghouseCfg;
  scrubber: ScrubberCfg;
  /** watersysteem van de quench: T-09002, P-09001-A/B, TCV per lans, perslucht (Struga PD-0009) */
  quenchWater: QuenchWaterCfg;
  residue: ResidueCfg;
  lime: LimeCfg;
  /** GGH1 E-12001 ruw/schoon gas (Struga PD-0012) */
  ggh: GghCfg;
  /** noodwatertank T-12001 (Struga PD-0012) */
  emergencyTank: EmergencyTankCfg;
  /** emissiegrenzen aan de schouw [mg/Nm³ droog bij o2Ref] (SANO tabel 10/11, nominaal/maximaal) */
  limits: { HCl: number; SOx: number; HF: number; HBr: number; dust: number };
}

export const SANO_FGT: FgtCfg = {
  name: 'SANO FGT (SANOCW-46)',
  inlet: { o2Ref: 0.07, so3FromSO2: 0.02, hbr: 139, hg: 0.2, pcdd: 2, dust: 3000, hgOxidized: 0.8 },
  // GCT (DTS-0048 niet beschikbaar): v < 2 m/s bij gemiddelde temperatuur en ≥ 12 s / 14 s verblijftijd (nominaal,
  // 45 337 → 49 875 Nm³/h, 300 → 195 °C) → Ø 4,1 m, 27 m effectieve hoogte. ≥ 4 lansen + 2 reserve, D32 < 50 µm,
  // sporenverwarming onderaan (≥ 3 m), Δp ≤ 300 Pa nominaal.
  gct: {
    name: 'T-09001 EV cooler (quench column)', d: 4.1, h: 27, cells: 12, lances: 4, spareLances: 0, lanceWaterMax: 0.8,
    alrRef: 0.35, d32Ref: 45, d32Exp: 0.6, d32Max: 400, rrSpread: 2.5, coolingAir: 0.03,
    hInside: 8, uInsulation: 0.5, wallCap: 35, tracingCells: 2, tracingPower: 300, tracingSet: 165,
    dpNom: 300, qNom: 25, rhoNom: 0.68, emergencyMax: 0, emergencyD32: 300,
  },
  // Dry_Reactor_Sizing: binnenkolom Ø1,6 × 17,5 m, buitenkolom Ø2,6 × 15,55 m, venturihals Ø1,1 m (≥ 2 s)
  reactor: {
    name: 'R-10001 droge reactor', dInner: 1.6, hInner: 17.5, dOuter: 2.6, hOuter: 15.55, dNeck: 1.1,
    dpNom: 800, qNom: 24, rhoNom: 0.74, shellArea: 210, uShell: 0.5, purityLime: 0.93, purityBicarb: 0.98, tTransport: 90,
    flightScale: 15,
  },
  // Doekenfilter (DTS-0050 niet beschikbaar): ≤ 0,6 m/min nominaal, ≤ 0,8 m/min met één compartiment uit dienst,
  // zakken ≤ 6 m, ≤ 14 zakken per ventiel, PTFE/PTFE-membraan, Δp ≤ 2000 Pa → 6 × 12 rijen × 13 zakken Ø150 × 6 m = 2647 m².
  baghouse: {
    name: 'S-11001 bag house filter', compartments: 6, rows: 12, bagsPerRow: 13, bagD: 0.15, bagL: 6,
    k1: 6e4, k2: 1.5e5, dpFix: 200, qNom: 24, rhoNom: 0.74, pulseRemoval: 0.65, pulseAir: 0.12,
    penetration: 5e-5, pulseSpike: 4, spikeTau: 60, pcddParticle: 0.5, pcddCake: 0.3, hg2Cake: 0.2,
    shellArea: 180, uShell: 0.5, shellCap: 9000, hAin: 2, preheatPower: 60, hopperVolume: 15, bulkDensity: 600, dischargeRate: 0.2,
  },
  // DTS-0051 quench (Ø1,5 m, Δp 5 mbar, recirculatie > 50 m³/h = 10× de verdamping) en DTS-0052 scrubber
  // (C46002: Ø3,6 × 15 m, v ≤ 1,8 m/s, Δp 10 mbar, recirculatie > 200 m³/h, pakking ≥ 3 m van ≤ 2", L/G > 3, FRP).
  scrubber: {
    name: 'Q46001 quench / C46002 polishing scrubber',
    quench: { d: 1.5, ntuHeat: 3, ntuMass: 1.2, lRef: 13.9, dpNom: 500, qNom: 23, rhoNom: 0.75, emergencyMax: 5, frpMax: 95 },
    column: {
      d: 3.6, packingH: 4, ntuRef: 6, gRef: 18.2, lRef: 55.6, gExp: 0.3, lExp: 0.4,
      f: { HCl: 1, HF: 1, HBr: 1, SO2: 0.85, SO3: 0.08, Hg2: 0.7, Hg0: 0.01, PCDD: 0.02 },
      cDp: 41, cL: 0.02, fFlood0: 3.2, fFloodSlope: 0.008, dpDemister: 150,
    },
    sump: { area: 10.18, levelMax: 2.2, levelNom: 1.5 },
    dosing: { naohMax: 0.1, naohWt: 0.25, bisulfiteMax: 0.01, bisulfiteWt: 0.38, makeupMax: 3, makeupT: 20, blowdownMax: 1.5, demisterWash: 1 },
    kOx: 3e-4, co2Exchange: 200, uaLoss: 0.5,
  },
  // Struga PD-0009 (afmetingen niet op de P&ID: OTS-aannames). Persdruk ~7 barg (PICAS-09014), lucht 4 barg (PCV-09002).
  quenchWater: {
    tankArea: 4, tankHeight: 2.5, overflow: 2.3, pumpDp0: 10, pumpQmax: 4, kvLance: 0.25, kvSpill: 2.5,
    makeupFlow: 2, makeupT: 15, airSupply: 7, airNom: 4, airPerLance: 0.075, lances: 4,
  },
  // Struga PD-0010 (afmetingen niet op de P&ID: OTS-aannames). Recirculatie ~1,3 t/h, transport naar de silo ~3 t/h.
  residue: {
    hopperVolume: 12, bulkDensity: 600, lsHigh: 85, lsLow: 30, recircRate: 0.35, transferRate: 0.8, airRecirc: 0.1, airTransfer: 0.12,
    pRecirc0: 250, pTransfer0: 350, kLoad: 300, siloVolume: 120, siloBulk: 650, siloHigh: 90, loadRate: 6, truck: 25000,
    heaterSet: 120, uaHopper: 60, heaterPower: 6000,
  },
  // FD 2181-439-CL-02.9 (LSD/LSF) op het Struga-doseersysteem (PID 0016 ontbreekt: OTS-aannames). Silo 60 m³ kalkhydraat
  // (~500 kg/m³), doseertrechter 0,8 m³, schroef 0–300 kg/h, vrachtwagen 25 t lossen met ~20 t/h.
  lime: {
    siloCap: 30000, hopperCap: 400, vibRate: 0.4, vibRateDry: 0.1, screwMax: 300 / 3600, p0: 220, kLoad: 2000, pBlock: 600,
    truck: 25000, truckRate: 5.5, lsl: 0.25,
  },
  // Struga PD-0012 (afmetingen niet op de P&ID: OTS-aannames). GGH1: ruw 180 → ~135 °C, schoon 60 → ~105 °C, Δp ~4,5 mbar per zijde.
  ggh: { ntuHot: 1.4, ntuCold: 1.4, mHot: 17, mCold: 18, cWall: 9000, dpHot: 450, qHot: 23, rhoHot: 0.75, dpCold: 450, qCold: 17, rhoCold: 1.05 },
  // T-12001: 15 m³ onder 4 barg perslucht; beide kleppen open ≈ 5 kg/s (= quench.emergencyMax) → ~50 min autonomie.
  emergencyTank: { volume: 15, height: 3.5, pAir: 4, psv: 6, qMax: 5, pRef: 4.3, refill: 3, levelInit: 0.9 },
  limits: { HCl: 10, SOx: 50, HF: 1, HBr: 10, dust: 10 },
};
