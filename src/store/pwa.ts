import { create } from 'zustand';

interface PwaState { offlineReady: boolean; updateReady: boolean; waiting: ServiceWorker | null; dismiss: () => void; applyUpdate: () => void }
export const usePwa = create<PwaState>()((set, get) => ({
  offlineReady: false, updateReady: false, waiting: null,
  dismiss: () => set({ offlineReady: false }),
  applyUpdate: () => { const w = get().waiting; if (w) w.postMessage('skip-waiting'); else location.reload(); },
}));

/** Stores the app for offline use (production builds only) and tells the UI when it is ready or a new version is waiting. */
export function registerOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
  window.addEventListener('load', () => {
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
  });
}
