import { describe, expect, it } from 'vitest';
import { canRise, mendHeights } from '../src/engine/spikes';

const W = 80;
const land = (f: (x: number, y: number) => number) => Float32Array.from({ length: W * W }, (_, i) => f(i % W, Math.floor(i / W)));
const hills = (x: number, y: number) => 900 + 160 * Math.sin(x / 7) + 120 * Math.cos(y / 9) + 40 * Math.sin((x + y) / 3);
const far = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i]!)), 0);

describe('broken heights', () => {
  it('takes away needles and pits, alone or a few dots together, also at the edge', () => {
    const good = land(hills), h = good.slice(), put = (x: number, y: number, v: number) => { h[y * W + x] = v; };
    put(20, 20, 4862); put(50, 12, -4303); put(0, 40, 6000); put(79, 79, -2800); put(33, 60, Number.NaN);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) put(60 + i, 50 + j, 3900 - 300 * j); // a block
    put(20, 21, 1700); put(21, 20, 420); // the ringing next to a needle
    expect(mendHeights(h, W, W, 30)).toBeGreaterThan(25);
    expect(far(h, good)).toBeLessThan(170);
  });
  it('leaves real ground alone: cliffs, canyons, table mountains and sharp summits', () => {
    const shapes = [
      hills,
      (x: number) => (x < 40 ? 300 : 1400), // a wall 1100 m high
      (x: number, y: number) => (Math.abs(x - 40 - 6 * Math.sin(y / 8)) < 2 ? 700 : 2100), // a gorge
      (x: number, y: number) => (Math.hypot(x - 40, y - 40) < 14 ? 1080 : 100), // a table mountain
      (x: number, y: number) => 1500 + Math.max(0, 1600 - 41 * Math.hypot(x - 40, y - 40)), // a horn, 54 degrees steep all round
      (x: number, y: number) => 1000 + Math.max(0, 260 - 40 * Math.abs(x - 40)) * (y % 9 < 5 ? 1 : 0.6), // a toothed ridge
    ];
    for (const f of shapes) { const h = land(f), was = h.slice(); expect(mendHeights(h, W, W, 30)).toBe(0); expect(far(h, was)).toBe(0); }
  });
  it('allows less steepness over long distances than over short ones', () => { expect(canRise(60)).toBeCloseTo(120); expect(canRise(2000) / 2000).toBeLessThan(canRise(100) / 100); });
});
