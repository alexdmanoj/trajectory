import { describe, expect, it } from 'vitest';
import { DEFAULT_FLIGHT } from '../src/engine/flight';
import { chi2q, confidenceEllipse, DEFAULT_MC, ellipsePoints, makeRng, narMinimumSite, percentile, runMonteCarlo, summarize, type MCSettings } from '../src/engine/montecarlo';
import { defaultRocket } from '../src/engine/model';

describe('random numbers', () => {
  it('are reproducible from a seed and roughly standard normal', () => {
    const a = makeRng(5), b = makeRng(5);
    expect(Array.from({ length: 5 }, () => a.normal())).toEqual(Array.from({ length: 5 }, () => b.normal()));
    const r = makeRng(9);
    const xs = Array.from({ length: 20000 }, () => r.normal());
    const m = xs.reduce((s, v) => s + v, 0) / xs.length;
    const v = xs.reduce((s, q) => s + (q - m) ** 2, 0) / xs.length;
    expect(Math.abs(m)).toBeLessThan(0.03);
    expect(Math.abs(v - 1)).toBeLessThan(0.05);
  });
});

describe('confidence ellipses', () => {
  const rng = makeRng(3);
  // an elongated, rotated Gaussian cloud: sd 100 m along 30° and 30 m across, centred at (50, -20)
  const th = (30 * Math.PI) / 180;
  const pts = Array.from({ length: 6000 }, () => {
    const u = 100 * rng.normal(), w = 30 * rng.normal();
    return { east: 50 + u * Math.cos(th) - w * Math.sin(th), north: -20 + u * Math.sin(th) + w * Math.cos(th) };
  });
  it('recover the centre, axes and orientation', () => {
    const e = confidenceEllipse(pts, 0.5);
    expect(e.cx).toBeCloseTo(50, -1);
    expect(e.cy).toBeCloseTo(-20, -1);
    expect(e.a / Math.sqrt(chi2q(0.5))).toBeCloseTo(100, -1);
    expect(e.b / Math.sqrt(chi2q(0.5))).toBeCloseTo(30, -1);
    expect(Math.abs(e.angle - th)).toBeLessThan(0.05);
  });
  it('hold about 50%, 90% and 99% of the points', () => {
    for (const p of [0.5, 0.9, 0.99]) {
      const e = confidenceEllipse(pts, p);
      const ca = Math.cos(e.angle), sa = Math.sin(e.angle);
      const inside = pts.filter((q) => {
        const dx = q.east - e.cx, dy = q.north - e.cy;
        const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
        return (u / e.a) ** 2 + (v / e.b) ** 2 <= 1;
      }).length / pts.length;
      expect(Math.abs(inside - p)).toBeLessThan(0.02);
    }
  });
  it('draw a closed outline', () => {
    const o = ellipsePoints(confidenceEllipse(pts, 0.9), 36);
    expect(o.length).toBe(37);
    expect(o[0]![0]).toBeCloseTo(o[36]![0], 6);
  });
  it('percentile and NAR site table', () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5], 1)).toBe(5);
    expect(narMinimumSite(8.8)).toBe(60); // a C6-class motor
    expect(narMinimumSite(1000)).toBeNull();
  });
});

describe('Monte Carlo flights', () => {
  const rocket = defaultRocket();
  const base = { ...DEFAULT_FLIGHT };
  const calm: MCSettings = { ...DEFAULT_MC, runs: 40, windSd: 0, windDirSd: 0, tiltSd: 0, tiltAzSd: 0, thrustSd: 0, delaySd: 0, chuteCdSd: 0, windMean: 5, tiltMean: 0 };

  it('with no randomness every flight lands in the same place, downwind of the wind direction', () => {
    const fromWest = runMonteCarlo(rocket, base, { ...calm, windFromDeg: 270 });
    const east = fromWest.runs.map((r) => r.east), north = fromWest.runs.map((r) => r.north);
    expect(Math.max(...east) - Math.min(...east)).toBeLessThan(1e-6);
    expect(east[0]!).toBeGreaterThan(20); // wind from the west carries it east
    expect(Math.abs(north[0]!)).toBeLessThan(1);
    const fromNorth = runMonteCarlo(rocket, base, { ...calm, windFromDeg: 0 });
    expect(fromNorth.runs[0]!.north).toBeLessThan(-20); // wind from the north carries it south
    expect(Math.abs(fromNorth.runs[0]!.east)).toBeLessThan(1);
  });

  it('is reproducible and spreads out when the inputs vary', () => {
    const s: MCSettings = { ...DEFAULT_MC, runs: 60, seed: 4 };
    const a = runMonteCarlo(rocket, base, s), b = runMonteCarlo(rocket, base, s);
    expect(a.runs.map((r) => r.east)).toEqual(b.runs.map((r) => r.east));
    const spread = (res: typeof a) => summarize(res, 8.8).distance.p90;
    const calmSpread = spread(runMonteCarlo(rocket, base, { ...calm, runs: 60 }));
    expect(spread(a)).toBeGreaterThan(calmSpread);
    expect(a.failed).toBe(0);
  });

  it('more wind variation gives a bigger landing zone; summary is consistent', () => {
    const lo = summarize(runMonteCarlo(rocket, base, { ...DEFAULT_MC, runs: 120, windSd: 0.5, windDirSd: 5 }), 8.8);
    const hi = summarize(runMonteCarlo(rocket, base, { ...DEFAULT_MC, runs: 120, windSd: 3, windDirSd: 30 }), 8.8);
    const area = (s: typeof lo) => s.ellipses.p90.a * s.ellipses.p90.b;
    expect(area(hi)).toBeGreaterThan(area(lo));
    expect(hi.distance.p50).toBeLessThanOrEqual(hi.distance.p90);
    expect(hi.distance.p90).toBeLessThanOrEqual(hi.distance.p99);
    expect(hi.ellipses.p99.a).toBeGreaterThan(hi.ellipses.p50.a);
    expect(hi.fieldRadius).toBeGreaterThanOrEqual(60);
    expect(hi.apogee.sd).toBeGreaterThan(0);
  });

  it('a rocket with no motor selected produces no runs instead of crashing', () => {
    const r = structuredClone(rocket);
    for (const c of r.stages.flatMap((s) => s.components.flatMap((p) => p.children))) if (c.type === 'motor') c.motorId = undefined;
    const res = runMonteCarlo(r, base, { ...DEFAULT_MC, runs: 5 });
    expect(res.runs.length).toBe(0);
    expect(res.failed).toBe(5);
  });
});
