import type { Shell } from '../../src/engine/stl';

/**
 * What a slicer would see in a printed piece, measured from the triangles alone: whether each solid is closed, which faces hang over
 * nothing, how wide the flat ceilings are, and how much of the piece lies on the plate.
 */

export type V3 = [number, number, number];

/** Every edge of a closed surface is used once in each direction. Returns how many are not. */
export function openEdges(t: Shell): number {
  const key = (i: number) => `${Math.round(t[i]! * 1e4)},${Math.round(t[i + 1]! * 1e4)},${Math.round(t[i + 2]! * 1e4)}`;
  const m = new Map<string, number>();
  for (let i = 0; i < t.length; i += 9) for (let k = 0; k < 3; k++) {
    const a = key(i + 3 * k), b = key(i + 3 * ((k + 1) % 3));
    if (a === b) continue;
    m.set(`${a}>${b}`, (m.get(`${a}>${b}`) ?? 0) + 1);
  }
  let bad = 0;
  for (const [e, n] of m) { const [a, b] = e.split('>'); if (n !== 1 || m.get(`${b}>${a}`) !== 1) bad++; }
  return bad;
}

export function volumeOf(t: Shell): number {
  let v = 0;
  for (let i = 0; i < t.length; i += 9) v += t[i]! * (t[i + 4]! * t[i + 8]! - t[i + 5]! * t[i + 7]!) - t[i + 1]! * (t[i + 3]! * t[i + 8]! - t[i + 5]! * t[i + 6]!) + t[i + 2]! * (t[i + 3]! * t[i + 7]! - t[i + 4]! * t[i + 6]!);
  return v / 6;
}

/**
 * A grid over the XY plane holding every triangle of a piece, so a straight-up ray only has to look at the triangles above the point it
 * starts from. It answers, for one point, which solids of the piece enclose it — which is how the audit asks "is there material here?".
 */
export class Solids {
  private cell = 6;
  private grid = new Map<string, Array<[number, number]>>(); // cell -> [solid index, triangle offset]
  constructor(private shells: Shell[]) {
    shells.forEach((s, si) => {
      for (let i = 0; i < s.length; i += 9) {
        const xs = [s[i]!, s[i + 3]!, s[i + 6]!], ys = [s[i + 1]!, s[i + 4]!, s[i + 7]!];
        const c0 = Math.floor(Math.min(...xs) / this.cell), c1 = Math.floor(Math.max(...xs) / this.cell);
        const r0 = Math.floor(Math.min(...ys) / this.cell), r1 = Math.floor(Math.max(...ys) / this.cell);
        for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) {
          const k = `${c},${r}`, list = this.grid.get(k);
          if (list) list.push([si, i]); else this.grid.set(k, [[si, i]]);
        }
      }
    });
  }
  private enclosing(p: V3): Set<number> {
    const list = this.grid.get(`${Math.floor(p[0] / this.cell)},${Math.floor(p[1] / this.cell)}`) ?? [];
    const n = new Map<number, number>();
    for (const [si, i] of list) {
      const s = this.shells[si]!;
      const x1 = s[i]!, y1 = s[i + 1]!, z1 = s[i + 2]!, x2 = s[i + 3]!, y2 = s[i + 4]!, z2 = s[i + 5]!, x3 = s[i + 6]!, y3 = s[i + 7]!, z3 = s[i + 8]!;
      const den = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
      if (Math.abs(den) < 1e-12) continue; // edge-on to the ray
      const a = ((y2 - y3) * (p[0] - x3) + (x3 - x2) * (p[1] - y3)) / den;
      const b = ((y3 - y1) * (p[0] - x3) + (x1 - x3) * (p[1] - y3)) / den;
      const c = 1 - a - b;
      if (a <= 1e-9 || b <= 1e-9 || c <= 1e-9) continue; // outside, or exactly on an edge (the jitter below moves off it)
      if (a * z1 + b * z2 + c * z3 > p[2] + 1e-9) n.set(si, (n.get(si) ?? 0) + 1);
    }
    const out = new Set<number>();
    for (const [si, k] of n) if (k % 2 === 1) out.add(si);
    return out;
  }
  /** Which solids enclose `p`, settled by three rays a hair apart so a point exactly under an edge cannot decide it. */
  inside(p: V3): Set<number> {
    const votes = new Map<number, number>();
    for (const [dx, dy] of [[0, 0], [0.0137, 0.0211], [-0.0193, 0.0107]] as const) {
      for (const si of this.enclosing([p[0] + dx, p[1] + dy, p[2]])) votes.set(si, (votes.get(si) ?? 0) + 1);
    }
    const out = new Set<number>();
    for (const [si, k] of votes) if (k >= 2) out.add(si);
    return out;
  }
}

export interface Overhang { area: number; z: number; nz: number; flat: boolean; x: number; y: number; solid: number }

/**
 * The faces of a piece that hang over nothing: steeper than 45 degrees from vertical, with no material under them and not buried inside
 * another solid of the same piece (slicers merge those away). Areas in mm². `drop` is how far below a face to look for support.
 */
export function overhangs(shells: Shell[], drop = 0.35): Overhang[] {
  const solids = new Solids(shells);
  const cand: Array<{ si: number; area: number; nz: number; c: V3 }> = [];
  shells.forEach((s, si) => {
    for (let i = 0; i < s.length; i += 9) {
      const ax = s[i]!, ay = s[i + 1]!, az = s[i + 2]!, bx = s[i + 3]!, by = s[i + 4]!, bz = s[i + 5]!, cx = s[i + 6]!, cy = s[i + 7]!, cz = s[i + 8]!;
      const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nzr = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nzr);
      if (len < 1e-12) continue;
      const nz = nzr / len, area = len / 2;
      if (nz > -0.72 || area < 0.05) continue;    // not an overhang, or too small to matter
      if (Math.min(az, bz, cz) < 0.25) continue;  // sitting on the plate
      cand.push({ si, area, nz, c: [(ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3] });
    }
  });
  cand.sort((a, b) => b.area - a.area);
  const out: Overhang[] = [];
  for (const t of cand.slice(0, 900)) {
    let buried = false;
    for (const si of solids.inside([t.c[0], t.c[1], t.c[2] + 0.06])) if (si !== t.si) { buried = true; break; }
    if (buried) continue;                                             // merged into another solid: the slicer never sees this face
    if (solids.inside([t.c[0], t.c[1], t.c[2] - drop]).size > 0) continue; // material underneath
    out.push({ area: t.area, z: t.c[2], nz: t.nz, flat: t.nz < -0.985, x: t.c[0], y: t.c[1], solid: t.si });
  }
  return out;
}

/** The widest flat ceiling: faces at the same height that touch each other count as one, and the answer is how far across it is, mm. */
export function worstBridge(list: Overhang[]): number {
  const flat = list.filter((o) => o.flat);
  const seen = new Array(flat.length).fill(false);
  let worst = 0;
  for (let i = 0; i < flat.length; i++) {
    if (seen[i]) continue;
    const group = [i]; seen[i] = true;
    for (let g = 0; g < group.length; g++) {
      const a = flat[group[g]!]!;
      for (let j = 0; j < flat.length; j++) {
        const b = flat[j]!;
        if (seen[j] || Math.abs(a.z - b.z) > 0.3) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 2.5) { seen[j] = true; group.push(j); }
      }
    }
    for (const p of group) for (const q of group) worst = Math.max(worst, Math.hypot(flat[p]!.x - flat[q]!.x, flat[p]!.y - flat[q]!.y));
  }
  return worst;
}

/** Area of the piece lying flat on the plate, mm². */
export function footprint(shells: Shell[]): number {
  let a = 0;
  for (const s of shells) for (let i = 0; i < s.length; i += 9) {
    if (Math.max(s[i + 2]!, s[i + 5]!, s[i + 8]!) > 0.02) continue;
    const ux = s[i + 3]! - s[i]!, uy = s[i + 4]! - s[i + 1]!, vx = s[i + 6]! - s[i]!, vy = s[i + 7]! - s[i + 1]!;
    a += Math.abs(ux * vy - uy * vx) / 2;
  }
  return a;
}

/** The cells (1 mm squares) of the plate a piece covers, seen from above. */
export function coverage(shells: Shell[]): Set<string> {
  const cells = new Set<string>();
  for (const s of shells) for (let i = 0; i < s.length; i += 9) {
    const x1 = s[i]!, y1 = s[i + 1]!, x2 = s[i + 3]!, y2 = s[i + 4]!, x3 = s[i + 6]!, y3 = s[i + 7]!;
    const den = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
    for (const [x, y] of [[x1, y1], [x2, y2], [x3, y3]] as Array<[number, number]>) cells.add(`${Math.floor(x)},${Math.floor(y)}`);
    if (Math.abs(den) < 1e-9) continue;
    for (let gx = Math.floor(Math.min(x1, x2, x3)); gx <= Math.floor(Math.max(x1, x2, x3)); gx++) {
      for (let gy = Math.floor(Math.min(y1, y2, y3)); gy <= Math.floor(Math.max(y1, y2, y3)); gy++) {
        const px = gx + 0.5, py = gy + 0.5;
        const a = ((y2 - y3) * (px - x3) + (x3 - x2) * (py - y3)) / den, b = ((y3 - y1) * (px - x3) + (x1 - x3) * (py - y3)) / den;
        if (a >= 0 && b >= 0 && a + b <= 1) cells.add(`${gx},${gy}`);
      }
    }
  }
  return cells;
}

/** How close two pieces come to each other on the plate, mm (to the nearest cell; 0 means they touch or overlap). */
export function closest(a: Set<string>, b: Set<string>, reach = 6): number {
  let best = reach + 1;
  for (const k of b) {
    const [gx, gy] = k.split(',').map(Number) as [number, number];
    for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
      const d = Math.hypot(dx, dy);
      if (d < best && a.has(`${gx + dx},${gy + dy}`)) best = d;
    }
  }
  return best;
}
