import { afterEach, describe, expect, it, vi } from 'vitest';

/** The page the site opens on, for an address and what the browser remembers. */
async function opensOn(hash: string, saved: Record<string, string> = {}): Promise<string> {
  vi.resetModules();
  const store = new Map(Object.entries(saved)), location = { hash, search: '', pathname: '/', href: `https://example.test/${hash}` };
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
  const history = { replaceState: (_: unknown, __: string, to: string) => { location.hash = to; } };
  vi.stubGlobal('location', location); vi.stubGlobal('localStorage', localStorage); vi.stubGlobal('history', history);
  vi.stubGlobal('window', { location, localStorage, history, addEventListener: () => {} });
  return (await import('../src/store/ui')).useUI.getState().route;
}
afterEach(() => vi.unstubAllGlobals());

describe('the page the site opens on', () => {
  it('is the home page for someone who has never been here', async () => {
    for (const hash of ['', '#', '#/']) expect(await opensOn(hash)).toBe('home');
  });
  it('is the introduction only at its own address', async () => { expect(await opensOn('#/welcome')).toBe('intro'); });
  it('is the dashboard for someone who has signed in here, unless the link holds a shared rocket', async () => {
    expect(await opensOn('', { 'trajectory.signedin': '1' })).toBe('dashboard');
    expect(await opensOn('#/?d=abc', { 'trajectory.signedin': '1' })).toBe('home');
  });
});
