import { altimeterOf } from './altimeter';
import { analyze } from './analysis';
import { finOutline, parentRadius, profile, whistleFor } from './geometry';
import type { BodyTube, Component, FinSet, LaunchLug, MotorMount, NoseCone, Parent, Rocket, StrapOn } from './model';
import { seatSet, slideRoom } from './strapon';

/**
 * A ready-to-print STL of the rocket: the design cut into pieces that print without supports (nose cone tip up, tubes and fin cans standing
 * on their back ends, transitions on their wide ends), set out side by side on one or more build plates. Millimetres, Z up.
 * Overlapping shells are fine: every slicer merges them, so a fin is a separate closed solid that sinks into the wall of its tube.
 *
 * Ready to print means few pieces to assemble: the launch lug is already on the tube, the fin can has the motor mount built in with a
 * thread at its back end and a cap that screws into it, the can has its own shoulder that slides into the tube ahead of it, and raised
 * text can be put on the body.
 */

type V = [number, number, number];
/** One closed solid as a flat list of triangles (9 numbers each). */
export type Shell = number[];

export interface PrintOptions {
  /** Build plate size, mm. */
  bedX: number; bedY: number; bedZ: number;
  /** Diameter of the launch rod, mm: the hole in the lug is made to fit it. 3.2 (1/8 inch) when left out. */
  rod?: number;
  /** Gap left between a part and the part it slides into, mm. */
  clearance: number;
  /** Raised text on the body: the letters (see TextBitmap) and how far they stand out, mm. */
  label?: { bitmap: TextBitmap; raise: number; /** Read from the front of the rocket to the back (tops of the letters to the right) instead of upward. */ down?: boolean };
}
export const DEFAULT_PRINT: PrintOptions = { bedX: 220, bedY: 220, bedZ: 250, clearance: 0.2 };

export interface PrintPiece { name: string; note: string; w: number; d: number; h: number; plate: number; shells: Shell[] }
/** `parts`: the same pieces one to a file, each in its printing position on its own. */
export interface PrintPlate { stl: Uint8Array; parts: Array<{ name: string; stl: Uint8Array }>; pieces: PrintPiece[]; plates: number; warnings: string[]; /** Weight of all the pieces if printed solid in PLA, grams (an upper bound: a slicer's infill makes thick parts lighter). */ solidMassG: number }

const MIN_WALL = 1.2; // thinner than this does not print well
const GAP = 8, EDGE = 5;

function volume(t: Shell): number {
  let v = 0;
  for (let i = 0; i < t.length; i += 9) {
    const ax = t[i]!, ay = t[i + 1]!, az = t[i + 2]!, bx = t[i + 3]!, by = t[i + 4]!, bz = t[i + 5]!, cx = t[i + 6]!, cy = t[i + 7]!, cz = t[i + 8]!;
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}
function area2(a: V, b: V, c: V): number {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  return x * x + y * y + z * z;
}
/** Turn the triangles round if they came out inside-out, so every shell points outward. */
function outward(t: Shell): Shell {
  if (volume(t) >= 0) return t;
  const o: Shell = [];
  for (let i = 0; i < t.length; i += 9) o.push(t[i]!, t[i + 1]!, t[i + 2]!, t[i + 6]!, t[i + 7]!, t[i + 8]!, t[i + 3]!, t[i + 4]!, t[i + 5]!);
  return o;
}
function push(t: Shell, a: V, b: V, c: V) { if (area2(a, b, c) > 1e-14) t.push(...a, ...b, ...c); }

/** Spin a closed outline of [radius, height] points once round the Z axis. Edges lying on the axis vanish, so the tip of a cone closes itself. */
export function revolve(loop: Array<[number, number]>, segs: number): Shell {
  const t: Shell = [];
  const P = (r: number, z: number, j: number): V => { const a = (2 * Math.PI * (j % segs)) / segs; return [r * Math.cos(a), r * Math.sin(a), z]; };
  for (let i = 0; i < loop.length; i++) {
    const [ra, za] = loop[i]!, [rb, zb] = loop[(i + 1) % loop.length]!;
    if (ra < 1e-9 && rb < 1e-9) continue;
    for (let j = 0; j < segs; j++) {
      const A0 = P(ra, za, j), A1 = P(ra, za, j + 1), B0 = P(rb, zb, j), B1 = P(rb, zb, j + 1);
      push(t, A0, B0, B1); push(t, A0, B1, A1);
    }
  }
  return outward(t);
}

/** Like `revolve`, but only the part of the turn from angle `a0` to `a1` (radians), closed off with a flat end at each side. */
export function revolveArc(loop: Array<[number, number]>, a0: number, a1: number, segs: number): Shell {
  const t: Shell = [];
  let ar = 0;
  for (let i = 0; i < loop.length; i++) { const p = loop[i]!, q = loop[(i + 1) % loop.length]!; ar += p[0] * q[1] - q[0] * p[1]; }
  const ring = ar > 0 ? [...loop].reverse() : loop; // clockwise in (radius, height), so the sides of the sweep face outward
  const n = Math.max(2, Math.ceil((segs * (a1 - a0)) / (2 * Math.PI)));
  const P = (r: number, z: number, j: number): V => { const a = a0 + ((a1 - a0) * j) / n; return [r * Math.cos(a), r * Math.sin(a), z]; };
  for (let i = 0; i < ring.length; i++) {
    const [ra, za] = ring[i]!, [rb, zb] = ring[(i + 1) % ring.length]!;
    if (ra < 1e-9 && rb < 1e-9) continue;
    for (let j = 0; j < n; j++) {
      const A0 = P(ra, za, j), A1 = P(ra, za, j + 1), B0 = P(rb, zb, j), B1 = P(rb, zb, j + 1);
      push(t, A0, B0, B1); push(t, A0, B1, A1);
    }
  }
  for (const [a, b, c] of triangulate(ring)) {
    const q = (k: number, j: number) => P(ring[k]![0], ring[k]![1], j);
    push(t, q(a, 0), q(b, 0), q(c, 0)); // the start side: the solid lies on the far side of it
    push(t, q(a, n), q(c, n), q(b, n));
  }
  return outward(t);
}

/** Cut a flat outline into triangles by clipping ears. Works for any simple outline, convex or not. */
function triangulate(poly: Array<[number, number]>): Array<[number, number, number]> {
  const n = poly.length;
  if (n < 3) return [];
  let ar = 0;
  for (let i = 0; i < n; i++) { const a = poly[i]!, b = poly[(i + 1) % n]!; ar += a[0] * b[1] - b[0] * a[1]; }
  const idx = [...Array(n).keys()];
  if (ar < 0) idx.reverse();
  const cross = (a: number, b: number, c: number) => (poly[b]![0] - poly[a]![0]) * (poly[c]![1] - poly[a]![1]) - (poly[b]![1] - poly[a]![1]) * (poly[c]![0] - poly[a]![0]);
  const inside = (p: number, a: number, b: number, c: number) => cross(a, b, p) >= -1e-12 && cross(b, c, p) >= -1e-12 && cross(c, a, p) >= -1e-12;
  const out: Array<[number, number, number]> = [];
  let guard = n * n + 10;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length]!, b = idx[k]!, c = idx[(k + 1) % idx.length]!;
      if (cross(a, b, c) <= 1e-12) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      out.push([a, b, c]); idx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) { // a degenerate corner (three in a line): drop the flattest vertex and carry on
      let best = 0, bv = Infinity;
      for (let k = 0; k < idx.length; k++) { const c = Math.abs(cross(idx[(k + idx.length - 1) % idx.length]!, idx[k]!, idx[(k + 1) % idx.length]!)); if (c < bv) { bv = c; best = k; } }
      idx.splice(best, 1);
    }
  }
  if (idx.length === 3) out.push([idx[0]!, idx[1]!, idx[2]!]);
  return out;
}

/** A flat outline pushed through a thickness. `map` places a point (along, out, sideways) in space. */
export function prism(outline: Array<[number, number]>, thick: number, map: (u: number, v: number, w: number) => V): Shell {
  const t: Shell = [];
  let ar = 0;
  for (let i = 0; i < outline.length; i++) { const p = outline[i]!, q = outline[(i + 1) % outline.length]!; ar += p[0] * q[1] - q[0] * p[1]; }
  const poly = ar < 0 ? [...outline].reverse() : outline; // counter-clockwise, so the caps and sides agree
  const h = thick / 2, n = poly.length;
  for (const [a, b, c] of triangulate(poly)) {
    push(t, map(...poly[a]!, -h), map(...poly[c]!, -h), map(...poly[b]!, -h));
    push(t, map(...poly[a]!, h), map(...poly[b]!, h), map(...poly[c]!, h));
  }
  for (let i = 0; i < n; i++) {
    const [u1, v1] = poly[i]!, [u2, v2] = poly[(i + 1) % n]!;
    push(t, map(u1, v1, -h), map(u2, v2, -h), map(u2, v2, h)); push(t, map(u1, v1, -h), map(u2, v2, h), map(u1, v1, h));
  }
  return outward(t);
}

/** The part of a polygon where `g` is not negative (one straight cut). */
function clipPoly(poly: Array<[number, number]>, g: (q: [number, number]) => number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const add = (q: [number, number]) => { const l = out[out.length - 1]; if (!l || Math.abs(l[0] - q[0]) > 1e-9 || Math.abs(l[1] - q[1]) > 1e-9) out.push(q); };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!, ga = g(a), gb = g(b);
    if (ga >= 0) add(a);
    if (ga >= 0 !== gb >= 0) { const t = ga / (ga - gb); add([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  if (out.length > 1) { const f = out[0]!, l = out[out.length - 1]!; if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) out.pop(); }
  return out;
}

const segsFor = (r: number) => Math.max(48, Math.min(180, Math.round(r * 5)));
const mm = (m: number) => m * 1000;

function tubeLoop(ro: number, ri: number, len: number): Array<[number, number]> {
  return ri > 0.05 ? [[ro, 0], [ro, len], [ri, len], [ri, 0]] : [[ro, 0], [ro, len], [0, len], [0, 0]];
}

/* ---------- screw threads ----------
 * A 90-degree V thread, 3 mm pitch and 1 mm deep: steep enough that it prints without supports, loose enough (about 0.3 mm each side) that
 * printed parts turn on each other. Right-handed. The ridge is a closed solid that sinks a little into its core, so slicers merge them. */
const PITCH = 3, T_DEPTH = 1, T_CREST = 0.4, T_EMBED = 0.5;

/** One helical ridge standing from radius rBase out (or in) to rCrest, between heights z0 and z1. */
export function helixRidge(rBase: number, rCrest: number, z0: number, z1: number, segs = 48, relief: { start?: boolean; end?: boolean } = {}): Shell {
  const s = rCrest > rBase ? 1 : -1;
  const rEmb = rBase - s * T_EMBED, wb = T_CREST + 2 * Math.abs(rCrest - rBase), wc = T_CREST;
  const K = Math.max(Math.floor(((z1 - z0 - wb) / PITCH) * segs), 2);
  const half = segs / 2;
  // thread-start relief: the first (and/or last) half turn grows from a low ridge to full height, so the two threads meet gently and start without jamming
  const grow = (k: number) => Math.min(relief.start ? 0.2 + (0.8 * k) / half : 1, relief.end ? 0.2 + (0.8 * (K - k)) / half : 1, 1);
  const ring = (k: number): V[] => {
    const a = (2 * Math.PI * k) / segs, zc = z0 + wb / 2 + (PITCH * k) / segs, f = grow(k);
    const h = Math.abs(rCrest - rBase) * f, rc = rBase + s * h, w = wc + 2 * h;
    const prof: Array<[number, number]> = [[rEmb, -w / 2], [rBase, -w / 2], [rc, -wc / 2], [rc, wc / 2], [rBase, w / 2], [rEmb, w / 2]];
    return prof.map(([r, dz]) => [r * Math.cos(a), r * Math.sin(a), zc + dz] as V);
  };
  const prof = { length: 6 };
  const t: Shell = [];
  let prev = ring(0);
  const first = prev;
  for (let k = 1; k <= K; k++) {
    const cur = ring(k);
    for (let i = 0; i < prof.length; i++) {
      const j = (i + 1) % prof.length;
      push(t, prev[i]!, prev[j]!, cur[j]!); push(t, prev[i]!, cur[j]!, cur[i]!);
    }
    prev = cur;
  }
  for (let i = 1; i < prof.length - 1; i++) { push(t, first[0]!, first[i + 1]!, first[i]!); push(t, prev[0]!, prev[i]!, prev[i + 1]!); }
  return outward(t);
}

/* ---------- a launch lug standing on the body ---------- */

/** The launch rod most kits come with is 1/8 inch (3.18 mm); the lug's hole is sized for the rod you choose. */
export const DEFAULT_ROD = 3.2;
const LUG_PLAY = 0.5, LUG_WALL = 0.9;
/**
 * The size a lug is printed at. The hole is never smaller than the rod plus a little play, however thin the lug is drawn, and the wall is
 * never thinner than a printer can lay down (two lines of plastic): where the drawing asks for less, the lug grows outward, not inward.
 * Radii in mm: `lo` outside, `li` the hole.
 */
export function lugDims(outerD: number, thick: number, rod = DEFAULT_ROD): { lo: number; li: number } {
  const hole = Math.max(outerD - 2 * thick, rod + LUG_PLAY);
  return { li: hole / 2, lo: hole / 2 + Math.max(thick, LUG_WALL) };
}

/**
 * A lug (a short tube the launch rod slides through) fused to the body: a tube beside it, sunk a little into the wall. Its back end is cut at
 * 45 degrees, rising away from the body, so the first layers have something to stand on and it prints with no supports. `zStart` is the height
 * of its back end on the outside of the lug, `phi` the angle round the body.
 */
export function lugShell(ro: number, outerD: number, thick: number, zStart: number, zLen: number, phi: number, rod = DEFAULT_ROD): Shell {
  const { lo, li } = lugDims(outerD, thick, rod), wall = lo - li;
  const sink = Math.min(0.9, wall * 0.6), rc = ro + lo - sink, segs = Math.max(24, Math.round(lo * 6));
  const ux = Math.cos(phi), uy = Math.sin(phi), wx = -uy, wy = ux, cx = rc * ux, cy = rc * uy, top = zStart + zLen;
  const floor = (u: number) => Math.max(0, zStart - (lo - u));
  const P = (r: number, j: number, z: number | null): V => {
    const a = (2 * Math.PI * (j % segs)) / segs, u = r * Math.cos(a), w = r * Math.sin(a);
    return [cx + u * ux + w * wx, cy + u * uy + w * wy, z ?? floor(u)];
  };
  const t: Shell = [];
  const quad = (a: V, b: V, c: V, d: V) => { push(t, a, b, c); push(t, a, c, d); };
  for (let j = 0; j < segs; j++) {
    quad(P(lo, j, null), P(lo, j + 1, null), P(lo, j + 1, top), P(lo, j, top));       // outside
    quad(P(li, j + 1, null), P(li, j, null), P(li, j, top), P(li, j + 1, top));       // the rod hole
    quad(P(lo, j, top), P(lo, j + 1, top), P(li, j + 1, top), P(li, j, top));         // front end
    quad(P(lo, j, null), P(li, j, null), P(li, j + 1, null), P(lo, j + 1, null));     // the slanted back end
  }
  return outward(t);
}

/* ---------- raised text ---------- */

/** Ink map of a line of text: `data[row * w + col]` is 1 where a letter is. Text reads along the rocket (col), its height runs round it (row, top first). */
export interface TextBitmap { w: number; h: number; data: Uint8Array }
/** Size of one bitmap pixel on the rocket, mm. Finer than a 0.4 mm nozzle can draw. */
export const TEXT_RES = 0.4;

/** A block of a ring: radii r0..r1, angles a0..a1 (radians), heights z0..z1. */
function arcBlock(r0: number, r1: number, a0: number, a1: number, z0: number, z1: number): Shell {
  const n = Math.max(1, Math.ceil((a1 - a0) / 0.105));
  const P = (r: number, j: number, z: number): V => { const a = a0 + ((a1 - a0) * j) / n; return [r * Math.cos(a), r * Math.sin(a), z]; };
  const t: Shell = [];
  const quad = (a: V, b: V, c: V, d: V) => { push(t, a, b, c); push(t, a, c, d); };
  for (let j = 0; j < n; j++) {
    quad(P(r1, j, z0), P(r1, j + 1, z0), P(r1, j + 1, z1), P(r1, j, z1));
    quad(P(r0, j + 1, z0), P(r0, j, z0), P(r0, j, z1), P(r0, j + 1, z1));
    quad(P(r1, j, z1), P(r1, j + 1, z1), P(r0, j + 1, z1), P(r0, j, z1));
    quad(P(r1, j, z0), P(r0, j, z0), P(r0, j + 1, z0), P(r1, j + 1, z0));
  }
  quad(P(r0, 0, z0), P(r1, 0, z0), P(r1, 0, z1), P(r0, 0, z1));
  quad(P(r0, n, z1), P(r1, n, z1), P(r1, n, z0), P(r0, n, z0));
  return outward(t);
}

/**
 * Letters standing proud of a tube of outer radius `ro`, centred at height `zc` and angle `phi`, reading upward. They are cut into as few
 * blocks as possible (runs of ink, joined with the identical runs below). Shrinks to fit `maxLen` along the tube. Returns the blocks and the
 * size of one pixel actually used.
 */
export function textShells(bm: TextBitmap, ro: number, zc: number, phi: number, maxLen: number, raise: number): { shells: Shell[]; px: number } {
  const px = Math.min(TEXT_RES, maxLen / Math.max(bm.w, 1), (1.6 * ro) / Math.max(bm.h, 1));
  const used = new Uint8Array(bm.w * bm.h), shells: Shell[] = [];
  const ink = (c: number, r: number) => bm.data[r * bm.w + c] === 1 && !used[r * bm.w + c];
  for (let r = 0; r < bm.h; r++) for (let c = 0; c < bm.w; c++) {
    if (!ink(c, r)) continue;
    let c1 = c; while (c1 < bm.w && ink(c1, r)) c1++;
    let r1 = r + 1;
    for (; r1 < bm.h; r1++) { let all = true; for (let k = c; k < c1; k++) if (!ink(k, r1)) { all = false; break; } if (!all) break; }
    for (let rr = r; rr < r1; rr++) for (let k = c; k < c1; k++) used[rr * bm.w + k] = 1;
    shells.push(arcBlock(ro - 0.4, ro + raise, phi + ((r - bm.h / 2) * px) / ro, phi + ((r1 - bm.h / 2) * px) / ro, zc + (c - bm.w / 2) * px, zc + (c1 - bm.w / 2) * px));
  }
  return { shells, px };
}

/* ---------- walls with holes and slots cut in them ---------- */

const TAU = Math.PI * 2;
/** A hole in a wall, in angle (radians round the axis) and height. Angles may wrap past 2 pi. */
export interface Gap { a0: number; a1: number; z0: number; z1: number }

/**
 * A ring (radii r0..r1, heights z0..z1) with holes cut through its wall. There is no boolean cut here: the wall is laid out as a grid
 * of cells, the cells inside a hole are dropped, and the rest are joined into as few blocks as they can be.
 */
export function ringBlocks(r0: number, r1: number, z0: number, z1: number, gaps: Gap[]): Shell[] {
  const norm = (a: number) => ((a % TAU) + TAU) % TAU;
  const as = new Set<number>([0, TAU]), zs = new Set<number>([z0, z1]);
  for (const g of gaps) { as.add(norm(g.a0)); as.add(norm(g.a1)); if (g.z0 > z0 && g.z0 < z1) zs.add(g.z0); if (g.z1 > z0 && g.z1 < z1) zs.add(g.z1); }
  const A = [...as].sort((p, q) => p - q), Z = [...zs].sort((p, q) => p - q);
  const cols = A.length - 1, rows = Z.length - 1;
  const solid = (c: number, r: number) => {
    const ac = (A[c]! + A[c + 1]!) / 2, zc = (Z[r]! + Z[r + 1]!) / 2;
    return !gaps.some((g) => norm(ac - g.a0) < g.a1 - g.a0 && zc > g.z0 && zc < g.z1);
  };
  const used = new Uint8Array(cols * rows), out: Shell[] = [];
  const free = (c: number, r: number) => solid(c, r) && !used[r * cols + c];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (!free(c, r)) continue;
    let r1b = r + 1; while (r1b < rows && free(c, r1b)) r1b++;
    let c1 = c + 1;
    for (; c1 < cols; c1++) { let all = true; for (let k = r; k < r1b; k++) if (!free(c1, k)) { all = false; break; } if (!all) break; }
    for (let k = r; k < r1b; k++) for (let j = c; j < c1; j++) used[k * cols + j] = 1;
    out.push(arcBlock(r0, r1, A[c]!, A[c1]!, Z[r]!, Z[r1b]!));
  }
  return out;
}

/** A pin standing out of a wall: a diamond (so it prints without supports) from radius rIn to rOut, centred at height zc and angle psi. */
export function pinShell(rIn: number, rOut: number, zc: number, psi: number, half: number): Shell {
  const c = Math.cos(psi), s = Math.sin(psi), rm = (rIn + rOut) / 2;
  const diamond: Array<[number, number]> = [[0, -half], [half, 0], [0, half], [-half, 0]];
  return prism(diamond, rOut - rIn, (u, v, w) => { const r = rm + w; return [r * c - v * s, r * s + v * c, zc + u]; });
}

/* ---------- the twist-lock joint ---------- */

/** Sizes of the twist-lock between a fin can and the tube ahead of it. All mm. */
export interface Twist {
  /** Half the width of a pin (a diamond), and the width of the slot it runs in. */
  pin: number; slot: number;
  /** Height of the pin above the end face of the can, which is also the height of the slot's cross-leg above the tube's end. */
  at: number;
  /** Arc length of the cross-leg, mm. */
  run: number;
  /** Height of the shoulder, and of the zone at the end of the tube that carries the slots. */
  shoulder: number; zone: number;
  /** Where the two pins sit round the shoulder, radians from the lug side: not opposite each other, so there is only one way in. */
  pins: [number, number];
}
export function twistFor(ro: number, ri: number, clearance: number): Twist {
  // The slot is generous: the pin has about 0.6 mm to spare on each side. Printed parts come out a little oversize, and a slot that was only just
  // wider than the pin made the joint bind and snap the pin. The shoulder is long, so the tube still sits on it without rocking.
  const pin = 1.9, slot = 2 * pin + 1.1 + clearance * 0.5, at = 8;
  return { pin, slot, at, run: 9, shoulder: Math.min(Math.max(ro * 2, 30), 38), zone: at + slot / 2 + 4, pins: [Math.PI / 2, Math.PI / 2 + (140 * Math.PI) / 180] };
}

/** The L-shaped slots in the end of the tube ahead of the can: down the tube (the pin goes in), then round it (twist to lock). `phiL` is the angle of the lug. */
export function twistSlots(ro: number, ri: number, phiL: number, tw: Twist): Gap[] {
  const rm = (ri + ro) / 2, run = tw.run / rm, dw = tw.slot / 2 / rm;
  return tw.pins.flatMap((q) => { const s0 = phiL + q - run; return [{ a0: s0 - dw, a1: s0 + dw, z0: -1, z1: tw.at + tw.slot / 2 }, { a0: s0 - dw, a1: s0 + run + dw, z0: tw.at - tw.slot / 2, z1: tw.at + tw.slot / 2 }]; });
}

/* ---------- the altimeter holder in a nose cone ---------- */

export const HOLD_PLAY = 0.6, HOLD_WALL = 1.2, HOLD_SEAT = 3.5;
export interface Holder {
  shells: Shell[];
  /** Height of the holder above the shoulder end of the nose cone (mm): it stands on the plate, so it prints with nothing to bridge. */
  height: number;
  /** Radius of the smallest circle that still holds the box with its walls: the cone and shoulder must be at least this wide all the way up. */
  need: number;
}
/**
 * A box for a small altimeter, standing on the plate inside the shoulder and rising into the base of the cone. `L`, `W`, `T` are the altimeter's
 * length (along the rocket), width and thickness in mm. Four thin walls make the box; the two long walls have an arch under them, 3.5 mm high,
 * for a cable tie or strap to run under the altimeter and hold it in; a small diamond bar across the top stops it sliding up. The walls reach out
 * to the shoulder's wall (`sIn`) and are fused into it, so the box is part of the nose cone. Nothing in it overhangs more than 45 degrees.
 */
export function altimeterHolder(L: number, W: number, T: number, sIn: number): Holder {
  const t = HOLD_WALL, yP = W / 2 + HOLD_PLAY + t / 2, xP = T / 2 + HOLD_PLAY + t / 2, e = 0.6, hb = 1.6, ha = HOLD_SEAT;
  const zBar = HOLD_SEAT + L + 0.6 + hb, height = zBar + hb + 0.4;
  const X = Math.sqrt(Math.max((sIn + e) ** 2 - (yP + t / 2) ** 2, 1)), Y = Math.sqrt(Math.max((sIn + e) ** 2 - (xP + t / 2) ** 2, 1));
  const shells: Shell[] = [];
  for (const sg of [-1, 1]) {
    // the long walls, each with an arch in its foot
    const arch: Array<[number, number]> = [[-X, 0], [-ha, 0], [0, ha], [ha, 0], [X, 0], [X, height], [-X, height]];
    shells.push(prism(arch, t, (u, v, w) => [u, sg * yP + w, v]));
    // the short walls
    const wall: Array<[number, number]> = [[-Y, 0], [Y, 0], [Y, height], [-Y, height]];
    shells.push(prism(wall, t, (u, v, w) => [sg * xP + w, u, v]));
  }
  const diamond: Array<[number, number]> = [[0, -hb], [hb, 0], [0, hb], [-hb, 0]];
  shells.push(prism(diamond, 2 * xP, (u, v, w) => [w, u, zBar + v]));
  return { shells, height, need: Math.hypot(W / 2 + HOLD_PLAY + t, T / 2 + HOLD_PLAY + t) };
}

/* ---------- the nose cone's weight pocket and cord bar ---------- */

/**
 * Parts inside a hollow nose cone. A weight pocket in the tip: a floor shaped like an umbrella (45 degrees, so it prints with no supports) with
 * a hole in the middle. Shot or clay pushed up through the hole falls onto the slope and cannot find its way back to the hole. And a bar across
 * the open base, a little off centre so it leaves the hole clear, to tie the shock cord to.
 * `inner(z)` is the radius of the empty space at height z (z = 0 at the open base); `len` the length of the cone.
 */
export function noseInsides(inner: (z: number) => number, len: number, baseR: number, seg: number, withFloor = true, withBar = true): Shell[] {
  const out: Shell[] = [];
  const rh = Math.min(Math.max(0.3 * baseR, 3), 7), tw = 1.8;
  // the floor goes as far up the cone as leaves room for it: its middle at 60% of the way to the tip, lower if the cone is slim
  let zc = len * 0.6;
  while (zc > 20 && inner(zc) < rh + 2.5) zc -= 1;
  // the floor: find the height where its rim meets the wall, rising 45 degrees to the hole in the middle
  if (withFloor && zc > 20 && inner(zc) >= rh + 2.5) {
    let ze = zc;
    for (; ze > 6; ze -= 0.25) if (ze + (inner(ze) - rh) <= zc) break;
    const rc = inner(ze);
    if (ze > 6 && rc > rh + 2) out.push(revolve([[rh, zc], [rc + 0.4, zc - (rc + 0.4 - rh)], [rc + 0.4, zc - (rc + 0.4 - rh) - tw], [rh, zc - tw]], seg));
  }
  const zb = 10, y0 = rh + 3.7, half = 2.2, rb = inner(zb);
  if (withBar && rb - y0 > 4) {
    const chord = 2 * Math.sqrt(Math.max(rb * rb - y0 * y0, 1)) + 2;
    const diamond: Array<[number, number]> = [[0, -half], [half, 0], [0, half], [-half, 0]];
    out.push(prism(diamond, chord, (u, v, w) => [w, y0 + u, zb + v]));
  }
  return out;
}

/* ---------- the screw-in motor mount ---------- */

/**
 * The motor mount built into a fin can, and the cap that screws on over its back end. All in mm.
 * The back of the can is a threaded boss (the motor slides in through its straight bore); the cap is a cup with a thread inside and a floor with a
 * hole for the nozzle. The floor is wider than the hole, so it holds the motor's back rim; the front of the bore has a lip the motor stops against.
 * Heights are from the back end of the boss (Z = 0 on the plate), which is the back end of the rocket's fins.
 */
export interface Mount {
  rm: number;   // radius of the motor
  rb: number;   // radius of the bore the motor slides in
  rBr: number;  // root of the boss thread (the boss's outside)
  rBc: number;  // crest of the boss thread
  rFr: number;  // root of the cap's thread (the cap's inside wall)
  rFc: number;  // crest of the cap's thread
  rcap: number; // outside radius of the cap
  rh: number;   // radius of the hole in the cap floor
  rmo: number;  // outside radius of the motor tube above the boss
  tl: number;   // length of the thread
  neck: number; // plain boss between the thread and the 45 degree cone up to the wall
  H: number;    // height at which the body wall starts
  Lm: number;   // height of the top of the motor tube
  cp: number;   // play in the thread
  fl: number;   // thickness of the cap floor
  wide: boolean; // the body is too narrow for the motor: the back of the can swells out to a collar wider than the body, and the cap goes over that
  zS: number;   // wide: height up to which the collar keeps its full width
  zT: number;   // height of the top of everything the mount adds to the can (the wall of the body carries on above it)
}
const LIP = 1.6, BOSS_WALL = 1.4, CAP_WALL = 1.4, MOTOR_SLACK = 0.6, MAX_SWELL = 3;

/** Work out the mount for a motor in a tube, or say why it cannot be done. `r0` is the radius where the fins' roots start. */
export function mountFor(motorDiameterM: number, motorLengthM: number, cluster: number, ro: number, r0: number, opt: PrintOptions, warn: (s: string) => void, name: string, finTop = 0): Mount | null {
  if (cluster > 1) { warn(`${name} has a cluster of motors: the screw-on motor mount is only made for a single motor.`); return null; }
  const cp = Math.min(Math.max(opt.clearance, 0.15), 0.4);
  const rm = mm(motorDiameterM) / 2, rb = rm + opt.clearance + 0.15, rBr = rb + BOSS_WALL, rBc = rBr + T_DEPTH, rFr = rBc + cp, rFc = rBr + cp;
  // a body with no room for the thread inside it gets a collar at the back, a little wider than the body (up to MAX_SWELL), that carries the thread
  const wide = rBr + 0.5 > ro;
  if ((wide && rBr - ro > MAX_SWELL) || rb - LIP < 2.5) { warn(`The motor in ${name} does not fit a screw-on motor mount in this body (${Math.round(mm(motorDiameterM))} mm motor in a ${Math.round(ro * 2)} mm tube). Use a wider body tube.`); return null; }
  // the cap is as wide as the body, or wider if the thread needs it; the thread is 12 mm long and the wall rises from it in a 45 degree cone
  const rcap = Math.max(ro, rFr + CAP_WALL), tl = 12;
  const Lm = MOTOR_SLACK + mm(motorLengthM) + 0.4 + LIP;
  if (wide) {
    // the collar keeps its width up to the top of the motor tube and of the fins' roots, then narrows at 45 degrees to the body
    const zS = Math.max(Lm, finTop + 2), d = Math.abs(rBr - ro);
    return { rm, rb, rBr, rBc, rFr, rFc, rcap, rh: Math.max(rm - 2.2, 2.5), rmo: rBr, tl, neck: 0, H: tl + (rcap - r0) + 0.3, Lm, cp, fl: 2.5, wide, zS, zT: zS + d };
  }
  const neck = Math.max(0, rcap - r0 - (ro - rBr) + 0.3);
  return { rm, rb, rBr, rBc, rFr, rFc, rcap, rh: Math.max(rm - 2.2, 2.5), rmo: rBr + 1.6, tl, neck, H: tl + neck + (ro - rBr), Lm, cp, fl: 2.5, wide, zS: Lm, zT: Lm };
}

/** The cap: a cup with a thread inside, over the boss, and a floor with a hole for the nozzle that holds the motor's rim. Print floor down. */
export function capShells(m: Mount): Shell[] {
  const top = m.fl + m.tl - 0.3;
  const body = revolve([[m.rh, 0], [m.rcap - 0.6, 0], [m.rcap, 0.6], [m.rcap, top], [m.rFr + 0.8, top], [m.rFr, top - 0.8], [m.rFr, m.fl], [m.rh, m.fl]], segsFor(m.rcap));
  return [body, helixRidge(m.rFr, m.rFc, m.fl + 0.2, top - 1, 48, { end: true })];
}

/**
 * The cap of an upper stage: the same cup and thread, with a short tube under it that slides into the front of the stage below. That tube is what holds the
 * two stages in line until the lower one lets go. Its inside narrows at 45 degrees to the nozzle hole, so nothing overhangs and the hot gas from below
 * is led to the nozzle. `sOut` is the outside radius of the tube, `S` its length. Prints standing on the tube.
 */
export function stageCapShells(m: Mount, sOut: number, S: number): Shell[] {
  const R = m.rcap, zc = S + Math.max(R - sOut, 0), top = zc + m.fl + m.tl - 0.3;
  const sIn = Math.min(Math.max(sOut - 1.8, m.rh), m.rh + zc - 0.5);
  const body = revolve([[sIn, 0], [sOut, 0], [sOut, S], [R, zc], [R, top], [m.rFr + 0.8, top], [m.rFr, top - 0.8], [m.rFr, zc + m.fl], [m.rh, zc + m.fl], [m.rh, zc], [sIn, zc - (sIn - m.rh)]], segsFor(R));
  return [body, helixRidge(m.rFr, m.rFc, zc + m.fl + 0.2, top - 1, 48, { end: true })];
}

/* ---------- the slide mount that carries a strap-on booster ---------- */

/**
 * A dovetail rail stands on the body, and a block with a matching groove on the booster. The groove is open at the front and closed at the back, so the
 * booster slides on from behind and its thrust pushes the closed end against the rail. When its motor is spent, air drag holds the booster back
 * and it slides off the way it came. Everything runs straight up the print and starts at 45 degrees, so nothing needs supports.
 *
 * `s` is measured outward from the body's surface to the booster's surface, `S` apart; widths are half widths.
 */
export const SLIDE = { minGap: 5.5, face: 0.5, neck: 2.6, crest: 4.4, s1: 1.9, s2: 3.4, s3: 4.5, block: 7, maxLen: 50, minLen: 15 } as const;
/** The rail (on the body) and the groove cut in the block (on the booster) as outlines of [s, half-width sideways]; `c` is the play between them, `k` narrows both on thin tubes. */
export function slideProfile(c: number, k = 1): { rail: Array<[number, number]>; groove: Array<[number, number]> } {
  const { neck, crest, s1, s2, s3, face } = SLIDE;
  return {
    rail: [[0, neck * k], [s1, neck * k], [s2, crest * k], [s3, crest * k]],
    groove: [[face, neck * k + c], [s1 - c * 0.4, neck * k + c], [s2 - c * 0.4, crest * k + c], [s3 + c, crest * k + c]],
  };
}
/** The points of a tube's wall (a little inside its surface) between two sideways positions, as [outward from the surface, sideways]. */
const arcBase = (r: number, w0: number, w1: number, sink = 0.6): Array<[number, number]> => Array.from({ length: 7 }, (_, i) => { const w = w0 + ((w1 - w0) * i) / 6; return [Math.sqrt(Math.max((r - sink) ** 2 - w * w, 0)) - r, w]; });

/** The rail, standing on a body of radius `ro` at angle `phi`, from height `z0` (at the wall) to `z1`. */
export function slideRail(ro: number, phi: number, z0: number, z1: number, k = 1): Shell {
  const { rail } = slideProfile(0, k), c = Math.cos(phi), sn = Math.sin(phi), w0 = rail[0]![1];
  const outline: Array<[number, number]> = [...arcBase(ro, -w0, w0), ...rail.slice(1), ...rail.slice(1).reverse().map(([s, w]) => [s, -w] as [number, number])];
  return prism(outline, 1, (s, w, h) => [(ro + s) * c - w * sn, (ro + s) * sn + w * c, h > 0 ? z1 : z0 + s]);
}
/** The block on a booster of radius `rb`, facing the body with its angle `psi`; `z0` is the height, on the booster, at which the rail's foot (at the body's wall) comes to rest. */
export function slideBlock(rb: number, psi: number, S: number, z0: number, z1: number, play: number, k = 1): Shell[] {
  const { groove } = slideProfile(play, k), c = Math.cos(psi), sn = Math.sin(psi), hw = SLIDE.block * k;
  const at = (s: number, w: number, z: number): V => { const r = rb + S - s; return [r * c - w * sn, r * sn + w * c, z]; };
  const low = (s: number) => z0 - S - 1.5 + (S - s); // leaves the closed end 2.5 mm thick at its thinnest
  // the wall of the booster closes the back of the block; `arcBase` gives points outward from it, which is toward smaller s
  const back = arcBase(rb, -hw, hw).map(([o, w]) => [S - o, w] as [number, number]);
  const u: Array<[number, number]> = [...back, [SLIDE.face, hw], ...groove, ...[...groove].reverse().map(([s, w]) => [s, -w] as [number, number]), [SLIDE.face, -hw]];
  const wf = SLIDE.neck * k + play + 0.8, wd = SLIDE.crest * k + play + 0.8;
  const inner = arcBase(rb, -wd, wd).map(([o, w]) => [S - o, w] as [number, number]);
  // the closed end: fills the groove up to a slope that matches the foot of the rail
  const plug: Array<[number, number]> = [...inner, [SLIDE.s2, wd], [SLIDE.s1, wf], [SLIDE.face, wf], [SLIDE.face, -wf], [SLIDE.s1, -wf], [SLIDE.s2, -wd]];
  return [
    prism(u, 1, (s, w, h) => at(s, w, h > 0 ? z1 : low(s))),
    prism(plug, 1, (s, w, h) => at(s, w, h > 0 ? z0 + s : low(s))),
  ];
}

interface Placed { name: string; note: string; shells: Shell[] }
/** How a set of boosters or pods goes together: `dist` from the middle, at each of `angles`, turned so its own angle `psi` faces the body. Booster heights are `zRef` of its hosts, plus `dx`. */
export interface SetMount { setId: string; angles: number[]; psi: number; dist: number; dx: number; core: Placed; hosts: Host[]; z0: number; z1: number }
/** A piece with a plain stretch of round wall that something can stand on. Its height z is `zRef - x`, with x measured (mm) from the nose tip. */
interface Host { piece: Placed; ro: number; zRef: number; zMin: number; zMax: number; /** how far a screw-on cap sticks out past the wall */ capOut: number; /** the top of the fins on it */ finTop: number }

/** Re-centre a piece on the origin and sit it on Z = 0, and measure it. */
function measure(p: Placed): { w: number; d: number; h: number; shells: Shell[] } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const s of p.shells) for (let i = 0; i < s.length; i += 3) {
    x0 = Math.min(x0, s[i]!); x1 = Math.max(x1, s[i]!); y0 = Math.min(y0, s[i + 1]!); y1 = Math.max(y1, s[i + 1]!); z0 = Math.min(z0, s[i + 2]!); z1 = Math.max(z1, s[i + 2]!);
  }
  return { w: x1 - x0, d: y1 - y0, h: z1 - z0, shells: p.shells.map((s) => s.map((v, i) => (i % 3 === 0 ? v - x0 : i % 3 === 1 ? v - y0 : v - z0))) };
}

const wallOf = (t: number, r: number) => { const w = Math.max(mm(t), MIN_WALL); return w >= r * 0.9 ? r : w; };

/** The pieces the design is cut into, each in its printing position (axis at x = y = 0). */
export function printPieces(rocket: Rocket, opt: PrintOptions = DEFAULT_PRINT): { pieces: Placed[]; warnings: string[]; hosts: Host[]; mounts: SetMount[] } {
  const a = analyze(rocket);
  const hosts: Host[] = [], mounts: SetMount[] = [];
  const pieces: Placed[] = [];
  const warnings: string[] = [];
  const seg = (r: number) => segsFor(r);

  /**
   * A nose cone with a whistle: the tip is cut off to leave a hole, and a window is left open in the side. Below the hole is a cone-shaped deflector
   * (it prints with no supports: its underside rises at 45 degrees) that sends the air out through the window, over its sharp lower edge.
   */
  const whistleNose = (p: NoseCone, spec: NonNullable<ReturnType<typeof whistleFor>>, w: number, L: number, z0: number): Shell[] => {
    const pts = profile(p, 160).map(([x, r]) => [mm(r), L - mm(x) + z0] as [number, number]); // tip first
    const rAt = (z: number) => { for (let i = 0; i + 1 < pts.length; i++) { const [r0, za] = pts[i]!, [r1, zb] = pts[i + 1]!; if (z <= za + 1e-9 && z >= zb - 1e-9) return za === zb ? r0 : r1 + ((r0 - r1) * (z - zb)) / (za - zb); } return 0; };
    // the wall between two heights, as a closed outline of (radius, height)
    const band = (zHi: number, zLo: number): Array<[number, number]> => {
      const zs = [zHi, ...pts.map((q) => q[1]).filter((z) => z < zHi - 1e-6 && z > zLo + 1e-6), zLo];
      const outer = zs.map((z) => [rAt(z), z] as [number, number]);
      return [...outer, ...[...outer].reverse().map(([r, z]) => [Math.max(r - w, 0.05), z] as [number, number])];
    };
    const zTop = L - mm(spec.xTip) + z0, zW1 = L - mm(spec.xWinTop) + z0, zW0 = L - mm(spec.xWinBot) + z0;
    const rMax = Math.max(...pts.map((q) => q[0])), sg = seg(rMax), g = spec.halfAngle;
    const rr = spec.rimR + 0.4, t = 1.6;
    return [
      revolve(band(zTop, zW1), sg),
      revolveArc(band(zW1, zW0), g, 2 * Math.PI - g, sg),
      revolve(band(zW0, z0), sg),
      revolve([[0, zW0 + rr], [rr, zW0], [rr, zW0 - t], [0, zW0 - t + rr]], sg),
    ];
  };

  const bodyShell = (p: Parent, zOf: (x: number) => number, hollow: boolean): Shell => {
    const steps = p.type === 'tube' ? 1 : 80;
    const pts = profile(p, steps).map(([x, r]) => [mm(r), zOf(mm(x))] as [number, number]);
    const rMax = Math.max(...pts.map((q) => q[0]));
    const filled = (p as { filled?: boolean }).filled || !hollow;
    const w = filled ? rMax : wallOf(p.thickness, rMax);
    if (filled || w >= rMax) return revolve(p.type === 'tube' ? tubeLoop(rMax, 0, mm(p.length)) : [...pts, [0, pts[pts.length - 1]![1]], [0, pts[0]![1]]], seg(rMax));
    if (p.type === 'nose') {
      // outer from the tip down to the base, then the inside back up to where the cavity comes to a point
      const inner: Array<[number, number]> = [];
      let apex: [number, number] = [0, pts[0]![1]];
      for (let i = pts.length - 1; i >= 0; i--) {
        const [r, z] = pts[i]!;
        if (r - w > 0.05) inner.push([r - w, z]);
        else { const prev = pts[i + 1]; if (prev && prev[0] - w > 0.05) { const f = (prev[0] - w) / (prev[0] - r); apex = [0, prev[1] + (z - prev[1]) * f]; } else apex = [0, z]; break; }
      }
      return revolve([...pts, ...inner, apex], seg(rMax));
    }
    const inner = [...pts].reverse().map(([r, z]) => [Math.max(r - w, 0.05), z] as [number, number]);
    return revolve([...pts, ...inner], seg(rMax));
  };

  /**
   * A fin whose lower edge is shallower than 45 degrees — a curved one, mostly — would be printed into thin air. The piece under that edge is
   * filled down to the plate instead, which comes out as a fillet in the corner between the fin and the body: the fin keeps the shape it was
   * drawn with, and gains material where a printer needs it. Returns the extra outline in the fin's own (along the body, out from it) measurements,
   * `null` when the fin already stands on its own, and `false` when the fill would be so deep it is better to say so than to print it.
   */
  const finFill = (outline: Array<[number, number]>, x0: number, zOf: (x: number) => number, span: number): Array<[number, number]> | null | false => {
    const zAt = (u: number) => zOf(x0 + u), s = zAt(1) - zAt(0);
    if (Math.abs(s) < 1e-9) return null;
    const uOf = (z: number) => (z - zAt(0)) / s;
    const vMax = Math.max(...outline.map((q) => q[1]));
    if (vMax <= 1) return null;
    const N = 160, dv = vMax / N, vs: number[] = [], zs: number[] = [];
    for (let i = 0; i < N; i++) {
      const v = dv * (i + 0.5);
      let lo = Infinity;
      for (let k = 0; k < outline.length; k++) {
        const [u1, v1] = outline[k]!, [u2, v2] = outline[(k + 1) % outline.length]!;
        if ((v1 <= v && v < v2) || (v2 <= v && v < v1)) lo = Math.min(lo, zAt(u1 + ((u2 - u1) * (v - v1)) / (v2 - v1)));
      }
      if (Number.isFinite(lo)) { vs.push(v); zs.push(Math.max(lo, 0)); }
    }
    // a point of the lower edge holds itself up only if the edge beside it is at least as much lower as it is to the side: 45 degrees
    let end = -1;
    for (let i = 0; i < vs.length; i++) {
      const l = i > 0 ? zs[i - 1]! : Infinity, r = i + 1 < zs.length ? zs[i + 1]! : Infinity;
      if (zs[i]! > 0.2 && Math.min(l, r) > zs[i]! - dv) end = i;
    }
    if (end < 0) return null;
    const deep = Math.max(...zs.slice(0, end + 1));
    if (deep > Math.max(15, span * 0.4)) return false;
    const out: Array<[number, number]> = [[uOf(0), 0], [uOf(0), vs[end]! + dv / 2]];
    for (let i = end; i >= 0; i--) out.push([uOf(zs[i]!), vs[i]!]);
    out.push([uOf(zs[0]!), 0]);
    return out;
  };

  /** `notch`: below the height `zTop` the fin keeps clear of radius `rClear` (the cap turns there); a 45 degree slope joins the two so it prints without supports. */
  const finShells = (p: Parent, f: FinSet, x0: number, zOf: (x: number) => number, notch?: { zTop: number; rClear: number }, rootR?: number): Shell[] => {
    const outline = finOutline(f).map(([u, v]) => [mm(u), mm(v)] as [number, number]);
    // A trailing edge that leans a few degrees off square would start the tip of the fin in mid-air above the plate. Square it off: it adds a sliver.
    if (outline.length > 3) {
      const uMax = Math.max(...outline.map((q) => q[0])), vMax = Math.max(...outline.map((q) => q[1])), tip = outline[2]!;
      if (Math.abs(tip[1] - vMax) < 1e-6 && uMax - tip[0] > 0 && uMax - tip[0] <= 0.2 * vMax) outline[2] = [uMax, tip[1]];
    }
    const thick = Math.max(mm(f.thickness), MIN_WALL);
    const xs = [x0, x0 + mm(f.rootChord)];
    const rHost = Math.min(...xs.map((x) => mm(parentRadius(p, Math.min(Math.max(x / 1000, 0), p.length)))));
    const wall = p.type === 'nose' ? MIN_WALL : Math.max(mm((p as { thickness: number }).thickness), MIN_WALL);
    const r0 = rootR ?? rHost - wall / 2;
    let outlines: Array<Array<[number, number]>> = [outline];
    const fill = finFill(outline, x0, zOf, mm(f.span));
    if (fill === false) warnings.push(`${f.name} on ${p.name} does not reach the back end of the rocket, so its lower edge would be printed in mid-air. Move the fins back, or print that piece with supports.`);
    else if (fill) outlines.push(fill);
    // the part of the fin below the notch height is cut back from the body; the part above it keeps its root, with a 45 degree slope between them
    if (notch) {
      const uH = zOf(x0) - notch.zTop;
      if (outlines.some((o) => o.some((q) => q[0] > uH + 1e-6))) {
        const vCl = Math.max(notch.rClear - r0, 0);
        outlines = outlines.flatMap((o) => (vCl > 0 ? [clipPoly(o, (q) => uH + q[1] - q[0]), clipPoly(o, (q) => q[1] - vCl)] : [o])).filter((q) => q.length >= 3);
      }
    }
    const shells: Shell[] = [];
    // Cant: the fin is twisted about the middle of its root edge, along its own span, the same way the 3D view draws it
    const th = ((f.cant ?? 0) * Math.PI) / 180, ct = Math.cos(th), st = Math.sin(th), um = mm(f.rootChord) / 2;
    for (let k = 0; k < f.count; k++) {
      const phi = ((f.angle ?? 0) + (360 * k) / f.count) * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
      for (const o of outlines) shells.push(prism(o, thick, (u, v, w) => {
        const r = r0 + v;
        const du = u - um, u2 = th ? um + du * ct + w * st : u, w2 = th ? w * ct - du * st : w;
        return [r * c - w2 * s, r * s + w2 * c, Math.max(zOf(x0 + u2), 0)];
      }));
    }
    return shells;
  };

  // where fins sit round the body, for the whole rocket: every twist-lock lines up to this, so a joint locks with the rocket in its designed orientation
  const firstFins = rocket.stages.flatMap((st) => st.components.flatMap((c) => c.children.filter((ch): ch is FinSet => ch.type === 'fins')))[0];
  const refAngle = firstFins ? ((firstFins.angle ?? 0) * Math.PI) / 180 + Math.PI / firstFins.count : 0;
  const finPlaceFor = (parent: Parent, f: FinSet) => {
    const px0 = a.parts.find((q) => q.id === parent.id)?.x ?? 0, cp = a.parts.find((q) => q.id === f.id);
    return mm(Math.max((cp?.x ?? px0) - px0, 0));
  };
  /**
   * How a body tube is cut up for printing: a plain upper part (in as many sections as the plate height needs) and, when it has fins or a motor,
   * a can that runs to the back end. `reserve` is height kept free at the front of the first piece for a twist-lock shoulder.
   */
  const planTube = (p: BodyTube, warn: (s: string) => void, reserve: number) => {
    const L = mm(p.length), ro = mm(p.outerDiameter) / 2, t = wallOf(p.thickness, ro), ri = ro - t;
    const maxLen = opt.bedZ - 2 - reserve;
    const motor = p.children.find((c): c is MotorMount => c.type === 'motor');
    const fins = p.children.filter((c): c is FinSet => c.type === 'fins');
    // how far up from the back end the fins' roots reach (a collar at the back of a narrow can has to carry them)
    const finTop = fins.length ? Math.max(...fins.map((f) => L - finPlaceFor(p, f))) : 0;
    let mount = motor ? mountFor(motor.motorDiameter, motor.motorLength, motor.cluster ?? 1, ro, ro - t / 2, opt, warn, p.name, finTop) : null;
    // a tube with fins (or a motor) is cut into a plain upper part and a can that starts just ahead of the fins and runs to the back end
    let canStart = fins.length ? Math.max(Math.min(...fins.map((f) => finPlaceFor(p, f))) - 10, 0) : L;
    if (mount) canStart = Math.max(Math.min(canStart, L - (mount.zT + 8)), 0);
    const hasCan = fins.length > 0 || !!mount;
    const tw = twistFor(ro, ri, opt.clearance);
    // A stub of plain tube left ahead of the can is only worth its own piece if it can hold a twist-lock shoulder. A shorter one is rolled into
    // the can, so the can locks straight into the tube ahead of it instead of being joined on by a stub and a glued coupler.
    const stub = canStart >= Math.max(tw.shoulder + 10, 15), whole = L + tw.shoulder + 2 <= opt.bedZ;
    const canStartAt = !hasCan ? L : stub ? canStart : whole || canStart < 15 ? 0 : canStart;
    const canLen = L - canStartAt;
    if (mount && canLen < mount.zT + 3) { warn(`The ${Math.round(mm(motor!.motorLength))} mm motor in ${p.name} is longer than the tube can hold, so the screw-on motor mount is left out.`); mount = null; }
    const upper = hasCan ? canStartAt : L;
    // A tube too tall for the plate is cut into sections. Every section after the first carries a twist-lock shoulder, which stands above it on
    // the plate, so once there is more than one section each must leave room for that too.
    const cut = (lim: number) => (upper > 0.5 ? Math.ceil(upper / Math.max(lim, 20)) : 0);
    let n = cut(maxLen);
    if (n > 1) n = Math.max(cut(opt.bedZ - 2 - Math.max(reserve, tw.shoulder + 1)), 2);
    const each = n ? upper / n : 0;
    // the sections can only lock into each other if each one is long enough to hold the slots at its back end and the shoulder at its front
    const sIn = ri - opt.clearance - Math.max(MIN_WALL, 1.6);
    const linked = n > 1 && each >= tw.zone + 12 && each >= tw.shoulder + 10 && sIn > 3;
    return { L, ro, t, ri, motor, fins, mount, hasCan, canStartAt, canLen, upper, n, each, linked };
  };
  /**
   * Whether the body tube at `ci` joins the plain tube ahead of it with a twist-lock: the two must be the same size, the one ahead must be plain
   * (its back end takes the slots), and the tube must have room for the shoulder with the pins.
   */
  const joinAbove = (comps: Component[], ci: number): boolean => {
    const A = comps[ci - 1], B = comps[ci];
    if (!A || !B || A.type !== 'tube' || B.type !== 'tube' || A.filled || B.filled) return false;
    const roA = mm(A.outerDiameter) / 2, riA = roA - wallOf(A.thickness, roA), roB = mm(B.outerDiameter) / 2, riB = roB - wallOf(B.thickness, roB);
    if (Math.abs(roA - roB) > 0.3 || Math.abs(riA - riB) > 0.3) return false;
    const tw = twistFor(roB, riB, opt.clearance);
    if (riB - opt.clearance - Math.max(MIN_WALL, 1.6) <= 3) return false;
    const pa = planTube(A, () => undefined, joinAbove(comps, ci - 1) ? twistFor(roA, riA, opt.clearance).shoulder + 1 : 0);
    if (pa.hasCan || pa.n === 0 || pa.each < tw.zone + 10) return false;
    const pb = planTube(B, () => undefined, tw.shoulder + 1);
    if (pb.hasCan && pb.canStartAt === 0) return pb.canLen >= tw.shoulder + 10 && pb.canLen + tw.shoulder <= opt.bedZ;
    return pb.n > 0 && pb.each >= tw.shoulder + 10;
  };

  // the plain tube section the lettering goes on: the longest one, on the side opposite the launch lug
  let textHost: { piece: Placed; ro: number; len: number; zc: number; phi: number } | null = null;
  const collared = new Set<string>(); // tubes whose front end meets the collar of a nose cone
  const names = new Map<string, number>();
  const label = (n: string) => { const k = (names.get(n) ?? 0) + 1; names.set(n, k); return k > 1 ? `${n} (${k})` : n; };

  /**
   * The short tube on an upper stage's motor cap that slides into the stage below: its outside radius and length, or null when this is not the last part
   * of a stage with another one under it. `R` is the radius of the cap.
   */
  const stageJoint = (stage: Rocket['stages'][number], ci: number, R: number): { sOut: number; S: number; lower: BodyTube } | null => {
    const below = rocket.stages[rocket.stages.indexOf(stage) + 1]?.components[0];
    if (ci !== stage.components.length - 1 || !below || below.type !== 'tube' || below.filled) return null;
    const ro = mm(below.outerDiameter) / 2, ri = ro - wallOf(below.thickness, ro), sOut = Math.min(ri, R) - opt.clearance;
    const m = below.children.find((c): c is MotorMount => c.type === 'motor');
    const free = mm(below.length) - (m ? mm(m.motorLength) + 8 : 0);
    const S = Math.min(Math.max(ro * 1.2, 15), 30, free - 2);
    if (ri - opt.clearance - sOut > 0.6) return null; // the stage below is wider: the tube would rattle in it
    return S >= 8 && sOut > 5 ? { sOut, S, lower: below } : null;
  };

  for (const stage of rocket.stages) for (let ci = 0; ci < stage.components.length; ci++) {
    const p = stage.components[ci]!, next = stage.components[ci + 1];
    const part = a.parts.find((q) => q.id === p.id);
    const px = part?.x ?? 0;
    const L = mm(p.length);
    const fins = p.children.filter((c): c is FinSet => c.type === 'fins');
    const lugs = p.children.filter((c): c is LaunchLug => c.type === 'lug');
    const finPlace = (f: FinSet) => { const cp = a.parts.find((q) => q.id === f.id); return mm(Math.max((cp?.x ?? px) - px, 0)); };

    if (p.type === 'nose') {
      // A nose cone ahead of a body tube gets its own shoulder, printed in one piece with it: a tube that slides into the body, with a 45 degree
      // collar between the shoulder and the cone so the cone's base prints with no supports, and three small ribs for a snug fit.
      const joinTube = !p.filled && next?.type === 'tube' ? next : null;
      let z0 = 0, collar: Shell[] = [], shoulderBar = false, cordBar: Shell | null = null, shoulder: { sIn: number; S: number; z0: number } | null = null;
      const altimeter = altimeterOf(p);
      let note = 'Print tip up, open end on the plate.';
      if (joinTube) {
        const rN = mm(p.baseDiameter) / 2, tR = mm(joinTube.outerDiameter) / 2, riT = tR - wallOf(joinTube.thickness, tR);
        const sOut = Math.min(riT, rN) - opt.clearance, sIn = sOut - Math.max(MIN_WALL, 1.6);
        const S = Math.max(p.aftShoulder ? mm(p.aftShoulder.length) : Math.min(Math.max(rN * 1.2, 18), 30), 12);
        if (sIn > 3 && rN - sOut > 0.5) {
          z0 = S + (rN - sOut);
          collar = [revolve([[sIn, 0], [sOut, 0], [sOut, S], [rN, z0], [rN, z0 + 0.4], [sIn, z0 + 0.4]], seg(rN))];
          // The ribs stop a little short of the tube wall (0.1 mm inside it on paper). Printers make outsides a little big and holes a little small,
          // so they end up as a light drag, not a press fit: the nose must come off by itself when the ejection charge pushes it, and not jam.
          const pr = Math.max(Math.min(Math.max(opt.clearance, 0.15), 0.4) - 0.1, 0.1);
          // the ribs grow out of the shoulder at 45 degrees, so their first layer has the wall under it instead of air
          for (let k = 0; k < 3; k++) {
            const a0 = (2 * Math.PI * k) / 3, zTop = S - 1, zBot = Math.min(S * 0.3, zTop - 2);
            collar.push(revolveArc([[sOut - 0.2, zBot], [sOut + pr, zBot + 0.2 + pr], [sOut + pr, zTop], [sOut - 0.2, zTop]], a0, a0 + 1.5 / sOut, seg(sOut)));
          }
          // a flat bar across the open end of the shoulder, a little off centre, for the shock cord and the parachute to be tied to: it lies on the
          // plate, so it prints with nothing under it to bridge (on a slim cone the bar is smaller, but it is still there)
          if (sIn > 4 && S > 8) {
            const y0 = sIn * (sIn > 8 ? 0.4 : 0.45), half = Math.min(Math.max(sIn * 0.28, 1.4), 2.2), chord = 2 * Math.sqrt(Math.max((sOut - 0.1) ** 2 - (y0 + half) ** 2, 1)), h = 3; // its far corners end just inside the shoulder's outer wall, never outside it
            const strip: Array<[number, number]> = [[-half, 0], [half, 0], [half, h], [-half, h]];
            cordBar = prism(strip, chord, (u, v, w) => [w, y0 + u, v]);
            if (!altimeter) { collar.push(cordBar); shoulderBar = true; } // (with an altimeter holder the strap arches take the bar's place, unless the holder does not fit)
          }
          shoulder = { sIn, S, z0 };
          collared.add(joinTube.id);
          note = 'Print tip up, the shoulder end on the plate. The shoulder slides into the body tube; its three small ribs make it a light sliding fit: it should come off with a gentle tug, so the ejection charge can push it off. If it is loose, wrap a turn of tape round the shoulder.';
        }
      }
      const wMm = wallOf(p.thickness, mm(p.baseDiameter) / 2);
      const whistle = p.whistle && !p.filled && wMm < mm(p.baseDiameter) / 2 ? whistleFor(p, wMm / 1000) : null;
      if (p.whistle && !whistle) warnings.push(`${p.name}: too ${p.filled ? 'solid' : 'slim or short'} to hold a whistle, so it is printed plain.`);
      const shells: Shell[] = [...(whistle ? whistleNose(p, whistle, wMm, L, z0) : [bodyShell(p, (x) => L - x + z0, true)]), ...collar];
      if (whistle) note += ' It whistles: air goes in the hole in the tip, hits the cone inside and comes out over the sharp lower edge of the window in the side. Keep the window and the tip hole clear.';
      let holderOn = false;
      if (altimeter) {
        // the altimeter holder stands on the plate in the shoulder and rises into the cone: it needs the shoulder tube, and enough width and height
        const dims = { L: mm(altimeter.length), W: mm(altimeter.width), T: mm(altimeter.thickness) };
        const wCone = wallOf(p.thickness, mm(p.baseDiameter) / 2);
        const cone = profile(p, 80).map(([x, r]) => [mm(r), L - mm(x)] as [number, number]);
        const outerR = (z: number) => { for (let i = 0; i + 1 < cone.length; i++) { const [r0, za] = cone[i]!, [r1, zb2] = cone[i + 1]!; if (z <= za + 1e-9 && z >= zb2 - 1e-9) return za === zb2 ? r0 : r1 + ((r0 - r1) * (z - zb2)) / (za - zb2); } return 0; };
        let why = '';
        if (!shoulder) why = 'it needs a body tube behind it for the holder to stand in';
        else {
          const hd = altimeterHolder(dims.L, dims.W, dims.T, shoulder.sIn);
          let room = shoulder.sIn;
          for (let z = shoulder.z0 + 0.4; z <= hd.height; z += 1) room = Math.min(room, Math.max(outerR(z - shoulder.z0) - wCone, 0));
          if (hd.need > room - 0.3) why = `the inside is only ${(room * 2).toFixed(0)} mm wide and the holder needs ${(hd.need * 2 + 0.6).toFixed(0)} mm. Use a wider cone and body tube, or a smaller altimeter size`;
          else if (hd.height - shoulder.z0 > L * 0.6 - 4) why = `the cone is too short to hold the ${dims.L.toFixed(0)} mm altimeter. Use a longer cone`;
          else { holderOn = true; shells.push(...hd.shells); note += ` It has a holder for the altimeter (${dims.L.toFixed(0)} by ${dims.W.toFixed(0)} by ${dims.T.toFixed(0)} mm inside): slide the altimeter in from the shoulder end, then run a cable tie or strap through the two arches under it so it cannot fall out, and tie the shock cord to the same strap. Drill two 2 mm holes through the cone wall beside it so it can feel the air pressure. The ejection gas can reach it: pack wadding below it. The size was typed in, so test-fit the real altimeter first.`; }
        }
        if (why) {
          warnings.push(`${p.name}: no altimeter holder, ${why}.`);
          if (cordBar && !shoulderBar) { shells.push(cordBar); shoulderBar = true; }
        }
      }
      if (!p.filled) {
        // a weight pocket in the tip and a bar across the base for the shock cord, sized to this cone
        const pts = profile(p, 80).map(([x, r]) => [mm(r), L - mm(x)] as [number, number]); // from the tip down to the base
        const rMax = Math.max(...pts.map((q) => q[0])), w = wallOf(p.thickness, rMax);
        const outerAt = (z: number) => { for (let i = 0; i + 1 < pts.length; i++) { const [r0, z0] = pts[i]!, [r1, z1] = pts[i + 1]!; if (z <= z0 + 1e-9 && z >= z1 - 1e-9) return z0 === z1 ? r0 : r1 + ((r0 - r1) * (z - z1)) / (z0 - z1); } return 0; };
        if (w < rMax) {
          const extra = noseInsides((z) => Math.max(outerAt(z) - w, 0), L, rMax - w, seg(rMax), !whistle, !shoulderBar && !holderOn);
          if (extra.length) {
            shells.push(...extra.map((s) => s.map((v, i) => (i % 3 === 2 ? v + z0 : v))));
            // (with the altimeter holder there is no separate cord bar: the cord ties to the strap under the altimeter)
            note += holderOn ? ' It has a weight pocket in the tip (fill it through the hole in the sloped floor).' : `${whistle ? ' It has' : ' It has a weight pocket in the tip (fill it through the hole in the sloped floor) and'} a bar across the ${shoulderBar ? 'shoulder' : 'base'} to tie the shock cord and parachute to.`;
          } else if (shoulderBar) note += ' It has a bar across the shoulder to tie the shock cord and parachute to.';
        }
      }
      pieces.push({ name: label(p.name), note, shells });
      if (p.aftShoulder && !collar.length) {
        const s = p.aftShoulder, ro = mm(s.diameter) / 2 - opt.clearance, t = Math.max(mm(s.thickness), MIN_WALL);
        pieces.push({ name: label(`${p.name} shoulder`), note: 'The short tube that slides into the body. Glue it into the base of the nose cone.', shells: [revolve(tubeLoop(ro, ro - t, mm(s.length)), seg(ro))] });
      }
    } else if (p.type === 'tube') {
      const comps = stage.components;
      const above = joinAbove(comps, ci), below = joinAbove(comps, ci + 1);
      const roP = mm(p.outerDiameter) / 2, riP = roP - wallOf(p.thickness, roP);
      const tw = twistFor(roP, riP, opt.clearance);
      const { ro, t, ri, motor, mount: mount0, hasCan, canStartAt, canLen, n, each, linked } = planTube(p, (w) => warnings.push(w), above ? tw.shoulder + 1 : 0);
      const mount = mount0;
      const maxLen = opt.bedZ - 2;
      const shLen = Math.min(Math.max(ro * 1.2, 15), 30);
      const cOut = ri - opt.clearance, cLen = Math.min(Math.max(ro * 2, 25), 60);
      // the front end of the first section meets the nose cone: cut at 45 degrees, to match the cone of the nose's collar, so the two close up with no gap
      const seat = collared.has(p.id);
      const plain = (z0: number, top: number, i: number): Array<[number, number]> => (seat && i === 0 ? [[ro, z0], [ro, top], [ri, top - t - 0.2], [ri, z0]] : [[ro, z0], [ro, top], [ri, top], [ri, z0]]);
      const canShells: Shell[] = [];
      const finAngle = fins.length ? ((fins[0]!.angle ?? 0) * Math.PI) / 180 + Math.PI / fins[0]!.count : refAngle;
      const sOut = ri - opt.clearance, sIn = sOut - Math.max(MIN_WALL, 1.6);
      // the twist-lock between a can and the tube ahead of it needs a long enough tube, with a wall that can hold the slots
      const twistOK = hasCan && canStartAt > 0 && n > 0 && each >= tw.shoulder + 10 && sIn > 3;
      const canLocked = twistOK || (hasCan && canStartAt === 0 && above); // the can has a shoulder with pins at its front
      const sh = canLocked ? tw.shoulder : shLen;
      /** The wall from height `zb` to `zWall`, with a shoulder above it that slides into the tube ahead: two cord holes and two pins that lock into its slots. */
      const lockedFront = (zb: number, zWall: number): Shell[] => {
        const rm = (sIn + sOut) / 2, dh = 2.5 / rm, zh = zWall + tw.shoulder - 7.5;
        // the cord holes have a stepped top, each step 0.8 mm in from the one below (45 degrees, as a whole), so there is no flat 5 mm bridge over them
        const holes: Gap[] = [finAngle, finAngle + Math.PI].flatMap((c) => [
          { a0: c - dh, a1: c + dh, z0: zh - 2, z1: zh + 2 },
          { a0: c - dh + 0.8 / rm, a1: c + dh - 0.8 / rm, z0: zh + 2, z1: zh + 2.8 },
          { a0: c - dh + 1.6 / rm, a1: c + dh - 1.6 / rm, z0: zh + 2.8, z1: zh + 3.6 },
        ]);
        // Three small grip ribs that stop 0.1 mm short of the inside of the tube on paper. Real prints are a little oversize, so they give a light
        // drag that keeps the tube from rattling or turning by itself, but never so much that the tube has to be forced on or twisted against them
        // (that is what snapped a pin). They keep clear of the pins and cord holes, and start with a 45 degree slope so they print without supports.
        const pr = Math.max(Math.min(Math.max(opt.clearance, 0.15), 0.4) - 0.1, 0.1);
        const ribs = [45, 135, 300].map((deg) => {
          const a0 = refAngle + (deg * Math.PI) / 180 - 1.4 / sOut, zBot = zWall + 1.6, zTop = zWall + tw.shoulder - 3;
          return revolveArc([[sOut - 0.2, zBot], [sOut + pr, zBot + 0.2 + pr], [sOut + pr, zTop], [sOut - 0.2, zTop]], a0, a0 + 2.8 / sOut, seg(sOut));
        });
        return [
          revolve([[ro, zb], [ro, zWall], [sOut, zWall], [sOut, zWall + 1], [sIn, zWall + 1], [sIn, zWall], [ri, zWall - (ri - sIn)], [ri, zb]], seg(ro)),
          ...ringBlocks(sIn, sOut, zWall + 0.7, zWall + tw.shoulder, holes),
          ...ribs,
          ...tw.pins.map((q) => pinShell(sIn + 0.4, ro - 0.4, zWall + tw.at, refAngle + q, tw.pin)),
        ];
      };
      // The plain sections. A section takes the L-shaped slots in its back end when the piece behind it twists into it — the next section, the fin
      // can or the next tube — and a shoulder with the pins at its front when it twists into the piece ahead. No glued couplers are left.
      const hasSlots = (i: number) => (i < n - 1 ? linked : twistOK || below);
      const hasPins = (i: number) => (i === 0 ? above : linked);
      const sections: Shell[][] = Array.from({ length: n }, (_, i) => {
        const zLow = hasSlots(i) ? tw.zone - 0.3 : 0;
        const base = hasPins(i) ? lockedFront(zLow, each) : [revolve(plain(zLow, each, i), seg(ro))];
        return hasSlots(i) ? [...base, ...ringBlocks(ri, ro, 0, tw.zone, twistSlots(ro, ri, refAngle, tw))] : base;
      });

      if (hasCan) {
        // the wall, with a shoulder at the front that slides into the tube ahead; its inside edge is cut at 45 degrees so it prints with no supports.
        // With a motor mount the wall starts at height zb, above the threaded boss (the fins still reach down to the plate)
        // (A narrow body has a wider collar over the motor instead: the wall starts where the collar has narrowed to it.)
        const zb = mount ? (mount.wide ? mount.zT - 0.5 : mount.H) : 0;
        if (canLocked) canShells.push(...lockedFront(zb, canLen));
        else if (canStartAt > 0) {
          const top = canLen + shLen;
          canShells.push(revolve([[ro, zb], [ro, canLen], [sOut, canLen], [sOut, top], [sIn, top], [sIn, canLen], [ri, canLen - (ri - sIn)], [ri, zb]], seg(ro)));
        } else canShells.push(revolve(seat ? [[ro, zb], [ro, canLen], [ri, canLen - t - 0.2], [ri, zb]] : [[ro, zb], [ro, canLen], [ri, canLen], [ri, zb]], seg(ro)));
        if (mount && mount.wide) {
          const { rb, rBr, rBc, tl, Lm, zS, zT } = mount;
          // The body is too narrow to hold the thread, so the back of the can is a collar a little wider than the body: the threaded boss, the straight
          // bore for the motor with the lip at its front, and the outside sloping at 45 degrees (so it prints with no supports) to the wall of the body.
          // Inside, the bore stays open to the lip, and above it the wall closes in to the tube's own inside at 45 degrees and meets it flush, leaving
          // no ledge hanging in the air where the collar ends.
          const riA = Math.max(ri, rb - LIP + 0.4), zI = Math.max(zb - (riA - ri), Lm);
          canShells.push(revolve([
            [rb, 0], [rBr - 0.5, 0], [rBr, 0.5], [rBr, zS], [ro, zT],
            [ri, zT], [ri, zb], [riA, zI], [riA, Lm], [rb - LIP, Lm], [rb, Lm - LIP],
          ], seg(Math.max(rBr, ro))));
          canShells.push(helixRidge(rBr, rBc, 0.6, tl - 0.2, 48, { start: true }));
        } else if (mount) {
          const { rb, rBr, rBc, rmo, tl, neck, H, Lm } = mount;
          // above the boss the motor tube is as thick as the room allows (a narrow body: it simply becomes the thick wall)
          const rOut =Math.min(Math.max(rmo >= ri - 0.5 ? ri + 0.4 : rmo, rBr + 0.3), ro - 0.2);
          // One piece: the threaded boss with a straight bore for the motor, a 45 degree bell that carries the wall (thickness tv up the wall), then the
          // motor tube with a lip at the front that the motor stops against (the hole in it lets the ejection gas through). No umbrella is needed:
          // the bell joins the tube to the wall at the bottom.
          const tv = 2, z1 = H + tv - (ro - rOut);
          canShells.push(revolve([[rb, 0], [rBr - 0.5, 0], [rBr, 0.5], [rBr, tl + neck], [ro, H], [ro, H + tv], [rOut, z1], [rOut, Lm], [rb - LIP, Lm], [rb, Lm - LIP]], seg(ro)));
          canShells.push(helixRidge(rBr, rBc, 0.6, tl - 0.2, 48, { start: true }));
          if (Lm < z1 + 4) warnings.push(`The motor in ${p.name} is too short for its motor mount to be built properly; use a longer motor or leave the mount out.`);
        }
        const notch = mount ? { zTop: mount.H, rClear: mount.rcap + 0.4 } : undefined;
        // on a collar the fins are rooted in the middle of the collar's wall
        const rootR = mount?.wide ? Math.min(mount.rBr, ro) - BOSS_WALL / 2 : undefined;
        for (const f of fins) canShells.push(...finShells(p, f, finPlace(f) - canStartAt, (x) => canLen - x, notch, rootR));
        const front = canStartAt > 0 || canLocked ? sh : 0;
        if (canLen + front > maxLen + 2) warnings.push(`The fin can of ${p.name} is ${Math.round(canLen + front)} mm tall, taller than the ${opt.bedZ} mm plate height. Use a taller printer or shorten the fins.`);
      }

      // launch lugs are printed on the part they sit on, at the angle they have in the design
      let lugPhi: number | null = null, lugOnCan = false;
      const rodMm = opt.rod ?? DEFAULT_ROD, lugHole = lugs[0] ? 2 * lugDims(mm(lugs[0].outerDiameter), mm(lugs[0].thickness), rodMm).li : 0;
      const lugNote = ` The launch lug is already on it, with a ${lugHole.toFixed(1)} mm hole for a ${rodMm.toFixed(1)} mm launch rod.`;
      for (const lg of lugs) {
        const lp = a.parts.find((q) => q.id === lg.id);
        const xRel = mm(Math.max((lp?.x ?? px) - px, 0)), len = mm(lg.length), mid = xRel + len / 2;
        const phi = lg.angle !== undefined ? (lg.angle * Math.PI) / 180 : finAngle;
        lugPhi ??= phi;
        const od = mm(lg.outerDiameter), tk = mm(lg.thickness), rod = opt.rod ?? DEFAULT_ROD;
        const lugOd = 2 * lugDims(od, tk, rod).lo; // what is printed, which can be wider than the drawing (a hole to fit the rod, a wall that prints)
        if (hasCan && mid >= canStartAt) {
          const zMin = mount ? mount.H + lugOd : 0; // a lug keeps clear of the cap behind the wall
          // on a collar the lug sits on the collar, so it stays within the straight part of it
          const wideLug = !!mount?.wide, zMax = wideLug ? mount!.zS : canLen;
          const l = Math.min(len, zMax - zMin), z = Math.min(Math.max(canLen - (xRel + len - canStartAt), zMin), zMax - l);
          canShells.push(lugShell(wideLug ? mount!.rBr : ro, od, tk, z, l, phi, rod)); lugOnCan = true;
        } else if (n) {
          const i = Math.min(Math.floor(mid / each), n - 1), l = Math.min(len, each), z = Math.min(Math.max((i + 1) * each - (xRel + len), 0), each - l);
          sections[i]!.push(lugShell(ro, od, tk, z, l, phi, rod));
        } else warnings.push(`${lg.name} sits where ${p.name} has no plain tube to hold it, so it is left out.`);
      }

      const slide = ' The short tube at its front slides into the tube ahead of it: line the two pins up with the slots, push in and twist to lock. Two holes in it are for tying the shock cord.';
      for (let i = 0; i < n; i++) {
        const mine = lugs.length > 0 && sections[i]!.length > 1;
        const piece: Placed = { name: label(n > 1 ? `${p.name} section ${i + 1} of ${n}` : hasCan ? `${p.name} (upper)` : p.name), note: `Print standing on its back end.${mine ? lugNote : ''}${hasSlots(i) ? ' The L-shaped slots at its back end take the pins of the part below it.' : ''}${hasPins(i) ? slide : ''}${seat && i === 0 ? ' Its front end is cut at an angle to meet the collar of the nose cone.' : ''}`, shells: sections[i]! };
        pieces.push(piece);
        hosts.push({ piece, ro, zRef: mm(px) + (i + 1) * each, zMin: hasSlots(i) ? tw.zone + 0.5 : 0, zMax: each - (seat && i === 0 ? t + 1 : 0.5), capOut: 0, finTop: 0 });
        // the letters keep clear of the slotted end of the tube (a letter in the way would block a pin) and of the front end that meets the nose
        const zLow = hasSlots(i) ? tw.zone + 3 : 3, zHigh = each - (seat && i === 0 ? t + 3 : 3), usable = zHigh - zLow;
        if (!textHost || usable > textHost.len) textHost = { piece, ro, len: usable, zc: zLow + usable / 2, phi: (lugPhi ?? finAngle) + Math.PI };
      }
      if (hasCan) {
        const what = fins.length ? 'fin can' : 'motor can';
        const joint = mount ? stageJoint(stage, ci, mount.rcap) : null;
        const canPiece: Placed = {
          name: label(`${p.name} (${what})`),
          note: `Print standing on its back end.${fins.length ? ' The fins print as thin walls.' : ''}${canLocked ? slide : canStartAt > 0 ? ' The short tube at the front slides into the tube ahead of it.' : ''}${mount ? ` The motor mount is built in, for a ${Math.round(mount.rm * 2)} x ${Math.round(mm(motor!.motorLength))} mm motor: slide the motor in from the back, then screw the cap onto the threaded end.${mount.wide ? ` The motor is as wide as the body, so the back of the can is a collar ${(2 * (mount.rBr - ro)).toFixed(1)} mm wider than the body to hold the thread.` : ''}` : ''}${lugOnCan ? lugNote : ''}`,
          shells: canShells,
        };
        pieces.push(canPiece);
        hosts.push({
          piece: canPiece, ro, zRef: mm(px) + mm(p.length), zMin: mount ? (mount.wide ? mount.zT : mount.H) + 0.5 : 0, zMax: canLen - 0.5,
          capOut: mount ? mount.rcap - ro : 0, finTop: fins.length ? Math.max(...fins.map((f) => mm(p.length) - finPlace(f))) : 0,
        });
        if (mount && joint) {
          if (Math.abs(mount.rcap - mm(joint.lower.outerDiameter) / 2) < 0.3) collared.add(joint.lower.id); // the tube below is cut to meet the cone under the cap
          pieces.push({ name: label(`${p.name} motor cap and stage joint`), note: `Screws onto the threaded end of the can and holds the motor in by its back rim. The short tube under it slides ${Math.round(joint.S)} mm into the front of ${joint.lower.name}, which keeps the two stages in line. Do not glue it: it must pull apart by itself, so sand it until it slides freely. Print standing on the short tube.`, shells: stageCapShells(mount, joint.sOut, joint.S) });
        } else if (mount) pieces.push({ name: label(`${p.name} motor cap`), note: `Screws onto the threaded end of the can and holds the motor in by its back rim; the nozzle comes out through the hole.${mount.rcap > ro + 0.05 ? ` It is ${(2 * (mount.rcap - ro)).toFixed(1)} mm wider than the body tube, and the fins are cut back around it.` : ''} Print flat side down.`, shells: capShells(mount) });
      }
      // sections that cannot hold a twist-lock (a short section on a small plate) still need a coupler to glue them together
      if (!linked) for (let i = 0; i < Math.max(n - 1, 0); i++) pieces.push({ name: label(`${p.name} coupler`), note: 'Glue half into one part and slide the next one on.', shells: [revolve(tubeLoop(cOut, Math.max(cOut - MIN_WALL, 0.5), cLen), seg(cOut))] });
    } else {
      const wideFirst = p.foreDiameter >= p.aftDiameter;
      const zOf = (x: number) => (wideFirst ? x : L - x);
      const shells: Shell[] = [bodyShell(p, zOf, true)];
      for (const f of fins) shells.push(...finShells(p, f, finPlace(f), zOf));
      pieces.push({ name: label(fins.length ? `${p.name} (with fins)` : p.name), note: 'Print on its wide end.', shells });
      for (const s of [p.foreShoulder, p.aftShoulder]) if (s) {
        const ro = mm(s.diameter) / 2 - opt.clearance, t = Math.max(mm(s.thickness), MIN_WALL);
        pieces.push({ name: label(`${p.name} shoulder`), note: 'Glue it into the end of the transition.', shells: [revolve(tubeLoop(ro, ro - t, mm(s.length)), seg(ro))] });
      }
    }
  }
  // two stages are only held together by the joint on the upper one's motor cap: say so when there is none
  rocket.stages.slice(0, -1).forEach((st, i) => {
    const last = st.components[st.components.length - 1], under = rocket.stages[i + 1]!;
    if (!under.components.length) return;
    const joined = !!last && last.type === 'tube' && pieces.some((q) => q.name.startsWith(`${last.name} motor cap and stage joint`));
    if (!joined) warnings.push(`Nothing in the print joins ${under.name} to ${st.name}: the joint needs a body tube with a motor at the back of the upper stage, and a body tube of the same width, with room in it, at the front of the lower one. Join them with a coupler of your own.`);
  });

  // ---- strap-on boosters and pods: every copy is printed, and each slides onto a rail on the body ----
  const rails: Array<{ piece: Placed; phi: number; half: number }> = [];
  const sets = rocket.stages.flatMap((st) => st.components.flatMap((c) => c.children.filter((ch): ch is StrapOn => ch.type === 'strapon')));
  for (const set of sets) {
    if (!set.components.length) continue;
    const n = Math.max(1, Math.round(set.count)), what = set.mode === 'pod' ? 'pod' : 'booster', stays = set.mode === 'pod' || !!set.neverSeparates;
    const sub = printPieces({ id: set.id, name: set.name, stages: [{ id: set.id, name: set.name, components: set.components }] }, { ...opt, label: undefined });
    warnings.push(...sub.warnings.map((w) => `${set.name}: ${w}`));
    const dx = mm(a.layout[set.id]?.x ?? 0); // the front of the set, from the nose tip
    // the piece of the body and the piece of the booster that run side by side the longest carry the mount
    const need: number = SLIDE.minGap;
    let best: { c: Host; b: Host; lo: number; hi: number; S: number } | null = null;
    for (const c of hosts) for (const b of sub.hosts) {
      const S = Math.max(need, mm(set.radialOffset) - c.ro - b.ro, c.capOut + b.capOut + 1), f = S + 1.5;
      // heights are compared along the whole rocket, forward of the tail: y = -x
      const lo = Math.max(c.zMin - c.zRef, b.zMin - (b.zRef + dx) + f), hi = Math.min(c.zMax - c.zRef, b.zMax - (b.zRef + dx));
      if (!best || hi - lo > best.hi - best.lo) best = { c, b, lo, hi, S };
    }
    const k = best ? Math.min(1, (Math.min(best.b.ro, best.c.ro) - 1) / (SLIDE.block + 1)) : 0;
    let how = '';
    if (!best || best.hi - best.lo < SLIDE.minLen || k < 0.7 || best.S > 40) {
      warnings.push(`${set.name}: there is no room for the slide mount (${!best || k < 0.7 ? 'the tubes are too thin' : best.S > 40 ? 'they are too far from the body' : 'too little plain tube runs beside the body'}), so they are printed without one. Fix them on yourself.`);
      how = ` It has no mount: fix it to the body yourself.`;
    } else {
      const D = best.c.ro + best.S + best.b.ro;
      const fat = Math.max(0, ...sub.hosts.map((h) => h.capOut)), seat = seatSet(rocket, set, D, 1, SLIDE.minLen + 2, fat);
      // the rail is never longer than the booster can slide before something behind it is in the way, or it could not come off
      const room = slideRoom(rocket, set, D, seat.turn, seat.psi, fat), len = Math.max(Math.min(best.hi - best.lo, SLIDE.maxLen, room - 2), SLIDE.minLen), y0 = (best.lo + best.hi - len) / 2, y1 = y0 + len;
      const play = Math.max(opt.clearance, 0.2) + 0.1;
      for (let i = 0; i < n; i++) {
        const phi = ((set.angle ?? 0) * Math.PI) / 180 + seat.turn + (2 * Math.PI * i) / n;
        best.c.piece.shells.push(slideRail(best.c.ro, phi, y0 + best.c.zRef, y1 + best.c.zRef, k));
        rails.push({ piece: best.c.piece, phi, half: Math.asin(Math.min((SLIDE.crest + 1) / best.c.ro, 1)) });
      }
      mounts.push({ setId: set.id, angles: Array.from({ length: n }, (_, i) => ((set.angle ?? 0) * Math.PI) / 180 + seat.turn + (2 * Math.PI * i) / n), psi: seat.psi, dist: D, dx, core: best.c.piece, hosts: sub.hosts, z0: y0, z1: y1 });
      best.b.piece.shells.push(...slideBlock(best.b.ro, seat.psi, best.S, y0 + best.b.zRef + dx, y1 + best.b.zRef + dx, play, k));
      best.c.piece.note += ` ${n === 1 ? 'The rail' : `The ${n} rails`} on its side carr${n === 1 ? 'ies' : 'y'} ${set.name}.`;
      best.b.piece.note += stays
        ? ` The block on its side slides onto a rail on the body, from behind: glue it there.`
        : ` The block on its side slides onto a rail on the body, from behind, until it stops. Do not glue it: thrust holds it forward, and when its motor is spent the air pulls it off backward. Sand the rail until the ${what} slides off under its own weight. On the pad, hold it up with something it leaves behind, such as the launch stand under it.`;
      if (seat.gap < 0.5) warnings.push(`${set.name} run into the fins, the launch rod or the body, or something is right behind them, so they cannot slide on and off. Move them forward, make their fins or the body's fins smaller, or set them further out.`);
      else if (Math.abs(seat.turn) > 1e-6) warnings.push(`${set.name} are turned ${Math.round(Math.abs(seat.turn) * 180 / Math.PI)}° round the body in the print, because as drawn they would run into the fins or the launch rod.`);
      const out = best.S - Math.max(mm(set.radialOffset) - best.c.ro - best.b.ro, 0);
      if (out > 0.5) best.b.piece.note += ` It stands ${out.toFixed(1)} mm further out than the drawing, to make room for the rail.`;
    }
    for (let i = 0; i < n; i++) for (const q of sub.pieces) pieces.push({ name: `${set.name}: ${q.name}${n > 1 ? `, ${what} ${i + 1} of ${n}` : ''}`, note: q.note + how, shells: q.shells });
  }

  if (opt.label) {
    if (!textHost || textHost.len < 12) warnings.push('There is no plain stretch of body tube to put the text on, so it is left out.');
    else {
      const src = opt.label.bitmap, margin = Math.min(2, textHost.len * 0.05);
      const bm: TextBitmap = opt.label.down ? { w: src.w, h: src.h, data: Uint8Array.from(src.data).reverse() } : src; // turned half way round
      // the letters move round the body if a booster's rail stands where they would go
      const host = textHost, mine = rails.filter((q) => q.piece === host.piece), wide = (Math.min(TEXT_RES * bm.h, 1.6 * host.ro) / 2) / host.ro;
      const apart = (p: number) => Math.min(...mine.map((q) => Math.acos(Math.min(Math.max(Math.cos(p - q.phi), -1), 1)) - q.half - wide));
      if (mine.length && apart(host.phi) < 0.05) { let bestP = host.phi; for (let i = 0; i < 72; i++) { const p = (i * Math.PI) / 36; if (apart(p) > apart(bestP) + 1e-6) bestP = p; } host.phi = bestP; }
      const { shells, px } = textShells(bm, textHost.ro, textHost.zc, textHost.phi, textHost.len - 2 * margin, opt.label.raise);
      textHost.piece.shells.push(...shells);
      if (px < TEXT_RES - 1e-9) warnings.push(`The text was shrunk to fit the tube: its letters are ${(bm.h * px).toFixed(1)} mm tall. Use shorter text or a bigger rocket for larger letters.`);
      else if (px * bm.h < 4) warnings.push('The letters are under 4 mm tall: they may not print clearly.');
      textHost.piece.note += ' It carries the raised text.';
    }
  }
  return { pieces, warnings, hosts, mounts };
}

/* ---------- laying the pieces out on the plate ---------- */

type Pt = [number, number];
/** The smallest convex outline round some points (monotone chain). */
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: Pt[] = [], up: Pt[] = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cr(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
}
/** A convex outline cut down to the farthest point in each of `n` directions: a few corners that follow it closely. */
function coarse(h: Pt[], n = 24): Pt[] {
  if (h.length <= n) return h;
  const out: Pt[] = [];
  for (let k = 0; k < n; k++) {
    const c = Math.cos((2 * Math.PI * k) / n), sn = Math.sin((2 * Math.PI * k) / n);
    let best = h[0]!, bv = -Infinity;
    for (const q of h) { const v = q[0] * c + q[1] * sn; if (v > bv) { bv = v; best = q; } }
    if (!out.includes(best)) out.push(best);
  }
  return hull(out);
}
const outlineArea = (h: Pt[]) => { let a = 0; for (let i = 0; i < h.length; i++) { const p = h[i]!, q = h[(i + 1) % h.length]!; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; };
/** Whether a point is inside (or on) a counter-clockwise convex outline. */
const within = (h: Pt[], q: Pt, tol = 0.05) => { for (let i = 0; i < h.length; i++) { const a = h[i]!, b = h[(i + 1) % h.length]!; if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) < -tol) return false; } return true; };

interface Foot { pts: Pt[]; cx: number; cy: number; r: number }
/**
 * The footprint of a piece as a few convex parts (one for each solid in it, with the ones buried inside others dropped), measured from the middle of
 * its bounding box. A fin can is then three thin fins and a disc, not a big square, so a smaller piece can sit in the gap between two fins.
 */
function footOf(shells: Shell[], mx: number, my: number): Foot[] {
  const parts = shells.map((s) => {
    const raw: Pt[] = [];
    for (let i = 0; i < s.length; i += 3) raw.push([s[i]! - mx, s[i + 1]! - my]);
    return coarse(hull(raw));
  }).filter((h) => h.length >= 3).sort((a, b) => outlineArea(b) - outlineArea(a));
  const kept: Pt[][] = [];
  for (const h of parts) if (!kept.some((k) => h.every((q) => within(k, q)))) kept.push(h);
  return kept.map((pts) => {
    const cx = pts.reduce((t, q) => t + q[0], 0) / pts.length, cy = pts.reduce((t, q) => t + q[1], 0) / pts.length;
    return { pts, cx, cy, r: Math.max(...pts.map((q) => Math.hypot(q[0] - cx, q[1] - cy))) };
  });
}
/** Do two convex parts, the second moved by (dx, dy), come within `gap` of each other? */
function near(a: Foot, b: Foot, dx: number, dy: number, gap: number): boolean {
  if (Math.hypot(a.cx - (b.cx + dx), a.cy - (b.cy + dy)) > a.r + b.r + gap) return false;
  const axes = (h: Pt[]) => h.map((p, i) => { const q = h[(i + 1) % h.length]!; const nx = q[1] - p[1], ny = p[0] - q[0], l = Math.hypot(nx, ny) || 1; return [nx / l, ny / l] as Pt; });
  for (const [nx, ny] of [...axes(a.pts), ...axes(b.pts)] as Pt[]) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const q of a.pts) { const v = q[0] * nx + q[1] * ny; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const q of b.pts) { const v = (q[0] + dx) * nx + (q[1] + dy) * ny; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (b0 - a1 >= gap || a0 - b1 >= gap) return false;
  }
  return true;
}

/**
 * Set the pieces out in a ring: the biggest piece in the middle of the plate and each one after it as near the middle as it will go without
 * touching what is already there. The footprints are the real outlines, so the small pieces settle into the gaps between fins. Returns null
 * when a piece does not fit even on a plate of its own.
 */
function arrangeRadial(raw: Placed[], opt: PrintOptions): { pieces: PrintPiece[]; plates: number } | null {
  const GAPR = 5;
  const m = raw.map((p) => { const q = measure(p); return { p, ...q, foot: footOf(q.shells, q.w / 2, q.d / 2) }; });
  const size = (f: Foot[]) => f.reduce((t, g) => t + outlineArea(g.pts), 0);
  m.sort((x, y) => size(y.foot) - size(x.foot));
  // every spot on the plate, nearest the middle first
  const cxm = opt.bedX / 2, cym = opt.bedY / 2, STEP = 3;
  const spots: Pt[] = [[cxm, cym]];
  for (let x = EDGE; x <= opt.bedX - EDGE; x += STEP) for (let y = EDGE; y <= opt.bedY - EDGE; y += STEP) spots.push([x, y]);
  spots.sort((a, b) => Math.hypot(a[0] - cxm, a[1] - cym) - Math.hypot(b[0] - cxm, b[1] - cym));
  type Put = { foot: Foot[]; x: number; y: number };
  const plates: Put[][] = [];
  const out: PrintPiece[] = [];
  for (const it of m) {
    const fits = (placed: Put[], x: number, y: number) => {
      for (const f of it.foot) for (const q of f.pts) { const px = q[0] + x, py = q[1] + y; if (px < EDGE - 1e-6 || px > opt.bedX - EDGE + 1e-6 || py < EDGE - 1e-6 || py > opt.bedY - EDGE + 1e-6) return false; }
      for (const o of placed) for (const f of it.foot) for (const g of o.foot) if (near(g, f, x - o.x, y - o.y, GAPR)) return false;
      return true;
    };
    let plate = -1, pos: Pt | null = null;
    for (let k = 0; k < plates.length && !pos; k++) {
      for (const [x, y] of spots) if (fits(plates[k]!, x, y)) { plate = k; pos = [x, y]; break; }
    }
    if (!pos) {
      plates.push([]); plate = plates.length - 1;
      for (const [x, y] of spots) if (fits(plates[plate]!, x, y)) { pos = [x, y]; break; }
      if (!pos) return null;
    }
    plates[plate]!.push({ foot: it.foot, x: pos[0], y: pos[1] });
    const ox = plate * (opt.bedX + 40) + pos[0] - it.w / 2, oy = pos[1] - it.d / 2;
    out.push({ name: it.p.name, note: it.p.note, w: it.w, d: it.d, h: it.h, plate: plate + 1, shells: it.shells.map((s) => s.map((v, i) => (i % 3 === 0 ? v + ox : i % 3 === 1 ? v + oy : v))) });
  }
  return { pieces: out, plates: out.length ? plates.length : 0 };
}

/** Set the pieces out on the plate (and on more plates beside it if they do not all fit): in a ring round the middle, or in rows when that takes more plates. */
export function arrange(raw: Placed[], opt: PrintOptions = DEFAULT_PRINT): { pieces: PrintPiece[]; plates: number; warnings: string[] } {
  const rows = arrangeRows(raw, opt);
  const ring = raw.length ? arrangeRadial(raw, opt) : null;
  if (ring && ring.plates <= rows.plates) return { ...ring, warnings: rows.warnings };
  return rows;
}

/** Set the pieces out in rows on the plate (and on more plates beside it if they do not all fit). */
export function arrangeRows(raw: Placed[], opt: PrintOptions): { pieces: PrintPiece[]; plates: number; warnings: string[] } {
  const warnings: string[] = [];
  const m = raw.map((p) => ({ p, ...measure(p) })).sort((x, y) => y.d - x.d);
  const out: PrintPiece[] = [];
  let plate = 0, cx = EDGE, cy = EDGE, row = 0;
  for (const it of m) {
    if (it.w > opt.bedX - 2 * EDGE || it.d > opt.bedY - 2 * EDGE) warnings.push(`${it.p.name} is ${Math.round(it.w)} × ${Math.round(it.d)} mm across, wider than the plate.`);
    if (it.h > opt.bedZ) warnings.push(`${it.p.name} is ${Math.round(it.h)} mm tall, taller than the plate height.`);
    if (cx + it.w > opt.bedX - EDGE && cx > EDGE) { cx = EDGE; cy += row + GAP; row = 0; }
    if (cy + it.d > opt.bedY - EDGE && cy > EDGE) { plate++; cx = EDGE; cy = EDGE; row = 0; }
    const ox = plate * (opt.bedX + 40) + cx, oy = cy;
    out.push({
      name: it.p.name, note: it.p.note, w: it.w, d: it.d, h: it.h, plate: plate + 1,
      shells: it.shells.map((s) => s.map((v, i) => (i % 3 === 0 ? v + ox : i % 3 === 1 ? v + oy : v))),
    });
    cx += it.w + GAP; row = Math.max(row, it.d);
  }
  return { pieces: out, plates: out.length ? plate + 1 : 0, warnings };
}

/** Binary STL (little-endian, 80-byte header). */
export function toStl(shells: Shell[], title = 'Trajectory print plate'): Uint8Array {
  const count = shells.reduce((s, t) => s + t.length / 9, 0);
  const buf = new ArrayBuffer(84 + 50 * count), dv = new DataView(buf);
  for (let i = 0; i < Math.min(title.length, 79); i++) dv.setUint8(i, title.charCodeAt(i) & 0x7f);
  dv.setUint32(80, count, true);
  let o = 84;
  for (const t of shells) for (let i = 0; i < t.length; i += 9) {
    const ux = t[i + 3]! - t[i]!, uy = t[i + 4]! - t[i + 1]!, uz = t[i + 5]! - t[i + 2]!, vx = t[i + 6]! - t[i]!, vy = t[i + 7]! - t[i + 1]!, vz = t[i + 8]! - t[i + 2]!;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    for (const n of [nx, ny, nz]) { dv.setFloat32(o, n, true); o += 4; }
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, t[i + k]!, true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

/** Volume enclosed by a closed shell, mm³. */
export function shellVolume(t: Shell): number {
  let v = 0;
  for (let i = 0; i < t.length; i += 9) v += t[i]! * (t[i + 4]! * t[i + 8]! - t[i + 5]! * t[i + 7]!) - t[i + 1]! * (t[i + 3]! * t[i + 8]! - t[i + 5]! * t[i + 6]!) + t[i + 2]! * (t[i + 3]! * t[i + 7]! - t[i + 4]! * t[i + 6]!);
  return v / 6;
}
export const PLA_G_PER_MM3 = 0.00124;

export function buildPrintPlate(rocket: Rocket, opt: PrintOptions = DEFAULT_PRINT): PrintPlate {
  const { pieces: raw, warnings: w1 } = printPieces(rocket, opt);
  const { pieces, plates, warnings: w2 } = arrange(raw, opt);
  const parts = raw.map((p) => ({ name: p.name, stl: toStl(measure(p).shells, `${rocket.name}: ${p.name}`) }));
  const solidMassG = raw.reduce((t, p) => t + p.shells.reduce((u, sh) => u + shellVolume(sh), 0), 0) * PLA_G_PER_MM3; // overlapping shells count twice: slightly high
  return { stl: toStl(pieces.flatMap((p) => p.shells), `${rocket.name} print plate`), parts, pieces, plates, warnings: [...w1, ...w2], solidMassG };
}
