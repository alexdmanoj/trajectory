import { create } from 'zustand';
import { DESKTOP } from '../desktop';

/** Where the person's choice is kept. Starts with "liftoff." so Backup and Restore carry it along. */
export const OFFLINE_KEY = 'liftoff.offline.v1';

interface PwaState {
  /** The person asked for the app to be kept for offline use. Nothing is stored in the browser unless they do. */
  enabled: boolean;
  offlineReady: boolean; updateReady: boolean; waiting: ServiceWorker | null;
  dismiss: () => void; applyUpdate: () => void;
  setEnabled: (on: boolean) => void;
}

function readPref(): boolean {
  try { return localStorage.getItem(OFFLINE_KEY) === 'on'; } catch { return false; }
}

export const usePwa = create<PwaState>()((set, get) => ({
  enabled: readPref(),
  offlineReady: false, updateReady: false, waiting: null,
  dismiss: () => set({ offlineReady: false }),
  applyUpdate: () => { const w = get().waiting; if (w) w.postMessage('skip-waiting'); else location.reload(); },
  setEnabled: (on) => {
    try { if (on) localStorage.setItem(OFFLINE_KEY, 'on'); else localStorage.removeItem(OFFLINE_KEY); } catch { /* storage may be blocked */ }
    set({ enabled: on, offlineReady: false });
    if (on) install(); else void uninstall();
  },
}));

const supported = () => import.meta.env.PROD && !DESKTOP && typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

function install(): void {
  if (!supported()) return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const watch = (sw: ServiceWorker) => sw.addEventListener('statechange', () => {
      if (sw.state !== 'installed') return;
      if (navigator.serviceWorker.controller) usePwa.setState({ updateReady: true, waiting: reg.waiting ?? sw });
      else usePwa.setState({ offlineReady: true });
    });
    if (reg.waiting && navigator.serviceWorker.controller) usePwa.setState({ updateReady: true, waiting: reg.waiting });
    if (reg.installing) watch(reg.installing);
    reg.addEventListener('updatefound', () => { if (reg.installing) watch(reg.installing); });
  }).catch(() => { /* offline use is a bonus: the app works without it */ });
}

/** Removes the offline copy: the service worker and everything it stored. */
async function uninstall(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const clearCaches = async () => { if ('caches' in globalThis) { const keys = await caches.keys(); await Promise.all(keys.map((k) => caches.delete(k))); } };
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const controlled = !!navigator.serviceWorker.controller;
    await Promise.all(regs.map((r) => r.unregister()));
    await clearCaches();
    // an old worker still in charge of this page can fill its cache again until the page closes: clear once more after it settles
    if (controlled) setTimeout(() => { void clearCaches().catch(() => {}); }, 4000);
  } catch { /* nothing to remove */ }
}

/**
 * Keeps the app for offline use only if the person turned it on (Settings, Your data). Earlier versions stored it
 * on the first visit without asking; for anyone who did not choose it, that copy is removed here.
 */
export function registerOffline(): void {
  if (!supported()) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && usePwa.getState().enabled && !reloading) { reloading = true; location.reload(); } });
  window.addEventListener('load', () => { if (usePwa.getState().enabled) install(); else void uninstall(); });
}
