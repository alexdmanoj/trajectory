import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/store/flight', () => ({
  runTrackedFlight: async () => ({ ok: true, track: { t: [0, 1] }, t: [0, 1], alt: [0, 1], events: [], apogeeTime: 1, flightTime: 2 }),
}));
vi.mock('../src/engine/playback', () => ({ duration: () => 10 }));

import { clock, COUNTDOWN_FROM, LONGEST_WAIT, usePlayer } from '../src/store/player';
import { EXTRA, inTurn, Readiness, STALLED } from '../src/ui/player/loading';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('launch countdown', () => {
  beforeEach(() => { vi.useFakeTimers(); usePlayer.setState({ countdownOn: true, countdown: null, playing: false, open: false }); clock.t = 0; clock.playing = false; });
  afterEach(() => { usePlayer.getState().closePlayer(); vi.useRealTimers(); });

  it('counts 5 to 1 a second apart, shows ignition, then plays from zero', async () => {
    const p = usePlayer.getState().openPlayer();
    await flush(); await p; usePlayer.getState().sceneReady();
    expect(usePlayer.getState().countdown).toBe(COUNTDOWN_FROM);
    expect(usePlayer.getState().playing).toBe(false);
    expect(clock.playing).toBe(false);
    const seen = [usePlayer.getState().countdown];
    for (let i = 0; i < COUNTDOWN_FROM; i++) { vi.advanceTimersByTime(1000); seen.push(usePlayer.getState().countdown); }
    expect(seen).toEqual([5, 4, 3, 2, 1, 0]);
    expect(usePlayer.getState().playing).toBe(true);
    expect(clock.playing).toBe(true);
    expect(clock.t).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(usePlayer.getState().countdown).toBeNull(); // the LIFTOFF banner clears
    expect(usePlayer.getState().playing).toBe(true);
  });

  it('can be skipped, and closing the player cancels it so nothing starts later', async () => {
    const p = usePlayer.getState().openPlayer(); await flush(); await p; usePlayer.getState().sceneReady();
    vi.advanceTimersByTime(2000);
    usePlayer.getState().skipCountdown();
    expect(usePlayer.getState().countdown).toBeNull(); expect(clock.playing).toBe(true);
    usePlayer.getState().closePlayer();
    const q = usePlayer.getState().openPlayer(); await flush(); await q; usePlayer.getState().sceneReady();
    expect(usePlayer.getState().countdown).toBe(5);
    usePlayer.getState().closePlayer();
    vi.advanceTimersByTime(10000);
    expect(clock.playing).toBe(false); expect(usePlayer.getState().countdown).toBeNull();
  });

  it('starts at once when the countdown is switched off', async () => {
    usePlayer.getState().setCountdownOn(false);
    const p = usePlayer.getState().openPlayer(); await flush(); await p; usePlayer.getState().sceneReady();
    expect(usePlayer.getState().countdown).toBeNull(); expect(usePlayer.getState().playing).toBe(true);
  });

  it('pressing play during the countdown skips it instead of starting twice', async () => {
    const p = usePlayer.getState().openPlayer(); await flush(); await p; usePlayer.getState().sceneReady();
    vi.advanceTimersByTime(1000);
    usePlayer.getState().toggle();
    expect(usePlayer.getState().countdown).toBeNull(); expect(clock.playing).toBe(true);
    vi.advanceTimersByTime(10000);
    expect(clock.playing).toBe(true);
  });
});

describe('waiting for the scene', () => {
  beforeEach(() => { vi.useFakeTimers(); usePlayer.setState({ countdownOn: true, countdown: null, waiting: null, playing: false, open: false }); clock.t = 0; clock.playing = false; });
  afterEach(() => { usePlayer.getState().closePlayer(); vi.useRealTimers(); });
  const open = async () => { const p = usePlayer.getState().openPlayer(); await flush(); await p; return usePlayer.getState; };

  it('counts only once the scene is complete', async () => {
    const st = await open();
    expect(st().waiting).toBe(0); expect(st().countdown).toBeNull(); expect(clock.playing).toBe(false);
    st().sceneProgress(0.5); expect(st().waiting).toBe(0.5);
    st().sceneProgress(0.3); expect(st().waiting).toBe(0.5); // the bar never goes back
    vi.advanceTimersByTime(20000);
    expect(st().countdown).toBeNull(); expect(clock.t).toBe(0);
    st().sceneReady();
    expect(st().waiting).toBeNull(); expect(st().countdown).toBe(COUNTDOWN_FROM);
    st().sceneReady(); vi.advanceTimersByTime(1000); st().sceneReady();
    expect(st().countdown).toBe(COUNTDOWN_FROM - 1); // saying it again does not start over
    vi.advanceTimersByTime(LONGEST_WAIT); expect(st().countdown).toBeNull(); expect(st().playing).toBe(true);
  });
  it('holds the flight too when there is no countdown', async () => {
    usePlayer.setState({ countdownOn: false });
    const st = await open(); expect(clock.playing).toBe(false);
    st().sceneReady(); expect(clock.playing).toBe(true); expect(st().countdown).toBeNull();
  });
  it('can be cut short, closed, and never waits for ever', async () => {
    let st = await open(); st().toggle();
    expect(st().waiting).toBeNull(); expect(clock.playing).toBe(true);
    st().closePlayer(); st = await open(); st().closePlayer(); vi.advanceTimersByTime(LONGEST_WAIT * 2);
    expect(clock.playing).toBe(false); expect(st().countdown).toBeNull();
    st = await open(); vi.advanceTimersByTime(LONGEST_WAIT); expect(st().countdown).toBe(COUNTDOWN_FROM);
  });
});

describe('when the picture is complete', () => {
  const run = (count: (t: number) => { done: number; total: number; needed?: number }, step = 16, most = 100000) => { let t = 0; const r = new Readiness(() => { const c = count(t); return { needed: c.total - c.done, ...c }; }); while (t < most) { if (r.frame(t)) return t; t += step; } return Infinity; };
  it('is soon when nothing has to be fetched', () => { expect(run(() => ({ done: 0, total: 0 }))).toBeLessThan(500); });
  it('is just after the last piece arrives', () => { const t = run((n) => ({ done: Math.min(Math.floor(n / 500), 10), total: 10 })); expect(t).toBeGreaterThan(5000); expect(t).toBeLessThan(5400); });
  it('gives up on pieces that never come', () => { const t = run((n) => ({ done: n > 2000 ? 5 : 2, total: 9 })); expect(t).toBeGreaterThan(STALLED + 1900); expect(t).toBeLessThan(STALLED + 2300); });
  it('never shows a full bar before the end', () => {
    let c = { done: 1, total: 1, needed: 0 }; const r = new Readiness(() => c);
    r.frame(0); expect(r.share).toBe(0); // one of one, but the scene is only starting to ask
    c = { done: 50, total: 200, needed: 150 }; for (let i = 1; i < 15; i++) r.frame(i * 16);
    expect(r.share).toBe(0.25);
    c = { done: 200, total: 200, needed: 0 }; expect(r.share).toBe(0.99);
  });
  it('gives the extras only a little longer', () => { const t = run((n) => ({ done: n > 2000 ? 8 : 2, total: 9, needed: n > 2000 ? 0 : 6 })); expect(t).toBeGreaterThan(EXTRA + 1900); expect(t).toBeLessThan(EXTRA + 2300); });
  it('does not wait for a slow computer to become smooth', () => { expect(run(() => ({ done: 3, total: 3 }), 300)).toBeLessThan(8000); });
});

describe('downloads in turn', () => {
  it('runs a few at a time, the most wanted first, and goes on after a failure', async () => {
    let now = 0, most = 0; const order: number[] = [];
    const all = Array.from({ length: 60 }, (_, i) => inTurn(60 - i, async () => { now++; most = Math.max(most, now); order.push(60 - i); await new Promise((r) => setTimeout(r, 1)); now--; if (i === 5) throw new Error('lost'); return i; }).catch(() => -1));
    const got = await Promise.all(all);
    expect(most).toBe(16); expect(got[5]).toBe(-1); expect(got[59]).toBe(59);
    expect(order.slice(16)).toEqual([...order.slice(16)].sort((a, b) => a - b));
  });
});
