/**
 * Demo: normaal bedrijf, daarna een samenstellingswijziging van het vaste afval tijdens bedrijf.
 *   npm run demo            (≈ 10 s)
 */
import { normalOperation, runWith } from '../src/model/process/plant/modelRuns';

const { p, c } = normalOperation();
const line = (label: string): void => {
  const k = p.kpi;
  console.log(
    `${label.padEnd(26)} ${k.thermalMWavg.toFixed(1).padStart(5)} MW | kiln ${k.kilnFrontT.toFixed(0)}→${k.kilnOutT.toFixed(0)} °C, ${k.kilnPressure.toFixed(2)} mbar, vuur @${k.flameFront.toFixed(1)} m, LOI ${k.ashLOI.toFixed(1)} % | SCC ${k.sccT.toFixed(0)} °C, O2 ${k.sccO2wet.toFixed(1)} %, CO ${k.sccCOppm.toFixed(1)} ppm, τ ${k.sccResidence.toFixed(1)} s | KCA ${k.kcaNm3h.toFixed(0)} SCA ${k.scaNm3h.toFixed(0)} Nm³/h`,
  );
};
line('normaal bedrijf');
console.log('\nSamenstelling SW1 vóór:', p.fuels.get('SW1').spec.ultimate, `LHV ${(p.fuels.get('SW1').lhv / 1000).toFixed(2)} MJ/kg`);
const f = p.fuels.setFromLHV('SW1', 9, 40, 18);
console.log('Samenstelling SW1 na "copy composition" (9 MJ/kg, 40 % vocht):', f.spec.ultimate, `LHV ${(f.lhv / 1000).toFixed(2)} MJ/kg\n`);
for (let m = 15; m <= 120; m += 15) {
  runWith(p, c, 900);
  line(`+${m} min na wijziging`);
}
p.resetAudit();
runWith(p, c, 3600);
const a = p.auditError();
console.log(`\nEnergiebalans laatste uur: in ${(a.in / 3.6e6).toFixed(2)} MWh, uit ${(a.out / 3.6e6).toFixed(2)} MWh, opslag ${(a.dStore / 3.6e6).toFixed(3)} MWh, fout ${(100 * a.rel).toFixed(2)} %`);
