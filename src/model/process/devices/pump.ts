/**
 * Centrifugaalpomp, naar K-Spice CentrifugalPump: pompcurve, NPSH en cavitatie, vermogen en stroom, trilling en
 * lagertemperatuur, met de standaardstoringen slijtage, verstopping, vuile aanzuigzeef en lagerschade.
 *
 * De pomp rekent niet zelf het debiet uit: het hydraulische systeem waarin ze staat (ketelvoeding, wasser, sproeiwater)
 * doet dat al. De pomp levert twee factoren aan dat systeem:
 *   headFactor  vermenigvuldiger op de opvoerhoogte bij nuldebiet (slijtage, cavitatie)
 *   flowFactor  vermenigvuldiger op het debiet voor systemen met een vaste werkpunt-aanname (√(h/(1+verstopping)))
 * en krijgt terug: draait ze, welk debiet, welke NPSH beschikbaar is. Zonder storing en zonder cavitatie zijn beide
 * factoren exact 1, en blijven de trilling en de lagertemperatuur op hun normale waarde.
 *
 *   H(q) = s²·H0·(1 − slijtage) − c·q²            c = (H0 − H_nom)/q_nom²
 *   NPSHr(q) = NPSHr_nom · max(0,3; (q/q_nom)²)     NPSHa,eff = NPSHa − zeefverlies·(q/q_nom)²
 *   cavitatie = clamp((NPSHr − NPSHa,eff)/(0,5·NPSHr), 0, 1)  → opvoerhoogte −60 %, trilling en temperatuur omhoog
 */
import type { MalfunctionDef, Malfunctional } from '../gas/network';

export interface PumpCfg {
  tag: string;
  description?: string;
  /** nominaal debiet [m³/h], opvoerhoogte bij nominaal debiet en bij nuldebiet [m] */
  qNom: number;
  hNom: number;
  hShutoff: number;
  /** vereiste NPSH bij nominaal debiet [m] */
  npshr: number;
  /** rendement bij nominaal debiet */
  eff?: number;
  /** dichtheid [kg/m³] */
  rho?: number;
  /** motorspanning [V] (voor de stroom) */
  volt?: number;
  /** normale trilling in bedrijf [mm/s] en lagertemperatuur in bedrijf [°C] */
  vibNormal?: number;
  bearingNormal?: number;
}

export class CentrifugalPump implements Malfunctional {
  readonly tag: string;
  // ingangen van het systeem (elke stap)
  running = false;
  /** debiet door deze pomp [m³/h] */
  q = 0;
  /** beschikbare NPSH aan de zuigzijde [m] */
  npsha = 10;
  // uitgangen
  headFactor = 1;
  flowFactor = 1;
  head = 0;
  cavitation = 0;
  powerKw = 0;
  current = 0;
  vibration = 0.1;
  bearingT = 25;
  // storingen
  wear = 0;
  clogging = 0;
  strainer = 0;
  bearing = 0;

  constructor(readonly cfg: PumpCfg) {
    this.tag = cfg.tag;
  }

  /** opvoerhoogte bij debiet q [m³/h] en snelheid s (fractie) */
  headAt(q: number, s = 1): number {
    const c = (this.cfg.hShutoff - this.cfg.hNom) / (this.cfg.qNom * this.cfg.qNom);
    return Math.max(0, s * s * this.cfg.hShutoff * (1 - this.wear) * (1 - 0.6 * this.cavitation) - c * q * q);
  }

  /** tijdconstante van de cavitatie [s]: de pomp zakt naar het werkpunt waar NPSHa en NPSHr elkaar raken */
  static readonly TAU_CAV = 10;

  /** dt = 0: cavitatie meteen op haar evenwichtswaarde (systemen zonder terugkoppeling van het debiet) */
  step(dt: number, tAmb = 25): void {
    const c = this.cfg;
    const r = this.q / c.qNom;
    if (this.running) {
      const req = c.npshr * Math.max(0.3, r * r);
      const avail = this.npsha - this.strainer * r * r;
      const target = Math.min(1, Math.max(0, (req - avail) / (0.5 * req)));
      this.cavitation = dt > 0 && target !== this.cavitation ? this.cavitation + (target - this.cavitation) * Math.min(1, dt / CentrifugalPump.TAU_CAV) : target;
      if (this.cavitation < 1e-6 && target === 0) this.cavitation = 0;
    } else this.cavitation = 0;
    const hf = (1 - this.wear) * (1 - 0.6 * this.cavitation);
    this.headFactor = hf;
    this.flowFactor = hf === 1 && this.clogging === 0 ? 1 : Math.sqrt(hf / (1 + this.clogging));
    this.head = this.running ? this.headAt(this.q) : 0;
    const eff = (c.eff ?? 0.65) * (1 - 0.5 * this.wear) * (1 - 0.3 * this.cavitation);
    this.powerKw = this.running ? ((c.rho ?? 1000) * 9.81 * (this.q / 3600) * this.head) / 1000 / Math.max(0.05, eff) : 0;
    this.current = this.running ? (this.powerKw * 1000) / (Math.sqrt(3) * (c.volt ?? 400) * 0.85 * 0.93) : 0;
    const vib0 = c.vibNormal ?? 2.2, bt0 = c.bearingNormal ?? 60;
    this.vibration = this.running ? vib0 + 6 * this.cavitation + 9 * this.bearing + 3 * this.wear : 0.1;
    this.bearingT = this.running ? bt0 + 40 * this.bearing + 10 * this.cavitation : tAmb;
  }

  malfunctions(): MalfunctionDef[] {
    return [
      { id: 'wear', label: 'Slijtage waaier (opvoerhoogte −)', min: 0, max: 0.5, default: 0 },
      { id: 'clogging', label: 'Verstopping pers-/zuigleiding (weerstand ×(1+x))', min: 0, max: 3, default: 0 },
      { id: 'strainer', label: 'Vuile aanzuigzeef (NPSH-verlies bij nominaal debiet)', min: 0, max: 15, default: 0, unit: 'm' },
      { id: 'bearing', label: 'Lagerschade (trilling en temperatuur stijgen)', min: 0, max: 1, default: 0 },
    ];
  }
  setMalfunction(id: string, v: number): void {
    if (id === 'wear') this.wear = Math.min(0.5, Math.max(0, v));
    else if (id === 'clogging') this.clogging = Math.max(0, v);
    else if (id === 'strainer') this.strainer = Math.max(0, v);
    else if (id === 'bearing') this.bearing = Math.min(1, Math.max(0, v));
  }
  getMalfunction(id: string): number {
    return id === 'wear' ? this.wear : id === 'clogging' ? this.clogging : id === 'strainer' ? this.strainer : id === 'bearing' ? this.bearing : 0;
  }
}
