import type { FlightTrack, SimResult } from './sim';

export interface Sample {
  t: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; th: number; /** how far the nose points to the right of the climb's plane, rad */ lean: number; aoa: number; thrust: number; mach: number; stab: number;
  phase: number; chute: number;
  /** Distance from the centre of gravity back to the tail, for the rocket as it is at this moment (a stage that lets go shortens it). */
  cgTail: number;
  /** Which configuration of the rocket is flying (0 until the first let-go). */
  cfg: number;
  /** Push of the landing propellers, 0 to 1. */
  props: number;
  speed: number; // m/s
  accel: number; // m/s², magnitude of the change in velocity (gravity not removed)
}

const FIELDS = ['x', 'y', 'z', 'vx', 'vy', 'vz', 'th', 'lean', 'aoa', 'thrust', 'mach', 'stab', 'chute', 'cgTail', 'props'] as const;

/** Index i such that track.t[i] <= t < track.t[i+1] (clamped). */
export function indexAt(tr: FlightTrack, t: number): number {
  let lo = 0, hi = tr.t.length - 1;
  if (t <= tr.t[0]!) return 0;
  if (t >= tr.t[hi]!) return hi;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tr.t[mid]! <= t) lo = mid; else hi = mid; }
  return lo;
}

/** Interpolated flight state at time t. */
export function sampleTrack(tr: FlightTrack, t: number): Sample {
  const i = indexAt(tr, t);
  const j = Math.min(i + 1, tr.t.length - 1);
  const span = tr.t[j]! - tr.t[i]!;
  const f = span > 0 ? Math.min(Math.max((t - tr.t[i]!) / span, 0), 1) : 0;
  const out = { t, phase: tr.phase[i]!, cfg: tr.cfg[i] ?? 0 } as Sample;
  for (const k of FIELDS) out[k] = tr[k][i]! + (tr[k][j]! - tr[k][i]!) * f;
  out.speed = Math.hypot(out.vx, out.vz, out.vy);
  const i0 = indexAt(tr, Math.max(t - 0.1, 0));
  const dt = Math.max(tr.t[Math.min(i + 1, tr.t.length - 1)]! - tr.t[i0]!, 1e-3);
  out.accel = Math.hypot(...(['vx', 'vy', 'vz'] as const).map((k) => tr[k][Math.min(i + 1, tr.t.length - 1)]! - tr[k][i0]!)) / dt;
  return out;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k: number) => { const c = Math.min(Math.max(k, 0), 1); return c * c * (3 - 2 * c); };

/**
 * The angle to draw the rocket at (radians from vertical toward +x). The simulator holds the angle fixed once the
 * rocket stops flying stably, so this adds a tumble after apogee and a gentle sway under the parachute.
 */
export function visualPitch(s: Sample, tApogee: number): number {
  if (s.phase <= 1 || s.phase >= 4) return s.th; // landing on propellers, the real angle is simulated all the way down
  const since = Math.max(s.t - tApogee, 0);
  const tumble = s.th + 6 * since;
  if (s.phase === 2) return tumble;
  const hang = 0.12 * Math.sin(1.7 * s.t); // hangs tail-down from the parachute, swaying a little
  return tumble + wrap(hang - tumble) * ease(s.chute);
}
/** How far to draw the nose out of that plane: gone once the rocket hangs from its parachute. */
export const visualLean = (s: Sample): number => (s.phase <= 1 || s.phase >= 4 ? s.lean : s.lean * (1 - ease(s.chute)));

/** How long a rocket that lands on its legs and does not stay up takes to fall over, s. */
export const TOPPLE = 1.4;
export const topples = (r: SimResult): boolean => r.landing?.outcome === 'tipped' || r.landing?.outcome === 'crashed';
export const duration = (r: SimResult): number => (r.track ? r.track.t[r.track.t.length - 1]! + (topples(r) ? TOPPLE + 0.4 : 0) : 0);

export interface TimelineEvent { t: number; label: string }
const RENAME: Record<string, string> = { 'Leaves rail': 'Rail clear', 'Ejection charge: parachute opens': 'Parachute', 'Parachute opens': 'Parachute', 'Backup parachute opens': 'Parachute', 'Propellers start': 'Propellers', 'Starts braking': 'Braking' };
export function timelineEvents(r: SimResult): TimelineEvent[] {
  const ev = r.events.map((e) => ({ t: e.t, label: RENAME[e.label] ?? e.label }));
  return ev.sort((a, b) => a.t - b.t);
}

export function phaseLabel(s: Sample, landed: boolean): string {
  if (landed) return 'Landed';
  if (s.phase === 0) return s.thrust > 0.5 ? 'On the launch rail' : 'On the pad';
  if (s.phase === 1) return s.thrust > 0.5 ? 'Motor burning' : 'Coasting up';
  if (s.phase === 2) return 'Falling';
  if (s.phase === 4) return s.props > 0.01 ? 'Falling, held upright' : 'Falling, propellers off';
  if (s.phase === 5) return 'Braking to land';
  return s.chute < 1 ? 'Parachute opening' : 'Descending on parachute';
}
