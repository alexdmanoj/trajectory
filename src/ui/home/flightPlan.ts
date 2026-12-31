import { DEFAULT_FLIGHT, simulateFlight } from '../../engine/flight';
import type { Rocket } from '../../engine/model';
import { sampleTrack, type Sample } from '../../engine/playback';
import type { SimResult } from '../../engine/sim';

/** The launch the home page shows: the rail leans 20 degrees with a light wind, so the flight is a clear arc instead of a near-vertical line. */
export const TILT = 20, WIND = 2, CHUTE_DELAY = 2; // degrees, m/s at the ground, seconds after the top
const flown = new WeakMap<Rocket, SimResult>();
/** Flown once for each rocket and remembered: several parts of the page show the same flight. */
export function storyFlight(rocket: Rocket): SimResult {
  const before = flown.get(rocket);
  if (before) return before;
  const r = structuredClone(rocket);
  for (const p of r.stages[0]!.components) if (p.type === 'tube') for (const c of p.children) if (c.type === 'parachute') c.deploy = { event: 'delay', value: CHUTE_DELAY };
  const f = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: WIND, launchAngle: -TILT, track: true });
  flown.set(rocket, f);
  return f;
}

const HANG = 1; // seconds from the parachute opening until the rocket hangs under it
/** When the parachute starts to open. */
export const opensAt = (f: SimResult): number => { const i = f.track!.chute.findIndex((c) => c > 0); return i < 0 ? Infinity : f.track!.t[i]!; };

/** Which way to draw the rocket (radians from straight up, towards the landing): along its path, then hanging from the parachute. */
export function headingAt(f: SimResult, s: Sample): number {
  const along = s.speed > 1 ? Math.atan2(s.vx, s.vz) : (TILT * Math.PI) / 180;
  const open = opensAt(f);
  if (s.t <= open) return along;
  const before = sampleTrack(f.track!, open), from = Math.atan2(before.vx, before.vz);
  return from + (0.1 * Math.sin(1.7 * (s.t - open)) - from) * smooth((s.t - open) / HANG);
}

/** The six moments the home page stops at while you scroll through one flight. */
export type MomentId = 'pad' | 'rail' | 'burnout' | 'top' | 'chute' | 'landing';
export interface Moment {
  id: MomentId;
  /** Seconds after ignition. */
  t: number;
  /** Scrolling from `from` to `at` (0 to 1) plays the flight up to this moment; it then holds until the next one's `from`. */
  from: number; at: number;
}

// Nearly half of the scrolling is the ride down: it is most of a real flight, and a parachute that drops like a stone looks wrong.
const STOPS: Array<[MomentId, number, number]> = [
  ['pad', 0, 0], ['rail', 0.04, 0.13], ['burnout', 0.165, 0.265], ['top', 0.295, 0.385], ['chute', 0.415, 0.48], ['landing', 0.5, 0.945],
];
/** The quickest the ride down is ever shown, however fast someone scrolls (scroll share per second: the whole ride takes at least 2.4 s). */
const RIDE_PACE = (0.945 - 0.5) / 2.4;

/** One animation step of `dt` seconds from the position on screen towards where the page is scrolled to. */
export function follow(shown: number, goal: number, dt: number): number {
  if (Math.abs(goal - shown) < 0.0004) return goal;
  let next = shown + (goal - shown) * (1 - Math.exp(-13 * dt));
  if (goal > 0.5 && next > shown && next > 0.5 && shown < 0.945) next = Math.min(next, Math.max(shown, 0.5) + RIDE_PACE * dt);
  return next;
}

/** Null when the flight never got off the rail, came down without a parachute, or was simulated without its track. */
export function moments(f: SimResult): Moment[] | null {
  const tr = f.track;
  const rail = f.events.find((e) => e.label === 'Leaves rail');
  if (!f.ok || !tr || !rail || !f.deployed) return null;
  const open = tr.chute.findIndex((c) => c >= 1);
  if (open < 0) return null;
  const times: Record<MomentId, number> = { pad: 0, rail: rail.t, burnout: f.burnout, top: f.apogeeTime, chute: tr.t[open]! + HANG, landing: tr.t[tr.t.length - 1]! };
  const list = STOPS.map(([id, from, at]) => ({ id, from, at, t: times[id] }));
  return list.every((m, i) => i === 0 || m.t > list[i - 1]!.t) ? list : null;
}

const smooth = (k: number) => { const c = Math.min(1, Math.max(0, k)); return c * c * (3 - 2 * c); };

/** Where in the flight (seconds) a scroll position is. It only ever goes forward as you scroll down. */
export function timeAt(list: Moment[], p: number): number {
  let t = list[0]!.t;
  for (let i = 1; i < list.length; i++) {
    const m = list[i]!;
    if (p <= m.from) return t;
    const k = (p - m.from) / (m.at - m.from);
    if (p < m.at) return t + (m.t - t) * (m.id === 'landing' ? k : smooth(k)); // it comes down at a steady pace
    t = m.t;
  }
  return t;
}

/** Which moment's words to show: each takes over a little before the flight gets there (the landing's, close to the ground). */
export function momentAt(list: Moment[], p: number): number {
  let i = 0;
  while (i + 1 < list.length && p >= list[i + 1]!.from + (list[i + 1]!.at - list[i + 1]!.from) * (list[i + 1]!.id === 'landing' ? 0.8 : 0.5)) i++;
  return i;
}

export interface Frame { width: number; height: number; narrow: boolean }
export interface Camera { /** pixels per metre */ scale: number; /** where the pad stands on the screen */ padX: number; groundY: number }

/**
 * The camera starts beside the rocket (under a metre of sky) and backs away as it climbs, until the whole flight fits.
 * One scale for both directions, so the shape of the flight is true.
 */
export function cameraAt(f: SimResult, t: number, { width, height, narrow }: Frame): Camera {
  const tr = f.track!;
  const highest = t >= f.apogeeTime ? f.apogee : Math.max(0, sampleTrack(tr, t).z);
  // room above the top of the flight for the page's bar, the rocket and its open parachute
  const ground = narrow ? 0.4 : 0.17, headroom = Math.min(0.4, (narrow ? 245 : 215) / height);
  const end = Math.max(1, tr.x[tr.x.length - 1]!); // metres downwind at the landing
  const [x0, x1, right] = narrow ? [0.7, 0.16, 0.84] : [0.7, 0.46, 0.92];
  const START = narrow ? 1.1 : 0.62; // metres of sky and ground at the very beginning
  const perMetre = Math.max(1 / (1 - ground - headroom), (((height * end) / ((right - x1) * width)) - START) / f.apogee);
  return {
    scale: height / (START + perMetre * highest),
    padX: width * (x0 + (x1 - x0) * smooth(highest / f.apogee)),
    groundY: height * (1 - ground),
  };
}

const STEPS = [0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000];
/** Height lines for a zooming ruler: each comes in with an opacity that grows as the lines spread apart. `unit` is metres per labelled unit. */
export function rulerLines(scale: number, tallest: number, unit: number): Array<{ value: number; alpha: number }> {
  const alphaOf = (step: number) => Math.min(1, Math.max(0, (step * unit * scale - 46) / 60));
  const lines = new Map<number, number>();
  for (const step of [...STEPS].reverse()) {
    const alpha = alphaOf(step);
    if (alpha <= 0) break;
    for (let n = 1; n * step * unit <= tallest; n++) {
      const v = Math.round(n * step * 10) / 10;
      if (!lines.has(v)) lines.set(v, alpha);
    }
  }
  return [...lines].map(([value, alpha]) => ({ value, alpha })).sort((a, b) => a.value - b.value);
}
