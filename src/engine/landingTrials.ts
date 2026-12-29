import type { FlightOptions } from './flight';
import type { LandingFault, LandingOutcome } from './lander';
import type { Rocket } from './model';
import { DEFAULT_MC, makeRng, oneRun, type MCSettings } from './montecarlo';

/** The same landing flown many times with the wind, the motor and the gusts a little different each time, first with nothing wrong and then with something broken. */
export interface Trial { id: string; label: string; tip: string; flights: number; counts: Record<LandingOutcome, number>; /** share that landed upright and softly */ landed: number; down: number; distance: number; }
export const TRIALS: Array<{ id: string; label: string; tip: string; fault: LandingFault; wind: (w: number) => number }> = [
  { id: 'normal', label: 'Normal flight', tip: 'Your wind, give or take a quarter, with gusts.', fault: 'none', wind: (w) => w },
  { id: 'wind', label: 'Strong wind', tip: 'Twice your wind, and at least 8 m/s (18 mph).', fault: 'none', wind: (w) => Math.max(2 * w, 8) },
  { id: 'late', label: 'Late start', tip: 'The propellers start 1.5 seconds after they should.', fault: 'late', wind: (w) => w },
  { id: 'weak', label: 'Weak battery', tip: 'The motors make 25% less push than they should.', fault: 'weak', wind: (w) => w },
  { id: 'gps', label: 'Position lost', tip: 'No GPS: it stays upright but drifts with the wind.', fault: 'gps', wind: (w) => w },
  { id: 'prop', label: 'One propeller breaks', tip: 'It fails partway down. Four propellers cannot make up for it; six or eight can.', fault: 'prop', wind: (w) => w },
];

export function landingTrials(rocket: Rocket, base: FlightOptions, flights = 30, seed = 2026, onProgress?: (done: number, total: number) => void): Trial[] {
  const out: Trial[] = [];
  let done = 0;
  for (const tr of TRIALS) {
    const rng = makeRng(seed), wind = tr.wind(base.windSpeed);
    const s: MCSettings = { ...DEFAULT_MC, windMean: wind, windSd: 0.25 * wind, tiltMean: base.launchAngle, tiltSd: 1, tiltDir: base.launchDirection ?? 0, tiltAzSd: 20 };
    const counts: Trial['counts'] = { landed: 0, hard: 0, tipped: 0, crashed: 0, parachute: 0 };
    let down = 0, distance = 0, n = 0;
    for (let i = 0; i < flights; i++) {
      const run = oneRun(rocket, { ...base, landingFault: tr.fault }, s, rng);
      done++;
      if (onProgress && done % 5 === 0) onProgress(done, flights * TRIALS.length);
      if (!run?.landing) continue;
      n++; counts[run.landing]++; down += run.landingSpeed; distance += Math.hypot(run.east, run.north);
    }
    out.push({ id: tr.id, label: tr.label, tip: tr.tip, flights: n, counts, landed: n ? counts.landed / n : 0, down: n ? down / n : 0, distance: n ? distance / n : 0 });
  }
  return out;
}
