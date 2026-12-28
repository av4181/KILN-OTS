/**
 * Geautomatiseerde trainee voor K7: voert per stap de handelingen uit die de gids vraagt (scherm openen, setpoint
 * wijzigen, mode zetten …). Gebruikt om te bewijzen dat de JSON-versie van K7 exact zo verloopt als de TypeScript-versie.
 */
import type { ScenarioEngine, World } from '../../src/training/engine';

export function k7Bot(e: ScenarioEngine): () => void {
  const t: World = e.t;
  const done = new Set<string>();
  let stepId = '';
  let stepT = 0;
  let air0 = 0;
  const ui = (...k: string[]) => k.forEach((x) => (t.notes[`ui:${x}`] = true));
  const once = (key: string, f: () => void) => { if (!done.has(key)) { done.add(key); f(); } };
  return () => {
    const i = e.current;
    const s = e.def.actions[i];
    if (!s) return;
    if (s.id !== stepId) { stepId = s.id; stepT = 0; } else stepT += 0.5;
    const pid = (tag: string) => t.plant.pid(tag);
    switch (s.id) {
      case 'feed': ui('opened:display:FEED', 'opened:trend:FEED'); break;
      case 'waste': ui('opened:fuels', 'opened:trend:AIR', 'opened:trend:DRUM'); break;
      case 'kiln': ui('opened:display:KILN', 'opened:faceplate:FICAS-02001', 'opened:trend:KILN'); break;
      case 'airup':
        once('airup1', () => { air0 = pid('FICAS-02001').sp; pid('FICAS-02001').setMode('AUTO'); });
        if (stepT >= 1) once('airup2', () => pid('FICAS-02001').setSp(air0 + 2500));
        break;
      case 'airdown': once('airdown', () => pid('FICAS-02001').setSp(air0 - 2500)); break;
      case 'aircas': once('aircas', () => pid('FICAS-02001').setMode('CAS')); break;
      case 'scc': ui('opened:display:SCC', 'opened:faceplate:AIC-04001', 'opened:trend:SCC'); break;
      case 'sccair':
        once('sccair1', () => pid('AIC-04001').setMode('MAN'));
        if (stepT >= 1) once('sccair2', () => pid('AIC-04001').setOut(60));
        break;
      case 'sccauto': once('sccauto', () => pid('AIC-04001').setMode('AUTO')); break;
      case 'boiler': ui('opened:display:BOILER', 'opened:trend:DRUM', 'opened:trend:BOILER'); break;
      case 'export': ui('opened:faceplate:PIC-08008'); break;
      case 'drumsp': once('drumsp', () => pid('PICAS-08001B').setSp(37.5)); break;
      case 'drumback': once('drumback', () => pid('PICAS-08001B').setSp(39.5)); break;
      case 'soot':
        once('soot1', () => t.plant.dc('XV-08005').setSp(1));
        if (stepT >= 90) once('soot2', () => t.plant.dc('XV-08005').setSp(0));
        break;
      case 'steamt': ui('opened:faceplate:TIC-08012', 'opened:faceplate:FIC-07001'); e.confirm('steamt'); break;
      case 'quench': ui('opened:display:QUENCH', 'opened:faceplate:LIAS-09001', 'opened:trend:QUENCH'); e.confirm('quench'); break;
      case 'reactor': ui('opened:display:REACTOR', 'opened:trend:EMIS', 'opened:faceplate:AIC-16030'); break;
      case 'lime': once('lime', () => pid('AIC-16030').setSp(30)); break;
      case 'limeback': once('limeback', () => pid('AIC-16030').setSp(50)); break;
      case 'bhf': ui('opened:display:BHF', 'opened:faceplate:PDIS-11007', 'opened:display:BHFCLEAN'); break;
      case 'clean': once('clean', () => t.fgtu.cleaning.initiate()); break;
      case 'scrub': ui('opened:display:SCRUBBER', 'opened:faceplate:AICA-12004', 'opened:faceplate:AIC-12002', 'opened:trend:SCRUB'); break;
      case 'ph': once('ph', () => pid('AICA-12004').setSp(7.5)); break;
      case 'phback': once('phback', () => pid('AICA-12004').setSp(7.0)); break;
      case 'spui': once('spui', () => pid('AIC-12002').setSp(50)); break;
      case 'spuiback': once('spuiback', () => pid('AIC-12002').setSp(80)); break;
      case 'idf': ui('opened:display:IDF', 'opened:faceplate:PIC-02006', 'opened:trend:DRAFT'); break;
      case 'draft': once('draft', () => pid('PIC-02006').setSp(-2)); break;
      case 'draftback': once('draftback', () => pid('PIC-02006').setSp(-1)); break;
    }
  };
}
