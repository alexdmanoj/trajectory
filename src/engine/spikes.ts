/**
 * The free heights of the world have broken readings in them: single dots, or a few together, that stand hundreds or thousands of metres above or below
 * the land round them (4862 m beside a fjord, -2820 m in a harbour). Drawn as they are they become needles and pits. This finds them and puts back
 * the height of the land round them.
 *
 * A reading is broken when it is outside everything on a ring round it, by more than real ground can rise in that distance. A cliff never is, however
 * steep: it has high ground on one side. A summit is higher than all of the ring, but not by that much.
 */
const RINGS = [2, 3, 5, 8, 12];
/** How far above the highest (or below the lowest) place on a ring this wide the middle can really be, m: 120 m at 60 m, 650 m at 500 m, 2 km at 2 km. */
export const canRise = (away: number): number => 2 * away * (60 / away) ** 0.2;

/** How far outside its surroundings the dot is, as a share of what can be real: more than 1 is broken. */
function outside(h: Float32Array, wide: number, tall: number, x: number, y: number, allowed: number[], from: number): number {
  const v = h[y * wide + x]!; let worst = 0;
  const at = (i: number, j: number) => h[(j < 0 ? -j : j >= tall ? 2 * tall - 2 - j : j) * wide + (i < 0 ? -i : i >= wide ? 2 * wide - 2 - i : i)]!; // mirrored at the edge
  for (let k = 0; k < RINGS.length; k++) {
    const r = RINGS[k]!, t = allowed[k]!, a = at(x - r, y), b = at(x + r, y), c = at(x, y - r), d = at(x, y + r);
    let hi = Math.max(a, b, c, d), lo = Math.min(a, b, c, d); const least = Math.max(worst, from) * t;
    if (v - hi <= least && lo - v <= least) continue;
    for (let q = -r; q <= r && (v - hi > least || lo - v > least); q++) for (const p of [at(x + q, y - r), at(x + q, y + r), at(x - r, y + q), at(x + r, y + q)]) { if (p > hi) hi = p; if (p < lo) lo = p; }
    worst = Math.max(worst, Math.max(v - hi, lo - v) / t);
  }
  return worst > from ? worst : 0;
}

/** Mends the heights in place (`wide` x `tall` dots, `size` metres from one to the next) and tells how many dots it changed. */
export function mendHeights(h: Float32Array, wide: number, tall: number, size: number): number {
  const allowed = RINGS.map((r) => canRise(r * size)), bad = new Uint8Array(h.length); let seeds: number[] = [], all = 0;
  for (let i = 0; i < h.length; i++) if (!Number.isFinite(h[i]!)) { h[i] = 0; seeds.push(i); }
  // most of the world needs only one look per ring: whatever is broken differs from every dot on it, so also from the one to its right (or left)
  for (let k = 0; k < RINGS.length; k++) {
    const r = RINGS[k]!, t = allowed[k]!;
    for (let y = 0; y < tall; y++) for (let x = 0, i = y * wide; x < wide; x++, i++) { const d = h[i]! - h[x + r < wide ? i + r : i - r]!; if ((d > t || d < -t) && outside(h, wide, tall, x, y, allowed, 1)) seeds.push(i); }
  }
  for (let round = 0; round < 8 && seeds.length; round++) {
    // the dots touching a broken one are spoilt too, and near it smaller errors count
    const near = new Set<number>(), found: number[] = [], mark = (i: number) => { if (!bad[i]) { bad[i] = 1; found.push(i); } };
    for (const s of seeds) { const x = s % wide, y = (s - x) / wide; for (let j = Math.max(y - 8, 0); j <= Math.min(y + 8, tall - 1); j++) for (let i = Math.max(x - 8, 0); i <= Math.min(x + 8, wide - 1); i++) { const k = j * wide + i; if (Math.abs(i - x) < 2 && Math.abs(j - y) < 2) mark(k); else near.add(k); } }
    for (const k of near) if (!bad[k] && outside(h, wide, tall, k % wide, Math.floor(k / wide), allowed, 0.4)) mark(k);
    // from the rim inwards: each one gets the average of the good ones next to it
    let left = found; all += found.length;
    while (left.length) {
      const next: number[] = [], done: Array<[number, number]> = [];
      for (const k of left) { const x = k % wide, y = (k - x) / wide; let sum = 0, n = 0; for (let j = Math.max(y - 1, 0); j <= Math.min(y + 1, tall - 1); j++) for (let i = Math.max(x - 1, 0); i <= Math.min(x + 1, wide - 1); i++) { const q = j * wide + i; if (!bad[q]) { sum += h[q]!; n++; } } if (n >= 2) done.push([k, sum / n]); else next.push(k); }
      if (!done.length) break;
      for (const [k, v] of done) { h[k] = v; bad[k] = 0; }
      left = next;
    }
    for (const k of left) bad[k] = 0;
    // a wide one comes off in layers
    seeds = []; for (const k of new Set([...near, ...found])) if (outside(h, wide, tall, k % wide, Math.floor(k / wide), allowed, 1)) seeds.push(k);
  }
  return all;
}
