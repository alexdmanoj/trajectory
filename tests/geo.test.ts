import { describe, expect, it } from 'vitest';
import { bearingOf, ESRI, groundToPlane, inUS, landingAt, latLonToOffset, metresPerDegree, offsetToLatLon, parentPart, parseCoords, placeTile, planeToGround, searchPlaces, sourcesFor, tileAt, tilesFor, USGS, wrap180, type LatLon, type PlacedTile } from '../src/engine/geo';

/** Distance and first bearing over a sphere, worked out another way (vectors), to check the flat-ground sums against. */
function sphere(a: LatLon, b: LatLon) {
  const r = Math.PI / 180, v = (p: LatLon) => [Math.cos(p.lat * r) * Math.cos(p.lon * r), Math.cos(p.lat * r) * Math.sin(p.lon * r), Math.sin(p.lat * r)] as const;
  const A = v(a), B = v(b), east = [-Math.sin(a.lon * r), Math.cos(a.lon * r), 0], north = [-Math.sin(a.lat * r) * Math.cos(a.lon * r), -Math.sin(a.lat * r) * Math.sin(a.lon * r), Math.cos(a.lat * r)];
  const dot = (p: readonly number[], q: readonly number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
  return { d: 6371000 * Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]), bearing: bearingOf(dot(B, east), dot(B, north)) };
}
const PLACES: Array<[string, number, number]> = [
  ['Texas', 30.87, -96.62], ['London', 51.5, -0.12], ['Sydney', -33.87, 151.2], ['Cape Town', -33.92, 18.42], ['Tokyo', 35.68, 139.69], ['Quito', -0.18, -78.47], ['null island', 0, 0],
  ['Fiji, west of the date line', -16.8, 179.999], ['Fiji, east of the date line', -16.8, -179.999], ['on the date line', 10, 180], ['Svalbard', 78.22, 15.65], ['Alert, Canada', 82.5, -62.35],
  ['McMurdo', -77.85, 166.67], ['the stand-in site', 35, -98], ['Lhasa', 29.65, 91.1], ['mid Pacific', -40, -140], ['near the north pole', 89.5, 20], ['north pole', 90, 0], ['south pole', -90, 0],
];

describe('metres on the ground and coordinates, all over the globe', () => {
  it('knows the length of a degree (WGS84 tables)', () => {
    expect(metresPerDegree(0).lat).toBeCloseTo(110574, 0); expect(metresPerDegree(0).lon).toBeCloseTo(111319.5, 0);
    expect(metresPerDegree(45).lat).toBeCloseTo(111132, 0); expect(metresPerDegree(45).lon).toBeCloseTo(78847, 0);
  });
  it.each(PLACES)('%s: a landing 1 km away is 1 km away, the right way', (_n, lat, lon) => {
    for (const b of [0, 45, 100, 200, 300]) {
      const p = offsetToLatLon({ lat, lon }, 1000 * Math.sin((b * Math.PI) / 180), 1000 * Math.cos((b * Math.PI) / 180));
      expect(Math.abs(p.lat)).toBeLessThanOrEqual(90); expect(Math.abs(p.lon)).toBeLessThanOrEqual(180);
      const s = sphere({ lat, lon }, p);
      expect(Math.abs(s.d - 1000)).toBeLessThan(8); // a sphere is itself up to 0.7% off the real shape
      if (Math.abs(lat) < 90) expect(Math.abs(wrap180(s.bearing - b))).toBeLessThan(0.6);
    }
  });
  it('goes there and back', () => {
    for (const [, lat, lon] of PLACES) if (Math.abs(lat) < 85) { const o = latLonToOffset({ lat, lon }, offsetToLatLon({ lat, lon }, 812, -377)); expect(o.east).toBeCloseTo(812, 3); expect(o.north).toBeCloseTo(-377, 3); }
  });
});

describe('the wind and the landing point the same way', () => {
  it('turns the flight plane to the compass', () => {
    // a westerly wind (from 270) blows toward 90: straight downwind is due east, and "right" of that is south
    expect(planeToGround(100, 0, 90).east).toBeCloseTo(100); expect(planeToGround(100, 0, 90).north).toBeCloseTo(0);
    expect(planeToGround(0, 100, 90).north).toBeCloseTo(-100);
    for (const b of [0, 37, 123, 260, 359]) { const g = planeToGround(300, 0, b); expect(bearingOf(g.east, g.north)).toBeCloseTo(b); const p = groundToPlane(g.east, g.north, b); expect(p.along).toBeCloseTo(300); expect(p.right).toBeCloseTo(0); }
  });
  it('gives the landing spot its distance, bearing and coordinates', () => {
    const l = landingAt({ lat: 30, lon: -96 }, 400, 0, 180); // wind from the north: lands due south
    expect(l.distance).toBeCloseTo(400); expect(l.bearing).toBeCloseTo(180); expect(l.lat).toBeCloseTo(30 - 400 / 110852, 4); expect(l.lon).toBeCloseTo(-96, 6);
  });
});

describe('map pictures', () => {
  it('finds the tile a place is on', () => { expect(tileAt({ lat: 30.87, lon: -96.62 }, 16)).toEqual({ z: 16, x: 15178, y: 26854 }); });
  it('works at the date line itself', () => { expect(tileAt({ lat: 10, lon: 180 }, 16)).toEqual(tileAt({ lat: 10, lon: -180 }, 16)); });
  it('puts each tile where its place is', () => {
    const site = { lat: 30.87, lon: -96.62 }, t = placeTile(site, tileAt(site, 16));
    expect(t.west).toBeLessThan(0); expect(t.east).toBeGreaterThan(0); expect(t.south).toBeLessThan(0); expect(t.north).toBeGreaterThan(0);
    expect(t.east - t.west).toBeCloseTo(t.north - t.south, -1); // square on the ground
    expect(t.east - t.west).toBeCloseTo((40075016.7 * Math.cos((30.87 * Math.PI) / 180)) / 65536, -1);
  });
  it.each(PLACES.filter(([, lat]) => Math.abs(lat) < 85))('%s: covers the ground once, sharp at the pad and the landing spot', (_n, lat, lon) => {
    const site = { lat, lon }, land = { east: 700, north: -400 }, tiles = tilesFor(site, land, { maxZoom: 16 });
    const at = (e: number, n: number) => tiles.filter((t) => e >= t.west && e < t.east && n > t.south && n <= t.north);
    expect(tiles.length).toBeGreaterThan(8); expect(tiles.length).toBeLessThanOrEqual(150);
    expect(new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`)).size).toBe(tiles.length);
    for (const [e, n] of [[0.1, 0.1], [700, -400], [350, -200], [3000, 2500], [-6000, 1000], [9000, -9000], [-9000, -4000]] as const) expect(at(e, n).length).toBe(1);
    const width = (t: PlacedTile) => t.east - t.west;
    expect(width(at(0.1, 0.1)[0]!)).toBeLessThan(620); expect(width(at(700, -400)[0]!)).toBeLessThan(620);
    for (const t of tiles) { expect(t.x).toBeGreaterThanOrEqual(0); expect(t.x).toBeLessThan(2 ** t.z); }
  });
  it('stays within the limit when the rocket drifts a very long way', () => { expect(tilesFor({ lat: 35, lon: -98 }, { east: 9000, north: 4000 }, { maxZoom: 18 }).length).toBeLessThanOrEqual(150); });
  it('has no pictures at the poles, and says so with an empty list', () => { expect(tilesFor({ lat: 90, lon: 0 }, { east: 1, north: 1 }, { maxZoom: 16 })).toEqual([]); });
  it('asks the USGS first in the United States only', () => {
    expect(sourcesFor({ lat: 30.87, lon: -96.62 })).toEqual([USGS, ESRI]); expect(sourcesFor({ lat: 51.5, lon: -0.1 })).toEqual([ESRI]);
    expect(inUS({ lat: 21.3, lon: -157.8 })).toBe(true); expect(inUS({ lat: -33.9, lon: 151.2 })).toBe(false);
  });
  it('stretches the right part of a coarser picture', () => {
    expect(parentPart({ z: 16, x: 5, y: 6 }, 0)).toEqual({ tile: { z: 16, x: 5, y: 6 }, u: 0, v: 0, size: 1 });
    expect(parentPart({ z: 16, x: 5, y: 6 }, 1)).toEqual({ tile: { z: 15, x: 2, y: 3 }, u: 0.5, v: 0.5, size: 0.5 }); // right half, top half
  });
});

describe('typed coordinates', () => {
  it.each([
    ['30.87, -96.62', 30.87, -96.62], ['30.87 -96.62', 30.87, -96.62], ['-33.8688,151.2093', -33.8688, 151.2093], ['30.87N 96.62W', 30.87, -96.62], ['30.87° N, 96.62° W', 30.87, -96.62],
    ['96.62 W, 30.87 N', 30.87, -96.62], ['N30.87 W96.62', 30.87, -96.62], ['30°52\'12"N 96°37\'12"W', 30.87, -96.62], ['30° 52′ 12″ N, 96° 37′ 12″ W', 30.87, -96.62], ['N30 52.2 W96 37.2', 30.87, -96.62],
    ['33°52\'S 151°12\'E', -33.86667, 151.2], ['lat 30.87 lon -96.62', 30.87, -96.62], ['Lat: 30.87, Long: -96.62', 30.87, -96.62], ['0, 0', 0, 0], ['90, 0', 90, 0], ['-90 0', -90, 0], ['10, 180', 10, 180], ['10, -180', 10, -180], ['10, 190', 10, -170], ['35, -98', 35, -98], ['−33.9, 18.4', -33.9, 18.4],
  ])('reads %s', (text, lat, lon) => { const p = parseCoords(text)!; expect(p.lat).toBeCloseTo(lat, 4); expect(Math.abs(wrap180(p.lon - lon))).toBeLessThan(1e-4); });
  it.each(['Hearne', 'Newton', 'Wes 12', '95, 20', '30.87', '30.87 N 31 S', '', 'Route 66', '77859', '10, 400'])('leaves %s to the place search', (t) => { expect(parseCoords(t)).toBeNull(); });
});

describe('place search', () => {
  it('reads names and coordinates, and copes with no match', async () => {
    const ok = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
    expect(await searchPlaces('Hearne', ok({ results: [{ id: 1, name: 'Hearne', latitude: 30.9, longitude: -96.6, admin1: 'Texas', country: 'United States' }] }))).toEqual([{ id: 1, name: 'Hearne', lat: 30.9, lon: -96.6, area: 'Texas, United States' }]);
    expect(await searchPlaces('zzzz', ok({}))).toEqual([]);
  });
});
