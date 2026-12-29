/**
 * Geautomatiseerde trainee voor K8 (kilngedrag): voert per stap de handelingen uit die de gids vraagt. Bewijst dat elke
 * stap van het scenario in het model haalbaar is en dat een correcte werkwijze geen strafpunten oplevert.
 */
import type { ScenarioEngine, World } from '../../src/training/engine';

export function k8Bot(e: ScenarioEngine): () => void {
  const t: World = e.t;
  const done = new Set<string>();
  let stepId = '';
  let stepT = 0;
  let z3 = 0;
  const ui = (...k: string[]) => k.forEach((x) => (t.notes[`ui:${x}`] = true));
  const once = (key: string, f: () => void) => { if (!done.has(key)) { done.add(key); f(); } };
  const pid = (tag: string) => t.plant.pid(tag);
  return () => {
    const s = e.def.actions[e.current];
    if (!s) return;
    if (s.id !== stepId) { stepId = s.id; stepT = 0; } else stepT += 0.5;
    switch (s.id) {
      case 'read': ui('opened:display:KILN', 'opened:faceplate:SIC-02003', 'opened:trend:KILNBEH'); break;
      case 'where': ui('opened:trend:SHELL', 'opened:trend:ANALYSIS'); e.confirm('where'); break;
      case 'fast':
        once('fast1', () => pid('SIC-02003').setMode('AUTO'));
        if (stepT >= 1) once('fast2', () => pid('SIC-02003').setSp(0.8));
        break;
      case 'slow': once('slow', () => pid('SIC-02003').setSp(0.2)); break;
      case 'cas': once('cas', () => pid('SIC-02003').setMode('CAS')); break;
      case 'drum1':
        ui('opened:trend:PUFF');
        if (stepT >= 2) once('load1', () => t.plant.em('EM-01001').run('LOAD'));
        break;
      case 'drum2':
        once('prep1', () => { pid('PIC-02006').setSp(-2.5); pid('SIC-02003').setMode('AUTO'); });
        if (stepT >= 1) once('prep2', () => pid('SIC-02003').setSp(0.2));
        if (stepT >= 240) once('load2', () => t.plant.em('EM-01001').run('LOAD'));
        break;
      case 'drumback': once('back', () => { pid('PIC-02006').setSp(-1); pid('SIC-02003').setMode('CAS'); }); break;
      case 'wet': ui('opened:trend:AIR'); e.confirm('wet'); break;
      case 'hatch': ui('opened:trend:RAM'); break;
      case 'seal': ui('opened:trend:DRAFT'); e.confirm('seal'); break;
      case 'spot':
        ui('opened:trend:SHELL');
        once('z3', () => { z3 = t.plant.ai('TI-02103').pv; });
        if (t.plant.ai('TI-02103').pv >= z3 + 40) once('lower', () => { t.feedAuto.perHour = 8; });
        break;
      case 'report': e.confirm('report'); break;
    }
  };
}
