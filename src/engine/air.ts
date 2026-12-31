/**
 * Sunlight on its way through the air. The 3D flight works out its sky with the same numbers on the graphics card (src/ui/player/real/sky.ts); this gives
 * it the light of the sun itself.
 */
export type Light = [number, number, number];

export const EARTH = 6360e3, AIR_TOP = 6440e3;
/** Scattering per metre at sea level by air (red, green, blue), and what ozone swallows. */
export const RAYLEIGH: Light = [5.802e-6, 13.558e-6, 33.1e-6], OZONE: Light = [0.65e-6, 1.881e-6, 0.085e-6];
export const AIR_H = 8000, HAZE_H = 1200;

/** The sine of the horizon's height seen from `y` metres up: below 0, because the earth is round. */
export const horizonAt = (y: number) => -Math.sqrt(Math.max(y, 0) * (2 * EARTH + Math.max(y, 0))) / (EARTH + Math.max(y, 0));

/** How much of the sun's light gets through to height `y` (metres above the sea) when it stands at sine `up` above the level. */
export function sunThrough(y: number, up: number, haze: number): Light {
  const R = EARTH + Math.max(y, 0), b = R * up, far = -b + Math.sqrt(Math.max(b * b + AIR_TOP * AIR_TOP - R * R, 0)), low = b < 0 ? -b : 0, N = 48;
  let a = 0, m = 0, o = 0, was = 0;
  for (let i = 1; i <= N; i++) { // short steps where the air is thick: near the lowest point of the way
    const f = (i / N) * 2 - 1, s = low > 0 ? (f < 0 ? low * (1 - f * f) : low + (far - low) * f * f) : far * (i / N) ** 2, ds = s - was, mid = (s + was) / 2; was = s;
    const h = Math.max(Math.sqrt(R * R + mid * mid + 2 * R * up * mid) - EARTH, 0);
    a += Math.exp(-h / AIR_H) * ds; m += Math.exp(-h / HAZE_H) * ds; o += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * ds;
  }
  const k = Math.min(Math.max((up - horizonAt(y) + 0.005) / 0.01, 0), 1), seen = k * k * (3 - 2 * k); // the earth covers it bit by bit
  return [0, 1, 2].map((i) => seen * Math.exp(-(RAYLEIGH[i]! * a + haze * 1.11 * m + OZONE[i]! * o))) as Light;
}

/* ---------- the weather in it ---------- */

/** What the forecast says about the look of the sky. All of it may be missing. */
export interface SkyReport { cloud?: number; low?: number; mid?: number; high?: number; /** m */ visibility?: number; /** weather code of the WMO */ code?: number; temperature?: number; dewPoint?: number; /** mm in the hour */ wet?: number; snow?: number }
export interface SkyLook {
  /** share of the sky under thick clouds and under thin ice clouds, 0 to 1 */ cover: number; high: number;
  /** underside and thickness of the clouds, m above the ground */ base: number; thick: number;
  /** scattering per metre by haze at sea level, and by fog at the ground; how deep the fog lies, m */ haze: number; fog: number; fogDeep: number;
  /** how hard it rains and snows, 0 to 1 */ rain: number; snow: number;
}
export const FINE: SkyLook = { cover: 0.38, high: 0.35, base: 1050, thick: 1150, haze: 2.1e-5, fog: 0, fogDeep: 140, rain: 0, snow: 0 };
/** The same sky with nothing in it: no clouds, fog, rain or snow. For looks only; the wind and the air the rocket flies through stay as they are. */
export const cleared = (l: SkyLook): SkyLook => ({ ...l, cover: 0, high: 0, haze: FINE.haze, fog: 0, rain: 0, snow: 0 });
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

export function lookOf(r: SkyReport): SkyLook {
  const code = r.code ?? 0, foggy = code === 45 || code === 48, wet = r.wet ?? 0, snowy = (code >= 71 && code <= 77) || code === 85 || code === 86, thunder = code >= 95;
  const total = clamp((r.cloud ?? 38) / 100, 0, 1), layered = r.low !== undefined || r.mid !== undefined;
  // clouds in the middle of the sky are drawn in the same layer as the low ones, only thinner on the ground
  let cover = layered ? clamp(Math.max((r.low ?? 0) / 100, ((r.mid ?? 0) / 100) * 0.85), 0, 1) : total;
  if (wet > 0.05 || thunder) cover = Math.max(cover, 0.8);
  const spread = r.temperature !== undefined && r.dewPoint !== undefined ? clamp(r.temperature - r.dewPoint, 0, 30) : null;
  const base = spread === null ? FINE.base : clamp(125 * spread, wet > 0.05 ? 450 : 600, 2400); // rising air cools until its water turns to cloud: 125 m for every degree
  const seen = foggy ? Math.min(r.visibility ?? 600, 900) : r.visibility ?? 24000;
  const blur = seen >= 20000 ? FINE.haze * (spread === null ? 1 : 1 + 0.9 * clamp((6 - spread) / 6, 0, 1)) : Math.max(3.912 / Math.max(seen, 60) - 1.2e-5, FINE.haze);
  // to see less than about 4 km takes fog, which lies on the ground; haze reaches much higher
  const haze = Math.min(blur, 5e-4 * (foggy ? 0.35 : 1)), fog = seen < 6000 ? Math.max(blur - haze, 0) : 0;
  return { cover, high: r.high !== undefined ? clamp(r.high / 100, 0, 1) : clamp(total * 0.6 + 0.1, 0, 1), base, thick: thunder ? 2600 : cover > 0.85 ? 900 : 1150, haze, fog, fogDeep: foggy ? 80 : 200, rain: snowy ? 0 : clamp(wet / 4, wet > 0.05 ? 0.15 : 0, 1), snow: snowy ? clamp(Math.max(wet / 2, (r.snow ?? 0) / 2), 0.25, 1) : 0 };
}
