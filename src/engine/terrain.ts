/** The made-up field the flight stands in when no real place is chosen: level where rockets fly, gentle hills further out, mountains all round. */

const smooth = (x: number, a: number, b: number) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth noise, 0 to 1. */
export function noise2(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b;
}

export interface Lake { x: number; z: number; radius: number }
export interface Terrain { /** corners: ring by ring outward, `around` + 1 to a ring */ heights: Float32Array; rings: Float32Array; around: number; flat: number; /** height of the drawn ground at any spot */ at: (x: number, z: number) => number }

function shape(x: number, z: number, flat: number, lakes: Lake[]): number {
  const d = Math.hypot(x, z), start = Math.max(5400, flat + 900);
  let hills = 0;
  if (d > flat) {
    hills = ((noise2(x / 900 + 40, z / 900 + 7) - 0.42) * 46 + (noise2(x / 310, z / 310) - 0.5) * 9) * smooth(d, flat, flat + 1100);
    for (const l of lakes) hills *= smooth(Math.hypot(x - l.x, z - l.z), l.radius * 1.9, l.radius * 1.9 + 420);
  }
  const up = smooth(d, start, start + 2900) * (1 - smooth(d, start + 4200, start + 11000));
  if (up <= 0) return hills;
  let ridge = 0, amp = 0.55, f = 1 / 2600;
  for (let k = 0; k < 5; k++) { const n = 1 - Math.abs(2 * noise2(x * f + k * 17, z * f - k * 9) - 1); ridge += amp * n * n; amp *= 0.48; f *= 2.1; }
  const big = 0.55 + 0.75 * noise2(x / 5200 + 3, z / 5200 + 8);
  return hills + up * (60 + 2050 * ridge * ridge * big);
}

export function makeTerrain(flat: number, lakes: Lake[], fine: boolean): Terrain {
  const near = fine ? 84 : 46, mid = fine ? 74 : 34, out = 12, around = fine ? 320 : 170, start = Math.max(5400, flat + 900), end = start + 5200;
  const rings = new Float32Array(near + mid + out);
  for (let i = 0; i < near; i++) rings[i] = i === 0 ? 0 : 3 * (start / 3) ** ((i - 1) / (near - 1));
  for (let i = 0; i < mid; i++) rings[near + i] = start + ((end - start) * (i + 1)) / mid;
  for (let i = 0; i < out; i++) rings[near + mid + i] = end + (27000 - end) * ((i + 1) / out) ** 1.5;
  const heights = new Float32Array(rings.length * (around + 1));
  for (let i = 0; i < rings.length; i++) for (let j = 0; j <= around; j++) { const a = ((j % around) / around) * Math.PI * 2, r = rings[i]!; heights[i * (around + 1) + j] = shape(Math.cos(a) * r, Math.sin(a) * r, flat, lakes); }
  const at = (x: number, z: number) => {
    const d = Math.hypot(x, z);
    if (d <= flat || d >= rings[rings.length - 1]!) return 0;
    let lo = 0, hi = rings.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rings[m]! <= d) lo = m; else hi = m; }
    const s = ((((Math.atan2(z, x) / (Math.PI * 2)) % 1) + 1) % 1) * around, j = Math.min(Math.floor(s), around - 1), u = s - j, v = (d - rings[lo]!) / (rings[hi]! - rings[lo]!), w = around + 1;
    return (heights[lo * w + j]! * (1 - u) + heights[lo * w + j + 1]! * u) * (1 - v) + (heights[hi * w + j]! * (1 - u) + heights[hi * w + j + 1]! * u) * v;
  };
  return { heights, rings, around, flat, at };
}
