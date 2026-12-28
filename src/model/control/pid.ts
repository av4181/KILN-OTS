import type { SimContext } from './context';
import type { AlarmDef } from './types';
import { logChange } from './context';
import { LimitAlarms, type LimitSpec } from './limits';
import { clamp, type Mode, type SimModule, type Status, type WriteResult } from './types';

export interface PidCfg {
  kp: number;
  ti: number; // s
  direct: boolean; // true: PV > SP verhoogt OUT
  deadband?: number; // hysterese van de limietalarmen (niet de foutdeadband); standaard 1 % van het bereik, zoals kit.ai
  // ---- optionele uitbreidingen (K-Spice PidController/DcsPidController); alles standaard uit, bestaande lussen veranderen niet ----
  td?: number; // s, afgeleide tijd (0 = PI); D werkt op de fout, 'Rate' in DeltaV
  tdFilter?: number; // RD = Td/Tf (K-Spice DerivativeFiltering); standaard 8 als td > 0
  errDeadband?: number; // % van de span: fout binnen deze band telt als 0 (ErrorDeadband)
  spHi?: number; // grenzen van het setpoint in eenheden (SetpointHighLimit/LowLimit); standaard = bereik
  spLo?: number;
  spRateUp?: number; // EU/s: maximale stijgsnelheid van het werksetpoint (SetpointClampUp); 0/undefined = uit
  spRateDn?: number; // EU/s: maximale daalsnelheid (SetpointClampDown)
  outRateUp?: number; // %/s: maximale stijgsnelheid van de uitgang in AUTO/CAS (OutputClampUp)
  outRateDn?: number; // %/s (OutputClampDown)
  ff?: () => number; // feedforward in % uitgang, opgeteld bij de PID-uitgang (FeedForward)
  onOff?: boolean; // aan/uit-regelaar met hysterese (OnOffMode)
  onOffHyst?: number; // % van de span (Hysteresis)
  devHi?: number; // afwijkingsalarm: PV − SP > devHi (eenheden)  → DEV_HI_ALM
  devLo?: number; // SP − PV > devLo → DEV_LO_ALM
  errSquared?: boolean; // error-squared (K-Spice ErrorSquared): versterking × |fout|/100, rustig rond het setpoint
  /** gain scheduling: kp volgt een tabel (x → kp) als functie van een plantgrootheid, bv. de last */
  kpSchedule?: { x: number[]; kp: number[]; source: () => number };
}

/**
 * Regulatory control module (PID) met modi MAN / AUTO / CAS / IMAN / OOS (module 10 en 12).
 * - AUTO: operator stelt SP in, regelaar stuurt OUT.
 * - MAN: operator stelt OUT in; SP volgt PV (bumploze overgang).
 * - CAS: SP komt van primaire lus (secundaire regelaar in cascade). Optioneel BYPASS.
 * - IMAN: primaire lus volgt SP van secundaire zodra die niet in CAS staat.
 */
export class Pid implements SimModule {
  readonly kind = 'PID' as const;
  pv = 0;
  sp: number;
  out: number;
  target: Mode = 'AUTO';
  actual: Mode = 'AUTO';
  /** normale mode (DeltaV MODE.NORMAL): wijkt de target af, dan krijgt de GEM een blauw kader */
  normal: Mode = 'AUTO';
  primary: Pid | null = null; // gezet op secundaire
  secondary: Pid | null = null; // gezet op primaire
  bypass = false;
  /** SP-bron in CAS zonder PID-primary (bv. ratio/berekening door een sequence of calculatieblok) */
  casSpProvider: (() => number) | null = null;
  pvBad = false;
  readonly limits: LimitAlarms;
  outLo = 0;
  outHi = 100;
  ix = 0;
  /** uitgangsvolging (TRK_IN_D / TRK_VAL): geeft een waarde terug zolang een externe logica (BMS) de uitgang forceert */
  track: (() => number | null) | null = null;
  /** werksetpoint: het SP dat de regelaar werkelijk volgt (na limieten en rate-clamp). Zonder rate-clamp gelijk aan sp. */
  spw: number;
  private ePrev = 0;
  private dFilt = 0;
  /** versterking van de laatste rekenstap (na gain scheduling en error-squared) */
  kpNow: number;
  /** laatste P-, D- en feedforwardterm, voor stootvrije externe reset (override-selectie) */
  private lastP = 0;
  private lastD = 0;
  private lastFf = 0;
  /** gezet door een override-selector als deze regelaar niet geselecteerd is */
  overridden = false;
  private devAct: { hi: boolean; lo: boolean } = { hi: false, lo: false };
  private devDefs: { hi: AlarmDef; lo: AlarmDef } | null = null;

  constructor(
    private ctx: SimContext,
    readonly tag: string,
    public description: string,
    public unit: string,
    readonly eu: string,
    readonly lo: number,
    readonly hi: number,
    public pvSource: () => { pv: number; status: Status },
    specs: LimitSpec[],
    readonly cfg: PidCfg,
    initial: { sp: number; out: number; mode: Mode },
  ) {
    this.kpNow = cfg.kp;
    this.sp = initial.sp;
    this.spw = initial.sp;
    this.out = initial.out;
    this.target = initial.mode;
    this.actual = initial.mode;
    this.normal = initial.mode;
    this.limits = new LimitAlarms(ctx, this, specs, eu, cfg.deadband ?? (hi - lo) * 0.01, 1);
    this.pv = pvSource().pv;
    this.ix = initial.out;
    if (cfg.devHi !== undefined || cfg.devLo !== undefined) {
      const mk = (param: string): AlarmDef => ({ module: tag, param, description, unit, area: ctx.area, node: ctx.node, type: 'PROCESS', priority: 'WARNING' });
      this.devDefs = { hi: mk('DEV_HI_ALM'), lo: mk('DEV_LO_ALM') };
    }
  }

  /** effectieve SP-grenzen (SetpointHighLimit/LowLimit), begrensd door het meetbereik */
  get spMin(): number { return Math.max(this.lo, this.cfg.spLo ?? this.lo); }
  get spMax(): number { return Math.min(this.hi, this.cfg.spHi ?? this.hi); }

  get span(): number {
    return this.hi - this.lo;
  }

  get saturated(): -1 | 0 | 1 {
    if (this.out <= this.outLo + 0.01) return -1;
    if (this.out >= this.outHi - 0.01) return 1;
    return 0;
  }
  
  /** OUT% van primaire ↔ SP in eng. eenheden van secundaire */
  outToSp(outPct: number): number {
    return this.lo + (outPct / 100) * this.span;
  }
  spToOut(sp: number): number {
    return ((sp - this.lo) / this.span) * 100;
  }

  // ---------- operatoracties ----------
  setSp(v: number): WriteResult {
    // DeltaV: met target AUTO blijft het SP schrijfbaar als de actuele mode IMAN (slave niet in CAS) of LO (tracking) is;
    // het SP wordt dan bewaard en stootvrij gebruikt zodra de regelaar terug in AUTO komt.
    const spOk = this.actual === 'AUTO' || (this.target === 'AUTO' && (this.actual === 'IMAN' || this.actual === 'LO'));
    if (!spOk) return { ok: false, reason: `SP can only be changed in AUTO (actual mode ${this.actual})` };
    const nv = clamp(v, this.spMin, this.spMax);
    logChange(this.ctx, this, 'SP', this.sp.toFixed(1), nv.toFixed(1));
    this.sp = nv;
    return { ok: true };
  }

  setOut(v: number): WriteResult {
    if (this.actual !== 'MAN') return { ok: false, reason: `OUT can only be changed in MAN (actual mode ${this.actual})` };
    const nv = clamp(v, this.outLo, this.outHi);
    logChange(this.ctx, this, 'OUT', this.out.toFixed(1), nv.toFixed(1));
    this.out = nv;
    return { ok: true };
  }

  setMode(m: Mode): WriteResult {
    if (m === 'CAS' && !this.primary && !this.casSpProvider) return { ok: false, reason: 'No cascade primary configured: CAS not allowed' };
    if (m === 'IMAN') return { ok: false, reason: 'IMAN is set by the system' };
    if (m === this.target) return { ok: true };
    logChange(this.ctx, this, 'MODE', this.target, m);
    this.target = m;
    return { ok: true };
  }

  setBypass(on: boolean): void {
    if (!this.primary || on === this.bypass) return;
    logChange(this.ctx, this, 'BYPASS', this.bypass ? 'ON' : 'OFF', on ? 'ON' : 'OFF');
    this.bypass = on;
  }

  // ---------- regelalgoritme ----------
  private computeActual(): Mode {
    if (this.target === 'OOS') return 'OOS';
    if (this.track && this.track() !== null) return 'LO';
    if (this.pvBad && (this.target === 'AUTO' || this.target === 'CAS')) return 'MAN';
    if (this.secondary && this.target === 'AUTO' && this.secondary.actual !== 'CAS') return 'IMAN';
    return this.target;
  }

  update(dt: number): void {
    const src = this.pvSource();
    this.pv = src.pv;
    this.pvBad = src.status === 'BAD';
    this.actual = this.computeActual();
    const span = this.span;
    this.kpNow = this.gain();
    const db = this.cfg.errDeadband ?? 0;
    const errOf = (sp: number) => {
      let e = ((sp - this.pv) / span) * 100;
      if (db > 0 && Math.abs(e) < db) e = 0; // ErrorDeadband
      return this.cfg.direct ? -e : e;
    };

    switch (this.actual) {
      case 'OOS':
        break;
      case 'LO': {
        // Local Override (BMS-tracking): uitgang gevolgd, SP blijft staan → stootvrij terug naar AUTO/CAS
        this.out = clamp(this.track!() ?? this.out, this.outLo, this.outHi);
        this.spw = this.sp;
        this.ePrev = errOf(this.sp);
        this.dFilt = 0;
        this.ix = this.out - this.kpNow * this.ePrev - (this.cfg.ff?.() ?? 0);
        break;
      }
      case 'MAN': {
        this.sp = this.pv; // SP tracking in MAN
        this.spw = this.sp;
        this.out = clamp(this.out, this.outLo, this.outHi);
        this.ePrev = errOf(this.sp);
        this.dFilt = 0;
        this.ix = this.out - this.kpNow * this.ePrev - (this.cfg.ff?.() ?? 0);
        break;
      }
      case 'IMAN': {
        const sec = this.secondary!;
        this.out = clamp(sec.spToOut(sec.sp), this.outLo, this.outHi);
        // BELANGRIJK: this.sp NIET overschrijven! Operator-SP blijft behouden (DeltaV Module 12).
        // Bereken ix terug voor een stootvrije (bumpless) overgang zodra de slave terug in CAS gaat:
        this.spw = this.sp;
        this.ePrev = errOf(this.sp);
        this.dFilt = 0;
        this.ix = this.out - this.kpNow * this.ePrev - (this.cfg.ff?.() ?? 0);
        break;
      }
      case 'AUTO':
      case 'CAS': {
        if (this.actual === 'CAS' && this.primary) {
          this.sp = clamp(this.outToSp(this.primary.out), this.lo, this.hi);
        } else if (this.actual === 'CAS' && this.casSpProvider) {
          this.sp = clamp(this.casSpProvider(), this.lo, this.hi);
        }
        if (this.actual === 'CAS' && this.bypass && this.primary) {
          this.out = clamp(this.primary.out, this.outLo, this.outHi);
          this.ix = this.out;
          this.spw = this.sp;
          break;
        }
        // werksetpoint: SP-limieten en SP-rate-clamp (zonder clamp volgt het werksetpoint onmiddellijk)
        const tgt = clamp(this.sp, this.spMin, this.spMax);
        const up = this.cfg.spRateUp ?? 0, dn = this.cfg.spRateDn ?? 0;
        if (tgt > this.spw) this.spw = up > 0 ? Math.min(tgt, this.spw + up * dt) : tgt;
        else if (tgt < this.spw) this.spw = dn > 0 ? Math.max(tgt, this.spw - dn * dt) : tgt;
        const e = errOf(this.spw);
        const ff = this.cfg.ff?.() ?? 0;

        if (this.cfg.onOff) {
          // aan/uit-regelaar met hysterese: e > 0 → bovenste limiet, e < −h → onderste limiet, daartussen blijft de uitgang
          const h = this.cfg.onOffHyst ?? 0;
          if (e > 0) this.out = this.outHi;
          else if (e < -h) this.out = this.outLo;
          this.ix = this.out;
          this.ePrev = e;
          break;
        }

        const P = this.kpNow * e;
        // afgeleide term (op de fout) met filter: D = (E − Ep + Tf·Dp)/(Δt + Tf), Tf = Td/RD
        let Dterm = 0;
        const td = this.cfg.td ?? 0;
        if (td > 0 && dt > 0) {
          const tf = td / (this.cfg.tdFilter ?? 8);
          this.dFilt = (e - this.ePrev + tf * this.dFilt) / (dt + tf);
          Dterm = this.kpNow * td * this.dFilt;
        }
        this.ePrev = e;

        // K-Spice PIDCont Cascade Anti-Windup: bevries integratie als slave verzadigd is in dezelfde richting
        const secSat = this.secondary && this.secondary.actual === 'CAS' ? this.secondary.saturated : 0;
        const blockInt = (secSat === 1 && e > 0) || (secSat === -1 && e < 0);
        if (!blockInt) {
          this.ix += (this.kpNow * e * dt) / this.cfg.ti;
        }

        this.lastP = P;
        this.lastD = Dterm;
        this.lastFf = ff;
        const u = P + this.ix + Dterm + ff;
        let c = clamp(u, this.outLo, this.outHi);
        const ru = this.cfg.outRateUp ?? 0, rd = this.cfg.outRateDn ?? 0;
        if (c > this.out && ru > 0) c = Math.min(c, this.out + ru * dt); // OutputClampUp
        else if (c < this.out && rd > 0) c = Math.max(c, this.out - rd * dt); // OutputClampDown
        if (c !== u) this.ix = c - P - Dterm - ff; // anti-reset-windup: integraal terugrekenen (ook bij rate-clamp)
        this.out = c;
        break;
      }
    }
    this.limits.evaluate(this.pv, !this.pvBad);
    this.evalDeviation();
  }

  /** versterking na gain scheduling en error-squared (zonder die opties exact cfg.kp) */
  private gain(): number {
    let kp = this.cfg.kp;
    const g = this.cfg.kpSchedule;
    if (g) {
      const x = g.source();
      const n = Math.min(g.x.length, g.kp.length);
      if (n > 0 && Number.isFinite(x)) {
        if (x <= g.x[0]) kp = g.kp[0];
        else if (x >= g.x[n - 1]) kp = g.kp[n - 1];
        else for (let i = 1; i < n; i++) if (x <= g.x[i]) { kp = g.kp[i - 1] + ((g.kp[i] - g.kp[i - 1]) * (x - g.x[i - 1])) / (g.x[i] - g.x[i - 1] || 1); break; }
      }
    }
    if (this.cfg.errSquared) {
      const e = Math.abs(((this.spw - this.pv) / this.span) * 100);
      kp *= Math.max(e, 1) / 100;
    }
    return kp;
  }

  /**
   * Externe reset (override-selectie, K-Spice DcsPidController "external reset feedback"): de uitgang wordt op de
   * geselecteerde waarde gezet en de integraal teruggerekend, zodat de regelaar stootvrij overneemt zodra hij zelf
   * geselecteerd wordt. Alleen in AUTO/CAS.
   */
  externalReset(v: number): void {
    if (this.actual !== 'AUTO' && this.actual !== 'CAS') return;
    this.out = clamp(v, this.outLo, this.outHi);
    this.ix = this.out - this.lastP - this.lastD - this.lastFf;
  }

  /** afwijkingsalarmen (DEV_HI/DEV_LO): alleen in AUTO/CAS en met geldige meting; hysterese = alarmdeadband */
  private evalDeviation(): void {
    if (!this.devDefs) return;
    const live = (this.actual === 'AUTO' || this.actual === 'CAS') && !this.pvBad;
    const dev = this.pv - this.spw;
    const hy = this.cfg.deadband ?? (this.hi - this.lo) * 0.01;
    const hiLim = this.cfg.devHi, loLim = this.cfg.devLo;
    const next = {
      hi: live && hiLim !== undefined && (this.devAct.hi ? dev > hiLim - hy : dev > hiLim),
      lo: live && loLim !== undefined && (this.devAct.lo ? -dev > loLim - hy : -dev > loLim),
    };
    if (hiLim !== undefined) this.ctx.alarms.set(this.devDefs.hi, next.hi, `DEV_HI_ALM PV−SP ${dev.toFixed(1)} ${this.eu} > ${hiLim} ${this.eu}`, dev);
    if (loLim !== undefined) this.ctx.alarms.set(this.devDefs.lo, next.lo, `DEV_LO_ALM SP−PV ${(-dev).toFixed(1)} ${this.eu} > ${loLim} ${this.eu}`, -dev);
    this.devAct = next;
  }
}
