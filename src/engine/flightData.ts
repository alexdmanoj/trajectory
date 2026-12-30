import { sampleTrack, type Sample } from './playback';
import type { SimResult } from './sim';

export interface FlightVar { id: string; label: string; unit: string; get: (s: Sample) => number; digits: number }

const G = 9.80665;
/** The things you can plot or export from a flight. Units are the ones the numbers are stored in. */
export const FLIGHT_VARS: FlightVar[] = [
  { id: 'alt', label: 'Height', unit: 'm', get: (s) => s.z, digits: 1 },
  { id: 'speed', label: 'Speed', unit: 'm/s', get: (s) => s.speed, digits: 1 },
  { id: 'vz', label: 'Climb rate', unit: 'm/s', get: (s) => s.vz, digits: 1 },
  { id: 'accel', label: 'Acceleration', unit: 'g', get: (s) => s.accel / G, digits: 1 },
  { id: 'mach', label: 'Mach number', unit: '', get: (s) => s.mach, digits: 3 },
  { id: 'aoa', label: 'Angle of attack', unit: '°', get: (s) => s.aoa, digits: 1 },
  { id: 'thrust', label: 'Thrust', unit: 'N', get: (s) => s.thrust, digits: 1 },
  { id: 'stab', label: 'Stability margin', unit: 'cal', get: (s) => s.stab, digits: 2 },
  { id: 'pitch', label: 'Nose angle from vertical', unit: '°', get: (s) => ((s.lean ? Math.acos(Math.cos(s.th) * Math.cos(s.lean)) : s.th) * 180) / Math.PI, digits: 1 },
  { id: 'spin', label: 'Spin', unit: 'turns/s', get: (s) => s.spin, digits: 2 },
  { id: 'x', label: 'Distance downwind', unit: 'm', get: (s) => s.x, digits: 1 },
  { id: 'y', label: 'Distance sideways', unit: 'm', get: (s) => s.y, digits: 1 },
];

export interface FlightRow { t: number; values: number[] }

/** The flight sampled every `dt` seconds for every variable in FLIGHT_VARS (the last row is the landing). */
export function tabulate(result: SimResult, dt = 0.1): FlightRow[] {
  const tr = result.track;
  if (!tr || tr.t.length < 2) return [];
  const end = tr.t[tr.t.length - 1]!;
  const rows: FlightRow[] = [];
  for (let t = 0; t < end; t += dt) { const s = sampleTrack(tr, t); rows.push({ t, values: FLIGHT_VARS.map((v) => v.get(s)) }); }
  const last = sampleTrack(tr, end);
  rows.push({ t: end, values: FLIGHT_VARS.map((v) => v.get(last)) });
  return rows;
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** A spreadsheet file: one column per variable, with the unit in the heading. */
export function flightCsv(rows: FlightRow[], vars: FlightVar[] = FLIGHT_VARS): string {
  const idx = vars.map((v) => FLIGHT_VARS.indexOf(v));
  const head = ['Time (s)', ...vars.map((v) => (v.unit ? `${v.label} (${v.unit})` : v.label))].map(q).join(',');
  const lines = rows.map((r) => [r.t.toFixed(3), ...idx.map((i, k) => r.values[i]!.toFixed(vars[k]!.digits + 1))].join(','));
  return [head, ...lines].join('\r\n');
}
