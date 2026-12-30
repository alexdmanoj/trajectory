/** Gets the heights of the land round a launch site, before the flight is worked out over it. */
import { offsetToLatLon, tileAt, type LatLon } from '../engine/geo';
import type { Terrain } from '../engine/ground';
import { terrarium } from '../engine/land';
import { mendHeights } from '../engine/spikes';
import { inTurn } from '../ui/player/loading';

export const picture = (url: string) => new Promise<HTMLImageElement | null>((done) => { const i = new Image(); setTimeout(() => done(null), 15000); i.crossOrigin = 'anonymous'; i.onload = () => done(i); i.onerror = () => done(null); i.src = url; });
/** Tries a download up to three times, a little later each time: one lost piece must not leave the whole place flat or empty. */
export async function insist<T>(get: () => Promise<T | null>, wanted: () => boolean): Promise<T | null> {
  for (let i = 0; i < 3 && wanted(); i++) {
    if (i) await new Promise((go) => setTimeout(go, 700 * i));
    const got = await get().catch(() => null);
    if (got) return got;
  }
  return null;
}
/** The pixels of a picture, drawn at size x size. Null when the browser will not hand them over. */
export function pixelsOf(img: CanvasImageSource, size: number): Uint8ClampedArray | null {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  try { g.drawImage(img, 0, 0, size, size); return g.getImageData(0, 0, size, size).data; } catch { return null; }
}

/** How much land is wanted beyond the pad and the landing spot, m: the hills on the horizon. */
const HORIZON = 13000;
/** A flight does not wait longer than this for the heights; without them it comes down on level ground, and level ground is drawn. */
export const PATIENCE = 20000;
let last: { terrain: Terrain; west: number; east: number; south: number; north: number } | null = null;

/** Heights that take in the pad, the spot `land` (metres east and north of it) and the hills round them. Null without internet, and near the poles. */
export async function loadTerrain(site: LatLon, land: { east: number; north: number }): Promise<Terrain | null> {
  if (Math.abs(site.lat) > 80) return null;
  const room = 3000;
  if (last && last.terrain.site.lat === site.lat && last.terrain.site.lon === site.lon && land.east > last.west + room && land.east < last.east - room && land.north > last.south + room && land.north < last.north - room) return last.terrain;
  const mid = { east: land.east / 2, north: land.north / 2 }, reach = Math.max(HORIZON, Math.hypot(mid.east, mid.north) + 8000);
  const box = { west: mid.east - reach, east: mid.east + reach, south: mid.north - reach, north: mid.north + reach };
  const z = Math.min(Math.max(Math.floor(Math.log2((40075016 * Math.cos((site.lat * Math.PI) / 180)) / (reach / 2))), 5), 12), n = 2 ** z;
  const nw = tileAt(offsetToLatLon(site, box.west, box.north), z), se = tileAt(offsetToLatLon(site, box.east, box.south), z);
  const cols = ((se.x - nw.x + n) % n) + 1, rows = se.y - nw.y + 1, wide = cols * 256, tall = rows * 256;
  if (cols > 9 || rows > 9 || rows < 1) return null;
  const h = new Float32Array(wide * tall);
  let live = true, got = 0;
  const all = Promise.all(Array.from({ length: cols * rows }, async (_, i) => {
    const cx = i % cols, cy = Math.floor(i / cols);
    const img = await insist(() => inTurn(-1, () => picture(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${(nw.x + cx) % n}/${nw.y + cy}.png`)), () => live), px = img && pixelsOf(img, 256);
    if (!px) return;
    got++;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const q = (y * 256 + x) * 4; h[(cy * 256 + y) * wide + cx * 256 + x] = terrarium(px[q]!, px[q + 1]!, px[q + 2]!); }
  }));
  await Promise.race([all, new Promise((go) => setTimeout(go, PATIENCE))]);
  live = false;
  if (got < cols * rows) return null; // a missing piece would be a cliff
  mendHeights(h, wide, tall, (40075016 * Math.cos((site.lat * Math.PI) / 180)) / n / 256);
  const terrain: Terrain = { site: { lat: site.lat, lon: site.lon }, h, wide, tall, z, x0: nw.x, y0: nw.y };
  last = { terrain, ...box };
  return terrain;
}
