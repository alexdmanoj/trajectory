import type { SimResult } from '../engine/sim';

export interface Point { x: number; y: number }
/** What the home page's margin chart draws for the hero rocket. */
export type Sketch =
  | { kind: 'tumble' }
  | { kind: 'flight'; up: string; down: string; apogee: Point; burnout: Point | null; chute: Point | null };

/** The ruler beside the chart uses the same two numbers, so a height lines up on both. */
export const PX_PER_M = 1.25, GROUND = 620;

/**
 * A simulated flight as height against time: the climb is spread over the left part of the chart and the descent over
 * the right (the descent takes about ten times longer, so one time scale would squash the climb into a vertical line).
 */
export function flightSketch(f: SimResult, tumbles: boolean): Sketch | null {
  if (tumbles) return { kind: 'tumble' };
  const end = f.t[f.t.length - 1] ?? 0, tA = f.apogeeTime;
  if (!f.ok || !(f.apogee > 0) || !(tA > 0) || !(end > tA)) return null;
  const X0 = 24, XA = 70, X1 = 122;
  const x = (t: number) => (t <= tA ? X0 + (XA - X0) * (t / tA) : XA + (X1 - XA) * ((t - tA) / (end - tA)));
  const y = (m: number) => Math.max(30, GROUND - m * PX_PER_M);
  const at = (t: number): Point => {
    let i = 0;
    while (i < f.t.length - 1 && f.t[i]! < t) i++;
    const t1 = f.t[i]!, h1 = f.alt[i]!, t0 = i ? f.t[i - 1]! : 0, h0 = i ? f.alt[i - 1]! : 0;
    return { x: x(t), y: y(t1 === t0 ? h1 : h0 + ((h1 - h0) * (t - t0)) / (t1 - t0)) };
  };
  const apogee = { x: XA, y: y(f.apogee) };
  const line = (pts: Point[]) => `M${pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L')}`;
  const samples = (from: number, to: number) => f.t.flatMap((t, i) => (t > from && t < to ? [{ x: x(t), y: y(f.alt[i]!) }] : []));
  const burnout = f.burnout > 0 && f.burnout < tA ? at(f.burnout) : null;
  return {
    kind: 'flight',
    up: line([{ x: X0, y: GROUND }, ...samples(0, tA), apogee]),
    down: line([apogee, ...samples(tA, end), { x: X1, y: GROUND - 8 }]),
    apogee, burnout,
    // the parachute opens at the top, where the apogee mark already is: its label sits part of the way down the descent
    chute: f.deployed ? at(tA + (end - tA) * 0.4) : null,
  };
}
