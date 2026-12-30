import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { boostersExample } from '../src/engine/examples';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { crashOf, duration, phaseLabel, sampleTrack, timelineEvents } from '../src/engine/playback';
import { FLOAT_NOSE, floating, SPLASH_TIME, splashSize } from '../src/engine/splash';
import { inLake, WATER } from '../src/ui/player/Scenery';
import { canopyFall, comesDown, downwind, linesLie } from '../src/ui/player/afloat';
import { drawnWater } from '../src/ui/player/water';

const small = { mass: 0.09, long: 0.6, r: 0.0125 }; // a small rocket, about a third as heavy as water

describe('a rocket that comes down on water', () => {
  it('ends up lying still, with as much of it under water as its weight asks for', () => {
    for (const o of [{ ...small, speed: 5, nose: 1 }, { ...small, speed: 45, nose: -1 }, { mass: 6, long: 2, r: 0.049, speed: 7, nose: 0.98 }, { mass: 0.2, long: 0.5, r: 0.02, speed: 15, nose: 0.1 }]) {
      const f = floating(o), end = f.at(SPLASH_TIME), high = o.long * FLOAT_NOSE + 2 * o.r * Math.sqrt(1 - FLOAT_NOSE ** 2);
      expect(f.under).toBeCloseTo(o.mass / (1000 * Math.PI * o.r ** 2 * o.long * 0.9), 6);
      expect(end.lay).toBeCloseTo(1, 1);
      expect(Math.abs(end.y - high * (0.5 - f.under))).toBeLessThan(o.r * 0.6);
      expect(Math.abs(f.at(SPLASH_TIME - 0.4).y - end.y)).toBeLessThan(o.r * 0.4);
    }
  });

  it('starts where it touched the water, goes under, and comes up again; the faster the deeper', () => {
    const deep = [5, 20, 60].map((speed) => {
      const f = floating({ ...small, speed, nose: -1 }), ys = Array.from({ length: 480 }, (_, i) => f.at(i / 60).y);
      expect(ys[0]).toBeCloseTo(small.long / 2, 3);
      expect(ys[1]! - ys[0]!).toBeLessThan(0); // no jump
      expect(ys[ys.length - 1]!).toBeGreaterThan(-0.05);
      return Math.min(...ys);
    });
    expect(deep[1]!).toBeLessThan(deep[0]!); expect(deep[2]!).toBeLessThan(deep[1]!);
    expect(deep[2]!).toBeGreaterThan(-6 * small.long); // water stops it soon
  });

  it('stays afloat when it is heavier than water, and never gives a broken number', () => {
    for (const o of [{ mass: 9, long: 0.3, r: 0.01, speed: 200, nose: -1 }, { mass: 0, long: 0, r: 0, speed: 0, nose: 0 }]) { const f = floating(o); for (const t of [-1, 0, 0.3, 4, 99]) { expect(Number.isFinite(f.at(t).y)).toBe(true); expect(Number.isFinite(f.at(t).lay)).toBe(true); } }
  });

  it('makes a splash that grows with the fourth root of its energy', () => {
    expect(splashSize(0.1, 5)).toBeCloseTo(1.1 * (1.25 / 9806.65) ** 0.25, 6);
    expect(splashSize(1.6, 5) / splashSize(0.1, 5)).toBeCloseTo(2, 6);
    expect(splashSize(0.1, 20) / splashSize(0.1, 5)).toBeCloseTo(2, 6);
    expect(splashSize(0.1, 0)).toBe(0);
  });

  it('turns from how it hit to lying on the water, and stays at the surface where it came down', () => {
    const nose = new THREE.Vector3(0.1, 1, 0.05).normalize(), a = comesDown({ t: 12, at: new THREE.Vector3(200, 3, -40), nose, v: new THREE.Vector3(3, -5, 0), ...small, wind: { x: 3, z: 0 } });
    expect(a.pose(0).nose.distanceTo(nose)).toBeLessThan(1e-6);
    const p = a.pose(SPLASH_TIME);
    expect(Math.abs(p.nose.y)).toBeLessThan(0.3); expect(p.nose.length()).toBeCloseTo(1, 6);
    expect(Math.abs(p.middle.y - 3)).toBeLessThan(0.08); expect(Math.hypot(p.middle.x - 200, p.middle.z + 40)).toBeLessThan(1);
    expect(a.way.x).toBeCloseTo(1, 6);
    expect(canopyFall(0)).toBe(0); expect(canopyFall(9)).toBe(1);
    expect(downwind({ x: 0, z: -3 }).toArray()).toEqual([0, 0, -1]); expect(downwind({ x: 0, z: 0 }).length()).toBe(1); // it falls over with the wind, and also in a calm
    expect(linesLie(0, a.way, new THREE.Vector3()).y).toBeCloseTo(1, 6); expect(linesLie(9, a.way, new THREE.Vector3()).x).toBeGreaterThan(0.95);
  });
});

describe('the flight it belongs to', () => {
  const f = simulateFlight(boostersExample(), { ...DEFAULT_FLIGHT, track: true }), end = f.track!.t[f.track!.t.length - 1]!;
  it('goes on for a while on water, and only there', () => {
    expect(crashOf(f)).toBeNull();
    expect(duration(f)).toBe(end); expect(duration(f, true)).toBe(end + SPLASH_TIME);
  });
  it('says so', () => {
    expect(timelineEvents(f, true).map((e) => e.label)).toContain('Splashdown'); expect(timelineEvents(f, true).map((e) => e.label)).not.toContain('Landing');
    expect(timelineEvents(f).map((e) => e.label)).toContain('Landing');
    const s = sampleTrack(f.track!, end); expect(phaseLabel(s, true, false, true)).toBe('In the water'); expect(phaseLabel(s, true, true, true)).toBe('In the water'); expect(phaseLabel(s, true)).toBe('Landed');
  });
});

describe('where the water is', () => {
  it('is in the lakes of the field, and not at the pad', () => {
    for (const w of WATER) { expect(inLake(w.x, w.z)).toBe(true); expect(inLake(w.x + w.radius * 1.6, w.z)).toBe(false); expect(inLake(w.x, w.z - w.radius * 1.6)).toBe(false); }
    expect(inLake(0, 0)).toBe(false); expect(inLake(300, 40)).toBe(false);
  });
  it('is dry land until the ground says otherwise', () => {
    const before = drawnWater.turn;
    expect(drawnWater.some).toBe(false); expect(drawnWater.at(5, 5)).toBeNull();
    drawnWater.set((x) => (x > 0 ? 2 : null)); expect(drawnWater.some).toBe(true); expect(drawnWater.at(5, 5)).toBe(2); expect(drawnWater.at(-5, 5)).toBeNull();
    drawnWater.set(null); expect(drawnWater.some).toBe(false); expect(drawnWater.turn).toBe(before + 2);
  });
});
