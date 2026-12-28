/**
 * Steunbrander (Kiln Burner Unit KBU / SCC Burner Unit SBU) – de fysische kant die het BMS bedient
 * (FD 02.10 Rev 7, Functional Description part 10):
 *
 *   gasnet ─ PCV (PT-x003) ─ HV-x004 ─ [V1: PT-x005] ─ HV-x006 ─ [V2: PT-x007] ─ TV-x008 (FC) ─ brandermond ─ kamer
 *                         └─ pilootlijn HV-x010 ─ HV-x011 ─ pilootbrander (perslucht-vernevelde ontsteking, BS-x026)
 *   eigen verbrandingsluchtventilator M005/M017 (PT-x030) – zit in het gasnetwerk van de plant.
 *
 * Drukopbouw tussen de afsluiters is dynamisch (impliciet netwerk, compressibel aardgas), zodat de lektest van het BMS
 * (§3.3.2.2: drukopbouw tussen de kleppen < 50 mbar, drukbehoud > 250 mbar) realistisch reageert op een lekkende klep.
 * Vlam: pilootvlam bij ontsteking + pilootgas + verbrandingslucht; hoofdvlam ontsteekt aan de piloot of spontaan bij een
 * kamertemperatuur > 750 °C, mits de lucht/gasverhouding binnen de stabiliteitsgrenzen ligt. Gas zonder vlam stroomt
 * onverbrand de kamer in (explosierisico bij koude oven → %LEL in de plant).
 */
import type { ResolvedFuel } from '../thermo/fuel';
import { Damper, GasNetwork, GasNode } from '../gas/gasnet';
import type { MalfunctionDef, Malfunctional } from '../gas/network';
import { I, addTo, airVec, hFlow, massFlow, o2Demand, oxidationEta, oxidize, vec, V_MOL_N, density, type Vec } from '../thermo/thermo';
import { rnd } from '../core/instruments';
import type { GasIn } from '../gas/zone';

export interface BurnerCfg {
  name: string; // 'KBU' | 'SBU'
  maxNm3h: number; // hoofdbrander bij TV 100 %
  pilotNm3h: number;
  pRegBarg: number; // na drukregelaar
  vSegment: number; // m³ leidingvolume tussen de kleppen
  lambdaMin: number; // vlamstabiliteit
  lambdaMax: number;
  autoIgnitionT: number; // °C
}

export class SupportBurner implements Malfunctional {
  readonly tag: string;
  readonly net: GasNetwork;
  readonly sup: GasNode;
  readonly v1: GasNode;
  readonly v2: GasNode;
  readonly tip: GasNode;
  readonly hv1: Damper;
  readonly hv2: Damper;
  readonly tv: Damper;
  readonly hvp1: Damper;
  readonly hvp2: Damper;
  /** commando ontstekingstransformator pilootbrander (BS-x026.O) */
  ignite = false;
  pilotFlame = false;
  mainFlame = false;
  private tIgn = 0;
  /** brandstofstromen [kg/s] */
  mainKgs = 0;
  pilotKgs = 0;
  /** verbrandingslucht via het register [kg/s] – gezet door de plant uit het gasnetwerk */
  airKgs = 0;
  lambda = 0;
  /** vrijgezette warmte in de vlam [kW] (LHV-basis) */
  qFire = 0;
  /** onverbrande brandstof die zonder vlam de kamer in ging [kg] (cumulatief, voor de instructeur) */
  unburntKg = 0;
  /** gemeten vlamintensiteit hoofdbrander (BT-x025) [%] en pilootdetectie */
  intensity = 0;
  // malfuncties
  pilotFail = false; // ontsteker/piloot ontsteekt niet
  flameFail = false; // hoofdvlam instabiel (dooft)
  scanner = 0; // 0 ok, 1 ziet niets (valse vlamuitval), 2 ziet altijd vlam
  pcvFactor = 1; // drukregelaar defect (× setpoint)
  supplyLost = false; // gastoevoer weg
  constructor(readonly cfg: BurnerCfg, readonly fuel: () => ResolvedFuel) {
    this.tag = cfg.name;
    this.net = new GasNetwork(`${cfg.name}-GAS`);
    const f = fuel();
    const pAbs = 101325 + cfg.pRegBarg * 1e5;
    const rho = density(f.mw, 20, pAbs);
    this.sup = this.net.addNode(new GasNode(`${cfg.name}.SUP`, pAbs, 1, rho));
    this.sup.fixed = true;
    this.v1 = this.net.addNode(new GasNode(`${cfg.name}.V1`, 101325, cfg.vSegment, density(f.mw, 20)));
    this.v2 = this.net.addNode(new GasNode(`${cfg.name}.V2`, 101325, cfg.vSegment, density(f.mw, 20)));
    this.tip = this.net.addNode(new GasNode(`${cfg.name}.TIP`, 101325, 1, 1));
    this.tip.fixed = true;
    // dimensionering: maxNm3h bij volle opening en Δp = pReg
    const mMax = (cfg.maxNm3h / V_MOL_N / 3600) * f.mw;
    const avEff = mMax / Math.sqrt(rho * cfg.pRegBarg * 1e5 * 0.95);
    this.hv1 = this.net.addElement(new Damper(`${cfg.name}.HV1`, { avMax: avEff * 6, strokeTime: 1, onOff: true })).connect(this.sup, this.v1);
    this.hv2 = this.net.addElement(new Damper(`${cfg.name}.HV2`, { avMax: avEff * 6, strokeTime: 1, onOff: true })).connect(this.v1, this.v2);
    this.tv = this.net.addElement(new Damper(`${cfg.name}.TV`, { avMax: avEff * 1.35, avSeries: avEff * 1.6, strokeTime: 8, failPos: 0 })).connect(this.v2, this.tip);
    this.hvp1 = new Damper(`${cfg.name}.HVP1`, { avMax: 1, strokeTime: 1, onOff: true });
    this.hvp2 = new Damper(`${cfg.name}.HVP2`, { avMax: 1, strokeTime: 1, onOff: true });
  }

  /** drukken in barg (PT-x003, PT-x005, PT-x007) */
  get pSupply(): number {
    return this.supplyLost ? 0 : (this.sup.p - 101325) / 1e5;
  }
  get pV1(): number {
    return (this.v1.p - 101325) / 1e5;
  }
  get pV2(): number {
    return (this.v2.p - 101325) / 1e5;
  }
  /** FT-x002 [Nm³/h] (hoofd + piloot) */
  get flowNm3h(): number {
    const f = this.fuel();
    return ((this.mainKgs + this.pilotKgs) / f.mw) * V_MOL_N * 3600;
  }
  get firing(): boolean {
    return this.mainFlame || this.pilotFlame;
  }

  /**
   * @param chamberT temperatuur van de kamer waarin de brander stookt (ontsteking/zelfontbranding)
   * @param chamberP absolute druk van de kamer
   * @param airT temperatuur verbrandingslucht
   * @returns gas dat de kamer binnenkomt (lucht + rookgas of onverbrand gas) met enthalpie
   */
  step(dt: number, chamberT: number, chamberP: number, airT = 20): GasIn {
    const f = this.fuel();
    const pReg = this.supplyLost ? 101325 : 101325 + this.cfg.pRegBarg * 1e5 * this.pcvFactor;
    this.sup.p = pReg;
    this.sup.rho = density(f.mw, 20, pReg);
    this.v1.rho = density(f.mw, 20, this.v1.p);
    this.v2.rho = density(f.mw, 20, this.v2.p);
    this.tip.p = chamberP;
    this.net.step(dt);
    this.hvp1.prepare(dt);
    this.hvp2.prepare(dt);
    this.mainKgs = Math.max(0, this.tv.m);
    const pilotOpen = this.hvp1.pos > 0.9 && this.hvp2.pos > 0.9;
    const pilotNom = (this.cfg.pilotNm3h / V_MOL_N / 3600) * f.mw;
    this.pilotKgs = pilotOpen ? pilotNom * Math.sqrt(Math.max(0, pReg - 101325) / (this.cfg.pRegBarg * 1e5)) : 0;
    const fuelKgs = this.mainKgs + this.pilotKgs;
    const airStoich = f.airStoichKg * fuelKgs;
    this.lambda = airStoich > 1e-9 ? this.airKgs / airStoich : this.airKgs > 0 ? 99 : 0;
    const airOk = this.airKgs > 0.02 * (f.airStoichKg * (this.cfg.maxNm3h / V_MOL_N / 3600) * f.mw);

    // pilootvlam
    if (this.pilotKgs > 0 && airOk && !this.pilotFail) {
      if (this.ignite) this.tIgn += dt;
      if (this.tIgn >= 1.5) this.pilotFlame = true;
    } else {
      this.pilotFlame = false;
      this.tIgn = 0;
    }
    if (!this.ignite && !this.pilotFlame) this.tIgn = 0;
    // hoofdvlam
    const lamMain = this.mainKgs > 1e-6 ? this.airKgs / (f.airStoichKg * fuelKgs) : 0;
    const stable = lamMain >= this.cfg.lambdaMin && lamMain <= this.cfg.lambdaMax;
    const source = this.pilotFlame || this.mainFlame || chamberT > this.cfg.autoIgnitionT;
    this.mainFlame = this.mainKgs > 1e-6 && stable && source && !this.flameFail;
    if (this.mainKgs > 1e-6 && !this.mainFlame && chamberT < 600) this.unburntKg += this.mainKgs * dt;

    // gasstroom naar de kamer
    const airKmolDry = this.airKgs / massFlow(airVec(1));
    const n = airVec(airKmolDry);
    const hAir = hFlow(n, airT);
    const fu = vec();
    addTo(fu, f.volProducts, fuelKgs * f.vol);
    let h = hAir + fuelKgs * f.vol * f.qPyro;
    addTo(n, fu);
    this.qFire = 0;
    if (this.mainFlame || this.pilotFlame) {
      // in de vlam: oxidatie met de branderlucht (λ < 1 → CO/H2 blijven over voor de kamer)
      const burnFrac = this.mainFlame ? 1 : this.pilotKgs / Math.max(1e-12, fuelKgs);
      const eta = oxidationEta(n[I.O2], o2Demand(n), 1600, 0.995) * burnFrac;
      this.qFire = oxidize(n, eta);
      h += this.qFire;
    }
    // vlamdetectie
    const mMax = (this.cfg.maxNm3h / V_MOL_N / 3600) * f.mw;
    const base = this.mainFlame ? 30 + 70 * Math.sqrt(Math.min(1, this.mainKgs / mMax)) * (stable ? 1 : 0.4) : 0;
    this.intensity = this.scanner === 1 ? 0 : this.scanner === 2 ? 75 : Math.max(0, Math.min(100, base + (base > 0 ? 3 * rnd() : 0)));
    return { n, h };
  }
  /** pilootvlamdetectie (BS-x026.I) */
  get pilotDetected(): boolean {
    return this.scanner === 1 ? false : this.scanner === 2 ? true : this.pilotFlame || this.mainFlame;
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'pilotFail', label: 'Piloot ontsteekt niet', min: 0, max: 1, default: 0 },
      { id: 'flameFail', label: 'Hoofdvlam instabiel / dooft', min: 0, max: 1, default: 0 },
      { id: 'scanner', label: 'Vlamscanner (0 ok, 1 ziet niets, 2 ziet altijd vlam)', min: 0, max: 2, default: 0 },
      { id: 'pcv', label: 'Drukregelaar (× setpoint)', min: 0, max: 3, default: 1 },
      { id: 'supply', label: 'Gastoevoer weg', min: 0, max: 1, default: 0 },
      { id: 'leakHV1', label: 'Lek eerste afsluiter (HV-x004)', min: 0, max: 2e-5, default: 0, unit: 'm²' },
      { id: 'leakHV2', label: 'Lek tweede afsluiter (HV-x006)', min: 0, max: 2e-5, default: 0, unit: 'm²' },
      { id: 'leakTV', label: 'Lek regelklep (TV-x008)', min: 0, max: 2e-5, default: 0, unit: 'm²' },
    ];
  }
  setMalfunction(id: string, v: number): void {
    switch (id) {
      case 'pilotFail':
        this.pilotFail = v >= 0.5;
        break;
      case 'flameFail':
        this.flameFail = v >= 0.5;
        break;
      case 'scanner':
        this.scanner = Math.round(v);
        break;
      case 'pcv':
        this.pcvFactor = v;
        break;
      case 'supply':
        this.supplyLost = v >= 0.5;
        break;
      case 'leakHV1':
        this.hv1.leakAv = v;
        break;
      case 'leakHV2':
        this.hv2.leakAv = v;
        break;
      case 'leakTV':
        this.tv.leakAv = v;
        break;
    }
  }
  getMalfunction(id: string): number {
    switch (id) {
      case 'pilotFail':
        return +this.pilotFail;
      case 'flameFail':
        return +this.flameFail;
      case 'scanner':
        return this.scanner;
      case 'pcv':
        return this.pcvFactor;
      case 'supply':
        return +this.supplyLost;
      case 'leakHV1':
        return this.hv1.leakAv;
      case 'leakHV2':
        return this.hv2.leakAv;
      case 'leakTV':
        return this.tv.leakAv;
    }
    return 0;
  }
}

