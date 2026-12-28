/**
 * Elektrische verdeling en motoren, naar K-Spice ElectricSwitchboard, ElectricLoadCentre, ElectricCircuitBreaker,
 * ElectricMotor en TrueStartsAsynchronousMachine.
 *
 * Opbouw: een voeding (net), borden en MCC's in een boom (elk met een inkomende schakelaar en een impedantie), en
 * asynchrone motoren op een bord. Per rekenstap: spanningen van boven naar onder (met de stroom van de vorige stap),
 * dan de motoren, dan de stromen van onder naar boven en de beveiligingen.
 *
 * Wat dit oplevert voor de training: een netstoring of spanningsdip legt motoren stil (contactoren vallen af,
 * frequentieregelaars na hun overbruggingstijd); een aardfout of overbelasting laat de motorbeveiliging of de
 * inkomende schakelaar van een MCC aanspreken; grote directe starts geven een stroompiek en een spanningsdip; een
 * HS-motor heeft een beperkt aantal starts per uur. De DCS ziet dit als een vergrendeling "voeding" op het toestel.
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

const SQRT3 = Math.sqrt(3);

// ════════════════════════════════════════════════════════════════════════════════════════════════ voeding
export interface SourceCfg {
  tag: string;
  description?: string;
  /** nominale spanning [V] */
  volt: number;
}

/** net of generator: spanning in pu, met netuitval en spanningsdip als storing */
export class Source implements Malfunctional {
  readonly tag: string;
  v = 1;
  blackout = false;
  /** dip: spanning (pu) tijdens de dip; 1 = geen dip */
  dipLevel = 1;
  /** duur van de dip [s] */
  dipDuration = 0.2;
  private dipT = 0;
  constructor(readonly cfg: SourceCfg) {
    this.tag = cfg.tag;
  }
  /** spanning voor deze rekenstap; een dip duurt minstens één stap */
  step(dt: number): void {
    this.v = this.blackout ? 0 : this.dipLevel;
    if (this.dipLevel < 1) {
      this.dipT += dt;
      if (this.dipT >= this.dipDuration - 1e-9) { this.dipLevel = 1; this.dipT = 0; }
    }
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'blackout', label: 'Netuitval', min: 0, max: 1, default: 0 },
      { id: 'dip', label: 'Spanningsdip: restspanning (1 = geen dip)', min: 0, max: 1, default: 1, unit: 'pu' },
      { id: 'dipDuration', label: 'Duur van de dip', min: 0.05, max: 5, default: 0.2, unit: 's' },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'blackout') this.blackout = v >= 0.5;
    else if (id === 'dip') { this.dipLevel = Math.min(1, Math.max(0, v)); this.dipT = 0; }
    else if (id === 'dipDuration') this.dipDuration = Math.max(0.05, v);
  }
  getMalfunction(id: string): number {
    return id === 'blackout' ? +this.blackout : id === 'dip' ? this.dipLevel : id === 'dipDuration' ? this.dipDuration : 0;
  }
}

// ════════════════════════════════════════════════════════════════════════════════════════════════ bord / MCC
export interface BusCfg {
  tag: string;
  description?: string;
  kind: 'Switchboard' | 'MCC';
  /** nominale spanning [V] */
  volt: number;
  /** voeding: tag van een Source of een hoger bord */
  from: string;
  /** inkomende schakelaar (tag) */
  breaker: string;
  /** nominale stroom van de inkomende transformator/kabel [A] (spanning van dit bord) */
  ratedA: number;
  /** impedantie [pu]: spanningsval bij nominale stroom */
  z?: number;
  /** overstroombeveiliging van de inkomende schakelaar: aanspreekwaarde (× ratedA) en vertraging [s] */
  ocPickup?: number;
  ocDelay?: number;
}

export class Bus implements Malfunctional {
  readonly tag: string;
  /** spanning [pu] */
  v = 1;
  /** stroom door de inkomende schakelaar [A] */
  current = 0;
  // inkomende schakelaar
  closed = true;
  /** reden van de laatste beveiligingstrip (null = niet getript) */
  trip: string | null = null;
  private ocT = 0;
  // storingen
  earthFault = false;
  failToClose = false;
  readonly motors: Motor[] = [];
  readonly children: Bus[] = [];
  constructor(readonly cfg: BusCfg) {
    this.tag = cfg.tag;
  }
  get energised(): boolean {
    return this.v >= 0.7;
  }
  /** spanning uit die van de voeding, met de stroom van de vorige stap */
  updateVoltage(vUp: number): void {
    if (this.earthFault && this.closed) this.open('Aardfout op het bord (50N)');
    this.v = this.closed && vUp > 0 ? Math.max(0, vUp - (this.cfg.z ?? 0.05) * (this.current / this.cfg.ratedA)) : 0;
  }
  /** stroom naar boven (in A op de spanning van dit bord) en de overstroombeveiliging */
  updateCurrent(dt: number): void {
    let i = 0;
    for (const m of this.motors) i += m.current * (m.cfg.volt / this.cfg.volt);
    for (const c of this.children) i += c.current * (c.cfg.volt / this.cfg.volt);
    this.current = this.closed ? i : 0;
    const pick = (this.cfg.ocPickup ?? 1.5) * this.cfg.ratedA;
    this.ocT = this.current > pick ? this.ocT + dt : 0;
    if (this.ocT >= (this.cfg.ocDelay ?? 2)) this.open(`Overstroom inkomende schakelaar ${this.cfg.breaker} (51)`);
  }
  open(reason: string | null): void {
    this.closed = false;
    if (reason) this.trip = reason;
    this.ocT = 0;
  }
  /** sluiten (veldoperator / instructeur); lukt niet bij een aardfout of een defecte schakelaar */
  close(): boolean {
    if (this.earthFault || this.failToClose) return false;
    this.closed = true;
    this.trip = null;
    return true;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'open', label: `Inkomende schakelaar ${this.cfg.breaker} open (veld)`, min: 0, max: 1, default: 0 },
      { id: 'earthFault', label: 'Aardfout op het bord', min: 0, max: 1, default: 0 },
      { id: 'failToClose', label: 'Schakelaar sluit niet', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'open') { if (v >= 0.5) this.open(null); else this.close(); }
    else if (id === 'earthFault') this.earthFault = v >= 0.5;
    else if (id === 'failToClose') this.failToClose = v >= 0.5;
  }
  getMalfunction(id: string): number {
    return id === 'open' ? +!this.closed : id === 'earthFault' ? +this.earthFault : id === 'failToClose' ? +this.failToClose : 0;
  }
}

// ════════════════════════════════════════════════════════════════════════════════════════════════ motor
export interface MotorCfg {
  tag: string;
  /** bord waarop de motor staat */
  bus: string;
  /** nominaal asvermogen [kW] */
  kw: number;
  /** nominale spanning [V] */
  volt: number;
  /** aanloop: direct (DOL), frequentieregelaar (VSD) of softstarter */
  start: 'DOL' | 'VSD' | 'SOFT';
  /** aanloopstroom × In (standaard DOL 6, SOFT 3, VSD 1,1) */
  startFactor?: number;
  /** aanlooptijd [s] (standaard DOL 1 + kW/20, max 15 s; VSD 10 s; SOFT 8 s) */
  runup?: number;
  /** maximaal aantal starts per uur (HS-motoren) */
  maxStartsHour?: number;
  /** overbruggingstijd bij onderspanning [s] (VSD; DOL-contactor valt meteen af) */
  rideThrough?: number;
  cosPhi?: number;
  efficiency?: number;
}

/** asynchrone motor met contactor, aanloopstroom, thermische beveiliging (49), aardfout (50N) en blokkeerbeveiliging */
export class Motor implements Malfunctional {
  readonly tag: string;
  readonly ratedA: number;
  /** contactor gesloten en gevoed */
  on = false;
  /** tijd sinds de start [s] */
  tOn = 0;
  current = 0;
  /** thermische toestand (1 = continu op nominale stroom, trip bij 1,15) */
  thermal = 0;
  /** reden van de beveiligingstrip (null = niet getript) */
  trip: string | null = null;
  /** starttijden [s] binnen het laatste uur */
  readonly starts: number[] = [];
  /** tijd [s] dat de spanning te laag is (overbrugging VSD) */
  private uvT = 0;
  /** afgevallen door onderspanning terwijl de DCS hem wilde laten draaien: blijft uit tot een nieuw commando */
  dropped = false;
  private t = 0;
  // storingen
  earthFault = false;
  phaseLoss = false;
  overload = 1;
  lockedRotor = false;
  contactorFail = false;
  /** gewenst (door de DCS): wordt door de koppeling gezet */
  command: () => boolean = () => false;
  /** lastsroom uit het procesmodel [A] (als die er is), anders 0,8 × In */
  loadAmps: (() => number) | null = null;
  bus: Bus | null = null;

  constructor(readonly cfg: MotorCfg) {
    // eigen naam voor de storingen: de DCS-tag (cfg.tag) is al van het toestel en soms van een eigen motormodel
    this.tag = `${cfg.tag}-EL`;
    this.ratedA = (cfg.kw * 1000) / (SQRT3 * cfg.volt * (cfg.cosPhi ?? 0.85) * (cfg.efficiency ?? 0.93));
  }
  get startFactor(): number {
    return this.cfg.startFactor ?? (this.cfg.start === 'DOL' ? 6 : this.cfg.start === 'SOFT' ? 3 : 1.1);
  }
  get runup(): number {
    return this.cfg.runup ?? (this.cfg.start === 'DOL' ? Math.min(15, 1 + this.cfg.kw / 20) : this.cfg.start === 'SOFT' ? 8 : 10);
  }
  /** starts in het laatste uur */
  get startsLastHour(): number {
    return this.starts.filter((x) => this.t - x < 3600).length;
  }
  /** waarom de motor niet kan draaien of starten (null = beschikbaar) */
  get unavailable(): string | null {
    if (this.trip) return `Motorbeveiliging: ${this.trip}`;
    if (this.dropped) return `Onderspanning: motor afgevallen (${this.bus?.tag ?? '?'})`;
    if (this.on) return null;
    if (!this.bus || !this.bus.energised) return `Geen voeding: ${this.bus?.tag ?? '?'} spanningsloos`;
    if (!this.on && this.cfg.maxStartsHour !== undefined && this.startsLastHour >= this.cfg.maxStartsHour) return `Startbeperking: max. ${this.cfg.maxStartsHour} starts per uur`;
    if (!this.on && this.contactorFail) return 'Contactor sluit niet';
    return null;
  }

  step(dt: number): void {
    this.t += dt;
    const v = this.bus?.v ?? 0;
    const want = this.command();
    // onderspanning: contactor valt af onder 0,65 pu; VSD na de overbruggingstijd onder 0,7 pu
    if (this.on) {
      const low = this.cfg.start === 'VSD' ? v < 0.7 : v < 0.65;
      this.uvT = low ? this.uvT + dt : 0;
      const drop = this.cfg.start === 'VSD' ? this.uvT > (this.cfg.rideThrough ?? 0.3) : low;
      if (drop && want) this.dropped = true;
      if (drop || !want || this.trip) { this.on = false; this.uvT = 0; }
    } else if (!want) {
      this.dropped = false;
    } else if (!this.unavailable && v >= 0.85) {
      this.on = true;
      this.tOn = 0;
      this.starts.push(this.t);
      while (this.starts.length && this.t - this.starts[0] >= 3600) this.starts.shift();
    }
    // stroom
    if (this.on) {
      this.tOn += dt;
      const load = this.loadAmps ? this.loadAmps() : 0.8 * this.ratedA;
      const run = Math.max(0, load) * this.overload;
      const sf = this.startFactor * this.ratedA;
      let i = this.lockedRotor ? sf : this.tOn < this.runup ? sf + (run - sf) * (this.tOn / this.runup) ** 2 : run;
      if (this.phaseLoss) i *= SQRT3;
      this.current = i;
    } else this.current = 0;
    // beveiligingen
    if (this.on && this.earthFault) this.protect('Aardfout (50N)');
    if (this.on && this.lockedRotor && this.tOn > 1.5 * this.runup + 2) this.protect('Geblokkeerde rotor (51LR)');
    const r = this.current / this.ratedA;
    this.thermal += ((r * r - this.thermal) * dt) / 600;
    if (this.thermal < 0) this.thermal = 0;
    if (this.on && this.thermal > 1.15) this.protect('Thermische overbelasting (49)');
  }
  private protect(reason: string): void {
    this.trip = reason;
    this.on = false;
    this.current = 0;
  }
  /** beveiliging resetten (veld/instructeur); lukt niet zolang een aardfout aanwezig is of de motor nog te warm is */
  reset(): boolean {
    if (this.earthFault || this.thermal > 1.0) return false;
    this.trip = null;
    return true;
  }
  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'tripped', label: 'Motorbeveiliging aangesproken (uitvinken = reset)', min: 0, max: 1, default: 0 },
      { id: 'earthFault', label: 'Aardfout', min: 0, max: 1, default: 0 },
      { id: 'phaseLoss', label: 'Fase-uitval (stroom × √3)', min: 0, max: 1, default: 0 },
      { id: 'overload', label: 'Mechanische overbelasting (stroom ×)', min: 1, max: 2, default: 1 },
      { id: 'lockedRotor', label: 'Geblokkeerde rotor (start niet door)', min: 0, max: 1, default: 0 },
      { id: 'contactorFail', label: 'Contactor sluit niet', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    switch (id) {
      case 'tripped': if (v >= 0.5) this.protect('Instructeur'); else this.reset(); break;
      case 'earthFault': this.earthFault = v >= 0.5; break;
      case 'phaseLoss': this.phaseLoss = v >= 0.5; break;
      case 'overload': this.overload = Math.max(1, v); break;
      case 'lockedRotor': this.lockedRotor = v >= 0.5; break;
      case 'contactorFail': this.contactorFail = v >= 0.5; break;
    }
  }
  getMalfunction(id: string): number {
    switch (id) {
      case 'tripped': return +(this.trip !== null);
      case 'earthFault': return +this.earthFault;
      case 'phaseLoss': return +this.phaseLoss;
      case 'overload': return this.overload;
      case 'lockedRotor': return +this.lockedRotor;
      case 'contactorFail': return +this.contactorFail;
      default: return 0;
    }
  }
}

// ════════════════════════════════════════════════════════════════════════════════════════════════ systeem
export interface ElectricalCfg {
  sources: SourceCfg[];
  /** van boven naar onder (een bord na zijn voeding) */
  buses: BusCfg[];
  motors: MotorCfg[];
}

export class ElectricalSystem {
  readonly sources = new Map<string, Source>();
  readonly buses = new Map<string, Bus>();
  readonly motors = new Map<string, Motor>();
  private readonly order: Bus[] = [];
  private readonly upstream = new Map<Bus, Source | Bus>();

  constructor(readonly cfg: ElectricalCfg) {
    const problems: string[] = [];
    for (const s of cfg.sources) this.sources.set(s.tag, new Source(s));
    for (const b of cfg.buses) {
      if (this.buses.has(b.tag) || this.sources.has(b.tag)) problems.push(`${b.tag} bestaat al`);
      const bus = new Bus(b);
      const up = this.sources.get(b.from) ?? this.buses.get(b.from);
      if (!up) problems.push(`${b.tag}: voeding ${b.from} onbekend of nog niet gedefinieerd`);
      else {
        this.upstream.set(bus, up);
        if (up instanceof Bus) up.children.push(bus);
      }
      this.buses.set(b.tag, bus);
      this.order.push(bus);
    }
    for (const m of cfg.motors) {
      if (this.motors.has(m.tag)) problems.push(`motor ${m.tag} komt twee keer voor`);
      const motor = new Motor(m);
      const bus = this.buses.get(m.bus);
      if (!bus) problems.push(`motor ${m.tag}: bord ${m.bus} onbekend`);
      else { motor.bus = bus; bus.motors.push(motor); }
      this.motors.set(m.tag, motor);
    }
    if (problems.length) throw new Error(`elektrisch net: ${problems.join('; ')}`);
  }

  step(dt: number): void {
    for (const s of this.sources.values()) s.step(dt);
    for (const b of this.order) {
      const up = this.upstream.get(b)!;
      b.updateVoltage(up instanceof Source ? up.v : up.v);
    }
    for (const m of this.motors.values()) m.step(dt);
    for (let i = this.order.length - 1; i >= 0; i--) this.order[i].updateCurrent(dt);
  }

  /** alle objecten met storingen (voedingen, borden, motoren) */
  malfunctionables(): Malfunctional[] {
    return [...this.sources.values(), ...this.buses.values(), ...this.motors.values()];
  }
}
