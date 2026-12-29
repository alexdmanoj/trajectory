/**
 * The real shape of the ground round a launch site. The flight comes down on it and the 3D picture draws it, both through
 * `groundOf`, so that a rocket always lands on the ground that is shown.
 */
import { metresPerDegree, type LatLon } from './geo';

export interface Terrain {
  site: LatLon;
  /** Heights above sea level, m, row by row from the north: `wide` x `tall` pixels of the world map at level `z`, from tile x0, y0 on. */
  h: Float32Array; wide: number; tall: number; z: number; x0: number; y0: number;
  /** Compass bearing of the flight's own x axis, for a flight without a forecast (a forecast brings its own). */
  bearing?: number;
}
/** A place that is level all round, such as where something has landed: metres east and north of the pad, and its height. */
export interface LevelSpot { east: number; north: number; height: number }

const smooth = (x: number) => { const k = Math.min(Math.max(x, 0), 1); return k * k * (3 - 2 * k); };
/** How far from the pad the ground is level, and where the real ground has fully taken over, m. */
export const PAD_LEVEL = 40, PAD_BLEND = 150;
/** The same round a landing spot. */
export const SPOT_LEVEL = 10, SPOT_BLEND = 34;

/** The height of the ground above the launch pad, by metres east and north of it. */
export function groundOf(t: Terrain): ((east: number, north: number) => number) & { pad: number } {
  const { h, wide, tall, site } = t, n = 2 ** t.z, m = metresPerDegree(site.lat);
  const raw = (east: number, north: number) => {
    const lat = ((site.lat + north / m.lat) * Math.PI) / 180, lon = site.lon + east / m.lon;
    const fx = Math.min(Math.max(((((lon + 180) / 360) * n - t.x0 + n) % n) * 256 - 0.5, 0), wide - 1.001);
    const fy = Math.min(Math.max((((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n - t.y0) * 256 - 0.5, 0), tall - 1.001);
    const x = Math.floor(fx), y = Math.floor(fy), u = fx - x, v = fy - y, i = y * wide + x;
    return (h[i]! * (1 - u) + h[i + 1]! * u) * (1 - v) + (h[i + wide]! * (1 - u) + h[i + wide + 1]! * u) * v;
  };
  const pad = raw(0, 0), sea = Math.min(pad, 0); // the sea is as high as its surface, not its floor
  const above = (east: number, north: number) => {
    const k = smooth((Math.hypot(east, north) - PAD_LEVEL) / (PAD_BLEND - PAD_LEVEL));
    return k ? (Math.max(raw(east, north), sea) - pad) * k : 0;
  };
  return Object.assign(above, { /** the pad's height above sea level, m */ pad });
}

/** About how high above sea level trees still grow, m: 4000 in the tropics, down to nothing far north and south. */
export const treeLine = (lat: number) => Math.min(4000, Math.max(4000 - (Math.abs(lat) - 32) * 90, 0));

/** How high an eye at `eye` must be to see over the ground to `look`; `soil` is the height of the ground at a place in between. */
export function overTheHills(eye: [number, number, number], look: [number, number, number], soil: (x: number, z: number) => number): number {
  let y = eye[1];
  const far = Math.hypot(look[0] - eye[0], look[2] - eye[2]); // the drawn ground is a little coarser far away, so leave more room there
  for (let i = 1; i < 30; i++) { const f = i / 32, g = Math.min(Math.max(far - 200, 0) * f * 0.02, 8) + soil(eye[0] + (look[0] - eye[0]) * f, eye[2] + (look[2] - eye[2]) * f) + 0.2; y = Math.max(y, (g - look[1] * f) / (1 - f)); }
  return Math.min(y, eye[1] + 1500);
}

/** The same ground made level round each spot, for things to lie on. The last spot counts most. */
export function levelled(ground: (east: number, north: number) => number, spots: LevelSpot[]): (east: number, north: number) => number {
  return (east, north) => {
    let h = ground(east, north);
    for (const s of spots) { const k = 1 - smooth((Math.hypot(east - s.east, north - s.north) - SPOT_LEVEL) / (SPOT_BLEND - SPOT_LEVEL)); if (k) h += (s.height - h) * k; }
    return h;
  };
}
