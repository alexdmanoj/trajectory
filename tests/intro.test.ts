import { describe, expect, it } from 'vitest';
import { CHAPTERS, LAUNCH_AT, chapterOpacity, frameAt, track } from '../src/ui/intro/timeline';

describe('intro timeline', () => {
  it('glides between key points and holds outside them', () => {
    const keys: Array<[number, number]> = [[0.2, 1], [0.4, 3]];
    expect(track(keys, 0)).toBe(1);
    expect(track(keys, 0.3)).toBeCloseTo(2, 6);
    expect(track(keys, 1)).toBe(3);
  });

  it('starts upright and centred, ends upright and centred, ready to launch', () => {
    for (const p of [0, 1]) {
      const f = frameAt(p);
      expect(f.tilt).toBeCloseTo(0, 6);
      expect(f.explode).toBe(0);
    }
    expect(frameAt(0).x).toBeCloseTo(0, 6);
    expect(frameAt(1).pad).toBe(1);
    expect(frameAt(0).pad).toBe(0);
  });

  it('keeps every value finite and in a sensible range across the whole page', () => {
    for (let i = 0; i <= 1000; i++) {
      const f = frameAt(i / 1000);
      for (const v of Object.values(f)) expect(Number.isFinite(v)).toBe(true);
      expect(f.size).toBeGreaterThan(0.5);
      expect(f.size).toBeLessThanOrEqual(0.9);
      expect(f.explode).toBeGreaterThanOrEqual(0);
      expect(Math.abs(f.x)).toBeLessThanOrEqual(0.25);
    }
  });

  it('shows exactly one chapter in full at the middle of each, and the launch lies inside the last', () => {
    for (const c of CHAPTERS) {
      const mid = (c.from + c.to) / 2;
      expect(chapterOpacity(c, mid)).toBeCloseTo(1, 6);
      const others = CHAPTERS.filter((o) => o !== c && chapterOpacity(o, mid) > 0.01);
      expect(others).toHaveLength(0);
    }
    const last = CHAPTERS[CHAPTERS.length - 1]!;
    expect(LAUNCH_AT).toBeGreaterThan(last.from);
    expect(LAUNCH_AT).toBeLessThan(1);
  });

  it('on a phone keeps the rocket in the middle and above the words', () => {
    for (let i = 0; i <= 100; i++) { const f = frameAt(i / 100, true); expect(f.x).toBe(0); expect(f.y).toBeGreaterThan(0.1); }
  });
});

import { progressToScroll as _p2s, scrollToProgress as _s2p } from '../src/ui/intro/timeline';
describe('scroll pacing', () => {
  it('maps both ways and keeps the ends', () => {
    expect(_s2p(0)).toBe(0);
    expect(_s2p(1)).toBe(1);
    for (const p of [0.1, 0.5, 0.8, 0.95]) expect(_s2p(_p2s(p))).toBeCloseTo(p, 6);
  });
  it('gives the ending more scroll than a straight line would', () => {
    expect(_p2s(0.985) - _p2s(0.935)).toBeGreaterThan(0.05 * 1.5);
  });
});
