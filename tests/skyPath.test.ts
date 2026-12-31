import { describe, expect, it } from 'vitest';
import { analyze, stabilityVerdict } from '../src/engine/analysis';
import { motorMounts } from '../src/engine/model';
import { applyMotor, findMotor } from '../src/engine/motors';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { storyFlight } from '../src/ui/home/flightPlan';
import { climbsPast, LAST, piece, skyFlight, skyPoints, skyView, TALLEST, WIDEST } from '../src/ui/home/skyPath';

const rocket = (fins: number, motor: string) => {
  const r = buildStarter(STARTERS[1]!);
  for (const p of r.stages[0]!.components) if (p.type === 'tube') for (const c of p.children) if (c.type === 'fins') c.span *= fins / 100;
  applyMotor(motorMounts(r)[0]!.mount, findMotor('Estes', motor)!);
  return r;
};
const fly = (fins: number, motor: string) => { const r = rocket(fins, motor), m = analyze(r).margin; return skyFlight(r, m, stabilityVerdict(m).level); };

describe('the flight on the first screen of the home page', () => {
  it('is the same flight the scrolling story tells', () => {
    const r = rocket(100, 'C5'), f = fly(100, 'C5'), story = storyFlight(r);
    expect(f.apogee).toBeCloseTo(story.apogee, 6);
    expect(Math.max(...f.z)).toBeGreaterThan(story.apogee * 0.995);
    expect(f.x[0]).toBeCloseTo(0, 1); expect(f.z[LAST]).toBeLessThan(3);
    expect(f.burnout).toBeGreaterThan(5); expect(f.burnout).toBeLessThan(f.top); expect(f.top).toBeLessThan(f.open);
  });
  it('gives a rocket that would tumble no height, and a path that ends on the ground', () => {
    const f = fly(20, 'C6');
    expect(f.tumbles).toBe(true); expect(f.apogee).toBeNull(); expect(f.range).toBeNull(); expect(climbsPast(f, 10)).toBeNull();
    expect(f.z[0]).toBe(0); expect(f.z[LAST]).toBe(0); expect(Math.min(...f.z)).toBeGreaterThanOrEqual(0);
  });
  it('keeps every flight the controls allow inside the sky, on a laptop and on a phone', () => {
    for (const motor of ['A8', 'B6', 'C5', 'C6']) for (const fins of [20, 55, 60, 100, 160]) {
      const f = fly(fins, motor);
      if (f.apogee !== null) { expect(f.apogee).toBeLessThanOrEqual(TALLEST); expect(f.range!).toBeLessThanOrEqual(WIDEST); }
      for (const [w, h, left] of [[1356, 527, 680], [390, 343, 26], [2550, 1010, 1240]] as const) {
        const p = skyPoints(f, skyView(w, h, left, left < 100));
        expect(p.x).toHaveLength(LAST + 1);
        expect(Math.min(...p.x)).toBeGreaterThanOrEqual(left - 18); expect(Math.max(...p.x)).toBeLessThanOrEqual(w);
        expect(Math.min(...p.y)).toBeGreaterThan(20); expect(Math.max(...p.y)).toBeLessThanOrEqual(h);
        for (const a of p.a) expect(Number.isFinite(a)).toBe(true);
      }
    }
  });
  it('has room for the biggest motor at every fin size on the slider', () => {
    for (let fins = 20; fins <= 160; fins += 5) { const f = fly(fins, 'C6'); if (f.apogee !== null) { expect(f.apogee).toBeLessThanOrEqual(TALLEST); expect(f.range!).toBeLessThanOrEqual(WIDEST); } }
  });
  it('draws part of a path up to a point between two steps', () => {
    const p = { x: [0, 10, 20], y: [0, 0, 10] };
    expect(piece(p, 0, 1.5)).toBe('0.0,0.0 10.0,0.0 15.0,5.0');
    expect(piece(p, 0, 2)).toBe('0.0,0.0 10.0,0.0 20.0,10.0');
  });
});
