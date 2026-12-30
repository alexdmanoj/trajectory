import { describe, expect, it } from 'vitest';
import { NAIP, sharperFor, tilesFor } from '../src/engine/geo';
import { findTrees, inside, mostlyDry, readTile, seeded, signedArea, terrarium, toSegment } from '../src/engine/land';
import { thinning, woods, woodsFrom } from '../src/ui/player/Land';

/** Writes a tiny map tile by hand: one layer with one building with a hole, 12.5 m tall. */
function tile(): Uint8Array {
  const v = (n: number): number[] => (n > 127 ? [(n % 128) | 128, ...v(Math.floor(n / 128))] : [n]);
  const len = (field: number, body: number[]) => [...v(field * 8 + 2), ...v(body.length), ...body], s = (t: string) => [...new TextEncoder().encode(t)];
  const zig = (n: number) => (n < 0 ? -n * 2 - 1 : n * 2), geo: number[] = []; let x = 0, y = 0;
  const ring = (pts: number[][]) => { pts.forEach(([a, b], i) => { if (i === 0) geo.push(9); if (i === 1) geo.push((pts.length - 1) * 8 + 2); geo.push(zig(a! - x), zig(b! - y)); x = a!; y = b!; }); geo.push(15); };
  ring([[0, 0], [2048, 0], [2048, 2048], [0, 2048]]); ring([[512, 512], [512, 1024], [1024, 1024], [1024, 512]]);
  const height = [...new Uint8Array(new Float64Array([12.5]).buffer)];
  const feature = [...len(2, [0, 0]), 3 * 8, 3, ...len(4, geo.flatMap(v))];
  const layer = [...len(1, s('building')), ...len(2, feature), ...len(3, s('render_height')), ...len(4, [3 * 8 + 1, ...height]), 5 * 8, ...v(4096), 15 * 8, 2];
  return Uint8Array.from([...len(3, layer), ...len(3, [...len(1, s('roads')), 5 * 8, ...v(4096)])]);
}

describe('the land round a launch site', () => {
  it('reads building outlines, holes and heights from a map tile', () => {
    const [b, ...rest] = readTile(tile(), ['building']);
    expect(rest).toEqual([]);
    expect(b!.props.render_height).toBe(12.5);
    expect(b!.polygons).toHaveLength(1); expect(b!.polygons[0]).toHaveLength(2);
    expect(b!.polygons[0]![0]).toEqual([[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]]);
    expect(signedArea(b!.polygons[0]![0]!)).toBeCloseTo(0.25);
    expect(inside([0.05, 0.05], b!.polygons[0]!)).toBe(true); expect(inside([0.2, 0.2], b!.polygons[0]!)).toBe(false);
    expect(readTile(tile(), ['water'])).toEqual([]);
  });
  it('leaves flood basins and dry lakes dry, and lakes and rivers wet', () => {
    // as OpenFreeMap marks Barker Reservoir (George Bush Park) and Lake Houston
    expect(mostlyDry({ props: { class: 'pond', intermittent: 1 } })).toBe(true); expect(mostlyDry({ props: { class: 'lake', intermittent: true } })).toBe(true);
    expect(mostlyDry({ props: { class: 'lake', intermittent: 0 } })).toBe(false); expect(mostlyDry({ props: { class: 'river' } })).toBe(false);
  });
  it('reads heights, and keeps the ground flat along the flight', () => {
    expect(terrarium(128, 0, 0)).toBe(0); expect(terrarium(133, 160, 128)).toBeCloseTo(1440.5);
    expect(toSegment([50, 30], [0, 0], [100, 0])).toBe(30); expect(toSegment([-3, 4], [0, 0], [100, 0])).toBe(5);
  });
  it('finds trees in dark uneven green, and none in lawns, water or sand', () => {
    const paint = (f: (i: number) => [number, number, number]) => { const p = new Uint8ClampedArray(64 * 64 * 4); for (let i = 0; i < 64 * 64; i++) p.set([...f(i), 255], i * 4); return p; };
    const uneven = (i: number) => ((i * 7919) % 41) - 20;
    expect(findTrees(paint((i) => [50 + uneven(i), 72 + uneven(i), 44 + uneven(i)]), 64, 4, 1).length).toBeGreaterThan(150);
    expect(findTrees(paint(() => [60, 85, 50]), 64, 4, 1)).toEqual([]);
    expect(findTrees(paint((i) => [100 + uneven(i), 150 + uneven(i), 80 + uneven(i)]), 64, 4, 1)).toEqual([]);
    expect(findTrees(paint((i) => [40 + uneven(i), 55 + uneven(i), 75 + uneven(i)]), 64, 4, 1)).toEqual([]);
    expect(findTrees(paint((i) => [180 + uneven(i), 165 + uneven(i), 140 + uneven(i)]), 64, 4, 1)).toEqual([]);
  });
  it('asks for the sharp photographs only where they exist', () => {
    expect(sharperFor({ lat: 35, lon: -98 })).toBe(NAIP); expect(sharperFor({ lat: 61, lon: -150 })).toBeNull(); expect(sharperFor({ lat: 51.5, lon: -0.1 })).toBeNull();
    expect(NAIP.url({ z: 1, x: 0, y: 0 })).toContain('bbox=-20037508.343,0.000,0.000,20037508.343&');
    expect(tilesFor({ lat: 35, lon: -98 }, { east: 300, north: 200 }, { maxZoom: 17, near: 0.85, limit: 190 }).length).toBeLessThanOrEqual(190);
  });
});

describe('where trees are planted', () => {
  const site = { lat: 35, lon: -97 };
  it('makes a round wood at both ends of a long flight, not a strip along it', () => {
    const land = { east: -6500, north: 300 }, end: [number, number] = [land.east, land.north];
    expect(woodsFrom([-3200, 0], end)).toBeGreaterThan(3000); expect(woodsFrom([-6400, 300], end)).toBe(100);
    const t = woods(site, land), at = (e: number, n: number) => t.filter((q) => e > q.west && e < q.east && n > q.south && n < q.north).length;
    for (const [e, n] of [[1, 1], [900, 50], [20, -900], [-6501, 301], [-6500, 1300], [-7400, 300]] as const) expect(at(e, n)).toBe(1);
  });
  it('thins a wood out towards its edge', () => {
    const r = seeded(1), all = Array.from({ length: 40000 }, () => ({ d: 2000 * Math.sqrt(r()) })), kept = thinning(all).slice(0, 5000);
    const share = (a: number, b: number) => kept.filter((t) => t.d >= a && t.d < b).length / all.filter((t) => t.d >= a && t.d < b).length;
    expect(share(0, 100)).toBeGreaterThan(0.95); expect(share(500, 600)).toBeLessThan(0.9); expect(share(500, 600)).toBeGreaterThan(share(800, 900)); expect(share(800, 900)).toBeGreaterThan(share(1100, 1200));
  });
});
