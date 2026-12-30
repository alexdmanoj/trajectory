import { describe, expect, it } from 'vitest';
import { airliners, along, CLEAR, COLD, REACH, type Skies } from '../src/ui/player/airRoutes';

const skies: Skies = { cloudTop: 2200, pad: 0, apogee: 400, apogeeTime: 9, ice: 0.35, seed: 0.4 };
const cases: Skies[] = [skies, { ...skies, simple: true }, { ...skies, cloudTop: 6000, pad: 1650 }, { ...skies, apogee: 5200, apogeeTime: 30 }, { ...skies, apogee: 90000 }, ...[0, 0.13, 0.5, 0.77, 0.999].map((seed) => ({ ...skies, seed, ice: seed }))];

describe('airliners over a flight', () => {
  it('stay above the clouds and well clear of the pad, all the way along', () => {
    for (const s of cases) for (const a of airliners(s)) {
      expect(a.y).toBeGreaterThanOrEqual(s.cloudTop + 600); expect(a.sea).toBeCloseTo(a.y + s.pad, 6); expect(a.sea).toBeLessThan(13500);
      for (let t = 0; t < 900; t += 3) { const { s: m } = along(a, t); expect(Math.hypot(a.x + a.dx * m, a.z + a.dz * m)).toBeGreaterThan(CLEAR); }
    }
  });
  it('leave trails only where it is cold enough', () => {
    for (const s of cases) for (const a of airliners(s)) expect(a.trail > 0).toBe(a.sea > COLD);
    const long = (ice: number) => airliners({ ...skies, ice }).reduce((m, a) => m + a.trail, 0); expect(long(0.9)).toBeGreaterThan(long(0) * 1.5);
  });
  it('fly at the speed they say, and turn up again without jumping into view', () => {
    for (const a of airliners(skies)) {
      const p = along(a, 10).s, q = along(a, 11).s; expect((q - p + 2 * REACH) % (2 * REACH)).toBeCloseTo(a.speed, 3); expect(Math.hypot(a.dx, a.dz)).toBeCloseTo(1, 2);
      const end = (REACH - a.from) / a.speed; expect(along(a, end - 0.01).seen).toBeLessThan(0.01); expect(along(a, end + 0.01).seen).toBeLessThan(0.01);
    }
  });
  it('one of them passes level with a rocket that goes above the clouds', () => { const low = airliners({ ...skies, apogee: 5200, apogeeTime: 30 })[0]!; expect(low.y).toBeGreaterThan(5000); expect(low.y).toBeLessThan(5600); expect(Math.abs(along(low, 39).s)).toBeLessThan(1500); });
});
