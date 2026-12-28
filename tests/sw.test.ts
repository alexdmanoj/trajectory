import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { swSource } from '../scripts/sw-plugin';

/** Runs the generated worker in a fake worker scope with an in-memory cache and a switchable network. */
function load(files: string[], version = 'v1') {
  const handlers: Record<string, (e: unknown) => void> = {};
  const stores = new Map<string, Map<string, string>>();
  const net = { online: true, calls: [] as string[] };
  const key = (r: string | { url: string }) => new URL(typeof r === 'string' ? r : r.url, 'https://app.test/').href;
  const res = (body: string, ok = true) => ({ ok, body, clone() { return this; } });
  const cacheApi = {
    open: async (name: string) => { const m = stores.get(name) ?? new Map<string, string>(); stores.set(name, m); return { addAll: async (reqs: Array<{ url: string }>) => { for (const r of reqs) m.set(key(r), `file:${key(r)}`); }, put: async (r: { url: string }, v: { body: string }) => { m.set(key(r), v.body); } }; },
    keys: async () => [...stores.keys()],
    delete: async (k: string) => stores.delete(k),
    match: async (r: string | { url: string }) => { for (const m of stores.values()) { const v = m.get(key(r)); if (v !== undefined) return res(v); } return undefined; },
  };
  const g = {
    self: { location: { origin: 'https://app.test' }, addEventListener: (t: string, h: (e: unknown) => void) => { handlers[t] = h; }, skipWaiting: () => {}, clients: { claim: async () => {} } },
    caches: cacheApi, Request: class { url: string; constructor(u: string) { this.url = new URL(u, 'https://app.test/').href; } },
    URL, Promise,
    fetch: async (r: { url: string }) => { net.calls.push(r.url); if (!net.online) throw new Error('offline'); return res(`net:${r.url}`); },
  };
  vm.runInNewContext(swSource(files, version), g);
  const wait = async (fn: (e: unknown) => void, ev: Record<string, unknown>) => { let p: Promise<unknown> | undefined; fn({ ...ev, waitUntil: (x: Promise<unknown>) => { p = x; }, respondWith: (x: Promise<unknown>) => { p = x; } }); return p ? await p : undefined; };
  const get = async (url: string, mode = 'cors', method = 'GET') => { let handled = false; let out: unknown; const ev = { request: { url, method, mode }, respondWith: (p: Promise<unknown>) => { handled = true; out = p; } }; handlers.fetch!(ev); return { handled, body: handled ? ((await out) as { body: string } | undefined)?.body : undefined }; };
  return { handlers, stores, net, wait, get };
}

describe('offline service worker', () => {
  const files = ['./', 'index.html', 'assets/app-abc.js', 'assets/Dialog-def.js'];
  it('stores every file on install and drops old versions on activate', async () => {
    const sw = load(files);
    sw.stores.set('liftoff-old', new Map()); sw.stores.set('trajectory-old', new Map()); sw.stores.set('other-app', new Map());
    await sw.wait(sw.handlers.install!, {});
    expect([...sw.stores.get('trajectory-v1')!.keys()].length).toBe(files.length);
    await sw.wait(sw.handlers.activate!, {});
    expect([...sw.stores.keys()].sort()).toEqual(['other-app', 'trajectory-v1']); // leaves other apps' caches alone
  });
  it('opens the app and a never-visited lazy window with no network', async () => {
    const sw = load(files); await sw.wait(sw.handlers.install!, {}); sw.net.online = false;
    expect((await sw.get('https://app.test/assets/Dialog-def.js')).body).toContain('assets/Dialog-def.js');
    expect((await sw.get('https://app.test/index.html', 'navigate')).body).toBeTruthy(); // page load falls back to the stored page
    expect(sw.net.calls.every((c) => c.includes('index.html'))).toBe(true);
  });
  it('prefers the newest page when online, and stores new same-site files it meets', async () => {
    const sw = load(files); await sw.wait(sw.handlers.install!, {});
    expect((await sw.get('https://app.test/', 'navigate')).body).toBe('net:https://app.test/');
    expect((await sw.get('https://app.test/extra.json')).body).toBe('net:https://app.test/extra.json');
    sw.net.online = false;
    expect((await sw.get('https://app.test/extra.json')).body).toBe('net:https://app.test/extra.json'); // now served from the cache
  });
  it('leaves other sites and non-GET requests alone', async () => {
    const sw = load(files); await sw.wait(sw.handlers.install!, {});
    expect((await sw.get('https://tile.openstreetmap.org/1/0/0.png')).handled).toBe(false);
    expect((await sw.get('https://api.open-meteo.com/v1/forecast')).handled).toBe(false);
    expect((await sw.get('https://app.test/save', 'cors', 'POST')).handled).toBe(false);
  });
  it('leaves the film to the browser, which asks for it in pieces', async () => {
    const sw = load(files); await sw.wait(sw.handlers.install!, {});
    expect((await sw.get('https://app.test/film/trajectory.mp4')).handled).toBe(false);
  });
});

describe('the built app (needs `npm run build` first)', () => {
  const dist = join(__dirname, '..', 'dist');
  const walk = (dir: string, prefix = ''): string[] => readdirSync(dir).flatMap((e) => (statSync(join(dir, e)).isDirectory() ? walk(join(dir, e), `${prefix}${e}/`) : [`${prefix}${e}`]));
  it.skipIf(!existsSync(join(dist, 'sw.js')))('lists every built file, so the whole app works offline', () => {
    const src = readFileSync(join(dist, 'sw.js'), 'utf8');
    const list = JSON.parse(/const FILES = (\[.*\]);/.exec(src)![1]!) as string[];
    for (const f of walk(dist).filter((x) => x !== 'sw.js' && x !== '_headers' && x !== '_redirects' && !x.endsWith('.mp4'))) expect(list, f).toContain(f);
    expect(list.some((f) => /worker.*\.js$/.test(f))).toBe(true);
    expect(list).toContain('manifest.webmanifest');
    expect(list).not.toContain('_headers'); // hosts do not serve it
    expect(list.filter((f) => f.endsWith('.mp4'))).toEqual([]); // nobody should download the film just to open the app
  });
});
