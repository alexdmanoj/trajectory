import { describe, expect, it } from 'vitest';
import sample from './fixtures/openmeteo-sample.json';
import { buildUrl, compassName, fetchForecast, levelsFor, parseForecast, suitability, surfaceOf, hourLabel } from '../src/engine/weather';
import { planeBearingOf, windAtHeight, windInPlane } from '../src/engine/windprofile';

describe('Open-Meteo parsing (real response saved as a fixture)', () => {
  const f = parseForecast(sample, 1000);
  it('reads the hours and the site', () => {
    expect(f.hours.length).toBe(6);
    expect(f.elevation).toBeCloseTo(358, 0);
    expect(f.hours[0]!.time).toBe('2026-10-17T10:00');
    expect(f.hours[0]!.windSpeed).toBeGreaterThanOrEqual(0);
  });
  it('builds a height-sorted wind profile above ground, with directions turned to "blowing toward"', () => {
    const p = f.hours[0]!.profile;
    expect(p[0]!.z).toBe(10);
    for (let i = 1; i < p.length; i++) expect(p[i]!.z).toBeGreaterThan(p[i - 1]!.z);
    expect(p.some((l) => l.z > 1000)).toBe(true); // winds aloft from the pressure levels
    expect(p.every((l) => l.toDeg >= 0 && l.toDeg < 360)).toBe(true);
    const h = sample.hourly as unknown as Record<string, number[]>;
    expect(p[0]!.toDeg).toBeCloseTo((h.wind_direction_10m![0]! + 180) % 360, 5);
  });
  it('drops pressure levels that are underground or inside the surface layer', () => {
    // 1000 hPa is at 282 m above sea level here, but the site is at 358 m: underground
    const heights = f.hours[0]!.profile.map((l) => l.z);
    expect(heights.every((z) => z === 10 || z === 80 || z === 120 || z === 180 || z >= 250)).toBe(true);
    const levels = levelsFor(sample.hourly as never, 0, 358);
    expect(levels.find((l) => l.z < 0)).toBeUndefined();
  });
  it('gives the air at the pad', () => {
    const s = surfaceOf(f.hours[0]!);
    expect(s.T0).toBeGreaterThan(250); expect(s.T0).toBeLessThan(330);
    expect(s.p0).toBeGreaterThan(80000); expect(s.p0).toBeLessThan(106000);
  });
});

describe('errors and URL', () => {
  it('rejects bad answers with a readable message', () => {
    expect(() => parseForecast({ error: true, reason: 'Latitude must be in range' })).toThrow(/Latitude/);
    expect(() => parseForecast({})).toThrow(/unexpected/);
    expect(() => parseForecast({ hourly: { time: [] } })).toThrow(/No usable/);
  });
  it('builds a request for the right place and variables', () => {
    const u = new URL(buildUrl(35.123456, -98.5));
    expect(u.searchParams.get('latitude')).toBe('35.1235');
    expect(u.searchParams.get('hourly')).toContain('wind_speed_850hPa');
    expect(u.searchParams.get('hourly')).toContain('geopotential_height_700hPa');
    expect(u.searchParams.get('wind_speed_unit')).toBe('ms');
  });
  it('fetchForecast checks the coordinates and the HTTP status', async () => {
    await expect(fetchForecast(95, 0)).rejects.toThrow(/Latitude/);
    const bad = (async () => ({ ok: false, status: 429, json: async () => ({}) })) as unknown as typeof fetch;
    await expect(fetchForecast(35, -98, bad)).rejects.toThrow(/429/);
    const good = (async () => ({ ok: true, status: 200, json: async () => sample })) as unknown as typeof fetch;
    expect((await fetchForecast(35, -98, good)).hours.length).toBe(6);
  });
});

describe('wind profile maths', () => {
  const levels = [{ z: 10, speed: 4, toDeg: 90 }, { z: 500, speed: 8, toDeg: 90 }, { z: 1500, speed: 8, toDeg: 180 }];
  it('interpolates between levels and holds the ends', () => {
    expect(windAtHeight(levels, 0).e).toBeCloseTo(4, 5);
    expect(windAtHeight(levels, 255).e).toBeCloseTo(6, 5);
    expect(windAtHeight(levels, 5000).n).toBeCloseTo(-8, 5);
    const turning = windAtHeight(levels, 1000); // halfway between east 8 and south 8
    expect(turning.e).toBeCloseTo(4, 5); expect(turning.n).toBeCloseTo(-4, 5);
  });
  it('picks the plane from the low-level wind and splits wind into along and across', () => {
    expect(planeBearingOf(levels)).toBeCloseTo(90, 0);
    const w = windInPlane(levels, 5000, 90); // wind toward south, plane toward east: all crosswind to the right
    expect(w.along).toBeCloseTo(0, 5); expect(w.cross).toBeCloseTo(8, 5);
    const calm = [{ z: 10, speed: 0.1, toDeg: 270 }, { z: 400, speed: 0.1, toDeg: 270 }];
    expect(planeBearingOf(calm)).toBeCloseTo(270, 0);
  });
});

describe('launch-day verdict', () => {
  const hour = { time: '', temperature: 15, pressure: 1013, windSpeed: 3, windFromDeg: 270, gust: 5, cloud: 20, rain: 0, profile: [] };
  it('classifies by wind, gusts and rain', () => {
    expect(suitability(hour).level).toBe('good');
    expect(suitability({ ...hour, windSpeed: 6 }).level).toBe('marginal');
    expect(suitability({ ...hour, gust: 12 }).level).toBe('poor');
    expect(suitability({ ...hour, rain: 60 }).level).toBe('poor');
    expect(suitability({ ...hour, rain: 30 }).level).toBe('marginal');
  });
  it('names compass directions', () => { expect(compassName(270)).toBe('W'); expect(compassName(0)).toBe('N'); expect(compassName(355)).toBe('N'); expect(compassName(225)).toBe('SW'); });
});

describe('when the weather service is in trouble', () => {
  const never = ((_u: string, o?: RequestInit) => new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))))) as unknown as typeof fetch;
  it('gives up on a request that never ends', async () => { await expect(fetchForecast(30, -96, never, 30)).rejects.toThrow('not answering'); });
  it('gives up even if the request ignores being cancelled', async () => { await expect(fetchForecast(30, -96, (() => new Promise(() => undefined)) as unknown as typeof fetch, 30)).rejects.toThrow('not answering'); });
  it('says so in plain words when the service is down', async () => { await expect(fetchForecast(30, -96, (async () => new Response('', { status: 503 })) as unknown as typeof fetch)).rejects.toThrow('not working right now'); });
  it('remembers which place a forecast is for', async () => { const f = await fetchForecast(30.5, -96.5, (async () => new Response(JSON.stringify(sample))) as unknown as typeof fetch); expect(f.asked).toEqual({ lat: 30.5, lon: -96.5 }); });
});

describe('the name of an hour', () => {
  it('is written the way the rest of the app writes times', () => {
    expect(hourLabel('2026-12-29T22:00')).toBe('Tue, Dec 29, 10 pm'); expect(hourLabel('2026-12-30T00:00')).toBe('Wed, Dec 30, 12 am'); expect(hourLabel('2026-12-30T12:30')).toBe('Wed, Dec 30, 12:30 pm');
  });
});
