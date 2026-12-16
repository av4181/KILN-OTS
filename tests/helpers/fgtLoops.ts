/** Eenvoudige regelkringen voor de FGT-fysicatests (geen DCS): PI met anti-windup, en een complete set lussen. */
import { PulseSequencer } from '../../src/model/control/pulseSequencer';
import { FgtTrain, emission, emptyStream, fromEmission } from '../../src/model/process';
import { I, MW } from '../../src/model/process/thermo/thermo';

export class PI {
  i = 0;
  constructor(public kp: number, public ti: number, public lo = 0, public hi = 1, public direct = false) {}
  step(dt: number, sp: number, pv: number, ff = 0): number {
    const e = this.direct ? pv - sp : sp - pv;
    const u0 = this.kp * e + this.i + ff;
    if ((u0 < this.hi || e < 0) && (u0 > this.lo || e > 0)) this.i += (this.kp * e * dt) / this.ti;
    return Math.min(this.hi, Math.max(this.lo, this.kp * e + this.i + ff));
  }
}

export interface Loops {
  tGct: PI; bic: PI; ph: PI; lvl: PI; cond: PI; orp: PI; buf: PI; seq: PulseSequencer;
  sp: { carbon: number; tGct: number; sox: number; pH: number; level: number; kappa: number; orp: number; buffer: number; lime: number; recycle: number };
  step(dt: number): void;
}

export function loops(t: FgtTrain): Loops {
  const c = t.cfg;
  const seq = new PulseSequencer({ compartments: c.baghouse.compartments, rows: c.baghouse.rows, dpStart: 1500, dpStop: 1300, spacing: 10, interval: 1800 }, (k, r) => t.baghouse.pulse(k, r), () => t.baghouse.out.dp, (k) => t.baghouse.compartmentsInService[k]);
  const L: Loops = {
    tGct: new PI(0.004, 40, 0, c.gct.lanceWaterMax * c.gct.lances, true),
    bic: new PI(0.00002, 300, 0, 0.35, true),
    ph: new PI(0.15, 300, 0, 1),
    lvl: new PI(2, 600, 0, 1),
    cond: new PI(0.05, 600, 0, 1, true),
    orp: new PI(0.002, 600, 0, 1, true),
    buf: new PI(0.05, 300, 0, 1),
    seq,
    sp: { carbon: 5 / 3600, tGct: 195, sox: 400, pH: 7, level: 1.5, kappa: 60, orp: 150, buffer: 50, lime: 60 / 3600, recycle: 0.5 },
    step(dt: number) {
      const w = L.tGct.step(dt, L.sp.tGct, t.gct.out.tOut);
      const n = c.gct.lances;
      for (let k = 0; k < n; k++) { t.gct.inputs.lanceWater[k] = w / n; t.gct.inputs.lanceAir[k] = (c.gct.alrRef * w) / n; }
      t.reactor.inputs.lime = L.sp.lime;
      t.reactor.inputs.carbon = L.sp.carbon;
      t.reactor.inputs.bicarb = L.bic.step(dt, L.sp.sox, emission(t.at.baghouse, 'SOx', c.inlet.o2Ref));
      t.reactor.inputs.airLime = 0.12; t.reactor.inputs.airBicarb = 0.15;
      const s = t.scrubber;
      s.inputs.quenchFlow = 16; s.inputs.scrubberFlow = 56;
      s.inputs.naoh = L.ph.step(dt, L.sp.pH, s.out.pH);
      s.inputs.makeup = L.lvl.step(dt, L.sp.level, s.out.level);
      s.inputs.blowdown = L.cond.step(dt, L.sp.kappa, s.out.kappa);
      s.inputs.bisulfite = L.orp.step(dt, L.sp.orp, s.out.orp);
      t.buffer.inputs.recycle = L.sp.recycle / c.buffer.recycleMax;
      t.buffer.inputs.makeup = L.buf.step(dt, L.sp.buffer, t.buffer.out.level);
      seq.step(dt);
    },
  };
  return L;
}

/** SANO-nominaal rookgas aan de ketelinlaat (tabel 1–3): 45 337 Nm³/h, 300 °C, HCl/SO2/HF volgens tabel 6 */
export function sanoInlet(t = 300, nm3h = 45337): ReturnType<typeof emptyStream> {
  const s = emptyStream(t, 0.995);
  const k = nm3h / 3600 / 22.414;
  const x: Record<string, number> = { N2: 0.71, O2: 0.08, CO2: 0.067, H2O: 0.138 };
  for (const [sp, f] of Object.entries(x)) s.n[(I as Record<string, number>)[sp]] = k * f;
  s.n[I.HCl] = fromEmission(s, 3723) / MW.HCl;
  s.n[I.SO2] = fromEmission(s, 6037) / MW.SO2;
  s.n[I.HF] = fromEmission(s, 254) / MW.HF;
  return s;
}
