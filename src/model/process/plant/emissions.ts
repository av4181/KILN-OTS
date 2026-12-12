/**
 * Gasanalyse aan de kiln-uitlaat en aan de SCC-uitlaat, NOx-model, ladingen van de RAM en een inschatting van de
 * samenstelling van de bodemas aan de uitgang van de kiln.
 *
 * Gassamenstelling: rechtstreeks uit de gasvectoren van het model (O2, N2, CO2, H2O, SO2, HCl, HF, CO, H2, CH4).
 * Rapportering zoals een extractieve FTIR/CEMS: H2O nat [vol-%], O2/CO2/N2 droog [vol-%], de rest droog [mg/Nm³]
 * bij werkelijke O2 (de display toont ook de omrekening naar 11 % O2, IED bijlage VI).
 *
 * NOx (NO en NO2 zitten niet in de gasvector – minor species, geen invloed op de energiebalans):
 *   brandstof-NO  = CR · N_brandstof, met conversiegraad CR = CR_max · x_O2 / (x_O2 + 0,03)  (lager bij weinig O2; bij
 *                   afvalverbranding typisch 15–35 % van de brandstofstikstof, CR_max = 0,25)
 *   thermische NO = emissiefactor van de steunbranders (LFO-vlam ± 1800 °C): 2,5 g NO2 per kg olie
 *   SCC           = NO uit de kiln (5 % gereduceerd door CO/radicalen) + brandstof-NO van de SCC-lans en -brander + thermisch
 *   NO2/NOx       = 5 % (molair) – bij > 900 °C ligt het evenwicht sterk aan de NO-kant
 *
 * Bodemas: de minerale as komt binnen per brandstof (RAM-ladingen, druppels van lansen); de kiln is voor de as een
 * goed gemengde voorraad, dus de as die eruit valt heeft de samenstelling van die voorraad. Per afvaltype een typische
 * oxidesamenstelling (OTS-aanname, literatuur bodemas van draaitrommelovens). TOC/LOI uit de onverbrande char en
 * vluchtige stof van het model; IED art. 50 lid 1: TOC < 3 % of LOI < 5 %.
 */
import { I, MW, total, type Vec } from '../thermo/thermo';
import type { ResolvedFuel } from '../thermo/fuel';

export interface GasAnalysis {
  /** vol-% droog */
  O2: number;
  CO2: number;
  N2: number;
  /** vol-% nat */
  H2O: number;
  /** mg/Nm³ droog bij werkelijke O2 */
  CO: number;
  NO: number;
  NO2: number;
  SO2: number;
  HCl: number;
  HF: number;
  /** NOx uitgedrukt als NO2 [mg/Nm³ droog] */
  NOx: number;
  /** droog rookgasdebiet [Nm³/h] */
  dryNm3h: number;
}

export const EMPTY_ANALYSIS: GasAnalysis = { O2: 20.9, CO2: 0.04, N2: 79, H2O: 1, CO: 0, NO: 0, NO2: 0, SO2: 0, HCl: 0, HF: 0, NOx: 0, dryNm3h: 0 };

const NM3 = 22.414; // Nm³/kmol
const MG = (x: number, mw: number): number => (x * mw * 1e6) / NM3; // molfractie → mg/Nm³

/** analyse van een gasstroom n [kmol/s] met extra NO [kmol/s] */
export function analyse(n: Vec, noKmol: number, no2Frac = 0.05): GasAnalysis {
  const t = total(n);
  if (t <= 1e-12) return { ...EMPTY_ANALYSIS };
  const h2o = Math.max(0, n[I.H2O]);
  const dry = Math.max(1e-12, t - h2o);
  const x = (s: number): number => Math.max(0, s) / dry;
  const no = (noKmol * (1 - no2Frac)) / dry;
  const no2 = (noKmol * no2Frac) / dry;
  const O2 = 100 * x(n[I.O2]);
  const CO2 = 100 * x(n[I.CO2]);
  return {
    O2,
    CO2,
    N2: Math.max(0, 100 - O2 - CO2 - 100 * (x(n[I.CO]) + x(n[I.SO2]) + x(n[I.HCl]) + x(n[I.HF]) + x(n[I.H2]) + x(n[I.CH4]))),
    H2O: (100 * h2o) / t,
    CO: MG(x(n[I.CO]), MW.CO),
    NO: MG(no, 30.006),
    NO2: MG(no2, 46.006),
    SO2: MG(x(n[I.SO2]), MW.SO2),
    HCl: MG(x(n[I.HCl]), MW.HCl),
    HF: MG(x(n[I.HF]), MW.HF),
    NOx: MG(no + no2, 46.006),
    dryNm3h: dry * NM3 * 3600,
  };
}

/** omrekening naar een referentie-O2 (droog) */
export function toRefO2(v: number, o2Dry: number, ref = 11): number {
  return v * ((20.9 - ref) / Math.max(0.5, 20.9 - o2Dry));
}

// ── bodemas ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export const ASH_COMPONENTS = ['SiO2', 'CaO', 'Al2O3', 'Fe2O3', 'Na2O', 'K2O', 'MgO', 'P2O5', 'TiO2', 'SO3', 'Cl', 'Zn', 'Cu', 'Pb'] as const;
export type AshComponent = (typeof ASH_COMPONENTS)[number];
type Profile = Record<AshComponent, number>;
const P = (v: number[]): Profile => Object.fromEntries(ASH_COMPONENTS.map((k, i) => [k, v[i] ?? 0])) as Profile;
/** typische samenstelling van de minerale as per afvaltype [massa-%] (OTS-aannames) */
export const ASH_PROFILES: Record<string, Profile> = {
  //        SiO2 CaO Al2O3 Fe2O3 Na2O K2O MgO P2O5 TiO2 SO3 Cl  Zn   Cu   Pb
  SW1: P([38, 18, 10, 12, 5, 1.5, 3, 1.5, 1.2, 3, 2, 0.8, 0.4, 0.15]), // gemengd gevaarlijk afval
  SW2: P([25, 45, 18, 2, 1, 0.5, 3, 0.5, 3, 1.5, 0.3, 0.1, 0.05, 0.01]), // papier: CaCO3-vulstof, kaolien, TiO2
  SW3: P([65, 6, 13, 5, 1.5, 2.5, 1.5, 0.2, 0.7, 0.5, 0.1, 0.05, 0.03, 0.03]), // grond
  PKG: P([8, 5, 3, 70, 1, 0.3, 1, 0.2, 4, 1, 2, 3, 0.2, 0.3]), // vaten: staal, verf (TiO2), gegalvaniseerd (Zn)
  MED: P([45, 9, 6, 10, 10, 1, 2, 1, 3, 2, 4, 1, 0.3, 0.1]), // medisch: glas, naalden, pigmenten, PVC
  SLU: P([30, 20, 12, 15, 1.5, 1.5, 3, 8, 1, 4, 0.5, 0.6, 0.3, 0.05]), // slib
  LIQ: P([5, 5, 2, 5, 40, 5, 1, 2, 0.5, 20, 15, 1, 0.2, 0.1]), // vloeistoffen: natriumzouten
};
const profileFor = (id: string, phase: string): Profile => ASH_PROFILES[id.replace(/~drip$/, '')] ?? (phase === 'liquid' ? ASH_PROFILES.LIQ : ASH_PROFILES.SW1);

export interface AshAnalysis {
  /** bodemas aan de kiln-uitlaat [kg/h] (minerale as + onverbrand) en temperatuur [°C] */
  kgh: number;
  T: number;
  /** onverbrande koolstof (char) en vluchtige stof als TOC [massa-%], gloeiverlies [massa-%] */
  TOC: number;
  LOI: number;
  /** fractie gesmolten (slak) [%] */
  slag: number;
  /** oxiden [massa-% van de droge bodemas]; Zn/Cu/Pb in mg/kg */
  comp: Record<AshComponent, number>;
  /** aandeel per afvaltype in de as [%] */
  sources: Record<string, number>;
}

export class Emissions {
  kiln: GasAnalysis = { ...EMPTY_ANALYSIS };
  scc: GasAnalysis = { ...EMPTY_ANALYSIS };
  noKiln = 0; // kmol/s
  noScc = 0;
  /** asvoorraad in de kiln per brandstof [kg] */
  readonly ashInv = new Map<string, { kg: number; phase: string }>();
  ash: AshAnalysis = { kgh: 0, T: 20, TOC: 0, LOI: 0, slag: 0, comp: P([]), sources: {} };
  /** RAM-ladingen */
  lastChargeKg = 0;
  lastChargeFuel = '';
  lastChargeT = -1;
  charges = 0;
  /** lading die nu binnenkomt [kg] (loopt op tijdens de duwslag) */
  chargeKg = 0;
  /** instantane voeding [kg/h] (piek tijdens de duwslag) */
  feedKgh = 0;
  private chargeOpen = false;
  private chargeMix = new Map<string, number>();

  static readonly CR_MAX = 0.25;
  static readonly LFO_NOX = 2.5e-3; // kg NO2 per kg olie (thermische NOx van de steunbrander)

  /** as die de kiln binnenkomt (RAM, druppels) */
  addAsh(f: ResolvedFuel, kg: number, id = f.spec.id): void {
    const a = kg * f.w.ash;
    if (a <= 0) return;
    const e = this.ashInv.get(id) ?? { kg: 0, phase: f.spec.phase };
    e.kg += a;
    this.ashInv.set(id, e);
  }

  /** RAM-lading registreren: aaneengesloten ticks met levering = één lading */
  feedTick(dt: number, delivered: Map<string, number> | Iterable<[string, number]>, tNow: number): void {
    let kg = 0;
    for (const [id, m] of delivered) {
      if (m <= 0) continue;
      kg += m;
      this.chargeMix.set(id, (this.chargeMix.get(id) ?? 0) + m);
    }
    this.feedKgh = (kg / dt) * 3600;
    if (kg > 0) {
      if (!this.chargeOpen) { this.chargeOpen = true; this.chargeKg = 0; }
      this.chargeKg += kg;
    } else if (this.chargeOpen) {
      this.chargeOpen = false;
      this.lastChargeKg = this.chargeKg;
      this.lastChargeT = tNow;
      this.charges++;
      let best = '', bm = 0;
      for (const [id, m] of this.chargeMix) if (m > bm) { bm = m; best = id; }
      this.lastChargeFuel = best;
      this.chargeMix.clear();
    }
  }

  /**
   * @param kilnGas  gas aan de kiln-uitlaat [kmol/s]   @param sccGas gas aan de SCC-uitlaat
   * @param nKiln    brandstof-N naar de kiln (bed + front) [kmol/s]   @param nScc idem SCC
   * @param lfoKiln / lfoScc olie naar de steunbranders [kg/s]
   * @param ash      as die de kiln verlaat (model) + voorraad in de kiln [kg]
   */
  update(dt: number, i: {
    kilnGas: Vec; sccGas: Vec; nKiln: number; nScc: number; lfoKiln: number; lfoScc: number;
    ash: { ash: number; char: number; org: number; slag: number; T: number }; ashInventory: number;
  }): void {
    const xO2 = (n: Vec): number => { const t = total(n); return t > 0 ? Math.max(0, n[I.O2]) / t : 0; };
    const cr = (n: Vec): number => Emissions.CR_MAX * (xO2(n) / (xO2(n) + 0.03));
    const thermal = (kgs: number): number => (kgs * Emissions.LFO_NOX) / 46.006;
    this.noKiln = cr(i.kilnGas) * i.nKiln + thermal(i.lfoKiln);
    this.noScc = 0.95 * this.noKiln + cr(i.sccGas) * i.nScc + thermal(i.lfoScc);
    this.kiln = analyse(i.kilnGas, this.noKiln, 0.03);
    this.scc = analyse(i.sccGas, this.noScc, 0.05);

    // ── bodemas ──
    const inv = [...this.ashInv.values()].reduce((a, e) => a + e.kg, 0);
    const outKg = i.ash.ash * dt;
    const frac = inv > 1e-6 ? Math.min(1, outKg / Math.max(inv, i.ashInventory, 1e-6)) : 0;
    const comp = P([]);
    const sources: Record<string, number> = {};
    if (inv > 1e-6) {
      for (const [id, e] of this.ashInv) {
        const w = e.kg / inv;
        sources[id.replace(/~drip$/, '')] = (sources[id.replace(/~drip$/, '')] ?? 0) + 100 * w;
        const pr = profileFor(id, e.phase);
        const sum = ASH_COMPONENTS.reduce((a, k) => a + pr[k], 0);
        for (const k of ASH_COMPONENTS) comp[k] += (w * pr[k] * 100) / sum;
      }
      for (const e of this.ashInv.values()) e.kg *= 1 - frac;
    }
    const mineral = i.ash.ash, unb = i.ash.char + i.ash.org;
    const totKgs = mineral + unb;
    const TOC = totKgs > 1e-9 ? (100 * (i.ash.char + 0.6 * i.ash.org)) / totKgs : 0;
    const LOI = totKgs > 1e-9 ? (100 * unb) / totKgs : 0;
    const scale = 1 - LOI / 100;
    for (const k of ASH_COMPONENTS) comp[k] *= scale;
    for (const k of ['Zn', 'Cu', 'Pb'] as const) comp[k] *= 1e4; // massa-% → mg/kg
    // traag middelen (de as komt in brokken uit de kiln, de analyse is een gemiddelde)
    const a = Math.min(1, dt / 120);
    const prev = this.ash;
    const lerp = (o: number, n: number): number => o + a * (n - o);
    this.ash = {
      kgh: lerp(prev.kgh, totKgs * 3600),
      T: lerp(prev.T, i.ash.T),
      TOC: lerp(prev.TOC, TOC),
      LOI: lerp(prev.LOI, LOI),
      slag: lerp(prev.slag, mineral > 1e-9 ? (100 * i.ash.slag) / mineral : 0),
      comp: Object.fromEntries(ASH_COMPONENTS.map((k) => [k, lerp(prev.comp[k], comp[k])])) as Record<AshComponent, number>,
      sources: inv > 1e-6 ? sources : prev.sources,
    };
  }
}
