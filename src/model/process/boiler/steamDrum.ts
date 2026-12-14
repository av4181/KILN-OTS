/**
 * Stoomtrommel (liggend, korfboogbodems) + verdampersysteem als één verzadigd volume (vessel.ts), met:
 *  - niveau t.o.v. NWL met krimp en zwelling: dampbellen in de stijgpijpen (α·V_stijg) duwen water de trommel in
 *  - niveauhiërarchie HHL / HL / NWL / LL / LLL (Drum-Sizing.xlsm)
 *  - zoutgehalte van het trommelwater (TDS) uit voedingswater, spui en meegesleept water; geleidbaarheid
 *    (1 mg/kg ≈ 1,5 µS/cm; 1 °Be = 10 000 mg NaCl/kg – sheet Steam_Drum_dimensions)
 *  - stoombelasting en meesleur (carry-over): toelaatbare volumetrische stoombelasting 2950/(p^0,81·°Be^0,7)
 *    [m³/(m³·h)], oppervlaktebelasting (norm 150–200 m³/(m²·h)), demister (Souders-Brown K = 0,085 boven 20 bar,
 *    anders 0,107). Boven de toelaatbare belasting of boven HHL neemt het meegesleepte water toe (OTS-aanname).
 *  - ontwerpcontroles (drumDesignCheck): wachttijden NWL→LL en NWL→leeg, belastingen, demister, stoomafname
 *
 * Bronnen: 101.MAST.01.01 Steam_Drum_dimensions.xls (blad TROM1), Drum-Sizing.xlsm (niveaus, ROT, zwelling).
 * Verschil met TROM1: de sheet telde het bodemvolume dubbel (cilinder verlengd met de bodemhoogte + bodemvolume) en
 * rekende wateroppervlakken als rechthoek; hier exacte geometrie (≈ 5–9 % kleinere volumes).
 */
import { SaturatedVessel, VesselShape, sat, type VesselState } from './vessel';
import type { BoilerCfg, DrumCfg } from './config';
import type { PipeSegment } from './circulation';

const STEEL_RHO = 7850;
const segVolume = (s: PipeSegment): number => (s.n * Math.PI * (s.dOut - 2 * s.wall) ** 2 * s.length) / 4;
const segSteel = (s: PipeSegment): number => (s.n * Math.PI * (s.dOut ** 2 - (s.dOut - 2 * s.wall) ** 2) * s.length * STEEL_RHO) / 4;

/** standaard niveaus t.o.v. NWL [mm] */
export const DEFAULT_LEVELS = { hh: 200, h: 100, l: -100, ll: -250 };

/** toelaatbare volumetrische stoombelasting [m³ stoom/h per m³ stoomruimte] (TROM1: 2950/(p^0,81·°Be^0,7)) */
export const allowableSteamLoading = (pBar: number, saltBe: number): number => 2950 / (pBar ** 0.81 * Math.max(0.005, saltBe) ** 0.7);
/** toelaatbare demistersnelheid [m/s] (Souders-Brown) */
export const demisterVelocity = (pBar: number, vf: number, vg: number): number => (pBar > 20 ? 0.085 : 0.107) * Math.sqrt((1 / vf - 1 / vg) / (1 / vg));
/** mg/kg → µS/cm en °Baumé */
export const tdsToConductivity = (mgkg: number): number => mgkg * 1.5;
export const tdsToBaume = (mgkg: number): number => mgkg / 10000;

export interface DrumQuality {
  /** zoutgehalte trommelwater [mg/kg], geleidbaarheid [µS/cm], °Bé */
  tds: number;
  conductivity: number;
  baume: number;
  /** volumetrische stoombelasting en toelaatbare waarde [m³/(m³·h)] */
  loading: number;
  loadingAllowed: number;
  /** oppervlaktebelasting [m³/(m²·h)] */
  surfaceLoading: number;
  /** meegesleept water [kg/kg stoom] en zoutgehalte van de stoom [mg/kg] */
  carryover: number;
  steamTds: number;
}

export interface SteamDrumState extends VesselState {
  /** niveau t.o.v. NWL [mm] */
  levelMm: number;
}

export class SteamDrum extends SaturatedVessel {
  readonly cfgDrum: DrumCfg;
  readonly levels: typeof DEFAULT_LEVELS;
  /** volume van de valpijpen en circuits [m³] en van de (mogelijk) tweefasige stijgdelen [m³] */
  readonly vCirc: number;
  readonly vRiser: number;
  /** gemiddelde dampvolumefractie in de stijgdelen */
  alpha = 0;
  /** zoutmassa in het water [kg] */
  salt = 0;
  quality: DrumQuality = { tds: 0, conductivity: 0, baume: 0, loading: 0, loadingAllowed: Infinity, surfaceLoading: 0, carryover: 0, steamTds: 0 };
  declare state: SteamDrumState;

  constructor(cfg: BoilerCfg) {
    const c = cfg.circulation;
    const all = [...c.downcomer, ...c.circuits.flatMap((x) => x.segments)];
    const vCirc = all.reduce((a, s) => a + segVolume(s), 0);
    const extraSteel = all.reduce((a, s) => a + segSteel(s), 0) * (cfg.metalFactor ?? 1.6);
    super({ orientation: 'horizontal', diameter: cfg.drum.diameter, length: cfg.drum.length, wall: cfg.drum.wall }, { vExternal: vCirc, extraSteel });
    this.cfgDrum = cfg.drum;
    this.levels = { ...DEFAULT_LEVELS, ...cfg.drum.levels };
    this.vCirc = vCirc;
    this.vRiser = c.circuits.reduce((a, ci) => {
      const k = ci.segments.findIndex((s) => s.heat !== undefined);
      return a + ci.segments.slice(Math.max(0, k)).reduce((b, s) => b + segVolume(s), 0);
    }, 0);
  }

  /** hoogte vanaf de bodem ↔ niveau t.o.v. NWL */
  private hOf(levelMm: number): number {
    return this.shape.r + this.cfgDrum.nwl + levelMm / 1000;
  }
  /** trommelwatervolume bij een niveau t.o.v. NWL [m³] */
  drumWaterAt(levelMm: number): number {
    return this.shape.volumeAt(this.hOf(levelMm));
  }

  override solve(): SteamDrumState {
    this.hiddenSteam = this.alpha * this.vRiser;
    const s = super.solve();
    this.state = { ...s, levelMm: (s.h - this.shape.r - this.cfgDrum.nwl) * 1000 };
    return this.state;
  }

  /** begintoestand: verzadigd bij p [bar], niveau [mm t.o.v. NWL], dampvolumefractie α; zout = tds [mg/kg] */
  initDrum(p: number, levelMm = 0, alpha = 0, tds = 0): void {
    this.alpha = alpha;
    this.hiddenSteam = alpha * this.vRiser;
    this.initSaturated(p, this.drumWaterAt(levelMm));
    this.salt = (tds * this.state.mWater) / 1e6;
    this.updateQuality(0);
  }
  /** koude begintoestand bij t [°C] */
  initDrumCold(t: number, levelMm = 0, tds = 0): void {
    this.alpha = 0;
    this.hiddenSteam = 0;
    this.initCold(t, this.drumWaterAt(levelMm));
    this.salt = (tds * this.state.mWater) / 1e6;
    this.updateQuality(0);
  }

  /**
   * Tijdstap: Q [kW] in de verdampers, voedingswater (m, h, tds [mg/kg]), stoom uit (verzadigd, met meegesleept water),
   * spui (verzadigd water). Zout gaat mee met spui en meegesleept water.
   */
  stepDrum(dt: number, f: { Q: number; mFeed: number; hFeed: number; tdsFeed?: number; mSteam: number; mBlowdown: number }): SteamDrumState {
    const w = this.quality.carryover;
    // meegesleept water verlaat de trommel als water i.p.v. stoom
    const steamOut = f.mSteam * (1 - w);
    const waterOut = f.mBlowdown + f.mSteam * w;
    const tds = this.quality.tds;
    this.salt = Math.max(0, this.salt + ((f.mFeed * (f.tdsFeed ?? 0) - waterOut * tds) / 1e6) * dt);
    this.step(dt, { inflow: [{ m: f.mFeed, h: f.hFeed }], steamOut, waterOut, Q: f.Q });
    this.updateQuality(f.mSteam);
    return this.state;
  }

  /** zoutgehalte, belastingen en meesleur bij stoomdebiet m [kg/s] */
  updateQuality(mSteam: number): DrumQuality {
    const st = this.state;
    const tds = st.mWater > 0 ? (this.salt / st.mWater) * 1e6 : 0;
    const be = tdsToBaume(tds);
    if (!st.saturated) {
      this.quality = { tds, conductivity: tdsToConductivity(tds), baume: be, loading: 0, loadingAllowed: Infinity, surfaceLoading: 0, carryover: 0, steamTds: 0 };
      return this.quality;
    }
    const s = sat(st.p);
    const vSteamSpace = Math.max(0.05, this.shape.volume - st.vVesselWater);
    const qv = mSteam * 3600 * s.vg;
    const loading = qv / vSteamSpace;
    const allowed = allowableSteamLoading(st.p, be);
    const surface = qv / Math.max(0.1, this.shape.surfaceAt(st.h));
    // meesleur (OTS-aanname): 0,05 % normaal; stijgt sterk boven de toelaatbare belasting en boven HHL
    const over = Math.max(1, loading / allowed);
    const high = Math.max(0, (st.levelMm - this.levels.hh) / 100);
    const carryover = Math.min(0.1, 0.0005 * over ** 3 + 0.02 * high * high);
    this.quality = { tds, conductivity: tdsToConductivity(tds), baume: be, loading, loadingAllowed: allowed, surfaceLoading: surface, carryover, steamTds: carryover * tds };
    return this.quality;
  }

  /** dampvolumefractie bijwerken (eerste orde, tau [s]) */
  relaxAlpha(target: number, dt: number, tau = 4): void {
    this.alpha += (target - this.alpha) * Math.min(1, dt / tau);
  }
}

// ── ontwerpcontrole (TROM1 / Drum-Sizing) ───────────────────────────────────────────────────────────────────────────

export interface DrumDesignInput {
  /** binnendiameter, cilinderlengte, wanddikte [m] */
  diameter: number;
  length: number;
  wall: number;
  /** NWL t.o.v. de as [m], LL onder NWL [m] */
  nwl: number;
  llBelowNwl: number;
  /** druk [bar abs], stoomdebiet [kg/s], zoutgehalte [°Bé] */
  p: number;
  mSteam: number;
  saltBe: number;
  /** demisteroppervlak [m²] en stoomafname (aantal, binnendiameter [m]) – optioneel */
  demisterArea?: number;
  outlets?: { n: number; dIn: number };
}

export interface DrumDesignCheck {
  volume: number;
  steamVolume: number;
  /** wachttijd NWL→LL en NWL→leeg [min] (zelfde definitie als TROM1: watervolume / voedingsdebiet) */
  holdUpLL: number;
  holdUpEmpty: number;
  loading: number;
  loadingAllowed: number;
  loadingOk: boolean;
  surfaceLoading: number;
  /** toelaatbare demistersnelheid [m/s], benodigd oppervlak [m²], werkelijke snelheid [m/s] */
  demisterVmax: number;
  demisterAreaNeeded: number;
  demisterV?: number;
  /** snelheid in de stoomafname [m/s] (TROM1: < 10 m/s) */
  outletVelocity?: number;
}

export function drumDesignCheck(d: DrumDesignInput): DrumDesignCheck {
  const shape = new VesselShape({ orientation: 'horizontal', diameter: d.diameter, length: d.length, wall: d.wall });
  const s = sat(d.p);
  const hN = shape.r + d.nwl;
  const vN = shape.volumeAt(hN);
  const vLL = shape.volumeAt(hN - d.llBelowNwl);
  const qw = d.mSteam * s.vf * 60; // m³/min water
  const qv = d.mSteam * 3600 * s.vg; // m³/h stoom
  const steamVolume = shape.volume - vN;
  const loading = qv / steamVolume;
  const allowed = allowableSteamLoading(d.p, d.saltBe);
  const vmax = demisterVelocity(d.p, s.vf, s.vg);
  return {
    volume: shape.volume,
    steamVolume,
    holdUpLL: (vN - vLL) / qw,
    holdUpEmpty: vN / qw,
    loading,
    loadingAllowed: allowed,
    loadingOk: loading < allowed,
    surfaceLoading: qv / shape.surfaceAt(hN),
    demisterVmax: vmax,
    demisterAreaNeeded: qv / 3600 / vmax,
    demisterV: d.demisterArea ? qv / 3600 / d.demisterArea : undefined,
    outletVelocity: d.outlets ? qv / 3600 / (d.outlets.n * (Math.PI / 4) * d.outlets.dIn ** 2) : undefined,
  };
}
