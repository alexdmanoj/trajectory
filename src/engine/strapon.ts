import { analyze } from './analysis';
import { parentRadius } from './geometry';
import type { FinSet, Parent, Rocket, StrapOn } from './model';

/**
 * Do strap-on boosters (or pods) fit beside the body they hang on? Seen from behind, the rocket is a circle with fins standing on it, and so is
 * each booster; two of these can only touch where they also overlap along the rocket. All sizes here are millimetres and radians.
 */

interface Blade { phi: number; r0: number; r1: number; t: number; xa: number; xb: number }
interface Outline { r: number; xa: number; xb: number; blades: Blade[] }
/** A launch lug on the body: the launch rod runs the whole length of the rocket through it, so a booster must stay clear of that line. */
interface Rod { phi: number; r: number; at: number }

const mm = (m: number) => m * 1000;
const RAD = Math.PI / 180;

const bladesOf = (p: Parent, px: number, a: ReturnType<typeof analyze>, dx: number): Blade[] => p.children.filter((c): c is FinSet => c.type === 'fins').flatMap((f) => {
  const x = a.layout[f.id]?.x ?? a.parts.find((q) => q.id === f.id)?.x ?? px;
  const reach = Math.max(f.span, ...(f.shape === 'freeform' ? (f.points ?? []).map((q) => q[1]) : []));
  const r = mm(parentRadius(p, Math.min(Math.max(x + f.rootChord / 2 - px, 0), p.length)));
  const back = f.shape === 'freeform' ? Math.max(f.rootChord, ...(f.points ?? []).map((q) => q[0])) : f.shape === 'elliptical' ? f.rootChord : Math.max(f.rootChord, f.sweep + f.tipChord);
  return Array.from({ length: Math.max(1, Math.round(f.count)) }, (_, k) => ({ phi: ((f.angle ?? 0) + (360 * k) / f.count) * RAD, r0: r, r1: r + mm(reach), t: Math.max(mm(f.thickness), 1.2), xa: mm(x) + dx, xb: mm(x + back) + dx }));
});

const widest = (p: Parent) => (p.type === 'tube' ? p.outerDiameter : p.type === 'nose' ? p.baseDiameter : Math.max(p.foreDiameter, p.aftDiameter)) / 2;

/** The outline, seen from behind, of the body a set hangs on and of one of its boosters. */
export function outlinesFor(r: Rocket, set: StrapOn): { core: Outline; one: Outline; rods: Rod[]; design: number } | null {
  const stage = r.stages.find((s) => s.components.some((p) => p.children.some((c) => c.id === set.id)));
  if (!stage || !set.components.length) return null;
  const a = analyze(r);
  const xs = mm(a.layout[set.id]?.x ?? 0);
  const sub = analyze({ id: set.id, name: set.name, stages: [{ id: set.id, name: set.name, components: set.components }] });
  const one: Outline = { r: Math.max(...set.components.map((p) => mm(widest(p)))), xa: xs, xb: xs + mm(sub.length), blades: set.components.flatMap((p) => bladesOf(p, sub.layout[p.id]?.x ?? 0, sub, xs)).filter((b) => !set.atEjection || Math.cos(b.phi - Math.PI) < 0.87) }; // a glider's pod stands on its pylon, which is meant to touch the body
  const near = r.stages.flatMap((s) => s.components).filter((p) => { const l = a.layout[p.id]; return !!l && mm(l.x) < one.xb && mm(l.x + l.length) > one.xa; });
  const core: Outline = {
    r: Math.max(0, ...near.map((p) => mm(widest(p)))), xa: 0, xb: mm(a.length),
    blades: r.stages.flatMap((s) => s.components).flatMap((p) => bladesOf(p, a.layout[p.id]?.x ?? 0, a, 0)),
  };
  const rods: Rod[] = near.concat(stage.components.filter((p) => !near.includes(p))).flatMap((p) => {
    const f = p.children.find((c): c is FinSet => c.type === 'fins');
    const mid = f ? (f.angle ?? 0) * RAD + Math.PI / f.count : 0;
    return p.children.flatMap((c) => (c.type === 'lug' ? [{ phi: c.angle !== undefined ? c.angle * RAD : mid, r: mm(c.outerDiameter) / 2 + 0.6, at: mm(widest(p)) + mm(c.outerDiameter) / 2 }] : []));
  });
  return { core, one, rods, design: mm(set.radialOffset) };
}

/**
 * The smallest gap (mm, negative when they overlap) between one booster and everything on the body, with the booster's axis at angle `phi`, `D` from the
 * middle, turned so that its own angle `psi` faces the body.
 */
export function gapAt(core: Outline, one: Outline, rods: Rod[], D: number, phi: number, psi: number): number {
  const cx = D * Math.cos(phi), cy = D * Math.sin(phi);
  const over = (p: { xa: number; xb: number }, q: { xa: number; xb: number }) => p.xa < q.xb && q.xa < p.xb;
  let gap = D - core.r - one.r;
  const blades = one.blades.map((b) => { const d = phi + Math.PI + (b.phi - psi); return { b, ux: Math.cos(d), uy: Math.sin(d) }; });
  const STEPS = 24;
  const along = (r0: number, r1: number, fn: (r: number) => void) => { for (let i = 0; i <= STEPS; i++) fn(r0 + ((r1 - r0) * i) / STEPS); };
  /** Distance from a point to a fin of the body, seen from behind. */
  const toBlade = (x: number, y: number, f: Blade) => { const u = Math.min(Math.max(x * Math.cos(f.phi) + y * Math.sin(f.phi), f.r0), f.r1); return Math.hypot(x - u * Math.cos(f.phi), y - u * Math.sin(f.phi)); };
  for (const f of core.blades) {
    if (over(f, one)) gap = Math.min(gap, toBlade(cx, cy, f) - one.r - f.t / 2);
    for (const { b, ux, uy } of blades) if (over(f, b)) along(b.r0, b.r1, (r) => { gap = Math.min(gap, toBlade(cx + r * ux, cy + r * uy, f) - (f.t + b.t) / 2); });
  }
  for (const { b, ux, uy } of blades) along(b.r0, b.r1, (r) => { gap = Math.min(gap, Math.hypot(cx + r * ux, cy + r * uy) - core.r - b.t / 2); });
  for (const rod of rods) {
    const x = rod.at * Math.cos(rod.phi), y = rod.at * Math.sin(rod.phi);
    gap = Math.min(gap, Math.hypot(x - cx, y - cy) - one.r - rod.r);
    for (const { b, ux, uy } of blades) along(b.r0, b.r1, (r) => { gap = Math.min(gap, Math.hypot(cx + r * ux - x, cy + r * uy - y) - rod.r - b.t / 2); });
  }
  return gap;
}

/** The gap for a whole set as it is drawn, in mm: under 0 the boosters pass through a fin, the body or the launch rod. Null when there is nothing to compare. */
export function designGap(r: Rocket, set: StrapOn): number | null {
  const o = outlinesFor(r, set);
  if (!o) return null;
  const n = Math.max(1, Math.round(set.count));
  let gap = Infinity;
  for (let k = 0; k < n; k++) gap = Math.min(gap, gapAt(o.core, o.one, o.rods, o.design, (set.angle ?? 0) * RAD + (2 * Math.PI * k) / n, Math.PI));
  if (n > 1) gap = Math.min(gap, 2 * o.design * Math.sin(Math.PI / n) - 2 * o.one.r);
  return gap;
}

/** The same booster seen over a slide of `back` mm toward the tail: everywhere it passes on the way. `fat` widens its body, for a screw-on cap. */
const swept = (one: Outline, back: number, fat = 0): Outline => ({ r: one.r + fat, xa: one.xa, xb: one.xb + back, blades: one.blades.map((b) => ({ ...b, xb: b.xb + back })) });

/** How far (mm, up to `most`) every booster of a set can slide back off its mount before anything behind it is in the way. */
export function slideRoom(r: Rocket, set: StrapOn, D: number, turn: number, psi: number, fat = 0, most = 60): number {
  const o = outlinesFor(r, set);
  if (!o) return most;
  const n = Math.max(1, Math.round(set.count)), base = (set.angle ?? 0) * RAD + turn;
  const clear = (t: number) => { const one = swept(o.one, t, fat); for (let k = 0; k < n; k++) if (gapAt(o.core, one, o.rods, D, base + (2 * Math.PI * k) / n, psi) < 0.5) return false; return true; };
  let t = 0;
  while (t < most && clear(t + 1)) t++;
  return t;
}

export interface Seating { /** turn of the whole set from how it is drawn */ turn: number; /** which side of each booster faces the body */ psi: number; gap: number }
/**
 * How to stand the boosters round the body so that nothing touches, `D` mm out: as drawn when that works, otherwise the smallest turn of the set (and of
 * each booster on its own axis) that clears by `need` mm, both in place and while it slides `back` mm off its mount. `gap` is what was reached: under `need` means there is no way to fit them.
 */
export function seatSet(r: Rocket, set: StrapOn, D: number, need = 1, back = 17, fat = 0): Seating {
  const o = outlinesFor(r, set);
  if (!o) return { turn: 0, psi: Math.PI, gap: Infinity };
  const one = swept(o.one, back, fat);
  const n = Math.max(1, Math.round(set.count)), base = (set.angle ?? 0) * RAD;
  // the mount goes on the booster's body, so its own fins must leave that side free: 30 degrees each side
  const psis = [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90, -90, 120, -120, 150, -150, 180].map((d) => Math.PI + d * RAD).filter((psi) => o.one.blades.every((b) => Math.cos(b.phi - psi) < Math.cos(30 * RAD)));
  const turns = [0]; for (let d = 5; d <= 180 / n + 1e-6; d += 5) turns.push(d, -d);
  let best: Seating = { turn: 0, psi: psis[0] ?? Math.PI, gap: -Infinity };
  for (const td of turns) for (const psi of psis.length ? psis : [Math.PI]) {
    let gap = Infinity;
    for (let k = 0; k < n && gap > best.gap; k++) gap = Math.min(gap, gapAt(o.core, one, o.rods, D, base + td * RAD + (2 * Math.PI * k) / n, psi));
    if (gap > best.gap + 1e-6) best = { turn: td * RAD, psi, gap };
    if (gap >= need) return { turn: td * RAD, psi, gap };
  }
  return best;
}

/**
 * Where to put a new set so that nothing runs into anything: the smallest move forward and turn (and, if that is not enough, up to 4 mm further out) that leaves the boosters' bodies and fins
 * clear of the body's fins and the launch rod, with room behind them to slide off. It leaves the set as it is when no place is found. The set must already be on the rocket.
 */
export function settleSet(r: Rocket, set: StrapOn): boolean {
  const offset = set.offset, away = set.radialOffset, had = set.angle !== undefined, angle = set.angle ?? 0, n = Math.max(1, Math.round(set.count));
  const fits = () => (designGap(r, set) ?? 0) > -0.05 && spare(r, set) >= 1;
  if (fits()) return true;
  const turns = [0]; for (let d = 5; d <= 180 / n + 1e-6; d += 5) turns.push(d, -d);
  for (const out of [0, 0.001, 0.002, 0.004]) for (let f = 0; f <= 30; f++) for (const d of turns) {
    set.radialOffset = away + out; set.offset = offset + (set.anchor === 'bottom' ? 1 : -1) * f * 0.01; set.angle = angle + d;
    if (fits()) { if (!set.angle) delete set.angle; return true; }
  }
  set.offset = offset; set.radialOffset = away; if (had) set.angle = angle; else delete set.angle;
  return false;
}
/** The room left with the boosters turned as drawn but standing out on their printed mounts, over the 32 mm they slide back to come off. */
function spare(r: Rocket, set: StrapOn): number {
  const o = outlinesFor(r, set);
  if (!o) return Infinity;
  const n = Math.max(1, Math.round(set.count)), one = swept(o.one, 32);
  return Math.min(...Array.from({ length: n }, (_, k) => gapAt(o.core, one, o.rods, o.design + 6, (set.angle ?? 0) * RAD + (2 * Math.PI * k) / n, Math.PI)));
}

/**
 * Fit a brand-new set to the rocket it was just added to: clear of the fins, and not reaching past the tip of the nose. On a short rocket the boosters
 * start out shorter, down to what their motor needs.
 */
export function fitNewSet(r: Rocket, set: StrapOn): void {
  const nose = set.components.find((p) => p.type === 'nose'), tube = set.components.find((p) => p.type === 'tube');
  const start = { offset: set.offset, radialOffset: set.radialOffset, nose: nose?.length ?? 0, tube: tube?.length ?? 0 };
  const motor = Math.max(0, ...(tube?.children ?? []).map((c) => (c.type === 'motor' ? c.motorLength : 0)));
  for (const [kn, len] of [[1, 1], [2 / 3, 0.8], [2 / 3, 2 / 3], [1 / 2, 2 / 3]] as const) {
    set.offset = start.offset; set.radialOffset = start.radialOffset; delete set.angle;
    if (nose) nose.length = start.nose * kn;
    if (tube) tube.length = Math.min(start.tube, Math.max(start.tube * len, motor + 0.03));
    if (settleSet(r, set) && (analyze(r).layout[set.id]?.x ?? 0) >= 0) return;
  }
  // nothing fits well: leave it the usual size, clear of the fins if that can be done
  set.offset = start.offset; set.radialOffset = start.radialOffset; delete set.angle;
  if (nose) nose.length = start.nose;
  if (tube) tube.length = start.tube;
  settleSet(r, set);
}
