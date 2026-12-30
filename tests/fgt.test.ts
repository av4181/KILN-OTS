/**
 * Rookgasreiniging (FGT) – fysica per apparaat en de keten als geheel, referentie referentie (de FGT-specificatie).
 */
import { describe, expect, it } from 'vitest';
import {
  Baghouse, DryReactor, FgtTrain, GasCoolingTower, PLANT_FGT, WetScrubber, elements, emission, emptyStream, fromEmission,
  pKw, quenchWater, speciate, zeroLiquor,
} from '../src/model/process';
import { I, MW } from '../src/model/process/thermo/thermo';
import { PulseSequencer } from '../src/model/control/pulseSequencer';
import { loops, refInlet } from './helpers/fgtLoops';

const C = PLANT_FGT;
const gas = (nm3h: number, t: number, x: Record<string, number>, p = 1.0) => {
  const s = emptyStream(t, p);
  const k = nm3h / 3600 / 22.414;
  for (const [sp, f] of Object.entries(x)) s.n[(I as Record<string, number>)[sp]] = k * f;
  return s;
};
/** referentie tabel 4–6: GCT-uitlaat nominaal (195 °C, 49 875 Nm³/h) */
const gctOutlet = () => {
  const s = gas(49875, 195, { N2: 0.668, O2: 0.079, CO2: 0.061, H2O: 0.187 }, 0.995);
  s.n[I.HCl] = fromEmission(s, 3723) / MW.HCl;
  s.n[I.SO2] = fromEmission(s, 6037) / MW.SO2;
  s.n[I.HF] = fromEmission(s, 254) / MW.HF;
  s.tr.HBr = fromEmission(s, 139) / 80.912;
  s.tr.SO3 = fromEmission(s, 100) / 80.063;
  s.s.ash = fromEmission(s, 3000);
  return s;
};

describe('FGT: stroom en emissies', () => {
  it('mg/Nm³ droog bij referentie-O2 heen en terug', () => {
    const s = gctOutlet();
    // de zuren zelf veranderen het droge volume een fractie → binnen 1 %
    expect(Math.abs(emission(s, 'HCl') / 3723 - 1)).toBeLessThan(0.01);
    expect(Math.abs(emission(s, 'SO2') / 6037 - 1)).toBeLessThan(0.01);
    // 11 % O2-referentie is lager dan 7 %
    expect(emission(s, 'HCl', 0.11)).toBeLessThan(emission(s, 'HCl', 0.07));
  });
});

describe('FGT: gaskoeltoren', () => {
  it('waterbehoefte zoals Calculation_quenchwater (17 000 Nm³/h, 300 → 140 °C: 1368 kg/h)', () => {
    const g = gas(17000, 300, { N2: 0.72, O2: 0.08, CO2: 0.07, H2O: 0.13 });
    expect(quenchWater(g, 140, 15, 180.6 / 3600, 15) * 3600).toBeGreaterThan(1368 * 0.95);
    expect(quenchWater(g, 140, 15, 180.6 / 3600, 15) * 3600).toBeLessThan(1368 * 1.05);
  });

  const run = (alr: number, s = 600) => {
    const t = new GasCoolingTower(C.gct);
    t.init(195, 190);
    const g = refInlet();
    const w = quenchWater(g, 195, 20, C.gct.alrRef * 0.65);
    for (let l = 0; l < 4; l++) { t.inputs.lanceWater[l] = w / 4; t.inputs.lanceAir[l] = (alr * w) / 4; }
    for (let k = 0; k < s; k++) t.step(1, g);
    return t;
  };

  it('referentie nominaal: 300 → 195 °C, v < 2 m/s, ≥ 12 s, D32 < 50 µm, alles verdampt binnen enkele meters', () => {
    const t = run(C.gct.alrRef);
    expect(t.out.tOut).toBeGreaterThan(190);
    expect(t.out.tOut).toBeLessThan(200);
    expect(t.out.velocity).toBeLessThan(2);
    expect(t.out.residence).toBeGreaterThan(12);
    expect(t.out.d32[0]).toBeLessThan(50);
    expect(t.out.wetBottom).toBe(0);
    expect(t.out.evapHeight).toBeLessThan(6);
    expect(t.out.dp).toBeLessThan(400);
  });

  it('te weinig verstuivingslucht: grove druppels → natte bodem', () => {
    const t = run(0.02, 300);
    expect(t.out.d32[0]).toBeGreaterThan(150);
    expect(t.out.wetBottom).toBeGreaterThan(0.01);
  });
});

describe('FGT: droge reactor + doekenfilter', () => {
  const dry = (limeKgH: number, bicKgH: number, hours = 3) => {
    const r = new DryReactor(C.reactor);
    const b = new Baghouse(C.baghouse);
    b.init(190);
    const seq = new PulseSequencer({ compartments: 6, rows: 12, dpStart: 1500, dpStop: 1300, spacing: 10, interval: 1800 }, (c, k) => b.pulse(c, k), () => b.out.dp, (c) => b.compartmentsInService[c]);
    r.inputs.lime = limeKgH / 3600; r.inputs.bicarb = bicKgH / 3600; r.inputs.airLime = 0.12; r.inputs.airBicarb = 0.15;
    const g = gctOutlet();
    let o = g;
    let hcl = 0, so2 = 0, n = 0;
    for (let t = 0; t < hours * 3600; t++) {
      o = b.step(1, r.step(1, g));
      seq.step(1);
      if (t > (hours - 1) * 3600) { hcl += emission(o, 'HCl'); so2 += emission(o, 'SO2'); n++; }
    }
    return { r, b, g, o, hcl: hcl / n, so2: so2 / n, seq };
  };

  it('bicarbonaat NSR ≈ 1,15: ≥ 90 % HCl en SO2 (referentie: droge trap 90 %)', () => {
    const d = dry(60, 1000);
    expect(d.r.out.sr.soda).toBeGreaterThan(1.0);
    expect(d.r.out.sr.soda).toBeLessThan(1.25);
    expect(d.hcl).toBeLessThan(0.1 * 3723);
    expect(d.so2).toBeLessThan(0.1 * 6037);
    expect(d.r.out.residence).toBeGreaterThan(2);
  });

  it('alleen kalk (SR ≈ 2): HCl goed, SO2 slecht – typisch voor kalk bij 190 °C', () => {
    const d = dry(800, 0);
    expect(d.r.out.sr.lime).toBeGreaterThan(1.7);
    expect(d.hcl).toBeLessThan(0.1 * 3723);
    expect(d.so2).toBeGreaterThan(0.4 * 6037);
  });

  it('elementbalans sluit (Cl, S, F, Br, Na): ∫in = ∫uit + koek + trechters', () => {
    const r = new DryReactor(C.reactor);
    const b = new Baghouse(C.baghouse);
    b.init(190);
    b.inputs.discharge.fill(false);
    r.inputs.lime = 60 / 3600; r.inputs.bicarb = 1000 / 3600; r.inputs.airLime = 0.12; r.inputs.airBicarb = 0.15;
    const g = gctOutlet();
    const acc = { inn: { Cl: 0, S: 0, F: 0, Br: 0, Na: 0 }, out: { Cl: 0, S: 0, F: 0, Br: 0, Na: 0 } };
    for (let t = 0; t < 1800; t++) {
      const a = r.step(1, g);
      if (t % 300 === 299) b.pulse((t / 300) % 6 | 0, 0);
      const o = b.step(1, a);
      const ei = elements(g), eo = elements(o);
      for (const k of Object.keys(acc.inn) as (keyof typeof acc.inn)[]) { acc.inn[k] += ei[k]; acc.out[k] += eo[k]; }
      acc.inn.Na += (1000 / 3600) * C.reactor.purityBicarb / 84.007;
    }
    const cake = b.cakeTotal, hop = b.residue;
    const both = Object.fromEntries(Object.keys(cake).map((k) => [k, (cake as Record<string, number>)[k] + (hop as Record<string, number>)[k]]));
    const st = elements({ ...emptyStream(), s: both } as never);
    for (const k of ['Cl', 'S', 'F', 'Br', 'Na'] as const) {
      const lhs = acc.inn[k], rhs = acc.out[k] + st[k];
      expect(Math.abs(lhs - rhs) / lhs).toBeLessThan(0.01);
    }
  });

  it('filter: ΔP-zaagtand tussen 1300 en 1500 Pa, ≤ 0,6 m/min nominaal en ≤ 0,8 met één compartiment uit, stof < 6 mg', () => {
    const d = dry(60, 950, 2);
    expect(d.seq.pulses).toBeGreaterThan(10);
    expect(d.b.out.dp).toBeGreaterThan(1100);
    expect(d.b.out.dp).toBeLessThan(1700);
    expect(d.b.out.velocity).toBeLessThan(0.6);
    expect(emission(d.o, 'dust')).toBeLessThan(6);
    d.b.inputs.inlet[0] = false;
    d.b.step(1, d.r.step(1, d.g));
    expect(d.b.out.velocity).toBeLessThan(0.8);
    expect(d.b.out.qComp[0]).toBe(0);
  });

  it('flowverdeling: een pas gereinigde rij krijgt meer gas; gescheurde zak verhoogt de stofemissie', () => {
    const d = dry(60, 950, 1);
    const b: Baghouse = d.b;
    const w0 = b.w(1, 0);
    b.pulse(1, 0);
    expect(b.w(1, 0)).toBeLessThan(w0);
    const dust0 = emission(b.step(1, d.r.step(1, d.g)), 'dust');
    b.inputs.leak[2] = 0.02;
    const dust1 = emission(b.step(1, d.r.step(1, d.g)), 'dust');
    expect(dust1).toBeGreaterThan(dust0 * 5);
  });
});

describe('FGT: waterchemie', () => {
  it('pH van zuiver water, NaOH, NaCl; pKw daalt met de temperatuur', () => {
    expect(speciate(zeroLiquor(), 25).pH).toBeCloseTo(7, 1);
    expect(speciate({ ...zeroLiquor(), Na: 0.01 }, 25).pH).toBeCloseTo(12, 1);
    expect(speciate({ ...zeroLiquor(), Na: 0.5, Cl: 0.5 }, 25).pH).toBeCloseTo(7, 1);
    expect(pKw(333.15)).toBeCloseTo(13.02, 1);
  });
  it('SO2-evenwichtsdruk zakt sterk met de pH (sulfiet/bisulfiet)', () => {
    const base = { ...zeroLiquor(), S4: 0.01, Cl: 0.2 };
    const lo = speciate({ ...base, Na: 0.2 + 0.005 }, 60);
    const hi = speciate({ ...base, Na: 0.2 + 0.018 }, 60);
    expect(hi.pH).toBeGreaterThan(lo.pH);
    expect(hi.pSO2).toBeLessThan(lo.pSO2 / 10);
  });
  it('geleidbaarheid stijgt met het zoutgehalte; redox daalt met bisulfiet', () => {
    expect(speciate({ ...zeroLiquor(), Na: 0.5, Cl: 0.5 }, 60).kappa).toBeGreaterThan(speciate({ ...zeroLiquor(), Na: 0.1, Cl: 0.1 }, 60).kappa);
    expect(speciate({ ...zeroLiquor(), Na: 0.02, S4: 0.01 }, 60).orp).toBeLessThan(speciate({ ...zeroLiquor(), Na: 0.002, S4: 0.001 }, 60).orp);
  });
});

describe('FGT: verzadigingsquench en polishing scrubber', () => {
  const mk = () => {
    const s = new WetScrubber(C.scrubber);
    s.init(62, { Na: 0.3, Cl: 0.3 });
    s.inputs.quenchFlow = 16; s.inputs.scrubberFlow = 56;
    return s;
  };
  const feed = () => {
    const g = gas(52000, 185, { N2: 0.668, O2: 0.079, CO2: 0.061, H2O: 0.187 }, 0.99);
    g.n[I.HCl] = fromEmission(g, 370) / MW.HCl;
    g.n[I.SO2] = fromEmission(g, 600) / MW.SO2;
    return g;
  };
  it('koelt naar de adiabatische verzadiging (~60–68 °C) met recirculatie > 10× de verdamping', () => {
    const s = mk();
    let o = feed();
    for (let k = 0; k < 3600; k++) { s.inputs.naoh = s.out.pH < 7 ? 0.5 : 0; o = s.step(1, feed()); }
    expect(s.out.tOut).toBeGreaterThan(58);
    expect(s.out.tOut).toBeLessThan(70);
    expect(s.cfg.quench.lRef).toBeGreaterThan(10 * s.out.evaporation);
    expect(s.out.flooding).toBeLessThan(0.75);
    expect(emission(o, 'HCl')).toBeLessThan(7);
  });
  it('SO2-verwijdering is beter bij pH 7 dan bij pH 4', () => {
    const run = (pH: number) => {
      const s = mk();
      let o = feed();
      for (let k = 0; k < 2400; k++) { s.inputs.naoh = s.out.pH < pH ? 1 : 0; o = s.step(1, feed()); }
      return emission(o, 'SO2');
    };
    expect(run(7)).toBeLessThan(run(4) / 3);
  });
  it('recirculatie weg: heet gas op de FRP-scrubber (> 95 °C)', () => {
    const s = mk();
    for (let k = 0; k < 600; k++) s.step(1, feed());
    s.inputs.quenchFlow = 0; s.inputs.scrubberFlow = 0;
    for (let k = 0; k < 60; k++) s.step(1, feed()); // natte wanden houden de quench ~15 s nat
    expect(s.out.tQuenchOut).toBeGreaterThan(C.scrubber.quench.frpMax);
  });
});

describe('FGT: keten referentie', () => {
  it('met eenvoudige regelkringen (en 5 kg/h actieve kool) haalt de keten de referentie-emissiegrenzen', () => {
    const t = new FgtTrain(C);
    const L = loops(t);
    t.gct.init(195, 190); t.baghouse.init(185); t.scrubber.init(62, { Na: 0.3, Cl: 0.3 });
    const g = refInlet();
    const avg: Record<string, number> = { HCl: 0, SOx: 0, HF: 0, HBr: 0, dust: 0, PCDD: 0, Hg: 0 };
    let n = 0;
    for (let s = 0; s < 3 * 3600; s++) {
      t.step(1, { ...g, n: g.n, tr: { ...g.tr, SO3: 0 }, s: { ...g.s } } as never);
      L.step(1);
      if (s > 2 * 3600) { const e = t.emissions('stack'); for (const k of Object.keys(avg)) avg[k] += e[k as keyof typeof e]; n++; }
    }
    for (const k of Object.keys(avg)) avg[k] /= n;
    expect(avg.HCl).toBeLessThan(C.limits.HCl);
    expect(avg.SOx).toBeLessThan(C.limits.SOx);
    expect(avg.HF).toBeLessThan(C.limits.HF);
    expect(avg.dust).toBeLessThan(C.limits.dust);
    // actieve kool 5 kg/h: dioxines < 0,1 ng I-TEQ/Nm³, Hg < 0,05 mg/Nm³
    expect(avg.PCDD).toBeLessThan(0.1);
    expect(avg.Hg).toBeLessThan(0.05);
    expect(t.gct.out.tOut).toBeGreaterThan(185);
    expect(t.gct.out.tOut).toBeLessThan(205);
    expect(t.scrubber.out.pH).toBeGreaterThan(6.2);
    expect(t.scrubber.out.pH).toBeLessThan(8);
    expect(t.dp).toBeGreaterThan(2500);
    expect(t.dp).toBeLessThan(6000);
  }, 120000);
});

describe('scrubber – wasvloeistof en sulfietoxidatie', () => {
  it('liquorProps: dichtheid en wateractiviteit stijgen resp. dalen met het zoutgehalte', async () => {
    const { liquorProps } = await import('../src/model/process/fgt/scrubber');
    const clean = liquorProps({ Na: 0, Cl: 0, Br: 0, F: 0, S4: 0, S6: 0, C: 0 }, 20);
    expect(clean.rho).toBeCloseTo(998.2, 0);
    expect(clean.aw).toBe(1);
    const salty = liquorProps({ Na: 1, Cl: 1, Br: 0, F: 0, S4: 0, S6: 0, C: 0 }, 20); // 1 mol/kg NaCl ≈ 5,5 %
    expect(salty.rho).toBeGreaterThan(1035);
    expect(salty.rho).toBeLessThan(1042);
    expect(salty.aw).toBeGreaterThan(0.955);
    expect(salty.aw).toBeLessThan(0.975);
  });
  it('oxidatie is begrensd: bij veel sulfiet blijft ze onder r_max', async () => {
    const { WetScrubber } = await import('../src/model/process/fgt/scrubber');
    const { PLANT_FGT } = await import('../src/model/process/fgt/projects');
    const sc = new WetScrubber(PLANT_FGT.scrubber);
    sc.init(60, { Na: 1.5, S4: 1 });
    const g = refInlet();
    g.t = 60;
    sc.step(1, g);
    expect(sc.out.oxidation).toBeGreaterThan(0.95 * PLANT_FGT.scrubber.ox.max);
    expect(sc.out.oxidation).toBeLessThanOrEqual(PLANT_FGT.scrubber.ox.max);
    sc.init(60, { Na: 0.01, S4: 0.002 });
    sc.step(1, g);
    // weinig sulfiet: r = r_max·S/(K_s + S) ≈ 0,09·0,002/0,022 ≈ 0,008 mol/s
    expect(sc.out.oxidation).toBeGreaterThan(0.005);
    expect(sc.out.oxidation).toBeLessThan(0.012);
  });
});

describe('EV-cooler: verstuivingslucht van de lansen', () => {
  it('kritisch boven ± 0,9 barg, subkritisch daaronder en nul bij 0 barg', async () => {
    const { QuenchWaterSystem } = await import('../src/model/process/fgt/quenchWater');
    const { PLANT_FGT: P } = await import('../src/model/process/fgt/projects');
    const q = new QuenchWaterSystem(P.quenchWater);
    q.inputs.tcv.fill(0.4);
    const air = (barg: number): number => { q.inputs.airSet = barg; q.step(1, 0, zeroLiquor(), 20); return q.out.air[0]; };
    const nom = air(P.quenchWater.airNom);
    expect(nom).toBeCloseTo(P.quenchWater.airPerLance, 6);
    expect(air(1) / nom).toBeCloseTo(2.01 / 5.0, 2); // kritisch: ∝ p_abs
    expect(air(0.3)).toBeLessThan(0.3 * nom);
    expect(air(0.3)).toBeGreaterThan(0.1 * nom);
    expect(air(0)).toBe(0);
  });
});

describe('kalksilo: bodemvibrator M-16020', () => {
  it('bij volle kalkdosering geen aan/uit op het laagniveau en geen thermische trip', async () => {
    const { buildKilnWorld } = await import('../src/controller/kilnWorld');
    const w = buildKilnWorld('hot');
    const p = w.plant, L = w.fgt.lime, el = w.el.motors.get('M-16020')!;
    const u = w.k.fuels.get('SW1').spec.ultimate!;
    w.k.fuels.update('SW1', { ultimate: { ...u, Cl: u.Cl * 6, S: u.S * 4, C: u.C - (5 * u.Cl + 3 * u.S) } });
    L.init(L.out.siloKg, 0.3); // trechter bijna op het laagniveau
    let starts = 0, prev = false;
    for (let t = 0; t < 2400; t++) {
      p.tick(1);
      const on = p.dc('M-16020').position > 0.5;
      if (on && !prev) starts++;
      prev = on;
    }
    expect(p.ai('FI-16021').pv).toBeGreaterThan(250); // kalk op of bij het maximum
    expect(starts).toBeGreaterThan(0);
    expect(starts).toBeLessThan(15); // was ± 4 per minuut
    expect(el.trip).toBeNull();
    expect(L.out.hopperPct).toBeGreaterThan(15);
  }, 300000);
});
