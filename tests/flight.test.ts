import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analysis';
import { DEFAULT_FLIGHT, simulateFlight } from '../src/engine/flight';
import { defaultRocket, type Parachute } from '../src/engine/model';
import { isa, simulateVertical } from '../src/engine/sim';
import { buildStarter, STARTERS } from '../src/engine/starters';

const chuteOf = (r: ReturnType<typeof defaultRocket>) => r.stages[0]!.components[1]!.children.find((c): c is Parachute => c.type === 'parachute')!;
const fly = (r = defaultRocket(), o: Partial<typeof DEFAULT_FLIGHT> = {}) => simulateFlight(r, { ...DEFAULT_FLIGHT, ...o });

describe('3-DOF flight vs 1-DOF reference (no wind, vertical)', () => {
  it('apogee within 4% of the vertical-only model', () => {
    for (const s of STARTERS) {
      const r = buildStarter(s);
      const full = fly(r), ref = simulateVertical(r);
      console.log(s.id, 'full', full.apogee.toFixed(0), 'vertical', ref.apogee.toFixed(0), 'drift', full.drift.toFixed(1), 'land v', full.landingSpeed.toFixed(1), 't', full.flightTime.toFixed(0));
      expect(Math.abs(full.apogee - ref.apogee) / ref.apogee).toBeLessThan(0.04);
      expect(Math.abs(full.railExitSpeed - ref.railExitSpeed) / ref.railExitSpeed).toBeLessThan(0.08);
    }
  });
  it('no wind, no tilt: lands almost where it launched', () => {
    expect(fly().drift).toBeLessThan(5);
  });
});

describe('wind', () => {
  it('drift grows with wind speed and tracks wind × descent time', () => {
    const r = defaultRocket();
    const calm = fly(r), breeze = fly(r, { windSpeed: 3 }), windy = fly(r, { windSpeed: 8 });
    expect(breeze.drift).toBeGreaterThan(calm.drift + 5);
    expect(windy.drift).toBeGreaterThan(breeze.drift);
    // rough physical bound: cannot drift farther than the wind speed (≈ higher aloft) × flight time
    expect(windy.drift).toBeLessThan(8 * 2 * windy.flightTime);
    expect(windy.drift).toBeGreaterThan(8 * 0.4 * (windy.flightTime - windy.apogeeTime));
  });
  it('rocket weathercocks into the wind and loses some altitude', () => {
    const r = defaultRocket();
    expect(fly(r, { windSpeed: 8 }).apogee).toBeLessThan(fly(r).apogee);
    expect(fly(r, { windSpeed: 8 }).maxAoA).toBeGreaterThan(fly(r).maxAoA);
  });
  it('tilting into the wind shortens the climb', () => {
    const r = defaultRocket();
    expect(fly(r, { launchAngle: 10 }).apogee).toBeLessThan(fly(r).apogee);
  });
});

describe('descent', () => {
  it('landing speed matches the parachute terminal velocity', () => {
    const r = defaultRocket();
    const c = chuteOf(r);
    const a = analyze(r);
    const res = fly(r);
    const m = a.mass - 0.0125; // propellant burned
    const vt = Math.sqrt((2 * m * 9.80665) / (isa(0).rho * c.cd * Math.PI * (c.diameter / 2) ** 2));
    expect(res.deployed).toBe(true);
    expect(Math.abs(res.landingSpeed - vt) / vt).toBeLessThan(0.15);
    expect(res.landingSpeed).toBeLessThan(7);
  });
  it('without a parachute it lands much faster', () => {
    const r = defaultRocket();
    r.stages[0]!.components[1]!.children = r.stages[0]!.components[1]!.children.filter((c) => c.type !== 'parachute');
    const res = fly(r);
    expect(res.deployed).toBe(false);
    expect(res.landingSpeed).toBeGreaterThan(10);
  });
  it('delayed deployment lets it fall first, and altitude deployment waits for the altitude', () => {
    const base = fly();
    const r = defaultRocket();
    chuteOf(r).deploy = { event: 'delay', value: 3 };
    const delayed = fly(r);
    expect(delayed.events.find((e) => e.label === 'Parachute opens')!.t).toBeGreaterThan(base.apogeeTime + 2.9);
    expect(delayed.flightTime).toBeLessThan(base.flightTime);
    const r2 = defaultRocket();
    chuteOf(r2).deploy = { event: 'altitude', value: 100 };
    const low = fly(r2);
    expect(low.deployed).toBe(true);
    expect(low.landingSpeed).toBeLessThan(8);
  });
});

describe('flight track (for 3D playback)', () => {
  const r = defaultRocket();
  const res = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 4, track: true });
  const tr = res.track!;
  it('is only recorded when asked', () => {
    expect(simulateFlight(r, DEFAULT_FLIGHT).track).toBeUndefined();
    expect(tr.t.length).toBeGreaterThan(res.flightTime / 0.03);
  });
  it('starts on the pad at t=0 and ends on the ground at landing', () => {
    expect(tr.t[0]).toBe(0);
    expect(tr.z[0]).toBe(0);
    expect(tr.z[tr.z.length - 1]).toBe(0);
    expect(tr.t[tr.t.length - 1]).toBeCloseTo(res.flightTime, 1);
  });
  it('time increases, phases go rail → powered → parachute, and the peak matches the apogee', () => {
    for (let i = 1; i < tr.t.length; i++) expect(tr.t[i]!).toBeGreaterThan(tr.t[i - 1]!);
    expect(tr.phase[0]).toBe(0);
    expect(new Set(tr.phase)).toContain(1);
    expect(tr.phase[tr.phase.length - 1]).toBe(3);
    expect(Math.max(...tr.z)).toBeCloseTo(res.apogee, 0);
    expect(Math.max(...tr.thrust)).toBeGreaterThan(10);
    expect(Math.max(...tr.chute)).toBe(1);
  });
  it('carries stability and angle of attack', () => {
    expect(tr.stab[0]!).toBeGreaterThan(1);
    expect(Math.max(...tr.aoa)).toBeGreaterThan(0);
  });
});

import { indexAt, phaseLabel, sampleTrack, timelineEvents, visualPitch } from '../src/engine/playback';

describe('playback helpers', () => {
  const res = simulateFlight(defaultRocket(), { ...DEFAULT_FLIGHT, windSpeed: 3, track: true });
  const tr = res.track!;
  it('interpolates between samples and clamps at the ends', () => {
    const mid = (tr.t[10]! + tr.t[11]!) / 2;
    const s = sampleTrack(tr, mid);
    expect(s.z).toBeCloseTo((tr.z[10]! + tr.z[11]!) / 2, 6);
    expect(sampleTrack(tr, -5).z).toBe(tr.z[0]);
    expect(sampleTrack(tr, 1e6).z).toBe(0);
    expect(indexAt(tr, tr.t[20]!)).toBe(20);
  });
  it('speed and acceleration are plausible', () => {
    const early = sampleTrack(tr, 0.5);
    expect(early.accel).toBeGreaterThan(30); // a model rocket pulls well over 3 g off the rail
    expect(sampleTrack(tr, res.apogeeTime).speed).toBeLessThan(15);
  });
  it('draws the rocket upright on the pad, and turns smoothly after apogee', () => {
    expect(Math.abs(visualPitch(sampleTrack(tr, 0), res.apogeeTime))).toBeLessThan(0.01);
    let prev = visualPitch(sampleTrack(tr, res.apogeeTime - 0.1), res.apogeeTime);
    for (let t = res.apogeeTime; t < res.flightTime; t += 0.05) {
      const a = visualPitch(sampleTrack(tr, t), res.apogeeTime);
      let d = a - prev; d = Math.atan2(Math.sin(d), Math.cos(d));
      expect(Math.abs(d)).toBeLessThan(0.7); // no jumps (at 0.05 s steps the tumble turns 0.3 rad)
      prev = a;
    }
    // under a fully open parachute it hangs close to upright
    const late = sampleTrack(tr, res.flightTime - 5);
    expect(Math.abs(Math.atan2(Math.sin(visualPitch(late, res.apogeeTime)), Math.cos(visualPitch(late, res.apogeeTime))))).toBeLessThan(0.3);
  });
  it('lists events in order with friendly names, and labels phases', () => {
    const ev = timelineEvents(res);
    expect(ev.map((e) => e.label)).toEqual(expect.arrayContaining(['Ignition', 'Rail clear', 'Burnout', 'Apogee', 'Parachute', 'Landing']));
    for (let i = 1; i < ev.length; i++) expect(ev[i]!.t).toBeGreaterThanOrEqual(ev[i - 1]!.t);
    expect(phaseLabel(sampleTrack(tr, 0.5), false)).toBe('Motor burning');
    expect(phaseLabel(sampleTrack(tr, res.flightTime), true)).toBe('Landed');
  });
});

describe('wind profile and measured air', () => {
  const r = defaultRocket();
  const steady = (toDeg: number, speed = 5) => [{ z: 0, speed, toDeg }, { z: 6000, speed, toDeg }];
  it('a steady profile gives the same flight as a constant wind', () => {
    const a = simulateFlight(r, { ...DEFAULT_FLIGHT, windSpeed: 5, windExponent: 0 });
    const b = simulateFlight(r, { ...DEFAULT_FLIGHT, windProfile: steady(90) });
    expect(b.apogee).toBeCloseTo(a.apogee, 1);
    expect(b.drift).toBeCloseTo(a.drift, 0);
    expect(b.landingEast).toBeCloseTo(a.drift, 0); // wind toward east: it lands east
    expect(Math.abs(b.landingNorth)).toBeLessThan(1);
    expect(b.planeBearing).toBeCloseTo(90, 3);
  });
  it('the landing point follows the wind direction', () => {
    const south = simulateFlight(r, { ...DEFAULT_FLIGHT, windProfile: steady(180) });
    expect(south.landingNorth).toBeLessThan(-30);
    expect(Math.abs(south.landingEast)).toBeLessThan(2);
    const nw = simulateFlight(r, { ...DEFAULT_FLIGHT, windProfile: steady(315) });
    expect(nw.landingEast).toBeLessThan(-20);
    expect(nw.landingNorth).toBeGreaterThan(20);
    expect(Math.hypot(nw.landingEast, nw.landingNorth)).toBeCloseTo(nw.drift, 0);
  });
  it('wind that turns with height pushes the rocket sideways as well', () => {
    const veer = [{ z: 0, speed: 4, toDeg: 90 }, { z: 150, speed: 6, toDeg: 90 }, { z: 400, speed: 8, toDeg: 180 }, { z: 6000, speed: 8, toDeg: 180 }];
    const res = simulateFlight(r, { ...DEFAULT_FLIGHT, windProfile: veer, track: true });
    const lateral = Math.abs(res.lateral[res.lateral.length - 1]!);
    expect(lateral).toBeGreaterThan(10); // less than the wind alone would carry it: the rocket turns into the side wind as it climbs (tests/openrocket-windlevels.test.ts)
    expect(res.track!.y.some((v) => Math.abs(v) > 10)).toBe(true);
    expect(res.landingNorth).toBeLessThan(-20); // the upper wind blows south
    expect(res.landingEast).toBeGreaterThan(20); // the lower wind blows east
  });
  it('hot, thin air lets the rocket climb higher than the standard atmosphere', () => {
    const std = simulateFlight(r, { ...DEFAULT_FLIGHT });
    const thin = simulateFlight(r, { ...DEFAULT_FLIGHT, surface: { T0: 308, p0: 92000 } });
    const dense = simulateFlight(r, { ...DEFAULT_FLIGHT, surface: { T0: 268, p0: 102500 } });
    expect(thin.apogee).toBeGreaterThan(std.apogee);
    expect(dense.apogee).toBeLessThan(std.apogee);
    const same = simulateFlight(r, { ...DEFAULT_FLIGHT, surface: { T0: 288.15, p0: 101325 } });
    expect(Math.abs(same.apogee - std.apogee) / std.apogee).toBeLessThan(0.002);
  });
});
