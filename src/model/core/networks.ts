/**
 * Druk-debietnetwerken (handleiding 4.13, 5.5; K-Spice PressureFlowNetwork): elk netwerk lost de druk in zijn knopen
 * simultaan op (Newton-Raphson met line search). Hier worden de netwerken van het model geregistreerd zodat hun
 * convergentie zichtbaar is (Overview | P/F Networks) en niet-convergentie gemeld wordt (Runtime error message options).
 */

/** instellingen van de niet-lineaire solver (K-Spice PressureFlowNetwork, categorie NonLinearSolver en LineSearch) */
export interface SolverSettings {
  /** maximaal aantal Newton-iteraties per tijdstap */
  maxIterations: number;
  /** tolerantie op het grootste massabalansresidu per knoop [kg/s] */
  tolerance: number;
  /** maximale drukverandering per iteratie [Pa] */
  maxStep: number;
  /** drukgrenzen [Pa abs] */
  minPressure: number;
  maxPressure: number;
  /** line search: minimale relatieve afname (α) en maximaal aantal terugstappen */
  alpha: number;
  maxBacktracks: number;
}

export const DEFAULT_SOLVER: SolverSettings = {
  maxIterations: 25,
  tolerance: 1e-4,
  maxStep: 300,
  minPressure: 5e4,
  maxPressure: 5e6,
  alpha: 1e-4,
  maxBacktracks: 6,
};

/** toestand van een netwerk na de laatste tijdstap (PressNet custom panel) */
export interface NetworkReport {
  readonly name: string;
  readonly nodeCount: number;
  readonly elementCount: number;
  /** iteraties in de laatste tijdstap, grootste residu [kg/s], knoop met het grootste residu */
  readonly iterations: number;
  readonly residual: number;
  readonly worstNode: string | null;
  readonly converged: boolean;
  /** aantal tijdstappen zonder convergentie sinds de start, en aantal terugstappen (line search) in de laatste stap */
  readonly failures: number;
  readonly backtracks: number;
  readonly settings: SolverSettings;
}

export interface NonConvergence {
  network: string;
  residual: number;
  worstNode: string | null;
  iterations: number;
}

/** register van alle netwerken in het model */
export class NetworkRegistry {
  private nets: NetworkReport[] = [];
  /** wordt opgeroepen bij elke tijdstap zonder convergentie */
  readonly listeners: ((e: NonConvergence) => void)[] = [];
  add(n: NetworkReport): void {
    if (!this.nets.includes(n)) this.nets.push(n);
  }
  list(): readonly NetworkReport[] {
    return this.nets;
  }
  report(e: NonConvergence): void {
    for (const f of this.listeners) f(e);
  }
}
