import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/store/flight', () => ({
  runTrackedFlight: async () => ({ ok: true, track: { t: [0, 1] }, t: [0, 1], alt: [0, 1], events: [], apogeeTime: 1, flightTime: 2 }),
}));
vi.mock('../src/engine/playback', () => ({ duration: () => 10 }));

import { clock, COUNTDOWN_FROM, usePlayer } from '../src/store/player';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

describe('launch countdown', () => {
  beforeEach(() => { vi.useFakeTimers(); usePlayer.setState({ countdownOn: true, countdown: null, playing: false, open: false }); clock.t = 0; clock.playing = false; });
  afterEach(() => { usePlayer.getState().closePlayer(); vi.useRealTimers(); });

  it('counts 5 to 1 a second apart, shows ignition, then plays from zero', async () => {
    const p = usePlayer.getState().openPlayer();
    await flush(); await p;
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
    const p = usePlayer.getState().openPlayer(); await flush(); await p;
    vi.advanceTimersByTime(2000);
    usePlayer.getState().skipCountdown();
    expect(usePlayer.getState().countdown).toBeNull(); expect(clock.playing).toBe(true);
    usePlayer.getState().closePlayer();
    const q = usePlayer.getState().openPlayer(); await flush(); await q;
    expect(usePlayer.getState().countdown).toBe(5);
    usePlayer.getState().closePlayer();
    vi.advanceTimersByTime(10000);
    expect(clock.playing).toBe(false); expect(usePlayer.getState().countdown).toBeNull();
  });

  it('starts at once when the countdown is switched off', async () => {
    usePlayer.getState().setCountdownOn(false);
    const p = usePlayer.getState().openPlayer(); await flush(); await p;
    expect(usePlayer.getState().countdown).toBeNull(); expect(usePlayer.getState().playing).toBe(true);
  });

  it('pressing play during the countdown skips it instead of starting twice', async () => {
    const p = usePlayer.getState().openPlayer(); await flush(); await p;
    vi.advanceTimersByTime(1000);
    usePlayer.getState().toggle();
    expect(usePlayer.getState().countdown).toBeNull(); expect(clock.playing).toBe(true);
    vi.advanceTimersByTime(10000);
    expect(clock.playing).toBe(true);
  });
});
