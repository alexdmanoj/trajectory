import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import type { Rocket } from '../src/engine/model';
import { makeRoll } from '../src/engine/roll';
import { buildStarter, STARTERS } from '../src/engine/starters';

const canted = (id: string, deg: number): Rocket => { const r = buildStarter(STARTERS.find((s) => s.id === id)!); for (const p of r.stages[0]!.components) for (const c of p.children) if (c.type === 'fins') c.cant = deg; return r; };
const opt = { ...DEFAULT_FLIGHT, idealStability: true, track: true };

describe('spin about the long axis', () => {
  it('spins as fast as OpenRocket 24.12 says (its figures, frozen)', () => {
    for (const [id, deg, want] of [['mini', 3, 122.3], ['classic', 3, 78.4], ['big', 3, 47.5], ['mid', 1, 25.2], ['l1', 10, 192.9]] as const) {
      const f = simulateFlight(canted(id, deg), opt);
      expect(Math.abs(f.maxSpin! / want - 1), id).toBeLessThan(0.05);
    }
  });
  it('straight fins give no spin, and fins leaning the other way spin it the other way', () => {
    const none = simulateFlight(canted('classic', 0), opt), one = simulateFlight(canted('classic', 2), opt), other = simulateFlight(canted('classic', -2), opt);
    expect(none.maxSpin).toBeUndefined(); expect(none.track!.roll).toBeUndefined();
    const i = one.track!.t.findIndex((t) => t > 3);
    expect(one.track!.spin![i]!).toBeGreaterThan(5); expect(other.track!.spin![i]!).toBeCloseTo(-one.track!.spin![i]!, 6);
    expect(one.track!.roll!.length).toBe(one.track!.t.length);
  });
  it('does not turn on the rail', () => { const f = simulateFlight(canted('classic', 5), opt); f.track!.phase.forEach((p, i) => { if (p === 0) expect(f.track!.spin![i]).toBe(0); }); });
  it('flying all six ways gives the same flight as the plane does when nothing pushes the rocket out of it', () => {
    const plain = simulateFlight(canted('classic', 0), { ...opt, windSpeed: 5 }), barely = simulateFlight(canted('classic', 1e-9), { ...opt, windSpeed: 5 });
    expect(barely.track!.spin).toBeDefined();
    expect(barely.apogee).toBeCloseTo(plain.apogee, 2); expect(barely.landingEast).toBeCloseTo(plain.landingEast, 1);
  });
  it('a thin tube and a solid rod have the moments of inertia the textbook gives', () => {
    const tube = (filled: boolean): Rocket => ({ id: 'r', name: 'r', stages: [{ id: 's', name: 's', components: [{ id: 't', type: 'tube', name: 't', length: 1, outerDiameter: 0.1, thickness: 0.0001, material: 'cardboard', filled, children: [] }] }] });
    const thin = tube(false), rod = tube(true), a = analyze(thin), b = analyze(rod);
    expect(makeRoll(thin, a).dry / (a.mass * 0.05 ** 2)).toBeCloseTo(1, 2); expect(makeRoll(rod, b).dry / (b.mass * 0.05 ** 2)).toBeCloseTo(0.5, 6);
  });
  it('stays finite for a tiny rocket at a silly angle, also with the coarse steps', () => {
    for (const deg of [20, 45, -45]) for (const fast of [true, false]) { const f = simulateFlight(canted('mini', deg), { ...DEFAULT_FLIGHT, fast, windSpeed: 8 }); expect(f.ok).toBe(true); expect(f.maxSpin!).toBeGreaterThan(100); expect(f.maxSpin!).toBeLessThan(900); expect(f.apogee).toBeGreaterThan(200); expect(f.apogee).toBeLessThan(400); }
  });
});
