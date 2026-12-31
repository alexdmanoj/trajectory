import type { Rocket } from '../../engine/model';
import { sampleTrack } from '../../engine/playback';
import type { StabilityLevel } from '../../engine/analysis';
import { opensAt, storyFlight, TILT } from './flightPlan';

/**
 * The flight drawn across the first screen of the home page. A rocket that flies gets its own simulated path, at one scale
 * for every rocket, so a small motor really does make a small arc. A rocket that would tumble has no path worth predicting:
 * it gets a tangle, which is an illustration and never comes with a height.
 */
export interface SkyFlight {
  /** Metres downwind and up, evenly spaced in screen time within each of the two parts (up to the parachute, and down under it). */
  x: number[]; z: number[];
  /** Positions in the lists: the motor stops, the top, the parachute opens. For a tumbling rocket only `burnout` means anything. */
  burnout: number; top: number; open: number;
  /** Metres, or null for a rocket that tumbles. */
  apogee: number | null; range: number | null;
  /** Sideways wobble of a rocket that is only just stable, 0 to 1. */
  wobble: number;
  tumbles: boolean;
}

/** The sky is tall and wide enough for the best flight the controls allow. */
export const TALLEST = 396, WIDEST = 485;
const UP = 110, DOWN = 60;
/** The number of the last step of every flight. */
export const LAST = UP + DOWN;
const smooth = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

function tangle(): SkyFlight {
  const x: number[] = [], z: number[] = [], n = UP + DOWN;
  for (let i = 0; i <= n; i++) {
    const u = i / n, r = 27 * smooth(u / 0.3) * (1 - smooth((u - 0.72) / 0.28)), a = 2 * Math.PI * 2.6 * u;
    x.push(122 * u + r * Math.sin(a) * 1.15);
    z.push(Math.max(0, 4 * 104 * u * (1 - u) + r * (1 - Math.cos(a)) * 0.95));
  }
  z[n] = 0;
  return { x, z, burnout: Math.round(n * 0.24), top: n, open: n, apogee: null, range: null, wobble: 0, tumbles: true };
}

export function skyFlight(rocket: Rocket, margin: number, level: StabilityLevel): SkyFlight {
  if (level === 'unstable') return tangle();
  const f = storyFlight(rocket), tr = f.track;
  if (!f.ok || !tr) return tangle();
  const end = tr.t[tr.t.length - 1]!, opens = Math.min(opensAt(f), end);
  const x: number[] = [], z: number[] = [], at = (t: number) => { const s = sampleTrack(tr, t); x.push(s.x); z.push(Math.max(0, s.z)); };
  for (let i = 0; i <= UP; i++) at((i / UP) * opens);
  for (let i = 1; i <= DOWN; i++) at(opens + (i / DOWN) * (end - opens));
  return {
    x, z, burnout: Math.round((f.burnout / opens) * UP), top: Math.round((f.apogeeTime / opens) * UP), open: UP,
    apogee: f.apogee, range: x[x.length - 1]!, wobble: level === 'marginal' ? 0.45 + 0.55 * (1 - Math.min(1, Math.max(0, margin))) : 0, tumbles: false,
  };
}

export interface SkyView { scale: number; padX: number; groundY: number }
/** Where the flight sits in a stage of `width` by `height` pixels whose bottom edge is the ground. `left` is where the pad may stand. */
export function skyView(width: number, height: number, left: number, narrow: boolean): SkyView {
  const right = narrow ? 44 : 64, headroom = narrow ? 46 : 64; // the height labels, and the words above the highest point
  const scale = Math.max(0.3, Math.min((width - left - right) / WIDEST, (height - headroom) / TALLEST));
  // the best flight ends at the right-hand edge, so a wide window keeps the path clear of the words
  return { scale, padX: Math.max(left, Math.min(width - right - WIDEST * scale, width * 0.6)), groundY: height };
}

/** The same flight in pixels, with the way the rocket points at each step (radians, clockwise from straight up). */
export function skyPoints(f: SkyFlight, v: SkyView): { x: number[]; y: number[]; a: number[] } {
  const n = f.x.length, x: number[] = [], y: number[] = [], a: number[] = [];
  for (let i = 0; i < n; i++) {
    let px = v.padX + f.x[i]! * v.scale; const py = v.groundY - f.z[i]! * v.scale;
    if (f.wobble && i < f.open) px += f.wobble * 15 * Math.sin(i * 0.3) * smooth(i / 14) * (1 - smooth((i - f.top * 0.55) / (f.top * 0.4)));
    x.push(px); y.push(py);
  }
  const lean = (TILT * Math.PI) / 180;
  for (let i = 0; i < n; i++) {
    const j = Math.max(0, i - 1), k = Math.min(n - 1, i + 1), dx = x[k]! - x[j]!, dy = y[k]! - y[j]!;
    if (!f.tumbles && i > f.open) a.push(0.13 * Math.sin((i - f.open) * 0.55)); // hanging from the parachute, swinging a little
    else a.push(i === 0 || Math.hypot(dx, dy) < 0.01 ? (a[i - 1] ?? lean) : Math.atan2(dx, -dy));
  }
  a[0] = lean;
  return { x, y, a };
}

/** "x,y x,y" for the part of the path between two steps. */
export function piece(p: { x: number[]; y: number[] }, from: number, to: number): string {
  let s = '';
  const whole = Math.floor(to);
  for (let i = from; i <= whole; i++) s += `${p.x[i]!.toFixed(1)},${p.y[i]!.toFixed(1)} `;
  const k = to - whole;
  if (k > 0 && whole + 1 < p.x.length && whole >= from) s += `${(p.x[whole]! + (p.x[whole + 1]! - p.x[whole]!) * k).toFixed(1)},${(p.y[whole]! + (p.y[whole + 1]! - p.y[whole]!) * k).toFixed(1)}`;
  return s.trim();
}

/** The first step on the way up that is at least `metres` high, or null when the flight never gets there. */
export const climbsPast = (f: SkyFlight, metres: number): number | null => {
  if (f.apogee === null) return null;
  for (let i = 0; i <= f.top; i++) if (f.z[i]! >= metres) return i;
  return null;
};
