import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('work that waits for the page to stop moving', () => {
  let scroll = () => {};
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); vi.resetModules();
    vi.stubGlobal('window', { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), addEventListener: (_: string, f: () => void) => { scroll = f; } });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('holds back while someone is scrolling, then runs one job at a time', async () => {
    const { whenStill } = await import('../src/ui/demos/still'), done: string[] = [];
    whenStill(() => done.push('a')); whenStill(() => done.push('b'));
    for (let i = 0; i < 40; i++) { scroll(); vi.advanceTimersByTime(50); }
    expect(done).toEqual([]);
    vi.advanceTimersByTime(360); expect(done).toEqual(['a']);
    vi.advanceTimersByTime(130); expect(done).toEqual(['a', 'b']);
  });
  it('lets a job leave the queue, and one job queue the next', async () => {
    const { whenStill } = await import('../src/ui/demos/still'), done: string[] = [];
    const leave = whenStill(() => done.push('gone'));
    whenStill(() => { done.push('first'); whenStill(() => done.push('second')); });
    leave(); vi.advanceTimersByTime(1500);
    expect(done).toEqual(['first', 'second']);
  });
});
