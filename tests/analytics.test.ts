import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => ({ inject: [] as Array<Record<string, unknown>>, views: [] as Array<{ route: string; path: string }> }));
vi.mock('@vercel/analytics', () => ({
  inject: (props: Record<string, unknown>) => { sent.inject.push(props); },
  pageview: (v: { route: string; path: string }) => { sent.views.push(v); },
}));

let listeners: Array<() => void> = [];
function page(host: string, hash: string) {
  const loc = { hostname: host, origin: `https://${host}`, hash };
  vi.stubGlobal('location', loc);
  vi.stubGlobal('window', { addEventListener: (_t: string, fn: () => void) => { listeners.push(fn); } });
  return { go(h: string) { loc.hash = h; listeners.forEach((fn) => fn()); } };
}

beforeEach(() => { sent.inject.length = 0; sent.views.length = 0; listeners = []; vi.resetModules(); vi.stubEnv('DEV', false); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('website analytics', () => {
  it('counts each page by its path only, never the design in the address', async () => {
    const p = page('trajectory-rocketsim.vercel.app', '#/home');
    const { startAnalytics } = await import('../src/analytics');
    startAnalytics();
    expect(sent.inject).toHaveLength(1);
    expect(sent.inject[0]!.disableAutoTrack).toBe(true);
    p.go('#/editor?d=SECRETDESIGN');
    p.go('#/editor?d=ANOTHERDESIGN'); // same page, new design: not a new view
    p.go('#/templates');
    expect(sent.views.map((v) => v.path)).toEqual(['/home', '/editor', '/templates']);
    p.go('#/editor?d=SECRETDESIGN');
    const beforeSend = sent.inject[0]!.beforeSend as (e: { type: string; url: string }) => { url: string };
    const out = beforeSend({ type: 'pageview', url: 'https://trajectory-rocketsim.vercel.app/#/editor?d=SECRETDESIGN' });
    expect(out.url).toBe('https://trajectory-rocketsim.vercel.app/editor');
    expect(JSON.stringify(sent)).not.toContain('SECRET');
  });

  it('counts the bare address as the front page', async () => {
    page('trajectory-rocketsim.vercel.app', '');
    const { startAnalytics } = await import('../src/analytics');
    startAnalytics();
    expect(sent.views).toEqual([{ route: '/', path: '/' }]);
  });

  it('stays off on this computer and in the desktop app', async () => {
    page('localhost', '#/home');
    (await import('../src/analytics')).startAnalytics();
    expect(sent.inject).toHaveLength(0);
    vi.resetModules();
    vi.stubEnv('VITE_DESKTOP', '1');
    page('trajectory-rocketsim.vercel.app', '#/home');
    (await import('../src/analytics')).startAnalytics();
    expect(sent.inject).toHaveLength(0);
    expect(sent.views).toHaveLength(0);
  });
});
