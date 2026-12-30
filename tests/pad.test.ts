import { describe, expect, it } from 'vitest';
import { simulateFlight } from '../src/engine/flight';
import { padPlan, rodWay, type PadMount } from '../src/engine/pad';
import { fromPad, sampleTrack, startsToward } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';

const fly = (id: string, launchAngle: number, launchDirection = 0) => simulateFlight(buildStarter(STARTERS.find((s) => s.id === id)!), { railLength: 1.5, siteAltitude: 0, windSpeed: 0, windExponent: 1 / 7, launchAngle, launchDirection, track: true });
/** Where the tail is drawn. */
const tail = (f: ReturnType<typeof fly>, t: number) => { const s = sampleTrack(f.track!, t), c = Math.cos(s.lean); return [s.x - Math.sin(s.th) * c * s.cgTail, s.z - Math.cos(s.th) * c * s.cgTail, s.y - Math.sin(s.lean) * s.cgTail] as const; };

describe('a rocket on its launch pad', () => {
  for (const id of ['classic', 'l1']) for (const [tilt, aim] of [[0, 0], [5, 0], [30, 90], [47, 297], [60, 180], [85, 40]] as const) it(`${id} stands on the pad and climbs along the rod at ${tilt}° toward ${aim}°`, () => {
    const raw = fly(id, tilt, aim), f = fromPad(raw, 0.3), way = rodWay((tilt * Math.PI) / 180, (aim * Math.PI) / 180), leaves = raw.events.find((e) => e.label === 'Leaves rail')!.t;
    startsToward(raw.track!).forEach((v, i) => expect(v).toBeCloseTo(way[i]!, 5));
    const [x, z, y] = tail(f, 0); expect(Math.hypot(x, z - 0.3, y)).toBeLessThan(1e-6);
    let far = 0;
    for (let t = 0; t < leaves - 0.021; t += 0.01) {
      const p = tail(f, t), d = p[0] * way[0] + (p[1] - 0.3) * way[1] + p[2] * way[2], off = Math.hypot(p[0] - d * way[0], p[1] - 0.3 - d * way[1], p[2] - d * way[2]);
      expect(off).toBeLessThan(0.004); expect(d).toBeGreaterThanOrEqual(far - 0.003); far = Math.max(far, d); // never beside the rod, never back
    }
    expect(far).toBeGreaterThan(0.5);
    const a = raw.track!, b = f.track!, n = a.t.length - 1; // it comes down where it was simulated to
    expect(b.x[n]).toBeCloseTo(a.x[n]!, 6); expect(b.y[n]).toBeCloseTo(a.y[n]!, 6); expect(b.z[n]).toBeCloseTo(a.z[n]!, 6);
  });

  it('has room for the flame, the plate and the fins at any length and size', () => {
    const lug: PadMount = { kind: 'lug', angle: 0, radius: 0.016, inner: 0.004, outer: 0.005, reach: 0, up: 0.05 }, rail: PadMount = { kind: 'rail', angle: 0, radius: 0.05, inner: 0.006, outer: 0.011, reach: 0.012, up: 0.1 };
    for (const mount of [lug, rail]) for (const railLength of [0.3, 1, 1.8, 3.6]) for (const bodyR of [0.009, 0.0125, 0.03, 0.08]) {
      const p = padPlan({ railLength, bodyR, drop: 0.01, mount });
      expect(p.gap).toBeGreaterThan(0.05); expect(p.lift - p.gap - p.hinge).toBeGreaterThan(0.08); expect(p.foot).toBeGreaterThan(p.plate * 1.9); expect(p.guide.up).toBeCloseTo(Math.max(railLength, 0.2));
    }
    expect(padPlan({ railLength: 1, bodyR: 0.0125, drop: 0, mount: lug }).guide.off).toBeCloseTo(0.016); // right through the lug
  });
});
