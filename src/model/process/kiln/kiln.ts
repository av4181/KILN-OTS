/**
 * Draaitrommeloven (rotary kiln): bed (vaste stof) + gasfase + bekleding, opgedeeld in N cellen langs de as.
 *
 * Bed (per cel): water, vluchtige pool per brandstof, char (vaste C), as; bedtemperatuur Tb.
 *   - drogen bij 100 °C (energiebeperkt), devolatilisatie k = A·exp(−E/RT) per brandstof (Lombardi et al. 2013, tabel 2),
 *     charverbranding C + ½O2 → CO (Arrhenius × O2-fractie, begrensd door het O2-aanbod), warmte C→CO naar het bed.
 *   - Axiaal transport als propstroom met snelheid u = L/τ, τ volgens Brunner (OPLEIDING Rotary kiln, p. 38):
 *         τ [min] = 1,77·√β·Z·L / (S·N·D)     (β hoek van inwendige wrijving °, Z = 1 glad / 0,5 lifters, S helling °, N rpm)
 *   - Vullingsgraad (holding rate) R = V_bed / V_kiln (ashing 7,5–15 %, slagging 4–6 %, slib 3–12 %).
 * Gas (per cel, quasi-stationair, meestroom met het bed): primaire lucht + lekken + brander + lansen aan de voorkant,
 *   vrijgezette species uit het bed, oxidatie met zuurstofbalans (OXI ↔ REDU), straling gas ↔ wand ↔ bed.
 * Wand: meerlaagse bekleding per cel (wall.ts) met regeneratieve warmteoverdracht naar het bed onder rotatie.
 */
import type { FuelLibrary, ResolvedFuel } from '../thermo/fuel';
import { DENSE_REFRACTORY, INSULATING, STEEL, Wall, type Layer } from './wall';
import {
  I,
  K,
  MW,
  R_GAS,
  SIGMA,
  addTo,
  chemFlow,
  hFlow,
  hs,
  o2Demand,
  oxidationEta,
  oxidize,
  solveT,
  total,
  vec,
  type Vec,
} from '../thermo/thermo';
import type { GasIn } from '../gas/zone';
import { NO_DUST, absorptivity, beamCylinder, emissivity, gasToSurface, surfaceEmissivity, P_ATM_BAR, type DustCfg, type GasRad, type Surface } from '../thermo/radiation';

export interface KilnCfg {
  D: number; // m binnendiameter (binnen de bekleding)
  L: number; // m
  slopeDeg: number;
  beta: number; // ° hoek van inwendige wrijving (angle of repose)
  Z: number; // 1 glad, 0,5 met lifters
  nCells: number;
  rpmMax: number;
  layers: Layer[];
  bulkOrg: number; // kg/m³ stortgewicht organisch deel + water
  bulkAsh: number; // kg/m³
  /** stralend oppervlak van de bekleding en van het bed (radiation.ts: 'slag' = FDBR slakken/stofaanslag, 'alumina', 'sic' of een getal) */
  wallSurface: Surface;
  bedSurface: Surface;
  /** stof in het kilngas (OTS-aanname) */
  dust: DustCfg;
  /** volumetrische warmteontwikkeling in de gasfase [kW/m³] waarbij een cel helemaal "vlam" is (lichtgevend, FDBR vlem) */
  flameRef: number;
  hConv: number; // kW/m²/K
  hContact: number; // kW/m²/K bedekte wand → bed (regeneratief, bij rotatie)
  mix: number; // mengefficiëntie gasfase in de kiln
  charA: number; // 1/s
  charE: number; // kJ/mol
  /** stofoverdrachtscoëfficiënt O2 naar het bed [m/s] (incl. luchtinjectie onder het bed en tuimelen) */
  kMass: number;
  /** fractie van het temperatuurverschil straler–bed die de bovenlaag (pyrolysefront) ziet */
  surfaceFrac: number;
  /** fractie van de warmtestroom naar het bed die het pyrolysefront voedt (snelheidsbegrenzing devolatilisatie) */
  devolHeatFrac: number;
  /** endotherme pyrolysewarmte [kJ/kg] (alleen voor de snelheidsbegrenzing; de energiebalans sluit via qPyro) */
  hPyro: number;
  /** interne gasrecirculatie (wervel door de luchtinjectie, braindump: "internal baffles to assure vortex") tussen cel i en
   *  i+1, als veelvoud van het netto gasdebiet aan de voorkant */
  recirc: number[];
}

export const KILN_DEFAULT: KilnCfg = {
  D: 3.0,
  L: 12.5,
  slopeDeg: 1.5,
  beta: 35,
  Z: 1,
  nCells: 10,
  rpmMax: 1.0,
  layers: [DENSE_REFRACTORY(0.25, 3), INSULATING(0.05), STEEL(0.03)],
  bulkOrg: 450,
  bulkAsh: 900,
  wallSurface: 'slag',
  bedSurface: 'slag',
  dust: { ...NO_DUST, loadNm3: 0.005 },
  flameRef: 300,
  hConv: 0.015,
  hContact: 0.04,
  mix: 0.95,
  charA: 50,
  charE: 100,
  kMass: 0.25,
  surfaceFrac: 0.5,
  devolHeatFrac: 0.5,
  hPyro: 400,
  recirc: [3, 2, 1.2, 0.6, 0.3],
};

/** namen van de bedregimes (index = RotaryKiln.bedRegime) */
export const BED_REGIME_LABEL = ['stilstand', 'slippen', 'glijden (slumping)', 'rollen', 'watervallen (cascading)', 'cataracting', 'centrifugeren'] as const;

/** Brunner: verblijftijd vaste stof [min] */
export function brunnerResidence(beta: number, Z: number, L: number, slopeDeg: number, rpm: number, D: number): number {
  if (rpm <= 1e-4 || slopeDeg <= 0) return Infinity;
  return (1.77 * Math.sqrt(beta) * Z * L) / (slopeDeg * rpm * D);
}
/** Brunner: vullingsgraad [%] = 100·F·T/V, F [m³/min], T [min], V [m³] */
export function holdingRate(feedM3min: number, tauMin: number, volume: number): number {
  return (100 * feedM3min * tauMin) / volume;
}
/** middelpuntshoek θ [rad] van een cirkelsegment met vullingsgraad f */
export function segmentAngle(f: number): number {
  if (f <= 0) return 0;
  if (f >= 1) return 2 * Math.PI;
  let lo = 0;
  let hi = 2 * Math.PI;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if ((m - Math.sin(m)) / (2 * Math.PI) < f) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

const C_TO_CO = 110530; // kJ/kmol C → CO
const LAT_100 = 2257; // kJ/kg
const CP = { water: 4.18, org: 1.7, char: 1.1, ash: 0.95 };

export interface AshOut {
  ash: number; // kg/s
  char: number; // kg/s onverbrande C
  org: number; // kg/s onverbrande vluchtige stof
  water: number; // kg/s
  slag: number; // kg/s (deel van ash dat gesmolten was)
  T: number; // °C
  /** chemische energie in de assen [kW] */
  qChem: number;
}

export class RotaryKiln {
  readonly cfg: KilnCfg;
  readonly n: number;
  readonly dL: number;
  readonly aCross: number;
  readonly volume: number;
  readonly walls: Wall[];
  /** bed */
  water: Float64Array;
  char: Float64Array;
  ash: Float64Array;
  ashFus: Float64Array; // Σ ash·T_fusion
  slag: Float64Array; // kg gesmolten as
  Tb: Float64Array;
  pools = new Map<string, Float64Array>();
  private vap: Float64Array; // kg/s waterdamp (uit vorige stap)
  /** gas per cel */
  Tg: Float64Array;
  gas: Vec[];
  /** samenstelling (molfracties) en molaire enthalpie per cel van de vorige stap – voor de interne recirculatie */
  private xPrev: Vec[];
  private hPrev: Float64Array;
  O2cell: Float64Array;
  /** vlamfractie per cel [0..1] en emissiviteit van het gas (diagnose, radiation.ts) */
  flameFrac: Float64Array;
  epsGas: Float64Array;
  /** uitgangen */
  gasOut: Vec = vec();
  hOut = 0;
  ashOut: AshOut = { ash: 0, char: 0, org: 0, water: 0, slag: 0, T: 20, qChem: 0 };
  /** brandstofstikstof die met de vluchtige stof uit het bed vrijkomt [kmol N/s] (voor het NOx-model, emissions.ts) */
  nRelease = 0;
  /** idem chloor en zwavel [kmol/s] (diagnose: wat in het gas komt) */
  clRelease = 0;
  sRelease = 0;
  /** rotatie [rpm] – gezet door de aandrijving */
  rpm = 0;
  /** diagnose */
  qRx = 0; // kW verbranding in de gasfase
  qBedChar = 0;
  qWallLoss = 0; // kW mantelverlies
  qToWall = 0;
  hotStopTime = 0; // s stilstand terwijl heet (vervormingsrisico)
  private fill: Float64Array;
  private qBedPrev: Float64Array;
  private devolHeat: Float64Array;

  /** malfunctie: ringvorming/aankoeking (verhoogt verblijftijd en vulling aan het einde) */
  ringFactor = 0;

  constructor(cfg: Partial<KilnCfg> = {}, t0 = 20) {
    this.cfg = { ...KILN_DEFAULT, ...cfg };
    const c = this.cfg;
    this.n = c.nCells;
    this.dL = c.L / c.nCells;
    this.aCross = (Math.PI * c.D * c.D) / 4;
    this.volume = this.aCross * c.L;
    const z = (): Float64Array => new Float64Array(this.n);
    this.water = z();
    this.char = z();
    this.ash = z();
    this.ashFus = z();
    this.slag = z();
    this.Tb = z().fill(t0);
    this.vap = z();
    this.Tg = z().fill(t0);
    this.O2cell = z();
    this.flameFrac = z();
    this.epsGas = z();
    this.fill = z();
    this.qBedPrev = z();
    this.devolHeat = z();
    this.gas = Array.from({ length: this.n }, () => vec());
    this.xPrev = Array.from({ length: this.n }, () => vec());
    this.hPrev = z();
    const rOut = c.D / 2 + c.layers.reduce((s, l) => s + l.thickness, 0);
    this.walls = Array.from({ length: this.n }, () => new Wall(Math.PI * c.D * this.dL, c.layers, 'horizontal', rOut / (c.D / 2), t0));
  }

  pool(id: string): Float64Array {
    let p = this.pools.get(id);
    if (!p) {
      p = new Float64Array(this.n);
      this.pools.set(id, p);
    }
    return p;
  }

  /** brandstof op het bed in cel i [kg] (RAM-lading, slib, druppels van een lans) */
  addSolid(f: ResolvedFuel, kg: number, tIn = 20, cell = 0, poolId = f.spec.id): void {
    if (kg <= 0) return;
    const i = Math.min(this.n - 1, Math.max(0, cell));
    const cOld = this.cap(i);
    this.water[i] += kg * f.w.H2O;
    this.char[i] += kg * f.charC;
    this.ash[i] += kg * f.w.ash;
    this.ashFus[i] += kg * f.w.ash * f.ashFusionT;
    if (f.vol > 0) this.pool(poolId)[i] += kg * f.vol;
    const cAdd = kg * (f.w.H2O * CP.water + f.vol * CP.org + f.charC * CP.char + f.w.ash * CP.ash);
    this.Tb[i] = (cOld * this.Tb[i] + cAdd * tIn) / (cOld + cAdd);
  }

  /** warmtecapaciteit bed in cel i [kJ/K] (+ kleine minimale massa om numerieke problemen bij een leeg bed te vermijden) */
  cap(i: number): number {
    let org = 0;
    for (const p of this.pools.values()) org += p[i];
    return this.water[i] * CP.water + org * CP.org + this.char[i] * CP.char + this.ash[i] * CP.ash + 15;
  }
  private orgMass(i: number): number {
    let org = 0;
    for (const p of this.pools.values()) org += p[i];
    return org;
  }
  bedMass(i: number): number {
    return this.water[i] + this.orgMass(i) + this.char[i] + this.ash[i];
  }
  bedVolume(i: number): number {
    return (this.water[i] + this.orgMass(i) + this.char[i]) / this.cfg.bulkOrg + this.ash[i] / this.cfg.bulkAsh;
  }
  /** vullingsgraad [%] van de hele kiln */
  get holdup(): number {
    let v = 0;
    for (let i = 0; i < this.n; i++) v += this.bedVolume(i);
    return (100 * v) / this.volume;
  }
  /** rotatie-Froudegetal Fr = ω²R/g (Boateng 2008, vgl. 2.2), R = binnenstraal */
  get froude(): number {
    const w = (2 * Math.PI * this.rpm) / 60;
    return (w * w * (this.cfg.D / 2)) / 9.81;
  }
  /**
   * bedregime in de dwarsdoorsnede (Henein 1980, Boateng fig. 2.3, bij φ ≈ 35°):
   * 0 stilstand, 1 slippen, 2 glijden (slumping), 3 rollen, 4 watervallen (cascading), 5 cataracting, 6 centrifugeren.
   * De grenzen in de gaten van de tabel liggen op het geometrisch midden.
   */
  get bedRegime(): number {
    if (this.rpm < 0.005) return 0;
    const fr = this.froude;
    if (fr < 1e-5) return 1;
    if (fr < 3.9e-4) return 2;
    if (fr < 2.8e-2) return 3;
    if (fr < 0.27) return 4;
    if (fr < 1) return 5;
    return 6;
  }
  get totalBedMass(): number {
    let m = 0;
    for (let i = 0; i < this.n; i++) m += this.bedMass(i);
    return m;
  }
  /** Brunner-verblijftijd [min] bij het huidige toerental (incl. ringvorming) */
  get residenceMin(): number {
    const c = this.cfg;
    return brunnerResidence(c.beta, c.Z, c.L, c.slopeDeg, this.rpm, c.D) * (1 + this.ringFactor);
  }
  /** stralingseigenschappen van een gasmengsel n [kmol/s] in een kilncel */
  private radOf(n: ArrayLike<number>, flame: number, S = beamCylinder(this.cfg.D)): GasRad {
    const t = total(n);
    return {
      xCO2: t > 0 ? Math.max(0, n[I.CO2]) / t : 0,
      xH2O: t > 0 ? Math.max(0, n[I.H2O]) / t : 0,
      xSoot: t > 0 ? Math.max(0, n[I.C]) / t : 0,
      pBar: P_ATM_BAR,
      S,
      dust: this.cfg.dust,
      flame,
    };
  }
  /** positie [m] van de "vuurfront": cel met de grootste vrijzetting van vluchtige stof */
  flameFront = 0;
  /** gemiddelde wand-(hot face)temperatuur */
  get wallMean(): number {
    return this.walls.reduce((s, w) => s + w.tFace, 0) / this.n;
  }
  /** relatief aandrijfkoppel (1 = nominaal bij ≈ 12 % vulling) */
  get torque(): number {
    const h = this.holdup;
    return 0.35 + 0.65 * Math.min(2, h / 12) + 0.5 * this.ringFactor;
  }

  /**
   * Eén tijdstap.
   * @param front gas aan de voorkant (primaire lucht, lekken, brander, verdampte lansen): species + enthalpie
   * @param fuels bibliotheek (voor de devolatilisatie per pool)
   */
  step(dt: number, front: GasIn, fuels: FuelLibrary, poolFuel: (id: string) => ResolvedFuel = (id) => fuels.get(id)): void {
    const c = this.cfg;
    const n = vec();
    addTo(n, front.n);
    let H = front.h;
    const rotC = Math.min(1, this.rpm / 0.3); // regeneratief contact
    const mixBed = 0.3 + 0.7 * Math.min(1, this.rpm / 0.2); // menging/oppervlaktevernieuwing van het bed
    const circ = Math.PI * c.D * this.dL;
    const wallQ = new Float64Array(this.n);
    const bedQ = new Float64Array(this.n);
    const rVol = new Map<string, Float64Array>();
    const rChar = new Float64Array(this.n);
    this.qRx = 0;
    this.qBedChar = 0;
    let maxRel = 0;
    let nRel = 0, clRel = 0, sRel = 0;
    // ── axiale straling door de holle trommel (vorige-stap-temperaturen): de kiln is een caviteit, de voorkant ziet de
    //    vlamzone. Uitwisseling via de doorsnede A tussen naburige cellen (tot 3 cellen ver, verzwakt door het gas).
    const gasAx = new Float64Array(this.n);
    const S = beamCylinder(c.D);
    const eCell = new Float64Array(this.n);
    for (let i = 0; i < this.n; i++) eCell[i] = emissivity(this.radOf(this.gas[i], this.flameFrac[i]), this.Tg[i]);
    for (let i = 0; i < this.n; i++) {
      const ei = eCell[i];
      for (let dj = 1; dj <= 3 && i + dj < this.n; dj++) {
        const j = i + dj;
        const ej = eCell[j];
        const tau = Math.pow(1 - 0.5 * (ei + ej), dj - 1);
        const fw = this.aCross * 0.9 * tau * (1 - 0.5 * (ei + ej)) * (dj === 1 ? 1 : 0.5);
        const qw = SIGMA * fw * (K(this.walls[i].tFace) ** 4 - K(this.walls[j].tFace) ** 4);
        wallQ[i] -= qw;
        wallQ[j] += qw;
        if (dj === 1) {
          const qg = SIGMA * this.aCross * 0.5 * (ei + ej) * 0.5 * (K(this.Tg[i]) ** 4 - K(this.Tg[j]) ** 4);
          gasAx[i] -= qg;
          gasAx[j] += qg;
        }
      }
    }
    const fFront = total(front.n);
    let backOut = 0; // kmol/s die cel i terugstuurt naar cel i−1
    for (let i = 0; i < this.n; i++) {
      // interne recirculatie: cel i ontvangt F_i (samenstelling/enthalpie van cel i+1, vorige stap)
      const Fi = i < this.n - 1 ? (c.recirc[i] ?? 0) * fFront : 0;
      if (Fi > 0 && total(this.xPrev[i + 1]) > 0) {
        addTo(n, this.xPrev[i + 1], Fi);
        H += Fi * this.hPrev[i + 1];
      }
      // geometrie van het bed in deze cel
      const f = Math.max(0.002, Math.min(0.6, this.bedVolume(i) / (this.aCross * this.dL)));
      this.fill[i] = f;
      const th = segmentAngle(f);
      const aBed = c.D * Math.sin(th / 2) * this.dL;
      const aCov = (th / (2 * Math.PI)) * circ;
      const aWg = circ - aCov;
      const TbK = K(this.Tb[i]);
      // pyrolyse aan het bedoppervlak: de bovenlaag ziet de straling van wand/vlam en ontgast al terwijl de kern nog
      // nat is (droog- en pyrolysefront in het bed) → effectieve temperatuur tussen bed en stralingsbron
      const tRad = Math.max(this.walls[i].tFace, this.Tg[i]);
      const TsK = K(this.Tb[i] + c.surfaceFrac * mixBed * Math.max(0, tRad - this.Tb[i]));
      // ── vrijzetting uit het bed ──
      const rel = vec();
      let qPyro = 0;
      let relMass = 0;
      // kinetische snelheden per pool, daarna begrensd door de warmtestroom naar het bedoppervlak (pyrolysefront)
      const kin: [string, number][] = [];
      let kinTot = 0;
      for (const [id, p] of this.pools) {
        const m = p[i];
        if (m <= 1e-9) continue;
        const fu = poolFuel(id);
        const k = fu.pyro.A * Math.exp((-fu.pyro.E * 1000) / (R_GAS * TsK)) * mixBed;
        const r = Math.min(m / dt, m * k);
        kin.push([id, r]);
        kinTot += r;
      }
      const tS = TsK - 273.15;
      const eDev = CP.org * Math.max(0, tS - this.Tb[i]) + c.hPyro; // kJ/kg om de vluchtige stof aan het oppervlak vrij te zetten
      const rMax = (c.devolHeatFrac * Math.max(0, this.qBedPrev[i])) / Math.max(50, eDev) + 0.002 * mixBed; // kg/s
      const lim = kinTot > rMax ? rMax / kinTot : 1;
      for (const [id, r0] of kin) {
        const r = r0 * lim;
        const fu = poolFuel(id);
        let arr = rVol.get(id);
        if (!arr) {
          arr = new Float64Array(this.n);
          rVol.set(id, arr);
        }
        arr[i] = r;
        addTo(rel, fu.volProducts, r);
        if (fu.vol > 1e-9) {
          nRel += (r * fu.w.N) / fu.vol / 14.007;
          clRel += (r * fu.w.Cl) / fu.vol / 35.45;
          sRel += (r * fu.w.S) / fu.vol / 32.06;
        }
        qPyro += r * fu.qPyro;
        relMass += r;
      }
      if (relMass > maxRel) {
        maxRel = relMass;
        this.flameFront = (i + 0.5) * this.dL;
      }
      rel[I.H2O] += this.vap[i] / MW.H2O;
      // char: O2 uit het gas dat deze cel binnenkomt
      const xO2 = total(n) > 0 ? Math.max(0, n[I.O2]) / total(n) : 0;
      // kinetiek (Arrhenius) in serie met O2-stofoverdracht naar het (tuimelende) bedoppervlak
      const rKin = this.char[i] * c.charA * Math.exp((-c.charE * 1000) / (R_GAS * TbK)) * (xO2 / 0.21);
      const cO2 = (xO2 * 101325) / (8314.462 * K(this.Tg[i])); // kmol/m³
      const rDif = c.kMass * mixBed * aBed * cO2 * 2 * 12.011; // kg C/s
      const rCh = rKin > 0 && rDif > 0 ? 1 / (1 / rKin + 1 / rDif) : 0;
      const rc = Math.max(0, Math.min(this.char[i] / dt, rCh, 0.8 * Math.max(0, n[I.O2]) * 2 * 12.011));
      rChar[i] = rc;
      const o2Used = rc / (2 * 12.011);
      // O2 verlaat het gas bij gastemperatuur, CO en vluchtige species komen vrij bij bedtemperatuur
      const relPos = vec();
      for (let s = 0; s < rel.length; s++) relPos[s] = Math.max(0, rel[s]);
      const vapor = vec();
      vapor[I.H2O] = this.vap[i] / MW.H2O;
      relPos[I.H2O] -= vapor[I.H2O];
      const charCO = vec();
      charCO[I.CO] = rc / 12.011;
      // vluchtige stof verlaat het oppervlak bij tS, waterdamp en CO uit char bij de bedtemperatuur.
      // Het bed levert precies de enthalpie die het gas krijgt (energiebehoud, zie bed-update).
      const hVol = hFlow(relPos, tS);
      H += hVol + hFlow(vapor, this.Tb[i]) + hFlow(charCO, this.Tb[i]) + qPyro;
      this.devolHeat[i] = hVol - relMass * CP.org * (this.Tb[i] - 25);
      addTo(n, rel);
      n[I.CO] += rc / 12.011;
      n[I.O2] -= o2Used;
      H -= o2Used * hs('O2', this.Tg[i]);
      if (n[I.O2] < 0) n[I.O2] = 0;
      // C(bed) + ½O2(gas) → CO(gas): reactiewarmte + enthalpie van de verbruikte O2 naar het bed, het bed levert de CO-enthalpie
      const nC = rc / 12.011;
      const qCharBed = nC * (C_TO_CO + 0.5 * hs('O2', this.Tg[i]) - hs('CO', this.Tb[i]) + 12.011 * CP.char * (this.Tb[i] - 25));
      this.qBedChar += qCharBed;
      H += gasAx[i];
      // ── gasfase-oxidatie (ontsteking door heet gas of hete bekleding) ──
      const eta = oxidationEta(n[I.O2], o2Demand(n), Math.max(this.Tg[i], this.walls[i].tFace), c.mix);
      const qr = oxidize(n, eta);
      this.qRx += qr;
      H += qr;
      // ── straling/convectie (radiation.ts: FDBR-gasstraling, vlam, roet, stof; wand en bed als slakoppervlak) ──
      const vGas = this.aCross * this.dL * (1 - f);
      this.flameFrac[i] = Math.min(1, Math.max(0, qr) / (vGas * c.flameRef));
      const rad = this.radOf(n, this.flameFrac[i], S);
      const tw = this.walls[i].tFace;
      const tb = this.Tb[i];
      const ew = surfaceEmissivity(c.wallSurface, tw);
      const eb = surfaceEmissivity(c.bedSurface, tb);
      const lossW = (t: number): number => aWg * (gasToSurface(rad, t, tw, ew) + c.hConv * (t - tw));
      const lossB = (t: number): number => aBed * (gasToSurface(rad, t, tb, eb) + c.hConv * (t - tb));
      let tg: number;
      if (total(n) > 1e-9) tg = solveT(n, H, (t) => lossW(t) + lossB(t), this.Tg[i]);
      else tg = this.Tg[i] + (tw - this.Tg[i]) * Math.min(1, dt / 60);
      const qW = total(n) > 1e-9 ? lossW(tg) : 0;
      const qB = total(n) > 1e-9 ? lossB(tg) : 0;
      this.epsGas[i] = emissivity(rad, tg);
      // wand → bed: straling door het gas (transmissie 1 − α bij de wandtemperatuur) tussen twee grijze oppervlakken,
      // + regeneratief contact onder het bed
      const fWB = 1 / (1 / ew + 1 / eb - 1);
      const qWB =
        aBed * SIGMA * fWB * (1 - absorptivity(rad, tg, tw)) * (K(tw) ** 4 - K(tb) ** 4) + aCov * c.hContact * (0.15 + 0.85 * rotC) * (tw - tb);
      wallQ[i] += qW - qWB;
      bedQ[i] = qB + qWB + qCharBed;
      this.Tg[i] = tg;
      const tot = total(n);
      this.gas[i].set(n);
      this.O2cell[i] = tot > 0 ? n[I.O2] / tot : 0;
      const hMol = tot > 0 ? hFlow(n, tg) / tot : 0;
      // terugstroom naar cel i−1 (zelfde samenstelling als deze cel), de rest stroomt verder
      for (let s2 = 0; s2 < n.length; s2++) this.xPrev[i][s2] = tot > 0 ? n[s2] / tot : 0;
      this.hPrev[i] = hMol;
      const back = i > 0 ? Math.min(0.8 * tot, backOut) : 0;
      const keep = tot > 0 ? 1 - back / tot : 0;
      for (let s2 = 0; s2 < n.length; s2++) n[s2] *= keep;
      H = hMol * total(n);
      backOut = Fi;
    }
    this.gasOut = vec();
    this.gasOut.set(n);
    this.nRelease = nRel;
    this.clRelease = clRel;
    this.sRelease = sRel;
    this.hOut = H;

    // ── wanden ──
    this.qWallLoss = 0;
    this.qToWall = 0;
    for (let i = 0; i < this.n; i++) {
      this.walls[i].step(wallQ[i], dt);
      this.qWallLoss += this.walls[i].qLoss;
      this.qToWall += wallQ[i];
    }

    // ── bed: massa en energie ──
    for (let i = 0; i < this.n; i++) {
      for (const [id, r] of rVol) this.pools.get(id)![i] = Math.max(0, this.pools.get(id)![i] - r[i] * dt);
      this.char[i] = Math.max(0, this.char[i] - rChar[i] * dt);
      const C = this.cap(i);
      this.qBedPrev[i] = bedQ[i];
      let t = this.Tb[i] + ((bedQ[i] - this.devolHeat[i]) * dt) / C;
      this.vap[i] = 0;
      if (this.water[i] > 1e-9 && t > 100) {
        // bed met water blijft op 100 °C tot het droog is; overschot aan energie verdampt water
        const E = (t - 100) * C;
        const ev = Math.min(this.water[i], E / LAT_100);
        this.water[i] -= ev;
        this.vap[i] = ev / dt;
        t = 100 + (E - ev * LAT_100) / C;
      }
      if (!(t > -50 && t < 2500)) throw new Error(`kiln: bedtemperatuur cel ${i} onstabiel (${t})`);
      this.Tb[i] = t;
      // slakvorming: as boven de gemiddelde smelttemperatuur
      if (this.ash[i] > 1e-6) {
        const tf = this.ashFus[i] / this.ash[i];
        const target = this.Tb[i] > tf ? this.ash[i] * Math.min(1, (this.Tb[i] - tf) / 100) : 0;
        this.slag[i] += (target - this.slag[i]) * Math.min(1, dt / 300);
      } else this.slag[i] = 0;
    }

    // ── axiaal transport (propstroom, upwind) ──
    const tau = this.residenceMin * 60;
    const phi = isFinite(tau) ? Math.min(1, (c.L / tau) * (dt / this.dL)) : 0;
    const out: AshOut = { ash: 0, char: 0, org: 0, water: 0, slag: 0, T: this.Tb[this.n - 1], qChem: 0 };
    const last = this.n - 1;
    if (phi > 0) {
      // uitstroom uit de laatste cel
      out.ash = (this.ash[last] * phi) / dt;
      out.char = (this.char[last] * phi) / dt;
      out.water = (this.water[last] * phi) / dt;
      out.slag = (this.slag[last] * phi) / dt;
      let qChem = out.char * (393510 / 12.011);
      for (const [id, p] of this.pools) {
        const fu = poolFuel(id);
        const m = (p[last] * phi) / dt;
        out.org += m;
        qChem += (m * (fu.lhv + 2442 * fu.w.H2O - fu.charC * 32763)) / Math.max(1e-9, fu.vol);
      }
      out.qChem = qChem;
      for (let i = last; i >= 0; i--) {
        const fr = i === last ? 0 : phi; // fractie die van i naar i+1 gaat (laatste cel → uitgang hierboven)
        const move = (a: Float64Array): void => {
          if (i < last) {
            const d = a[i] * fr;
            a[i] -= d;
            a[i + 1] += d;
          } else a[i] -= a[i] * phi;
        };
        if (i < last) {
          // energie-gewogen menging van Tb in i+1
          const cMove = this.cap(i) * fr;
          const cDest = this.cap(i + 1);
          this.Tb[i + 1] = (cDest * this.Tb[i + 1] + cMove * this.Tb[i]) / (cDest + cMove);
        }
        move(this.water);
        move(this.char);
        move(this.ash);
        move(this.ashFus);
        move(this.slag);
        for (const p of this.pools.values()) move(p);
      }
    }
    this.ashOut = out;
    // vervormingsrisico: stilstand bij hete wand
    if (this.rpm < 0.03 && this.wallMean > 400) this.hotStopTime += dt;
    else this.hotStopTime = Math.max(0, this.hotStopTime - dt * 0.2);
  }

  /** opgeslagen chemische energie in het bed [kJ] */
  bedChemical(poolFuel: (id: string) => ResolvedFuel): number {
    let q = 0;
    for (let i = 0; i < this.n; i++) q += this.char[i] * (393510 / 12.011);
    for (const [id, p] of this.pools) {
      const fu = poolFuel(id);
      const e = (fu.lhv + 2442 * fu.w.H2O - fu.charC * 32763) / Math.max(1e-9, fu.vol);
      for (let i = 0; i < this.n; i++) q += p[i] * e;
    }
    return q;
  }
  /** gemiddelde O2 (nat, vol-%) aan de uitgang en CO (ppm nat) – intern, niet gemeten in de referentie-installatie */
  get o2Out(): number {
    const t = total(this.gasOut);
    return t > 0 ? (100 * this.gasOut[I.O2]) / t : 0;
  }
  get coOut(): number {
    const t = total(this.gasOut);
    return t > 0 ? (1e6 * this.gasOut[I.CO]) / t : 0;
  }
  /** onverbrande energie in het uitlaatgas [kW] – > 0 in REDU-modus */
  get chemOut(): number {
    return chemFlow(this.gasOut);
  }
  /** stoichiometrische verhouding aan de uitgang (λ < 1 = reducerend) */
  get lambdaOut(): number {
    const d = o2Demand(this.gasOut);
    return d > 1e-12 ? 1 + this.gasOut[I.O2] / d : 99;
  }
  /** warm starten: wanden stationair op een profiel, gas/bed op temperatuur */
  setHot(tFront: number, tEnd: number): void {
    for (let i = 0; i < this.n; i++) {
      const t = tFront + ((tEnd - tFront) * i) / Math.max(1, this.n - 1);
      this.walls[i].setSteady(t);
      this.Tg[i] = t + 30;
      this.Tb[i] = t - 100;
    }
  }
}
