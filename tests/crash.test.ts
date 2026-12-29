import { describe, expect, it } from 'vitest';
import { DEFAULT_FLIGHT, MAX_TILT, simulateFlight } from '../src/engine/flight';
import type { Rocket } from '../src/engine/model';
import { CRASH_TIME, crashOf, duration, timelineEvents, topples } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { makeTerrain } from '../src/engine/terrain';

const starter = (id: string) => buildStarter(STARTERS.find((s) => s.id === id)!);
const bare = (r: Rocket): Rocket => { const c = structuredClone(r); for (const s of c.stages) for (const p of s.components) p.children = p.children.filter((k) => k.type !== 'parachute'); return c; };
const fly = (r: Rocket, tiltDeg = 0, more: Partial<typeof DEFAULT_FLIGHT> = {}) => simulateFlight(r, { ...DEFAULT_FLIGHT, track: true, launchAngle: tiltDeg, ...more });

describe('a fall without a parachute', () => {
  it('ends in a crash for every starter, and not when the parachute is there', () => {
    for (const s of STARTERS) {
      const fall = fly(bare(buildStarter(s))), safe = fly(buildStarter(s)), c = crashOf(fall);
      expect(c, s.id).not.toBeNull();
      expect(c!.speed).toBeGreaterThan(9); expect(c!.vz).toBeLessThan(0);
      expect(c!.t).toBe(fall.track!.t[fall.track!.t.length - 1]);
      expect(duration(fall)).toBeCloseTo(c!.t + CRASH_TIME, 6);
      expect(timelineEvents(fall).some((e) => e.label === 'Crash')).toBe(true);
      expect(topples(fall)).toBe(false);
      expect(crashOf(safe), s.id).toBeNull();
      expect(timelineEvents(safe).some((e) => e.label === 'Crash')).toBe(false);
    }
  });
  it('never says the parachute was open when there was none', () => {
    const tr = fly(bare(starter('classic'))).track!;
    expect(tr.chute[tr.chute.length - 1]).toBe(0);
  });
  it('needs a real fall: a slow or tiny hop is not a crash', () => {
    const r = fly(bare(starter('classic')));
    expect(crashOf({ ...r, landingSpeed: 8 })).toBeNull();
    expect(crashOf({ ...r, apogee: 5, landingSpeed: 12 })).toBeNull();
    expect(crashOf({ ...r, deployed: true, landingSpeed: 12 })).toBeNull();
    expect(crashOf({ ...r, deployed: true, landingSpeed: 40 })).not.toBeNull();
  });
});

describe('launch tilt', () => {
  it('flies at any tilt up to the limit', () => {
    for (const s of STARTERS) for (const tilt of [0, 7, 22.5, 45, 60, MAX_TILT]) {
      const r = fly(buildStarter(s), tilt), tr = r.track!;
      expect(r.ok, `${s.id} ${tilt}`).toBe(true);
      expect(Math.min(...tr.z)).toBeGreaterThan(-0.05); // never through the ground or back below the pad
      expect(tr.z[tr.z.length - 1]).toBeLessThan(0.05);
    }
  });
  it('goes lower the more it is tilted, with no jumps', () => {
    for (const s of STARTERS) {
      const tilts = [0, 5, 10, 15, 20, 25, 30, 35, 40, 50, 60, 70], up = (t: number) => Math.cos((t * Math.PI) / 180) ** 2, h = tilts.map((t) => fly(buildStarter(s), t, { windSpeed: 0 }).apogee);
      for (let i = 1; i < h.length; i++) { expect(h[i]!, `${s.id} ${i}`).toBeLessThan(h[i - 1]! * 1.002); expect(h[i]!, `${s.id} ${i}`).toBeGreaterThan(h[i - 1]! * (up(tilts[i]!) / up(tilts[i - 1]!)) * 0.85); /* without air the height goes with the cosine squared */ }
    }
  });
  it('ends even when almost level on a very short rail', () => {
    const r = fly(starter('l1'), 89, { railLength: 0.2 });
    expect(r.track!.t.length).toBeLessThan(20000);
  });
});

describe('the drawn field', () => {
  const lakes = [{ x: 900, z: 300, radius: 150 }], t = makeTerrain(600, lakes, false), w = t.around + 1;
  it('is level where the rocket flies and at the lakes, and rises to mountains', () => {
    for (let a = 0; a < 6.28; a += 0.3) for (const d of [0, 100, 400, 599]) expect(t.at(Math.cos(a) * d, Math.sin(a) * d)).toBe(0);
    expect(Math.abs(t.at(900, 300))).toBeLessThan(0.5);
    expect(Math.max(...t.heights)).toBeGreaterThan(700);
    expect(t.heights.every(Number.isFinite)).toBe(true);
  });
  it('gives the height of its own corners', () => {
    for (const i of [30, 50, 70]) for (const j of [0, 17, 90]) { const a = (j / t.around) * Math.PI * 2, r = t.rings[i]!; expect(t.at(Math.cos(a) * r, Math.sin(a) * r)).toBeCloseTo(t.heights[i * w + j]!, 0); }
  });
});
