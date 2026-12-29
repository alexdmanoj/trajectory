import { describe, expect, it } from 'vitest';
import { boostersExample, cansatExample, twoStageExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight, type FlightOptions } from '../src/engine/flight';
import { parseOrk } from '../src/engine/io/ork';
import { exportOrk } from '../src/engine/io/orkExport';
import { defaultRocket } from '../src/engine/model';
import { runMonteCarlo, DEFAULT_MC } from '../src/engine/montecarlo';
import { sampleTrack } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import type { SimResult } from '../src/engine/sim';

const fly = (o: Partial<FlightOptions>, r = defaultRocket()) => simulateFlight(r, { ...DEFAULT_FLIGHT, track: true, ...o });
const end = (f: SimResult) => ({ x: f.range[f.range.length - 1]!, y: f.lateral[f.lateral.length - 1]! });
const top = (f: SimResult) => sampleTrack(f.track!, f.apogeeTime);

describe('Which way the launch rod leans', () => {
  it('straight into the wind is exactly the flight it always was, and 180° is the opposite lean', () => {
    const o = { windSpeed: 4, launchAngle: 6 };
    expect(end(fly({ ...o, launchDirection: 0 }))).toEqual(end(fly(o)));
    expect(end(fly({ ...o, launchDirection: 360 })).x).toBeCloseTo(end(fly(o)).x, 6);
    expect(end(fly({ ...o, launchDirection: 180 })).x).toBeCloseTo(end(fly({ ...o, launchAngle: -6 })).x, 6);
  });

  it('a hair off that line gives nearly the same flight: the two ways of working it out agree', () => {
    for (const wind of [0, 3, 7]) for (const [d, near] of [[0, 0.01], [180, 179.99]] as const) {
      const a = fly({ windSpeed: wind, launchAngle: 8, launchDirection: d }), b = fly({ windSpeed: wind, launchAngle: 8, launchDirection: near });
      expect(b.apogee / a.apogee).toBeCloseTo(1, 3);
      expect(b.maxVelocity / a.maxVelocity).toBeCloseTo(1, 4);
      expect(b.railExitSpeed).toBeCloseTo(a.railExitSpeed, 6);
      expect(Math.abs(end(b).x - end(a).x)).toBeLessThan(1);
      expect(Math.abs(end(b).y)).toBeLessThan(1);
      expect(b.maxAoA).toBeCloseTo(a.maxAoA, 1);
      expect(b.landingSpeed).toBeCloseTo(a.landingSpeed, 3);
    }
  });

  it('in still air the flight is the same whichever way it leans, only turned', () => {
    const want = fly({ launchAngle: 10 }), far = Math.abs(end(want).x);
    for (const d of [30, 90, 135, 200, 270, 315]) {
      const f = fly({ launchAngle: 10, launchDirection: d }), e = end(f), a = (d * Math.PI) / 180;
      expect(f.apogee).toBeCloseTo(want.apogee, 1);
      expect(Math.abs(Math.hypot(e.x, e.y) - far)).toBeLessThan(0.5);
      expect(e.x).toBeCloseTo(-far * Math.cos(a), 0); // clockwise from into the wind, seen from above
      expect(e.y).toBeCloseTo(-far * Math.sin(a), 0);
    }
  });

  it('left and right mirror each other in a steady wind', () => {
    for (const d of [20, 90, 150]) {
      const r = fly({ windSpeed: 5, launchAngle: 8, launchDirection: d }), l = fly({ windSpeed: 5, launchAngle: 8, launchDirection: 360 - d });
      expect(r.apogee).toBeCloseTo(l.apogee, 6); expect(end(r).x).toBeCloseTo(end(l).x, 6); expect(end(r).y).toBeCloseTo(-end(l).y, 6);
    }
  });

  it('leaning across the wind moves the top of the climb sideways, and every starter rocket and example flies in every direction', () => {
    expect(top(fly({ windSpeed: 4, launchAngle: 8, launchDirection: 90 })).y).toBeLessThan(-5);
    expect(top(fly({ windSpeed: 4, launchAngle: 8, launchDirection: 270 })).y).toBeGreaterThan(5);
    for (const r of [...STARTERS.map((s) => buildStarter(s)), boostersExample(), twoStageExample(), cansatExample()]) for (const d of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const f = fly({ windSpeed: 3, launchAngle: 5, launchDirection: d }, r);
      expect(f.ok, `${r.name} ${d}`).toBe(true);
      expect(f.drift).toBeCloseTo(Math.hypot(end(f).x, end(f).y), 6);
      for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'th', 'lean'] as const) { expect(f.track![k].length).toBe(f.track!.t.length); expect(f.track![k].every(Number.isFinite)).toBe(true); }
      for (const p of f.staging!.drops) expect(p.path.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true);
    }
  });

  it('a steep lean past level flight stays smooth', () => {
    const f = fly({ launchAngle: 60, launchDirection: 90 }), tr = f.track!;
    expect(f.ok).toBe(true);
    for (let i = 1; i < tr.t.length; i++) expect(Math.hypot(tr.x[i]! - tr.x[i - 1]!, tr.y[i]! - tr.y[i - 1]!)).toBeLessThan(6);
  });

  it('landing zones follow the lean', () => {
    const calm = { ...DEFAULT_MC, runs: 20, windMean: 0, windSd: 0, windDirSd: 0, tiltMean: 10, tiltSd: 0, tiltAzSd: 0, windFromDeg: 0 }; // wind from the north, so 90° is east
    const east = runMonteCarlo(defaultRocket(), DEFAULT_FLIGHT, { ...calm, tiltDir: 90 }).runs[0]!, north = runMonteCarlo(defaultRocket(), DEFAULT_FLIGHT, { ...calm, tiltDir: 0 }).runs[0]!;
    expect(north.north).toBeGreaterThan(20); expect(Math.abs(north.east)).toBeLessThan(1);
    expect(east.east).toBeGreaterThan(20); expect(Math.abs(east.north)).toBeLessThan(1);
  });

  it('goes to OpenRocket and back', () => {
    for (const d of [0, 45, 180, 300]) expect(parseOrk(exportOrk(defaultRocket(), { launchAngle: 5, launchDirection: d, windSpeed: 3 })).sims[0]).toMatchObject({ launchAngle: 5, launchDirection: d });
  });
});
