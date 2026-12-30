import type { Analysis } from '../engine/analysis';
import { extendFinRoot, finOutline, finSpan, parentRadius, setFinSpan } from '../engine/geometry';
import { findById, isParent, type FinSet, type Rocket } from '../engine/model';
import { useDesign } from '../store/design';

/**
 * The dots and grips that resize the selected part. The side view and the 3D view both use these, so a drag does the same thing in either one.
 * A drag is told in two distances, in metres: how far the pointer went `along` the rocket toward the tail, and how far `out` from the middle.
 */
export type Grab =
  | { kind: 'length'; id: string; start: number }
  | { kind: 'diameter'; id: string; field: string; start: number }
  /** The front corner of a fin's tip: how far the tip is set back, and how far the fin sticks out. */
  | { kind: 'fin'; id: string; sweep: number; span: number }
  | { kind: 'finpoint'; id: string; index: number; points: Array<[number, number]> }
  | { kind: 'ellipse'; id: string; span: number }
  /** The grip on the tip edge: changes only how far the fin sticks out. */
  | { kind: 'span'; id: string; span: number }
  /** The grip where the fin meets the body, toward the nose: lengthens the fin along the body. */
  | { kind: 'root'; id: string; snap: FinSet };

/** Change the design to what the drag has reached: `along` and `out` count from where the drag began. */
export function applyGrab(g: Grab, along: number, out: number): void {
  const { edit, update } = useDesign.getState();
  const fin = (key: string, change: (f: FinSet) => void) => update((r) => { const c = findById(r, g.id)?.c; if (c?.type === 'fins') change(c); }, `${key}-${g.id}`);
  switch (g.kind) {
    case 'length': edit(g.id, { length: Math.max(0.005, g.start + along) }); break;
    case 'diameter': edit(g.id, { [g.field]: Math.max(0.003, g.start + 2 * out) }); break;
    case 'fin': edit(g.id, { sweep: g.sweep + along, span: Math.max(0.002, g.span + out) }); break;
    case 'ellipse': edit(g.id, { span: Math.max(0.002, g.span + out) }); break;
    case 'finpoint': edit(g.id, { points: g.points.map(([x, y], i) => (i === g.index ? [x + along, Math.max(0.001, y + out)] : [x, y]) as [number, number]) }); break;
    case 'span': fin('fin-span', (f) => setFinSpan(f, Math.max(0.002, g.span + out))); break;
    case 'root': fin('fin-root', (f) => { const t = structuredClone(g.snap); extendFinRoot(t, -along); Object.assign(f, { rootChord: t.rootChord, sweep: t.sweep, points: t.points, offset: t.offset }); }); break;
  }
}

/** Letting go of a grip is not a click on whatever lies behind it: that would pick another part, or none. */
export function endGrab(): void {
  const quiet = (e: Event) => e.stopPropagation();
  window.addEventListener('click', quiet, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', quiet, { capture: true }), 60); // the click comes at once or, after a cancelled touch, never
}

export interface Grip {
  key: string; grab: Grab; title: string;
  /** Where it is: behind the tip of the nose, and out from the middle of the body part it is on, m. */
  x: number; r: number;
  /** `axis`: on the middle line. `edge`: on the outside of the body, on whichever side can be seen. `fin`: in the plane of one of the fins. */
  on: 'axis' | 'edge' | 'fin';
  /** Which way it can go: along the rocket, out from it, or both. */
  goes: 'along' | 'out' | 'both';
  /** A round dot, or a wide grip with arrows. */
  bar?: boolean;
}

/** The grips of one part, for a view that places them itself. The same ones, at the same places, as the side view draws. */
export function gripsOf(rocket: Rocket, id: string | null, a: Analysis): Grip[] {
  const e = id ? findById(rocket, id) : null;
  if (!e) return [];
  const c = e.c;
  if (isParent(c)) {
    const x0 = a.layout[c.id]?.x ?? 0, field = c.type === 'tube' ? 'outerDiameter' : c.type === 'nose' ? 'baseDiameter' : 'aftDiameter';
    const start = c.type === 'tube' ? c.outerDiameter : c.type === 'nose' ? c.baseDiameter : c.aftDiameter;
    return [
      { key: 'length', grab: { kind: 'length', id: c.id, start: c.length }, title: 'Drag to change length', x: x0 + c.length, r: 0, on: 'axis', goes: 'along' },
      { key: 'diameter', grab: { kind: 'diameter', id: c.id, field, start }, title: 'Drag to change diameter', x: c.type === 'tube' ? x0 + c.length / 2 : x0 + c.length, r: parentRadius(c, c.length), on: 'edge', goes: 'out' },
    ];
  }
  const part = a.parts.find((q) => q.id === c.id);
  if (c.type !== 'fins' || !part || !e.parent) return [];
  const R = parentRadius(e.parent, Math.min(Math.max(part.x + c.rootChord / 2 - (a.layout[e.parent.id]?.x ?? 0), 0), e.parent.length));
  const shape = c.shape ?? 'trapezoid', line = finOutline(c), at = (p: readonly [number, number]) => ({ x: part.x + p[0], r: R + p[1], on: 'fin' as const });
  const out: Grip[] = [];
  if (shape !== 'elliptical') {
    const top = Math.max(...line.map((q) => q[1])), edge = line.filter((q) => q[1] > top - 1e-5);
    out.push({ key: 'span', grab: { kind: 'span', id: c.id, span: finSpan(c) }, title: 'Drag out or in to change the fin length', ...at([edge.reduce((t, q) => t + q[0], 0) / edge.length, top]), goes: 'out', bar: true });
  }
  out.push({ key: 'root', grab: { kind: 'root', id: c.id, snap: structuredClone(c) }, title: 'Drag along the body to make the fin longer or shorter where it meets the body', ...at([0, 0]), goes: 'along', bar: true });
  if (shape === 'trapezoid') out.push({ key: 'fin', grab: { kind: 'fin', id: c.id, sweep: c.sweep, span: c.span }, title: 'Drag to change fin sweep and span', ...at(line[3]!), goes: 'both' });
  if (shape === 'elliptical') out.push({ key: 'ellipse', grab: { kind: 'ellipse', id: c.id, span: c.span }, title: 'Drag to change the span', ...at([c.rootChord / 2, c.span]), goes: 'out' });
  if (shape === 'freeform') (c.points ?? []).forEach((p, i) => out.push({ key: `point-${i}`, grab: { kind: 'finpoint', id: c.id, index: i, points: c.points ?? [] }, title: 'Drag to move this corner of the fin', ...at(p), goes: 'both' }));
  return out;
}

// ---- following the pointer in 3D ----

export type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** How far along the line from `p` toward `v` (a unit vector) it passes closest to the line of sight. Null when it is looked at end-on, where that says nothing. */
export function alongLine(eye: V3, ray: V3, p: V3, v: V3): number | null {
  const w = sub(eye, p), b = dot(ray, v), k = 1 - b * b;
  return k < 0.02 ? null : (dot(w, v) - dot(w, ray) * b) / k;
}

/**
 * Where the pointer has taken a grip that starts at `p`: metres toward the tail and metres out. `tail` and `out` are the unit vectors for those two. A
 * grip that goes both ways follows the pointer in its fin's plane; seen edge-on that plane cannot be pointed at, and each way is then followed by itself.
 */
export function reached(eye: V3, ray: V3, p: V3, tail: V3, out: V3, goes: Grip['goes']): { along: number; out: number } | null {
  // decided by where the grip is, not where the pointer is, so it cannot change in the middle of a drag and make the grip jump
  const n = cross(tail, out), w = sub(p, eye), flat = Math.abs(dot(n, w)) < 0.2 * Math.hypot(w[0], w[1], w[2]), facing = dot(n, ray);
  if (goes === 'both' && !flat) {
    if (Math.abs(facing) < 1e-3) return null;
    const t = dot(w, n) / facing, h: V3 = [eye[0] + t * ray[0] - p[0], eye[1] + t * ray[1] - p[1], eye[2] + t * ray[2] - p[2]];
    return t > 0 ? { along: dot(h, tail), out: dot(h, out) } : null;
  }
  const x = goes === 'out' ? 0 : alongLine(eye, ray, p, tail), y = goes === 'along' ? 0 : alongLine(eye, ray, p, out);
  if (goes === 'both') return x === null && y === null ? null : { along: x ?? 0, out: y ?? 0 };
  return x === null || y === null ? null : { along: x, out: y };
}

/** Which of `n` fins, the first at `first` radians, is seen most from the side by an eye in direction `look` (x and z, from the rocket). `last` keeps its place until another is clearly better. */
export function bestFin(n: number, first: number, look: readonly [number, number], last = -1): number {
  const L = Math.hypot(look[0], look[1]) || 1;
  // a fin at angle phi stands out toward (cos phi, -sin phi); the more that is across the view the better, and a little better still on the right or in front
  const score = (k: number) => { const phi = first + (2 * Math.PI * k) / n, x = Math.cos(phi), z = -Math.sin(phi), across = (x * look[1] - z * look[0]) / L, front = (x * look[0] + z * look[1]) / L; return Math.abs(across) + 0.04 * Math.sign(across) + 0.06 * front + (k === last ? 0.12 : 0); };
  let best = 0;
  for (let k = 1; k < n; k++) if (score(k) > score(best) + 1e-9) best = k;
  return best;
}
