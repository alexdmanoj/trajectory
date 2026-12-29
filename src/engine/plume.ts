/**
 * How a motor looks: its flame, its smoke and its casing. Only for the picture; nothing here changes the flight.
 *
 * The size follows the push. A flame's visible length grows roughly with the square root of the thrust (its width does too, so its area
 * keeps up with the gas coming out), and the colours follow the propellant the maker names. The numbers are set by eye, not measured.
 */
import type { Motor } from './motors';

export type RGB = [number, number, number];
export interface PlumeLook {
  /** Colours of the flame from the middle outwards, 0 to 1. */
  core: RGB; mid: RGB; edge: RGB;
  /** Length compared with an ordinary flame of the same thrust. */
  stretch: number;
  smoke: RGB;
  /** How thick the smoke is, 0 (almost none) to 1. */
  thick: number;
  /** How many burning flecks fly out, 0 to 1. */
  sparks: number;
  /** How clearly the bright knots of a fast jet show, 0 to 1. */
  knots: number;
}

const WHITE: RGB = [0.95, 0.95, 0.96], GREY: RGB = [0.84, 0.84, 0.85], BLACK: RGB = [0.17, 0.165, 0.17];
const look = (core: RGB, mid: RGB, edge: RGB, stretch: number, smoke: RGB, thick: number, sparks = 0, knots = 0.35): PlumeLook => ({ core, mid, edge, stretch, smoke, thick, sparks, knots });

const ORANGE = look([1, 0.96, 0.8], [1, 0.72, 0.28], [1, 0.36, 0.08], 1, WHITE, 0.62);
/** First match wins, so the sparky and smoky ones come before the plain colours. */
const LOOKS: Array<[RegExp, PlumeLook]> = [
  [/black powder/i, look([1, 0.95, 0.74], [1, 0.66, 0.22], [0.98, 0.33, 0.06], 0.85, GREY, 0.66, 0.16, 0)],
  [/skidmark|metalstorm|spitfire/i, look([1, 0.97, 0.84], [1, 0.76, 0.32], [1, 0.42, 0.1], 1.15, GREY, 0.7, 1, 0)],
  [/dark matter/i, look([1, 0.93, 0.72], [1, 0.62, 0.2], [0.95, 0.3, 0.05], 1, BLACK, 0.8, 1, 0)],
  [/smoky|black max|blackjack/i, look([1, 0.9, 0.62], [1, 0.55, 0.16], [0.86, 0.24, 0.04], 0.8, BLACK, 0.85, 0, 0)],
  [/green/i, look([0.95, 1, 0.86], [0.5, 1, 0.42], [0.12, 0.8, 0.26], 1.05, WHITE, 0.3)],
  [/red/i, look([1, 0.92, 0.84], [1, 0.38, 0.24], [0.95, 0.09, 0.08], 1.1, WHITE, 0.24)],
  [/pink/i, look([1, 0.95, 0.96], [1, 0.52, 0.66], [0.96, 0.2, 0.42], 1.05, WHITE, 0.32)],
  [/blue|super thunder|c-star/i, look([0.96, 0.97, 1], [0.62, 0.72, 1], [0.36, 0.32, 0.98], 1, WHITE, 0.2, 0, 0.8)],
  [/warp|vmax|imax/i, look([1, 0.99, 0.95], [1, 0.88, 0.62], [1, 0.6, 0.26], 1.2, WHITE, 0.4, 0, 0.7)],
  [/white|slo nine|mellow/i, look([1, 1, 0.98], [1, 0.93, 0.76], [1, 0.72, 0.38], 1.2, WHITE, 0.85, 0, 0.3)],
];

export function plumeLook(m: Pick<Motor, 'prop' | 'maker' | 'type'>): PlumeLook {
  if (/hybrid/i.test(m.type)) return look([1, 0.97, 0.88], [1, 0.74, 0.36], [1, 0.4, 0.12], 1.1, WHITE, 0.12, 0, 0.7);
  const hit = LOOKS.find(([re]) => re.test(m.prop));
  if (hit) return hit[1];
  return /estes/i.test(m.maker) ? LOOKS[0]![1] : ORANGE;
}

/** Visible flame length in metres for a push in newtons: about 0.2 m for a C6 at its peak, 0.5 m for a G80, 1.7 m at 1000 N. */
export const flameLength = (thrust: number, l: PlumeLook) => (thrust > 0.3 ? 0.052 * Math.sqrt(thrust) * l.stretch : 0);
/** How wide the smoke behind it spreads in the first second or so, in metres. */
export const smokeWidth = (thrust: number) => 0.1 * Math.sqrt(Math.max(thrust, 0));

export type CaseKind = 'paper' | 'plastic' | 'metal';
/** What the motor itself is made of, for the picture. */
export const caseKind = (m: Pick<Motor, 'prop' | 'maker' | 'type'>): CaseKind => (m.type === 'SU' ? (/black powder/i.test(m.prop) || /estes/i.test(m.maker) ? 'paper' : 'plastic') : 'metal');

/** Where the middle of each motor of a cluster is, for motors of this width side by side. */
export function clusterSpots(count: number, dia: number): Array<[number, number]> {
  const n = Math.max(1, Math.round(count));
  if (n === 1) return [[0, 0]];
  const ring = n >= 7 ? n - 1 : n, r = (dia * 1.06) / (2 * Math.sin(Math.PI / ring));
  const out: Array<[number, number]> = Array.from({ length: ring }, (_, i) => { const a = (i * 2 * Math.PI) / ring; return [Math.cos(a) * r, Math.sin(a) * r]; });
  if (n >= 7) out.push([0, 0]);
  return out;
}

/**
 * Where the motor's back end is drawn, from the nose tip. A motor that ends level with the body is drawn standing out a little, as real ones
 * do so that they can be held and pulled out. One that already stands out, or sits well inside, stays where the design has it.
 */
export function motorEnd(end: number, bodyEnd: number, dia: number): number {
  return end > bodyEnd - dia * 0.5 ? Math.max(end, bodyEnd + dia * 0.24) : end;
}
