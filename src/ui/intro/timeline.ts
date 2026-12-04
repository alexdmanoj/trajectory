/**
 * The scroll script of the introduction. Everything is a function of one number, `p`, the share of the
 * page that has been scrolled (0 at the top, 1 at the bottom): where the rocket stands, how big it is,
 * how far it leans, how far its parts are pulled apart, and which words are showing.
 * Kept free of React and three.js so it can be tested and reused by both the page and the 3D scene.
 */
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** A value that glides between its key points (progress, value), easing in and out of each one. */
export function track(keys: ReadonlyArray<readonly [number, number]>, p: number): number {
  if (p <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [p1, v1] = keys[i]!;
    if (p <= p1) { const [p0, v0] = keys[i - 1]!; return v0 + (v1 - v0) * smooth(p0, p1, p); }
  }
  return keys[keys.length - 1]![1];
}

export type ChapterId = 'hero' | 'design' | 'stable' | 'flight' | 'wind' | 'print' | 'kit' | 'ready';

/** Where each part of the story sits on the page. `from`/`to` are when its words are on screen. */
export const CHAPTERS: ReadonlyArray<{ id: ChapterId; from: number; to: number; label: string }> = [
  { id: 'hero', from: 0, to: 0.09, label: 'Start' },
  { id: 'design', from: 0.11, to: 0.27, label: 'Design' },
  { id: 'stable', from: 0.29, to: 0.44, label: 'Stability' },
  { id: 'flight', from: 0.46, to: 0.61, label: 'Flight' },
  { id: 'wind', from: 0.63, to: 0.77, label: 'Wind' },
  { id: 'print', from: 0.79, to: 0.855, label: 'Build' },
  { id: 'kit', from: 0.868, to: 0.925, label: '3D-print kit' },
  { id: 'ready', from: 0.935, to: 1, label: 'Launch' },
];

/**
 * Scroll position (0..1 down the page) against story progress. The ending is given
 * proportionally more scroll so the print plate and the last "ready" beat do not rush by.
 */
const PACE: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.7, 0.77], [0.89, 0.935], [1, 1]];

export function scrollToProgress(s: number): number {
  const x = clamp01(s);
  for (let i = 1; i < PACE.length; i++) {
    const [s0, p0] = PACE[i - 1]!, [s1, p1] = PACE[i]!;
    if (x <= s1) return p0 + ((x - s0) / (s1 - s0)) * (p1 - p0);
  }
  return 1;
}

export function progressToScroll(p: number): number {
  const x = clamp01(p);
  for (let i = 1; i < PACE.length; i++) {
    const [s0, p0] = PACE[i - 1]!, [s1, p1] = PACE[i]!;
    if (x <= p1) return s0 + ((x - p0) / (p1 - p0)) * (s1 - s0);
  }
  return 1;
}

/** Scrolled this far (and the page is at its end) and the rocket lifts off. */
export const LAUNCH_AT = 0.985;

/** How visible a chapter's words are at `p`: fades in over the first stretch and out over the last. */
export function chapterOpacity(c: { from: number; to: number; id: ChapterId }, p: number): number {
  const edge = 0.022;
  const fadeOut = c.id === 'ready' ? 1 : 1 - smooth(c.to - edge, c.to, p);
  const fadeIn = c.id === 'hero' ? 1 : smooth(c.from, c.from + edge, p);
  return fadeIn * fadeOut;
}

export interface Frame {
  /** Sideways position of the rocket, as a share of the screen width (+ right). */
  x: number;
  /** Up/down position, as a share of the screen height (+ up). */
  y: number;
  /** Rocket length as a share of the screen height. */
  size: number;
  /** Lean from upright, radians; positive tips the nose to the left. */
  tilt: number;
  /** How far the parts are pulled apart: 0 together, 1 spread over about twice the length. */
  explode: number;
  /** The balance and pressure dots. */
  markers: number;
  /** Wind streaks. */
  wind: number;
  /** The print plate under the laid-down rocket. */
  plate: number;
  /** The launch pad and the glow before liftoff. */
  pad: number;
  /** Turns the rocket has made from scrolling alone, radians. */
  spin: number;
  /** 0..1 draw-on of the flight curve. */
  draw: number;
}

const X: Array<[number, number]> = [[0, 0], [0.09, 0], [0.13, 0.21], [0.27, 0.21], [0.31, -0.21], [0.44, -0.21], [0.48, 0.19], [0.61, 0.19], [0.65, -0.21], [0.77, -0.21], [0.81, 0], [0.855, 0], [0.885, 0.2], [0.925, 0.2], [0.955, 0.19], [1, 0.19]];
const Y: Array<[number, number]> = [[0, 0.08], [0.09, 0.08], [0.13, 0], [0.77, 0], [0.81, 0.13], [0.855, 0.13], [0.885, 0.03], [0.925, 0.03], [0.95, 0], [1, 0]];
const SIZE: Array<[number, number]> = [[0, 0.74], [0.09, 0.74], [0.13, 0.64], [0.27, 0.64], [0.31, 0.78], [0.44, 0.78], [0.48, 0.64], [0.61, 0.64], [0.65, 0.74], [0.77, 0.74], [0.81, 0.78], [0.855, 0.78], [0.885, 0.7], [0.925, 0.72], [0.95, 0.9], [1, 0.9]];
const TILT: Array<[number, number]> = [[0, 0], [0.46, 0], [0.61, 0.5], [0.65, 0], [0.69, 0.2], [0.77, 0.2], [0.81, -Math.PI / 2], [0.855, -Math.PI / 2], [0.885, 0], [1, 0]];
const EXPLODE: Array<[number, number]> = [[0.09, 0], [0.13, 0], [0.19, 0.9], [0.23, 0.9], [0.29, 0], [0.8, 0], [0.83, 0.42], [0.85, 0.42], [0.875, 0]];
const MARKERS: Array<[number, number]> = [[0.29, 0], [0.34, 1], [0.43, 1], [0.46, 0]];
const WIND: Array<[number, number]> = [[0.63, 0], [0.67, 1], [0.76, 1], [0.8, 0]];
const PLATE: Array<[number, number]> = [[0.79, 0], [0.83, 1], [0.92, 1], [0.95, 0]];
const PAD: Array<[number, number]> = [[0.9, 0], [0.96, 1], [1, 1]];
const DRAW: Array<[number, number]> = [[0.47, 0], [0.585, 1]];

/** Total spin from scrolling: three and a half turns over the whole page, a little faster through the middle. */
export const SPIN_TURNS = 3.5;

/** `narrow` is a phone-sized screen: the rocket stays in the middle, higher up, and the words sit below it. */
export function frameAt(p: number, narrow = false): Frame {
  const q = clamp01(p);
  return {
    x: narrow ? 0 : track(X, q),
    y: (narrow ? 0.17 : 0) + track(Y, q) * (narrow ? 0.3 : 1),
    size: track(SIZE, q) * (narrow ? 0.72 : 1),
    tilt: track(TILT, q),
    explode: track(EXPLODE, q),
    markers: track(MARKERS, q),
    wind: track(WIND, q),
    plate: track(PLATE, q),
    pad: track(PAD, q),
    spin: q * SPIN_TURNS * Math.PI * 2,
    draw: track(DRAW, q),
  };
}
