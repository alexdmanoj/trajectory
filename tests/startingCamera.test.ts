import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'liftoff.settings.v1';
let kept: Map<string, string>;
/** The settings as they are when the site is opened. */
const opened = async () => { vi.resetModules(); return (await import('../src/store/settings')).useSettings; };

describe('the camera a flight starts in', () => {
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  it('is Free for someone new', async () => { expect((await opened()).getState().defaultCamera).toBe('orbit'); });

  it('moves once from the old default to Free, and leaves other choices alone', async () => {
    kept.set(KEY, JSON.stringify({ defaultCamera: 'chase', units: 'imperial' }));
    const s = (await opened()).getState();
    expect(s.defaultCamera).toBe('orbit'); expect(s.units).toBe('imperial');
    kept.clear(); kept.set(KEY, JSON.stringify({ defaultCamera: 'onboard' }));
    expect((await opened()).getState().defaultCamera).toBe('onboard');
  });

  it('keeps Chase for someone who chooses it from now on, saved settings or new', async () => {
    for (const before of [JSON.stringify({ defaultCamera: 'chase' }), null]) {
      kept.clear(); if (before) kept.set(KEY, before);
      (await opened()).getState().setPrefs({ defaultCamera: 'chase' });
      expect(JSON.parse(kept.get(KEY)!).defaultCamera).toBe('chase');
      expect((await opened()).getState().defaultCamera).toBe('chase');
    }
  });
});
