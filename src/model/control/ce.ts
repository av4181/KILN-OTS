/**
 * Cause & effect-matrix naar K-Spice CauseAndEffectChart.
 *
 * Oorzaken zijn handmatig (drukknop/ESD, instructeur) of afgeleid uit het proces (functie of tagvergelijking).
 * Effecten worden door devices als interlock-conditie gelezen, of schrijven zelf naar een tag (zie `writes`).
 *
 * Bovenop de eenvoudige matrix (zonder `update()` werkt alles zoals voorheen, rechtstreeks op de oorzaken):
 *  - vertraging per oorzaak (`delay`, s): de oorzaak telt pas na zoveel seconden ononderbroken actief zijn
 *  - inhibit per oorzaak: de oorzaak wordt genegeerd (onderhoud, opstart), en dat staat in het journaal
 *  - vergrendeling per effect (`latch`): het effect blijft actief tot een reset, ook als de oorzaak weg is
 *  - reset per effect en globaal; een reset lukt alleen als geen enkele oorzaak van dat effect nog actief is
 *  - override per effect: het effect wordt geforceerd inactief (overbrugging door instructeur of onderhoud)
 *  - first-out in de tijd: de oorzaak die het eerst actief werd, ook als ze intussen weer weg is
 *  - logging: elke wijziging van oorzaak of effect gaat naar het journaal (als een logger gekoppeld is)
 */
export interface Cause {
  id: string;
  text: string;
  /** afgeleide oorzaak (proces); handmatige oorzaken gebruiken `manual` */
  derived?: () => boolean;
  /** vertraging in seconden voor de oorzaak telt */
  delay?: number;
  /** uitleg voor de operator: waarom deze oorzaak bestaat en wat het risico is als ze overbrugd wordt */
  explain?: string;
  /** veiligheidsfunctie (SIS/BMS/noodstop): kan niet overbrugd worden */
  protected?: boolean;
  /** live toelichting (bv. de actuele meetwaarde en de grens); null als de oorzaak niet actief is */
  detail?: () => string | null;
  /** tag waarop de oorzaak berust (voor de faceplate) */
  tag?: string;
}
export interface Effect {
  id: string;
  text: string;
  /** vergrendeld: blijft actief tot een reset */
  latch?: boolean;
  explain?: string;
  /** kan niet overbrugd worden */
  protected?: boolean;
}

/** waarom een oorzaak geïnhibeerd of een effect overbrugd is: verplicht op het C&E-scherm */
export interface BypassNote {
  reason: string;
  user: string;
  /** procestijd [s] waarop de overbrugging gezet werd */
  time: number;
}

/** journaalregel van de matrix: soort (CAUSE, EFFECT, INHIBIT, OVERRIDE, RESET), id en nieuwe toestand */
export type CeLogger = (kind: string, id: string, state: string, text: string, reason?: string, user?: string) => void;

/** vergelijking voor een oorzaak uit configuratie */
export type CeOp = '>' | '>=' | '<' | '<=' | '==' | '!=';

export interface CeConfig {
  title: string;
  effects: { id: string; text?: string; latch?: boolean; explain?: string; protected?: boolean }[];
  causes: { id: string; text: string; tag?: string; op?: CeOp; value?: number; delay?: number; effects: string[]; explain?: string; protected?: boolean }[];
  /** wat een actief effect doet: elke rekenstap `value` naar de tag `to` schrijven */
  writes?: { effect: string; to: string; value: number | boolean }[];
}

export class CauseEffect {
  readonly causes: Cause[] = [];
  readonly effects: Effect[] = [];
  private links = new Set<string>();
  readonly manual = new Set<string>();
  readonly inhibited = new Set<string>();
  readonly overridden = new Set<string>();
  /** vergrendelde effecten */
  readonly latched = new Set<string>();
  /** tijd (s) dat een oorzaak al ononderbroken actief is (voor de vertraging) */
  readonly pending = new Map<string, number>();
  /** oorzaken die actief zijn (na vertraging en inhibit), met het tijdstip (s) waarop ze actief werden */
  readonly activeSince = new Map<string, number>();
  /** first-out per effect: id van de oorzaak die het effect als eerste deed aanspreken */
  readonly firstOutOf = new Map<string, string>();
  /** vorige toestand van de effecten (voor logging) */
  private effPrev = new Map<string, boolean>();
  /** procestijd in s (door update bijgehouden) */
  time = 0;
  /** true zodra update() gebruikt wordt: dan gelden vertraging, inhibit en vergrendeling */
  private stepped = false;
  logger: CeLogger | null = null;
  /** ook elke wijziging van een oorzaak loggen (anders enkel effecten en bedieningen) */
  logCauses = true;
  /** reden, gebruiker en tijd per inhibit (`inhibit:<id>`) en override (`override:<id>`) */
  readonly notes = new Map<string, BypassNote>();
  /** beschrijving van de matrix (titel op het scherm) */
  description = '';
  /** schrijfacties van effecten (gezet door de plant bij configuratie) */
  readonly actions: { effect: string; apply: () => void }[] = [];

  constructor(readonly title: string) {}

  addEffect(id: string, text = id, latch = false, meta: Pick<Effect, 'explain' | 'protected'> = {}): this {
    this.effects.push({ id, text, latch, ...meta });
    return this;
  }
  addCause(id: string, text: string, effects: string[], derived?: () => boolean, delay?: number, meta: Pick<Cause, 'explain' | 'protected' | 'detail' | 'tag'> = {}): this {
    this.causes.push({ id, text, derived, delay, ...meta });
    for (const e of effects) {
      if (!this.effects.some((x) => x.id === e)) throw new Error(`C&E: unknown effect ${e}`);
      this.links.add(`${id}|${e}`);
    }
    return this;
  }
  linked(cause: string, effect: string): boolean {
    return this.links.has(`${cause}|${effect}`);
  }
  setManual(cause: string, on: boolean): void {
    if (on) this.manual.add(cause);
    else this.manual.delete(cause);
  }

  /** ruwe toestand van een oorzaak (handmatig of proces), zonder vertraging of inhibit */
  causeRaw(id: string): boolean {
    const c = this.causes.find((x) => x.id === id);
    return !!c && (this.manual.has(id) || (c.derived?.() ?? false));
  }
  /** oorzaak actief: zonder update() de ruwe toestand, anders na vertraging en inhibit */
  causeActive(id: string): boolean {
    if (!this.stepped) return this.causeRaw(id);
    return this.activeSince.has(id);
  }
  /** effect actief vanuit de oorzaken, zonder vergrendeling of override */
  private effectLive(id: string): boolean {
    return this.causes.some((c) => this.linked(c.id, id) && this.causeActive(c.id));
  }
  effectActive(id: string): boolean {
    if (this.overridden.has(id)) return false;
    return this.effectLive(id) || this.latched.has(id);
  }
  /** Eerste oorzaak voor een effect (first-out tekst): de vroegst actieve, of de bewaarde first-out bij een vergrendeling. */
  firstCause(effect: string): string | null {
    const fo = this.firstOutOf.get(effect);
    if (fo) return this.causes.find((c) => c.id === fo)?.text ?? null;
    let best: Cause | null = null;
    let bestT = Infinity;
    for (const c of this.causes) {
      if (!this.linked(c.id, effect) || !this.causeActive(c.id)) continue;
      const t = this.activeSince.get(c.id) ?? 0;
      if (best === null || t < bestT) { best = c; bestT = t; }
    }
    return best?.text ?? null;
  }

  // ---------------------------------------------------------------- bediening
  /** oorzaak inhibiteren (negeren) met een reden; lukt niet voor een beschermde oorzaak */
  setInhibit(cause: string, on: boolean, reason = '', user = ''): boolean {
    const c = this.causes.find((x) => x.id === cause);
    if (!c || (on && c.protected)) return false;
    if (on === this.inhibited.has(cause)) return true;
    if (on) { this.inhibited.add(cause); this.notes.set(`inhibit:${cause}`, { reason, user, time: this.time }); }
    else { this.inhibited.delete(cause); this.notes.delete(`inhibit:${cause}`); }
    this.log('INHIBIT', cause, on ? 'ON' : 'OFF', reason, user);
    return true;
  }
  /** effect overbruggen (geforceerd inactief) met een reden; lukt niet voor een beschermd effect */
  setOverride(effect: string, on: boolean, reason = '', user = ''): boolean {
    const e = this.effects.find((x) => x.id === effect);
    if (!e || (on && e.protected)) return false;
    if (on === this.overridden.has(effect)) return true;
    if (on) { this.overridden.add(effect); this.notes.set(`override:${effect}`, { reason, user, time: this.time }); }
    else { this.overridden.delete(effect); this.notes.delete(`override:${effect}`); }
    this.log('OVERRIDE', effect, on ? 'ON' : 'OFF', reason, user);
    return true;
  }
  /** oorzaak telt mee (actief en niet geïnhibeerd); zonder update() de ruwe toestand */
  causeBlocking(id: string): boolean {
    return !this.inhibited.has(id) && this.causeRaw(id);
  }
  /** reset van één vergrendeld effect; lukt alleen als geen oorzaak van dat effect nog actief is */
  reset(effect: string): boolean {
    if (this.effectLive(effect)) return false;
    if (this.latched.delete(effect)) this.log('RESET', effect, 'DONE');
    this.firstOutOf.delete(effect);
    return true;
  }
  /** globale reset: alle effecten die gereset kunnen worden; geeft de effecten terug die nog actief blijven */
  resetAll(): string[] {
    return this.effects.filter((e) => !this.reset(e.id)).map((e) => e.id);
  }

  // ---------------------------------------------------------------- rekenstap
  update(dt: number): void {
    this.stepped = true;
    this.time += dt;
    for (const c of this.causes) {
      const raw = this.causeRaw(c.id) && !this.inhibited.has(c.id);
      const t = raw ? (this.pending.get(c.id) ?? 0) + dt : 0;
      if (raw) this.pending.set(c.id, t);
      else this.pending.delete(c.id);
      const on = raw && t >= (c.delay ?? 0) - 1e-9;
      const was = this.activeSince.has(c.id);
      if (on && !was) { this.activeSince.set(c.id, this.time); this.log('CAUSE', c.id, 'ACTIVE'); }
      else if (!on && was) { this.activeSince.delete(c.id); this.log('CAUSE', c.id, 'CLEARED'); }
    }
    for (const e of this.effects) {
      const live = this.effectLive(e.id);
      if (live && !this.firstOutOf.has(e.id)) {
        const fc = this.firstCauseId(e.id);
        if (fc) this.firstOutOf.set(e.id, fc);
      }
      if (live && e.latch) this.latched.add(e.id);
      if (!live && !this.latched.has(e.id)) this.firstOutOf.delete(e.id);
      const act = this.effectActive(e.id);
      if (act !== (this.effPrev.get(e.id) ?? false)) {
        this.log('EFFECT', e.id, act ? 'ACTIVE' : 'CLEARED');
        this.effPrev.set(e.id, act);
      }
    }
    for (const a of this.actions) if (this.effectActive(a.effect)) a.apply();
  }

  private firstCauseId(effect: string): string | null {
    let id: string | null = null;
    let bestT = Infinity;
    for (const c of this.causes) {
      if (!this.linked(c.id, effect) || !this.causeActive(c.id)) continue;
      const t = this.activeSince.get(c.id) ?? 0;
      if (id === null || t < bestT) { id = c.id; bestT = t; }
    }
    return id;
  }

  private log(kind: string, id: string, state: string, reason?: string, user?: string): void {
    if (kind === 'CAUSE' && !this.logCauses) return;
    const text = (kind === 'EFFECT' || kind === 'OVERRIDE' || kind === 'RESET' ? this.effects : this.causes).find((x) => x.id === id)?.text ?? id;
    this.logger?.(kind, id, state, text, reason, user);
  }
}

/** vergelijking van een tagwaarde voor een oorzaak uit configuratie */
export function compare(v: number, op: CeOp, ref: number): boolean {
  switch (op) {
    case '>': return v > ref;
    case '>=': return v >= ref;
    case '<': return v < ref;
    case '<=': return v <= ref;
    case '==': return v === ref;
    case '!=': return v !== ref;
  }
}
