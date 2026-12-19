/**
 * Droge reactor (referentie §4.2, Dry_Reactor_Sizing): venturireactor met binnen- en buitenkolom. Het rookgas uit de
 * gaskoeltoren mengt met pneumatisch ingeblazen kalkhydraat, (gemalen) natriumbicarbonaat en actieve kool; transportlucht is
 * elektrisch voorverwarmd tot ≥ 90 °C (anders kleeft het reagens).
 *
 *  - verblijftijd τ = V/Q (binnenkolom + ringruimte), ontwerpeis ≥ 2 s nominaal
 *  - reactie in vlucht (sorbent.react, mode 'flight') – het grootste deel van de omzetting gebeurt later op de koek
 *  - bicarbonaat activeert (Arrhenius) in de reactor: bij te lage temperatuur blijft het ruw en werkt het slecht
 *  - onzuiverheden van de reagentia (inert) gaan als 'ash' mee
 *  - drukval venturi: Δp = Δp_nom·ρQ²/(ρQ²)_nom; warmteverlies via de geïsoleerde mantel
 */
import { NS, airVec, cpFlow, hFlow } from '../thermo/thermo';
import { DEFAULT_SORBENT, adsorb, react, stoichRatio, type ReactResult, type SorbentCfg } from './sorbent';
import { SOLIDS, am3, cloneStream, rhoGas, solveGasT, solidsTotal, zeroSolids, type FlueStream, type Solids } from './stream';

export interface DryReactorCfg {
  name: string;
  /** versnelling van de reactie in vlucht t.o.v. de koekkinetiek (fijne, gedispergeerde deeltjes, turbulente venturi,
   *  gerecirculeerd residu met restvocht): geeft ~30–50 % HCl-afscheiding in de reactor, zoals gebruikelijk bij een
   *  semidroge/droge reactor met recirculatie. 1 = zelfde kinetiek als op de koek. */
  flightScale?: number;
  /** binnenkolom Ø en hoogte, buitenkolom Ø en hoogte, venturihals Ø [m] */
  dInner: number;
  hInner: number;
  dOuter: number;
  hOuter: number;
  dNeck: number;
  dpNom: number;
  qNom: number;
  rhoNom: number;
  /** mantel: oppervlak [m²] en U naar buiten [W/m²K] */
  shellArea: number;
  uShell: number;
  /** zuiverheid reagentia [–] */
  purityLime: number;
  purityBicarb: number;
  /** transportluchttemperatuur na de elektrische verwarmer [°C] */
  tTransport: number;
  sorbent?: SorbentCfg;
}

export interface DryReactorInputs {
  /** kalkhydraat en bicarbonaat (product, incl. onzuiverheid) [kg/s] */
  lime: number;
  bicarb: number;
  /** actieve kool [kg/s] (referentie: ~5 kg/h, constant, eigen ejector) */
  carbon: number;
  /** transportlucht [kg/s] per reagenslijn */
  airLime: number;
  airBicarb: number;
  /** gerecirculeerd residu uit T-10001 via F-10001 [kg/s per stof] en zijn transportlucht [kg/s] */
  recirc: Solids;
  airRecirc: number;
  /** verwarmer transportlucht aan (anders omgevingstemperatuur) */
  heater: boolean;
  tAmb: number;
}

export interface DryReactorOut {
  tOut: number;
  residence: number;
  vNeck: number;
  vInner: number;
  dp: number;
  sr: { lime: number; soda: number };
  /** gerecirculeerd residu [kg/s] */
  recirc: number;
  react: ReactResult;
}

export class DryReactor {
  readonly inputs: DryReactorInputs = { lime: 0, bicarb: 0, carbon: 0, airLime: 0, airBicarb: 0, recirc: zeroSolids(), airRecirc: 0, heater: true, tAmb: 20 };
  readonly out: DryReactorOut;
  readonly volume: number;
  private readonly aInner: number;
  private readonly aNeck: number;
  private readonly sorbent: SorbentCfg;

  constructor(readonly cfg: DryReactorCfg) {
    this.aInner = (Math.PI * cfg.dInner ** 2) / 4;
    const aOuter = (Math.PI * cfg.dOuter ** 2) / 4 - this.aInner;
    this.aNeck = (Math.PI * cfg.dNeck ** 2) / 4;
    this.volume = this.aInner * cfg.hInner + aOuter * cfg.hOuter;
    this.sorbent = cfg.sorbent ?? DEFAULT_SORBENT;
    this.out = { recirc: 0, tOut: 20, residence: 0, vNeck: 0, vInner: 0, dp: 0, sr: { lime: 0, soda: 0 }, react: { removed: { HCl: 0, HF: 0, HBr: 0, SO2: 0, SO3: 0 }, eqLime: 0, eqSoda: 0, decomposed: 0 } };
  }

  step(_dt: number, gin: FlueStream): FlueStream {
    const c = this.cfg;
    const i = this.inputs;
    const g = cloneStream(gin);
    this.out.sr = stoichRatio(gin, Math.max(0, i.lime), Math.max(0, i.bicarb), c.purityLime, c.purityBicarb);
    // transportlucht
    const airKg = Math.max(0, i.airLime) + Math.max(0, i.airBicarb) + Math.max(0, i.airRecirc);
    if (airKg > 0) {
      const air = airVec(airKg / 28.96, 8);
      const tA = i.heater ? c.tTransport : i.tAmb;
      const h = hFlow(g.n, g.t) + hFlow(air, tA);
      for (let k = 0; k < NS; k++) g.n[k] += air[k];
      g.t = solveGasT(g.n, h, g.t);
    }
    // reagentia
    const lime = Math.max(0, i.lime), bic = Math.max(0, i.bicarb);
    g.s.CaOH2 += lime * c.purityLime;
    g.s.NaHCO3 += bic * c.purityBicarb;
    g.s.ash += lime * (1 - c.purityLime) + bic * (1 - c.purityBicarb);
    g.s.AC += Math.max(0, i.carbon);
    // recirculatie: residu (≈ 120 °C) mengt mee; onverbruikte kalk/soda reageert opnieuw in vlucht en op de koek
    const rec = solidsTotal(i.recirc);
    if (rec > 0) {
      for (const s of SOLIDS) g.s[s] += Math.max(0, i.recirc[s]);
      g.t -= (rec * 0.9 * Math.max(0, g.t - 120)) / Math.max(1e-6, cpFlow(g.n, g.t)); // kW
    }
    this.out.recirc = rec;
    // mantelverlies
    const q0 = am3(g);
    const tau = q0 > 0 ? this.volume / q0 : 0;
    if (q0 > 0) {
      const loss = (c.uShell / 1000) * c.shellArea * (g.t - i.tAmb);
      g.t -= loss / Math.max(1e-6, cpFlow(g.n, g.t));
    }
    this.out.react = react(g, g.s, 'flight', tau * (c.flightScale ?? 1), 1, this.sorbent);
    adsorb(g, g.s, 'flight', tau, this.sorbent);
    const q = am3(g);
    const rho = rhoGas(g);
    const dp = (c.dpNom * rho * q * q) / (c.rhoNom * c.qNom * c.qNom);
    g.p = Math.max(0.5, g.p - dp / 1e5);
    Object.assign(this.out, { tOut: g.t, residence: tau, vNeck: q / this.aNeck, vInner: q / this.aInner, dp });
    return g;
  }
}
