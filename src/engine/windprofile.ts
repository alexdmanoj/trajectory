/** Wind as a function of height above the launch site. */
export interface WindLevel {
  z: number; // metres above the launch site
  speed: number; // m/s
  toDeg: number; // compass bearing the wind blows TOWARD (0 = north, 90 = east)
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (((r * 180) / Math.PI) % 360 + 360) % 360;

/** East and north components (m/s) of a wind level. */
export const components = (l: { speed: number; toDeg: number }) => ({ e: l.speed * Math.sin(rad(l.toDeg)), n: l.speed * Math.cos(rad(l.toDeg)) });

/** Wind at a height, interpolating the east/north components linearly (so the direction turns smoothly). Held constant outside the levels. */
export function windAtHeight(levels: WindLevel[], z: number): { e: number; n: number } {
  const first = levels[0]!, last = levels[levels.length - 1]!;
  if (z <= first.z) return components(first);
  if (z >= last.z) return components(last);
  let lo = 0, hi = levels.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (levels[mid]!.z <= z) lo = mid; else hi = mid; }
  const a = components(levels[lo]!), b = components(levels[hi]!);
  const f = (z - levels[lo]!.z) / (levels[hi]!.z - levels[lo]!.z);
  return { e: a.e + (b.e - a.e) * f, n: a.n + (b.n - a.n) * f };
}

/**
 * Direction the climb is simulated in: the bearing the average wind below `top` metres blows toward
 * (the surface wind if the average is nearly calm).
 */
export function planeBearingOf(levels: WindLevel[], top = 400): number {
  let e = 0, n = 0;
  const steps = 20;
  for (let i = 0; i <= steps; i++) { const w = windAtHeight(levels, (top * i) / steps); e += w.e; n += w.n; }
  if (Math.hypot(e, n) / (steps + 1) < 0.3) { const c = components(levels[0]!); return deg(Math.atan2(c.e, c.n)); }
  return deg(Math.atan2(e, n));
}

/** Components of the wind at height z in the simulation's frame: `along` the plane direction, `cross` to its right. */
export function windInPlane(levels: WindLevel[], z: number, planeBearing: number): { along: number; cross: number } {
  const w = windAtHeight(levels, z);
  const b = rad(planeBearing);
  return { along: w.e * Math.sin(b) + w.n * Math.cos(b), cross: w.e * Math.cos(b) - w.n * Math.sin(b) };
}
