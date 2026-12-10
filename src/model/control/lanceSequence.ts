/**
 * Sequentie van één vloeistoflans (liquid waste injection), afgeleid van de Europem-sequenties voor ureuminjectie
 * (FD 2181-439-CL-02.7 SCR/SNCR: init → start conditions → verneveling open → doseren → debietregeling vrij →
 * stop debiet → verneveling dicht) en aangevuld voor afvalvloeistoffen:
 *   - blokkleppen (dubbele afsluiting) in plaats van de doseerpomp: de vloeistof komt van de klantgrens (TIALOC/CLIENT);
 *   - na een normale stop wordt de lans met vernevelingslucht doorgeblazen (zoals het "T/N lance purging" in de
 *     M&S BMS-beschrijving §6.2.2); na een geforceerde stop blijft de lans "niet doorgeblazen" tot PURGE;
 *   - vergrendelingen (FD 02.7 §2.4): vrijgave van de kamer/brander, vernevelingslucht laag-laag, noodstop.
 *
 * Stappen
 *   0 INITIALISATIE           blokkleppen dicht, FICA volgt 0, STOP = 0
 *   1 STARTVOORWAARDEN OK     (C1)                       → C2 START
 *   2 VERNEVELING OPEN        XV verneveling open, FIC   → C3 debiet/druk verneveling > L
 *   3 BLOKKLEPPEN OPEN        XV-a + XV-b open           → C4 ZSO beide + aanvoerdruk > L
 *   4 IN DIENST               debietregeling vrij (FICA) → C5 STOP of stopvoorwaarde
 *   5 DEBIET STOPPEN          FICA volgt 0               → C6 debiet < 3 % of 20 s
 *   6 BLOKKLEPPEN DICHT       XV-a + XV-b dicht          → C7 ZSC beide
 *   7 LANS DOORBLAZEN         verneveling blijft open    → C8 timer (30 s)
 *   8 VERNEVELING DICHT       (tenzij de andere lijn van dezelfde lans ze nog nodig heeft) → C9 → 0
 * Geforceerde stop (trip): onmiddellijk naar 0, lans niet doorgeblazen. Opdracht PURGE: 0 → 7 → 8 → 0.
 *
 * De module heeft de interface van een EquipmentModule (commando's START / STOP / FORCED_STOP / PURGE), zodat de
 * bestaande faceplate, EM-gem en training ermee werken.
 */
import type { SimContext } from './context';
import { logChange, logEvent } from './context';
import { EquipmentModule, type EmStep } from './em';
import type { AlarmDef, WriteResult } from './types';

export interface LanceSeqCond { id: string; text: string; active: () => boolean }

export interface LanceSeqIo {
  /** startvoorwaarden (C1) */
  startConds: () => { text: string; ok: boolean }[];
  /** normale stop → stap 5 (met doorblazen) */
  stopConds: LanceSeqCond[];
  /** geforceerde stop → stap 0 (kleppen meteen dicht, lans niet doorgeblazen) */
  tripConds: LanceSeqCond[];
  hasAtom: boolean;
  atomOk: () => boolean;
  blockOpen: () => boolean;
  blockClosed: () => boolean;
  supplyOk: () => boolean;
  flowLow: () => boolean;
  /** omschrijvingen met tags voor de display */
  tags: { atom: string; atomFlow: string; xvA: string; xvB: string; fica: string; supply: string };
  /** uitgangen naar de DCS-modules */
  out: { atom: boolean; block: boolean; service: boolean };
}

export interface LanceSeqCfg { atomTimeout: number; blockTimeout: number; flowStopTime: number; purgeTime: number }
export const LANCE_SEQ_CFG: LanceSeqCfg = { atomTimeout: 30, blockTimeout: 20, flowStopTime: 20, purgeTime: 30 };

export const LANCE_STEP_NAMES: Record<number, string> = {
  0: 'INITIALISATIE', 1: 'STARTVOORWAARDEN OK', 2: 'VERNEVELING OPEN', 3: 'BLOKKLEPPEN OPEN', 4: 'IN DIENST – DEBIETREGELING VRIJ',
  5: 'DEBIET STOPPEN', 6: 'BLOKKLEPPEN DICHT', 7: 'LANS DOORBLAZEN', 8: 'VERNEVELING DICHT',
};

const NOOP: EmStep[] = [];

export class LanceSequence extends EquipmentModule {
  step = 0;
  /** lans doorgeblazen na het laatste gebruik */
  purged = true;
  firstOut: string | null = null;
  lastReject = '';
  private tripDef: AlarmDef;
  private purgeDef: AlarmDef;

  constructor(ctx: SimContext, tag: string, description: string, unit: string, readonly io: LanceSeqIo, readonly cfg: LanceSeqCfg = LANCE_SEQ_CFG) {
    super(ctx, tag, description, unit, { START: NOOP, STOP: NOOP, FORCED_STOP: NOOP, PURGE: NOOP });
    const base = { module: tag, description, unit, area: ctx.area, node: ctx.node };
    this.tripDef = { ...base, param: 'TRIP', type: 'PROCESS', priority: 'WARNING' };
    this.purgeDef = { ...base, param: 'NOT_PURGED', type: 'PROCESS', priority: 'ADVISORY' };
    this.maxTime = 1e9;
  }

  private get c(): SimContext { return (this as unknown as { ctx: SimContext }).ctx; }
  get stepName(): string { return LANCE_STEP_NAMES[this.step] ?? String(this.step); }
  get startOk(): boolean { return this.io.startConds().every((x) => x.ok); }

  /** transitievoorwaarden zoals in de FD (C1 … C9, C99) met hun actuele toestand */
  get transitions(): { id: string; from: number; to: number; text: string; ok: boolean }[] {
    const io = this.io, t = io.tags;
    const stop = io.stopConds.find((x) => x.active());
    return [
      { id: 'C1', from: 0, to: 1, text: 'Startvoorwaarden OK', ok: this.startOk },
      { id: 'C99', from: 1, to: 0, text: 'Startvoorwaarden niet OK', ok: !this.startOk },
      { id: 'C2', from: 1, to: 2, text: 'START', ok: this.step >= 2 && this.step <= 4 },
      { id: 'C3', from: 2, to: 3, text: io.hasAtom ? `Verneveling ${t.atom} open en ${t.atomFlow} > L` : 'Geen verneveling (pasteus afval)', ok: io.atomOk() },
      { id: 'C4', from: 3, to: 4, text: `${t.xvA} / ${t.xvB} open (ZSO) en ${t.supply} > L`, ok: io.blockOpen() && io.supplyOk() },
      { id: 'C5', from: 4, to: 5, text: `STOP of stopvoorwaarde${stop ? `: ${stop.text}` : ''}`, ok: this.step >= 5 || !!stop },
      { id: 'C6', from: 5, to: 6, text: `${t.fica} debiet < 3 % (of ${this.cfg.flowStopTime} s)`, ok: io.flowLow() },
      { id: 'C7', from: 6, to: 7, text: `${t.xvA} / ${t.xvB} dicht (ZSC)`, ok: io.blockClosed() },
      { id: 'C8', from: 7, to: 8, text: io.hasAtom ? `Doorblazen ${this.cfg.purgeTime} s voorbij` : 'Geen doorblazen (geen verneveling)', ok: this.step === 7 ? this.stepTime >= this.cfg.purgeTime : this.step > 7 },
      { id: 'C9', from: 8, to: 0, text: 'Geen voorwaarde', ok: true },
    ];
  }

  override get stepLabels(): { label: string; status: 'done' | 'active' | 'pending' | 'failed' }[] {
    const order = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    return order.map((n) => ({
      label: `${n} ${LANCE_STEP_NAMES[n]}`,
      status: this.state === 'Failed' && n === 0 ? 'failed' : n === this.step ? 'active' : n < this.step ? 'done' : 'pending',
    }));
  }

  private reject(t: string): WriteResult {
    this.lastReject = t;
    logEvent(this.c, this, 'EVENT', 'COMMAND', 'REJECTED', t);
    return { ok: false, reason: t };
  }
  private goto(n: number): void {
    logEvent(this.c, this, 'EVENT', 'STEP', `${n} ${LANCE_STEP_NAMES[n] ?? ''}`);
    this.step = n;
    this.stepTime = 0;
  }
  private trip(text: string): void {
    if (this.step >= 3 && this.step <= 6) this.purged = false;
    this.firstOut = text;
    logEvent(this.c, this, 'EVENT', 'TRIP', 'FORCED STOP', text);
    this.io.out.block = false;
    this.io.out.service = false;
    this.io.out.atom = false;
    this.state = 'Failed';
    this.error = 1;
    this.errorText = text;
    this.goto(0);
  }

  override run(cmd: string): WriteResult {
    logChange(this.c, this, 'COMMAND', this.target, cmd);
    switch (cmd) {
      case 'START': {
        if (this.step > 1) return this.reject(`Start enkel vanuit stap 0/1 (nu ${this.step} ${this.stepName})`);
        const nok = this.io.startConds().find((x) => !x.ok);
        if (nok) return this.reject(`Startvoorwaarde: ${nok.text}`);
        this.begin(cmd);
        this.firstOut = null;
        this.goto(2);
        return { ok: true };
      }
      case 'STOP':
        if (this.step < 2 || this.step > 4) return this.reject('Lans niet in start/dienst');
        this.begin(cmd);
        this.goto(5);
        return { ok: true };
      case 'FORCED_STOP':
        if (this.step === 0 || this.step === 1) return this.reject('Lans staat al stil');
        this.begin(cmd);
        this.trip('Geforceerde stop (operator)');
        return { ok: true };
      case 'PURGE':
        if (this.step > 1) return this.reject('Doorblazen enkel met de lans buiten dienst (stap 0/1)');
        if (!this.io.hasAtom) return this.reject('Geen vernevelingslucht op deze lans');
        if (this.io.tripConds.some((x) => x.id === 'ESD' && x.active())) return this.reject('Noodstop actief');
        this.begin(cmd);
        this.goto(7);
        return { ok: true };
    }
    return this.reject(`Onbekend commando ${cmd}`);
  }
  private begin(cmd: string): void {
    this.target = cmd;
    this.pv = cmd;
    this.state = 'Running';
    this.time = 0;
    this.error = 0;
    this.errorText = '';
    this.lastReject = '';
  }
  override restart(): WriteResult { return this.run(this.target === 'NONE' ? 'START' : this.target); }
  override hold(msg = 'Operator HOLD'): WriteResult { if (this.step < 2) return { ok: false, reason: 'Lans niet actief' }; this.trip(msg); return { ok: true }; }
  override restartStep(): WriteResult { return { ok: false, reason: 'Niet beschikbaar: gebruik START / PURGE' }; }

  override update(dt: number): void {
    const io = this.io, o = io.out, c = this.cfg;
    this.stepTime += dt;
    this.time += dt;
    // geforceerde stop (vergrendeling) zodra de lans actief is
    if (this.step >= 2 && this.step <= 6) {
      const t = io.tripConds.find((x) => x.active() && !(x.id === 'ATOM' && this.step === 2));
      if (t) this.trip(t.text);
    }
    switch (this.step) {
      case 0:
      case 1:
        o.block = false; o.service = false; o.atom = false;
        if (this.state === 'Running') this.state = 'Idle';
        this.step = this.startOk ? 1 : 0;
        break;
      case 2:
        o.atom = io.hasAtom; o.block = false; o.service = false;
        if (io.atomOk()) this.goto(3);
        else if (this.stepTime > c.atomTimeout) this.trip(`Verneveling ${io.tags.atom} niet bevestigd binnen ${c.atomTimeout} s`);
        break;
      case 3:
        o.atom = io.hasAtom; o.block = true;
        this.purged = false;
        if (io.blockOpen() && io.supplyOk()) { this.goto(4); this.state = 'Complete'; logEvent(this.c, this, 'EVENT', 'COMMAND', 'COMPLETE', 'IN SERVICE'); }
        else if (this.stepTime > c.blockTimeout) this.trip(`Blokkleppen open / aanvoerdruk niet bevestigd binnen ${c.blockTimeout} s`);
        break;
      case 4: {
        o.atom = io.hasAtom; o.block = true; o.service = true;
        const s = io.stopConds.find((x) => x.active());
        if (s) { logEvent(this.c, this, 'EVENT', 'STOP', 'AUTO', s.text); this.target = 'STOP'; this.pv = 'STOP'; this.state = 'Running'; this.goto(5); }
        break;
      }
      case 5:
        o.service = false;
        if (io.flowLow() || this.stepTime >= c.flowStopTime) this.goto(6);
        break;
      case 6:
        o.block = false;
        if (io.blockClosed()) this.goto(io.hasAtom ? 7 : 8);
        else if (this.stepTime > c.blockTimeout) this.trip('Blokkleppen niet dicht (ZSC)');
        break;
      case 7: // doorblazen met vernevelingslucht
        o.block = false; o.service = false; o.atom = true;
        if (this.stepTime >= c.purgeTime) { this.purged = true; logEvent(this.c, this, 'EVENT', 'LANCE', 'PURGED'); this.goto(8); }
        break;
      case 8:
        o.atom = false;
        this.goto(0);
        if (this.state === 'Running') this.state = 'Complete';
        break;
    }
    if (this.state === 'Failed' && this.step <= 1 && this.stepTime > 1e9) this.state = 'Idle';
    this.c.alarms.set(this.tripDef, this.state === 'Failed', `Forced stop: ${this.firstOut ?? ''}`, null);
    this.c.alarms.set(this.purgeDef, !this.purged && this.step <= 1, 'Lance not purged – run PURGE', null);
  }
}
