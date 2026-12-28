/**
 * Functieblokbibliotheek naar de K-Spice "Control" en "Logic" modules (zelfde namen, zelfde gedrag waar zinvol).
 *
 * Een functieblok is gewone data: type, parameters, toestand en uitgangen. Daardoor gaat het vanzelf mee in een
 * snapshot en kan een volledige regelstrategie als JSON beschreven worden (zie diagram.ts).
 *
 * Signalen zijn getallen. Een binair signaal is 1 (waar) of 0 (onwaar); een ingang telt als waar vanaf 0,5.
 * Elke parameter kan ook bedraad worden: een ingang met dezelfde naam als een parameter vervangt die parameter.
 */

export type ParamValue = number | string | boolean | number[];
export type Params = Record<string, ParamValue>;

export interface FbInstance {
  id: string;
  type: string;
  /** parameters (na aanvulling met de standaardwaarden) */
  p: Params;
  /** benoemde ingangen, elke tick door het diagram ingevuld */
  in: Record<string, number>;
  /** variabele ingangen (logische poorten, min/max, stemming …), elke tick ingevuld */
  inv: number[];
  /** uitgangen */
  o: Record<string, number>;
  /** inwendige toestand (timers, latches, filters) */
  s: Record<string, number>;
}

export interface FbSpec {
  /** K-Spice-categorie */
  group: 'Logic' | 'Latch' | 'Timer' | 'Compare' | 'Math' | 'Signal' | 'Select';
  description: string;
  /** benoemde ingangen; ingangen die niet bedraad zijn, krijgen de standaardwaarde */
  inputs: Record<string, number>;
  /** variabel aantal ingangen onder de naam `in` (lijst) */
  variadic?: boolean;
  outputs: string[];
  params: Params;
  exec(f: FbInstance, dt: number): void;
}

const B = (v: boolean): number => (v ? 1 : 0);
const T = (v: number | undefined): boolean => (v ?? 0) >= 0.5;
const num = (f: FbInstance, k: string): number => {
  const w = f.in[k];
  if (w !== undefined) return w;
  const v = f.p[k];
  return typeof v === 'number' ? v : typeof v === 'boolean' ? B(v) : Number(v);
};
const str = (f: FbInstance, k: string): string => String(f.p[k]);
const flag = (f: FbInstance, k: string): boolean => T(num(f, k));
const list = (f: FbInstance, k: string): number[] => {
  const v = f.p[k];
  return Array.isArray(v) ? v : [];
};
/** stijgende flank van een ingang; onthoudt de vorige waarde in s[`prev_${k}`] */
const rising = (f: FbInstance, k: string, v: boolean): boolean => {
  const key = `prev_${k}`;
  const was = T(f.s[key]);
  f.s[key] = B(v);
  return v && !was;
};

/** logische ingangen met optionele inversie per ingang (parameter `invert`: lijst met indices) */
const logicIns = (f: FbInstance): boolean[] => {
  const inv = new Set(list(f, 'invert'));
  return f.inv.map((x, i) => (inv.has(i) ? !T(x) : T(x)));
};
const logicOut = (f: FbInstance, v: boolean): void => {
  f.o.out = B(flag(f, 'invertOutput') ? !v : v);
};
type LogicOp = 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR';
const logic = (op: LogicOp, xs: boolean[]): boolean => {
  const n = xs.filter((x) => x).length;
  switch (op) {
    case 'AND': return xs.length > 0 && n === xs.length;
    case 'OR': return n > 0;
    case 'XOR': return n % 2 === 1;
    case 'NAND': return !(xs.length > 0 && n === xs.length);
    case 'NOR': return n === 0;
  }
};
const gate = (op: LogicOp, description: string): FbSpec => ({
  group: 'Logic', description, inputs: {}, variadic: true, outputs: ['out'], params: { invert: [], invertOutput: false },
  exec: (f) => logicOut(f, logic(op, logicIns(f))),
});

const median = (xs: number[]): number => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
};
const finite = (xs: number[]): number[] => xs.filter((x) => Number.isFinite(x));
const lerpTable = (xs: number[], ys: number[], x: number): number => {
  const n = Math.min(xs.length, ys.length);
  if (n === 0) return NaN;
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < n; i++) {
    if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1] || 1);
  }
  return ys[n - 1];
};

const math1 = (description: string, fn: (x: number) => number): FbSpec => ({
  group: 'Math', description, inputs: { in: 0 }, outputs: ['out'], params: {},
  exec: (f) => { f.o.out = fn(f.in.in); },
});
const mathN = (description: string, fn: (xs: number[]) => number): FbSpec => ({
  group: 'Math', description, inputs: {}, variadic: true, outputs: ['out'], params: {},
  exec: (f) => { f.o.out = fn(f.inv); },
});
const arith = (op: string, a: number, b: number): number => {
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return Math.abs(b) < 1e-12 ? 0 : a / b;
    case '^': return Math.pow(a, b);
    case 'min': return Math.min(a, b);
    case 'max': return Math.max(a, b);
    default: return NaN;
  }
};

/** alle bloktypes; de sleutel is de K-Spice-modulenaam */
export const FB_TYPES: Record<string, FbSpec> = {
  // ------------------------------------------------------------------ logica
  And: gate('AND', 'Waar als alle ingangen waar zijn'),
  Or: gate('OR', 'Waar als minstens één ingang waar is'),
  Xor: gate('XOR', 'Waar bij een oneven aantal ware ingangen (twee ingangen: exclusief of)'),
  Nand: gate('NAND', 'Niet-en'),
  Nor: gate('NOR', 'Niet-of'),
  Invert: {
    group: 'Logic', description: 'Logische inversie', inputs: { in: 0 }, outputs: ['out'], params: {},
    exec: (f) => { f.o.out = B(!T(f.in.in)); },
  },
  LogicOperator: {
    group: 'Logic', description: 'Configureerbare poort: op = AND, OR, XOR, NAND of NOR', inputs: {}, variadic: true,
    outputs: ['out'], params: { op: 'AND', invert: [], invertOutput: false },
    exec: (f) => logicOut(f, logic(str(f, 'op').toUpperCase() as LogicOp, logicIns(f))),
  },

  // ------------------------------------------------------------------ latches
  SetReset: {
    group: 'Latch', description: 'Set/reset-geheugen, set dominant', inputs: { set: 0, reset: 0 }, outputs: ['out'], params: {},
    exec: (f) => {
      if (T(f.in.set)) f.s.q = 1;
      else if (T(f.in.reset)) f.s.q = 0;
      f.o.out = f.s.q ?? 0;
    },
  },
  SetReset2: {
    group: 'Latch', description: 'Set/reset-geheugen, reset dominant', inputs: { set: 0, reset: 0 }, outputs: ['out'], params: {},
    exec: (f) => {
      if (T(f.in.reset)) f.s.q = 0;
      else if (T(f.in.set)) f.s.q = 1;
      f.o.out = f.s.q ?? 0;
    },
  },
  SetResetLatch: {
    group: 'Latch', description: 'Flipflop: elke stijgende flank keert de uitgang om; reset zet op 0', inputs: { in: 0, reset: 0 },
    outputs: ['out'], params: {},
    exec: (f) => {
      if (rising(f, 'in', T(f.in.in))) f.s.q = B(!T(f.s.q));
      if (T(f.in.reset)) f.s.q = 0;
      f.o.out = f.s.q ?? 0;
    },
  },
  DLatch: {
    group: 'Latch', description: 'D-latch: neemt de waarde van d over op de stijgende flank van clk', inputs: { d: 0, clk: 0 },
    outputs: ['out'], params: {},
    exec: (f) => {
      if (rising(f, 'clk', T(f.in.clk))) f.s.q = f.in.d;
      f.o.out = f.s.q ?? 0;
    },
  },

  // ------------------------------------------------------------------ timers (seconden)
  TimerOn: {
    group: 'Timer', description: 'Inschakelvertraging: uitgang waar als de ingang minstens `delay` s waar is', inputs: { in: 0 },
    outputs: ['out', 'elapsed'], params: { delay: 5 },
    exec: (f, dt) => {
      f.s.t = T(f.in.in) ? (f.s.t ?? 0) + dt : 0;
      f.o.elapsed = f.s.t;
      f.o.out = B(T(f.in.in) && f.s.t >= num(f, 'delay') - 1e-9);
    },
  },
  TimerOff: {
    group: 'Timer', description: 'Uitschakelvertraging: uitgang blijft `delay` s waar nadat de ingang wegvalt', inputs: { in: 0 },
    outputs: ['out', 'elapsed'], params: { delay: 5 },
    exec: (f, dt) => {
      if (T(f.in.in)) { f.s.t = 0; f.s.on = 1; }
      else if (T(f.s.on)) { f.s.t = (f.s.t ?? 0) + dt; if (f.s.t >= num(f, 'delay') - 1e-9) f.s.on = 0; }
      f.o.elapsed = f.s.t ?? 0;
      f.o.out = f.s.on ?? 0;
    },
  },
  PulseDuration: {
    group: 'Timer', description: 'Puls van vaste duur op een stijgende flank (niet herstartbaar)', inputs: { in: 0 }, outputs: ['out'],
    params: { duration: 1 },
    exec: (f, dt) => {
      const edge = rising(f, 'in', T(f.in.in));
      if (edge && !T(f.s.on)) { f.s.on = 1; f.s.t = 0; }
      else if (T(f.s.on)) { f.s.t = (f.s.t ?? 0) + dt; }
      if (T(f.s.on) && f.s.t >= num(f, 'duration') - 1e-9) f.s.on = 0;
      f.o.out = f.s.on ?? 0;
    },
  },
  DelayedPulse: {
    group: 'Timer', description: 'Puls van `duration` s, `delay` s na een stijgende flank', inputs: { in: 0 }, outputs: ['out'],
    params: { delay: 1, duration: 1 },
    exec: (f, dt) => {
      if (rising(f, 'in', T(f.in.in)) && !T(f.s.busy)) { f.s.busy = 1; f.s.t = 0; }
      else if (T(f.s.busy)) f.s.t = (f.s.t ?? 0) + dt;
      const t = f.s.t ?? 0, d = num(f, 'delay'), w = num(f, 'duration');
      const on = T(f.s.busy) && t >= d - 1e-9 && t < d + w - 1e-9;
      if (T(f.s.busy) && t >= d + w - 1e-9) f.s.busy = 0;
      f.o.out = B(on);
    },
  },
  Oscillator: {
    group: 'Timer', description: 'Pulstrein: periode `period` s, waarvan `onTime` s waar, zolang enable waar is', inputs: { enable: 1 },
    outputs: ['out'], params: { period: 10, onTime: 1 },
    exec: (f, dt) => {
      if (!T(f.in.enable)) { f.s.t = 0; f.o.out = 0; return; }
      const per = Math.max(num(f, 'period'), 1e-6);
      const t = f.s.t ?? 0;
      f.o.out = B(t < num(f, 'onTime') - 1e-9);
      f.s.t = (t + dt) % per;
    },
  },
  Counter: {
    group: 'Timer', description: 'Pulsteller: telt stijgende flanken; done bij `preset`', inputs: { count: 0, reset: 0 },
    outputs: ['count', 'done'], params: { preset: 1 },
    exec: (f) => {
      if (rising(f, 'count', T(f.in.count))) f.s.n = (f.s.n ?? 0) + 1;
      if (T(f.in.reset)) f.s.n = 0;
      f.o.count = f.s.n ?? 0;
      f.o.done = B(f.o.count >= num(f, 'preset'));
    },
  },
  Timer: {
    group: 'Timer', description: 'Bedrijfsurenteller: telt zolang run waar is; done bij `preset` s', inputs: { run: 0, reset: 0 },
    outputs: ['elapsed', 'done'], params: { preset: 60 },
    exec: (f, dt) => {
      if (T(f.in.reset)) f.s.t = 0;
      else if (T(f.in.run)) f.s.t = (f.s.t ?? 0) + dt;
      f.o.elapsed = f.s.t ?? 0;
      f.o.done = B(f.o.elapsed >= num(f, 'preset') - 1e-9);
    },
  },

  // ------------------------------------------------------------------ vergelijkers
  CompareHigh: {
    group: 'Compare', description: 'Waar als in ≥ limit; terug onwaar onder limit − hysteresis', inputs: { in: 0 }, outputs: ['out'],
    params: { limit: 0, hysteresis: 0 },
    exec: (f) => {
      const x = f.in.in, l = num(f, 'limit');
      f.s.q = B(T(f.s.q) ? x > l - num(f, 'hysteresis') : x >= l);
      f.o.out = f.s.q;
    },
  },
  CompareLow: {
    group: 'Compare', description: 'Waar als in ≤ limit; terug onwaar boven limit + hysteresis', inputs: { in: 0 }, outputs: ['out'],
    params: { limit: 0, hysteresis: 0 },
    exec: (f) => {
      const x = f.in.in, l = num(f, 'limit');
      f.s.q = B(T(f.s.q) ? x < l + num(f, 'hysteresis') : x <= l);
      f.o.out = f.s.q;
    },
  },
  CompareInputs: {
    group: 'Compare', description: 'Vergelijkt a en b: gt, lt en eq (binnen `tolerance`)', inputs: { a: 0, b: 0 },
    outputs: ['gt', 'lt', 'eq'], params: { tolerance: 0 },
    exec: (f) => {
      const d = f.in.a - f.in.b, tol = num(f, 'tolerance');
      f.o.gt = B(d > tol);
      f.o.lt = B(d < -tol);
      f.o.eq = B(Math.abs(d) <= tol);
    },
  },
  AnalogSwitch: {
    group: 'Compare', description: 'Schakelrelais: aan bij in ≥ on, uit bij in ≤ off', inputs: { in: 0 }, outputs: ['out'],
    params: { on: 1, off: 0 },
    exec: (f) => {
      const x = f.in.in;
      if (x >= num(f, 'on')) f.s.q = 1;
      else if (x <= num(f, 'off')) f.s.q = 0;
      f.o.out = f.s.q ?? 0;
    },
  },

  // ------------------------------------------------------------------ rekenkundig
  Add: mathN('Som van de ingangen', (xs) => xs.reduce((a, b) => a + b, 0)),
  Multiply: mathN('Product van de ingangen', (xs) => xs.reduce((a, b) => a * b, 1)),
  Min: mathN('Kleinste ingang (ongeldige ingangen genegeerd)', (xs) => Math.min(...finite(xs))),
  Max: mathN('Grootste ingang (ongeldige ingangen genegeerd)', (xs) => Math.max(...finite(xs))),
  Average: mathN('Gemiddelde (ongeldige ingangen genegeerd)', (xs) => { const v = finite(xs); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN; }),
  Median: mathN('Mediaan, bv. 2oo3-selectie van drie metingen', (xs) => median(finite(xs))),
  Subtract: {
    group: 'Math', description: 'Verschil a − b', inputs: { a: 0, b: 0 }, outputs: ['out'], params: {},
    exec: (f) => { f.o.out = f.in.a - f.in.b; },
  },
  Division: {
    group: 'Math', description: 'a / b; bij b ≈ 0 is de uitgang `zeroValue` en error waar', inputs: { a: 0, b: 1 },
    outputs: ['out', 'error'], params: { zeroValue: 0 },
    exec: (f) => {
      const bad = Math.abs(f.in.b) < 1e-12;
      f.o.out = bad ? num(f, 'zeroValue') : f.in.a / f.in.b;
      f.o.error = B(bad);
    },
  },
  AbsoluteValue: math1('Absolute waarde |in|', Math.abs),
  SquareRoot: math1('√in (negatief → 0), bv. debiet uit drukval', (x) => Math.sqrt(Math.max(0, x))),
  ExponentialFunction: math1('Exponentiële functie e^in', Math.exp),
  Sine: math1('sin(in), in radialen', Math.sin),
  Cosine: math1('cos(in), in radialen', Math.cos),
  Tangent: math1('tan(in), in radialen', Math.tan),
  Limit: {
    group: 'Math', description: 'Begrenzer tussen lo en hi; high/low geven aan dat begrensd wordt', inputs: { in: 0 },
    outputs: ['out', 'high', 'low'], params: { lo: 0, hi: 100 },
    exec: (f) => {
      const lo = num(f, 'lo'), hi = num(f, 'hi'), x = f.in.in;
      f.o.out = Math.min(hi, Math.max(lo, x));
      f.o.high = B(x > hi);
      f.o.low = B(x < lo);
    },
  },
  ArithmeticOperator: {
    group: 'Math', description: 'a op b met op = + − * / ^ min max', inputs: { a: 0, b: 0 }, outputs: ['out'], params: { op: '+' },
    exec: (f) => { f.o.out = arith(str(f, 'op'), f.in.a, f.in.b); },
  },
  MultiArithmeticOperator: {
    group: 'Math', description: 'Past op (+ * min max) toe over alle ingangen', inputs: {}, variadic: true, outputs: ['out'], params: { op: '+' },
    exec: (f) => { f.o.out = f.inv.length ? f.inv.slice(1).reduce((a, b) => arith(str(f, 'op'), a, b), f.inv[0]) : NaN; },
  },
  CurveFit: {
    group: 'Math', description: 'Lineaire interpolatie in een tabel (x, y), bv. een ventilator- of klepkarakteristiek', inputs: { in: 0 },
    outputs: ['out'], params: { x: [0, 100], y: [0, 100] },
    exec: (f) => { f.o.out = lerpTable(list(f, 'x'), list(f, 'y'), f.in.in); },
  },

  // ------------------------------------------------------------------ signaalbewerking
  Parameter: {
    group: 'Signal', description: 'Constante (door de instructeur of operator aan te passen als tag)', inputs: {}, outputs: ['out'],
    params: { value: 0 },
    exec: (f) => { f.o.out = num(f, 'value'); },
  },
  Ramp: {
    group: 'Signal', description: 'Volgt de ingang met een maximale stijg- en daalsnelheid (EU/s)', inputs: { in: 0 }, outputs: ['out', 'ramping'],
    params: { rateUp: 1, rateDown: 1 },
    exec: (f, dt) => {
      const x = f.in.in;
      if (f.s.init !== 1) { f.s.y = x; f.s.init = 1; }
      const y = f.s.y;
      f.s.y = x > y ? Math.min(x, y + num(f, 'rateUp') * dt) : Math.max(x, y - num(f, 'rateDown') * dt);
      f.o.out = f.s.y;
      f.o.ramping = B(Math.abs(f.s.y - x) > 1e-9);
    },
  },
  RateOfChange: {
    group: 'Signal', description: 'Veranderingssnelheid van de ingang (EU/s), gefilterd met tijdconstante `tau`', inputs: { in: 0 },
    outputs: ['out'], params: { tau: 1 },
    exec: (f, dt) => {
      const x = f.in.in;
      if (f.s.init !== 1 || dt <= 0) { f.s.prev = x; f.s.r = 0; f.s.init = 1; f.o.out = 0; return; }
      const raw = (x - f.s.prev) / dt;
      const tau = num(f, 'tau');
      f.s.r = tau > 0 ? f.s.r + ((raw - f.s.r) * dt) / (tau + dt) : raw;
      f.s.prev = x;
      f.o.out = f.s.r;
    },
  },
  LowPassFilter: {
    group: 'Signal', description: 'Eerste-orde filter met tijdconstante `tau` (s)', inputs: { in: 0 }, outputs: ['out'], params: { tau: 5 },
    exec: (f, dt) => {
      const x = f.in.in;
      if (f.s.init !== 1) { f.s.y = x; f.s.init = 1; }
      const tau = num(f, 'tau');
      f.s.y = tau > 0 ? f.s.y + ((x - f.s.y) * dt) / (tau + dt) : x;
      f.o.out = f.s.y;
    },
  },
  Integrator: {
    group: 'Signal', description: 'Integrator/totalisator: out += gain·in·dt, begrensd tussen lo en hi', inputs: { in: 0, reset: 0 },
    outputs: ['out'], params: { gain: 1, lo: -1e30, hi: 1e30, init: 0 },
    exec: (f, dt) => {
      if (f.s.init !== 1 || T(f.in.reset)) { f.s.y = num(f, 'init'); f.s.init = 1; }
      else f.s.y = Math.min(num(f, 'hi'), Math.max(num(f, 'lo'), f.s.y + num(f, 'gain') * f.in.in * dt));
      f.o.out = f.s.y;
    },
  },
  SampleAndHold: {
    group: 'Signal', description: 'Volgt de ingang; zolang hold waar is, blijft de laatste waarde staan', inputs: { in: 0, hold: 0 },
    outputs: ['out'], params: {},
    exec: (f) => {
      if (!T(f.in.hold) || f.s.init !== 1) { f.s.y = f.in.in; f.s.init = 1; }
      f.o.out = f.s.y;
    },
  },
  TimeStepDelay: {
    group: 'Signal', description: 'Waarde van de ingang één rekenstap eerder', inputs: { in: 0 }, outputs: ['out'], params: {},
    exec: (f) => {
      f.o.out = f.s.init === 1 ? f.s.prev : f.in.in;
      f.s.prev = f.in.in;
      f.s.init = 1;
    },
  },

  // ------------------------------------------------------------------ selectie
  Switch: {
    group: 'Select', description: 'sel onwaar → a, sel waar → b', inputs: { sel: 0, a: 0, b: 0 }, outputs: ['out'], params: {},
    exec: (f) => { f.o.out = T(f.in.sel) ? f.in.b : f.in.a; },
  },
  SelectInput: {
    group: 'Select', description: 'Keuze tussen twee ingangen (zoals Switch)', inputs: { sel: 0, a: 0, b: 0 }, outputs: ['out'], params: {},
    exec: (f) => { f.o.out = T(f.in.sel) ? f.in.b : f.in.a; },
  },
  SelectParameter: {
    group: 'Select', description: 'Keuze tussen parameters a en b', inputs: { sel: 0 }, outputs: ['out'], params: { a: 0, b: 1 },
    exec: (f) => { f.o.out = T(f.in.sel) ? num(f, 'b') : num(f, 'a'); },
  },
  SelectParameterOrInput: {
    group: 'Select', description: 'sel onwaar → ingang, sel waar → parameter value', inputs: { sel: 0, in: 0 }, outputs: ['out'],
    params: { value: 0 },
    exec: (f) => { f.o.out = T(f.in.sel) ? num(f, 'value') : f.in.in; },
  },
  SelectSwitch: {
    group: 'Select', description: 'Hoog-, laag- of handselectie uit n ingangen (mode HIGH, LOW of MAN met index)', inputs: {},
    variadic: true, outputs: ['out', 'selected'], params: { mode: 'HIGH', index: 0 },
    exec: (f) => {
      const xs = f.inv;
      const mode = str(f, 'mode').toUpperCase();
      let k = 0;
      if (mode === 'MAN') k = Math.max(0, Math.min(xs.length - 1, Math.round(num(f, 'index'))));
      else xs.forEach((x, i) => { if (Number.isFinite(x) && (!Number.isFinite(xs[k]) || (mode === 'LOW' ? x < xs[k] : x > xs[k]))) k = i; });
      f.o.out = xs.length ? xs[k] : NaN;
      f.o.selected = k;
    },
  },
  SplitRange: {
    group: 'Select', description: 'Split-range: ingang 0–100 % verdeeld over uitgangen a en b, elk met een eigen bereik', inputs: { in: 0 },
    outputs: ['a', 'b'], params: { aLo: 0, aHi: 50, bLo: 50, bHi: 100, aReverse: false, bReverse: false },
    exec: (f) => {
      const map = (lo: number, hi: number, rev: boolean): number => {
        const y = Math.min(100, Math.max(0, ((f.in.in - lo) / (hi - lo || 1)) * 100));
        return rev ? 100 - y : y;
      };
      f.o.a = map(num(f, 'aLo'), num(f, 'aHi'), flag(f, 'aReverse'));
      f.o.b = map(num(f, 'bLo'), num(f, 'bHi'), flag(f, 'bReverse'));
    },
  },
  VotingLogic: {
    group: 'Select',
    description:
      'M-uit-N-stemming. Met `limit` worden analoge kanalen vergeleken (high = true: ≥ limit, anders ≤ limit). ' +
      'Een kanaal buiten [badLo, badHi] of NaN is slecht: badMode TRIP telt het als stem, IGNORE verlaagt N en M (2oo3 → 1oo2).',
    inputs: {}, variadic: true, outputs: ['out', 'votes', 'bad'],
    params: { m: 2, limit: NaN, high: true, badLo: -1e30, badHi: 1e30, badMode: 'IGNORE' },
    exec: (f) => {
      const lim = num(f, 'limit'), hi = flag(f, 'high'), lo = num(f, 'badLo'), up = num(f, 'badHi');
      const trip = str(f, 'badMode').toUpperCase() === 'TRIP';
      let votes = 0, bad = 0;
      for (const x of f.inv) {
        if (!Number.isFinite(x) || x < lo || x > up) { bad++; if (trip) votes++; continue; }
        const v = Number.isNaN(lim) ? T(x) : hi ? x >= lim : x <= lim;
        if (v) votes++;
      }
      const n = f.inv.length;
      let m = Math.round(num(f, 'm'));
      if (!trip && bad > 0) m = Math.max(1, m - bad);
      f.o.votes = votes;
      f.o.bad = bad;
      f.o.out = B(n - (trip ? 0 : bad) > 0 && votes >= m);
    },
  },
  StartLogic: {
    group: 'Select',
    description: 'Startlogica voor een motor of pomp: start (flank) met vrijgave, stop, trip met vergrendeling tot reset',
    inputs: { start: 0, stop: 0, permit: 1, trip: 0, reset: 0 }, outputs: ['run', 'tripped', 'blocked'], params: {},
    exec: (f) => {
      const edge = rising(f, 'start', T(f.in.start));
      if (T(f.in.trip)) { f.s.tripped = 1; f.s.run = 0; }
      else if (T(f.in.reset)) f.s.tripped = 0;
      if (T(f.in.stop)) f.s.run = 0;
      f.s.blocked = 0;
      if (edge) {
        if (T(f.in.permit) && !T(f.s.tripped) && !T(f.in.stop)) f.s.run = 1;
        else f.s.blocked = 1;
      }
      f.o.run = f.s.run ?? 0;
      f.o.tripped = f.s.tripped ?? 0;
      f.o.blocked = f.s.blocked;
    },
  },
};

/** nieuwe instantie met standaardparameters, aangevuld met de gegeven parameters */
export function createFb(id: string, type: string, params: Params = {}): FbInstance {
  const spec = FB_TYPES[type];
  if (!spec) throw new Error(`onbekend bloktype ${type}`);
  for (const k of Object.keys(params)) if (!(k in spec.params)) throw new Error(`${id} (${type}): onbekende parameter ${k}`);
  const f: FbInstance = { id, type, p: { ...spec.params, ...params }, in: {}, inv: [], o: {}, s: {} };
  for (const o of spec.outputs) f.o[o] = 0;
  return f;
}
