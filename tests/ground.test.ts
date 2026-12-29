import { describe, expect, it } from 'vitest';
import { groundOf, levelled, overTheHills, treeLine, type Terrain } from '../src/engine/ground';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { offsetToLatLon, tileAt } from '../src/engine/geo';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { newMapView, CLOSEST, FURTHEST } from '../src/ui/player/mapView';

const site = { lat: 0, lon: 37 };
/** Land whose height depends on the distance east and north of the pad. */
function land(height: (east: number, north: number) => number, bearing = 90): Terrain {
  const z = 12, nw = tileAt(offsetToLatLon(site, -12000, 12000), z), k = 4, wide = k * 256, h = new Float32Array(wide * wide), m = 40075016 / 2 ** z / 256;
  const x0 = ((site.lon + 180) / 360) * 2 ** z * 256 - nw.x * 256, y0 = 2 ** z * 128 - nw.y * 256;
  for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) h[y * wide + x] = height((x + 0.5 - x0) * m, (y0 - y - 0.5) * m);
  return { site, h, wide, tall: wide, z, x0: nw.x, y0: nw.y, bearing };
}
const rocket = buildStarter(STARTERS[0]!), fly = (terrain?: Terrain, extra = {}) => simulateFlight(rocket, { ...DEFAULT_FLIGHT, windSpeed: 4, track: true, ...extra, ...(terrain ? { terrain } : {}) });

describe('real ground', () => {
  it('reads heights from the pad, level next to it', () => {
    const g = groundOf(land((e, n) => 1000 + e * 0.1 + n * 0.02));
    expect(g(0, 0)).toBe(0); expect(g(30, 0)).toBe(0);
    expect(g(2000, 0)).toBeCloseTo(200, 0); expect(g(0, -3000)).toBeCloseTo(-60, 0);
  });
  it('does not go down to the sea floor', () => { expect(groundOf(land((e) => (e > 500 ? -3000 : 20)))(2000, 0)).toBeCloseTo(-20, 1); });
  it('is level round a landing spot and unchanged further off', () => {
    const g = levelled((e) => e * 0.5, [{ east: 1000, north: 0, height: 500 }]);
    expect(g(1008, 0)).toBe(500); expect(g(1040, 0)).toBe(520);
  });
  it('changes nothing over level land', () => {
    const a = fly(), b = fly(land(() => 700));
    expect(b.flightTime).toBeCloseTo(a.flightTime, 6); expect(b.apogee).toBeCloseTo(a.apogee, 6); expect(b.landingHeight).toBeCloseTo(0, 3);
  });
  it('comes down lower than a pad on a summit, on the ground that is drawn', () => {
    const t = land((e, n) => 5000 - Math.min(Math.hypot(e, n), 6000) * 0.6), r = fly(t), tr = r.track!, i = tr.t.length - 1;
    const flat = fly(), g = groundOf(t);
    expect(r.ok).toBe(true); expect(r.landingHeight!).toBeLessThan(-10); expect(r.flightTime).toBeGreaterThan(flat.flightTime);
    expect(tr.z[i]).toBe(r.landingHeight); expect(g(tr.x[i]!, -tr.y[i]!)).toBeCloseTo(tr.z[i]!, 3); // bearing 90: x is east
    for (let k = 0; k < i; k += 10) expect(tr.z[k]!).toBeGreaterThanOrEqual(g(tr.x[k]!, -tr.y[k]!) - 1e-6);
  });
  it('hits a hill in its way', () => {
    const r = fly(land((e) => (e > 60 ? 400 : 0)), { launchAngle: 60, launchDirection: 180 });
    expect(r.landingHeight!).toBeGreaterThan(0); expect(r.flightTime).toBeLessThan(fly(undefined, { launchAngle: 60, launchDirection: 180 }).flightTime);
  });
});

describe('looking and growing', () => {
  it('raises the eye just enough to see over a hill', () => {
    const hill = (x: number) => (Math.abs(x - 50) < 5 ? 20 : 0);
    expect(overTheHills([0, 2, 0], [100, 300, 0], hill)).toBe(2);
    expect(overTheHills([0, 1.7, 0], [120, 0.5, 0], () => 0)).toBe(1.7); // level ground: it stays a person's eye
    const y = overTheHills([0, 2, 0], [100, 0, 0], hill); expect(y).toBeGreaterThan(38); expect(y).toBeLessThan(50);
  });
  it('knows trees do not grow on Kilimanjaro’s summit but do in the Rockies', () => { expect(treeLine(-3)).toBeLessThan(5895); expect(treeLine(40)).toBeGreaterThan(2500); });
});

describe('the map view', () => {
  const fit = { east: 100, north: 50, half: 1000 }, run = (m: ReturnType<typeof newMapView>, s = site, f: unknown = 1, n = 80) => { let v = m.frame(0.016, fit, s, f, false); for (let i = 0; i < n; i++) v = m.frame(0.016, fit, s, f, false); return v; };
  it('shows the whole flight until it is moved, and goes back to it', () => {
    const m = newMapView();
    expect(m.frame(0.016, fit, site, 1, false)).toEqual(fit);
    m.zoom(2); expect(run(m).half).toBeCloseTo(500, 0);
    m.fit(); expect(run(m).half).toBeCloseTo(1000, 0);
  });
  it('keeps the spot under the pointer in place all the way through a zoom', () => {
    const m = newMapView(); m.frame(0.016, fit, site, 1, false);
    const under = (v: typeof fit) => [v.east + 0.7 * v.half, v.north - 0.4 * v.half], was = under(m.now);
    m.zoom(3, 0.7, -0.4);
    for (let i = 0; i < 20; i++) { const u = under(m.frame(0.016, fit, site, 1, false)); expect(u[0]).toBeCloseTo(was[0]!, 6); expect(u[1]).toBeCloseTo(was[1]!, 6); }
  });
  it('drags the ground along and stops at the closest and the furthest', () => {
    const m = newMapView(); m.frame(0.016, fit, site, 1, false);
    m.pan(0.1, 0.2); expect(m.now.east).toBeCloseTo(0); expect(m.now.north).toBeCloseTo(-150);
    for (let i = 0; i < 40; i++) m.zoom(2); expect(m.goal.half).toBe(CLOSEST);
    for (let i = 0; i < 40; i++) m.zoom(0.5); expect(m.goal.half).toBe(FURTHEST);
  });
  it('stays over the same place when the pad moves a little, and starts again for a new flight', () => {
    const m = newMapView(); m.frame(0.016, fit, site, 1, false); m.zoom(4); run(m);
    const moved = offsetToLatLon(site, 200, 0), v = m.frame(0.016, fit, moved, 2, false);
    expect(v.half).toBeCloseTo(250, 0); expect(v.east).toBeCloseTo(-100, 0);
    expect(m.frame(0.016, fit, moved, 3, false)).toEqual(fit);
  });
});
