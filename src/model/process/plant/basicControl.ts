/**
 * TIJDELIJKE basisregeling ("stand-in DCS") om het procesmodel te testen en in bedrijf te brengen zolang de DCS-laag
 * (DeltaV-blokken, SFC's, BMS, alarmen uit HDPE-OTS) nog niet gekoppeld is. Werkt uitsluitend via de tag-IO van de
 * plant, zoals de echte DCS straks. De regelfilosofie volgt de Process Description van de referentie-installatie (OXI-modus):
 *
 *  PIC-2207  kiln-druk          → ID-fan toerental (direct: druk te hoog → sneller)
 *  TIC-2304  kiln-uitlaat (OXI) → KCA-toerental (direct: te warm → meer lucht), TV-2304 100 % boven min-toerental
 *  QIC-2321  O2 uitlaat SCC     → SCA-toerental (reverse)  ┐ maximumselectie (§4.1)
 *  TIC-2325  T uitlaat SCC      → SCA-toerental (direct)   ┘
 *  TIC-2312A T inlaat SCC       → FGR-toerental ('TEMP'-modus, dempers vast open)
 *  TIC-2304B / TIC-2312B        → TV-3008 / TV-3108 (branders in MOD), branderventilator volgens λ·9,6·gasdebiet
 *  LV-2342                      → aan/uit waterniveau ontslakker
 *  RAM                          → vaste cyclus (1 lading per cycleTime)
 *  lansen                       → debietregeling op kg/h-setpoint
 * De BMS hier is minimaal (geen lektest, geen purge) – de echte BMS komt in een apart scherm.
 */
import type { RotaryKilnPlant } from './plant';

export class PI {
  out: number;
  private i: number;
  constructor(
    public kp: number, // %/eenheid
    public ti: number, // s
    public sp: number,
    public direct: boolean, // true: uitgang stijgt als PV > SP
    public lo = 0,
    public hi = 100,
    out0 = 0,
  ) {
    this.out = out0;
    this.i = out0;
  }
  step(pv: number, dt: number): number {
    const e = this.direct ? pv - this.sp : this.sp - pv;
    this.i += (this.kp * e * dt) / this.ti;
    this.i = Math.min(this.hi, Math.max(this.lo, this.i));
    this.out = Math.min(this.hi, Math.max(this.lo, this.i + this.kp * e));
    return this.out;
  }
  track(out: number): void {
    this.i = this.out = Math.min(this.hi, Math.max(this.lo, out));
  }
}

const med3 = (p: RotaryKilnPlant, a: string, b: string, c: string): number => {
  const v = [p.num(a), p.num(b), p.num(c)].sort((x, y) => x - y);
  return v[1];
};

type BurnerState = 'OFF' | 'PREPURGE' | 'PILOT' | 'MAIN' | 'RUN';

export class BasicControl {
  enabled = true;
  pic2207 = new PI(8, 15, -1.0, true, 10, 100, 45);
  pic2317 = new PI(1.5, 20, 20, false, 20, 100, 40);
  tic2308 = new PI(0.3, 90, 1050, true, 0, 100, 0);
  tic2304 = new PI(0.15, 240, 950, true, 20, 100, 60);
  fic2214 = new PI(0.004, 20, 8000, false, 20, 100, 40);
  lambdaKiln = 1.6;
  kcaMin = 4000; // Nm³/h
  kcaMaxCorr = 3000; // Nm³/h
  kcaSp = 0;
  qic2321 = new PI(4, 60, 6, false, 20, 100, 30);
  tic2325 = new PI(0.3, 90, 1120, true, 20, 100, 20);
  tic2312a = new PI(0.3, 90, 1100, true, 0, 100, 0);
  tic2304b = new PI(0.4, 120, 850, false, 0, 100, 0);
  tic2312b = new PI(0.4, 120, 1100, false, 0, 100, 0);
  /** aan/uit-vlaggen voor subsystemen */
  on = { idf: true, kca: true, sca: true, fgr: false, kbu: false, sbu: false, kiln: true, wac: true, seal: true, ram: true };
  kilnRpm = 0.4;
  lanceSp: Record<string, number> = { LHK: 0, LLK: 0, LSK: 0, LHS: 0, LLS: 0 };
  lanceFic: Record<string, PI> = {};
  wasteGasFrac = 0;
  /** RAM-cyclus */
  cycleTime = 120;
  private ramT = 0;
  private ramStep = 0;
  ramCycles = 0;
  burner: Record<'kbu' | 'sbu', { st: BurnerState; t: number }> = { kbu: { st: 'OFF', t: 0 }, sbu: { st: 'OFF', t: 0 } };

  constructor(readonly p: RotaryKilnPlant) {
    for (const l of p.lances) this.lanceFic[l.tag] = new PI(0.05, 10, 0, false, 0, 100, 0);
  }

  step(dt: number): void {
    if (!this.enabled) return;
    const p = this.p;
    const w = (t: string, v: number | boolean): void => p.write(t, v);
    // ── ID-fan / kiln-druk ──
    w('145M112.1.O', this.on.idf);
    const pk = med3(p, '145PT-2204', '145PT-2205', '145PT-2206');
    w('145M112.1.RV', this.on.idf ? this.pic2207.step(pk, dt) : 0);
    // ── afdichtingslucht, kiln, ontslakker ──
    w('145M008.1.O', this.on.seal);
    w('145M008.1.RV', 100);
    w('145M004.1.O', this.on.kiln);
    w('145M004.2.O', this.on.kiln);
    w('145M004.RV', (100 * this.kilnRpm) / p.d.kiln.rpmMax);
    w('145M015.1.O', this.on.wac);
    w('145SIC-2350', 60);
    const lv = (p.num('145LT-2342') + p.num('145LT-2343')) / 2;
    if (lv < 50) w('145LV-2342.O', true);
    else if (lv > 70) w('145LV-2342.O', false);
    // ── KCA: 'flow control' (PD §3.2) – benodigde lucht = λ × stoichiometrische lucht van de brandstoffen in de kiln
    //    (20-min-gemiddelde afvalvoeding, samenstelling uit de brandstofbibliotheek), gecorrigeerd met TIC-2304 ──
    w('145M007.1.O', this.on.kca);
    const tKo = med3(p, '145TT-2301', '145TT-2302', '145TT-2303');
    let stoich = 0; // Nm³/h droge lucht
    for (const [id, f] of Object.entries(p.ram.blend)) {
      const tot = Object.values(p.ram.blend).reduce((a2, b2) => a2 + b2, 0) || 1;
      if (p.fuels.has(id)) stoich += (p.solidFeedAvg * f * p.fuels.get(id).airStoichNm3) / tot;
    }
    p.lances.forEach((l, k) => {
      if (l.cfg.target === 'kiln') stoich += p.num(`145FT-${3201 + 10 * k}`) * p.fuels.get(l.cfg.fuelId).airStoichNm3;
    });
    const corr = this.tic2304.step(tKo, dt); // 20..100 → −1..+1 × maxCorr
    this.kcaSp = Math.max(this.kcaMin, this.lambdaKiln * stoich - 1000 + ((corr - 60) / 40) * this.kcaMaxCorr);
    const kcaOut = this.on.kca ? this.fic2214.step(p.num('145FT-2214'), dt) : 0;
    this.fic2214.sp = this.kcaSp;
    w('145M007.1.RV', kcaOut);
    w('145TV-2304.O', this.on.kca ? 100 : 0);
    // ── SCA: max(O2, T) ──
    w('145M013.1.O', this.on.sca);
    const o2 = p.num('145QT-2321');
    const tScc = med3(p, '145TT-2322', '145TT-2323', '145TT-2324');
    const a = this.qic2321.step(o2, dt);
    const b = this.tic2325.step(tScc, dt);
    w('145M013.1.RV', this.on.sca ? Math.max(a, b) : 0);
    // ── FGR ('PRESS'-modus, §4.2): ventilator houdt de headerdruk 20 mbar boven de kamer, dempers regelen de temperaturen ──
    w('145M014.1.O', this.on.fgr);
    w('145HV-2820.O', this.on.fgr);
    const tIn = med3(p, '145TT-2309', '145TT-2310', '145TT-2311');
    const tDc = med3(p, '145TT-2305', '145TT-2306', '145TT-2307');
    const pFgr = med3(p, '145PT-2314', '145PT-2315', '145PT-2316');
    const pDc = med3(p, '145PT-2346', '145PT-2347', '145PT-2348');
    this.pic2317.sp = pDc + 20;
    const fgrRun = this.on.fgr && (p.read('145HV-2820.I1') as boolean);
    if (!fgrRun) {
      this.pic2317.track(20);
      this.tic2312a.track(0);
      this.tic2308.track(0);
    }
    w('145M014.1.RV', fgrRun ? this.pic2317.step(pFgr, dt) : 20);
    w('145TV-2312.O', fgrRun ? this.tic2312a.step(tIn, dt) : 0);
    w('145TV-2308.O', fgrRun ? this.tic2308.step(tDc, dt) : 0);
    w('145HV-2313.O', false);
    // ── branders ──
    this.burnerStep('kbu', 30, '145M005.1', this.tic2304b, tKo, dt);
    this.burnerStep('sbu', 31, '145M017.1', this.tic2312b, tIn, dt);
    // ── lansen ──
    p.lances.forEach((l, k) => {
      const b0 = 3200 + 10 * k;
      const sp = this.lanceSp[l.tag] ?? 0;
      const run = sp > 0;
      w(`145P-${b0 + 5}.O`, run);
      w(`145HV-${b0 + 4}.O`, run);
      if (l.cfg.atomizing) w(`145HV-${b0 + 6}.O`, run);
      const fic = this.lanceFic[l.tag];
      fic.sp = sp;
      fic.kp = 40 / l.cfg.maxKgh;
      if (!run) fic.track(0);
      w(`145FV-${b0 + 1}.O`, run ? fic.step(p.num(`145FT-${b0 + 1}`), dt) : 0);
    });
    w('145HV-3254.O', this.wasteGasFrac > 0);
    w('145FV-3251.O', 100 * this.wasteGasFrac);
    // ── RAM ──
    this.ramStepFn(dt);
  }

  private burnerStep(k: 'kbu' | 'sbu', base: number, fan: string, tic: PI, pv: number, dt: number): void {
    const p = this.p;
    const w = (t: string, v: number | boolean): void => p.write(t, v);
    const s = this.burner[k];
    const want = this.on[k];
    s.t += dt;
    const ng = p.fuels.get(p.d.burners.fuelId);
    const airMax = p.d.burners[k].maxNm3h * ng.airStoichNm3PerNm3 * 1.2;
    const go = (st: BurnerState): void => {
      s.st = st;
      s.t = 0;
    };
    if (!want && s.st !== 'OFF') go('OFF');
    const flame = p.num(`145BT-${base}25`) > 20;
    switch (s.st) {
      case 'OFF':
        w(`${fan}.O`, false);
        w(`145HV-${base}04.O`, false);
        w(`145HV-${base}06.O`, false);
        w(`145HV-${base}10.O`, false);
        w(`145HV-${base}11.O`, false);
        w(`145BS-${base}26.O`, false);
        w(`145TV-${base}08.O`, 0);
        tic.track(0);
        if (want) go('PREPURGE');
        break;
      case 'PREPURGE':
        w(`${fan}.O`, true);
        w(`${fan}.RV`, 40);
        if (s.t > 30) go('PILOT');
        break;
      case 'PILOT':
        w(`145HV-${base}10.O`, true);
        w(`145HV-${base}11.O`, true);
        w(`145BS-${base}26.O`, s.t < 10);
        w(`${fan}.RV`, 25);
        if (p.read(`145BS-${base}26.I`)) go('MAIN');
        else if (s.t > 15) go('OFF');
        break;
      case 'MAIN':
        w(`145HV-${base}04.O`, true);
        w(`145HV-${base}06.O`, true);
        w(`145TV-${base}08.O`, 15);
        w(`${fan}.RV`, 35);
        tic.track(15);
        if (s.t > 8) {
          if (flame) go('RUN');
          else go('OFF');
        }
        break;
      case 'RUN': {
        w(`145HV-${base}10.O`, false);
        w(`145HV-${base}11.O`, false);
        const out = tic.step(pv, dt);
        w(`145TV-${base}08.O`, Math.max(5, out));
        const gas = p.num(`145FT-${base}02`);
        w(`${fan}.RV`, Math.max(20, (100 * 1.2 * ng.airStoichNm3PerNm3 * gas) / airMax));
        if (!flame && s.t > 3) go('OFF');
        break;
      }
    }
  }

  private ramStepFn(dt: number): void {
    const p = this.p;
    const w = (t: string, v: number | boolean): void => p.write(t, v);
    const on = this.on.ram;
    w('145P-2121.O', on);
    // band/redlers: aanvoer zolang de chute niet hoog staat
    const h = p.read('145LS-2109') as boolean;
    w('REDDLER.OK', on && !h);
    w('BELT.OK', on);
    if (!on) {
      for (const t of ['145M001.OPEN', '145M002.OUT', '145M003.OPEN']) w(t, false);
      w('145M001.CLOSE', true);
      w('145M002.IN', true);
      if (p.read('145M002.I1')) w('145M003.CLOSE', true);
      return;
    }
    this.ramT += dt;
    const set = (open: string, close: string, o: boolean): void => {
      w(open, o);
      w(close, !o);
    };
    switch (this.ramStep) {
      case 0: // wachten op de volgende cyclus
        set('145M001.OPEN', '145M001.CLOSE', false);
        set('145M002.OUT', '145M002.IN', false);
        set('145M003.OPEN', '145M003.CLOSE', false);
        if (this.ramT >= this.cycleTime && p.read('145M002.I1') && p.read('145M003.I2')) {
          this.ramT = 0;
          this.ramStep = 1;
          this.ramCycles++;
        }
        break;
      case 1: // valdeuren open: afval in de pusherzone
        set('145M001.OPEN', '145M001.CLOSE', true);
        if (p.read('145M001.I1') && this.ramT > 14) this.ramStep = 2;
        break;
      case 2:
        set('145M001.OPEN', '145M001.CLOSE', false);
        if (p.read('145M001.I2')) this.ramStep = 3;
        break;
      case 3: // kiln-deur open, pusher uit
        set('145M003.OPEN', '145M003.CLOSE', true);
        if (p.read('145M003.I1')) set('145M002.OUT', '145M002.IN', true);
        if (p.read('145M002.I3')) this.ramStep = 4;
        break;
      case 4: // pusher terug, deur dicht na intermediate
        set('145M002.OUT', '145M002.IN', false);
        if (!p.read('145M002.I2')) set('145M003.OPEN', '145M003.CLOSE', false);
        if (p.read('145M002.I1') && p.read('145M003.I2')) this.ramStep = 0;
        break;
    }
  }
}
