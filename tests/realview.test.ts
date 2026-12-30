import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FINE, lookOf } from '../src/engine/air';
import { again, detailFor, Governor, recall, SIMPLE, STEPS } from '../src/ui/player/real/detail';
import { whenFor } from '../src/ui/player/real/now';
import { sunWay } from '../src/engine/heavens';
import { bearingOf } from '../src/engine/geo';
import { bearingSeen, inScene } from '../src/ui/player/facing';
import { gableOf } from '../src/ui/player/real/ground';
import { forEye, type Tuft } from '../src/ui/player/real/plants';
import { clockWords, isDay, skyWords } from '../src/ui/player/SkyClock';

// the stores behind the view start a worker, which only a browser has
vi.hoisted(() => { (globalThis as { Worker?: unknown }).Worker ??= class { postMessage() { /* nothing to do */ } }; });

const DAY = 86400000;
describe('the hour the sky is shown for', () => {
  const NOW = Date.UTC(2026, 11, 30, 1, 23); // 6:23 pm the day before in Colorado
  const hour = (time: string, cloud: number) => ({ time, temperature: 4, cloud, sky: { low: cloud, mid: 0, high: 0, visibility: 30000, code: 0, dewPoint: -3 } });
  const spot = { lat: 40.005, lon: -105.27 };
  const forecast = { lat: 40.01, lon: -105.28, elevation: 1650, fetched: NOW, asked: spot, timezone: 'America/Denver', hours: [hour('2026-12-29T17:00', 10), hour('2026-12-29T18:00', 90), hour('2026-12-29T19:00', 20)] };
  type Args = Parameters<typeof whenFor>;
  const at = (flown: unknown, own: number | null, w: unknown = forecast, day: string | null = null) => whenFor(flown as Args[0], own, w as Args[2], NOW, day);

  it('is a fine September afternoon at the made-up field, until the slider is moved', () => {
    expect(at(null, null, null)).toMatchObject({ clock: 875, day: '2026-09-26', matched: true, report: null });
    const late = at(null, 1300, null); expect(late).toMatchObject({ clock: 1300, matched: false }); expect(late.ms - at(null, null, null).ms).toBe((1300 - 875) * 60000);
  });
  it('is this very minute at a real place, in the clocks and the weather there', () => {
    const w = at({ site: spot }, null); expect(w.ms).toBe(NOW); expect(w.clock).toBeCloseTo(18 * 60 + 23, 3); expect(w.report!.cloud).toBe(90); expect(w.matched).toBe(true);
  });
  it('is the hour of the forecast the flight was flown in', () => {
    const w = at({ site: spot, forecast: { hour: hour('2026-12-30T09:00', 0), lat: 40.01, lon: -105.28, timezone: 'America/Denver' } }, null);
    expect(w.clock).toBeCloseTo(9 * 60, 3); expect(new Date(w.ms).toISOString()).toBe('2026-12-30T16:00:00.000Z'); expect(w.report!.cloud).toBe(0);
  });
  it('can be moved away from the launch hour, and goes back to it', () => {
    const flown = { site: spot, forecast: { hour: hour('2026-12-29T22:00', 0), lat: 40.01, lon: -105.28, timezone: 'America/Denver' } }, moved = at(flown, 14 * 60 + 10), back = at(flown, null);
    expect(moved.clock).toBeCloseTo(14 * 60 + 10, 3); expect(moved.matched).toBe(false); expect(back.clock).toBeCloseTo(22 * 60, 3); expect(back.matched).toBe(true);
  });
  it('can be moved by hand, and keeps the weather', () => { const w = at({ site: spot }, 720); expect(w.clock).toBeCloseTo(720, 3); expect(w.matched).toBe(false); expect(w.report!.cloud).toBe(90); });
  it('can be any day, at the same hour or another, by the clocks there', () => {
    const w = at({ site: spot }, null, forecast, '2027-07-04'); expect(w).toMatchObject({ day: '2027-07-04', matched: false, foreseen: false }); expect(w.clock).toBeCloseTo(18 * 60 + 23, 3); expect(new Date(w.ms).toISOString()).toBe('2027-07-05T00:23:00.000Z'); // summer time
    const early = at({ site: spot }, 5, forecast, '2027-01-15'); expect(early).toMatchObject({ day: '2027-01-15', clock: 5 }); expect(new Date(early.ms).toISOString()).toBe('2027-01-15T07:05:00.000Z');
    expect(at(null, null, null, '2026-12-21')).toMatchObject({ day: '2026-12-21', clock: 875, matched: false }); expect(at({ site: spot }, null).day).toBe('2026-12-29');
  });
  it('shows the forecast of the hour it is moved to, where there is one', () => {
    const w = at({ site: spot }, 19 * 60 + 10); expect(w).toMatchObject({ foreseen: true }); expect(w.report!.cloud).toBe(20); expect(at({ site: spot }, 720)).toMatchObject({ foreseen: false });
  });
  it('does not take the weather of another place', () => { const w = at({ site: { lat: 29.556, lon: -95.09 } }, null); expect(w.report).toBeNull(); expect(w.ms).toBe(NOW); });
});

describe('the compass and the sky', () => {
  it('agree on where the sun is, whichever way the wind blows', () => {
    for (const windTo of [0, 45, 90, 133.5, 180, 270, 350]) for (const clock of [420, 720, 965, 1200]) {
      const sun = sunWay(Date.UTC(2026, 5, 12, 6, 30) + clock * 60000, 35.35, -97.5), real = bearingOf(sun.east, sun.north), read = bearingSeen(inScene(sun, windTo), windTo);
      expect(Math.abs(((read - real + 540) % 360) - 180), `${windTo} ${clock}`).toBeLessThan(1e-6);
    }
  });
});

describe('words for it', () => {
  it('writes the hour as people do', () => { expect([0, 720, 965, 1439.6].map(clockWords)).toEqual(['12:00 am', '12:00 pm', '4:05 pm', '12:00 am']); });
  it('takes a day only once it is whole', () => { expect(['2026-12-29', '0002-12-29', '0202-12-29', '', '2026-13-01'].map(isDay)).toEqual([true, false, false, false, false]); });
  it('names the weather', () => {
    const say = (r: Parameters<typeof lookOf>[0]) => skyWords(lookOf(r));
    expect(skyWords(FINE)).toBe('some clouds');
    expect(say({ cloud: 0, low: 0, mid: 0, high: 0, visibility: 40000, code: 0, temperature: 20, dewPoint: 5 })).toBe('clear');
    expect(say({ cloud: 100, low: 100, mid: 80, high: 0, visibility: 20000, code: 3, temperature: 10, dewPoint: 8 })).toBe('overcast');
    expect(say({ cloud: 100, low: 100, mid: 0, high: 0, visibility: 300, code: 45, temperature: 9, dewPoint: 9 })).toBe('thick fog');
    expect(say({ cloud: 100, low: 100, mid: 90, high: 0, visibility: 9000, code: 63, wet: 3, temperature: 9, dewPoint: 8 })).toBe('rain');
    expect(say({ cloud: 100, low: 100, mid: 90, high: 0, visibility: 4000, code: 73, wet: 1, snow: 1, temperature: -2, dewPoint: -3 })).toBe('snow');
  });
});

describe('keeping up with the device', () => {
  const feed = (g: Governor, ms: number, step: number, n = 200) => { for (let i = 0; i < n; i++) { const r = g.frame(ms, step); if (r !== 'wait') return r; } return 'wait'; };
  it('is content with 60 pictures a second', () => expect(feed(new Governor(), 16.7, 0)).toBe('fine'));
  it('asks for a smaller picture first, and for the simple view only at the end', () => { expect(feed(new Governor(), 50, 0)).toBe('smaller'); expect(feed(new Governor(), 50, STEPS.length - 1)).toBe('simple'); expect(feed(new Governor(), 30, STEPS.length - 1)).toBe('fine'); });
  it('does not mind a few slow pictures', () => { const g = new Governor(); let i = 0, r = 'wait'; while (r === 'wait' && i < 300) { r = g.frame(i % 6 === 0 ? 120 : 16, 0); i++; } expect(r).toBe('fine'); });
  it('does not measure while the page is hidden', () => { const g = new Governor(); for (let i = 0; i < 60; i++) expect(g.frame(1000, 0)).toBe('wait'); });
  it('remembers, but soon measures again: a slow computer may only have been busy', () => {
    const MIN = 60000, at = 1e9, small = { step: 2, slow: false, known: true, at, times: 0 }, slow = { step: 4, slow: true, known: true, at, times: 1 };
    expect(recall(JSON.stringify(small), at + MIN)).toEqual(small); expect(again(small, at + 31 * MIN)).toMatchObject({ step: 0, known: false });
    expect(again(slow, at + MIN).slow).toBe(true); expect(again(slow, at + 4 * MIN)).toMatchObject({ slow: false, step: 0, known: false, times: 1 });
    expect(again({ ...slow, times: 2 }, at + 4 * MIN).slow).toBe(true); expect(again({ ...slow, times: 2 }, at + 31 * MIN).slow).toBe(false);
    expect(again({ ...slow, times: 4 }, at + DAY).slow).toBe(true); expect(again({ ...slow, times: 4 }, at + 8 * DAY).slow).toBe(false);
    for (const bad of [null, '', '{', '{"step":99}', '{"step":"x"}']) { const p = recall(bad, 5); expect(p.step).toBeGreaterThanOrEqual(0); expect(p.step).toBeLessThan(STEPS.length); expect(p.slow).toBe(false); }
  });
  it('shows the simple view when it is chosen, or when automatic finds the device slow', () => { expect(detailFor('simple', 'high', false)).toBe(SIMPLE); expect(detailFor('auto', 'low', false)).toBe(SIMPLE); expect(detailFor('auto', 'normal', true)).toBe(SIMPLE); });
});

describe('houses and grass', () => {
  type B = Parameters<typeof gableOf>[0];
  const box = (w: number, d: number, height = 5) => ({ rings: [[[0, 0], [w, 0], [w, d], [0, d]]], height, low: 0 }) as unknown as B;
  it('gives a small house a pitched roof, and a big or tall building a flat one', () => { expect(gableOf(box(14, 9))).not.toBeNull(); expect(gableOf(box(60, 40))).toBeNull(); expect(gableOf(box(14, 9, 30))).toBeNull(); });
  it('keeps the grass low between the spectator and the pad, and sorts it from near to far', () => {
    const c = new THREE.Color(), t = (x: number, z: number): Tuft => ({ x, y: 0, z, k: 1, colour: c }), out = forEye([t(-20, 0), t(5, 0), t(28, 0), t(5, 12)], [30, 0]);
    expect(out.map((q) => q.x)).toEqual([28, 5, 5, -20]); expect(out.find((q) => q.x === 5 && q.z === 0)!.k).toBeLessThan(0.3); expect(out.find((q) => q.z === 12)!.k).toBe(1); expect(out.at(-1)!.k).toBe(1);
  });
});
