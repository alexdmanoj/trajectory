import { describe, expect, it } from 'vitest';
import { ahead, azimuth, clockThere, elevation, momentOf, moonLit, moonSpot, moonWay, planetSpots, sunSpot, sunWay, wayTo } from '../src/engine/heavens';
import { cleared, FINE, lookOf, sunThrough } from '../src/engine/air';
import { starAt, stars } from '../src/engine/stars';

const at = (s: string) => Date.parse(s);
const apart = (a: { ra: number; dec: number }, b: { ra: number; dec: number }) => { const p = starAt(a.ra, a.dec), q = starAt(b.ra, b.dec); return (Math.acos(Math.min(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], 1)) * 180) / Math.PI; };

describe('sun, moon and planets', () => {
  it('has the sun overhead on the tropic at midsummer noon, and due south at noon further north', () => {
    expect(elevation(sunWay(at('2026-06-21T12:02:00Z'), 23.44, 0))).toBeGreaterThan(89.4);
    const w = sunWay(at('2026-03-20T12:07:00Z'), 50, 0);
    expect(azimuth(w)).toBeCloseTo(180, 0); expect(elevation(w)).toBeCloseTo(40, 0);
  });
  it('sets the sun over London when the almanac does (21 June 2026, 20:21 UT)', () => {
    expect(elevation(sunWay(at('2026-06-21T20:15:00Z'), 51.5, -0.12))).toBeGreaterThan(0);
    expect(elevation(sunWay(at('2026-06-21T20:27:00Z'), 51.5, -0.12))).toBeLessThan(0.05);
  });
  it('puts the moon in front of the sun in the eclipse of 12 August 2026', () => {
    const t = at('2026-08-12T17:46:00Z'), s = sunWay(t, 65.2, -25.2), m = moonWay(t, 65.2, -25.2);
    expect((Math.acos(s.east * m.east + s.up * m.up + s.north * m.north) * 180) / Math.PI).toBeLessThan(0.6);
    expect(moonLit(t)).toBeLessThan(0.001);
  });
  it('has a full moon on 3 January 2026', () => { expect(moonLit(at('2026-01-03T10:03:00Z'))).toBeGreaterThan(0.995); expect(moonSpot(at('2026-01-03T10:03:00Z')).near).toBeGreaterThan(0.98); });
  it('has Jupiter and Saturn side by side on 21 December 2020', () => {
    const p = planetSpots(at('2020-12-21T18:00:00Z')), j = p.find((q) => q.name === 'Jupiter')!, s = p.find((q) => q.name === 'Saturn')!;
    expect(apart(j, s)).toBeLessThan(0.25); expect(j.mag).toBeLessThan(-1.5); expect(j.mag).toBeGreaterThan(-3);
    expect(apart(j, sunSpot(at('2020-12-21T18:00:00Z')))).toBeGreaterThan(25);
  });
  it('keeps the pole star as high as the latitude', () => expect(elevation(wayTo({ ra: 2.53 * 15, dec: 89.26 }, at('2026-12-29T03:00:00Z'), 30, -95))).toBeCloseTo(30, -0.5));
  it('knows the clocks of a place', () => {
    const t = momentOf('2026-12-29T18:00', 'America/Chicago', -95);
    expect(new Date(t).toISOString()).toBe('2026-12-30T00:00:00.000Z'); expect(clockThere(t, 'America/Chicago', -95)).toBe(18 * 60);
    expect(new Date(momentOf('2026-07-01T09:00', 'America/Chicago', -95)).toISOString()).toBe('2026-07-01T14:00:00.000Z');
    expect(ahead(t, undefined, -95)).toBe(-360); expect(ahead(t, 'Not/AZone', 15)).toBe(60);
  });
});

describe('the air', () => {
  it('lets a high sun through nearly white and a low one through red', () => {
    const noon = sunThrough(0, 1, 2e-5), low = sunThrough(0, 0.03, 2e-5);
    expect(noon[0]).toBeGreaterThan(0.85); expect(noon[2] / noon[0]).toBeGreaterThan(0.75);
    expect(low[2] / low[0]).toBeLessThan(0.12); expect(sunThrough(0, -0.02, 2e-5)[0]).toBe(0);
    expect(sunThrough(2000, -0.015, 2e-5)[0]).toBeGreaterThan(0); // clouds are still lit when the sun has set on the ground
  });
  it('turns a forecast into fog, haze and clouds', () => {
    const fine = lookOf({ cloud: 20, low: 10, mid: 0, high: 15, visibility: 24140, code: 1, temperature: 25, dewPoint: 13 });
    expect(fine.fog).toBe(0); expect(fine.haze).toBeCloseTo(FINE.haze, 7); expect(fine.cover).toBeCloseTo(0.1); expect(fine.base).toBe(1500);
    const fog = lookOf({ cloud: 100, low: 100, visibility: 200, code: 45, temperature: 8, dewPoint: 8 });
    expect(3.912 / (fog.fog + fog.haze + 1.2e-5)).toBeCloseTo(200, 0); expect(fog.base).toBe(600);
    expect(lookOf({ cloud: 60, wet: 3, code: 63 }).rain).toBeGreaterThan(0.5); expect(lookOf({ code: 73, wet: 1 }).snow).toBeGreaterThan(0.3); expect(lookOf({ code: 73, wet: 1 }).rain).toBe(0);
    expect(lookOf({})).toMatchObject({ cover: 0.38, fog: 0, rain: 0, snow: 0 });
  });
});

describe('the stars', () => {
  const all = stars(3500);
  it('has the real bright ones first, and only fainter ones made up', () => {
    expect(all).toHaveLength(3500); expect(all[0]!.mag).toBe(-1.46);
    expect(all.every((s) => Math.abs(Math.hypot(s.x, s.y, s.z) - 1) < 1e-6 && Number.isFinite(s.mag))).toBe(true);
    // the belt of Orion is three stars in a short line
    const belt = [[5.533, -0.3], [5.604, -1.2], [5.679, -1.94]].map(([h, d]) => starAt(h! * 15, d!));
    for (const b of belt) expect(all.some((s) => s.x * b[0]! + s.y * b[1]! + s.z * b[2]! > 0.999999 && s.mag < 2.3)).toBe(true);
  });
});

describe('clear skies', () => {
  it('takes all weather out of the picture and leaves the height of the cloud layer alone', () => {
    for (const code of [45, 63, 73, 95]) {
      const l = lookOf({ cloud: 100, low: 100, high: 80, visibility: 300, wet: 3, code }), c = cleared(l);
      expect(c).toMatchObject({ cover: 0, high: 0, fog: 0, rain: 0, snow: 0, haze: FINE.haze, base: l.base, thick: l.thick });
    }
  });
});
