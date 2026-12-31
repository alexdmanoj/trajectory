import { describe, expect, it } from 'vitest';
import { sampleTrack } from '../src/engine/playback';
import { buildStarter, STARTERS } from '../src/engine/starters';
import { cameraAt, follow, headingAt, momentAt, moments, opensAt, rulerLines, storyFlight, timeAt } from '../src/ui/home/flightPlan';

const flight = storyFlight(buildStarter(STARTERS[1]!));
const list = moments(flight)!;
const steps = Array.from({ length: 501 }, (_, i) => i / 500);

describe('the home page flight', () => {
  it('has all six moments, in the order they happen', () => {
    expect(list.map((m) => m.id)).toEqual(['pad', 'rail', 'burnout', 'top', 'chute', 'landing']);
    expect(list[3]!.t).toBe(flight.apogeeTime);
    expect(sampleTrack(flight.track!, list[5]!.t).z).toBeLessThan(1);
  });

  it('leaves itself out when there is nothing to show', () => {
    expect(moments({ ...flight, ok: false })).toBeNull();
    expect(moments({ ...flight, deployed: false })).toBeNull();
    expect(moments({ ...flight, track: undefined })).toBeNull();
  });

  it('flies an arc: its top is near the middle, and it is never seen going backwards', () => {
    const tr = flight.track!, end = tr.x[tr.x.length - 1]!, top = sampleTrack(tr, flight.apogeeTime).x;
    expect(top / end).toBeGreaterThan(0.35); expect(top / end).toBeLessThan(0.65);
    for (let i = 50; i < tr.x.length; i += 50) expect(tr.x[i]!).toBeGreaterThanOrEqual(tr.x[i - 50]!);
  });

  it('points the rocket along its path, turning smoothly over the top', () => {
    const at = (t: number) => headingAt(flight, sampleTrack(flight.track!, t));
    expect(Math.abs(at(flight.apogeeTime) - Math.PI / 2)).toBeLessThan(0.05); // level at the top
    for (let t = 0.02; t < opensAt(flight) + 3; t += 0.02) expect(Math.abs(at(t) - at(t - 0.02))).toBeLessThan(0.12);
  });

  it('starts on the pad, ends on the ground and never runs backwards', () => {
    expect(timeAt(list, 0)).toBe(0);
    expect(timeAt(list, 1)).toBe(list[5]!.t);
    for (let i = 1; i < steps.length; i++) expect(timeAt(list, steps[i]!)).toBeGreaterThanOrEqual(timeAt(list, steps[i - 1]!));
  });

  it('never drops the parachute like a stone, however fast the page is scrolled', () => {
    let p = 0.5, seconds = 0;
    while (p < 0.94 && seconds < 20) { p = follow(p, 1, 1 / 60); seconds += 1 / 60; }
    expect(seconds).toBeGreaterThan(2); expect(seconds).toBeLessThan(3.5);
    let up = 1; for (let i = 0; i < 240; i++) up = follow(up, 0, 1 / 60); // scrolling back up is not held
    expect(up).toBe(0);
  });

  it('is showing a moment’s own words while the flight waits there', () => {
    list.forEach((m, i) => { expect(momentAt(list, m.at + 0.01)).toBe(i); expect(timeAt(list, m.at + 0.01)).toBe(m.t); });
  });

  it.each([[1440, 810, false], [1024, 768, false], [1920, 1080, false], [1280, 620, false], [390, 800, true], [360, 640, true], [740, 900, true]])('keeps the rocket in the picture at %i x %i', (width, height, narrow) => {
    let last = Infinity;
    for (const p of steps) {
      const t = timeAt(list, p), s = sampleTrack(flight.track!, t), cam = cameraAt(flight, t, { width, height, narrow });
      const x = cam.padX + s.x * cam.scale, y = cam.groundY - s.z * cam.scale;
      expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(width * 0.95);
      expect(y).toBeGreaterThan(height * 0.1); expect(y).toBeLessThanOrEqual(cam.groundY + 1);
      expect(cam.scale).toBeLessThanOrEqual(last + 1e-6); // it only ever backs away
      last = cam.scale;
    }
  });

  it('draws height lines that are round numbers and never crowded', () => {
    for (const scale of [1, 3, 20, 400, 1300]) {
      const labelled = rulerLines(scale, 700 / scale, 1).filter((l) => l.alpha === 1).map((l) => l.value);
      for (let i = 1; i < labelled.length; i++) expect((labelled[i]! - labelled[i - 1]!) * scale).toBeGreaterThan(40);
    }
  });
});
