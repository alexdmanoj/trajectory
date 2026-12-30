/**
 * The full ground view: the ground, the pad and the rocket stay in one picture for the whole flight. It starts close to the pad at eye height. As the
 * rocket climbs it backs away and rises just enough to keep both ends in the frame, and it comes back in as the rocket comes down.
 */
type P3 = readonly [number, number, number];
const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
const smooth = (k: number) => { const c = clamp(k, 0, 1); return c * c * (3 - 2 * c); };

/** How close it gets to a rocket this long. */
export const wideNear = (length: number): number => clamp(4.5 + length * 7, 6, 26);

/** Which way from the pad it stands: where the spectator stands, but square to the way the rocket goes, so the whole path is seen from the side. */
export function wideWay(spectator: readonly [number, number], top: readonly [number, number], height: number): [number, number] {
  const n = Math.hypot(...spectator) || 1, u = [spectator[0] / n, spectator[1] / n] as const, off = Math.hypot(...top);
  if (off < 1e-6) return [u[0], u[1]];
  const w = [top[0] / off, top[1] / off] as const, k = smooth(off / Math.max(height * 0.25, 1)), along = u[0] * w[0] + u[1] * w[1], x = u[0] - k * along * w[0], y = u[1] - k * along * w[1], l = Math.hypot(x, y);
  return l > 0.05 ? [x / l, y / l] : [-w[1], w[0]];
}

/** The place on the ground that stays in the picture: the pad, and for a rocket that comes down far away, the landing spot once it is on its way there. */
export const wideAnchor = (landing: readonly [number, number], down: number): [number, number] => { const m = smooth(down / 0.75) * smooth((Math.hypot(...landing) - 60) / 200); return [landing[0] * m, landing[1] * m]; };

/** How far from that place it has to stand. */
export function wideDistance(anchor: P3, rocket: P3, way: readonly [number, number], near: number, aspect: number): number {
  const dx = rocket[0] - anchor[0], dz = rocket[2] - anchor[2], toward = dx * way[0] + dz * way[1], side = Math.abs(dx * way[1] - dz * way[0]), up = Math.max(rocket[1] - anchor[1], 0);
  return Math.max(near, near * 0.6 + Math.max(toward, 0) + Math.max(0.8 * up, side / (0.76 * Math.max(aspect, 0.3))));
}
/** How high above the ground there. */
export const wideHeight = (distance: number, near: number): number => 1.7 + (distance - near) * 0.28;

export const WIDE_MIN = 42, WIDE_MAX = 78;
/** Where in the picture the two ends may be, as shares of half its height and width: the panels at the sides and the bar at the bottom cover the rest. */
const LOW = 0.6, HIGH = 0.74, SIDE = 0.56;
/** Where to look and how wide the lens must be (degrees from top to bottom), for both ends to be in the picture. The rocket counts most. */
export function wideFrame(eye: P3, anchor: P3, rocket: P3, aspect: number): { yaw: number; pitch: number; fov: number } {
  const to = (p: P3) => { const x = p[0] - eye[0], y = p[1] - eye[1], z = p[2] - eye[2]; return { x, y, z, yaw: Math.atan2(x, z), pitch: Math.atan2(y, Math.hypot(x, z)) }; }, a = to(anchor), b = to(rocket);
  const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)); let yaw = a.yaw + turn / 2, pitch = a.pitch + (b.pitch - a.pitch) * (LOW / (LOW + HIGH));
  const seen = (p: typeof a) => { const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch), ahead = p.x * sy + p.z * cy, d = Math.max(ahead * cp + p.y * sp, 1e-6); return { x: (p.z * sy - p.x * cy) / d, y: (p.y * cp - ahead * sp) / d }; };
  let half = 0; const least = Math.tan((WIDE_MIN * Math.PI) / 360), most = Math.tan((WIDE_MAX * Math.PI) / 360);
  for (let i = 0; i < 6; i++) { // centre the two between their margins, then see how wide that has to be
    const p = seen(a), q = seen(b); half = clamp(Math.max((q.y - p.y) / (LOW + HIGH), Math.abs(q.x - p.x) / (2 * SIDE * aspect)), least, most);
    const over = q.y - half * HIGH, under = p.y + half * LOW; // more than zero: the rocket is too high; less than zero: the ground is too low
    pitch += Math.atan(over > 0 ? over : under < 0 ? Math.max(under, over) : 0); const wide = half * SIDE * aspect, x = q.x > wide ? q.x - wide : q.x < -wide ? q.x + wide : 0; yaw -= Math.atan(x);
  }
  return { yaw, pitch, fov: (Math.atan(half) * 360) / Math.PI };
}
