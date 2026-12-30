import { SPLASH_TIME } from './splash';
import type { FlightTrack, SimResult, StagingInfo } from './sim';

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
  spin: number; // turns a second about the long axis, 0 when the fins do not make it spin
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
  out.spin = spinAt(tr, t) ?? 0;
  const i0 = indexAt(tr, Math.max(t - 0.1, 0));
  const dt = Math.max(tr.t[Math.min(i + 1, tr.t.length - 1)]! - tr.t[i0]!, 1e-3);
  out.accel = Math.hypot(...(['vx', 'vy', 'vz'] as const).map((k) => tr[k][Math.min(i + 1, tr.t.length - 1)]! - tr[k][i0]!)) / dt;
  return out;
}

/** Which way a glider's nose and its back point at time t (along the wind, to the right of it, up). Null for anything that is not a glider. */
export function sampleAttitude(tr: FlightTrack, t: number): { nose: number[]; back: number[] } | null {
  const k = tr.att;
  if (!k || !k[0]?.length) return null;
  const i = indexAt(tr, t), j = Math.min(i + 1, tr.t.length - 1), span = tr.t[j]! - tr.t[i]!, f = span > 0 ? Math.min(Math.max((t - tr.t[i]!) / span, 0), 1) : 0;
  const mix = (q: number) => k[q]![i]! + (k[q]![j]! - k[q]![i]!) * f;
  return { nose: [mix(0), mix(1), mix(2)], back: [mix(3), mix(4), mix(5)] };
}
/** How fast the rocket turns about its long axis at time t, turns a second. Null when its fins do not make it spin. */
export const spinAt = (tr: FlightTrack, t: number): number | null => (tr.spin ? Math.abs(tr.spin[indexAt(tr, t)] ?? 0) / (2 * Math.PI) : null);

/** The electronics bay at time t: what it thinks is going on, its battery, its signals and how far the tabs are turned. Null without one. */
export function sampleBay(tr: FlightTrack, t: number): { stage: number; charge: number; rc: number; tele: number; a: number; b: number; twist: number } | null {
  const k = tr.bay;
  if (!k || !k.stage.length) return null;
  const i = indexAt(tr, t), j = Math.min(i + 1, tr.t.length - 1), span = tr.t[j]! - tr.t[i]!, f = span > 0 ? Math.min(Math.max((t - tr.t[i]!) / span, 0), 1) : 0;
  const mix = (v: number[]) => v[i]! + (v[j]! - v[i]!) * f;
  return { stage: k.stage[i]!, charge: k.charge[i]!, rc: k.rc[i]!, tele: k.tele[i]!, a: mix(k.a), b: mix(k.b), twist: mix(k.twist) };
}
/** What the ground station last heard before `t`: when, and how far along the ground the rocket was from the pad then. Null when it never heard a thing. */
export function lastHeard(tr: FlightTrack, t: number): { t: number; away: number } | null {
  const k = tr.bay;
  if (!k) return null;
  let i = indexAt(tr, t);
  while (i >= 0 && !(k.tele[i]! > 0)) i--;
  return i < 0 ? null : { t: tr.t[i]!, away: Math.hypot(tr.x[i]!, tr.y[i]!) };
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
export const topples = (r: SimResult): boolean => (r.landing?.outcome === 'tipped' || r.landing?.outcome === 'crashed') && !crashOf(r);

export interface Crash { /** when it hits, s */ t: number; /** how fast, m/s */ speed: number; /** the way it was going just before: along the wind, to the right of it, up */ vx: number; vy: number; vz: number }
/** From this speed on nothing survives, with or without a parachute. */
const NO_HELP = 25;
/** How long the flight goes on after a crash, to watch what is left of the rocket come down and burn, s. */
export const CRASH_TIME = 7;
/**
 * Does this flight end with the rocket breaking apart? It does when it falls from a height and hits the ground with no parachute or streamer open.
 * A short hop, a landing under a parachute and a rocket that stands on its own legs do not count. This only decides what is shown: a real model
 * rocket mostly crumples and rarely burns.
 */
export function crashOf(r: SimResult): Crash | null {
  const tr = r.track;
  if (!r.ok || !tr || tr.t.length < 3 || (r.landing && r.landing.outcome !== 'crashed')) return null;
  const v = r.landingSpeed;
  if (r.glide && r.glide.outcome !== 'crashed') return null; // it came down gliding, and slid to a stop on its belly
  if (r.deployed ? v < NO_HELP : v < 9 || (r.apogee < 10 && v < 20)) return null;
  const t = tr.t[tr.t.length - 1]!, b = sampleTrack(tr, Math.max(t - 0.06, 0));
  return { t, speed: v, vx: b.vx, vy: b.vy, vz: b.vz };
}
/** How long a glider takes to slide to a stop and lean over on one wing tip, s. */
export const SETTLE = 1.2;
/** How long there is something to see. `wet`: it comes down on water. */
export const duration = (r: SimResult, wet = false): number => (r.track ? r.track.t[r.track.t.length - 1]! + (wet ? SPLASH_TIME : crashOf(r) ? CRASH_TIME : topples(r) ? TOPPLE + 0.4 : r.glide ? SETTLE + 0.4 : 0) : 0);

export interface TimelineEvent { t: number; label: string }
const RENAME: Record<string, string> = { 'Leaves rail': 'Rail clear', 'Ejection charge: parachute opens': 'Parachute', 'Parachute opens': 'Parachute', 'Backup parachute opens': 'Parachute', 'Propellers start': 'Propellers', 'Starts braking': 'Braking', 'Starts to glide': 'Glide' };
export function timelineEvents(r: SimResult, wet = false): TimelineEvent[] {
  const hit = crashOf(r) !== null;
  const ev = r.events.map((e) => ({ t: e.t, label: wet && e.label === 'Landing' ? 'Splashdown' : hit && e.label === 'Landing' ? 'Crash' : RENAME[e.label] ?? e.label }));
  return ev.sort((a, b) => a.t - b.t);
}

export function phaseLabel(s: Sample, landed: boolean, crashed = false, wet = false): string {
  if (landed) return wet ? 'In the water' : crashed ? 'Crashed' : 'Landed';
  if (s.phase === 0) return s.thrust > 0.5 ? 'On the launch rail' : 'On the pad';
  if (s.phase === 1) return s.thrust > 0.5 ? 'Motor burning' : s.vz < -1 ? 'Coming down nose first' : 'Coasting up';
  if (s.phase === 2) return 'Falling';
  if (s.phase === 4) return s.props > 0.01 ? 'Falling, held upright' : 'Falling, propellers off';
  if (s.phase === 5) return 'Braking to land';
  if (s.phase === 6) return s.vz > 1.5 ? 'Pulling up into the glide' : 'Gliding';
  return s.chute < 1 ? 'Parachute opening' : 'Descending on parachute';
}

const nose = (th: number, lean: number): [number, number, number] => [Math.sin(th) * Math.cos(lean), Math.cos(th) * Math.cos(lean), Math.sin(lean)];
/** The way the rocket points while it stands on the pad: x along the wind, y up, z to the right. */
export const startsToward = (tr: FlightTrack): [number, number, number] => nose(tr.th[0] ?? 0, tr.lean[0] ?? 0);

/**
 * The same flight, with the rocket's tail standing on the pad. The simulator counts from where the centre of gravity starts, which is some way up the
 * rocket: drawn like that, a leaning rocket stands beside its rod, and one that lifts off stays where it is until its middle has moved by that much. So
 * the path is moved over by that distance, and up by the height of the pad. All of it stays until the rocket has left the rod, and then shrinks to
 * nothing by the highest point, so the way down and the place where it lands are the simulated ones.
 */
export function fromPad(r: SimResult, lift: number, /** heights are counted from its feet */ lander = false): SimResult {
  const tr = r.track; if (!tr || !tr.t.length) return r;
  const left = leavesRail(r), top = Math.max(r.apogeeTime, left + 0.05);
  return moved(r, padShift(tr, lift, lander), (t) => 1 - ease((t - left) / (top - left)));
}
export const leavesRail = (r: SimResult): number => r.events.find((e) => e.label === 'Leaves rail')?.t ?? 0;
/** From where the simulator starts to where the picture does. */
const padShift = (tr: FlightTrack, lift: number, lander: boolean) => { const n = startsToward(tr), c = tr.cgTail[0] ?? 0; return [n[0] * c, n[2] * c, (n[1] - (lander ? 1 : 0)) * c + lift] as const; };
type LetGo = StagingInfo['drops'][number];
/** What let go starts where the rocket is drawn, `s0` of the way over, and lands where it was simulated to. */
function movedDrop(d: LetGo, by: readonly [number, number, number], s0: number): LetGo {
  if (!(s0 > 0)) return d;
  const long = Math.max((d.path[d.path.length - 1]?.t ?? d.t) - d.t, 0.05);
  return { ...d, path: d.path.map((p) => { const s = s0 * (1 - Math.min(Math.max((p.t - d.t) / long, 0), 1)); return { ...p, x: p.x + by[0] * s, y: p.y + by[1] * s, z: p.z + by[2] * s }; }) };
}
/** Where something that let go is at a moment, and how far it has turned. */
export function alongDrop(path: LetGo['path'], t: number): { x: number; y: number; z: number; th: number } {
  let lo = 0, hi = path.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid]!.t <= t) lo = mid; else hi = mid; }
  const a = path[lo]!, b = path[hi]!, f = b.t > a.t ? Math.min(Math.max((t - a.t) / (b.t - a.t), 0), 1) : 0;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, th: a.th + (b.th - a.th) * f };
}
/** When the parachute of something that let go opens: at the top of its own flight, or never. */
export const dropOpens = (d: LetGo): number => { if (!d.hasChute) return Infinity; let i = 0; while (i < d.path.length - 1 && d.path[i + 1]!.z > d.path[i]!.z) i++; return d.path[i]!.t; };
function moved(r: SimResult, by: readonly [number, number, number], share: (t: number) => number): SimResult {
  const tr = r.track!, k = tr.t.map(share), add = (list: number[], d: number) => list.map((v, i) => v + d * k[i]!);
  const drops = r.staging?.drops.map((d) => movedDrop(d, by, share(d.t)));
  return { ...r, track: { ...tr, x: add(tr.x, by[0]), y: add(tr.y, by[1]), z: add(tr.z, by[2]) }, ...(r.staging && drops ? { staging: { ...r.staging, drops } } : {}) };
}
/** How soon after the rod the shift is gone in a flight steered by hand, s: nobody knows yet when that one reaches its highest point. */
const SOON = 2;
/**
 * The same for a flight steered by hand, whose record may still be growing: `more` moves what was added to it since. `left` is when it leaves the rod.
 * Watched again, it is drawn exactly as it was while it was flown.
 */
export function fromPadLive(r: SimResult, lift: number, lander: boolean, left: number): { result: SimResult; more: () => void } {
  const tr = r.track; if (!tr || !tr.t.length) return { result: r, more: () => {} };
  const by = padShift(tr, lift, lander), share = (t: number) => 1 - ease((t - left) / SOON), result = moved(r, by, share), to = result.track!;
  return { result, more: () => { const gone = result.staging?.drops, all = r.staging?.drops ?? []; while (gone && gone.length < all.length) { const d = all[gone.length]!; gone.push(movedDrop(d, by, share(d.t))); } for (let i = to.x.length; i < tr.t.length; i++) { const k = share(tr.t[i]!); to.x.push(tr.x[i]! + by[0] * k); to.y.push(tr.y[i]! + by[1] * k); to.z.push(tr.z[i]! + by[2] * k); } } };
}
