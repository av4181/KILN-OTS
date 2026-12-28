/**
 * Doekenfilter (referentie §4.3): N compartimenten in parallel, elk met kleppen aan in- en uitlaat, rijen zakken met een
 * pulse-jet-reiniging (één magneetventiel per rij, ≤ 14 zakken). PTFE-zakken met PTFE-membraan.
 *
 * Fysica
 *  - Filterweerstand per rij (Darcy, laminair):  ΔP = μ/μref · (K1 + K2·w) · v      v = filtratiesnelheid [m/s],
 *    w = koekbelasting [kg/m²], K1 = restweerstand van het doek (stijgt met verstopping), K2 = specifieke koekweerstand.
 *    Alle rijen van alle compartimenten in dienst staan parallel: één ΔP, de flow verdeelt zich naar de weerstand
 *    (een pas gereinigde rij krijgt meer gas). Plus een vaste drukval van in- en uitlaatkanalen.
 *  - Koek: het stof (vliegas + reactieproducten + sorbens) zet af naar rato van de flow; een puls verwijdert een
 *    fractie van de koek van één rij → trechter van dat compartiment.
 *  - Reactie op de koek (sorbent.react, mode 'cake'): het meeste kalk/bicarbonaat reageert hier. Na een puls is er
 *    tijdelijk minder sorbens → kleine emissiepiek, typisch voor een echt filter.
 *  - Stofdoorslag: P0·(1 + piek·e^(−t/τ)) na een puls, + lek (gescheurde zak = bypass zonder filtratie).
 *  - Hg2+ en dioxines: deels gebonden aan stof (gaat met de stofafscheiding mee), deels adsorptie op de koek.
 *  - Warmte: mantel per compartiment met warmtecapaciteit; buiten dienst koelt het compartiment af (dauwpunt!);
 *    voorverwarmsysteem met hete lucht (referentie: ≥ 140 °C vóór rookgas binnen mag).
 *  - Trechters: massa, niveau, afvoer door draaisluizen.
 */
import { I, cpFlow } from '../thermo/thermo';
import { DEFAULT_SORBENT, adsorb, react, type SorbentCfg } from './sorbent';
import { SOLIDS, am3, cloneStream, rhoGas, solidsTotal, zeroSolids, type FlueStream, type Solids } from './stream';

export interface BaghouseCfg {
  name: string;
  compartments: number;
  rows: number;
  bagsPerRow: number;
  bagD: number;
  bagL: number;
  /** restweerstand doek [Pa·s/m] en specifieke koekweerstand [1/s] bij 190 °C */
  k1: number;
  k2: number;
  /** vaste drukval kanalen bij nominaal debiet [Pa] en dat debiet [m³/s], dichtheid [kg/m³] */
  dpFix: number;
  qNom: number;
  rhoNom: number;
  /** fractie van de koek die een puls van een rij verwijdert */
  pulseRemoval: number;
  /** perslucht per puls [Nm³] */
  pulseAir: number;
  /** stofdoorslag: basis, piek na puls (factor) en tijdconstante [s] */
  penetration: number;
  pulseSpike: number;
  spikeTau: number;
  /** fractie stofgebonden dioxines en Hg2+; adsorptie aan de koek (dampfase) */
  pcddParticle: number;
  pcddCake: number;
  hg2Cake: number;
  /** mantel per compartiment: oppervlak [m²], U [W/m²K], warmtecapaciteit [kJ/K], binnen-h·A [kW/K] bij flow */
  shellArea: number;
  uShell: number;
  shellCap: number;
  hAin: number;
  /** voorverwarming: vermogen per compartiment [kW] */
  preheatPower: number;
  /** trechter: volume [m³], stortgewicht [kg/m³], afvoer draaisluis [kg/s] */
  hopperVolume: number;
  bulkDensity: number;
  dischargeRate: number;
  sorbent?: SorbentCfg;
}

export interface BaghouseInputs {
  /** kleppen in/uit per compartiment (beide open = in dienst) */
  inlet: boolean[];
  outlet: boolean[];
  /** draaisluis per trechter aan */
  discharge: boolean[];
  /** gescheurde zakken: bypassfractie van het compartimentsdebiet [0…1] */
  leak: number[];
  /** extra restweerstand (verstopping) per compartiment [Pa·s/m] */
  blinding: number[];
  /** voorverwarming (hete lucht) per compartiment */
  preheat: boolean[];
  tAmb: number;
}

interface Row {
  cake: Solids; // kg
  tSince: number; // s sinds laatste puls
  q: number; // m³/s
}

export interface BaghouseOut {
  /** wat de draaisluizen afgeven (naar de BHF-transporteurs → T-10001) [kg/s per stof] */
  discharged: Solids;
  dp: number;
  dpCake: number;
  /** filtratiesnelheid gemiddeld [m/min] (bruto, over de compartimenten in dienst) */
  velocity: number;
  /** debiet per compartiment [m³/s], koekbelasting gemiddeld [kg/m²], manteltemperatuur [°C] */
  qComp: number[];
  wComp: number[];
  /** drukverschil over de zakkenplaat per compartiment [Pa] (0 als het compartiment dicht staat) */
  dpComp: number[];
  tShell: number[];
  /** trechter: massa [kg] en niveau [%] */
  hopper: number[];
  hopperLevel: number[];
  /** stof in/uit [kg/s] en rendement */
  dustIn: number;
  dustOut: number;
  efficiency: number;
  /** perslucht [Nm³/h] (glijdend gemiddelde) */
  pulseAirNm3h: number;
  tOut: number;
  inService: number;
}

export class Baghouse {
  /** tag voor de instructeur (malfuncties) */
  tag = 'S-11001';
  /** malfunctie: verstopte (verblinde) doeken, drukval van de koek × (1 + blinding) */
  blinding = 0;
  readonly inputs: BaghouseInputs;
  readonly out: BaghouseOut;
  readonly rowArea: number;
  readonly area: number;
  private rows: Row[][];
  private hopperSolids: Solids[];
  private tShell: number[];
  private airAcc = 0;
  private readonly sorbent: SorbentCfg;

  constructor(readonly cfg: BaghouseCfg) {
    const N = cfg.compartments;
    this.rowArea = cfg.bagsPerRow * Math.PI * cfg.bagD * cfg.bagL;
    this.area = this.rowArea * cfg.rows * N;
    this.rows = Array.from({ length: N }, () => Array.from({ length: cfg.rows }, () => ({ cake: zeroSolids(), tSince: 1e6, q: 0 })));
    this.hopperSolids = Array.from({ length: N }, () => zeroSolids());
    this.tShell = new Array(N).fill(20);
    this.sorbent = cfg.sorbent ?? DEFAULT_SORBENT;
    this.inputs = {
      inlet: new Array(N).fill(true), outlet: new Array(N).fill(true), discharge: new Array(N).fill(true), leak: new Array(N).fill(0),
      blinding: new Array(N).fill(0), preheat: new Array(N).fill(false), tAmb: 20,
    };
    this.out = {
      dp: 0, dpCake: 0, velocity: 0, qComp: new Array(N).fill(0), wComp: new Array(N).fill(0), dpComp: new Array(N).fill(0), tShell: [...this.tShell],
      hopper: new Array(N).fill(0), hopperLevel: new Array(N).fill(0), dustIn: 0, dustOut: 0, efficiency: 1, pulseAirNm3h: 0, tOut: 20, inService: N, discharged: zeroSolids(),
    };
  }

  /** begintoestand: manteltemperatuur en (optioneel) een gelijkmatige koek van samenstelling cake [kg/m²] */
  init(tShell: number, cake?: Partial<Solids>): void {
    this.tShell.fill(tShell);
    for (const comp of this.rows) for (const [r, row] of comp.entries()) {
      row.cake = zeroSolids();
      // zaagtand: de rijen zijn gespreid gereinigd → koek van 1/rows … 1 × de opgegeven belasting
      const f = (r + 1) / this.cfg.rows;
      if (cake) for (const [k, v] of Object.entries(cake)) row.cake[k as keyof Solids] = (v ?? 0) * this.rowArea * f;
      row.tSince = 1e6;
    }
  }

  /**
   * puls op rij r van compartiment c (magneetventiel XSOV). `strength` = pulsdruk t.o.v. nominaal (lage tankdruk →
   * zwakkere puls). Offline (compartiment dicht, geen flow door de zakken) valt de koek beter af en wordt hij niet
   * meteen terug tegen het doek geblazen.
   */
  pulse(c: number, r: number, strength = 1): void {
    const row = this.rows[c]?.[r];
    if (!row) return;
    const offline = !this.compartmentsInService[c];
    const f = Math.min(0.97, this.cfg.pulseRemoval * Math.max(0, Math.min(1.1, strength)) * (offline ? 1.15 : 1));
    for (const k of SOLIDS) {
      const m = row.cake[k] * f;
      row.cake[k] -= m;
      this.hopperSolids[c][k] += m;
    }
    row.tSince = 0;
    this.airAcc += this.cfg.pulseAir;
  }

  /** tijd sinds de laatste puls van een rij [s] */
  rowAge(c: number, r: number): number {
    return this.rows[c]?.[r]?.tSince ?? 1e6;
  }

  /** koekbelasting [kg/m²] van een rij */
  w(c: number, r: number): number {
    return solidsTotal(this.rows[c][r].cake) / this.rowArea;
  }

  get compartmentsInService(): boolean[] {
    return this.inputs.inlet.map((v, k) => v && this.inputs.outlet[k]);
  }

  step(dt: number, gin: FlueStream): FlueStream {
    const c = this.cfg;
    const i = this.inputs;
    const N = c.compartments;
    const on = this.compartmentsInService;
    const Q = am3(gin);
    const mu = Math.pow((gin.t + 273.15) / 463.15, 0.7);
    // ── flowverdeling: G_r = A/(μ·(K1 + K2·w)) ; ΔP = Q_filt / ΣG ──────────────────────────────────────────────
    let G = 0;
    const g: number[][] = [];
    for (let k = 0; k < N; k++) {
      g[k] = [];
      for (let r = 0; r < c.rows; r++) {
        const val = on[k] ? this.rowArea / (mu * (c.k1 + i.blinding[k] + c.k2 * this.w(k, r))) : 0;
        g[k][r] = val;
        G += val;
      }
    }
    const nOn = on.filter(Boolean).length;
    const dpCake = (G > 0 ? Q / G : 0) * (1 + this.blinding);
    const qComp = new Array(N).fill(0);
    for (let k = 0; k < N; k++) for (let r = 0; r < c.rows; r++) {
      this.rows[k][r].q = G > 0 ? Q * (g[k][r] / G) : 0;
      qComp[k] += this.rows[k][r].q;
    }
    // ── stof, reactie, doorslag per rij ─────────────────────────────────────────────────────────────────────────
    const out = cloneStream(gin);
    out.n.fill(0);
    out.tr = { SO3: 0, HBr: 0, Hg0: 0, Hg2: 0, PCDD: 0 };
    out.s = zeroSolids();
    const dustIn = solidsTotal(gin.s);
    for (let k = 0; k < N; k++) {
      if (!(qComp[k] > 0)) continue;
      const leak = Math.min(1, Math.max(0, i.leak[k]));
      for (let r = 0; r < c.rows; r++) {
        const row = this.rows[k][r];
        const share = Q > 0 ? row.q / Q : 0;
        if (share <= 0) continue;
        row.tSince += dt;
        const sg = scaled(gin, share * (1 - leak));
        // afzetting (behalve de doorslag)
        const pen = Math.min(1, c.penetration * (1 + c.pulseSpike * Math.exp(-row.tSince / c.spikeTau)));
        for (const s of SOLIDS) {
          row.cake[s] += sg.s[s] * (1 - pen) * dt;
          out.s[s] += sg.s[s] * pen;
          sg.s[s] = 0;
        }
        // stofgebonden PCDD/Hg2 gaan met het stof, rest gedeeltelijk geadsorbeerd op de koek
        const pP = c.pcddParticle;
        sg.tr.PCDD = sg.tr.PCDD * (pP * pen + (1 - pP) * (1 - c.pcddCake));
        sg.tr.Hg2 = sg.tr.Hg2 * (1 - c.hg2Cake);
        react(sg, row.cake, 'cake', 0, dt, this.sorbent);
        adsorb(sg, row.cake, 'cake', 0, this.sorbent);
        addInto(out, sg);
      }
      if (leak > 0) {
        const lg = scaled(gin, (qComp[k] / Q) * leak);
        addInto(out, lg); // ongefilterd
      }
    }
    // temperatuur: per compartiment warmteverlies via de mantel
    let tMix = gin.t;
    if (Q > 0) {
      const cpTot = cpFlow(gin.n, gin.t);
      let qLoss = 0;
      for (let k = 0; k < N; k++) {
        const f = qComp[k] / Q;
        if (f > 0) qLoss += c.hAin * (gin.t - this.tShell[k]) * Math.min(1, f * nOn);
      }
      tMix = gin.t - qLoss / Math.max(1e-6, cpTot);
    }
    for (let k = 0; k < N; k++) {
      const flowing = Q > 0 && qComp[k] > 0;
      const qIn = flowing ? c.hAin * (gin.t - this.tShell[k]) : 0;
      const qOutK = (c.uShell / 1000) * c.shellArea * (this.tShell[k] - i.tAmb);
      const qHeat = i.preheat[k] && this.tShell[k] < 160 ? c.preheatPower : 0;
      this.tShell[k] += ((qIn - qOutK + qHeat) / c.shellCap) * dt;
    }
    // pulslucht bijtellen
    const airN = (this.airAcc / 22.414) / Math.max(dt, 1e-9);
    this.out.pulseAirNm3h = this.out.pulseAirNm3h + (this.airAcc * 3600 / Math.max(dt, 1e-9) - this.out.pulseAirNm3h) * Math.min(1, dt / 600);
    if (airN > 0) { out.n[I.N2] += airN * 0.79; out.n[I.O2] += airN * 0.21; }
    this.airAcc = 0;
    out.t = tMix;
    // drukval
    const rho = rhoGas(gin);
    const dp = dpCake + (c.dpFix * rho * Q * Q) / (c.rhoNom * c.qNom * c.qNom);
    out.p = Math.max(0.5, gin.p - dp / 1e5);
    // trechters
    const hopper: number[] = [];
    const level: number[] = [];
    const discharged = zeroSolids();
    for (let k = 0; k < N; k++) {
      const hs = this.hopperSolids[k];
      const m = solidsTotal(hs);
      if (i.discharge[k] && m > 0) {
        const f = Math.min(1, (c.dischargeRate * dt) / m);
        for (const s of SOLIDS) { discharged[s] += (hs[s] * f) / dt; hs[s] *= 1 - f; }
      }
      const mm = solidsTotal(hs);
      hopper.push(mm);
      level.push(Math.min(100, (100 * mm) / c.bulkDensity / c.hopperVolume));
    }
    const dustOut = solidsTotal(out.s);
    const aOn = this.rowArea * c.rows * Math.max(1, nOn);
    Object.assign(this.out, {
      dp, dpCake, velocity: (Q / aOn) * 60, qComp, dpComp: on.map((x) => (x ? dpCake : 0)), wComp: Array.from({ length: N }, (_, k) => this.rows[k].reduce((a, _r, r) => a + this.w(k, r), 0) / c.rows),
      tShell: [...this.tShell], hopper, hopperLevel: level, dustIn, dustOut, efficiency: dustIn > 0 ? 1 - dustOut / dustIn : 1, tOut: out.t, inService: nOn, discharged,
    });
    return out;
  }

  /** samenstelling van de trechters (residu) [kg] */
  get residue(): Solids {
    const s = zeroSolids();
    for (const h of this.hopperSolids) for (const k of SOLIDS) s[k] += h[k];
    return s;
  }
  /** koek van alle rijen samen [kg] */
  /** malfuncties: doekbreuk per compartiment (fractie ongefilterd) en verblinding */
  malfunctions(): { id: string; label: string; min: number; max: number; default: number; unit?: string }[] {
    return [
      ...this.inputs.leak.map((_, k) => ({ id: `bagLeak${k + 1}`, label: `Doekbreuk compartiment ${k + 1} (fractie ongefilterd)`, min: 0, max: 0.2, default: 0 })),
      { id: 'blinding', label: 'Verblinde doeken (drukval koek ×(1+x))', min: 0, max: 3, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'blinding') this.blinding = Math.max(0, v);
    else if (id.startsWith('bagLeak')) {
      const k = Number(id.slice(7)) - 1;
      if (k >= 0 && k < this.inputs.leak.length) this.inputs.leak[k] = Math.min(1, Math.max(0, v));
    }
  }
  getMalfunction(id: string): number {
    if (id === 'blinding') return this.blinding;
    if (id.startsWith('bagLeak')) return this.inputs.leak[Number(id.slice(7)) - 1] ?? 0;
    return 0;
  }

  get cakeTotal(): Solids {
    const s = zeroSolids();
    for (const comp of this.rows) for (const row of comp) for (const k of SOLIDS) s[k] += row.cake[k];
    return s;
  }
}

function scaled(a: FlueStream, f: number): FlueStream {
  const b = cloneStream(a);
  for (let k = 0; k < b.n.length; k++) b.n[k] *= f;
  for (const t of Object.keys(b.tr) as (keyof FlueStream['tr'])[]) b.tr[t] *= f;
  for (const s of SOLIDS) b.s[s] *= f;
  b.liq *= f;
  return b;
}
function addInto(a: FlueStream, b: FlueStream): void {
  for (let k = 0; k < a.n.length; k++) a.n[k] += b.n[k];
  for (const t of Object.keys(a.tr) as (keyof FlueStream['tr'])[]) a.tr[t] += b.tr[t];
  for (const s of SOLIDS) a.s[s] += b.s[s];
}
