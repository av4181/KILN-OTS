import { buildKilnWorld } from '../src/controller/kilnWorld';
const t0 = Date.now();
const w = buildKilnWorld('hot');
console.log('init ms', Date.now() - t0);
const p = w.plant;
const show = (lbl: string) => console.log(lbl, 'step', w.seq.step, w.seq.stepName, 'trip', w.seq.firstOut,
  '| TIA', p.ai('TIA-02001').pv.toFixed(0), 'TICS', p.pid('TICS-04002').pv.toFixed(0), 'out', p.pid('TICS-04002').out.toFixed(0),
  '| LFO', p.ai('FIA-05003').pv.toFixed(0), 'SCC', p.pid('TICAS-04001').pv.toFixed(0), p.ai('FIA-06003').pv.toFixed(0), 'air', p.pid('FICAS-02001').pv.toFixed(0), 'sp', p.pid('FICAS-02001').sp.toFixed(0), 'fic', p.pid('FICAS-02001').out.toFixed(0), 'spd', p.pid('SIC-02002').pv.toFixed(0), 'tcv', (100*w.k.tv2304.pos).toFixed(0),
  '| pK', p.ai('PICS-02001').pv.toFixed(2), 'O2', p.ai('AIAS-08004').pv.toFixed(1),
  '| pushes', w.feed.pushes, 'kg', w.feed.totalKg.toFixed(0), 'em', p.em('EM-01005').state, p.em('EM-01005').stepIndex, p.em('EM-01005').errorText,
  '| flame', w.rk.skid.burner.mainFlame, w.scc.skid.burner.mainFlame, 'hydP', w.feed.hydP.toFixed(0), 'hopper', w.feed.hopperKg.toFixed(0), 'top', w.feed.topKg.toFixed(0));
show('t0');
for (let m = 1; m <= 40; m++) { for (let i = 0; i < 60; i++) p.tick(1); if (m % 5 === 0) show(`t${m}m`); }
const al = [...p.alarms.alarms.values()].filter(a=>a.active).map(a=>a.def.module+':'+a.def.param);
console.log('alarms', al.join(' '));
console.log('ms', Date.now()-t0);
