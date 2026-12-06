/** Alarm Help-teksten (ISA-18.2 "master alarm database"-achtig). Sleutel: MODULE/PARAM */
export interface AlarmHelp {
  description: string;
  probableCause: string;
  consequence: string;
  action: string;
  design: string;
  responseTime: string;
}

export const ALARM_HELP: Record<string, AlarmHelp> = {
  'LIAS-01001/HI_HI_ALM': { description: 'Feeding chute C-01005 level high-high (> 90 %).', probableCause: 'Feeding cycle EM-01005 not running (no permissive, failed step) while the apron feeder kept running, or bridging in the chute.', consequence: 'Apron feeder M-01001/M-01002 is interlocked (stopped) – no more waste to the chute.', action: 'Check EM-01005 state and the feeding permissive (SEQ-02001 RUN). Run a single cycle once the kiln is ready; restart the apron feeder when the level is normal.', design: 'Critical, interlock on M-01001 (P&ID 0001: LIAS-01001 SHH).', responseTime: '2 minutes' },
  'WIAS-01001/HI_HI_ALM': { description: 'Feeding chute weight high-high (> 2000 kg).', probableCause: 'Batch weight not respected: apron feeder kept feeding, or a heavy load came from the bunker.', consequence: 'Apron feeder interlocked; a too large batch causes a CO / pressure peak in the kiln when pushed.', action: 'Reduce the batch (feed several cycles) and check the batch setpoint on the FEED display.', design: 'Critical, interlock on M-01001.', responseTime: '2 minutes' },
  'TIAS-01001/HI_ALM': { description: 'Feeding chute temperature high (> 80 °C).', probableCause: 'Smouldering waste in the chute (fire) or kiln hatch left open with hot gas flowing back.', consequence: 'At 120 °C (SHH, SPLC) the apron feeder stops; fire can spread to the bunker.', action: 'Open LP steam to the chute (XV-01042) and to the pusher section (XV-01043); stop automatic feeding; check that the kiln hatch is closed.', design: 'Warning; SHH 120 °C via SPLC (1oo2 TIAS-01001A/B).', responseTime: '2 minutes' },
  'TIAS-01001/HI_HI_ALM': { description: 'Feeding chute temperature high-high (> 120 °C, SPLC).', probableCause: 'Fire in the chute.', consequence: 'Apron feeder interlocked.', action: 'Keep steam on until the temperature is back below 60 °C; then close the steam and restart feeding.', design: 'Critical (SPLC).', responseTime: 'Immediate' },
  'PIA-01001/LO_ALM': { description: 'Hydraulic oil pressure low (< 100 bar).', probableCause: 'Running hydraulic pump P-01001-A/B tripped or failed, or no pump started.', consequence: 'Flaps, pusher, kiln hatch and sliding door cannot move: the feeding cycle fails and an open hatch cannot be closed (false air into the kiln).', action: 'Start the standby pump (M-01001-B / -A) and restart the feeding cycle.', design: 'Warning.', responseTime: '1 minute' },
  'TIAS-01003/HI_HI_ALM': { description: 'Hydraulic oil temperature high-high (> 70 °C).', probableCause: 'Loss of cooling water to the oil cooler.', consequence: 'Hydraulic pumps interlocked.', action: 'Restore industrial water to the hydraulic package.', design: 'Critical, interlock pumps.', responseTime: '5 minutes' },
  'PICS-02001/HI_HI_ALM': { description: 'Rotary kiln pressure high (2oo3 PI-02001A/B/C > 2 mbarg).', probableCause: 'ID fan problem (PID 0014), flash of volatiles after a large batch, or too much primary air.', consequence: 'SPLC trips the burner B-02001 (BMS) and stops feeding; hot gas escapes through the seals.', action: 'Check PIC-02006 / ID fan; reduce primary air; feed smaller batches.', design: 'Critical, trip burner fuel feeding (PID 0005) and ID fan action.', responseTime: 'Immediate' },
  'TIA-02001/HI_ALM': { description: 'Rotary kiln temperature high (> 1150 °C).', probableCause: 'High-calorific waste batch, or the burner firing while waste is fed.', consequence: 'Refractory damage, slagging.', action: 'Check TICS-04002 output (burner should be at minimum, extra air active); reduce the feed rate.', design: 'Warning; burner trip at 1400 °C.', responseTime: '5 minutes' },
  'FICAS-02001/LO_LO_ALM': { description: 'Primary combustion air flow low-low (< 2000 Nm³/h).', probableCause: 'F-02001 tripped, TCV-02001 closed, or the fan speed too low.', consequence: 'BMS trip (FSLL) of B-02001.', action: 'Check M-02001, SIC-02002 and TCV-02001; restart the burner after the cause is cleared.', design: 'Critical (BMS).', responseTime: 'Immediate' },
  'SEQ-02001/TRIP': { description: 'Burner B-02001 trip (BMS).', probableCause: 'See the first-out on the BMS display.', consequence: 'All fuel valves closed, feeding stopped; the kiln cools down.', action: 'Find and clear the cause (first-out), wait for the post-purge, RESET and restart SEQ-02001.', design: 'Critical.', responseTime: 'Immediate' },
  'SAL-02001/LO_ALM': { description: 'Rotary kiln rotation lost (SS-02001).', probableCause: 'Drive motor tripped, coupling failure or kiln blocked.', consequence: 'A standing hot kiln deforms (shell bending); burner and feeding should be reduced.', action: 'Restart the drive (M-02003/M-02004); if it does not turn, stop feeding and reduce firing.', design: 'Warning.', responseTime: '2 minutes' },
  'GA-02001/HI_ALM': { description: 'Rotary kiln misalignment (GS-02001).', probableCause: 'Axial drift of the kiln on the rollers.', consequence: 'Mechanical damage to tyres and rollers.', action: 'Inform maintenance; reduce the kiln speed.', design: 'Warning.', responseTime: '30 minutes' },
  'EM-01005/CMD_FAIL': { description: 'Feeding cycle EM-01005 failed.', probableCause: 'A step did not complete in time (no hydraulic pressure, jammed hatch, stuck flap) or the BMS blocked feeding.', consequence: 'Automatic feeding stopped.', action: 'Read the failed step on the FEED display, solve the cause and run a single cycle or switch AUTO on again.', design: 'Warning.', responseTime: '5 minutes' },
};

const KEY = 'rk-ots.alarmhelp.v1';
export function getHelp(id: string): AlarmHelp | null {
  let ov: Record<string, AlarmHelp> = {};
  try {
    ov = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    /* ignore */
  }
  return ov[id] ?? ALARM_HELP[id] ?? null;
}
export function saveHelp(id: string, help: AlarmHelp): void {
  let ov: Record<string, AlarmHelp> = {};
  try {
    ov = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    /* ignore */
  }
  ov[id] = help;
  try {
    localStorage.setItem(KEY, JSON.stringify(ov));
  } catch {
    /* ignore */
  }
}
