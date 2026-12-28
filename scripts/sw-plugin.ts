import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Writes dist/sw.js: a service worker that stores every file of this build the first time the app loads, so the whole app,
 * including every lazy-loaded window and the web workers, opens with no internet. The cache name changes with the contents of
 * the build, so a new version replaces the old one cleanly.
 */
export function offlineCache(): Plugin {
  let publicDir = 'public';
  return {
    name: 'trajectory-offline-cache',
    apply: 'build',
    configResolved(c) { publicDir = c.publicDir; },
    // after Vite has added index.html, so the page itself is stored too
    generateBundle: { order: 'post', handler(this, _o, bundle) {
      const files = new Set<string>(['./']);
      for (const name of Object.keys(bundle)) files.add(name);
      const walk = (dir: string, prefix: string) => {
        let entries: string[] = [];
        try { entries = readdirSync(dir); } catch { return; }
        for (const e of entries) { const p = join(dir, e); if (statSync(p).isDirectory()) walk(p, `${prefix}${e}/`); else files.add(`${prefix}${e}`); }
      };
      walk(publicDir, '');
      files.delete('sw.js');
      files.delete('_headers'); // host configuration: Netlify does not serve these, so fetching them would fail the whole install
      files.delete('_redirects');
      for (const f of files) if (f.endsWith('.mp4')) files.delete(f); // the film is several megabytes and plays online: nobody should fetch it just to open the app
      const list = [...files].sort();
      const hash = createHash('sha1').update(list.join('\n')).update(Object.values(bundle).map((b) => ('fileName' in b ? b.fileName : '')).join('')).digest('hex').slice(0, 10);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(list, hash) });
    } },
  };
}

export function swSource(files: string[], version: string): string {
  return `/* Trajectory offline cache. Generated at build time: do not edit. */
const CACHE = 'trajectory-${version}';
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (event) => {
  // Store the whole build. A new version waits until the old one is closed, so an open page never loses its files.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('message', (event) => { if (event.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => (k.startsWith('trajectory-') || k.startsWith('liftoff-')) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // maps and weather come from the internet and are not stored here
  if (url.pathname.endsWith('.mp4')) return; // players ask for a film in pieces, which this cache can't store or answer
  if (req.mode === 'navigate') {
    // Newest page when online, the stored one when not.
    event.respondWith(fetch(req).catch(() => caches.match('./', { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
    return;
  }
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});
`;
}
