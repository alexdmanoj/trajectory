import { describe, expect, it } from 'vitest';
import type { PlacedTile } from '../src/engine/geo';
import { readTile, type Feature, type Pt } from '../src/engine/land';
import { drivesLeft, FLEET, network, roadsIn, Traffic, type RoadLine } from '../src/engine/roads';
import { growing, keepClear, mayStand, type Building } from '../src/ui/player/Land';

const road = (pts: Pt[], kind = 'secondary', more: Partial<RoadLine> = {}): RoadLine => ({ pts, kind, oneway: 0, hidden: false, layer: 0, ...more });
/** A small town: a grid of streets every 200 m, 2 km across. */
const town = () => { const out: RoadLine[] = []; for (let k = -5; k <= 5; k++) for (let i = -5; i < 5; i++) { const kind = k % 5 === 0 ? 'secondary' : 'tertiary'; out.push(road([[i * 200, k * 200 + 40], [i * 200 + 200, k * 200 + 40]], kind), road([[k * 200 + 40, i * 200 + 40], [k * 200 + 40, i * 200 + 240]], kind)); } return out; };
const drive = (t: Traffic, seconds: number, see: (at: number) => void) => { for (let f = 0; f < seconds * 30; f++) { t.step(1 / 30, [0, 0], 0); if (f % 15 === 0) see(f / 30); } };

describe('roads from the map tiles', () => {
  it('reads lines, and only from the layers asked for', () => {
    const v = (n: number): number[] => (n > 127 ? [(n % 128) | 128, ...v(Math.floor(n / 128))] : [n]), len = (field: number, body: number[]) => [...v(field * 8 + 2), ...v(body.length), ...body], s = (t: string) => [...new TextEncoder().encode(t)], zig = (n: number) => (n < 0 ? -n * 2 - 1 : n * 2);
    const geo = [9, zig(0), zig(2048), (2 << 3) | 2, zig(2048), zig(0), zig(2048), zig(1024)].flatMap(v);
    const feature = [...len(2, [0, 0]), ...v(3 * 8), 2, ...len(4, geo)], layer = [...v(15 * 8), 2, ...len(1, s('transportation')), ...len(2, feature), ...len(3, s('class')), ...len(4, len(1, s('minor'))), ...v(5 * 8), ...v(4096)];
    const buf = new Uint8Array(len(3, layer)); expect(readTile(buf, ['building'])).toEqual([]);
    const [f] = readTile(buf, ['building'], ['transportation']); expect(f!.props.class).toBe('minor'); expect(f!.lines).toEqual([[[0, 0.5], [0.5, 0.5], [1, 0.75]]]);
  });
  it('cuts a road off at the edge of its tile and puts it in metres', () => {
    const tile = { z: 14, x: 0, y: 0, west: -1000, east: 1000, south: -1000, north: 1000 } as PlacedTile, f = (props: Record<string, unknown>) => ({ layer: 'transportation', props, rings: [], lines: [[[-0.1, 0.5], [0.5, 0.5], [1.2, 0.5]]] }) as unknown as Feature;
    const [a, ...rest] = roadsIn([f({ class: 'primary', oneway: 1 }), f({ class: 'path' }), f({ class: 'rail' }), f({ class: 'service', service: 'driveway' })], tile);
    expect(rest).toEqual([]); expect(a!.oneway).toBe(1); expect(a!.pts[0]![0]).toBeCloseTo(-1000, 6); expect(a!.pts.at(-1)![0]).toBeCloseTo(1000, 6); expect(a!.pts.every((p) => Math.abs(p[1]) < 1e-9)).toBe(true);
  });
});

describe('the road network', () => {
  it('joins roads that meet, but not a bridge with what is below it', () => {
    const net = network([road([[-100, 0], [100, 0]]), road([[0, 0], [0, 100]]), road([[50, -100], [50, 100]], 'primary', { layer: 1 })]);
    expect(net.roads[0]!.links.map((l) => l.to)).toEqual([1]); expect(net.roads[1]!.links.map((l) => l.to)).toEqual([0]); expect(net.roads[2]!.links).toEqual([]);
  });
  it('closes roads by the pad to cars, and still keeps trees and grass off them', () => {
    const net = network([road([[-100, 10], [100, 10]]), road([[-100, 80], [100, 80]])], [[0, 0, 26]]);
    expect(net.roads.length).toBe(1); expect(net.on([20, 10], 0)).toBe(true); expect(net.on([20, 80], 0)).toBe(true); expect(net.on([20, 45], 0.5)).toBe(false);
  });
  it('knows where people drive on the left', () => {
    for (const [lat, lon, left] of [[51.5, -0.1, true], [35.49, 138.8, true], [-44.7, 167.9, true], [40, -105.3, false], [46.7, 7.9, false]] as const) expect(drivesLeft({ lat, lon })).toBe(left);
  });
});

describe('traffic', () => {
  it('stays on the roads, never jumps while it is seen, and keeps out of closed places', () => {
    const net = network(town(), [[0, 40, 26]]), t = new Traffic(net, { most: 120, end: [100, 100], left: false, pickups: 0.17 }); expect(t.cars.length).toBeGreaterThan(40);
    let off = 0, n = 0, near = 0; const last = t.cars.map(() => [NaN, NaN]); let far = 0;
    drive(t, 40, () => t.cars.forEach((c, i) => { n++; expect(Number.isFinite(c.fx + c.fy + c.rx + c.ry + c.v)).toBe(true); if (!net.on([c.rx, c.ry], 1.5)) off++; if (c.size >= 1 && Math.hypot(c.fx, c.fy - 40) < 15) near++; const l = last[i]!; if (l[2] === 1 && c.size === 1 && Math.hypot(c.fx - l[0]!, c.fy - l[1]!) > 25) far++; last[i] = [c.fx, c.fy, c.size]; }));
    expect(off / n).toBeLessThan(0.03); expect(near).toBe(0); expect(far).toBe(0);
  });
  it('keeps to the right, or to the left where people do', () => {
    for (const left of [false, true]) {
      const t = new Traffic(network([road([[-900, 60], [900, 60]])]), { most: 20, end: [0, 0], left, pickups: 0 }); expect(t.cars.length).toBeGreaterThan(5);
      let right = 0, wrong = 0; drive(t, 6, () => t.cars.forEach((c) => { if (Math.abs(c.fx) > 700 || c.size < 1) return; const side = (c.fy - 60) * -Math.sign(c.hx) * (left ? -1 : 1); if (side > 0.5) right++; else wrong++; }));
      expect(right).toBeGreaterThan(20); expect(wrong / right).toBeLessThan(0.05);
    }
  });
  it('goes only one way on a one-way road, and nobody drives into the car ahead', () => {
    const t = new Traffic(network([road([[-1500, 60], [1500, 60]], 'secondary', { oneway: 1 })]), { most: 40, end: [0, 0], left: false, pickups: 0.1 });
    let bumps = 0; drive(t, 30, () => { const c = t.cars.filter((q) => q.size >= 1).sort((a, b) => a.rx - b.rx); for (const q of c) expect(q.hx).toBeGreaterThan(0.9); for (let i = 1; i < c.length; i++) if (c[i]!.rx - c[i - 1]!.fx < 0.5) bumps++; }); expect(bumps).toBe(0);
  });
  it('does not start with cars on top of each other, and is the same every time', () => {
    const make = () => new Traffic(network(town()), { most: 150, end: [0, 0], left: false, pickups: 0.1 }), a = make(), b = make(); expect(a.cars.map((c) => [c.fx, c.fy, c.kind])).toEqual(b.cars.map((c) => [c.fx, c.fy, c.kind]));
    a.cars.forEach((c, i) => a.cars.slice(0, i).forEach((o) => { if (c.hx * o.hx + c.hy * o.hy > 0.5) expect(Math.hypot(c.rx - o.rx, c.ry - o.ry)).toBeGreaterThan(5); }));
  });
  it('has no cars where there are no roads', () => { const t = new Traffic(network([]), { most: 100, end: [0, 0], left: false, pickups: 0 }); t.step(0.1); expect(t.cars).toEqual([]); });
  it('has wheels as far apart as the body allows', () => { for (const f of FLEET) expect(f.long).toBeGreaterThan(f.base); });
});

describe('where grass grows', () => {
  it('tells lawns and dry grass from concrete, asphalt, gravel and bare soil', () => {
    for (const c of [[70, 85, 55], [40, 60, 45], [150, 140, 95], [95, 105, 70]] as Array<[number, number, number]>) expect(growing(...c)).toBeGreaterThan(0.13);
    for (const c of [[200, 190, 172], [170, 165, 150], [100, 100, 105], [160, 130, 100], [125, 120, 110], [230, 228, 220]] as Array<[number, number, number]>) expect(growing(...c)).toBeLessThan(0.13);
  });
});

describe('what may stand near the pad', () => {
  const house = (west: number, south: number, east: number, north: number) => ({ west, south, east, north, rings: [[[west, south], [east, south], [east, north], [west, north]]] }) as unknown as Building;
  it('takes away a long building between the spectator and the pad, also when its corners are far off', () => {
    const spots: Pt[] = [[0, 0], [400, 0], [0, 100]], clear = keepClear({ land: spots[1]!, eye: spots[2]! });
    expect(mayStand(house(-80, 45, 60, 60), clear, spots)).toBe(false); // across the line of sight to the pad
    expect(mayStand(house(180, 20, 230, 80), clear, spots)).toBe(false); // and to where it lands
    expect(mayStand(house(-120, 40, -40, 60), clear, spots)).toBe(true); expect(mayStand(house(-60, -80, 60, -40), clear, spots)).toBe(true); // beside it, and behind the pad
  });
});
