/** Where the airliners over a flight are: high above the clouds, going about their business, and always well clear of the launch pad. */

/** The way the chase camera looks, along the ground: the usual view of a flight. */
const F = { x: -0.573, z: -0.819 }, R = { x: -F.z, z: F.x };
/** No route comes closer to the pad than this, m, measured along the ground: nobody launches with an aircraft near. */
export const CLEAR = 5000;
/** An airliner turns round (out of sight, in the haze) this far along its route, m. */
export const REACH = 70000;
/** From about this height above the sea the air is cold enough, some 40 degrees below zero, for engines to leave trails, m. */
export const COLD = 8200;

export interface Airliner {
  /** the place on its route that is closest to the pad, m, and the way it flies, in the scene's axes */ x: number; z: number; dx: number; dz: number;
  /** height above the pad and above the sea, m */ y: number; sea: number; /** m/s */ speed: number; /** where on the route it is when the flight begins, m */ from: number;
  /** length of the trail behind it, m (0: none), and how thick that is, 0 to 1 */ trail: number; thick: number; /** colour of its tail */ tail: string; seed: number;
}
export interface Skies { /** top of the clouds above the pad, m */ cloudTop: number; /** the pad's height above the sea, m */ pad: number; /** how high the rocket goes, m, and when, s */ apogee: number; apogeeTime: number; /** thin ice clouds, 0 to 1: the damper it is up there, the longer trails last */ ice: number; /** makes one place differ from another, 0 to 1 */ seed: number; /** the simple view does not see as far */ simple?: boolean }

const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

export function airliners(s: Skies): Airliner[] {
  const over = Math.max(s.cloudTop, 1500), part = (k: number) => (s.seed * 7.31 + k * 0.618) % 1;
  /** `ahead` and `right` of the pad as the usual view sees it, m; it flies `turn` degrees off from left to right */
  const route = (k: number, ahead: number, right: number, turn: number, height: { y?: number; sea?: number }, speed: number, from: number, trail: number, tail: string): Airliner => {
    const a = (turn * Math.PI) / 180, dx = R.x * Math.cos(a) + F.x * Math.sin(a), dz = R.z * Math.cos(a) + F.z * Math.sin(a), px = F.x * ahead + R.x * right, pz = F.z * ahead + R.z * right, along = px * dx + pz * dz;
    // from here on it is counted from the place closest to the pad
    const y = Math.max(height.y ?? 0, (height.sea ?? 0) - s.pad, over + 600), sea = y + s.pad;
    return { x: px - dx * along, z: pz - dz * along, dx, dz, y, sea, speed, from: from + along, trail: sea > COLD ? trail * (0.45 + 0.75 * s.ice) * (0.75 + 0.5 * part(k)) : 0, thick: 0.6 + 0.4 * part(k + 3), tail, seed: part(k + 5) };
  };
  // one that is climbing out or coming in: just above the clouds, or level with a rocket that goes higher than that. It passes about when the rocket is at its highest.
  const low = route(0, 6500, 0, 6, { y: clamp(s.apogee * 1.02, over + 700, 9000) }, 165, -165 * (s.apogeeTime + 9), 9000, '#1f4b8f');
  const cruise = [
    route(1, s.simple ? 15000 : 27000, 0, 183, { sea: 10700 }, 246, -4000 - 9000 * part(1), 30000, '#c8452f'),
    route(2, 0, 11500, 96, { sea: 10100 }, 238, -9000 + 14000 * part(2), 24000, '#23807a'),
    route(3, -14000, 0, 28, { sea: 11300 }, 251, -6000 + 15000 * part(3), 36000, '#e0a030'),
    route(4, 0, -9000, 262, { y: over + 1500 }, 190, -11000 + 9000 * part(4), 9000, '#5b3f8c'),
    route(5, 58000, 0, 4, { sea: 11900 }, 249, 5000 + 16000 * part(6), 52000, '#1f4b8f'),
  ];
  return [low, ...(s.simple ? cruise.slice(0, 4) : cruise)];
}

/** How far along its route it is after `t` seconds, m from the place closest to the pad; and how much of it is to be seen, so that nothing vanishes at the end of a route. */
export function along(a: Airliner, t: number): { s: number; seen: number } {
  const s = ((((a.from + a.speed * t + REACH) % (2 * REACH)) + 2 * REACH) % (2 * REACH)) - REACH;
  return { s, seen: clamp((REACH - Math.abs(s)) / 9000, 0, 1) };
}
