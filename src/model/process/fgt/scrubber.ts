/**
 * Natte rookgasreiniging (referentie §4.5): verzadigingsquench + polishing scrubber (gepakte kolom) met één gemeenschappelijke
 * wasvloeistof in de sump van de scrubber, en de bufferspui naar de gaskoeltoren.
 *
 * Verzadigingsquench (DTS-0051): de recirculatievloeistof koelt het gas tot (bijna) verzadiging. Model:
 *   rendement e = 1 − exp(−NTU_q·√(Lq/Lq_ref));  T_uit = T_l + (T_in − T_l)·(1 − e)
 *   vocht: n_H2O → n_H2O + e·(n_sat(T_l) − n_H2O)        (ook condensatie als het gas vochtiger is dan verzadigd)
 *   De vloeistoftemperatuur T_l is een toestand; ze zakt naar de adiabatische verzadigingstemperatuur (~60 °C).
 *   Valt de recirculatie weg, dan komt het hete gas (~185 °C) ongekoeld op de FRP-scrubber (max. ~95 °C): noodwater.
 *
 * Polishing scrubber (DTS-0052): tegenstroom gepakte kolom, NTU per component (gasfilm-gecontroleerd):
 *   NTU_j = NTU_ref·f_j·(G/G_ref)^(−a)·(L/L_ref)^b,   y_uit = y* + (y_in − y*)·e^(−NTU_j)
 *   y* = evenwicht boven de vloeistof: voor SO2 sterk pH-afhankelijk (HSO3⁻/SO3²⁻), HCl/HF/HBr ≈ 0.
 *   SO3 zit als H2SO4-nevel (aerosol) in het gas en wordt slecht afgevangen (f klein) – bekend probleem (blauwe pluim).
 *   CO2 wisselt traag uit naar het Henry-evenwicht: bij hoge pH kost CO2 extra NaOH.
 *
 * Vloeistof: massa water, totalen (aqueous.ts), temperatuur. Dosering NaOH (pH), NaHSO3 (redox), onthard water
 * (niveau), spui (geleidbaarheid) → buffertank → gaskoeltoren.
 * Oxidatie van sulfiet door O2 uit het rookgas, begrensd door de O2-overdracht naar de vloeistof (verzadigingsvorm):
 *   r_ox = r_max · S(IV) / (K_s + S(IV))     [mol/s]
 *   Bij weinig sulfiet (polishing scrubber) gedraagt dat zich als eerste orde; bij een hoog belaste SO2-wasser bouwt het
 *   sulfiet zich op (kalibratie: Adisseo/BETE 2013, pH-curve van de SO2-emissie → S(IV) ≈ 1,3 mol/kg, oxidatie < 30 %).
 * Stofeigenschappen van de wasvloeistof (thermo/brine.ts): dichtheid uit schijnbare molaire volumes (niveau = volume/
 *   oppervlak, debietmeting in m³/h), wateractiviteit als NaCl-equivalent (verzadigingsvocht boven de vloeistof).
 * Verdunningswarmte van de 25 %-natronloog (thermo/naoh.ts) gaat naar de vloeistof.
 * Drukval van de pakking: Δp/Z = c·F²·(1 + cL·uL), F = v·√ρ; flooding bij F_fl = F0·(1 − s·uL)
 *   (F0 en s gefit op de GPDC van Strigle/Kister voor 2"-ringen, Fp 25 ft⁻¹, uL 5…40 m/h: ±3 %).
 */
import * as W from '../thermo/water';
import { awNaCl, rhoBrine } from '../thermo/brine';
import { cpNaOH, dilutionHeat } from '../thermo/naoh';
import { CP_WATER_LIQ, H_FG_WATER, I, MW, hFlow } from '../thermo/thermo';
import { DEFAULT_ORP, dissolvedSalts, speciate, zeroLiquor, constants, type Liquor, type OrpCfg, type Speciation } from './aqueous';
import { am3, cloneStream, kgGas, kmol, kmolDry, rhoGas, type FlueStream } from './stream';

export interface ScrubberCfg {
  name: string;
  quench: {
    d: number;
    ntuHeat: number;
    ntuMass: number;
    lRef: number; // kg/s
    dpNom: number;
    qNom: number;
    rhoNom: number;
    emergencyMax: number; // kg/s
    frpMax: number; // °C
  };
  column: {
    d: number;
    packingH: number;
    ntuRef: number;
    gRef: number; // kg/s gas
    lRef: number; // kg/s vloeistof
    gExp: number;
    lExp: number;
    /** NTU-factor per component t.o.v. HCl */
    f: { HCl: number; HF: number; HBr: number; SO2: number; SO3: number; Hg2: number; Hg0: number; PCDD: number };
    cDp: number;
    cL: number;
    fFlood0: number;
    fFloodSlope: number;
    dpDemister: number;
  };
  sump: {
    area: number; // m²
    levelMax: number; // m (overloop)
    levelNom: number; // m
  };
  dosing: {
    naohMax: number; // kg/s oplossing
    naohWt: number;
    bisulfiteMax: number;
    bisulfiteWt: number;
    makeupMax: number;
    makeupT: number;
    blowdownMax: number;
    demisterWash: number;
  };
  /** sulfietoxidatie: maximale snelheid (O2-overdracht) [mol/s] en halfwaardeconcentratie S(IV) [mol/kg] */
  ox: { max: number; ks: number };
  co2Exchange: number; // kg/s (mol/s per mol/kg verschil)
  uaLoss: number; // kW/K
  orp?: OrpCfg;
}

export interface ScrubberInputs {
  /** recirculatie naar de quench en naar de pakking [kg/s] (pompen × kleppen) */
  quenchFlow: number;
  scrubberFlow: number;
  /** dosering [0…1 van max] */
  naoh: number;
  bisulfite: number;
  makeup: number;
  blowdown: number;
  demisterWash: boolean;
  /** noodwater quench [0…1] */
  emergency: number;
  tAmb: number;
}

export interface ScrubberOut {
  tQuenchOut: number;
  tOut: number;
  tLiquor: number;
  pH: number;
  orp: number;
  kappa: number;
  /** niveau [m] en [%] van de overloop */
  level: number;
  levelPct: number;
  /** verdamping (netto, quench + kolom) [kg/s] */
  evaporation: number;
  /** drukval quench en kolom [Pa], flooding [–], gassnelheid kolom [m/s], vloeistofbelasting [m³/m²h], L/G [kg/kg] */
  dpQuench: number;
  dpColumn: number;
  /** drukval van de demister [Pa] (deel van dpColumn) */
  dpDemister: number;
  flooding: number;
  velocity: number;
  liquidLoad: number;
  lg: number;
  /** geabsorbeerd [kmol/s] */
  absorbed: { HCl: number; HF: number; HBr: number; SO2: number; SO3: number };
  /** spui [kg/s], overloop [kg/s], zoutgehalte [kg/kg] */
  blowdown: number;
  overflow: number;
  tds: number;
  spec: Speciation;
  /** verbruik NaOH en NaHSO3 (100 %) [kg/h] */
  naohKgH: number;
  bisulfiteKgH: number;
  /** dichtheid wasvloeistof [kg/m³], wateractiviteit [–], sulfietoxidatie [mol/s], verdunningswarmte NaOH [kW] */
  rho: number;
  aw: number;
  oxidation: number;
  qDilution: number;
}

/** stofeigenschappen van de wasvloeistof bij concentraties [mol/kg water] */
export function liquorProps(c: Liquor, t: number): { rho: number; aw: number; tds: number } {
  // zelfde toewijzing als dissolvedSalts: halogeniden als NaCl, S(IV)+S(VI) als Na2SO4, Na-overmaat als Na2CO3
  const anionEq = c.Cl + c.Br + c.F + 2 * (c.S4 + c.S6);
  const f = anionEq > 0 ? Math.min(c.Na, anionEq) / anionEq : 0;
  const mNaCl = f * (c.Cl + c.Br + c.F), mNa2SO4 = f * (c.S4 + c.S6), mNa2CO3 = Math.max(0, c.Na - anionEq) / 2;
  const gW = { NaCl: mNaCl * 58.443, Na2SO4: mNa2SO4 * 142.04, Na2CO3: mNa2CO3 * 105.99 }; // g/kg water
  const tds = (gW.NaCl + gW.Na2SO4 + gW.Na2CO3) / 1000;
  const k = 1 / (1 + tds); // g/kg water → g/kg oplossing
  const tt = Math.min(80, Math.max(10, t));
  const rho = rhoBrine(tt, { NaCl: gW.NaCl * k, Na2SO4: gW.Na2SO4 * k, Na2CO3: gW.Na2CO3 * k }) * (W.rho(1.01325, Math.min(99, Math.max(1, t))) / W.rho(1.01325, tt));
  // osmotisch NaCl-equivalent: deeltjes/2
  const mEq = (2 * mNaCl + 3 * mNa2SO4 + 3 * mNa2CO3) / 2;
  const x = (mEq * 58.443) / (1000 + mEq * 58.443);
  return { rho: isFinite(rho) ? rho : 1000, aw: awNaCl(Math.min(0.26, x)), tds };
}

export class WetScrubber {
  readonly inputs: ScrubberInputs = { quenchFlow: 0, scrubberFlow: 0, naoh: 0, bisulfite: 0, makeup: 0, blowdown: 0, demisterWash: false, emergency: 0, tAmb: 20 };
  readonly out: ScrubberOut;
  /** water in de sump [kg], totalen [mol], temperatuur [°C] */
  M: number;
  mol: Liquor = zeroLiquor();
  /** aanslag (zouten) op de demister 0…1: groeit in bedrijf (~8 h tot 1), de demisterspoeling wast ze af */
  demisterFoul = 0;
  /** nalopend quenchwater (film, leeglopende leidingen) [kg/s] */
  private lqFilm = 0;
  T = 20;
  private readonly aCol: number;
  private readonly aQ: number;
  private readonly orp: OrpCfg;
  /** wateractiviteit van de vloeistof (bij de start van de stap) */
  private aw = 1;

  constructor(readonly cfg: ScrubberCfg) {
    this.aCol = (Math.PI * cfg.column.d ** 2) / 4;
    this.aQ = (Math.PI * cfg.quench.d ** 2) / 4;
    this.M = cfg.sump.area * cfg.sump.levelNom * liquorProps(zeroLiquor(), 20).rho;
    this.orp = cfg.orp ?? DEFAULT_ORP;
    this.out = {
      tQuenchOut: 20, tOut: 20, tLiquor: 20, pH: 7, orp: 0, kappa: 0, level: cfg.sump.levelNom, levelPct: (100 * cfg.sump.levelNom) / cfg.sump.levelMax, evaporation: 0,
      dpQuench: 0, dpColumn: 0, dpDemister: 0, flooding: 0, velocity: 0, liquidLoad: 0, lg: 0, absorbed: { HCl: 0, HF: 0, HBr: 0, SO2: 0, SO3: 0 },
      blowdown: 0, overflow: 0, tds: 0, spec: speciate(zeroLiquor(), 20, this.orp), naohKgH: 0, bisulfiteKgH: 0,
      rho: 1000, aw: 1, oxidation: 0, qDilution: 0,
    };
  }

  /** concentraties [mol/kg] */
  get conc(): Liquor {
    const m = Math.max(1, this.M);
    const l = this.mol;
    return { Na: l.Na / m, Cl: l.Cl / m, Br: l.Br / m, F: l.F / m, S4: l.S4 / m, S6: l.S6 / m, C: l.C / m };
  }

  /** begintoestand: niveau, temperatuur en een uitgangsvloeistof (concentraties mol/kg) */
  init(t: number, conc: Partial<Liquor> = {}, level = this.cfg.sump.levelNom): void {
    this.T = t;
    const c = { ...zeroLiquor(), ...conc };
    const lp = liquorProps(c, t);
    this.M = (this.cfg.sump.area * level * lp.rho) / (1 + lp.tds);
    this.mol = { Na: c.Na * this.M, Cl: c.Cl * this.M, Br: c.Br * this.M, F: c.F * this.M, S4: c.S4 * this.M, S6: c.S6 * this.M, C: c.C * this.M };
    this.out.level = level;
    this.out.levelPct = (100 * level) / this.cfg.sump.levelMax;
    this.out.rho = lp.rho;
    this.out.aw = lp.aw;
  }

  /** vloeistofvolume [m³] bij watermassa M */
  private volume(c: Liquor, M = this.M): number {
    const lp = liquorProps(c, this.T);
    return (M * (1 + lp.tds)) / lp.rho;
  }

  private nSat(g: FlueStream, t: number): number {
    const ps = this.aw * W.ps(Math.min(99, Math.max(1, t)));
    const p = Math.max(ps * 1.05, g.p);
    return (kmolDry(g) * ps) / (p - ps);
  }

  step(dt: number, gin: FlueStream): FlueStream {
    const c = this.cfg;
    const i = this.inputs;
    const g = cloneStream(gin);
    const conc = this.conc;
    this.aw = liquorProps(conc, this.T).aw;
    const sp = speciate(conc, this.T, this.orp);
    const k = constants(this.T);
    const abs = { HCl: 0, HF: 0, HBr: 0, SO2: 0, SO3: 0 };
    const hIn = hFlow(gin.n, gin.t);
    const h2oIn = gin.n[I.H2O];
    // ── verzadigingsquench ───────────────────────────────────────────────────────────────────────────────────────
    const emW = c.quench.emergencyMax * Math.min(1, Math.max(0, i.emergency));
    // natte wanden en de leeglopende sproeileidingen houden de quench nog even nat als de recirculatie wegvalt (~15 s)
    const Lq = Math.max(0, i.quenchFlow + emW, this.lqFilm);
    this.lqFilm = Lq * Math.exp(-dt / 15);
    const rq = Math.sqrt(Lq / c.quench.lRef);
    const eh = 1 - Math.exp(-c.quench.ntuHeat * rq);
    g.t = this.T + (gin.t - this.T) * (1 - eh);
    if (Lq > 0) g.n[I.H2O] += eh * (this.nSat(g, this.T) - g.n[I.H2O]);
    const ntuQ = c.quench.ntuMass * rq;
    const yStar = (sp.pSO2 / Math.max(0.5, g.p)) * kmol(g); // kmol/s-equivalent bij evenwicht
    const absorb = (cur: number, f: number, star = 0): number => (cur - star) * (1 - Math.exp(-ntuQ * f));
    /** NH3: als NH4⁺ gebonden zolang de pH onder ± 8,5 blijft; daarboven komt vrije NH3 terug vrij */
    const fNH3 = sp.pH < 8.5 ? 1 : 0.3;
    if (Lq > 0) {
      let d = absorb(g.n[I.HCl], 1); g.n[I.HCl] -= d; abs.HCl += d;
      d = absorb(g.n[I.HF], 1); g.n[I.HF] -= d; abs.HF += d;
      d = absorb(g.tr.HBr, 1); g.tr.HBr -= d; abs.HBr += d;
      d = absorb(g.n[I.SO2], 0.5, yStar); g.n[I.SO2] -= d; abs.SO2 += d;
      d = absorb(g.tr.SO3, 0.05); g.tr.SO3 -= d; abs.SO3 += d;
      g.tr.Hg2 *= Math.exp(-ntuQ * 0.5);
      g.tr.NH3 -= absorb(g.tr.NH3, fNH3);
      g.tr.NO2 -= absorb(g.tr.NO2, 0.05);
    }
    const tQ = g.t;
    // stof: de quench vangt het grootste deel van het reststof (zeer klein na het doekenfilter)
    for (const s of Object.keys(g.s) as (keyof FlueStream['s'])[]) g.s[s] *= Lq > 0 ? 0.3 : 1;
    // ── gepakte kolom ────────────────────────────────────────────────────────────────────────────────────────────
    const Ls = Math.max(0, i.scrubberFlow);
    const G = kgGas(g);
    const colOn = Ls > 0.01 * c.column.lRef;
    const ntu = colOn ? c.column.ntuRef * Math.pow(Math.max(0.05, G / c.column.gRef), -c.column.gExp) * Math.pow(Ls / c.column.lRef, c.column.lExp) : 0;
    const f = c.column.f;
    const yS2 = (sp.pSO2 / Math.max(0.5, g.p)) * kmol(g);
    const strip = (cur: number, fj: number, star = 0): number => (cur - star) * (1 - Math.exp(-ntu * fj));
    if (colOn) {
      let d = strip(g.n[I.HCl], f.HCl); g.n[I.HCl] -= d; abs.HCl += d;
      d = strip(g.n[I.HF], f.HF); g.n[I.HF] -= d; abs.HF += d;
      d = strip(g.tr.HBr, f.HBr); g.tr.HBr -= d; abs.HBr += d;
      d = strip(g.n[I.SO2], f.SO2, yS2); g.n[I.SO2] -= d; abs.SO2 += d;
      d = strip(g.tr.SO3, f.SO3); g.tr.SO3 -= d; abs.SO3 += d;
      g.tr.Hg2 *= Math.exp(-ntu * f.Hg2);
      g.tr.Hg0 *= Math.exp(-ntu * f.Hg0);
      g.tr.PCDD *= Math.exp(-ntu * f.PCDD);
      // ammoniak (slip van een DeNOx) lost goed op in een neutrale tot zure wasvloeistof; NO2 matig, NO niet
      g.tr.NH3 *= Math.exp(-ntu * fNH3);
      g.tr.NO2 *= Math.exp(-ntu * 0.1);
      for (const s of Object.keys(g.s) as (keyof FlueStream['s'])[]) g.s[s] *= 0.5;
      // warmte en vocht: nog eens naar de vloeistoftemperatuur
      const e2 = 1 - Math.exp(-1.5 * ntu);
      g.t = this.T + (g.t - this.T) * (1 - e2);
      g.n[I.H2O] += e2 * (this.nSat(g, this.T) - g.n[I.H2O]);
    }
    // CO2-uitwisseling (traag, naar het Henry-evenwicht)
    const pCO2 = (g.n[I.CO2] / Math.max(1e-9, kmol(g))) * g.p;
    const co2Flux = c.co2Exchange * (k.HCO2 * pCO2 - sp.co2aq); // mol/s (positief = absorptie)
    g.n[I.CO2] = Math.max(0, g.n[I.CO2] - co2Flux / 1000);
    // ── vloeistof ────────────────────────────────────────────────────────────────────────────────────────────────
    const nEv = g.n[I.H2O] - h2oIn; // kmol/s netto verdampt
    const ev = nEv * MW.H2O; // kg/s
    const d = c.dosing;
    const naoh = d.naohMax * Math.min(1, Math.max(0, i.naoh));
    const bis = d.bisulfiteMax * Math.min(1, Math.max(0, i.bisulfite));
    const mk = d.makeupMax * Math.min(1, Math.max(0, i.makeup));
    const dw = i.demisterWash ? d.demisterWash : 0;
    const bdWant = d.blowdownMax * Math.min(1, Math.max(0, i.blowdown));
    const bd = this.M > 1000 ? bdWant : 0;
    const waterIn = mk + naoh * (1 - d.naohWt) + bis * (1 - d.bisulfiteWt) + emW + dw;
    // ionen (mol)
    const naohMol = (naoh * d.naohWt * 1000) / 40.0;
    const bisMol = (bis * d.bisulfiteWt * 1000) / 104.06;
    const cc = this.conc;
    const take = (x: number): number => x * bd * dt;
    const l = this.mol;
    l.Na += (naohMol + bisMol) * dt - take(cc.Na);
    l.Cl += abs.HCl * 1000 * dt - take(cc.Cl);
    l.F += abs.HF * 1000 * dt - take(cc.F);
    l.Br += abs.HBr * 1000 * dt - take(cc.Br);
    const s4c = l.S4 / Math.max(1, this.M);
    const oxRate = (c.ox.max * s4c) / (c.ox.ks + s4c); // mol/s
    const ox = Math.min(l.S4, oxRate * dt);
    l.S4 += (abs.SO2 * 1000 + bisMol) * dt - take(cc.S4) - ox;
    l.S6 += abs.SO3 * 1000 * dt - take(cc.S6) + ox;
    l.C += co2Flux * dt - take(cc.C);
    for (const key of Object.keys(l) as (keyof Liquor)[]) if (l[key] < 0) l[key] = 0;
    this.M += (waterIn - ev - bd) * dt;
    // overloop (op volume)
    let overflow = 0;
    const cNow = this.conc;
    const mMax = (this.M * c.sump.area * c.sump.levelMax) / Math.max(1e-6, this.volume(cNow));
    if (this.M > mMax) {
      overflow = (this.M - mMax) / dt;
      const f2 = 1 - mMax / this.M;
      for (const key of Object.keys(l) as (keyof Liquor)[]) l[key] *= 1 - f2;
      this.M = mMax;
    }
    this.M = Math.max(10, this.M);
    // energie: Mcp·dT/dt = (H_gas,in − H_gas,uit) − verdamping + koude toevoer − verlies
    const hOut = hFlow(g.n, g.t);
    const qGas = hIn - hOut; // kW (voelbaar, damp vanaf 25 °C)
    const qEv = nEv * H_FG_WATER - ev * CP_WATER_LIQ * (this.T - 25);
    // toevoer: water en NaHSO3-oplossing met cp water, natronloog met cp(w); verdunningswarmte van de loog naar de sump
    const qFeed = ((waterIn - naoh * (1 - d.naohWt) + bis * d.bisulfiteWt) * CP_WATER_LIQ + naoh * cpNaOH(d.naohWt, d.makeupT)) * (d.makeupT - this.T);
    const qDil = naoh * d.naohWt * dilutionHeat(d.naohWt, 0.005); // kW
    const qLoss = c.uaLoss * (this.T - i.tAmb);
    this.T += ((qGas - qEv + qFeed + qDil - qLoss) / (this.M * CP_WATER_LIQ)) * dt;
    // ── drukval, flooding ────────────────────────────────────────────────────────────────────────────────────────
    const rho = rhoGas(g);
    const q = am3(g);
    const v = q / this.aCol;
    const F = v * Math.sqrt(rho);
    const uL = (Ls / 1000 / this.aCol) * 3600;
    if (i.demisterWash) this.demisterFoul = Math.max(0, this.demisterFoul - dt / 60);
    else if (colOn) this.demisterFoul = Math.min(1, this.demisterFoul + dt / 28800);
    const dpDem = c.column.dpDemister * (v / 1.8) ** 2 * (1 + 2 * this.demisterFoul);
    const dpCol = c.column.packingH * c.column.cDp * F * F * (1 + c.column.cL * uL) + dpDem;
    const fFl = c.column.fFlood0 * Math.max(0.2, 1 - c.column.fFloodSlope * uL);
    const qQ = am3(gin);
    const dpQ = (c.quench.dpNom * rhoGas(gin) * qQ * qQ) / (c.quench.rhoNom * c.quench.qNom * c.quench.qNom);
    g.p = Math.max(0.5, gin.p - (dpQ + dpCol) / 1e5);
    // ── uitgangen ────────────────────────────────────────────────────────────────────────────────────────────────
    const sp2 = speciate(this.conc, this.T, this.orp);
    const lp2 = liquorProps(this.conc, this.T);
    const level = (this.M * (1 + lp2.tds)) / lp2.rho / c.sump.area;
    Object.assign(this.out, {
      tQuenchOut: tQ, tOut: g.t, tLiquor: this.T, pH: sp2.pH, orp: sp2.orp, kappa: sp2.kappa, level, levelPct: (100 * level) / c.sump.levelMax,
      evaporation: ev, dpQuench: dpQ, dpColumn: dpCol, dpDemister: dpDem, flooding: F / fFl, velocity: v, liquidLoad: uL, lg: G > 0 ? Ls / G : 0,
      absorbed: abs, blowdown: bd, overflow, tds: dissolvedSalts(this.conc).salt, spec: sp2, naohKgH: naoh * d.naohWt * 3600, bisulfiteKgH: bis * d.bisulfiteWt * 3600,
      rho: lp2.rho, aw: lp2.aw, oxidation: ox / dt, qDilution: qDil,
    });
    return g;
  }
}

/**
 * Buffertank tussen de scrubberspui en de gaskoeltoren (referentie: spui gaat terug naar de GCT, aangevuld met
 * industriewater om het debiet constant te houden). Volledig gemengd.
 */
export interface BufferCfg {
  volume: number; // m³
  makeupMax: number; // kg/s industriewater
  recycleMax: number; // kg/s naar de GCT
}
export class BufferTank {
  M: number;
  mol: Liquor = zeroLiquor();
  readonly inputs = { makeup: 0, recycle: 0 };
  readonly out = { level: 0, recycle: 0, salts: 0, hcl: 0, tds: 0 };
  constructor(readonly cfg: BufferCfg) {
    this.M = cfg.volume * 500;
  }
  get conc(): Liquor {
    const m = Math.max(1, this.M);
    const l = this.mol;
    return { Na: l.Na / m, Cl: l.Cl / m, Br: l.Br / m, F: l.F / m, S4: l.S4 / m, S6: l.S6 / m, C: l.C / m };
  }
  /** inflow: spui [kg/s] met concentraties [mol/kg] */
  step(dt: number, inflow: number, inConc: Liquor): void {
    const c = this.cfg;
    const mk = c.makeupMax * Math.min(1, Math.max(0, this.inputs.makeup));
    const want = c.recycleMax * Math.min(1, Math.max(0, this.inputs.recycle));
    const rec = this.M > 100 ? want : 0;
    const cc = this.conc;
    for (const k of Object.keys(this.mol) as (keyof Liquor)[]) this.mol[k] = Math.max(0, this.mol[k] + (inflow * inConc[k] - rec * cc[k]) * dt);
    this.M = Math.min(c.volume * 1000, Math.max(0, this.M + (inflow + mk - rec) * dt));
    const ds = dissolvedSalts(this.conc);
    Object.assign(this.out, { level: (100 * this.M) / (c.volume * 1000), recycle: rec, salts: rec * ds.salt, hcl: (rec * ds.hcl) / 1000, tds: ds.salt });
  }
}
